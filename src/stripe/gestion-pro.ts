import { randomUUID } from 'node:crypto';
import { changerFinAbonnement, LECTURE_AVANT_ENVOI, lireAbonnementStripe, listerFacturesStripe, StripeError, terminerEssaiStripe } from './client';
import type { DepsPaiement } from './paiement';
import { PRODUIT_AGENCE } from './agence';
import { PRODUIT_OPTION_WA } from './option-credit-whatsapp';
import { journaliser } from '../lib/journal';
import { refus, type Issue } from '../lib/issue';
import type { VerrousCourts } from '../db/verrous-courts';

/**
 * GÉRER LE PRO SANS QUITTER LA CONSOLE (2026-10-26, demande de Julien : « un lien clair » pour les factures et la
 * résiliation, tranché le même jour : les factures se LISTENT dans la console, la résiliation s'y FAIT). Le portail de
 * Stripe reste pour la carte bancaire.
 *
 * Même Stripe, mêmes clients et même règle du mode test que le paiement : en test, seul un exploitant (`payeurAutorise`).
 */
export type DepsGestionPro = Pick<DepsPaiement, 'stripe' | 'payeurAutorise'> & {
  clients: Pick<DepsPaiement['clients'], 'clientDe'>;
  /** Le Pro VIVANT de l'espace (`fini_le` nul), `null` sinon. */
  proVivant(tenantId: string): Promise<{ abonnementId: string } | null>;
  /**
   * La fin prévue relue chez Stripe, écrite comme `customer.subscription.updated` l'écrirait
   * (`PgAbonnementsOffreStore.modifier`) : l'écran est juste tout de suite, le webhook réécrit ensuite la même chose.
   */
  noterFinPrevue(abonnementId: string, finPrevueLe: Date | null): Promise<void>;
  /** Les identifiants Stripe des prix d'un siège (`STRIPE_PRIX_SIEGE_MOIS`, `_AN`) : le tarif sépare le Pro de ses sièges. */
  prixSiege: readonly string[];
  /**
   * Les identifiants Stripe des prix d'un pack de contacts (`STRIPE_PRIX_PACK_CONTACTS_MOIS`, `_AN`, 2026-11-24) : le tarif
   * sépare aussi le Pro de ses packs, sinon un Pro qui en a un n'aurait plus de prix lu (deux lignes hors sièges).
   */
  prixPacksContacts: readonly string[];
  /**
   * Les identifiants Stripe des prix des achats PONCTUELS (`STRIPE_PRIX_REFILL_*`, `STRIPE_PRIX_WA_*`) : leur facture ne porte
   * pas d'abonnement, c'est le prix de sa ligne qui dit si elle recharge le crédit IA ou la ligne de crédit.
   */
  prixAchats: { creditIa: readonly string[]; ligneCredit: readonly string[] };
};

/** Ce que le démarrage de la formule Pro avant la fin de son essai lit et écrit (révision du 2026-11-04, décision 6). */
export type DepsDemarrerPro = DepsGestionPro & {
  /** Le Pro vivant en base (`ResumePro`) : la fin de son essai et sa fin programmée ; `null` sans Pro. */
  resumeDuPro(tenantId: string): Promise<{ essaiFinLe: Date | null; finPrevueLe: Date | null } | null>;
  /**
   * `PgAbonnementsOffreStore.noterFinEssai` : la fin de l'essai avancée tout de suite, sans attendre le webhook, pour que
   * la formule se lise payée dans la foulée (l'onglet, la conversion dite au client). Le webhook réécrit la même fin.
   */
  noterFinEssai(abonnementId: string, finLe: Date): Promise<boolean>;
  /**
   * La conversion dite au client (lot C du Crédit WhatsApp, `signalerConversion`), APRÈS la fin notée : la facture payée
   * peut arriver au webhook avant cette écriture et y trouver l'essai encore en cours. Ne lève jamais.
   */
  signalerConversion(tenantId: string): Promise<void>;
  verrous: Pick<VerrousCourts, 'prendre' | 'relacher' | 'prolonger'>;
  maintenant?: () => number;
};

/** Le verrou d'un démarrage : le temps d'une relecture et d'un prélèvement chez Stripe, largement. */
const DUREE_VERROU_DEMARRAGE_MS = 60_000;

/** Une panne passagère de Stripe (réseau, 5xx, 429) : l'appelant la laisse remonter, pour qu'elle se rejoue. */
const passagere = (err: StripeError): boolean => err.status === null || err.status === 429 || err.status >= 500;

/**
 * LA FIN PRÉVUE DU PRO, RELUE CHEZ STRIPE, pour `customer.subscription.updated` (relecture du lot A, 2026-10-26). La charge
 * d'un événement peut arriver après un plus récent : « Résilier » puis « Annuler la résiliation » en quelques secondes, et
 * le premier événement, rejoué en retard, remettait une fin que Stripe n'avait plus (avec l'e-mail de la suite du numéro).
 * L'abonnement relu est l'état de maintenant. `undefined` : Stripe n'est pas configuré, ou il refuse durablement ; la charge
 * de l'événement sert alors, comme avant. Une panne passagère lève : le webhook échoue, Stripe rejouera.
 */
export async function finPrevueChezStripe(d: Pick<DepsGestionPro, 'stripe'>, abonnementId: string): Promise<Date | null | undefined> {
  const s = d.stripe;
  if (s === null) return undefined;
  try {
    return (await lireAbonnementStripe(s.transport, { cle: s.cle, abonnementId })).finPrevueLe;
  } catch (err) {
    if (!(err instanceof StripeError) || passagere(err)) throw err;
    journaliser('error', 'stripe_fin_prevue_illisible', { abonnementId, status: err.status, code: err.code, err: err.message });
    return undefined;
  }
}

/**
 * LE TARIF RÉEL DU PRO DE L'ESPACE, lu sur son abonnement chez Stripe (relecture du lot B, 2026-10-26) : la carte disait le
 * prix de la grille, qui n'est plus celui d'un abonné le jour où le tarif change. Le Pro et ses sièges, prix unitaires HT
 * avant remise ; `remise` dit qu'un code promo s'applique (les factures disent alors le montant payé). Une lecture à
 * l'ouverture de la page, jamais dans la vue de l'offre, lue à chaque page de la console.
 */
export interface TarifPro {
  /** Le prix HT du Pro par période, en centimes ; `null` si une ligne n'a pas de prix fixe. */
  proHtCentimes: number | null;
  /** Le prix HT d'un utilisateur payé en plus, par période ; `null` sans siège payé. */
  siegeHtCentimes: number | null;
  remise: boolean;
}

export async function tarifDuPro(d: DepsGestionPro, tenantId: string, payeur: string): Promise<Issue<TarifPro>> {
  const s = d.stripe;
  if (s === null || !(await d.payeurAutorise(payeur))) return GESTION_INDISPONIBLE;
  const pro = await d.proVivant(tenantId);
  if (pro === null) return refus(409, 'Cet espace n’a pas de Pro en cours.', { code: 'aucun_pro' });
  try {
    const a = await lireAbonnementStripe(s.transport, { cle: s.cle, abonnementId: pro.abonnementId });
    const estSiege = (prix: string): boolean => d.prixSiege.includes(prix);
    const lignesPro = a.lignes.filter((l) => !estSiege(l.prix) && !d.prixPacksContacts.includes(l.prix));
    const siege = a.lignes.find((l) => estSiege(l.prix) && l.quantite > 0);
    // UNE seule ligne hors sièges et packs, sinon pas de prix : après un changement de tarif, un siège à l’ancien prix n’est plus
    // reconnu et s'ajouterait au Pro (relecture du 2026-10-26). La console garde alors la grille.
    const seule = lignesPro.length === 1 ? lignesPro[0]! : null;
    const proHtCentimes = seule !== null && seule.montantCentimes !== null ? seule.montantCentimes * seule.quantite : null;
    return { ok: true, valeur: { proHtCentimes, siegeHtCentimes: siege?.montantCentimes ?? null, remise: a.remise } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    journaliser('error', 'stripe_tarif_pro_impossible', {
      tenantId, operation: err.operation, status: err.status, type: err.type, code: err.code, err: err.message,
    });
    return refus(422, 'Le tarif de votre abonnement n’a pas pu être lu chez Stripe.', { code: 'tarif_impossible' });
  }
}

export const GESTION_INDISPONIBLE = refus(503, 'la gestion de l’abonnement n’est pas encore disponible', { code: 'gestion_indisponible' });

/**
 * RÉSILIER LE PRO à la fin de la période payée (ou de l'essai), ou ANNULER cette résiliation tant que le Pro court. Rien
 * n'est remboursé : le Pro reste ouvert jusqu'à sa fin, puis l'espace repasse en Free (le webhook `deleted` le fait).
 */
export async function changerResiliationPro(
  d: DepsGestionPro, tenantId: string, resilier: boolean, payeur: string,
): Promise<Issue<{ finPrevueLe: string | null }>> {
  const s = d.stripe;
  if (s === null || !(await d.payeurAutorise(payeur))) return GESTION_INDISPONIBLE;
  const pro = await d.proVivant(tenantId);
  if (pro === null) return refus(409, 'Cet espace n’a pas de Pro en cours.', { code: 'aucun_pro' });
  try {
    const { finPrevueLe, finDatee } = await changerFinAbonnement(s.transport, {
      cle: s.cle, abonnementId: pro.abonnementId, resilier, idempotence: `resiliation-${pro.abonnementId}-${randomUUID()}`,
    });
    // Une fin datée, posée par nous au tableau de bord ou par la personne sur la page de Stripe : on ne la retire pas d'ici (la
    // facturation en dépend).
    if (finDatee) {
      journaliser('warn', 'pro_resiliation_datee_non_retiree', { tenantId, abonnementId: pro.abonnementId, finPrevueLe: finPrevueLe?.toISOString() ?? null });
      return refus(409, 'Cette résiliation a été posée hors de la console : retirez-la sur la page de Stripe, qu’ouvre « Changer de carte bancaire », ou contactez-nous.', { code: 'fin_datee' });
    }
    // 🔴 Stripe a changé : un échec d'écriture ici ne se dit pas en erreur au client. Le webhook réécrira la même fin.
    try {
      await d.noterFinPrevue(pro.abonnementId, finPrevueLe);
    } catch (err) {
      journaliser('error', 'pro_resiliation_non_ecrite', { tenantId, abonnementId: pro.abonnementId, err: err instanceof Error ? err.message : String(err) });
    }
    journaliser('info', resilier ? 'pro_resiliation_programmee' : 'pro_resiliation_annulee', {
      tenantId, abonnementId: pro.abonnementId, finPrevueLe: finPrevueLe?.toISOString() ?? null,
    });
    return { ok: true, valeur: { finPrevueLe: finPrevueLe?.toISOString() ?? null } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    // Le message de Stripe parle de NOTRE compte : au journal, jamais au navigateur.
    journaliser('error', 'stripe_resiliation_pro_impossible', {
      tenantId, resilier, operation: err.operation, status: err.status, type: err.type, code: err.code, err: err.message,
    });
    return refus(422, resilier
      ? 'La résiliation n’a pas pu être enregistrée chez Stripe. Réessayez dans un instant ; si cela persiste, contactez-nous.'
      : 'L’annulation de la résiliation n’a pas pu être enregistrée chez Stripe. Réessayez dans un instant ; si cela persiste, contactez-nous.',
    { code: 'resiliation_impossible' });
  }
}

/**
 * DÉMARRER LA FORMULE PRO MAINTENANT (révision du Crédit WhatsApp, 2026-11-04, décision 6) : un client en essai l'arrête
 * pour payer sa formule sans attendre ses 14 jours. L'option du Crédit WhatsApp ne l'attend pas : elle se prend dès le
 * début de l'essai (`optionPrenable`). Stripe prélève tout de suite la carte prise au début de l'essai ; s'il refuse, rien
 * ne change et l'essai continue. Un verrou par espace garde le double clic.
 * - 🟡 Une résiliation programmée refuse (jaune 2 de la relecture du lot A) : le client a dit ne pas vouloir de premier
 *   paiement, un clic ne le prélève pas. Annuler la résiliation d'abord.
 * - 🟡 Une issue INCONNUE chez Stripe (panne passagère, délai dépassé) GARDE le verrou, qui échoit seul (jaune 1) : le
 *   prélèvement est peut-être en cours, un second clic ne doit pas relire l'abonnement encore en essai et prélever deux fois.
 * - 🟡 `paye` : la facture de la période relue payée (jaune 4). Un prélèvement différé (SEPA) arrête l'essai sans être
 *   encore encaissé : la console ne l'annonce pas comme fait et n'enchaîne pas sur l'option.
 */
export async function demarrerProMaintenant(
  d: DepsDemarrerPro, tenantId: string, payeur: string,
): Promise<Issue<{ essaiFini: true; paye: boolean }>> {
  const s = d.stripe;
  if (s === null || !(await d.payeurAutorise(payeur))) return GESTION_INDISPONIBLE;
  const pro = await d.proVivant(tenantId);
  if (pro === null) return refus(409, 'Cet espace n’a pas de Pro en cours.', { code: 'aucun_pro' });
  const maintenant = (d.maintenant ?? Date.now)();
  const resume = await d.resumeDuPro(tenantId);
  const essai = resume?.essaiFinLe ?? null;
  if (essai === null || essai.getTime() <= maintenant) return PAS_EN_ESSAI;
  if (resume?.finPrevueLe != null) {
    return refus(409, 'Votre formule Pro est programmée pour s’arrêter à la fin de l’essai : annulez la résiliation pour la démarrer maintenant.', { code: 'resiliation_programmee' });
  }
  const prise = await d.verrous.prendre([[`pro.demarrer:${tenantId}`, DUREE_VERROU_DEMARRAGE_MS]]);
  if (prise === null) return refus(409, 'Le démarrage de votre formule Pro est déjà en cours.', { code: 'deja_en_cours' });
  let issueInconnue = false;
  try {
    let issue: 'paye' | 'en_attente' | 'pas_en_essai';
    try {
      issue = await terminerEssaiStripe(s.transport, {
        cle: s.cle, abonnementId: pro.abonnementId, idempotence: `essai-fini-${pro.abonnementId}-${randomUUID()}`,
      });
    } catch (err) {
      if (!(err instanceof StripeError)) throw err;
      // Le message de Stripe parle de NOTRE compte : au journal, jamais au navigateur.
      journaliser('error', 'stripe_demarrage_pro_impossible', {
        tenantId, abonnementId: pro.abonnementId, status: err.status, type: err.type, code: err.code, err: err.message,
      });
      if (err.status === 402) {
        return refus(402, 'Le paiement n’a pas abouti : votre essai continue. Mettez à jour votre carte depuis « Gérer mon abonnement », puis réessayez.', { code: 'paiement_refuse' });
      }
      if (passagere(err)) {
        issueInconnue = true;
        return refus(503, 'Notre prestataire de paiement n’a pas répondu. Rechargez la page dans un instant pour voir si votre formule a démarré.', { code: 'paiement_indisponible' });
      }
      // 🟡 Une réponse 200 illisible (un autre abonnement, l'essai pas arrêté, un corps hors schéma) : Stripe a sans doute
      // appliqué l'arrêt, l'issue est INCONNUE comme une panne, jamais un refus à retenter (jaune 4 du lot A5). Sauf celle de
      // la lecture d'AVANT l'envoi : rien n'est parti, le refus se retente (jaune 7 du lot B).
      if (err.status === 200 && err.code !== LECTURE_AVANT_ENVOI) {
        issueInconnue = true;
        return refus(503, 'La réponse de notre prestataire de paiement n’a pas pu être lue. Rechargez la page dans un instant pour voir si votre formule a démarré.', { code: 'demarrage_incertain' });
      }
      return refus(422, 'Le démarrage de votre formule Pro n’a pas pu être enregistré. Réessayez dans un instant ; si cela persiste, contactez-nous.', { code: 'demarrage_impossible' });
    }
    if (issue === 'pas_en_essai') return PAS_EN_ESSAI;
    // 🔴 Stripe a prélevé : un échec d'écriture ici ne se dit pas en erreur au client. Le webhook réécrira la fin.
    try {
      await d.noterFinEssai(pro.abonnementId, new Date(maintenant));
    } catch (err) {
      journaliser('error', 'pro_fin_essai_non_ecrite', { tenantId, abonnementId: pro.abonnementId, err: err instanceof Error ? err.message : String(err) });
    }
    if (issue === 'paye') await d.signalerConversion(tenantId);
    journaliser('info', 'pro_demarre_avant_la_fin_de_l_essai', { tenantId, abonnementId: pro.abonnementId, paye: issue === 'paye' });
    return { ok: true, valeur: { essaiFini: true, paye: issue === 'paye' } };
  } finally {
    // Une issue inconnue garde le verrou, repoussé d'une minute pleine depuis la réponse : il a couru pendant les appels,
    // jusqu'à deux fois 30 s, et aurait pu échoir à l'instant du 503 (jaune 5 du lot A5).
    if (issueInconnue) await d.verrous.prolonger(prise, DUREE_VERROU_DEMARRAGE_MS);
    else await d.verrous.relacher(prise);
  }
}

/** Un Pro déjà payé, en base ou relu chez Stripe : rien à démarrer, rien n'est prélevé. */
const PAS_EN_ESSAI = refus(409, 'Votre formule Pro est déjà payée.', { code: 'pas_en_essai' });

/** Combien de factures la console montre, les plus récentes : les autres restent sur le portail de Stripe. Une agence en a une par client et par mois. */
export const FACTURES_MONTREES = 100;

/**
 * Ce qu'une facture vend (2026-11-16, onglet Facturation) : un abonnement (Pro, numéro, option ligne de crédit) se lit sur ses
 * métadonnées, un achat ponctuel (recharge du crédit IA ou de la ligne de crédit) sur le prix de sa ligne. `autre` : rien de
 * reconnu, l'écran garde le libellé de Stripe.
 */
export type ObjetFacture = 'pro' | 'numero' | 'option_ligne_credit' | 'recharge_ligne_credit' | 'recharge_credit_ia' | 'agence' | 'autre';
export type StatutFacture = 'payee' | 'a_regler' | 'impayee' | 'annulee';

export interface FactureEspace {
  id: string;
  numero: string | null;
  le: string;
  /** Ce qu'elle facture : le Pro ou le numéro (métadonnées de l'abonnement), sinon `autre` et son libellé de Stripe. */
  objet: ObjetFacture;
  /** Une agence : ce que cette facture paie, et pour quel client, à son nom du jour où il a été pris. */
  vente: { objet: string; formule: string | null; client: string | null } | null;
  libelle: string | null;
  /** TTC, en centimes (négatif pour un avoir). */
  totalCentimes: number;
  /** Hors taxe, `null` quand Stripe ne le dit pas. */
  totalHtCentimes: number | null;
  devise: string;
  statut: StatutFacture;
  urlPage: string | null;
  urlPdf: string | null;
}

const STATUTS: Readonly<Record<string, StatutFacture>> = { paid: 'payee', open: 'a_regler', uncollectible: 'impayee', void: 'annulee' };

function objetDe(prix: DepsGestionPro['prixAchats'], produit: string | null, prixLigne: string | null): ObjetFacture {
  if (produit === 'pro' || produit === 'numero') return produit;
  if (produit === PRODUIT_AGENCE) return 'agence';
  if (produit === PRODUIT_OPTION_WA) return 'option_ligne_credit';
  if (prixLigne !== null && prix.ligneCredit.includes(prixLigne)) return 'recharge_ligne_credit';
  if (prixLigne !== null && prix.creditIa.includes(prixLigne)) return 'recharge_credit_ia';
  return 'autre';
}

/**
 * LES FACTURES DE L'ESPACE, Pro, numéro et recharges, les plus récentes d'abord. Les brouillons sont écartés (Stripe ne
 * les a pas encore émises), comme un statut inconnu. Sans client Stripe (l'espace n'a jamais payé) : une liste vide.
 * `plusSurStripe` : il y en a d'autres, plus anciennes, sur le portail.
 */
export async function facturesDeLEspace(
  d: DepsGestionPro, tenantId: string, payeur: string,
): Promise<Issue<{ factures: FactureEspace[]; plusSurStripe: boolean }>> {
  const s = d.stripe;
  if (s === null || !(await d.payeurAutorise(payeur))) return GESTION_INDISPONIBLE;
  const client = await d.clients.clientDe(tenantId, s.livemode);
  if (client === null) return { ok: true, valeur: { factures: [], plusSurStripe: false } };
  try {
    const r = await listerFacturesStripe(s.transport, { cle: s.cle, customerId: client, limite: FACTURES_MONTREES });
    if (r.ecartees > 0) journaliser('warn', 'stripe_factures_ecartees', { tenantId, ecartees: r.ecartees });
    const factures = r.factures.flatMap((f): FactureEspace[] => {
      const statut = f.statut === null ? undefined : STATUTS[f.statut];
      if (statut === undefined) return [];
      const objet = objetDe(d.prixAchats, f.produit, f.prix);
      return [{
        id: f.id, numero: f.numero, le: f.creeLe.toISOString(), objet, vente: objet === 'agence' && f.metadonnees.objet ? { objet: f.metadonnees.objet, formule: f.metadonnees.formule ?? null, client: f.metadonnees.client_nom || null } : null,
        libelle: f.libelle, totalCentimes: f.totalCentimes,
        totalHtCentimes: f.totalHtCentimes, devise: f.devise, statut, urlPage: f.urlPage, urlPdf: f.urlPdf,
      }];
    });
    return { ok: true, valeur: { factures, plusSurStripe: r.plus } };
  } catch (err) {
    if (!(err instanceof StripeError)) throw err;
    journaliser('error', 'stripe_factures_impossible', {
      tenantId, operation: err.operation, status: err.status, type: err.type, code: err.code, err: err.message,
    });
    return refus(422, 'Vos factures n’ont pas pu être lues chez Stripe. Réessayez dans un instant.', { code: 'factures_impossible' });
  }
}
