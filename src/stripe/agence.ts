import { randomUUID } from 'node:crypto';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import type { AFacturer, PgAbonnementsAgenceStore, Quantites } from '../agences/abonnement.pg';
import { duCeMois, PRIX_AGENCE_HT_CENTIMES } from '../agences/prix';
import type { Config } from '../config';
import type { VerrousCourts } from '../db/verrous-courts';
import { refus, type Issue, type Refus } from '../lib/issue';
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
 * L'ABONNEMENT D'UNE AGENCE (0380, gratuit depuis la 0384) : une ligne à 0 €, qui porte sa carte, et une par client en Solo ou en
 * Pro dont le numéro est relié. Le premier est au prix normal (15 € ou 49 €, les prix de nos formules), les suivants au tarif
 * agence (10 € ou 30 €) ; puis une ligne de crédit par client qui l'a (20 €), et une par option prise
 * (`OPTIONS_AGENCE`), aux mêmes règles. Un abonnement À PART, sur le modèle des packs du Business (`./packs-business`).
 *
 * 🔴 PERSONNE NE VALIDE RIEN : l'agence s'ouvre seule, sans carte ; la carte s'exige avant d'inviter un client ou de lui donner
 * Solo ou Pro (`carteRequise`, `src/http/clients-agence.ts`). 🔴 LES QUANTITÉS SE RECALCULENT depuis la base
 * (`PgAbonnementsAgenceStore.aFacturer`), jamais un compteur : la passe du worker (`porterLesClients`) porte l'écart chez Stripe,
 * au prorata sur la facture suivante. Relier un numéro n'attend donc jamais un paiement. 🔴 UN MOIS ENTAMÉ EST DÛ (Julien, 24
 * décembre 2026) : un client retiré ou une formule baissée ne rend rien, et sa ligne reste jusqu'au dernier jour du mois payé.
 * Retirée tout de suite, un client parti puis revenu (Meta coupe son numéro, il le relie) paierait deux fois ; et la dernière ligne
 * payante partie, son retour ferait repartir un mois plein : Stripe facture aussitôt un abonnement qui passe de 0 € à un prix.
 */

/** La marque de l'abonnement d'agence sur la session et l'abonnement : le webhook l'aiguille sur elle. */
export const PRODUIT_AGENCE = 'agence';

/** Les cinq prix : la ligne à 0 €, les deux du tarif agence, et ceux de nos formules pour le premier client. `ligne` et `options` : vide, elle n'est pas en vente. */
export interface PrixAgence { agence: string; solo: string; pro: string; premier: { solo: string; pro: string }; ligne: string; options: Record<OptionAgence, string> }
/** Le même câblage pour l'API et le worker : l'un vend, l'autre facture, sur les mêmes prix. */
export const prixAgence = (c: Pick<Config, 'STRIPE_PRIX_AGENCE' | 'STRIPE_PRIX_AGENCE_SOLO' | 'STRIPE_PRIX_AGENCE_PRO' | 'STRIPE_PRIX_SOLO_MOIS' | 'STRIPE_PRIX_PRO_MOIS'
  | 'STRIPE_PRIX_AGENCE_LIGNE' | 'STRIPE_PRIX_AGENCE_SUPPORT' | 'STRIPE_PRIX_AGENCE_WIDGET'>): PrixAgence => ({
  agence: c.STRIPE_PRIX_AGENCE, solo: c.STRIPE_PRIX_AGENCE_SOLO, pro: c.STRIPE_PRIX_AGENCE_PRO,
  premier: { solo: c.STRIPE_PRIX_SOLO_MOIS, pro: c.STRIPE_PRIX_PRO_MOIS },
  ligne: c.STRIPE_PRIX_AGENCE_LIGNE,
  options: { support: c.STRIPE_PRIX_AGENCE_SUPPORT, widget: c.STRIPE_PRIX_AGENCE_WIDGET },
});
type Configure = { cle: string; livemode: boolean; transport: TransportStripe };

/** L'offre est-elle en vente ? Stripe câblé et les cinq prix posés (la configuration refuse les trois premiers l'un sans l'autre). */
export const agenceEnVente = (d: { stripe: unknown; prix: PrixAgence }): boolean =>
  d.stripe !== null && [d.prix.agence, d.prix.premier.solo, d.prix.premier.pro].every((p) => p !== '');

/** Les options en vente : celles qui ont leur prix. */
export const optionsEnVente = (prix: PrixAgence): OptionAgence[] => OPTIONS_AGENCE.filter((o) => prix.options[o] !== '');

const prixConnus = (p: PrixAgence): string[] => [p.agence, p.solo, p.pro, p.premier.solo, p.premier.pro, p.ligne, ...Object.values(p.options)].filter((x) => x !== '');

export const AGENCE_INDISPONIBLE = refus(503, 'L’offre agence n’est pas encore en vente.', { code: 'agence_indisponible' });
export const ESPACE_MARCHAND = refus(409, 'Cet espace est celui d’un client d’agence.', { code: 'espace_marchand' });
const PRIX_INCOHERENT = refus(422, 'L’offre agence est momentanément indisponible : son tarif est en cours de correction. Réessayez plus tard, ou contactez-nous.', { code: 'prix_incoherent' });

/** 🔴 Les prix relus chez Stripe AVANT d'écrire, ceux des options en vente compris : le bon montant HT, en euros, au mois. Sinon rien n'est créé. */
async function prixJustes(s: Configure, prix: PrixAgence): Promise<boolean> {
  const { premier, options, ligne, ...suivants } = PRIX_AGENCE_HT_CENTIMES;
  const attendus: Array<[string, number]> = [
    [prix.agence, suivants.agence], [prix.solo, suivants.solo], [prix.pro, suivants.pro], [prix.premier.solo, premier.solo], [prix.premier.pro, premier.pro],
    ...(prix.ligne === '' ? [] : [[prix.ligne, ligne] as [string, number]]),
    ...optionsEnVente(prix).map((o): [string, number] => [prix.options[o], options[o]]),
  ];
  const lus = await Promise.all(attendus.map(async ([id, attendu]) => {
    const p = await lirePrixStripe(s.transport, { cle: s.cle, prix: id });
    const juste = p.montantCentimes === attendu && p.devise === 'eur' && p.recurrence?.intervalle === 'month' && p.recurrence.nombre === 1;
    if (!juste) journaliser('error', 'stripe_prix_agence_incoherent', { prix: id, attendu, lu: p.montantCentimes, devise: p.devise, recurrence: p.recurrence });
    return juste;
  }));
  return lus.every(Boolean);
}

// ---------------------------------------------------------------------------------------------------------------
// S'ouvrir, et poser sa carte
// ---------------------------------------------------------------------------------------------------------------

export interface DepsPaiementAgence extends DepsPortail {
  prix: PrixAgence;
  abonnements: Pick<PgAbonnementsAgenceStore, 'deLEspace'>;
  /** L'offre relue SANS cache, et ce que l'espace est pour une agence. */
  offreDe(tenantId: string): Promise<{ offre: Offre; agence: { role: 'agence' | 'marchand' } | null }>;
  /** L'espace a-t-il déjà son WhatsApp à lui, relié à l'API ou à l'application ? */
  aUnNumero(tenantId: string): Promise<boolean>;
  /** Une agence que NOUS avons suspendue : payer ne la rouvrirait pas. */
  suspendueParNous(tenantId: string): Promise<boolean>;
  verrous: Pick<VerrousCourts, 'prendre' | 'relacher'>;
}

/**
 * Pourquoi cet espace ne peut pas être une agence, ou `null` : la page le dit avant de proposer de l'ouvrir. Une offre sur mesure
 * n'en est jamais une : l'IA de ses clients serait celle de son contrat.
 * 🔴 Un espace qui a DÉJÀ son numéro ou sa formule ne le devient pas : l'espace d'une agence n'achète aucune formule
 * (`refusDAchat`), et rien ne défait une agence. Son WhatsApp y resterait bloqué en Free à la fin de son essai.
 */
export async function refusDevenirAgence(d: Pick<DepsPaiementAgence, 'offreDe' | 'suspendueParNous' | 'aUnNumero'>, tenantId: string): Promise<Refus | null> {
  const { offre, agence } = await d.offreDe(tenantId);
  if (agence?.role === 'marchand') return ESPACE_MARCHAND;
  if (await d.suspendueParNous(tenantId)) return refus(409, 'Votre compte agence est suspendu : écrivez-nous.', { code: 'agence_suspendue' });
  if (offre === 'entreprise' || offre === 'business') {
    return refus(409, 'Cet espace a une offre sur mesure. Créez un nouvel espace pour votre agence, avec la même adresse e-mail.', { code: 'offre_manuelle' });
  }
  if (agence === null && (offre !== 'base' || await d.aUnNumero(tenantId))) {
    return refus(409, 'Cet espace a déjà son numéro WhatsApp ou sa formule. Créez un nouvel espace pour votre agence, avec la même adresse e-mail : vous gardez celui-ci.', { code: 'espace_occupe' });
  }
  return null;
}

/** Le verrou d'un achat : quelques appels à Stripe, largement. */
const DUREE_VERROU_ACHAT_MS = 60_000;

/** La page de Stripe où l'agence pose sa carte : 0 € ce jour-là. `payeur` est l'utilisateur de la session. Le dernier clic gagne. */
export async function ouvrirPaiementAgence(d: DepsPaiementAgence, tenantId: string, payeur: string): Promise<Issue<{ url: string }>> {
  const s: StripeConfigure | null = d.stripe;
  if (s === null || !agenceEnVente(d) || !(await d.payeurAutorise(payeur))) return AGENCE_INDISPONIBLE;
  const non = await refusDevenirAgence(d, tenantId);
  if (non !== null) return non;
  const a = await d.abonnements.deLEspace(tenantId);
  if (a !== null && a.finiLe === null) return refus(409, 'Votre carte est déjà enregistrée.', { code: 'deja_agence' });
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

export interface AgenceChezStripe extends Quantites { statut: string; finPrevueLe: Date | null; periodeFin: Date | null; detail: LigneAbonnement[] }

const somme = (lignes: readonly LigneAbonnement[], prix: string): number => lignes.filter((l) => l.prix === prix).reduce((n, l) => n + l.quantite, 0);

const quantites = (l: readonly LigneAbonnement[], prix: PrixAgence): Quantites => ({
  premier: somme(l, prix.premier.pro) > 0 ? 'pro' : somme(l, prix.premier.solo) > 0 ? 'solo' : null, solo: somme(l, prix.solo), pro: somme(l, prix.pro),
  lignes: prix.ligne === '' ? 0 : somme(l, prix.ligne),
  options: optionsEnVente(prix).filter((o) => somme(l, prix.options[o]) > 0),
});

async function relire(s: Configure, prix: PrixAgence, abonnementId: string): Promise<AgenceChezStripe> {
  const a = await lireAbonnementStripe(s.transport, { cle: s.cle, abonnementId });
  return { statut: a.statut, finPrevueLe: a.finPrevueLe, periodeFin: a.periodeFin, detail: a.lignes, ...quantites(a.lignes, prix) };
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

/** Une baisse se porte dans les dernières vingt-quatre heures du mois payé : la passe a la journée pour la poser avant le renouvellement. */
const BAISSE_AVANT_LA_FIN_MS = 86_400_000;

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
  if (somme(lu.detail, d.prix.agence) < 1) {
    d.alerter(`agence-sans-ligne:${a.abonnementId}`, `L'abonnement d'agence ${a.abonnementId} (espace ${a.tenantId}) n'a plus sa ligne à 0 € chez Stripe : à régler à la main.`);
    return false;
  }
  // Une ligne à un prix qui n'est plus le nôtre (une option retirée de la vente, une ligne posée à la main) : l'agence la paie, et rien ne
  // la montre ni ne l'arrête.
  const inconnues = lu.detail.filter((l) => l.quantite > 0 && !prixConnus(d.prix).includes(l.prix));
  if (inconnues.length > 0) d.alerter(`agence-ligne-inconnue:${a.abonnementId}`, `L'abonnement d'agence ${a.abonnementId} (espace ${a.tenantId}) porte chez Stripe une ligne que ce worker ne connaît pas : ${inconnues.map((l) => l.prix).join(', ')}. À retirer ou à remettre en vente.`);
  // Une option prise dont ce worker n'a pas le prix ne se facture pas : il est posé dans l'API seule, ou il a été retiré.
  const vendues = optionsEnVente(d.prix);
  const sansPrix = a.voulu.options.filter((o) => !vendues.includes(o));
  if (sansPrix.length > 0) d.alerter(`agence-option-sans-prix:${a.abonnementId}`, `L'agence ${a.tenantId} a pris une option que ce worker ne sait pas facturer, son prix Stripe manque : ${sansPrix.join(', ')}.`);
  const sansLigne = d.prix.ligne === '';
  if (sansLigne && a.lignesDuMois > 0) d.alerter(`agence-ligne-sans-prix:${a.abonnementId}`, `L'agence ${a.tenantId} a pris la ligne de crédit pour ${a.lignesDuMois} client(s), que ce worker ne sait pas facturer : STRIPE_PRIX_AGENCE_LIGNE manque.`);
  const voulu: Quantites = { ...a.voulu, lignes: sansLigne ? 0 : a.voulu.lignes, options: a.voulu.options.filter((o) => vendues.includes(o)) };
  const finDuMois = lu.periodeFin === null || lu.periodeFin.getTime() - (d.now ?? (() => new Date()))().getTime() <= BAISSE_AVANT_LA_FIN_MS;
  // Un ajout se paie tout de suite, au prorata ; une baisse attend la fin du mois payé, sans avoir. Jamais les deux d'un même geste.
  // 🔴 Une ligne de crédit arrêtée sert jusqu'à la fin du mois : elle garde sa place, celle d'un autre client s'y ajoute. Le dernier jour,
  // la baisse est peut-être déjà portée : la recompter la facturerait une seconde fois.
  const du = duCeMois(lu, finDuMois || sansLigne ? voulu : { ...voulu, lignes: a.lignesDuMois });
  const ajout = du !== lu;
  const { premier, solo, pro, lignes: nLignes, options } = ajout || !finDuMois ? du : voulu;
  const lignes = !ajout && !finDuMois ? [] : ([
    [d.prix.premier.solo, premier === 'solo' ? 1 : 0], [d.prix.premier.pro, premier === 'pro' ? 1 : 0], [d.prix.solo, solo], [d.prix.pro, pro],
    ...(sansLigne ? [] : [[d.prix.ligne, nLignes] as const]),
    ...vendues.map((o) => [d.prix.options[o], options.includes(o) ? 1 : 0] as const),
  ] as const).flatMap(([prix, n]) => lignesPour(lu.detail, prix, n));
  if (lignes.length === 0) {
    await d.abonnements.noter(a.abonnementId, lu);
    return false;
  }
  if (!(await prixJustes(s, d.prix))) {
    d.alerter('agence-prix', 'Les prix de l’offre agence ne sont pas ceux attendus chez Stripe : les clients des agences ne sont plus portés sur leur facture.');
    return false;
  }
  const apres = await poserLignesAbonnement(s.transport, { cle: s.cle, abonnementId: a.abonnementId, lignes, prorata: ajout, idempotence: `agence-lignes-${randomUUID()}` });
  await d.abonnements.noter(a.abonnementId, { ...quantites(apres, d.prix), finPrevueLe: lu.finPrevueLe });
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
    d.alerter('agence-non-reglee', 'Des agences ont des clients à facturer, mais ce worker n’a pas les prix Stripe de l’offre agence (ou la clé) : leurs clients ne sont pas portés sur leur facture.');
  }
  const r = await d.abonnements.aligner(null);
  for (const g of r.suspendues) {
    await d.prevenirSuspension(g.tenantId, g.abonnementId);
    d.alerter(`agence-suspendue:${g.abonnementId}`, `Agence « ${g.nom} » suspendue, son abonnement n'est plus payé : ses clients sont en Free (espace ${g.tenantId}).`);
  }
  return { portes, echecs, suspendues: r.suspendues.length, reprises: r.reprises.length };
}
