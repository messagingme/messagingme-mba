import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { TEXTE_ATTESTATION_SHOPIFY } from '../../web/lib/partage/shopify-messages';
import type { AdresseParEspace } from '../agences/adresses';
import { journaliser } from '../lib/journal';
import { adresseBoutique } from './adresse';
import { lienAutorisation, type ClesWoo, type RefusWoo } from './api';
import type { AttestationWoo, AutorisationWoo, OrigineWoo, PgWooStore, VueBoutiqueWoo } from './store.pg';

/**
 * LE BRANCHEMENT D'UNE BOUTIQUE WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 4 ; spec 2026-12-04, lot 1).
 *
 * Le parcours, en trois temps :
 *   1. `demanderBranchement` : l'adresse canonique, sondée (WordPress et l'API de WooCommerce y répondent), un jeton à
 *      usage unique lié à l'espace ET à cette adresse (30 minutes, gardé par son empreinte), et le lien de l'écran
 *      « Approuver » de WordPress, qui nomme l'espace (contre le hameçonnage : le marchand voit À QUI il donne sa boutique).
 *   2. `recevoirRetour` : WooCommerce poste les clés à notre adresse ; seul un jeton vivant et jamais servi les fait
 *      garder, chiffrées, EN ATTENTE. Rien d'autre dans la requête : WooCommerce attend notre réponse avant de rendre la
 *      main au marchand, et rappeler sa boutique pendant ce temps risquerait de dépasser son délai sur un petit hébergement.
 *   3. `finaliserBranchement` (`./finalisation.ts`, la file `woocommerce-branchement`) : les clés éprouvées contre
 *      l'adresse DU JETON, puis la boutique branchée, nos webhooks créés, l'e-mail de sécurité.
 */

export const DUREE_AUTORISATION_MS = 30 * 60_000;
/** Une finalisation qui n'a pas abouti au bout de ce délai n'est plus « en cours » : la boutique ne répond pas. */
export const FINALISATION_MAX_MS = 15 * 60_000;
/** Le nom de l'espace sur l'écran « Approuver » est coupé au-delà (la clé de WooCommerce le porte aussi). */
export const NOM_ESPACE_MAX = 60;

export type RefusGestionWoo = { ok: false; statut: 400 | 409 | 422 | 503; message: string };
export type IssueWoo<T> = { ok: true; valeur: T } | RefusGestionWoo;

const refus = (statut: RefusGestionWoo['statut'], message: string): RefusGestionWoo => ({ ok: false, statut, message });

export const PHRASE_SANS_BOUTIQUE = 'Aucune boutique WooCommerce n’est branchée à cet espace.';
export const PHRASE_AUTRE_PLATEFORME = 'Cet espace a déjà eu une boutique Shopify : une seule boutique par espace, même débranchée. Branchez cette boutique dans un autre espace.';
export const PHRASE_AILLEURS = 'Cette boutique est déjà branchée à un autre espace Messaging Me : débranchez-la d’abord dans cet espace.';

const sansBarreFinale = (url: string): string => url.trim().replace(/\/+$/, '');

/** L'instance sait-elle brancher une boutique ? Le chiffrement des clés, et l'adresse publique de l'API (retour, webhooks). */
export function wooBranchable(chiffrementPret: boolean, baseApi: string): boolean {
  return chiffrementPret && baseApi.trim() !== '';
}

/** L'adresse où WooCommerce poste les clés (`callback_url`). Toujours celle de l'API, jamais celle de la console. */
export const adresseRappelWoo = (baseApi: string): string => `${sansBarreFinale(baseApi)}/woocommerce/autorisation`;
/** La page de retour de la porte Claude Code, servie par l'API (une Free n'a pas de console). */
export const adresseRetourWoo = (baseApi: string): string => `${sansBarreFinale(baseApi)}/woocommerce/retour`;
/** Le retour de la porte console : la carte de la boutique, qui relit l'état. */
export const adresseRetourConsoleWoo = (baseConsole: string): string => `${sansBarreFinale(baseConsole)}/integrations#integration-woocommerce`;
/** L'adresse de nos webhooks pour une boutique : son chemin de réception opaque. */
export const adresseReceptionWoo = (baseApi: string, reception: string): string => `${sansBarreFinale(baseApi)}/woocommerce/webhooks/${reception}`;

/** Le nom de l'application sur l'écran « Approuver », qui devient aussi celui de la clé chez WooCommerce. */
export function nomApplicationWoo(nomEspace: string | null, produit: string): string {
  const nom = (nomEspace ?? '').replace(/\s+/g, ' ').trim().slice(0, NOM_ESPACE_MAX);
  return nom === '' ? produit : `${produit}, espace « ${nom} »`;
}

/** L'empreinte SHA-256 d'un jeton : seule elle est gardée en base. */
export const empreinteJeton = (jeton: string): string => createHash('sha256').update(jeton).digest('hex');

export interface DepsGestionWoo {
  store: Pick<PgWooStore, 'lire' | 'tenueAilleurs' | 'nomEspace' | 'ouvrirAutorisation' | 'autorisation' | 'acces' | 'couper' | 'attester' | 'attestation'>;
  /** L'espace a-t-il une boutique Shopify, même coupée ? (une plateforme par espace) */
  shopifyPresente(tenantId: string): Promise<boolean>;
  /** `sonderBoutique` lié à `fetchPublic` par le câblage. */
  sonder(adresse: string): Promise<{ ok: true; adresse: string; nom: string | null } | RefusWoo>;
  /** `supprimerWebhook` lié à `fetchPublic` par le câblage. */
  supprimerWebhook(adresse: string, cles: ClesWoo, id: number): Promise<{ ok: true } | RefusWoo>;
  /** `ENCRYPTION_KEY` sait chiffrer : sans elle, aucune clé de boutique ne peut être gardée. Sondé au câblage. */
  chiffrementPret: boolean;
  /** L'API vue par cet espace (`racinePublique`) : le retour de WooCommerce, la page de retour de Claude Code et nos webhooks s'en dérivent. */
  baseApi: AdresseParEspace;
  /** Le nom du produit pour cet espace : celui de l'agence chez un marchand. */
  nomDuProduit(tenantId: string): Promise<string>;
  /** La console de l'espace, où la boutique ramène. */
  baseConsole: AdresseParEspace;
  now?: () => number;
}

/** Ce qu'une demande rend : le lien à ouvrir, connecté en administrateur de WordPress, avant `expireLe`. */
export interface DemandeWoo { lien: string; expireLe: string; adresse: string }

export async function demanderBranchement(
  deps: DepsGestionWoo, tenantId: string, saisie: { adresse: unknown }, par: string | null, origine: OrigineWoo,
): Promise<IssueWoo<DemandeWoo>> {
  if (!wooBranchable(deps.chiffrementPret, await deps.baseApi(tenantId))) {
    return refus(503, 'Le branchement d’une boutique WooCommerce n’est pas configuré sur cette instance.');
  }
  const saisie1 = adresseBoutique(saisie.adresse);
  if (saisie1 === null) {
    return refus(400, 'adresse : l’adresse de la boutique, en https (par exemple https://maboutique.fr, ou https://monsite.fr/boutique si WordPress est installé dans un dossier).');
  }
  if (await deps.shopifyPresente(tenantId)) return refus(409, PHRASE_AUTRE_PLATEFORME);
  const sonde = await deps.sonder(saisie1);
  if (!sonde.ok) return refus(sonde.cause === 'panne' ? 503 : 422, sonde.message);
  const adresse = sonde.adresse;
  if (await deps.store.tenueAilleurs(tenantId, adresse)) return refus(409, PHRASE_AILLEURS);
  const jeton = randomBytes(32).toString('base64url');
  const expireLe = new Date((deps.now ?? Date.now)() + DUREE_AUTORISATION_MS);
  await deps.store.ouvrirAutorisation(tenantId, { empreinte: empreinteJeton(jeton), adresse, origine, par, expireLe });
  const lien = lienAutorisation({
    adresse,
    nomApp: nomApplicationWoo(await deps.store.nomEspace(tenantId), await deps.nomDuProduit(tenantId)),
    jeton,
    retour: origine === 'console' ? adresseRetourConsoleWoo(await deps.baseConsole(tenantId)) : adresseRetourWoo(await deps.baseApi(tenantId)),
    rappel: adresseRappelWoo(await deps.baseApi(tenantId)),
  });
  journaliser('info', 'woocommerce_branchement_demande', { tenantId, origine });
  return { ok: true, valeur: { lien, expireLe: expireLe.toISOString(), adresse } };
}

/**
 * Le corps que WooCommerce poste à `callback_url` (mesuré sur sa source, `WC_Auth::post_consumer_data`) : `key_id`,
 * `user_id` (notre jeton, rendu tel quel), `consumer_key`, `consumer_secret`, `key_permissions`. Lu par `safeParse`,
 * jamais par un `as`.
 */
export const schemaRetourWoo = z.object({
  user_id: z.union([z.string(), z.number()]),
  consumer_key: z.string().min(1).max(200),
  consumer_secret: z.string().min(1).max(200),
  key_permissions: z.string().max(40),
});

/** Notre jeton : 32 octets en base64url, soit 43 caractères. Un autre format n'est même pas cherché en base. */
const JETON = /^[A-Za-z0-9_-]{43}$/;

export interface DepsRetourWoo {
  store: Pick<PgWooStore, 'recevoirAutorisation' | 'finirAutorisation'>;
  /** Met la finalisation en file (`woocommerce-branchement`). */
  enfiler(job: { tenantId: string; empreinte: string }): Promise<void>;
}

/**
 * Le retour de WooCommerce : 200 seulement pour un jeton vivant, jamais servi, et des clés en lecture et écriture.
 * 🔴 Un refus fait révoquer la clé par WooCommerce (à confirmer par l'essai réel) : c'est ce qu'on veut pour un retour
 * qui n'est pas le nôtre.
 */
export async function recevoirRetour(deps: DepsRetourWoo, corps: unknown): Promise<200 | 400 | 401 | 503> {
  const lu = schemaRetourWoo.safeParse(corps);
  if (!lu.success) return 400;
  if (lu.data.key_permissions !== 'read_write') return 400;
  const jeton = String(lu.data.user_id);
  if (!JETON.test(jeton)) return 401;
  const empreinte = empreinteJeton(jeton);
  const r = await deps.store.recevoirAutorisation(empreinte, { cle: lu.data.consumer_key, secret: lu.data.consumer_secret });
  if (r.issue !== 'recue') {
    journaliser('warn', 'woocommerce_retour_refuse', { issue: r.issue });
    return 401;
  }
  try {
    await deps.enfiler({ tenantId: r.tenantId, empreinte });
  } catch (err) {
    // Le jeton est servi : sans finalisation, ses clés resteraient en attente pour rien. Effacées, la demande dit l'échec.
    await deps.store.finirAutorisation(r.tenantId, empreinte, 'La finalisation n’a pas pu démarrer : recommencez le branchement.');
    journaliser('error', 'woocommerce_finalisation_non_enfilee', { tenantId: r.tenantId, erreur: String(err) });
    return 503;
  }
  return 200;
}

export interface EtatWoo {
  branchable: boolean;
  boutique: (VueBoutiqueWoo & { webhooksOk: boolean }) | null;
  /** La dernière demande : `enCours` tant qu'elle n'est ni finie ni expirée sans retour. */
  demande: (AutorisationWoo & { enCours: boolean }) | null;
  attestation: AttestationWoo | null;
}

export async function etatWoo(deps: DepsGestionWoo, tenantId: string): Promise<EtatWoo> {
  const [boutique, demande, attestation] = await Promise.all([
    deps.store.lire(tenantId), deps.store.autorisation(tenantId), deps.store.attestation(tenantId),
  ]);
  const maintenant = (deps.now ?? Date.now)();
  return {
    branchable: wooBranchable(deps.chiffrementPret, await deps.baseApi(tenantId)),
    boutique: boutique === null ? null : { ...boutique, webhooksOk: boutique.etat === 'connectee' && boutique.webhooks.length >= 2 },
    demande: demande === null ? null : {
      ...demande,
      enCours: demande.finieLe === null && (demande.recueLe !== null
        ? Date.parse(demande.recueLe) + FINALISATION_MAX_MS > maintenant
        : Date.parse(demande.expireLe) > maintenant),
    },
    attestation,
  };
}

/**
 * Débrancher : nos webhooks supprimés chez la boutique (au mieux), les clés effacées ; fiches et commandes restent.
 * Aucune API ne supprime la clé REST chez WooCommerce : son nom est rendu (`cleARevoquer`), pour que le marchand la
 * supprime lui-même (WooCommerce > Réglages > Avancé > API REST).
 */
export async function couperWoo(deps: DepsGestionWoo, tenantId: string): Promise<IssueWoo<{ dejaCoupee: boolean; cleARevoquer: string }>> {
  const acces = await deps.store.acces(tenantId);
  if (acces === null) return refus(409, PHRASE_SANS_BOUTIQUE);
  if (acces.cles !== null) {
    for (const id of acces.webhooks) {
      const s = await deps.supprimerWebhook(acces.adresse, acces.cles, id);
      if (!s.ok) journaliser('warn', 'woocommerce_webhook_non_supprime', { tenantId, cause: s.cause });
    }
  }
  const changee = await deps.store.couper(tenantId, 'débranchée depuis Messaging Me');
  return { ok: true, valeur: { dejaCoupee: !changee, cleARevoquer: nomApplicationWoo(await deps.store.nomEspace(tenantId), await deps.nomDuProduit(tenantId)) } };
}

/** L'attestation du consentement des clients : la phrase de Shopify (elle ne nomme aucune plateforme), historisée. */
export async function attesterWoo(
  deps: DepsGestionWoo, tenantId: string, a: { coche: boolean; langue: 'fr' | 'en'; origine: OrigineWoo }, par: string | null,
): Promise<IssueWoo<AttestationWoo | null>> {
  const b = await deps.store.lire(tenantId);
  if (b === null || b.etat !== 'connectee') return refus(409, 'Branchez d’abord la boutique WooCommerce, puis attestez le consentement de ses clients.');
  await deps.store.attester(tenantId, { adresse: b.adresse, coche: a.coche, texte: TEXTE_ATTESTATION_SHOPIFY[a.langue], par, origine: a.origine });
  return { ok: true, valeur: await deps.store.attestation(tenantId) };
}
