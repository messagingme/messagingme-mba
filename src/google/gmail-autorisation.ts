import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { DROIT_GMAIL_SEND } from './oauth';

/**
 * LA CONNEXION D'UNE BOÎTE GMAIL (plan `2026-12-06-gmail-smtp-email.md`, tâche 4) : une redirection pleine page vers Google,
 * puis un retour sur une page de la console (`CHEMIN_RETOUR_GMAIL`), qui passe le code à l'API sous la session de l'admin.
 *
 * - `prompt=consent` fait rendre un jeton de rafraîchissement à CHAQUE connexion. Le client « code » de Google Identity
 *   Services (Google Sheets) n'a pas ce réglage : un compte déjà consenti n'y rend plus de jeton.
 * - L'état voyage par Google et revient par une page que n'importe quel lien peut ouvrir : il est SIGNÉ par le serveur et
 *   lie la demande à un espace, un membre, la boîte à reconnecter et une expiration. Une clé dérivée de `AUTH_SECRET` pour
 *   ce seul usage : un état ne vaut jamais une session, ni l'inverse (modèle de `src/emails-produit/desinscription.ts`).
 */

export const CHEMIN_RETOUR_GMAIL = '/settings/email/gmail';
/** Dix minutes : le temps de choisir un compte et d'accepter chez Google. */
export const DUREE_ETAT_GMAIL_MS = 600_000;
const AUTORISATION = 'https://accounts.google.com/o/oauth2/v2/auth';
const USAGE = 'gmail:etat:v1';
const LONGUEUR_MAX = 2000;

export interface EtatGmail {
  tenantId: string;
  userId: string;
  /** La boîte à reconnecter, `null` pour une boîte neuve. */
  boiteId: string | null;
  /** Instant d'expiration, en millisecondes. */
  expireA: number;
}

const schemaEtat = z.object({
  tenantId: z.string().uuid(),
  userId: z.string().min(1).max(100),
  boiteId: z.string().uuid().nullable(),
  expireA: z.number().int().positive(),
}).strict();

const cle = (secret: string): Buffer => createHmac('sha256', secret).update(USAGE, 'utf8').digest();
const signature = (charge: string, secret: string): Buffer => createHmac('sha256', cle(secret)).update(charge, 'utf8').digest();

/** L'état d'une demande : `<charge en base64url>.<signature en base64url>`. Un secret vide est refusé. */
export function signerEtatGmail(e: EtatGmail, secret: string): string {
  if (!secret) throw new Error('gmail : secret de l’état absent');
  const charge = Buffer.from(JSON.stringify(e), 'utf8').toString('base64url');
  return `${charge}.${signature(charge, secret).toString('base64url')}`;
}

/** Ce que l'état désigne, ou `null` s'il est mal formé, mal signé, expiré, ou si le secret manque. Temps constant. */
export function lireEtatGmail(etat: string, secret: string, maintenant: number): EtatGmail | null {
  if (!secret || typeof etat !== 'string' || etat.length > LONGUEUR_MAX) return null;
  const morceaux = etat.split('.');
  if (morceaux.length !== 2) return null;
  const [charge, sig] = morceaux as [string, string];
  const attendue = signature(charge, secret);
  const recue = Buffer.from(sig, 'base64url');
  if (recue.length !== attendue.length || !timingSafeEqual(recue, attendue)) return null;
  let brut: unknown;
  try {
    brut = JSON.parse(Buffer.from(charge, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const lu = schemaEtat.safeParse(brut);
  if (!lu.success || lu.data.expireA <= maintenant) return null;
  return lu.data;
}

/** L'adresse de Google où la console envoie l'admin. `loginHint` présélectionne le compte d'une boîte à reconnecter. */
export function adresseAutorisationGmail(o: { clientId: string; redirectUri: string; etat: string; loginHint?: string }): string {
  const p = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: 'code',
    scope: `openid email ${DROIT_GMAIL_SEND}`,
    access_type: 'offline',
    prompt: 'consent select_account',
    state: o.etat,
    ...(o.loginHint ? { login_hint: o.loginHint } : {}),
  });
  return `${AUTORISATION}?${p.toString()}`;
}
