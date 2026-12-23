import { createHmac, timingSafeEqual } from 'node:crypto';
import { CATEGORIES, estCoupable, type CategorieCoupable } from './catalogue';

/**
 * LE LIEN DE DÉSINSCRIPTION (lot 7) : une personne et une catégorie, signées, sans connexion. Il voyage dans un e-mail
 * et dans l'en-tête `List-Unsubscribe`, donc il ne donne accès à RIEN d'autre que couper cette catégorie pour cette
 * personne ; « Mon compte » la rétablit.
 *
 * Le jeton : `<identité>.<catégorie>.<signature>`, la signature étant un HMAC SHA-256 du couple avec un secret dérivé
 * de `AUTH_SECRET` pour ce seul usage (un jeton de désinscription ne vaut jamais une session, ni l'inverse). Il n'expire
 * pas : un e-mail d'il y a un an doit encore pouvoir se désabonner.
 */

const USAGE = 'emails-produit:desinscription:v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleDerivee(secret: string): Buffer {
  return createHmac('sha256', secret).update(USAGE, 'utf8').digest();
}

/**
 * Le troisième sujet, à côté des deux catégories : les relances d'une inscription sans suite (2026-12-23). Aucune identité
 * n'existe encore, le jeton désigne la DEMANDE, et son arrêt efface l'adresse.
 */
const INSCRIPTION = 'inscription';

/** Ce qu'un jeton désigne : une catégorie pour une personne, ou une demande d'inscription. */
export type CibleDesinscription = { identityId: string; categorie: CategorieCoupable } | { demandeId: string };

function signature(id: string, sujet: CategorieCoupable | typeof INSCRIPTION, secret: string): Buffer {
  return createHmac('sha256', cleDerivee(secret)).update(`${id.toLowerCase()}.${sujet}`, 'utf8').digest();
}

function signer(id: string, sujet: CategorieCoupable | typeof INSCRIPTION, secret: string): string {
  if (!secret) throw new Error('desinscription : secret absent');
  return `${id.toLowerCase()}.${sujet}.${signature(id, sujet, secret).toString('base64url')}`;
}

/** Le jeton d'une personne pour une catégorie. Un secret vide est refusé : il signerait avec une clé connue de tous. */
export function jetonDesinscription(identityId: string, categorie: CategorieCoupable, secret: string): string {
  return signer(identityId, categorie, secret);
}

/** Le jeton qui arrête les relances d'une demande d'inscription et efface son adresse. */
export function jetonArretRelance(demandeId: string, secret: string): string {
  return signer(demandeId, INSCRIPTION, secret);
}

/** Ce qu'un jeton désigne, ou `null` s'il est mal formé, mal signé, ou si le secret manque. Temps constant. */
export function lireJetonDesinscription(jeton: string, secret: string): CibleDesinscription | null {
  if (!secret || typeof jeton !== 'string' || jeton.length > 200) return null;
  const morceaux = jeton.split('.');
  if (morceaux.length !== 3) return null;
  const [id, sujet, sig] = morceaux as [string, string, string];
  if (!UUID.test(id)) return null;
  if (sujet !== INSCRIPTION && (!(CATEGORIES as readonly string[]).includes(sujet) || !estCoupable(sujet as never))) return null;
  const attendue = signature(id, sujet as CategorieCoupable | typeof INSCRIPTION, secret);
  const recue = Buffer.from(sig, 'base64url');
  if (recue.length !== attendue.length || !timingSafeEqual(recue, attendue)) return null;
  if (sujet === INSCRIPTION) return { demandeId: id.toLowerCase() };
  return { identityId: id.toLowerCase(), categorie: sujet as CategorieCoupable };
}

/** L'adresse publique du lien, servie par l'API (`/e/desinscription/:code`, le code étant le jeton). */
export function lienDesinscription(baseApi: string, jeton: string): string {
  return `${baseApi.trim().replace(/\/+$/, '')}/e/desinscription/${encodeURIComponent(jeton)}`;
}
