import { telephoneE164, valeurDeVariable } from '../shopify/donnees';
import {
  apercuAvec, cablerMoteurReprise, lancerAvec, sourceDeRattrapage, traiterAvec, vueReprise,
  type DepsMoteurReprise, type IssueRattrapage, type LecteurCommande, type OuvertureReprise, type PageCommandes, type PlateformeReprise,
} from '../shopify/reprise';
import type { ApercuRepriseVue, RepriseShopifyVue } from '../../web/lib/partage/reprise-shopify';
import { commandesPayeesDepuis, type ClesWoo, type RefusWoo } from './api';
import { dateWoo, detailsDeCommandeWoo, idCommandeWoo, lireCommandeWoo, telephoneDeCommandeWoo, type CommandeWoo } from './commande';
import { attestationEnVigueurWoo } from './lignes-gestion';
import type { PgWooStore } from './store.pg';

/**
 * LE RATTRAPAGE DES COMMANDES WOOCOMMERCE (plan 2026-12-07, lot 3, tâche 2) : l'adaptateur WooCommerce du moteur de
 * `src/shopify/reprise.ts`, qui porte les règles (un contact supprimé n'est jamais recréé, la limite de l'offre jamais
 * dépassée, l'attestation et la boutique relues avant chaque écriture, le bail du job). Ici seulement ce qui est propre à
 * WooCommerce : ouvrir la boutique (ses clés, son attestation), lire une page de commandes payées par l'API REST, et lire
 * une commande (`wc:<id>`, le téléphone de facturation pour fonder une fiche).
 *
 * La fenêtre est celle de l'offre (60 jours en Free, 24 mois au-delà) : WooCommerce lit tout l'historique, sans droit à
 * demander. La table `shopify_reprises` sert les deux plateformes (une par espace), l'adresse de la boutique en `domaine`.
 */

export const FILE_REPRISE_WOO = 'woocommerce-reprise';
/** La borne de `shopify_reprises.domaine`, où l'adresse de la boutique s'écrit. */
const DOMAINE_MAX = 255;

const AUCUNE_BOUTIQUE = 'Aucune boutique WooCommerce n’est branchée dans cet espace : branchez-la avant de rattraper ses commandes.';
const BOUTIQUE_COUPEE = 'La boutique WooCommerce est coupée : rebranchez-la avant de rattraper ses commandes.';
const BOUTIQUE_CHANGEE = 'La boutique WooCommerce a changé depuis le lancement du rattrapage : relancez-le.';
const CLES_ILLISIBLES = 'Les clés de la boutique WooCommerce ne se lisent plus : rebranchez-la avant de rattraper ses commandes.';
const ADRESSE_TROP_LONGUE = 'L’adresse de la boutique WooCommerce est trop longue pour le rattrapage (255 caractères au plus) : écrivez à notre support.';
/** Jamais atteint (toute l'histoire se lit) ; le moteur l'exige de chaque plateforme. */
const HISTORIQUE_RETIRE = 'La boutique WooCommerce ne rend plus tout son historique : relancez le rattrapage.';

/**
 * Le refus sans l'attestation, en DEUX voix comme chez Shopify : la console dit où cocher ; Claude Code reçoit la cause
 * `attestation_absente` et sa phrase, qui lui dit de poser la question au marchand, jamais de répondre pour lui.
 */
export const PHRASE_ATTESTATION_RATTRAPAGE_WOO = 'Le rattrapage crée, consentantes, les fiches des acheteurs qui n’en ont pas : avant '
  + 'lui, attestez que les clients de votre boutique ont accepté de recevoir vos messages WhatsApp, offres comprises, par la '
  + 'case en tête de Scénario > Automation > WooCommerce.';
export const PHRASE_ATTESTATION_RATTRAPAGE_WOO_CLAUDE = 'Le rattrapage crée, consentantes, les fiches des acheteurs qui n’en ont pas : '
  + 'avant lui, le marchand atteste que les clients de sa boutique ont accepté de recevoir ses messages WhatsApp, offres '
  + 'comprises. Posez-lui la question, puis relancez import_woocommerce_order_history avec customers_consent_attested à vrai, '
  + 'une fois qu’il l’a confirmé lui-même.';

/** Le numéro de l'ACHETEUR, le seul qui fonde une fiche : la facturation, au pays de son adresse ; un fixe est sauté. */
export function telephoneDeLAcheteurWoo(c: CommandeWoo): string | null {
  return telephoneE164([{ brut: c.billing?.phone, pays: c.billing?.country }], null, { sauterFixes: true });
}

/** Le nom de l'acheteur, celui de la facturation ; `null` sans prénom ni nom. */
export function nomDeLAcheteurWoo(c: CommandeWoo): string | null {
  const nom = [valeurDeVariable(c.billing?.first_name), valeurDeVariable(c.billing?.last_name)].filter((x): x is string => x !== null).join(' ');
  return nom === '' ? null : nom.slice(0, 200);
}

/**
 * Les commandes WooCommerce lues par le moteur. Le numéro du message est celui du webhook (facturation, puis livraison) ;
 * seule la facturation fonde une fiche. Aucun client de plateforme n'est gardé (comme les messages de commande, lot 2).
 */
export const LECTEUR_WOO: LecteurCommande<CommandeWoo> = {
  id: (c) => idCommandeWoo(c),
  numero: (c) => telephoneDeCommandeWoo(c),
  acheteur: (c) => telephoneDeLAcheteurWoo(c),
  nom: (c) => nomDeLAcheteurWoo(c),
  payeeLe: (c) => dateWoo(c.date_paid_gmt) ?? Number.NaN,
  details: (c, _devise, maintenant) => detailsDeCommandeWoo(c, maintenant()),
  clientId: () => null,
};

/** Ce que le rattrapage lit chez la boutique : son adresse et ses clés déchiffrées, qui ne sortent jamais. */
export interface AccesLectureWoo { adresse: string; cles: ClesWoo }

export interface ApiRepriseWoo {
  commandesPayeesDepuis(adresse: string, cles: ClesWoo, depuis: Date, page: number): Promise<{ ok: true; commandes: unknown[]; derniere: boolean } | RefusWoo>;
}

/** Les refus de l'API qui disent l'accès perdu (le job s'arrête) ; les autres sont des pannes passagères (il se rejoue). */
const ACCES_PERDU: ReadonlySet<RefusWoo['cause']> = new Set(['cles', 'droits', 'absente', 'interdite', 'permaliens']);

/**
 * Une page de commandes payées. Le curseur est le numéro de la page suivante (des pages de taille fixe, triées par date
 * de création) ; une commande illisible ou sans date de paiement est écartée et comptée, jamais la page refusée.
 */
export async function lirePageWoo(api: ApiRepriseWoo, acces: AccesLectureWoo, p: { depuis: Date; apres: string | null }): Promise<PageCommandes<CommandeWoo>> {
  const page = p.apres !== null && /^[1-9]\d{0,6}$/.test(p.apres) ? Number(p.apres) : 1;
  const r = await api.commandesPayeesDepuis(acces.adresse, acces.cles, p.depuis, page);
  if (!r.ok) return { ok: false, code: ACCES_PERDU.has(r.cause) ? 'acces_refuse' : 'passager', message: r.message };
  const commandes: Array<{ corps: CommandeWoo; lignesTronquees: boolean }> = [];
  let ecartees = 0;
  for (const brute of r.commandes) {
    const c = lireCommandeWoo(brute);
    if (c === null || dateWoo(c.date_paid_gmt) === null) { ecartees += 1; continue; }
    // Les lignes au-delà de `LIGNES_MAX` se disent déjà dans le détail (`lignesDeCommandeWoo`).
    commandes.push({ corps: c, lignesTronquees: false });
  }
  return { ok: true, commandes, ecartees, suivant: r.derniere ? null : String(page + 1) };
}

export interface DepsPlateformeWoo {
  store: Pick<PgWooStore, 'acces' | 'lire' | 'attestation'>;
  api: ApiRepriseWoo;
}

const refus = (statut: 409 | 503, message: string) => ({ ok: false as const, statut, message });

/** La boutique branchée, l'attestation pour son adresse et ses clés, ou ce qui les empêche : rien n'est lu avant. */
async function ouvrirWoo(deps: DepsPlateformeWoo, tenantId: string): Promise<OuvertureReprise<AccesLectureWoo>> {
  const a = await deps.store.acces(tenantId);
  if (!a) return { ...refus(409, AUCUNE_BOUTIQUE), nature: 'boutique' };
  if (a.etat !== 'connectee') return { ...refus(409, BOUTIQUE_COUPEE), nature: 'boutique' };
  if (a.adresse.length > DOMAINE_MAX) return { ...refus(409, ADRESSE_TROP_LONGUE), nature: 'refus' };
  if ((await attestationEnVigueurWoo({ store: deps.store }, tenantId, a.adresse)) === null) {
    return { ...refus(409, PHRASE_ATTESTATION_RATTRAPAGE_WOO), nature: 'refus', cause: 'attestation_absente' };
  }
  if (a.cles === null) return { ...refus(409, CLES_ILLISIBLES), nature: 'refus' };
  const vue = await deps.store.lire(tenantId);
  return {
    ok: true, boutique: { domaine: a.adresse, pays: null, devise: vue?.devise ?? null }, acces: { adresse: a.adresse, cles: a.cles },
    toutHistorique: true,
  };
}

/** L'adaptateur WooCommerce du moteur commun. */
export function plateformeWoo(deps: DepsPlateformeWoo): PlateformeReprise<CommandeWoo, AccesLectureWoo> {
  return {
    nom: 'woocommerce',
    lecteur: LECTEUR_WOO,
    ouvrir: (tenantId) => ouvrirWoo(deps, tenantId),
    boutique: async (tenantId) => {
      const a = await deps.store.acces(tenantId);
      return a ? { domaine: a.adresse, etat: a.etat } : null;
    },
    attestation: (tenantId, adresse) => attestationEnVigueurWoo({ store: deps.store }, tenantId, adresse),
    lirePage: (acces, p) => lirePageWoo(deps.api, acces, p),
    sourceDuConsentement: (adresse, a) => sourceDeRattrapage('WooCommerce', adresse, a.le),
    textes: { coupee: BOUTIQUE_COUPEE, changee: BOUTIQUE_CHANGEE, historiqueRetire: HISTORIQUE_RETIRE },
  };
}

/** Ce que l'API (aperçu, lancement, état) et le worker (le job) reçoivent : le moteur commun et l'adaptateur. */
export interface DepsRepriseWoo { moteur: DepsMoteurReprise; plateforme: PlateformeReprise<CommandeWoo, AccesLectureWoo> }

/**
 * Le câblage, écrit une fois pour l'API et le worker : le moteur commun (fiches étiquetées « WooCommerce », nées d'un
 * envoi WooCommerce), l'adaptateur, et l'API de la boutique.
 */
export function cablerRepriseWoo(o: Omit<Parameters<typeof cablerMoteurReprise>[0], 'ecriture'> & { woo: DepsPlateformeWoo['store'] }): DepsRepriseWoo {
  return {
    moteur: cablerMoteurReprise({ ...o, ecriture: { etiquette: ETIQUETTE_WOO, neeDe: 'woocommerce' } }),
    plateforme: plateformeWoo({ store: o.woo, api: { commandesPayeesDepuis: (adresse, cles, depuis, page) => commandesPayeesDepuis(adresse, cles, depuis, page) } }),
  };
}

/** L'étiquette des fiches créées par le rattrapage. */
export const ETIQUETTE_WOO = 'WooCommerce';

export const apercuRepriseWoo = (d: DepsRepriseWoo, tenantId: string): Promise<IssueRattrapage<ApercuRepriseVue>> =>
  apercuAvec(d.moteur, d.plateforme, tenantId);
export const lancerRepriseWoo = (d: DepsRepriseWoo, tenantId: string, par: string | null): Promise<IssueRattrapage<RepriseShopifyVue>> =>
  lancerAvec(d.moteur, d.plateforme, tenantId, par);
export const traiterRepriseWoo = (d: DepsRepriseWoo, data: unknown): Promise<void> => traiterAvec(d.moteur, d.plateforme, data);

/**
 * L'état du dernier rattrapage DE CETTE BOUTIQUE ; `null` s'il n'y en a pas. Celui d'une autre adresse (une boutique
 * Shopify d'avant, une boutique WooCommerce remplacée) n'est pas le sien.
 */
export async function etatRepriseWoo(d: DepsRepriseWoo, tenantId: string): Promise<RepriseShopifyVue | null> {
  const b = await d.plateforme.boutique(tenantId);
  const r = await d.moteur.reprises.derniere(tenantId);
  if (b === null || r === null || r.domaine !== b.domaine) return null;
  return vueReprise(r, (d.moteur.maintenant ?? Date.now)());
}
