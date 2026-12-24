import { randomUUID } from 'node:crypto';
import type { AFacturer, PgAbonnementsAgenceStore, Quantites } from '../agences/abonnement.pg';
import { PRIX_AGENCE_HT_CENTIMES } from '../agences/prix';
import type { VerrousCourts } from '../db/verrous-courts';
import { refus, type Issue } from '../lib/issue';
import { journaliser } from '../lib/journal';
import type { Offre } from '../offres/offres';
import { clientDeLEspace, page, refusDeStripe, type DepsPortail } from './abonnement';
import {
  creerSessionAbonnement, expirerSessionsOuvertes, lireAbonnementStripe, lirePrixStripe, poserLignesAbonnement, StripeError,
  type LigneAbonnement, type LignePosee, type TransportStripe,
} from './client';
import { resilierImpaye } from './packs-business';
import type { StripeConfigure } from './paiement';

/**
 * L'ABONNEMENT D'UNE AGENCE (0380) : 150 € HT par mois, plus une ligne par client en Solo (10 €) ou en Pro (30 €) dont le
 * numéro est relié. Un abonnement À PART, sur le modèle des packs du Business (`./packs-business`).
 *
 * 🔴 PERSONNE NE VALIDE RIEN : le paiement, confirmé par le webhook signé, ouvre l'agence. 🔴 LES QUANTITÉS SE RECALCULENT
 * depuis la base (`PgAbonnementsAgenceStore.aFacturer`), jamais un compteur : la passe du worker (`porterLesClients`) porte
 * l'écart chez Stripe, au prorata sur la facture suivante. Relier un numéro n'attend donc jamais un paiement.
 */

/** La marque de l'abonnement d'agence sur la session et l'abonnement : le webhook l'aiguille sur elle. */
export const PRODUIT_AGENCE = 'agence';

export interface PrixAgence { agence: string; solo: string; pro: string }
type Configure = { cle: string; livemode: boolean; transport: TransportStripe };

/** L'offre est-elle en vente ? Stripe câblé et les trois prix posés (la configuration les refuse l'un sans l'autre). */
export const agenceEnVente = (d: { stripe: unknown; prix: PrixAgence }): boolean => d.stripe !== null && d.prix.agence !== '';

export const AGENCE_INDISPONIBLE = refus(503, 'L’offre agence n’est pas encore en vente.', { code: 'agence_indisponible' });
const PRIX_INCOHERENT = refus(422, 'L’offre agence est momentanément indisponible : son tarif est en cours de correction. Réessayez plus tard, ou contactez-nous.', { code: 'prix_incoherent' });

/** 🔴 Les trois prix relus chez Stripe AVANT d'écrire : le bon montant HT, en euros, au mois. Sinon rien n'est créé. */
async function prixJustes(s: Configure, prix: PrixAgence): Promise<boolean> {
  const lus = await Promise.all((['agence', 'solo', 'pro'] as const).map(async (quoi) => {
    const p = await lirePrixStripe(s.transport, { cle: s.cle, prix: prix[quoi] });
    const juste = p.montantCentimes === PRIX_AGENCE_HT_CENTIMES[quoi] && p.devise === 'eur' && p.recurrence?.intervalle === 'month' && p.recurrence.nombre === 1;
    if (!juste) journaliser('error', 'stripe_prix_agence_incoherent', { quoi, prix: prix[quoi], attendu: PRIX_AGENCE_HT_CENTIMES[quoi], lu: p.montantCentimes, devise: p.devise, recurrence: p.recurrence });
    return juste;
  }));
  return lus.every(Boolean);
}

// ---------------------------------------------------------------------------------------------------------------
// Payer
// ---------------------------------------------------------------------------------------------------------------

export interface DepsPaiementAgence extends DepsPortail {
  prix: PrixAgence;
  abonnements: Pick<PgAbonnementsAgenceStore, 'deLEspace'>;
  /** L'offre relue SANS cache, et ce que l'espace est pour une agence. */
  offreDe(tenantId: string): Promise<{ offre: Offre; agence: { role: 'agence' | 'marchand' } | null }>;
  /** L'espace paie-t-il déjà un Solo ou un Pro chez Stripe ? Il paierait les deux. */
  formulePayee(tenantId: string): Promise<boolean>;
  /** Une agence que NOUS avons suspendue : payer ne la rouvrirait pas. */
  suspendueParNous(tenantId: string): Promise<boolean>;
  verrous: Pick<VerrousCourts, 'prendre' | 'relacher'>;
}

/** Pourquoi cet espace ne peut pas devenir une agence, ou `null`. La page le dit avant de proposer de payer. */
export async function refusDevenirAgence(d: Pick<DepsPaiementAgence, 'abonnements' | 'offreDe' | 'formulePayee' | 'suspendueParNous'>, tenantId: string) {
  const { offre, agence } = await d.offreDe(tenantId);
  if (agence?.role === 'marchand') return refus(409, 'Cet espace est celui d’un client d’agence.', { code: 'espace_marchand' });
  if (await d.suspendueParNous(tenantId)) return refus(409, 'Votre compte agence est suspendu : écrivez-nous.', { code: 'agence_suspendue' });
  const a = await d.abonnements.deLEspace(tenantId);
  if (a !== null && a.finiLe === null) return refus(409, 'Votre abonnement agence est déjà en cours.', { code: 'deja_agence' });
  if (offre === 'entreprise' || offre === 'business') {
    return refus(409, 'Cet espace a une offre sur mesure. Créez un nouvel espace pour votre agence, avec la même adresse e-mail.', { code: 'offre_manuelle' });
  }
  if (await d.formulePayee(tenantId)) {
    return refus(409, 'Cet espace paie déjà une formule. Créez un nouvel espace pour votre agence, avec la même adresse e-mail : vous gardez celui-ci.', { code: 'deja_abonne' });
  }
  return null;
}

/** Le verrou d'un achat : quelques appels à Stripe, largement. */
const DUREE_VERROU_ACHAT_MS = 60_000;

/** Ouvre la page de paiement de Stripe. `payeur` est l'utilisateur de la session. Le dernier clic gagne : une seule page payable. */
export async function ouvrirPaiementAgence(d: DepsPaiementAgence, tenantId: string, payeur: string): Promise<Issue<{ url: string }>> {
  const s: StripeConfigure | null = d.stripe;
  if (s === null || !agenceEnVente(d) || !(await d.payeurAutorise(payeur))) return AGENCE_INDISPONIBLE;
  const non = await refusDevenirAgence(d, tenantId);
  if (non !== null) return non;
  const prise = await d.verrous.prendre([[`agence.payer:${tenantId}`, DUREE_VERROU_ACHAT_MS]]);
  if (prise === null) return refus(409, 'Un paiement est déjà en cours d’ouverture : réessayez dans quelques secondes.', { code: 'paiement_en_cours' });
  try {
    if (!(await prixJustes(s, d.prix))) return PRIX_INCOHERENT;
    const customerId = await clientDeLEspace(d, s, tenantId);
    await expirerSessionsOuvertes(s.transport, { cle: s.cle, customerId, produit: PRODUIT_AGENCE });
    const session = await creerSessionAbonnement(s.transport, {
      cle: s.cle, tenantId, prix: d.prix.agence, customerId, produit: PRODUIT_AGENCE,
      urlSucces: `${page(d, 'agence')}?paiement=recu`, urlAbandon: `${page(d, 'agence')}?paiement=abandon`,
      idempotence: `agence-${tenantId}-${randomUUID()}`,
      // Une remise sur l'abonnement réduirait aussi les lignes des clients, ajoutées ensuite.
      codesPromo: false,
    });
    return { ok: true, valeur: { url: session.url } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    return refusDeStripe(err, tenantId, 'agence');
  } finally {
    await d.verrous.relacher(prise);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Relire, pour le webhook
// ---------------------------------------------------------------------------------------------------------------

export interface AgenceChezStripe extends Quantites { statut: string; finPrevueLe: Date | null; lignes: LigneAbonnement[] }

const somme = (lignes: readonly LigneAbonnement[], prix: string): number => lignes.filter((l) => l.prix === prix).reduce((n, l) => n + l.quantite, 0);

async function relire(s: Configure, prix: PrixAgence, abonnementId: string): Promise<AgenceChezStripe> {
  const a = await lireAbonnementStripe(s.transport, { cle: s.cle, abonnementId });
  return { statut: a.statut, finPrevueLe: a.finPrevueLe, lignes: a.lignes, solo: somme(a.lignes, prix.solo), pro: somme(a.lignes, prix.pro) };
}

/**
 * L'abonnement RELU chez Stripe : la charge d'un événement peut arriver après un plus récent. `null` : pas en vente ici, ou un
 * refus DURABLE de Stripe (l'équipe est prévenue). Une panne passagère lève : Stripe rejouera.
 */
export async function agenceChezStripe(
  d: { stripe: Configure | null; prix: PrixAgence; alerter(texte: string): Promise<void> }, abonnementId: string,
): Promise<AgenceChezStripe | null> {
  if (d.stripe === null || !agenceEnVente(d)) return null;
  try {
    return await relire(d.stripe, d.prix, abonnementId);
  } catch (err) {
    if (!(err instanceof StripeError) || err.status === null || err.status === 429 || err.status >= 500) throw err;
    journaliser('error', 'stripe_agence_illisible', { abonnement: abonnementId, status: err.status, code: err.code, err: err.message });
    await d.alerter(`Abonnement d'agence ${abonnementId} illisible chez Stripe (${err.status}) : à vérifier.`);
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Porter les clients sur la facture (la passe du worker)
// ---------------------------------------------------------------------------------------------------------------

export interface DepsPasseAgences {
  stripe: Configure | null;
  prix: PrixAgence;
  abonnements: Pick<PgAbonnementsAgenceStore, 'aFacturer' | 'noter' | 'finir' | 'aligner'>;
  /** Une suspension se dit à l'agence, une fois par abonnement (`creerAlertesAgence`). Ne lève jamais. */
  prevenirSuspension(tenantId: string, abonnementId: string): Promise<void>;
  alerter(cle: string, texte: string): void;
  now?: () => Date;
}

/** Les lignes à écrire pour qu'un prix porte exactement `voulu`. Une ligne en double (posée à la main) est retirée. */
function lignesPour(lignes: readonly LigneAbonnement[], prix: string, voulu: number): LignePosee[] {
  const [premiere, ...doublons] = lignes.filter((l) => l.prix === prix);
  const trop: LignePosee[] = doublons.map((l) => ({ id: l.id, quantite: 0 }));
  if (premiere === undefined) return voulu > 0 ? [{ prix, quantite: voulu }] : [];
  return premiere.quantite === voulu ? trop : [{ id: premiere.id, quantite: voulu }, ...trop];
}

/** Un abonnement : lu chez Stripe d'abord, écrit seulement s'il diffère. Rejouable : une réponse perdue se relit au tour suivant. */
async function porter(d: DepsPasseAgences, s: Configure, a: AFacturer): Promise<boolean> {
  const lu = await relire(s, d.prix, a.abonnementId);
  // Fini chez Stripe sans que son événement nous soit parvenu : la passe le rattrape.
  if (lu.statut === 'canceled' || lu.statut === 'unpaid' || lu.statut === 'incomplete_expired') {
    // Un `unpaid` reste vivant chez Stripe, qui le prélèverait encore : résilié là-bas aussi, comme par le webhook.
    if (lu.statut === 'unpaid') {
      await resilierImpaye({ stripe: s, alerter: async (texte) => d.alerter(`agence-resiliation:${a.abonnementId}`, texte) }, a.abonnementId, 'Abonnement d’agence');
    }
    await d.abonnements.finir(a.abonnementId, lu.statut === 'unpaid' ? 'impaye' : 'resiliation', (d.now ?? (() => new Date()))());
    return true;
  }
  if (lu.statut !== 'active') return false;
  if (somme(lu.lignes, d.prix.agence) < 1) {
    d.alerter(`agence-sans-ligne:${a.abonnementId}`, `L'abonnement d'agence ${a.abonnementId} (espace ${a.tenantId}) n'a plus sa ligne à 150 € chez Stripe : à régler à la main.`);
    return false;
  }
  const lignes = [...lignesPour(lu.lignes, d.prix.solo, a.voulu.solo), ...lignesPour(lu.lignes, d.prix.pro, a.voulu.pro)];
  if (lignes.length === 0) {
    await d.abonnements.noter(a.abonnementId, lu);
    return false;
  }
  if (!(await prixJustes(s, d.prix))) {
    d.alerter('agence-prix', 'Les prix de l’offre agence ne sont pas ceux attendus chez Stripe : les clients des agences ne sont plus portés sur leur facture.');
    return false;
  }
  const apres = await poserLignesAbonnement(s.transport, { cle: s.cle, abonnementId: a.abonnementId, lignes, idempotence: `agence-lignes-${randomUUID()}` });
  await d.abonnements.noter(a.abonnementId, { solo: somme(apres, d.prix.solo), pro: somme(apres, d.prix.pro), finPrevueLe: lu.finPrevueLe });
  return true;
}

/** La passe : les factures suivent les clients, puis l'état des agences suit leurs paiements. L'échec d'une agence n'arrête pas les autres. */
export async function porterLesClients(d: DepsPasseAgences): Promise<{ portes: number; echecs: number; suspendues: number; reprises: number }> {
  let portes = 0;
  let echecs = 0;
  const s = d.stripe;
  if (s !== null && agenceEnVente(d)) {
    for (const a of await d.abonnements.aFacturer()) {
      if (a.livemode !== s.livemode) continue;
      try {
        if (await porter(d, s, a)) portes += 1;
      } catch (err) {
        if (!(err instanceof StripeError)) throw err;
        echecs += 1;
        journaliser('error', 'agence_facture_non_portee', { tenantId: a.tenantId, abonnement: a.abonnementId, status: err.status, code: err.code, err: err.message });
        d.alerter(`agence-facture:${a.abonnementId}`, `La facture de l'agence ${a.tenantId} (${a.abonnementId}) ne suit plus ses clients : Stripe refuse (${err.status ?? 'réseau'}). Nouvel essai dans dix minutes.`);
      }
    }
  } else if ((await d.abonnements.aFacturer()).length > 0) {
    d.alerter('agence-non-reglee', 'Des agences paient leur abonnement, mais ce worker n’a pas les prix Stripe de l’offre agence (ou la clé) : leurs clients ne sont pas portés sur leur facture.');
  }
  const r = await d.abonnements.aligner(null);
  for (const g of r.suspendues) {
    await d.prevenirSuspension(g.tenantId, g.abonnementId);
    d.alerter(`agence-suspendue:${g.abonnementId}`, `Agence « ${g.nom} » suspendue, son abonnement n'est plus payé : ses clients sont en Free (espace ${g.tenantId}).`);
  }
  return { portes, echecs, suspendues: r.suspendues.length, reprises: r.reprises.length };
}
