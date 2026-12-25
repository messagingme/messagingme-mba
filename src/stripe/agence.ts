import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import type { AbonnementAgence, AbonnementVendu, EtatDuCompte, PgAbonnementsAgenceStore, RaisonFinAgence, Vendu } from '../agences/abonnement.pg';
import { cleDe, gestesDuCompte, PRIX_AGENCE_HT_CENTIMES, vendusVoulus } from '../agences/prix';
import type { Config } from '../config';
import type { VerrousCourts } from '../db/verrous-courts';
import { refus, type Issue, type Refus } from '../lib/issue';
import { journaliser } from '../lib/journal';
import type { Offre } from '../offres/offres';
import { clientDeLEspace, page, refusDeStripe, type DepsPortail } from './abonnement';
import {
  changerFinAbonnement, changerPrixAbonnement, creerAbonnementAuMois, creerSessionAbonnement, expirerSessionsOuvertes, lireAbonnementStripe, lirePrixStripe,
  listerAbonnementsStripe, poserCarteParDefaut, StripeError, type AbonnementLu, type TransportStripe,
} from './client';
import { resilierImpaye } from './packs-business';
import type { StripeConfigure } from './paiement';

/**
 * CE QUE PAIE UNE AGENCE, chez Stripe (0380, un abonnement par chose vendue depuis la 0387) : un abonnement à 0 €, qui porte sa carte, puis
 * un par client en Solo ou en Pro dont le numéro est relié, un par ligne de crédit, un par option prise. Le premier client est au prix normal
 * (15 € ou 49 €, les prix de nos formules), les suivants au tarif agence (10 € ou 30 €).
 *
 * 🔴 CHAQUE CLIENT A SON MOIS (Julien, 25 décembre 2026), comme un Solo ou un Pro : ajouté le 10 avril, payé en entier jusqu'au 10 mai, puis
 * renouvelé. Une facture par client, à sa date ; un seul abonnement pour tous les remettrait à une date commune, donc au prorata. 🔴 UN MOIS
 * ENTAMÉ EST DÛ : un client retiré s'arrête à la fin de SON mois, sans avoir ; revenu avant, il continue sans rien payer de plus.
 *
 * 🔴 PERSONNE NE VALIDE RIEN : l'agence s'ouvre seule, sans carte ; la carte s'exige avant d'inviter un client ou de lui donner
 * Solo ou Pro (`carteRequise`, `src/http/clients-agence.ts`). 🔴 RIEN NE SE COMPTE À LA MAIN : la passe du worker (`porterLesClients`)
 * compare ce que l'agence a (`vendusVoulus`) à ce que Stripe dit qu'elle paie, et porte l'écart. Relier un numéro n'attend jamais un paiement.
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
      // Il est à 0 € : un code promo n'y servirait à rien.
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
// Relire, pour le webhook et pour la passe
// ---------------------------------------------------------------------------------------------------------------

/** Le prix chez Stripe de ce qui se vend ; vide : pas en vente ici. Le jumeau de `prixCentimes`. */
const prixDe = (p: PrixAgence, v: Vendu): string => (v.objet === 'client' ? (v.premier ? p.premier : p)[v.formule] : v.objet === 'ligne' ? p.ligne : p.options[v.objet]);

/** Ce que vend un abonnement, lu sur ses métadonnées et son prix ; `null` : celui de la carte ; `undefined` : illisible. */
function venduDe(prix: PrixAgence, a: Pick<AbonnementLu, 'metadonnees' | 'lignes'>): Vendu | null | undefined {
  const { objet = PRODUIT_AGENCE, client_id: brut } = a.metadonnees;
  if (objet === PRODUIT_AGENCE) return null;
  const option = OPTIONS_AGENCE.find((o) => o === objet);
  if (option !== undefined) return { objet: option };
  const clientId = z.uuid().safeParse(brut).data;
  if (clientId === undefined) return undefined;
  if (objet === 'ligne') return { objet, clientId };
  if (objet !== 'client') return undefined;
  const vendus = [true, false].flatMap((premier) => (['solo', 'pro'] as const).map((formule): Vendu => ({ objet, clientId, formule, premier })));
  return vendus.find((v) => a.lignes.some((l) => l.quantite > 0 && l.prix === prixDe(prix, v)));
}

export interface AgenceChezStripe { statut: string; vendu: Vendu | null | undefined; finPrevueLe: Date | null }

/**
 * L'abonnement RELU chez Stripe : la charge d'un événement peut arriver après un plus récent. `null` : pas en vente ici, ou un
 * refus DURABLE de Stripe (l'équipe est prévenue). Une panne passagère lève : Stripe rejouera.
 */
export async function agenceChezStripe(
  d: { stripe: Configure | null; prix: PrixAgence; alerter(texte: string): Promise<void> }, abonnementId: string,
): Promise<AgenceChezStripe | null> {
  if (d.stripe === null || !agenceEnVente(d)) return null;
  try {
    const a = await lireAbonnementStripe(d.stripe.transport, { cle: d.stripe.cle, abonnementId });
    return { statut: a.statut, vendu: venduDe(d.prix, a), finPrevueLe: a.finPrevueLe };
  } catch (err) {
    if (!(err instanceof StripeError) || err.status === null || err.status === 429 || err.status >= 500) throw err;
    journaliser('error', 'stripe_agence_illisible', { abonnement: abonnementId, status: err.status, code: err.code, err: err.message });
    await d.alerter(`Abonnement d'agence ${abonnementId} illisible chez Stripe (${err.status}) : à vérifier.`);
    return null;
  }
}

/** Les états où Stripe ne prélèvera plus. */
export const FINI_CHEZ_STRIPE: ReadonlySet<string> = new Set(['canceled', 'unpaid', 'incomplete_expired']);

/**
 * Un abonnement fini chez Stripe l'est chez nous. 🔴 Un impayé que Stripe abandonne finit aussi l'abonnement de la CARTE : elle est
 * refusée, l'agence en repose une (« Reprendre mon abonnement »), et rien de neuf ne se facture d'ici là.
 */
export async function finirChezNous(
  d: Pick<PgAbonnementsAgenceStore, 'finir' | 'deLEspace'> & { resilier(abonnementId: string): Promise<boolean> },
  abonnementId: string, raison: RaisonFinAgence, le: Date,
): Promise<AbonnementAgence | null> {
  const a = await d.finir(abonnementId, raison, le);
  if (a !== null && a.vendu !== null && a.finRaison === 'impaye') {
    const carte = await d.deLEspace(a.tenantId);
    if (carte !== null && carte.finiLe === null) {
      await d.finir(carte.abonnementId, 'impaye', le);
      await d.resilier(carte.abonnementId);
    }
  }
  return a;
}

// ---------------------------------------------------------------------------------------------------------------
// Suivre les clients (la passe du worker)
// ---------------------------------------------------------------------------------------------------------------

export interface DepsPasseAgences {
  stripe: Configure | null;
  prix: PrixAgence;
  abonnements: Pick<PgAbonnementsAgenceStore, 'comptes' | 'enregistrer' | 'majStatut' | 'noter' | 'finir' | 'deLEspace' | 'aligner'>;
  /** Le client Stripe de l'espace. */
  clients: { clientDe(tenantId: string, livemode: boolean): Promise<string | null> };
  verrous: Pick<VerrousCourts, 'prendre' | 'relacher'>;
  /** Une suspension se dit à l'agence, une fois par abonnement (`creerAlertesAgence`). Ne lève jamais. */
  prevenirSuspension(tenantId: string, abonnementId: string): Promise<void>;
  alerter(cle: string, texte: string): void;
  now?: () => Date;
}

/** Le mois d'un client commence une heure après : une erreur de l'agence se défait d'ici là sans rien payer. */
const DEBUT_DU_MOIS_MS = 3_600_000;
/** 🔴 Deux passes ensemble créeraient deux abonnements au même client : une seule écrit, le temps de cent gestes au plus. */
const DUREE_VERROU_PASSE_MS = 600_000;
const GESTES_PAR_PASSE = 100;

/** Les abonnements de l'agence tels que Stripe les dit, rangés chez nous. `null` : l'un d'eux est illisible, rien ne s'écrit (il serait facturé deux fois). */
async function relireLeCompte(d: DepsPasseAgences, s: Configure, e: EtatDuCompte, customerId: string): Promise<{ carte: boolean; vivants: AbonnementVendu[]; lus: Map<string, AbonnementLu> } | null> {
  const maintenant = d.now?.() ?? new Date();
  const resilier = (id: string) => resilierImpaye({ stripe: s, alerter: async (texte) => d.alerter(`agence-resiliation:${id}`, texte) }, id, 'Abonnement d’agence');
  const connus = new Set([...(e.maitre ? [e.maitre] : []), ...e.vivants].map((a) => a.abonnementId));
  const lus = new Map((await listerAbonnementsStripe(s.transport, { cle: s.cle, customerId }))
    .filter((a) => a.metadonnees.produit === PRODUIT_AGENCE && a.metadonnees.tenant_id === e.tenantId).map((a) => [a.id, a]));
  // Vivant chez nous, absent de sa liste : fini chez Stripe sans que son événement nous soit parvenu.
  for (const id of connus) if (!lus.has(id)) lus.set(id, await lireAbonnementStripe(s.transport, { cle: s.cle, abonnementId: id }));
  let carte = false;
  let refusee = false;
  let lisible = true;
  const vivants: AbonnementVendu[] = [];
  for (const a of lus.values()) {
    if (FINI_CHEZ_STRIPE.has(a.statut)) {
      if (!connus.has(a.id)) continue;
      // Un `unpaid` reste vivant chez Stripe, qui le prélèverait encore : résilié là-bas aussi, comme par le webhook.
      if (a.statut === 'unpaid') await resilier(a.id);
      const fini = await finirChezNous({ finir: (...x) => d.abonnements.finir(...x), deLEspace: (t) => d.abonnements.deLEspace(t), resilier }, a.id, a.statut === 'unpaid' ? 'impaye' : 'resiliation', maintenant);
      refusee ||= fini?.finRaison === 'impaye';
      continue;
    }
    const vendu = venduDe(d.prix, a);
    if (vendu === undefined) {
      lisible = false;
      d.alerter(`agence-abonnement-illisible:${a.id}`, `L'abonnement ${a.id} de l'agence ${e.tenantId} porte un prix ou un client que ce worker ne connaît pas : ses clients ne se facturent plus tant qu'il n'est pas réglé chez Stripe.`);
      continue;
    }
    if (!connus.has(a.id)) {
      // La réponse de Stripe s'était perdue : l'abonnement existe, il se range au lieu de se recréer.
      const { etat } = await d.abonnements.enregistrer({ tenantId: e.tenantId, abonnementId: a.id, livemode: s.livemode, vendu, periodeFin: null, finPrevueLe: a.finPrevueLe });
      if (etat !== 'enregistre') {
        d.alerter(`agence-${etat}:${a.id}`, `L'agence ${e.tenantId} paie l'abonnement ${a.id} chez Stripe, ${etat === 'doublon' ? 'en double d’un autre' : 'fini chez nous'} : à résilier à la main.`);
        continue;
      }
      if (a.statut === 'past_due') await d.abonnements.majStatut(a.id, 'en_retard', null);
    }
    let cartePosee = false;
    if (vendu === null) {
      // Découverte à l'instant (l'événement tarde) : `noter` la laisse neuve, la passe suivante la pose.
      if (e.carteNeuve && a.id === e.maitre?.abonnementId) {
        if (a.carte === null) {
          d.alerter(`agence-sans-carte:${a.id}`, `L'abonnement ${a.id} de l'agence ${e.tenantId} ne porte aucune carte chez Stripe : ses clients ne se facturent pas.`);
          continue;
        }
        await poserCarteParDefaut(s.transport, { cle: s.cle, customerId, carte: a.carte, idempotence: `agence-carte-${a.id}` });
        cartePosee = true;
      }
      carte ||= a.id === e.maitre?.abonnementId;
    } else {
      vivants.push({ abonnementId: a.id, livemode: s.livemode, vendu, finPrevueLe: a.finPrevueLe, nom: null, periodeFin: a.ancre !== null && a.ancre > maintenant ? null : a.periodeFin });
    }
    await d.abonnements.noter(a.id, { vendu, finPrevueLe: a.finPrevueLe }, cartePosee);
  }
  // Sa carte est refusée : rien de neuf ne s'y facture, même si elle a été lue avant l'impayé.
  return lisible ? { carte: carte && !refusee, vivants, lus } : null;
}

/** Une agence : lue chez Stripe d'abord, écrite seulement si elle diffère. Rejouable : une réponse perdue se relit au tour suivant. */
async function suivre(d: DepsPasseAgences, s: Configure, e: EtatDuCompte, refusee: (err: StripeError, quoi: string) => void): Promise<number> {
  const heure = (): number => (d.now?.() ?? new Date()).getTime();
  const gestesDe = (vivants: AbonnementVendu[], peutAjouter: boolean) =>
    gestesDuCompte(vendusVoulus({ ...e, vivants }), vivants, { peutAjouter: peutAjouter && !e.suspendue && e.maitre?.statut === 'actif', maintenant: heure() });
  // Rien à changer, et tout relu depuis moins d'un jour : aucun appel à Stripe.
  if (!e.aRelire && gestesDe(e.vivants, true).length === 0) return 0;
  const customerId = await d.clients.clientDe(e.tenantId, s.livemode);
  if (customerId === null) {
    d.alerter(`agence-sans-client:${e.tenantId}`, `L'agence ${e.tenantId} a un abonnement et aucun client Stripe chez nous : ses clients ne se facturent pas.`);
    return 0;
  }
  const prise = await d.verrous.prendre([[`agence.compte:${e.tenantId}`, DUREE_VERROU_PASSE_MS]]);
  if (prise === null) return 0;
  try {
    const compte = await relireLeCompte(d, s, e, customerId);
    if (compte === null) return 0;
    let gestes = gestesDe(compte.vivants, compte.carte).slice(0, GESTES_PAR_PASSE);
    if (gestes.some((g) => g.type === 'creer' || g.type === 'prix') && !(await prixJustes(s, d.prix))) {
      d.alerter('agence-prix', 'Les prix de l’offre agence ne sont pas ceux attendus chez Stripe : les nouveaux clients des agences ne se facturent plus.');
      gestes = gestes.filter((g) => g.type === 'arreter' || g.type === 'reprendre');
    }
    const noms = new Map(e.clients.map((c) => [c.id, c.nom]));
    let faits = 0;
    for (const g of gestes) {
      const vendu = g.type === 'creer' || g.type === 'prix' ? g.vendu : g.abonnement.vendu;
      // Écrites sur chaque facture : elle dit quelle formule elle paie.
      const formule: Record<string, string> = vendu.objet === 'client' ? { formule: vendu.formule } : {};
      const prix = prixDe(d.prix, vendu);
      if (prix === '' && g.type === 'creer') {
        d.alerter(`agence-sans-prix:${e.tenantId}:${vendu.objet}`, `L'agence ${e.tenantId} a pris « ${vendu.objet} », que ce worker ne sait pas facturer : son prix Stripe manque.`);
        continue;
      }
      try {
        if (g.type === 'creer') {
          const nom = 'clientId' in vendu ? (noms.get(vendu.clientId) ?? '').slice(0, 200) : '';
          const cree = await creerAbonnementAuMois(s.transport, {
            cle: s.cle, customerId, prix, debut: new Date(heure() + DEBUT_DU_MOIS_MS), idempotence: `agence-${cleDe(vendu)}-${randomUUID()}`,
            description: nom === '' ? vendu.objet : `${vendu.objet} : ${nom}`,
            metadonnees: { tenant_id: e.tenantId, produit: PRODUIT_AGENCE, objet: vendu.objet, ...formule, ...('clientId' in vendu ? { client_id: vendu.clientId, client_nom: nom } : {}) },
          });
          await d.abonnements.enregistrer({ tenantId: e.tenantId, abonnementId: cree.id, livemode: s.livemode, vendu, periodeFin: null, finPrevueLe: null });
        } else if (g.type === 'prix') {
          const ligne = compte.lus.get(g.abonnement.abonnementId)!.lignes[0]!;
          const a = await changerPrixAbonnement(s.transport, {
            cle: s.cle, abonnementId: g.abonnement.abonnementId, ligneId: ligne.id, prix, difference: g.difference, metadonnees: formule, idempotence: `agence-prix-${randomUUID()}`,
          });
          await d.abonnements.noter(a.id, { vendu, finPrevueLe: a.finPrevueLe });
        } else {
          const { finPrevueLe, finDatee } = await changerFinAbonnement(s.transport, {
            cle: s.cle, abonnementId: g.abonnement.abonnementId, resilier: g.type === 'arreter', idempotence: `agence-fin-${randomUUID()}`,
          });
          if (finDatee) d.alerter(`agence-fin-datee:${g.abonnement.abonnementId}`, `L'abonnement ${g.abonnement.abonnementId} de l'agence ${e.tenantId} a une fin posée à la main chez Stripe : à y retirer pour qu'il continue.`);
          await d.abonnements.noter(g.abonnement.abonnementId, { vendu, finPrevueLe });
        }
        faits += 1;
      } catch (err) {
        if (!(err instanceof StripeError)) throw err;
        refusee(err, `${g.type} ${cleDe(vendu)}`);
      }
    }
    return faits;
  } finally {
    await d.verrous.relacher(prise);
  }
}

/** La passe : les abonnements suivent les clients, puis l'état des agences suit leurs paiements. L'échec d'une agence n'arrête pas les autres. */
export async function porterLesClients(d: DepsPasseAgences): Promise<{ portes: number; echecs: number; suspendues: number; reprises: number }> {
  let portes = 0;
  let echecs = 0;
  const s = d.stripe;
  const comptes = await d.abonnements.comptes(null);
  if (s !== null && agenceEnVente(d)) {
    for (const e of comptes) {
      if ((e.maitre ?? e.vivants[0])?.livemode !== s.livemode) continue;
      const refusee = (err: StripeError, quoi: string): void => {
        echecs += 1;
        journaliser('error', 'agence_facture_non_portee', { tenantId: e.tenantId, quoi, status: err.status, code: err.code, err: err.message });
        d.alerter(`agence-facture:${e.tenantId}`, `La facturation de l'agence ${e.tenantId} ne suit plus ses clients : Stripe refuse (${err.status ?? 'réseau'}, ${quoi}). Nouvel essai dans dix minutes.`);
      };
      try {
        portes += await suivre(d, s, e, refusee);
      } catch (err) {
        if (!(err instanceof StripeError)) throw err;
        refusee(err, 'lecture');
      }
    }
  } else if (comptes.length > 0) {
    d.alerter('agence-non-reglee', 'Des agences ont des clients à facturer, mais ce worker n’a pas les prix Stripe de l’offre agence (ou la clé) : leurs clients ne se facturent pas.');
  }
  const r = await d.abonnements.aligner(null);
  for (const g of r.suspendues) {
    await d.prevenirSuspension(g.tenantId, g.abonnementId);
    d.alerter(`agence-suspendue:${g.abonnementId}`, `Agence « ${g.nom} » suspendue, son abonnement n'est plus payé : ses clients sont en Free (espace ${g.tenantId}).`);
  }
  return { portes, echecs, suspendues: r.suspendues.length, reprises: r.reprises.length };
}
