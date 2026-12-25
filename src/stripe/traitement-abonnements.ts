import { z } from 'zod';
import { journaliser } from '../lib/journal';
import type { FinDuPro } from '../offres/numero-inclus';
import type { PgAbonnementsOffreStore, PeriodiciteOffre, RaisonFinOffre } from '../offres/abonnements-offre.pg';
import type { PgAbonnementsNumeroStore } from './abonnements.pg';
import type { PgOptionsCreditStore, RaisonFinOption } from '../credit-whatsapp/options.pg';
import { arretDesLignes } from '../credit-whatsapp/etat-ligne';
import type { CasFinDeDroit, IssueFinDeDroitOption } from './option-credit-whatsapp';
import type { PgPacksBusinessStore, RaisonFinPacks } from '../offres/packs-business.pg';
import type { PgAbonnementsAgenceStore, RaisonFinAgence } from '../agences/abonnement.pg';
import { DELAI_IMPAYE_AGENCE_JOURS } from '../agences/prix';
import { FINI_CHEZ_STRIPE, finirChezNous, PRODUIT_AGENCE, type AgenceChezStripe } from './agence';
import { PACKS_BUSINESS_MAX, PRODUIT_PACKS_BUSINESS, type IssueFinDeDroitPacks } from './packs-business';
import { CONTACTS_PAR_PACK, type FormulePayee } from '../offres/offres';
import type { FinDuProDescendu } from './descente-solo';
import { MARGE_FIN_PREVUE_MS } from '../offres/numero-inclus';
import { finPrevueDe } from './client';
import { lienTableauStripe } from './liens';

/**
 * L'e-mail de l'arrêt de l'option se dit dans les jours qui suivent sa fin, pas au-delà (relecture du lot C5, jaune 4) :
 * Stripe rejoue un webhook en échec pendant trois jours, un rejeu doit encore le dire ; un événement plus tardif (une
 * métadonnée retouchée sur l'abonnement résilié, un événement renvoyé à la main) ne le dit plus.
 */
export const FENETRE_ARRET_JOURS = 3;
const JOUR_MS = 24 * 3600 * 1000;

/**
 * Le traitement des événements Stripe qui décrivent le cycle de vie du Pro ou du numéro fourni. La route garde le
 * protocole HTTP (signature, enveloppe et mode) ; ce module reconnaît les abonnements, interprète leurs objets et
 * applique leurs transitions. Les pannes inattendues remontent : Stripe doit alors rejouer l'événement.
 */

export interface DepsTraitementAbonnements {
  /**
   * L'abonnement du numéro fourni : l'enregistrement atomique de l'abonnement et du numéro, ses changements de statut,
   * l'alerte d'exploitation et la reprise des campagnes suspendues quand le paiement rend le numéro.
   */
  numero: Pick<PgAbonnementsNumeroStore, 'enregistrer' | 'majStatut' | 'noterFinPrevue'> & {
    alerter(texte: string): Promise<void>;
    reprendreCampagnes(tenantId: string): Promise<void>;
    /**
     * L'offre de l'espace inclut-elle le numéro (Pro, Business, Entreprise ; `droits.limites.numeroInclus`) ? L'alerte de
     * fin de l'abonnement du numéro seul le dit (jaune 10 de la relecture de A) : un Business le couvre sans Pro vivant.
     */
    inclusDansLOffre(tenantId: string): Promise<boolean>;
    /**
     * Le numéro payé pendant l'essai du Pro (lot 2 du 2026-11-17, `surNumeroPayePendantLEssai`) : la remise de 3,50 € posée
     * sur le Pro en essai de l'espace, une seule fois. Appelé à chaque enregistrement de l'abonnement, rejeu compris ; ne
     * lève que sur une panne de base (un refus de Stripe prévient Julien).
     */
    deduireDeLEssai(tenantId: string, abonnementId: string): Promise<unknown>;
  };
  /**
   * Le Pro : son abonnement, l'invalidation immédiate du cache de l'offre, les alertes et les effets rejouables du
   * numéro inclus. `surPassageEnPro` et `surFinDuPro` sont appelés à chaque événement concerné, rejeux compris.
   */
  pro: Pick<PgAbonnementsOffreStore, 'enregistrer' | 'majStatut' | 'modifier' | 'finir' | 'vivant' | 'formuleDe'> & {
    invalider(tenantId: string): void;
    alerter(texte: string): Promise<void>;
    /**
     * `arreterLeNumeroSeul` faux pendant l'essai de 14 jours (spec offres v2) : l'abonnement du numéro payé à part ne
     * s'arrête qu'à la première facture payée non nulle, sinon un essai abandonné ferait perdre son numéro au client.
     */
    surPassageEnPro(tenantId: string, o: { arreterLeNumeroSeul: boolean; factureId?: string }): Promise<void>;
    /**
     * Une formule payée termine l'essai sans carte de l'espace (`PgEssaisStore.terminer`, 2026-12-17) : sa fin ramenée à
     * maintenant et marquée traitée, pour que le worker n'annonce jamais « retour en Free » à qui vient de payer.
     */
    terminerEssaiSansCarte(tenantId: string): Promise<void>;
    surFinDuPro(f: FinDuPro): Promise<unknown>;
    /**
     * La formule d'un prix de l'abonnement d'offre (spec Solo, lot 1b) : `solo` ou `pro` pour un des quatre prix configurés,
     * `null` pour tout autre (un siège, un pack, un prix inconnu). La montée du Solo au Pro se lit ainsi sur le prix.
     */
    formuleDuPrix(prix: string): FormulePayee | null;
    /** Le Solo créé à la fin d'un Pro descendu (`creerSoloApresDescente`, décision de Julien du 2026-12-16). */
    creerSoloApresDescente(f: FinDuProDescendu): Promise<unknown>;
    /**
     * 🔴 Les sièges payés du Pro, RELUS CHEZ STRIPE (spec offres v2, livraison 7) : la charge d'un événement peut arriver
     * après un plus récent, et un nombre de sièges trop bas gèlerait un membre payé. `null` : les sièges ne sont pas en
     * vente (rien à relire), ceux déjà notés restent. Une panne de Stripe lève : le webhook échoue, Stripe rejouera.
     */
    siegesChezStripe(abonnementId: string): Promise<number | null>;
    /**
     * 🔴 Les packs de contacts du Pro, RELUS CHEZ STRIPE de même (`packsContactsChezStripe`, 2026-11-24) : un nombre trop
     * bas ferait refuser des créations et des entrants à un espace qui a payé. `null` : pas en vente, ceux notés restent.
     */
    packsContactsChezStripe(abonnementId: string): Promise<number | null>;
    /**
     * 🔴 La fin prévue du Pro, RELUE CHEZ STRIPE (`finPrevueChezStripe`, 2026-10-26) : un événement en retard ne remet pas
     * une fin que la console vient de retirer. `undefined` : rien de relu, la charge de l'événement sert. Une panne de
     * Stripe lève : le webhook échoue, Stripe rejouera.
     */
    finPrevueChezStripe(abonnementId: string): Promise<Date | null | undefined>;
  };
  /**
   * L'option du Crédit WhatsApp (lot 4a, `src/stripe/option-credit-whatsapp.ts`) : son abonnement, ses places RELUES chez
   * Stripe à chaque événement (la charge peut arriver après un plus récent), l'arrêt de ses lignes à sa fin, et sa fin de
   * droit jouée après la fin du Pro. 🔴 Aiguillée AVANT le numéro, qui acquitte en silence ce qu'il ne reconnaît pas.
   */
  option: Pick<PgOptionsCreditStore, 'enregistrer' | 'majStatut' | 'noterPlaces' | 'finir' | 'vivante' | 'finieLe'> & {
    /** `optionChezStripe` : `null` quand rien n'est à relire (l'option pas en vente, ou un refus durable, Julien prévenu). */
    chezStripe(abonnementId: string): Promise<{ statut: string; places: number; finPrevueLe: Date | null } | null>;
    /** `PgLignesCreditStore.arreterLesLignesDeLOption` : rend le nombre de lignes arrêtées. */
    arreterLesLignes(tenantId: string): Promise<number>;
    /** L'espace est-il une Entreprise (illimitée), l'offre relue SANS cache ? Ses lignes ne dépendent alors d'aucune option. */
    illimite(tenantId: string): Promise<boolean>;
    /**
     * `PgLignesCreditStore.relancerLesLignesDeLOption` : une option reprise relance les lignes que la fin de la précédente
     * avait arrêtées (relecture du lot 4a, jaune 4). Rend le nombre de lignes relancées.
     */
    relancerLesLignes(tenantId: string): Promise<number>;
    /** `PgNumeroDelieStore.leverPausesLigneCredit` : les campagnes en pause faute de ligne active repartent (jaune 6). */
    reprendreCampagnes(tenantId: string): Promise<number>;
    /**
     * `resilierOptionChezStripe` : un impayé que Stripe abandonne en `unpaid` laisse l'abonnement vivant chez lui, qui le
     * prélèverait encore (jaune 3). `false` quand Stripe ne l'a pas résilié, relu (Julien prévenu) ; ne lève jamais sur une
     * erreur de Stripe, la fin s'écrit quand même (relecture du lot C5, jaune 3).
     */
    resilier(abonnementId: string): Promise<boolean>;
    /**
     * `finDeDroitOption` : l'option sans offre qui y donne droit se résilie, ses lignes arrêtées. Jouée après la fin d'un
     * Pro (`fin_de_droit`), et à l'enregistrement d'une option (`payee_sans_droit` : une option payée sans droit ne relance
     * rien ; ses admins le savent par e-mail une fois résiliée, sinon Julien les prévient). Rejouable, une à la fois par
     * espace et par cas ; rend l'issue, `garde_son_droit` quand une offre y donne encore droit, `en_cours` quand une autre
     * la joue. 🔴 `cas` est transmis tel quel au câblage : une flèche qui ne le recevrait pas l'avalerait en silence.
     */
    finDeDroit(tenantId: string, cas: CasFinDeDroit): Promise<IssueFinDeDroitOption>;
    alerter(texte: string): Promise<void>;
    /**
     * `PgLignesCreditStore.lignesDeLEspace` : les lignes en cours de l'espace, relues après l'arrêt. Leur ÉTAT décide
     * l'e-mail de l'arrêt (`arretDesLignes`, la règle de l'onglet), pas ce qu'un appel a arrêté (lot C, jaunes 2 et 4).
     */
    lignes(tenantId: string): Promise<ReadonlyArray<{ origine: 'ops' | 'option'; arreteeLe: Date | string | null }>>;
    /**
     * La prise de l'option serait-elle acceptée maintenant (`repriseOuverte`, l'offre relue SANS cache) ? « Reprenez
     * l'option » ne se dit qu'alors (lot C, jaune 5) : jamais à un Pro en retard, ni à un Pro dont la fin programmée est
     * passée (son avis pas encore traité).
     */
    repriseOuverte(tenantId: string): Promise<boolean>;
    /**
     * L'option est-elle en vente (`optionEnVente`) ? Hors vente (son prix retiré), l'e-mail de l'arrêt ne part pas : il
     * dirait « reprenez l'option » ; l'alerte à Julien le dit (relecture du lot C5, jaune 5).
     */
    enVente(): boolean;
    /** L'e-mail de l'arrêt aux admins (lot C, moment 3, `creerOptionArretee`), une fois par abonnement. Ne lève jamais. */
    prevenirArret(tenantId: string, abonnementId: string): Promise<void>;
  };
  /**
   * Les packs de contacts du Business (2026-11-26, `src/stripe/packs-business.ts`) : leur abonnement à part, ses packs RELUS
   * chez Stripe à chaque événement (la charge peut arriver après un plus récent), le cache de l'offre vidé à chaque écriture
   * (la limite de contacts en dépend), et leur fin de droit quand ils sont payés sans Business. 🔴 Aiguillés AVANT le
   * numéro, qui acquitte en silence ce qu'il ne reconnaît pas.
   */
  packsBusiness: Pick<PgPacksBusinessStore, 'enregistrer' | 'majStatut' | 'noterPacks' | 'finir'> & {
    /** `packsBusinessChezStripe` : `null` quand rien n'est à relire (pas en vente, ou un refus durable, l'équipe prévenue). */
    chezStripe(abonnementId: string): Promise<{ statut: string; packs: number } | null>;
    /** `resilierPacksChezStripe` : un impayé que Stripe abandonne en `unpaid` reste vivant chez lui. Ne lève jamais sur Stripe. */
    resilier(abonnementId: string): Promise<boolean>;
    /**
     * `finDeDroitPacks` : des packs payés alors que l'espace n'est plus en Business se résilient (`payee_sans_droit`). Rend
     * `garde_son_droit` pour un Business. 🔴 `cas` est transmis tel quel au câblage.
     */
    finDeDroit(tenantId: string, cas: CasFinDeDroit): Promise<IssueFinDeDroitPacks>;
    /** Le cache de l'offre de CETTE copie : la limite de contacts suit les packs tout de suite ici, en moins de 30 s ailleurs. */
    invalider(tenantId: string): void;
    alerter(texte: string): Promise<void>;
  };
  /**
   * Les abonnements d'une agence (0380, `src/stripe/agence.ts`) : celui de sa carte, un par client, par ligne de crédit et par option.
   * L'un d'eux impayé, elle est suspendue au bout de quatorze jours ; repayé, elle se rouvre. Personne n'intervient. 🔴 Aiguillés AVANT
   * le numéro, comme les packs.
   */
  agence: Pick<PgAbonnementsAgenceStore, 'enregistrer' | 'majStatut' | 'noter' | 'finir' | 'deLEspace' | 'ouvrir' | 'aligner' | 'facturePayee'> & {
    /** `agenceChezStripe` : `null` quand rien ne se relit (pas en vente, ou un refus durable, l'équipe prévenue). */
    chezStripe(abonnementId: string): Promise<AgenceChezStripe | null>;
    /** Un impayé que Stripe abandonne en `unpaid` reste vivant chez lui. Ne lève jamais sur Stripe. */
    resilier(abonnementId: string): Promise<boolean>;
    /** Le cache de l'offre de CETTE copie : une suspension y vaut tout de suite, en moins de 30 s ailleurs. */
    invalider(tenantId: string): void;
    /** L'e-mail d'un renouvellement refusé, une fois par facture ; `coupure`, le jour de la suspension. Ne lève jamais. */
    prevenirRefus(tenantId: string, factureId: string, coupure: Date): Promise<void>;
    prevenirSuspension(tenantId: string, abonnementId: string): Promise<void>;
    alerter(texte: string): Promise<void>;
  };
  /**
   * L'e-mail aux admins d'un renouvellement refusé (lot 7, livraison B), une fois par facture : Stripe réessaie la même
   * facture, et chaque essai raté redonne un `invoice.payment_failed`. Ne lève jamais (`creerPaiementRefuse`).
   */
  paiementRefuse(p: { tenantId: string; offre: 'pro' | 'numero' | 'option_credit_whatsapp'; factureId: string }): Promise<void>;
  /**
   * La conversion de nos publicités (pixel, lot 2, `src/pub/`) : le premier paiement RÉEL de l'offre d'un espace. Appelé à
   * chaque facture payée non nulle, rejeux compris : la réservation en garde une par espace. Ne lève jamais.
   */
  signalerPro(p: { tenantId: string; montantCentimes: number; devise: string }): Promise<void>;
  /**
   * La conversion dite au client (lot C du Crédit WhatsApp, moment 2, `signalerConversionDuPro`) : appelée à chaque facture
   * de période payée de la formule Pro et à chaque mise à jour d'un Pro actif ; elle se borne à son moment (la fenêtre qui
   * suit la formule devenue payée), relit l'état et ne laisse partir qu'un e-mail par occasion. Ne lève jamais.
   */
  signalerConversion(tenantId: string): Promise<void>;
  now?: () => number;
}

export interface EvenementStripeVerifie {
  id: string;
  type: string;
  livemode: boolean;
  objet: unknown;
}

export type IssueTraitementAbonnement =
  | { issue: 'non_abonnement' }
  | { issue: 'acquitte' }
  | { issue: 'illisible'; domaine: 'pro' | 'numero' | 'option' | 'packs' | 'agence' };

const NON_ABONNEMENT = { issue: 'non_abonnement' } as const;
const ACQUITTE = { issue: 'acquitte' } as const;

/** Les événements toujours confiés au traitement des abonnements. Une session Checkout doit d'abord être reconnue. */
const TYPES_ABONNEMENT = new Set([
  'invoice.paid', 'invoice.payment_failed', 'customer.subscription.deleted', 'customer.subscription.updated',
]);

/** Une session d'abonnement du numéro fourni. */
const sessionNumeroSchema = z.object({
  id: z.string().min(1),
  mode: z.literal('subscription'),
  payment_status: z.string(),
  subscription: z.union([z.string().startsWith('sub_'), z.object({ id: z.string().startsWith('sub_') })]),
  metadata: z.object({ tenant_id: z.uuid(), produit: z.literal('numero') }),
});

/**
 * Une facture Stripe `2025-11-17.clover` : l'abonnement et ses métadonnées sont sous
 * `parent.subscription_details`, la fin de la période payée sur ses lignes.
 */
const factureSchema = z.object({
  id: z.string().startsWith('in_'),
  parent: z.object({
    subscription_details: z.object({
      subscription: z.union([z.string(), z.object({ id: z.string() })]),
      metadata: z.record(z.string(), z.string()).nullable().optional(),
    }).nullable().optional(),
  }).nullable().optional(),
  lines: z.object({
    data: z.array(z.object({
      period: z.object({ end: z.number().int() }).optional(),
      /** Ce qui a produit la ligne (version « basil » et après) : un prorata le dit sur son parent, une période non. */
      parent: z.object({
        subscription_item_details: z.object({ proration: z.boolean().optional() }).nullable().optional(),
      }).nullable().optional(),
    })),
  }).optional(),
  /** Le montant réellement payé, en centimes : 0 pour la facture qui ouvre un essai (spec offres v2). */
  amount_paid: z.number().int().optional(),
  /** La devise de la facture, en minuscules chez Stripe (`eur`). */
  currency: z.string().optional(),
  /** `subscription_create` (l'essai qui s'ouvre), `subscription_cycle` (une période payée, après l'essai), etc. */
  billing_reason: z.string().nullable().optional(),
  /** Le moment du paiement (secondes) : une facture réglée APRÈS la fin d'une option est à rembourser, pas avant. */
  status_transitions: z.object({ paid_at: z.number().int().nullable().optional() }).nullable().optional(),
});

/** Une facture payée qui mène à l'enregistrement d'une option : son montant (centimes) et son moment de paiement. */
interface FacturePayee {
  centimes: number;
  payeLe: Date | null;
}

const abonnementNumeroSchema = z.object({ id: z.string().startsWith('sub_') });

/** La fin programmée vit à la racine ou sur les lignes de l'abonnement selon le geste effectué dans Stripe. */
const abonnementNumeroModifieSchema = z.object({
  id: z.string().startsWith('sub_'),
  cancel_at: z.number().int().nullable().optional(),
  cancel_at_period_end: z.boolean().optional(),
  items: z.object({ data: z.array(z.object({ current_period_end: z.number().int().optional() })) }).optional(),
  metadata: z.record(z.string(), z.string()).nullable().optional(),
});

const metaNumeroSchema = z.object({ tenant_id: z.uuid(), produit: z.literal('numero') });
/** La périodicité est posée à la création puis peut être relue sur le prix après un changement dans le portail. */
/**
 * `essai` : posé par `ouvrirPro` sur la session ET l'abonnement d'un essai de 14 jours (spec offres v2) ; chaque événement
 * le porte donc, quel que soit l'ordre où Stripe les livre.
 */
const metaProSchema = z.object({
  tenant_id: z.uuid(), produit: z.literal('pro'), periodicite: z.enum(['mois', 'an']).optional(), essai: z.string().optional(),
  /**
   * La formule (spec Solo, 2026-12-16) : `solo` posé par `ouvrirPro` sur la session ET l'abonnement d'un Solo ; absente, le
   * Pro (les abonnements d'avant le Solo). Une valeur inconnue rend l'objet illisible : jamais un Solo lu comme un Pro.
   */
  formule: z.enum(['pro', 'solo']).optional(),
});
const estEssai = (m: { essai?: string }): boolean => m.essai !== undefined && m.essai !== '';
/** Les jours d'essai que porte la marque (`essai: '14'`), un entier positif ; sinon `null`. */
const joursEssai = (m: { essai?: string }): number | null => {
  const n = Number(m.essai);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * La marque du Pro suffit à aiguiller vers ce chemin : un objet marqué mais mal formé doit être refusé en 422, jamais
 * tomber silencieusement dans le traitement du numéro ou de la recharge.
 */
const marqueProSchema = z.object({ metadata: z.object({ produit: z.literal('pro') }) });
const factureMarqueeProSchema = z.object({ parent: z.object({ subscription_details: marqueProSchema }) });

const sessionProSchema = z.object({
  id: z.string().min(1),
  mode: z.literal('subscription'),
  payment_status: z.string(),
  subscription: z.union([z.string().startsWith('sub_'), z.object({ id: z.string().startsWith('sub_') })]),
  /** La première facture de l'abonnement (2026-12-17) : la remise du numéro payé pendant l'essai sans carte s'y lit. */
  invoice: z.union([z.string().startsWith('in_'), z.object({ id: z.string().startsWith('in_') })]).nullable().optional(),
  metadata: metaProSchema,
});

const abonnementProSchema = z.object({
  id: z.string().startsWith('sub_'),
  metadata: metaProSchema,
  /** `trialing` pendant l'essai ; `incomplete` à la création d'un abonnement pas encore payé (rien n'est enregistré). */
  status: z.string().optional(),
  trial_end: z.number().int().nullable().optional(),
  cancel_at: z.number().int().nullable().optional(),
  cancel_at_period_end: z.boolean().optional(),
  ended_at: z.number().int().nullable().optional(),
  cancellation_details: z.object({ reason: z.string().nullable().optional() }).nullable().optional(),
  items: z.object({
    data: z.array(z.object({
      current_period_end: z.number().int().optional(),
      price: z.object({ id: z.string().optional(), recurring: z.object({ interval: z.string() }).nullable().optional() }).optional(),
    })),
  }).optional(),
  // Le client et la carte sont repris pour recréer le numéro seul à la fin du Pro.
  customer: z.union([z.string(), z.object({ id: z.string() })]).nullable().optional(),
  default_payment_method: z.union([z.string(), z.object({ id: z.string() })]).nullable().optional(),
});

const PERIODICITE_DE_STRIPE: Readonly<Record<string, PeriodiciteOffre>> = { month: 'mois', year: 'an' };
const idDe = (v: string | { id: string }): string => (typeof v === 'string' ? v : v.id);
const raisonDeLaFin = (reason: string | null | undefined): RaisonFinOffre =>
  (reason === 'payment_failed' || reason === 'payment_disputed' ? 'impaye' : 'resiliation');

function espaceDisparu(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23503';
}

function objetDuPro(type: string, objet: unknown): boolean {
  return (type.startsWith('invoice.') ? factureMarqueeProSchema : marqueProSchema).safeParse(objet).success;
}

/**
 * L'option du Crédit WhatsApp (lot 4a) : sa marque suffit à l'aiguiller, comme le Pro. Un objet marqué mais mal formé est
 * refusé en 422, jamais confié au numéro, qui l'acquitterait en silence.
 */
const marqueOptionSchema = z.object({ metadata: z.object({ produit: z.literal('option_credit_whatsapp') }) });
const factureMarqueeOptionSchema = z.object({ parent: z.object({ subscription_details: marqueOptionSchema }) });
const metaOptionSchema = z.object({ tenant_id: z.uuid(), produit: z.literal('option_credit_whatsapp') });
const sessionOptionSchema = z.object({
  id: z.string().min(1),
  mode: z.literal('subscription'),
  payment_status: z.string(),
  subscription: z.union([z.string().startsWith('sub_'), z.object({ id: z.string().startsWith('sub_') })]),
  metadata: metaOptionSchema,
});
const abonnementOptionSchema = z.object({
  id: z.string().startsWith('sub_'),
  metadata: metaOptionSchema,
  cancellation_details: z.object({ reason: z.string().nullable().optional() }).nullable().optional(),
  ended_at: z.number().int().nullable().optional(),
});

function objetDeLOption(type: string, objet: unknown): boolean {
  return (type.startsWith('invoice.') ? factureMarqueeOptionSchema : marqueOptionSchema).safeParse(objet).success;
}

/**
 * Les packs de contacts du Business (2026-11-26) : leur marque suffit à les aiguiller, comme l'option. Un objet marqué mais
 * mal formé est refusé en 422, jamais confié au numéro, qui l'acquitterait en silence.
 */
const marquePacksSchema = z.object({ metadata: z.object({ produit: z.literal(PRODUIT_PACKS_BUSINESS) }) });
const factureMarqueePacksSchema = z.object({ parent: z.object({ subscription_details: marquePacksSchema }) });
const metaPacksSchema = z.object({ tenant_id: z.uuid(), produit: z.literal(PRODUIT_PACKS_BUSINESS) });
const sessionPacksSchema = z.object({
  id: z.string().min(1),
  mode: z.literal('subscription'),
  payment_status: z.string(),
  subscription: z.union([z.string().startsWith('sub_'), z.object({ id: z.string().startsWith('sub_') })]),
  metadata: metaPacksSchema,
});
const abonnementPacksSchema = z.object({
  id: z.string().startsWith('sub_'),
  metadata: metaPacksSchema,
  cancellation_details: z.object({ reason: z.string().nullable().optional() }).nullable().optional(),
  ended_at: z.number().int().nullable().optional(),
});

function objetDesPacks(type: string, objet: unknown): boolean {
  return (type.startsWith('invoice.') ? factureMarqueePacksSchema : marquePacksSchema).safeParse(objet).success;
}

/** L'abonnement d'une agence (0380) : sa marque suffit à l'aiguiller ; mal formé, 422, jamais confié au numéro. */
const marqueAgenceSchema = z.object({ metadata: z.object({ produit: z.literal(PRODUIT_AGENCE) }) });
const factureMarqueeAgenceSchema = z.object({ parent: z.object({ subscription_details: marqueAgenceSchema }) });
/** `objet`, `client_id` et `formule` : ce qu'il vend, absents de celui de la carte. */
const metaAgenceSchema = z.object({ tenant_id: z.uuid(), produit: z.literal(PRODUIT_AGENCE), objet: z.string().optional(), client_id: z.string().optional(), formule: z.string().optional() });
const sessionAgenceSchema = sessionPacksSchema.extend({ metadata: metaAgenceSchema });
const abonnementAgenceSchema = abonnementPacksSchema.extend({ metadata: metaAgenceSchema });

function objetDeLAgence(type: string, objet: unknown): boolean {
  return (type.startsWith('invoice.') ? factureMarqueeAgenceSchema : marqueAgenceSchema).safeParse(objet).success;
}

/** Les places d'une option, bornées comme en base (1 à 20). Une quantité posée à la main hors bornes est ramenée. */
const PLACES_MIN = 1;
const PLACES_MAX = 20;

export function creerTraitementAbonnements(deps: DepsTraitementAbonnements) {
  const maintenant = deps.now ?? (() => Date.now());

  function concerne(e: Pick<EvenementStripeVerifie, 'type' | 'objet'>): boolean {
    return TYPES_ABONNEMENT.has(e.type)
      // La création d'un abonnement du Pro (essai de 14 jours) ; celle du numéro ne nous apprend rien.
      || (e.type === 'customer.subscription.created' && objetDuPro(e.type, e.objet))
      || (e.type === 'checkout.session.completed'
        && (sessionNumeroSchema.safeParse(e.objet).success || objetDuPro(e.type, e.objet) || objetDeLOption(e.type, e.objet)
          || objetDesPacks(e.type, e.objet) || objetDeLAgence(e.type, e.objet)));
  }

  function illisible(e: EvenementStripeVerifie, domaine: 'pro' | 'numero' | 'option' | 'packs' | 'agence'): IssueTraitementAbonnement {
    const cle = {
      pro: 'stripe_pro_illisible', numero: 'stripe_abonnement_illisible', option: 'stripe_option_wa_illisible', packs: 'stripe_packs_business_illisible',
      agence: 'stripe_agence_illisible',
    } as const;
    journaliser('error', cle[domaine], { evenement: e.id, type: e.type });
    return { issue: 'illisible', domaine };
  }

  async function enregistrerNumero(a: {
    tenantId: string;
    abonnementId: string;
    livemode: boolean;
    periodeFin: Date | null;
  }): Promise<void> {
    let issue: Awaited<ReturnType<typeof deps.numero.enregistrer>>;
    try {
      issue = await deps.numero.enregistrer(a);
    } catch (err) {
      // Un espace supprimé peut encore être facturé. La clé étrangère ne guérira pas au rejeu : acquitter et alerter.
      if (!espaceDisparu(err)) throw err;
      journaliser('error', 'stripe_abonnement_espace_disparu', {
        tenantId: a.tenantId, abonnement: a.abonnementId, livemode: a.livemode,
      });
      await deps.numero.alerter(`L'espace supprimé ${a.tenantId} paie encore son abonnement ${a.abonnementId} : à résilier chez Stripe. ${lienTableauStripe('subscriptions', a.abonnementId, a.livemode)}`);
      return;
    }
    // Un réabonnement payé rend le numéro : les campagnes en pause sur sa suspension repartent.
    if (issue.etat === 'enregistre') await deps.numero.reprendreCampagnes(a.tenantId);
    // Payé pendant l'essai du Pro (lot 2 du 2026-11-17) : ses 3,50 € se déduisent de la première facture du Pro. Rejouable.
    if (issue.etat === 'enregistre') await deps.numero.deduireDeLEssai(a.tenantId, a.abonnementId);
    if (issue.etat === 'doublon') {
      await deps.numero.alerter(`Abonnement en double : ${a.abonnementId} pour l'espace ${a.tenantId}, qui en a déjà un. À annuler et rembourser chez Stripe. Tant qu'il ne l'est pas, chacune de ses factures redonne cette alerte.`);
    } else if (issue.etat === 'enregistre' && issue.numero === null) {
      await deps.numero.alerter(`URGENT : l'espace ${a.tenantId} a payé son numéro (${a.abonnementId}) mais la réserve est vide. Déclare un numéro dans /ops : il lui sera attribué.`);
    }
  }

  async function traiterPro(e: EvenementStripeVerifie): Promise<IssueTraitementAbonnement> {
    /**
     * `essai` : le Pro court sans facture payée (essai de 14 jours) ; il ouvre tout, mais n'arrête pas l'abonnement du
     * numéro payé à part, ce que fera la première facture payée non nulle.
     */
    const enregistrer = async (a: {
      tenantId: string;
      abonnementId: string;
      periodicite: PeriodiciteOffre;
      formule: FormulePayee;
      periodeFin: Date | null;
      essaiFinLe?: Date | null;
      /** Une fin d'essai approchée, qui ne remplit qu'un vide en base (`PgAbonnementsOffreStore.enregistrer`). */
      essaiFinProvisoire?: Date | null;
    }, essai = false, factureId?: string): Promise<void> => {
      let issue: Awaited<ReturnType<typeof deps.pro.enregistrer>>;
      try {
        issue = await deps.pro.enregistrer({ ...a, livemode: e.livemode });
      } catch (err) {
        // Même politique que le numéro pour un espace supprimé : ce 23503 est définitif, donc alerte et acquittement.
        if (!espaceDisparu(err)) throw err;
        journaliser('error', 'stripe_pro_espace_disparu', {
          tenantId: a.tenantId, abonnement: a.abonnementId, livemode: e.livemode,
        });
        await deps.pro.alerter(`L'espace supprimé ${a.tenantId} paie encore son Pro ${a.abonnementId} : à résilier chez Stripe. ${lienTableauStripe('subscriptions', a.abonnementId, e.livemode)}`);
        return;
      }
      if (issue.etat === 'enregistre') {
        deps.pro.invalider(issue.tenantId);
        if (issue.nouveau) {
          const rythme = a.periodicite === 'an' ? 'annuel' : 'mensuel';
          const nom = a.formule === 'solo' ? 'Solo' : 'Pro';
          await deps.pro.alerter(essai
            ? `Nouveau ${nom} en essai : espace ${issue.tenantId} (${a.abonnementId}, ${rythme}${a.essaiFinLe ? `, fin de l'essai le ${a.essaiFinLe.toISOString().slice(0, 10)}` : ''}).`
            : `Nouveau ${nom} : espace ${issue.tenantId} (${a.abonnementId}, ${rythme}).`);
        }
        // Rejouable : une panne du premier passage ne doit jamais perdre l'effet sur le numéro inclus.
        // 🔴 Jamais pour un Solo (spec du 2026-12-16) : il n'inclut pas le numéro fourni, dont l'abonnement payé à part doit
        // continuer. L'arrêter couperait un numéro que plus rien ne paie.
        // L'essai sans carte de l'espace s'arrête là : la formule est payée (rejouable, sans effet hors essai).
        await deps.pro.terminerEssaiSansCarte(issue.tenantId);
        // 🔴 La facture payée part avec le passage (2026-12-17) : un numéro payé pendant l'essai sans carte a sa remise sur
        // elle ; sans la facture, le passage ajouterait l'avoir au prorata, et le numéro serait remboursé deux fois.
        if (a.formule === 'pro') await deps.pro.surPassageEnPro(issue.tenantId, { arreterLeNumeroSeul: !essai, ...(factureId ? { factureId } : {}) });
      } else if (issue.etat === 'doublon') {
        await deps.pro.alerter(`${a.formule === 'solo' ? 'Solo' : 'Pro'} en double : ${a.abonnementId} pour l'espace ${a.tenantId}, qui a déjà un abonnement d'offre vivant. À annuler et rembourser chez Stripe.`);
      }
    };

    if (e.type === 'checkout.session.completed') {
      const lu = sessionProSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'pro');
      if (lu.data.payment_status !== 'paid' && lu.data.payment_status !== 'no_payment_required') return ACQUITTE;
      // 🟡 La session d'un essai ne dit pas sa fin : arrivée avant la création de l'abonnement, elle laissait l'essai sans
      // fin, lu « payé dès le départ » (jaune 3 de la relecture du lot A). Une fin provisoire, maintenant plus les jours de
      // la marque, remplit ce vide ; la création de l'abonnement écrit la fin exacte.
      const jours = joursEssai(lu.data.metadata);
      await enregistrer({
        tenantId: lu.data.metadata.tenant_id,
        abonnementId: idDe(lu.data.subscription),
        periodicite: lu.data.metadata.periodicite ?? 'mois',
        formule: lu.data.metadata.formule ?? 'pro',
        periodeFin: null,
        ...(jours === null ? {} : { essaiFinProvisoire: new Date(maintenant() + jours * 86_400_000) }),
      }, estEssai(lu.data.metadata), lu.data.invoice ? idDe(lu.data.invoice) : undefined);
      return ACQUITTE;
    }

    // La création de l'abonnement (spec offres v2) : celle d'un ESSAI porte sa fin, et peut arriver avant la session : elle
    // suffit alors à faire le Pro. Tout autre statut attend sa facture payée, comme avant : un abonnement `active` peut
    // l'être avant l'encaissement (un prélèvement SEPA en cours), et `incomplete` ne l'est pas encore.
    if (e.type === 'customer.subscription.created') {
      const lu = abonnementProSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'pro');
      if (lu.data.status !== 'trialing') return ACQUITTE;
      const lignes = lu.data.items?.data ?? [];
      const fins = lignes.map((l) => l.current_period_end).filter((v): v is number => typeof v === 'number');
      const intervalle = lignes.map((l) => l.price?.recurring?.interval).find((v): v is string => typeof v === 'string');
      await enregistrer({
        tenantId: lu.data.metadata.tenant_id,
        abonnementId: lu.data.id,
        periodicite: lu.data.metadata.periodicite ?? (intervalle ? PERIODICITE_DE_STRIPE[intervalle] : undefined) ?? 'mois',
        formule: lu.data.metadata.formule ?? 'pro',
        periodeFin: fins.length > 0 ? new Date(Math.max(...fins) * 1000) : null,
        essaiFinLe: lu.data.trial_end ? new Date(lu.data.trial_end * 1000) : null,
        // Un abonnement en essai l'est même sans notre marque : le numéro payé à part n'est jamais arrêté pendant un essai.
      }, true);
      return ACQUITTE;
    }

    if (e.type === 'customer.subscription.updated' || e.type === 'customer.subscription.deleted') {
      const lu = abonnementProSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'pro');
      const lignes = lu.data.items?.data ?? [];
      if (e.type === 'customer.subscription.deleted') {
        const fin = lu.data.ended_at ? new Date(lu.data.ended_at * 1000) : new Date(maintenant());
        const raison = raisonDeLaFin(lu.data.cancellation_details?.reason);
        const a = await deps.pro.finir(lu.data.id, raison, fin);
        if (a) {
          deps.pro.invalider(a.tenantId);
          if (a.premiereFin) {
            await deps.pro.alerter(`${a.formule === 'solo' ? 'Solo' : 'Pro'} terminé (${raison === 'impaye' ? 'impayé' : 'résiliation'}) : espace ${a.tenantId} (${a.abonnementId}). L'espace revient en Free.`);
          }
          // La première raison et la première date, gardées en base, prévalent lors des rejeux.
          // 🔴 Pas pour un Solo : il n'a jamais couvert le numéro fourni (son abonnement payé à part court toujours), il n'y a
          // rien à recréer ni à porter à sa fin.
          if (a.formule === 'pro') await deps.pro.surFinDuPro({
            tenantId: a.tenantId,
            abonnementPro: a.abonnementId,
            livemode: e.livemode,
            raison: a.finRaison ?? raison,
            finiLe: a.finiLe ?? fin,
            rendreNumero: a.rendreNumero,
            finPrevueLe: a.finPrevueLe,
            customerId: lu.data.customer ? idDe(lu.data.customer) : null,
            carte: lu.data.default_payment_method ? idDe(lu.data.default_payment_method) : null,
          });
          // La descente en Solo (lot 1b) : ce Pro a été résilié pour descendre. Après le numéro (recréé en numéro seul sur la
          // même carte), le Solo est créé sur elle. Une résiliation pour impayé ne crée rien : la carte vient d'être refusée.
          // Et seulement à la fin PRÉVUE (jaune de la relecture du lot 1b, la règle même du numéro seul recréé) : un Pro arrêté
          // tout de suite, à la main, n'est pas une descente annoncée.
          const finAnnoncee = a.finPrevueLe !== null && (a.finiLe ?? fin).getTime() >= a.finPrevueLe.getTime() - MARGE_FIN_PREVUE_MS;
          if (a.formule === 'pro' && a.descenteSolo && (a.finRaison ?? raison) === 'resiliation' && finAnnoncee) {
            await deps.pro.creerSoloApresDescente({
              tenantId: a.tenantId, abonnementPro: a.abonnementId, livemode: e.livemode, periodicite: a.periodicite,
              customerId: lu.data.customer ? idDe(lu.data.customer) : null,
              carte: lu.data.default_payment_method ? idDe(lu.data.default_payment_method) : null,
            });
          }
          // L'option du Crédit WhatsApp que plus aucune offre ne permet (ni Business ni Entreprise) se résilie (lot 4a).
          await deps.option.finDeDroit(a.tenantId, 'fin_de_droit');
        }
        return ACQUITTE;
      }
      const intervalle = lignes.map((l) => l.price?.recurring?.interval).find((v): v is string => typeof v === 'string');
      // La formule lue sur le prix (lot 1b) : la seule trace d'une montée du Solo au Pro, qui change le prix du même abonnement.
      const formule = lignes.map((l) => (l.price?.id ? deps.pro.formuleDuPrix(l.price.id) : null)).find((f): f is FormulePayee => f !== null);
      const sieges = await deps.pro.siegesChezStripe(lu.data.id);
      const packsContacts = await deps.pro.packsContactsChezStripe(lu.data.id);
      // La fin RELUE chez Stripe, l'état de maintenant : un événement en retard ne remet pas une fin retirée depuis. Lue en
      // DERNIER, au plus près de l'écriture. Sans relecture, la charge, par le même calcul que la résiliation de la console.
      const relue = await deps.pro.finPrevueChezStripe(lu.data.id);
      const finPrevue = relue === undefined ? finPrevueDe(lu.data) : relue;
      // 🔴 La montée du Solo au Pro (lot 1b) : le Pro inclut le numéro fourni, l'abonnement payé à part s'arrête avec un avoir.
      // Le passage part AVANT d'écrire la formule (rouge 3 de la relecture du lot 1b) : s'il échoue, rien n'est écrit et le
      // rejeu de Stripe le refait ; écrit après, un échec l'aurait perdu pour toujours. Il est rejouable (un numéro seul
      // déjà arrêté n'est pas arrêté deux fois).
      const monte = formule === 'pro' && (await deps.pro.formuleDe(lu.data.id)) === 'solo';
      if (monte) await deps.pro.surPassageEnPro(lu.data.metadata.tenant_id, { arreterLeNumeroSeul: true });
      const a = await deps.pro.modifier(lu.data.id, {
        finPrevueLe: finPrevue,
        periodicite: intervalle ? (PERIODICITE_DE_STRIPE[intervalle] ?? null) : null,
        ...(sieges !== null ? { sieges } : {}),
        ...(packsContacts !== null ? { packsContacts } : {}),
        // La fin de l'essai, quel que soit le statut : un essai écourté (par la console ou au tableau de bord) rend un
        // abonnement actif dont la fin d'essai a avancé (révision du 2026-11-04, décision 6). Une fin déjà passée en base
        // ne recule plus : un avis en retard, encore « en essai », ne rouvre pas l'essai (`PgAbonnementsOffreStore.modifier`).
        ...(lu.data.trial_end ? { essaiFinLe: new Date(lu.data.trial_end * 1000) } : {}),
        // La formule ne fait que monter (le magasin ignore toute autre) : seul le prix du Pro est transmis.
        ...(formule === 'pro' ? { formule } : {}),
      });
      if (a) deps.pro.invalider(a.tenantId);
      // L'alerte de la montée, une fois : au changement réel noté en base (la formule d'avant, verrouillée).
      if (a && a.formuleAvant === 'solo' && a.formule === 'pro') {
        await deps.pro.alerter(`Solo passé en Pro : espace ${a.tenantId} (${a.abonnementId}).`);
      }
      // Un Pro dont le prix redevient celui du Solo sur le MÊME abonnement n'arrive jamais par nos chemins (la descente résilie,
      // puis crée un Solo) : un événement ancien, ou un prix changé à la main chez Stripe. La formule ne redescend pas.
      if (a && a.formule === 'pro' && formule === 'solo') {
        journaliser('warn', 'pro_prix_solo_ignore', { tenantId: a.tenantId, abonnement: a.abonnementId });
      }
      // La conversion rattrapée (jaune 6 de la relecture du lot C) : un essai écourté au tableau de bord de Stripe, ou une fin
      // d'essai que le démarrage n'a pas pu écrire, ne se voient que par cette mise à jour. La fenêtre la borne.
      if (a && lu.data.status === 'active') await deps.signalerConversion(a.tenantId);
      return ACQUITTE;
    }

    const lu = factureSchema.safeParse(e.objet);
    const details = lu.success ? lu.data.parent?.subscription_details : null;
    const meta = metaProSchema.safeParse(details?.metadata ?? {});
    if (!lu.success || !details || !meta.success) return illisible(e, 'pro');
    const abonnementId = idDe(details.subscription);
    const fins = (lu.data.lines?.data ?? []).map((l) => l.period?.end).filter((v): v is number => typeof v === 'number');
    const finFacture = fins.length > 0 ? new Date(Math.max(...fins) * 1000) : null;
    if (e.type === 'invoice.payment_failed') {
      // 🔴 Le prorata d'un siège refusé (livraison 7) : le changement attendait ce paiement et n'est pas appliqué. Le Pro
      // reste payé à jour ; le mettre en retard enverrait aux admins l'e-mail d'un renouvellement qui n'a pas eu lieu.
      if (lu.data.billing_reason === 'subscription_update') return ACQUITTE;
      const a = await deps.pro.majStatut(abonnementId, 'en_retard', null, finFacture);
      if (a) {
        deps.pro.invalider(a.tenantId);
        // Vraie pour toute offre effective : une Entreprise ou un Business qui garde un Pro n'y revient pas en Free, et
        // leurs admins n'ont pas d'e-mail (`paiementRefuse` se tait hors Pro et Solo) ; reste un Pro superflu (relecture du lot
        // V12, jaune 4).
        await deps.pro.alerter(`Renouvellement du Pro échoué : espace ${a.tenantId} (${a.abonnementId}). Stripe réessaie ; sans paiement, le Pro s'arrêtera et l'espace reviendra en Free, sauf s'il est en Entreprise ou en Business (un Pro superflu, à résilier chez Stripe : ses admins n'ont pas d'e-mail).`);
        // Seulement un Pro EN RETARD : un échec livré après la fin (Stripe ne garantit pas l'ordre) ne prévient pas.
        if (a.statut === 'en_retard') await deps.paiementRefuse({ tenantId: a.tenantId, offre: 'pro', factureId: lu.data.id });
      }
      return ACQUITTE;
    }
    // 🔴 L'essai (spec offres v2) : la facture à 0 € qui l'ouvre n'arrête rien ; la PREMIÈRE facture payée non nulle
    // arrête l'abonnement du numéro payé à part (rejouable, comme tout passage en Pro). Une facture de CYCLE payée l'arrête
    // aussi, même à 0 € (rouge 1 de la relecture) : un code promo à 100 % ferait sinon prélever le numéro seul en silence.
    // Un essai abandonné ne produit jamais de facture de cycle payée.
    // Le prorata d'un siège (`subscription_update`, livraison 7) n'est jamais le premier paiement du Pro : pendant l'essai il
    // vaut 0 €, mais on ne le confie pas à Stripe (Y12 de la relecture).
    // 🔴 Sauf l'essai ÉCOURTÉ (`trial_end=now`, révision du 2026-11-04) : Stripe facture sa première période en
    // `subscription_update` aussi, mais au plein prix et sans aucune ligne de prorata. Une `subscription_update` ne compte
    // donc comme période payée que si TOUTES ses lignes disent n'être pas un prorata ; une ligne de prorata (siège), une
    // ligne d'un autre parent ou aucune ligne lue la laissent exclue, comme avant. Le 0 € reste réservé au cycle : une mise
    // à jour à 0 € pendant l'essai n'arrête rien.
    const lignes = lu.data.lines?.data ?? [];
    const periodeSansProrata = lignes.length > 0 && lignes.every((l) => l.parent?.subscription_item_details?.proration === false);
    const paiementDePeriode = lu.data.billing_reason !== 'subscription_update' || periodeSansProrata;
    const payeeNonNulle = paiementDePeriode
      && ((lu.data.amount_paid ?? 0) > 0 || lu.data.billing_reason === 'subscription_cycle');
    // Une facture peut arriver avant la session Checkout : elle suffit alors à enregistrer le Pro.
    const paye = await deps.pro.majStatut(abonnementId, 'actif', finFacture);
    if (paye) {
      deps.pro.invalider(paye.tenantId);
      // La facture payée : la remise de l'essai doit y figurer pour que le numéro s'arrête sans avoir (lot 3).
      // 🔴 Seulement pour un Pro (2026-12-17, l'essai du Solo) : le Solo n'inclut pas le numéro fourni, dont l'abonnement payé
      // à part doit continuer ; l'arrêter couperait un numéro que plus rien ne paie.
      if (estEssai(meta.data) && payeeNonNulle && paye.formule === 'pro') {
        await deps.pro.surPassageEnPro(paye.tenantId, { arreterLeNumeroSeul: true, factureId: lu.data.id });
      }
    } else {
      // 🟡 La facture à 0 € qui ouvre un essai couvre l'essai : sa fin, provisoire comme celle de la session (jaune 3).
      const ouvreUnEssai = estEssai(meta.data) && !payeeNonNulle;
      await enregistrer({
        tenantId: meta.data.tenant_id,
        abonnementId,
        periodicite: meta.data.periodicite ?? 'mois',
        formule: meta.data.formule ?? 'pro',
        periodeFin: finFacture,
        ...(ouvreUnEssai && finFacture !== null ? { essaiFinProvisoire: finFacture } : {}),
      }, ouvreUnEssai, lu.data.id);
    }
    // La conversion dite au client (lot C du Crédit WhatsApp) : une facture de période payée, jamais la facture à 0 € qui
    // ouvre un essai ni le prorata d'un siège. Après l'enregistrement : la conversion relit l'état des cartes (la règle de
    // la prise) et la fin de l'essai sur ce qu'il a écrit.
    if (payeeNonNulle) await deps.signalerConversion(paye?.tenantId ?? meta.data.tenant_id);
    // La conversion de nos publicités : un paiement RÉEL, jamais la facture à 0 € d'un essai ou d'un code promo à 100 %, ni
    // le prorata d'un siège ; l'essai écourté, lui, en est un. Après l'enregistrement : le fait suit le paiement qu'il raconte.
    const montant = lu.data.amount_paid ?? 0;
    if (montant > 0 && paiementDePeriode) {
      await deps.signalerPro({ tenantId: paye?.tenantId ?? meta.data.tenant_id, montantCentimes: montant, devise: (lu.data.currency ?? 'eur').toUpperCase() });
    }
    return ACQUITTE;
  }

  async function traiterNumero(e: EvenementStripeVerifie): Promise<IssueTraitementAbonnement> {
    if (e.type === 'checkout.session.completed') {
      const lu = sessionNumeroSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'numero');
      // Un code promo à 100 % rend `no_payment_required` : le numéro est dû comme après un paiement (comme le Pro).
      if (lu.data.payment_status !== 'paid' && lu.data.payment_status !== 'no_payment_required') return ACQUITTE;
      await enregistrerNumero({
        tenantId: lu.data.metadata.tenant_id,
        abonnementId: idDe(lu.data.subscription),
        livemode: e.livemode,
        periodeFin: null,
      });
      return ACQUITTE;
    }

    if (e.type === 'customer.subscription.deleted') {
      const lu = abonnementNumeroSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'numero');
      const a = await deps.numero.majStatut(lu.data.id, 'resilie', null);
      if (a) {
        await deps.numero.alerter(await deps.numero.inclusDansLOffre(a.tenantId)
          ? `Abonnement du numéro seul arrêté : espace ${a.tenantId} (${a.abonnementId}). Le numéro est inclus dans son offre.`
          : `Abonnement du numéro terminé : espace ${a.tenantId} (${a.abonnementId}). Ses envois sont coupés ; le numéro est gardé 7 jours pour un réabonnement, puis libéré.`);
      }
      return ACQUITTE;
    }

    if (e.type === 'customer.subscription.updated') {
      const lu = abonnementNumeroModifieSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'numero');
      if (!metaNumeroSchema.safeParse(lu.data.metadata ?? {}).success) return ACQUITTE;
      await deps.numero.noterFinPrevue(lu.data.id, finPrevueDe(lu.data));
      return ACQUITTE;
    }

    const lu = factureSchema.safeParse(e.objet);
    if (!lu.success) return illisible(e, 'numero');
    const details = lu.data.parent?.subscription_details;
    if (!details) return ACQUITTE;
    const abonnementId = idDe(details.subscription);
    const fins = (lu.data.lines?.data ?? []).map((l) => l.period?.end).filter((v): v is number => typeof v === 'number');
    const finFacture = fins.length > 0 ? new Date(Math.max(...fins) * 1000) : null;
    if (e.type === 'invoice.payment_failed') {
      // Un échec rejoué après le paiement ne doit pas régresser un abonnement déjà payé.
      const a = await deps.numero.majStatut(abonnementId, 'en_retard', null, finFacture);
      if (a) {
        await deps.numero.alerter(`Renouvellement du numéro échoué : espace ${a.tenantId} (${a.abonnementId}). Stripe réessaie ; sans paiement, ses envois seront coupés 7 jours après le premier échec.`);
        // Seulement un abonnement EN RETARD : un échec livré après la résiliation (Stripe ne garantit pas l'ordre) ne
        // prévient pas d'une coupure, le numéro l'est déjà.
        if (a.statut === 'en_retard') await deps.paiementRefuse({ tenantId: a.tenantId, offre: 'numero', factureId: lu.data.id });
      }
      return ACQUITTE;
    }
    const paye = await deps.numero.majStatut(abonnementId, 'actif', finFacture);
    if (paye) {
      // Une facture tardive sur un abonnement terminal ne rend rien : seul un abonnement actif reprend les campagnes.
      if (paye.statut === 'actif') await deps.numero.reprendreCampagnes(paye.tenantId);
      return ACQUITTE;
    }
    const meta = metaNumeroSchema.safeParse(details.metadata ?? {});
    if (meta.success) {
      await enregistrerNumero({ tenantId: meta.data.tenant_id, abonnementId, livemode: e.livemode, periodeFin: finFacture });
    }
    return ACQUITTE;
  }

  /**
   * L'OPTION DU CRÉDIT WHATSAPP (lot 4a). Enregistrée à la session payée, ou à la première facture payée arrivée avant ; ses
   * places et sa fin programmée RELUES chez Stripe à chaque événement (une place n'existe que payée) ; en retard sur un
   * échec de renouvellement, ses places restant tant que Stripe relance ; finie quand Stripe l'annonce (résiliée, ou un
   * impayé qu'il abandonne), ses lignes alors arrêtées.
   */
  async function traiterOption(e: EvenementStripeVerifie): Promise<IssueTraitementAbonnement> {
    /** Les places relues, ramenées aux bornes de la base ; `null` hors bornes basses (rien n'est inventé, Julien prévenu). */
    const borner = async (places: number, abonnementId: string): Promise<number | null> => {
      if (places >= PLACES_MIN && places <= PLACES_MAX) return places;
      await deps.option.alerter(`Option Ligne de crédit ${abonnementId} : ${places} place(s) chez Stripe, hors des bornes (${PLACES_MIN} à ${PLACES_MAX}). À régler.`);
      return places > PLACES_MAX ? PLACES_MAX : null;
    };
    /**
     * La fin : ses lignes arrêtées si aucune AUTRE option ne vit (un rejeu tardif ne coupe pas une option reprise depuis),
     * et jamais celles d'une Entreprise.
     */
    const finir = async (abonnementId: string, raison: RaisonFinOption, fin: Date): Promise<void> => {
      const a = await deps.option.finir(abonnementId, raison, fin);
      if (a === null) return;
      // 🔴 Une Entreprise est illimitée, sans option (relecture du lot 4a) : la garde lit l'arrêt d'une ligne AVANT
      // l'illimité, arrêter ses lignes couperait tous ses envois, réponses comprises.
      const illimite = await deps.option.illimite(a.tenantId);
      // Rejouable : arrêter des lignes déjà arrêtées n'écrit rien ; seule la première fin prévient Julien. 🔴 Une AUTRE
      // option vivante (reprise depuis) garde ses lignes : un rejeu tardif de la fin de l'ancienne ne les coupe pas.
      const seule = !illimite && (await deps.option.vivante(a.tenantId)) === null;
      const n = seule ? await deps.option.arreterLesLignes(a.tenantId) : 0;
      if (a.premiereFin) {
        // 🔴 Avant toute autre lecture (relecture du lot C5, jaune 10) : une panne après `finir` fait rejouer l'événement,
        // qui n'a plus `premiereFin`, et l'alerte se perdait.
        const suite = illimite ? 'Entreprise : ses lignes restent actives, sous l’illimité' : `${n} ligne${n > 1 ? 's' : ''} arrêtée${n > 1 ? 's' : ''}`;
        await deps.option.alerter(`Option Ligne de crédit terminée (${raison === 'impaye' ? 'impayé' : 'résiliation'}) : espace ${a.tenantId} (${a.abonnementId}), ${suite}.`);
      }
      /** Ce que Julien doit savoir quand l'e-mail ne part pas alors que l'option s'est arrêtée : une fois, à la première fin. */
      const sansEmail = async (pourquoi: string): Promise<void> => {
        if (a.premiereFin) await deps.option.alerter(`Option Ligne de crédit ${a.abonnementId} de l'espace ${a.tenantId} : ${pourquoi}, à prévenir à la main si besoin.`);
      };
      // L'ÉTAT des lignes après l'arrêt (lot C, jaunes 2 et 4) : il décide l'e-mail, pas ce que CET appel a arrêté. Un rejeu
      // après une panne (la fin déjà écrite) et deux traitements de la même fin (l'`updated` impayé et le `deleted` qu'il
      // déclenche) le perdaient ; la réservation par abonnement le garde unique.
      const lignes = seule ? await deps.option.lignes(a.tenantId) : [];
      const arret = arretDesLignes(lignes);
      if (!arret.parLOption) {
        // Une ligne posée à la main encore active (un essai forcé) : l'e-mail dirait tout arrêté, il ne part pas, et Julien
        // prévient le client (décision du 2026-11-09).
        if (!arret.toutes && lignes.some((l) => l.origine === 'option' && l.arreteeLe !== null)) {
          await sansEmail('une ligne posée à la main reste active : aucun e-mail au client');
        }
        return;
      }
      // L'arrêt dit au client (lot C, moment 3) : toutes ses lignes arrêtées, l'une de l'option, aucune autre option
      // vivante. Jamais une fin de droit (la raison en base, même quand la formule y redonne droit depuis) ni une option
      // payée sans droit, que l'avis `deleted` de notre propre résiliation peut amener ici d'abord. Et seulement à son
      // MOMENT (relecture du lot C5, jaune 4) : décidé à chaque passage, un `updated` tardif sur l'abonnement résilié (une
      // métadonnée retouchée, un événement renvoyé) l'envoyait des semaines après, à un admin arrivé depuis compris.
      if (a.finRaison === 'fin_de_droit' || maintenant() - (a.finiLe ?? fin).getTime() > FENETRE_ARRET_JOURS * JOUR_MS) return;
      // La prise de l'option ouverte (jaune 5 du lot C) : jamais « reprenez l'option » à un Pro en retard ou dont la fin
      // programmée est passée, ni à une Entreprise.
      if (!(await deps.option.repriseOuverte(a.tenantId))) return;
      // Hors vente, « reprenez l'option » serait faux (relecture du lot C5, jaune 5 ; décision de Julien du 2026-11-09).
      if (!deps.option.enVente()) {
        await sansEmail('l’option n’est plus en vente : aucun e-mail au client (il dirait « reprenez l’option »)');
        return;
      }
      await deps.option.prevenirArret(a.tenantId, a.abonnementId);
    };
    /**
     * Une facture payée d'une option finie est-elle à rembourser ? Seulement réglée APRÈS la fin chez nous (une facture restée
     * ouverte après la résiliation d'un impayé, payée à la main) ; réglée avant, elle paie un mois entamé, sans remboursement
     * (une fin de droit), ou c'est la première facture d'une option payée sans droit, dont la fin de droit a déjà dit le
     * remboursement à décider (relecture des derniers jaunes d'avant la vente, jaune 1). Une fin ou un paiement inconnus :
     * à rembourser, Julien vérifie.
     */
    const aRembourser = async (abonnementId: string, facture: FacturePayee | null): Promise<boolean> => {
      if (facture === null || facture.centimes <= 0) return false;
      const finiLe = await deps.option.finieLe(abonnementId);
      return finiLe === null || facture.payeLe === null || facture.payeLe.getTime() > finiLe.getTime();
    };
    /**
     * Enregistre l'option relue chez Stripe. `facture` : la facture payée qui a mené ici (le chemin d'une facture), `null`
     * sinon.
     */
    const enregistrer = async (tenantId: string, abonnementId: string, periodeFin: Date | null, facture: FacturePayee | null = null): Promise<void> => {
      const lien = lienTableauStripe('subscriptions', abonnementId, e.livemode);
      const lu = await deps.option.chezStripe(abonnementId);
      // Rien de relu (l'option pas en vente dans cette copie, ou un refus durable) : rien n'est inventé, mais un paiement
      // reçu sans option enregistrée se dit (relecture du lot 4a, jaune 3 : il était acquitté sans trace).
      if (lu === null) {
        await deps.option.alerter(`Option Ligne de crédit ${abonnementId} payée par l'espace ${tenantId}, mais rien n'a pu être relu chez Stripe (le prix de l'option absent de cette copie, ou un refus durable) : elle n'est PAS enregistrée, à vérifier. ${lien}`);
        return;
      }
      if (lu.statut !== 'active' && lu.statut !== 'past_due') {
        // Une facture réglée sur un abonnement que Stripe dit fini (une facture restée ouverte après notre résiliation d'un
        // impayé, payée à la main) : de l'argent reçu pour rien, qui passait sans trace (relecture des jaunes d'avant la
        // vente, jaune 3). Pas encore payée (`incomplete`), sans facture : aucune place n'existe, rien à dire.
        if (facture !== null && (await aRembourser(abonnementId, facture))) {
          await deps.option.alerter(`Facture de ${(facture.centimes / 100).toFixed(2).replace('.', ',')} € payée pour l'option Ligne de crédit ${abonnementId} de l'espace ${tenantId}, que Stripe dit ${lu.statut} : à rembourser. ${lien}`);
        }
        return;
      }
      const places = await borner(lu.places, abonnementId);
      if (places === null) return;
      let issue: Awaited<ReturnType<typeof deps.option.enregistrer>>;
      try {
        issue = await deps.option.enregistrer({ tenantId, abonnementId, livemode: e.livemode, places, periodeFin, finPrevueLe: lu.finPrevueLe });
      } catch (err) {
        // Un espace supprimé peut encore être facturé : la clé étrangère ne guérira pas au rejeu, alerte et acquittement.
        if (!espaceDisparu(err)) throw err;
        journaliser('error', 'stripe_option_wa_espace_disparu', { tenantId, abonnement: abonnementId, livemode: e.livemode });
        await deps.option.alerter(`L'espace supprimé ${tenantId} paie encore son option Ligne de crédit ${abonnementId} : à résilier chez Stripe. ${lienTableauStripe('subscriptions', abonnementId, e.livemode)}`);
        return;
      }
      if (issue.etat === 'enregistre') {
        // 🔴 Une option payée sans offre qui y donne droit (un Checkout ouvert pendant l'essai du Pro et réglé après sa fin :
        // la session vit 24 h) se résilie au lieu de relancer ses lignes (relecture des jaunes d'avant la vente, jaune 1).
        // La fin de droit dit tout, une fois par espace (son verrou) : résiliée et relue, l'e-mail aux admins, sans promesse,
        // et l'alerte à Julien, « remboursement à décider » ; sinon, à vérifier, la consigne à Julien de les prévenir
        // (relecture des derniers jaunes d'avant la vente, jaunes 1 et 6 ; du correctif de l'e-mail sans droit, 1 à 3).
        const droit = await deps.option.finDeDroit(issue.tenantId, 'payee_sans_droit');
        if (droit !== 'garde_son_droit') return;
        // Une option reprise (jaunes 4 et 6 de la relecture du lot 4a) : les lignes que la fin de la précédente avait
        // arrêtées envoient de nouveau, et les campagnes en pause faute de ligne active repartent. 🔴 Sur TOUT
        // enregistrement, rejeu compris (jaune 2 des jaunes d'avant la vente) : une relance interrompue après l'insertion
        // se refait au rejeu de Stripe, alors que l'option n'est plus neuve. Sans danger : une option vivante n'a aucune
        // ligne arrêtée par une fin d'option.
        const relancees = await deps.option.relancerLesLignes(issue.tenantId);
        await deps.option.reprendreCampagnes(issue.tenantId);
        if (issue.nouveau) {
          // Sans ligne à relancer, c'est une ligne à POSER, dans le délai que les cartes promettent au client (lot B).
          const suite = relancees > 0
            ? `, ${relancees} ligne${relancees > 1 ? 's' : ''} relancée${relancees > 1 ? 's' : ''}`
            : ' : ligne à poser sous 24 h ouvrées';
          await deps.option.alerter(`Nouvelle option Ligne de crédit : espace ${issue.tenantId} (${abonnementId}), ${places} numéro${places > 1 ? 's' : ''}${suite}.`);
        }
      } else if (issue.etat === 'doublon') {
        await deps.option.alerter(`Option Ligne de crédit en double : ${abonnementId} pour l'espace ${tenantId}, qui en a déjà une vivante. À annuler et rembourser chez Stripe.`);
      } else if (issue.etat === 'fini') {
        // Finie chez nous, vivante chez Stripe (une résiliation à la main restée à faire) : le client paie pour rien, ses
        // lignes restant arrêtées (jaune 3 : elle passait sans trace). « Facturée » seulement venue d'une facture, et « à
        // rembourser » seulement réglée après la fin chez nous (`aRembourser`).
        const facturee = facture !== null ? ` et l'a facturée` : '';
        const rembourser = (await aRembourser(abonnementId, facture)) ? ', et la facture à rembourser' : '';
        await deps.option.alerter(`Option Ligne de crédit ${abonnementId} de l'espace ${tenantId} : finie chez nous, mais Stripe la dit ${lu.statut}${facturee}. À résilier chez Stripe${rembourser}. ${lien}`);
      }
    };

    if (e.type === 'checkout.session.completed') {
      const lu = sessionOptionSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'option');
      if (lu.data.payment_status !== 'paid' && lu.data.payment_status !== 'no_payment_required') return ACQUITTE;
      await enregistrer(lu.data.metadata.tenant_id, idDe(lu.data.subscription), null);
      return ACQUITTE;
    }

    if (e.type === 'customer.subscription.deleted') {
      const lu = abonnementOptionSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'option');
      await finir(lu.data.id, raisonDeLaFin(lu.data.cancellation_details?.reason), lu.data.ended_at ? new Date(lu.data.ended_at * 1000) : new Date(maintenant()));
      return ACQUITTE;
    }

    if (e.type === 'customer.subscription.updated') {
      const lu = abonnementOptionSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'option');
      const relu = await deps.option.chezStripe(lu.data.id);
      if (relu === null) return ACQUITTE;
      // Stripe abandonne ses relances en marquant l'abonnement impayé (selon le réglage du compte) : c'est la fin. Un
      // `unpaid` reste vivant chez Stripe, qui le prélèverait au règlement d'une facture en retard alors que ses lignes sont
      // arrêtées : il est résilié d'abord (jaune 3), une panne passagère faisant rejouer l'événement.
      if (relu.statut === 'unpaid' || relu.statut === 'canceled' || relu.statut === 'incomplete_expired') {
        if (relu.statut === 'unpaid') await deps.option.resilier(lu.data.id);
        await finir(lu.data.id, relu.statut === 'unpaid' ? 'impaye' : 'resiliation', new Date(maintenant()));
        return ACQUITTE;
      }
      if (relu.statut !== 'active' && relu.statut !== 'past_due') return ACQUITTE;
      const places = await borner(relu.places, lu.data.id);
      if (places === null) return ACQUITTE;
      // Une option encore inconnue (sa session pas encore traitée) : la modification l'enregistre.
      const notee = await deps.option.noterPlaces(lu.data.id, places, relu.finPrevueLe);
      if (notee === null) {
        await enregistrer(lu.data.metadata.tenant_id, lu.data.id, null);
      } else {
        // Des places en plus (une place payée au portail ou après un prorata réglé) : une campagne d'un numéro qui y tient
        // désormais repart (jaune 6) ; celle d'un numéro encore dehors retourne en pause au premier envoi.
        await deps.option.reprendreCampagnes(notee.tenantId);
      }
      return ACQUITTE;
    }

    const lu = factureSchema.safeParse(e.objet);
    const details = lu.success ? lu.data.parent?.subscription_details : null;
    const meta = metaOptionSchema.safeParse(details?.metadata ?? {});
    if (!lu.success || !details || !meta.success) return illisible(e, 'option');
    const abonnementId = idDe(details.subscription);
    const fins = (lu.data.lines?.data ?? []).map((l) => l.period?.end).filter((v): v is number => typeof v === 'number');
    const finFacture = fins.length > 0 ? new Date(Math.max(...fins) * 1000) : null;
    if (e.type === 'invoice.payment_failed') {
      // Le prorata d'une place refusé : l'ajout attendait ce paiement et n'est pas appliqué, l'option reste à jour.
      if (lu.data.billing_reason === 'subscription_update') return ACQUITTE;
      const a = await deps.option.majStatut(abonnementId, 'en_retard', null, finFacture);
      if (a) {
        await deps.option.alerter(`Renouvellement de l'option Ligne de crédit échoué : espace ${a.tenantId} (${a.abonnementId}). Stripe réessaie ; ses numéros envoient jusqu'à ce qu'il abandonne.`);
        if (a.statut === 'en_retard') await deps.paiementRefuse({ tenantId: a.tenantId, offre: 'option_credit_whatsapp', factureId: lu.data.id });
      }
      return ACQUITTE;
    }
    // Une facture payée : le renouvellement, ou le prorata d'une place (le changement en attente s'applique alors). Les
    // places se relisent ; une facture arrivée avant la session suffit à enregistrer l'option.
    const paye = await deps.option.majStatut(abonnementId, 'actif', finFacture);
    if (paye === null) {
      // Inconnue (la facture avant la session) ou finie chez nous : le montant voyage, une facture réglée pour une option
      // que Stripe dit finie se dit.
      const payeLe = lu.data.status_transitions?.paid_at;
      await enregistrer(meta.data.tenant_id, abonnementId, finFacture, { centimes: lu.data.amount_paid ?? 0, payeLe: typeof payeLe === 'number' ? new Date(payeLe * 1000) : null });
      return ACQUITTE;
    }
    const relu = await deps.option.chezStripe(abonnementId);
    const places = relu === null ? null : await borner(relu.places, abonnementId);
    if (relu !== null && places !== null && (await deps.option.noterPlaces(abonnementId, places, relu.finPrevueLe)) !== null) {
      // Le prorata d'une place réglé applique l'ajout en attente : les campagnes en pause faute de place repartent (jaune 6).
      await deps.option.reprendreCampagnes(paye.tenantId);
    }
    return ACQUITTE;
  }

  /**
   * LES PACKS DE CONTACTS DU BUSINESS (2026-11-26). Enregistrés à la session payée, ou à la première facture payée arrivée
   * avant ; leurs packs RELUS chez Stripe à chaque événement (un pack n'existe que payé) ; en retard sur un échec de
   * renouvellement, ses packs restant tant que Stripe relance ; finis quand Stripe l'annonce (résilié, ou un impayé qu'il
   * abandonne). Chaque écriture vide le cache de l'offre : la limite de contacts en dépend.
   */
  async function traiterPacks(e: EvenementStripeVerifie): Promise<IssueTraitementAbonnement> {
    const p = deps.packsBusiness;
    const lien = (abonnementId: string): string => lienTableauStripe('subscriptions', abonnementId, e.livemode);
    /** Les packs relus, ramenés aux bornes de la base ; `null` sous la borne basse (rien n'est inventé, l'équipe prévenue). */
    const borner = async (packs: number, abonnementId: string): Promise<number | null> => {
      if (packs >= 1 && packs <= PACKS_BUSINESS_MAX) return packs;
      await p.alerter(`Packs de contacts du Business ${abonnementId} : ${packs} pack(s) chez Stripe, hors des bornes (1 à ${PACKS_BUSINESS_MAX}). À régler.`);
      return packs > PACKS_BUSINESS_MAX ? PACKS_BUSINESS_MAX : null;
    };
    const finir = async (abonnementId: string, raison: RaisonFinPacks, fin: Date): Promise<void> => {
      const a = await p.finir(abonnementId, raison, fin);
      if (a === null) return;
      p.invalider(a.tenantId);
      if (a.premiereFin) {
        await p.alerter(`Packs de contacts du Business terminés (${raison === 'impaye' ? 'impayé' : 'résiliation'}) : espace ${a.tenantId} (${a.abonnementId}), ${a.packs * CONTACTS_PAR_PACK} contacts de moins sur sa limite.`);
      }
    };
    /** Enregistre l'abonnement relu chez Stripe. `facture` : le montant (centimes) de la facture payée qui a mené ici. */
    const enregistrer = async (tenantId: string, abonnementId: string, periodeFin: Date | null, facture: number | null = null): Promise<void> => {
      const lu = await p.chezStripe(abonnementId);
      // Rien de relu (pas en vente dans cette copie, ou un refus durable) : rien n'est inventé, mais le paiement se dit.
      if (lu === null) {
        await p.alerter(`Packs de contacts du Business ${abonnementId} payés par l'espace ${tenantId}, mais rien n'a pu être relu chez Stripe : ils ne sont PAS enregistrés, à vérifier. ${lien(abonnementId)}`);
        return;
      }
      if (lu.statut !== 'active' && lu.statut !== 'past_due') {
        // Une facture réglée sur un abonnement que Stripe dit fini (restée ouverte après une résiliation, payée à la main) :
        // de l'argent reçu pour rien. Pas encore payé (`incomplete`), sans facture : aucun pack n'existe, rien à dire.
        if (facture !== null && facture > 0) {
          await p.alerter(`Facture de ${(facture / 100).toFixed(2).replace('.', ',')} € payée pour les packs de contacts ${abonnementId} de l'espace ${tenantId}, que Stripe dit ${lu.statut} : à vérifier, et à rembourser si elle a été réglée après la fin. ${lien(abonnementId)}`);
        }
        return;
      }
      const packs = await borner(lu.packs, abonnementId);
      if (packs === null) return;
      let issue: Awaited<ReturnType<typeof p.enregistrer>>;
      try {
        issue = await p.enregistrer({ tenantId, abonnementId, livemode: e.livemode, packs, periodeFin });
      } catch (err) {
        // Un espace supprimé peut encore être facturé : la clé étrangère ne guérira pas au rejeu, alerte et acquittement.
        if (!espaceDisparu(err)) throw err;
        journaliser('error', 'stripe_packs_business_espace_disparu', { tenantId, abonnement: abonnementId, livemode: e.livemode });
        await p.alerter(`L'espace supprimé ${tenantId} paie encore ses packs de contacts ${abonnementId} : à résilier chez Stripe. ${lien(abonnementId)}`);
        return;
      }
      if (issue.etat === 'enregistre') {
        p.invalider(issue.tenantId);
        // 🔴 Des packs payés alors que l'espace n'est plus en Business (un Checkout ouvert, réglé après le retrait du Business :
        // la session vit 24 h) se résilient, et l'équipe décide du remboursement.
        if ((await p.finDeDroit(issue.tenantId, 'payee_sans_droit')) !== 'garde_son_droit') return;
        if (issue.nouveau) {
          await p.alerter(`Nouveaux packs de contacts du Business : espace ${issue.tenantId} (${abonnementId}), ${packs} pack${packs > 1 ? 's' : ''}, soit ${packs * CONTACTS_PAR_PACK} contacts de plus.`);
        }
      } else if (issue.etat === 'doublon') {
        await p.alerter(`Packs de contacts du Business en double : ${abonnementId} pour l'espace ${tenantId}, qui a déjà un abonnement des packs vivant. À annuler et rembourser chez Stripe. ${lien(abonnementId)}`);
      } else {
        // Finis chez nous, vivants chez Stripe (une résiliation à la main restée à faire) : le client paie pour rien.
        await p.alerter(`Packs de contacts du Business ${abonnementId} de l'espace ${tenantId} : finis chez nous, mais Stripe les dit ${lu.statut}${facture !== null ? ' et les a facturés' : ''}. À résilier chez Stripe, et la facture à rembourser si besoin. ${lien(abonnementId)}`);
      }
    };

    if (e.type === 'checkout.session.completed') {
      const lu = sessionPacksSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'packs');
      if (lu.data.payment_status !== 'paid' && lu.data.payment_status !== 'no_payment_required') return ACQUITTE;
      await enregistrer(lu.data.metadata.tenant_id, idDe(lu.data.subscription), null);
      return ACQUITTE;
    }

    if (e.type === 'customer.subscription.deleted') {
      const lu = abonnementPacksSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'packs');
      await finir(lu.data.id, raisonDeLaFin(lu.data.cancellation_details?.reason), lu.data.ended_at ? new Date(lu.data.ended_at * 1000) : new Date(maintenant()));
      return ACQUITTE;
    }

    if (e.type === 'customer.subscription.updated') {
      const lu = abonnementPacksSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'packs');
      const relu = await p.chezStripe(lu.data.id);
      if (relu === null) return ACQUITTE;
      // Stripe abandonne ses relances en marquant l'abonnement impayé : c'est la fin. Un `unpaid` reste vivant chez Stripe,
      // qui le prélèverait au règlement d'une facture en retard : il est résilié d'abord.
      if (relu.statut === 'unpaid' || relu.statut === 'canceled' || relu.statut === 'incomplete_expired') {
        if (relu.statut === 'unpaid') await p.resilier(lu.data.id);
        await finir(lu.data.id, relu.statut === 'unpaid' ? 'impaye' : 'resiliation', new Date(maintenant()));
        return ACQUITTE;
      }
      if (relu.statut !== 'active' && relu.statut !== 'past_due') return ACQUITTE;
      const packs = await borner(relu.packs, lu.data.id);
      if (packs === null) return ACQUITTE;
      // Un abonnement encore inconnu (sa session pas encore traitée) : la modification l'enregistre.
      const note = await p.noterPacks(lu.data.id, packs);
      if (note === null) await enregistrer(lu.data.metadata.tenant_id, lu.data.id, null);
      else p.invalider(note.tenantId);
      return ACQUITTE;
    }

    const lu = factureSchema.safeParse(e.objet);
    const details = lu.success ? lu.data.parent?.subscription_details : null;
    const meta = metaPacksSchema.safeParse(details?.metadata ?? {});
    if (!lu.success || !details || !meta.success) return illisible(e, 'packs');
    const abonnementId = idDe(details.subscription);
    const fins = (lu.data.lines?.data ?? []).map((l) => l.period?.end).filter((v): v is number => typeof v === 'number');
    const finFacture = fins.length > 0 ? new Date(Math.max(...fins) * 1000) : null;
    if (e.type === 'invoice.payment_failed') {
      // Le prorata d'un pack refusé : l'ajout attendait ce paiement et n'est pas appliqué, l'abonnement reste à jour.
      if (lu.data.billing_reason === 'subscription_update') return ACQUITTE;
      const a = await p.majStatut(abonnementId, 'en_retard', null, finFacture);
      if (a?.statut === 'en_retard') {
        await p.alerter(`Renouvellement des packs de contacts du Business échoué : espace ${a.tenantId} (${a.abonnementId}). Stripe réessaie ; ses packs comptent jusqu'à ce qu'il abandonne. ${lien(abonnementId)}`);
      }
      return ACQUITTE;
    }
    // Une facture payée : le renouvellement, ou le prorata d'un pack (l'ajout en attente s'applique alors). Les packs se
    // relisent ; une facture arrivée avant la session suffit à enregistrer l'abonnement.
    const paye = await p.majStatut(abonnementId, 'actif', finFacture);
    if (paye === null) {
      await enregistrer(meta.data.tenant_id, abonnementId, finFacture, lu.data.amount_paid ?? 0);
      return ACQUITTE;
    }
    const relu = await p.chezStripe(abonnementId);
    const packs = relu === null ? null : await borner(relu.packs, abonnementId);
    if (packs !== null) await p.noterPacks(abonnementId, packs);
    p.invalider(paye.tenantId);
    return ACQUITTE;
  }

  /**
   * LES ABONNEMENTS D'UNE AGENCE (0380). Celui de sa carte s'enregistre à la session finie (0 € ce jour-là), ou à la première facture
   * arrivée avant ; les autres, par la passe qui les crée, ou ici si leur facture arrive d'abord. Relus chez Stripe à chaque événement. 🔴 L'état de l'agence ne se décide jamais ici : `aligner` le déduit de ses abonnements après
   * chaque écriture, donc un événement en retard ou rejoué ne suspend ni ne rouvre à tort.
   */
  async function traiterAgence(e: EvenementStripeVerifie): Promise<IssueTraitementAbonnement> {
    const g = deps.agence;
    const lien = (abonnementId: string): string => lienTableauStripe('subscriptions', abonnementId, e.livemode);
    const aligner = async (tenantId: string): Promise<void> => {
      const r = await g.aligner(tenantId);
      g.invalider(tenantId);
      for (const a of r.suspendues) {
        await g.prevenirSuspension(a.tenantId, a.abonnementId);
        await g.alerter(`Agence « ${a.nom} » suspendue, son abonnement n'est plus payé : ses clients sont en Free (espace ${a.tenantId}). ${lien(a.abonnementId)}`);
      }
      for (const a of r.reprises) await g.alerter(`Agence « ${a.nom} » rouverte par son paiement (espace ${a.tenantId}).`);
    };
    const finir = async (abonnementId: string, raison: RaisonFinAgence, fin: Date): Promise<void> => {
      const a = await finirChezNous(g, abonnementId, raison, fin);
      if (a !== null) await aligner(a.tenantId);
    };
    /** Une facture ou une session PAYÉE mène ici, et rien d'autre. */
    const enregistrer = async (tenantId: string, abonnementId: string, periodeFin: Date | null): Promise<void> => {
      const aVerifier = async (quoi: string): Promise<void> => {
        await g.alerter(`Abonnement d'agence ${abonnementId} pris par l'espace ${tenantId}, ${quoi} : à vérifier. ${lien(abonnementId)}`);
      };
      const lu = await g.chezStripe(abonnementId);
      if (lu === null) return aVerifier('mais rien n’a pu être relu chez Stripe, sa carte n’est PAS enregistrée');
      if (lu.statut !== 'active' && lu.statut !== 'past_due') return aVerifier(`que Stripe dit ${lu.statut}`);
      if (lu.vendu === undefined) return aVerifier('dont le prix ou le client nous est inconnu');
      let issue: Awaited<ReturnType<typeof g.enregistrer>>;
      try {
        issue = await g.enregistrer({ tenantId, abonnementId, livemode: e.livemode, vendu: lu.vendu, periodeFin, finPrevueLe: lu.finPrevueLe });
      } catch (err) {
        // Un espace supprimé peut encore être facturé : la clé étrangère ne guérira pas au rejeu, alerte et acquittement.
        if (!espaceDisparu(err)) throw err;
        await g.alerter(`L'espace supprimé ${tenantId} paie encore l'abonnement d'agence ${abonnementId} : à résilier chez Stripe. ${lien(abonnementId)}`);
        return;
      }
      if (issue.etat === 'doublon') return aVerifier(lu.vendu === null ? 'qui a déjà un abonnement d’agence vivant' : 'qui paie déjà la même chose');
      if (issue.etat === 'fini') return aVerifier(`fini chez nous alors que Stripe le dit ${lu.statut}`);
      // L'agence est déjà ouverte, sauf une page de paiement gardée d'avant la 0384 : l'ouverture se rejoue sans effet.
      const ouverture = await g.ouvrir(issue.tenantId);
      if (ouverture === 'marchand') return aVerifier('qui est celui d’un client d’agence');
      await aligner(issue.tenantId);
      if (issue.nouveau && lu.vendu === null) await g.alerter(`Une agence a posé sa carte : espace ${issue.tenantId}. ${lien(abonnementId)}`);
    };

    if (e.type === 'checkout.session.completed') {
      const lu = sessionAgenceSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'agence');
      if (lu.data.payment_status !== 'paid' && lu.data.payment_status !== 'no_payment_required') return ACQUITTE;
      await enregistrer(lu.data.metadata.tenant_id, idDe(lu.data.subscription), null);
      return ACQUITTE;
    }

    if (e.type === 'customer.subscription.deleted' || e.type === 'customer.subscription.updated') {
      const lu = abonnementAgenceSchema.safeParse(e.objet);
      if (!lu.success) return illisible(e, 'agence');
      if (e.type === 'customer.subscription.deleted') {
        await finir(lu.data.id, raisonDeLaFin(lu.data.cancellation_details?.reason), lu.data.ended_at ? new Date(lu.data.ended_at * 1000) : new Date(maintenant()));
        return ACQUITTE;
      }
      const relu = await g.chezStripe(lu.data.id);
      if (relu === null) return ACQUITTE;
      if (FINI_CHEZ_STRIPE.has(relu.statut)) {
        // Un `unpaid` reste vivant chez Stripe, qui le prélèverait au règlement d'une facture en retard : il est résilié d'abord.
        if (relu.statut === 'unpaid') await g.resilier(lu.data.id);
        await finir(lu.data.id, relu.statut === 'unpaid' ? 'impaye' : raisonDeLaFin(lu.data.cancellation_details?.reason), new Date(maintenant()));
        return ACQUITTE;
      }
      if (relu.statut !== 'active' && relu.statut !== 'past_due') return ACQUITTE;
      // Inconnu : la session ou la première facture PAYÉE l'enregistre, jamais une simple modification, qui n'est pas un paiement.
      // Illisible : la passe du worker le dit à l'équipe et ne touche plus à ce compte.
      if (relu.vendu !== undefined) await g.noter(lu.data.id, { vendu: relu.vendu, finPrevueLe: relu.finPrevueLe });
      return ACQUITTE;
    }

    const lu = factureSchema.safeParse(e.objet);
    const details = lu.success ? lu.data.parent?.subscription_details : null;
    const meta = metaAgenceSchema.safeParse(details?.metadata ?? {});
    if (!lu.success || !details || !meta.success) return illisible(e, 'agence');
    const abonnementId = idDe(details.subscription);
    const fins = (lu.data.lines?.data ?? []).map((l) => l.period?.end).filter((v): v is number => typeof v === 'number');
    const finFacture = fins.length > 0 ? new Date(Math.max(...fins) * 1000) : null;
    if (e.type === 'invoice.payment_failed') {
      // La différence d'un passage de Solo à Pro porte sur un mois DÉJÀ payé : sa période ne dit pas si l'échec est rejoué, l'état relu si.
      const difference = lu.data.billing_reason === 'subscription_update';
      if (difference && (await g.chezStripe(abonnementId))?.statut !== 'past_due') return ACQUITTE;
      const a = await g.majStatut(abonnementId, 'en_retard', null, difference ? null : finFacture);
      if (a?.enRetardLe) {
        const coupure = new Date(a.enRetardLe.getTime() + DELAI_IMPAYE_AGENCE_JOURS * 86_400_000);
        await g.prevenirRefus(a.tenantId, lu.data.id, coupure);
        await g.alerter(`Renouvellement d'une agence refusé : espace ${a.tenantId}. Sans paiement, elle est suspendue le ${coupure.toISOString().slice(0, 10)}. ${lien(abonnementId)}`);
      }
      return ACQUITTE;
    }
    const paye = await g.majStatut(abonnementId, 'actif', finFacture);
    if (paye === null) await enregistrer(meta.data.tenant_id, abonnementId, finFacture);
    else {
      await g.ouvrir(paye.tenantId);
      await aligner(paye.tenantId);
    }
    // 0 € : la carte posée sans client à payer, rien à raconter.
    if (lu.data.amount_paid) await g.facturePayee(paye?.tenantId ?? meta.data.tenant_id, {
      id: lu.data.id, centimes: lu.data.amount_paid, objet: meta.data.objet ?? null, clientId: meta.data.client_id ?? null, formule: meta.data.formule ?? null,
    });
    return ACQUITTE;
  }

  async function traiter(e: EvenementStripeVerifie): Promise<IssueTraitementAbonnement> {
    if (!concerne(e)) return NON_ABONNEMENT;
    // Le Pro est aiguillé en premier, puis l'option, les packs du Business et l'agence ; un objet marqué ne tombe jamais dans le
    // chemin du numéro, qui acquitte en silence ce qu'il ne reconnaît pas.
    if (objetDuPro(e.type, e.objet)) return traiterPro(e);
    if (objetDeLOption(e.type, e.objet)) return traiterOption(e);
    if (objetDesPacks(e.type, e.objet)) return traiterPacks(e);
    if (objetDeLAgence(e.type, e.objet)) return traiterAgence(e);
    return traiterNumero(e);
  }

  return { concerne, traiter };
}
