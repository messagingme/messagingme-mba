import { createHmac, timingSafeEqual } from 'node:crypto';
import { PREFIXE_VISITEUR } from '../crm/identity';

/**
 * LE JETON D'UN VISITEUR DU SITE : la seule preuve de qui il est, gardée dans le stockage du site du client et rendue à chaque
 * appel. Il n'ouvre que les messages `site` de ce visiteur, dans CET espace.
 *
 * `<visiteur>.<date en millisecondes, base 36>.<signature>`. 🔴 L'espace est signé et jamais écrit : il vient du widget de
 * l'adresse, donc un jeton pris sur le site d'un client ne se lit pas chez un autre. HMAC avec un secret dérivé de `AUTH_SECRET`
 * pour ce seul usage (modèle : `src/emails-produit/desinscription.ts`). Il n'expire pas : c'est la mémoire du visiteur.
 */
const VISITEUR = new RegExp(`^${PREFIXE_VISITEUR}[0-9a-f]{32}$`);
const DATE_B36 = /^[0-9a-z]{1,12}$/;

/** Le HMAC du chat : une clé dérivée de `AUTH_SECRET` par usage, aucune signature d'un usage ne vaut pour un autre. */
export function signatureDuChat(usage: string, charge: string, secret: string): Buffer {
  if (!secret) throw new Error('chat du site : secret absent');
  return createHmac('sha256', createHmac('sha256', secret).update(usage, 'utf8').digest()).update(charge, 'utf8').digest();
}

const duVisiteur = (tenantId: string, visiteurId: string, le: string, secret: string): Buffer =>
  signatureDuChat('chat-site:visiteur:v1', `${tenantId.toLowerCase()}.${visiteurId}.${le}`, secret);

/**
 * Le visiteur qui naît d'une clé tirée au hasard par son navigateur (128 bits), et que nous n'écrivons nulle part. 🔴 Dérivé, et non
 * tiré ici : un premier message renvoyé parce que sa réponse s'est perdue retombe sur la même personne et sur le même message. Sans
 * le secret, personne ne calcule l'adresse d'un visiteur ; sans sa clé, personne n'obtient son jeton.
 */
export function visiteurNe(tenantId: string, cle: string, secret: string): string {
  return `${PREFIXE_VISITEUR}${signatureDuChat('chat-site:naissance:v1', `${tenantId.toLowerCase()}.${cle}`, secret).toString('hex').slice(0, 32)}`;
}

export function signerVisiteur(tenantId: string, visiteurId: string, secret: string, le: Date): string {
  if (!VISITEUR.test(visiteurId)) throw new Error('chat du site : ce n’est pas un visiteur');
  const date = le.getTime().toString(36);
  return `${visiteurId}.${date}.${duVisiteur(tenantId, visiteurId, date, secret).toString('base64url')}`;
}

/** Le visiteur d'un jeton lu pour cet espace, ou `null` : mal formé, retouché, d'un autre espace, secret absent. Temps constant. */
export function lireVisiteur(jeton: string, tenantId: string, secret: string): { visiteurId: string; le: Date } | null {
  if (!secret || jeton.length > 200) return null;
  const morceaux = jeton.split('.');
  if (morceaux.length !== 3) return null;
  const [visiteurId, date, sig] = morceaux as [string, string, string];
  if (!VISITEUR.test(visiteurId) || !DATE_B36.test(date)) return null;
  const attendue = duVisiteur(tenantId, visiteurId, date, secret);
  const recue = Buffer.from(sig, 'base64url');
  if (recue.length !== attendue.length || !timingSafeEqual(recue, attendue)) return null;
  return { visiteurId, le: new Date(parseInt(date, 36)) };
}

/** La clé sous laquelle la bulle range le jeton : une par espace, commune à ses widgets, qui ne dit pas lequel. */
export function cleDeStockage(tenantId: string, secret: string): string {
  return `mm-chat-${signatureDuChat('chat-site:stockage:v1', tenantId.toLowerCase(), secret).toString('base64url').slice(0, 12)}`;
}
