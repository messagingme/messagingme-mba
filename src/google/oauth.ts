import { createHash } from 'node:crypto';
import { z } from 'zod';
import { parseRetryAfter, withRetry, type RetryOpts } from '../meta/http';
import { verifyGoogleIdToken, type GoogleIdentity } from '../auth/google';
import { DELAI_GOOGLE_MS, GoogleRejouable, type HttpGoogle, type ReponseGoogle } from './http';

/**
 * L'OAUTH DE GOOGLE (intégration Google Sheets, tâche 2 du plan `2026-12-04-integration-google-sheets.md`) : le premier
 * OAuth à jeton de rafraîchissement du dépôt. La console ouvre le client JavaScript de Google en fenêtre surgissante (flux
 * « code », `redirect_uri=postmessage`) ; le serveur échange le code contre un jeton de rafraîchissement, qu'il chiffre et
 * garde, puis en tire des jetons d'accès d'une heure.
 *
 * - Le droit demandé est `drive.file` seul (non sensible) : l'app n'ouvre que les fichiers choisis dans le sélecteur.
 *   Google laisse l'utilisateur décocher un droit : un échange sans lui est refusé.
 * - L'adresse du compte se lit dans le jeton d'identité, vérifié comme à la connexion à la console (`verifyGoogleIdToken`).
 * - Un jeton d'accès se garde en mémoire jusqu'à cinq minutes avant son expiration, une demande en vol par connexion :
 *   des écritures simultanées d'un même espace ne rafraîchissent qu'une fois.
 * - `invalid_grant` au rafraîchissement lève `ConnexionGoogleRefusee` : accès retiré chez Google, mot de passe changé,
 *   six mois sans usage. L'appelant marque la connexion refusée.
 *
 * 🔴 Le secret du client OAuth et le jeton de rafraîchissement ne sortent jamais de ce module : ni réponse, ni journal.
 */

export const DROIT_DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
/** L'envoi de mails seul (boîtes Gmail de Tools > SMTP email), « sensible » chez Google ; jamais `https://mail.google.com/`. */
export const DROIT_GMAIL_SEND = 'https://www.googleapis.com/auth/gmail.send';
const JETONS = 'https://oauth2.googleapis.com/token';
const REVOCATION = 'https://oauth2.googleapis.com/revoke';
/** Un jeton d'accès se renouvelle cinq minutes avant son expiration. */
export const MARGE_RENOUVELLEMENT_MS = 5 * 60_000;

export interface ConfigOauthGoogle {
  clientId: string;
  clientSecret: string;
  http: HttpGoogle;
  retry?: RetryOpts;
  /** La vérification du jeton d'identité : celle de la connexion à la console par défaut, un faux en test. */
  verifierIdentite?: (idToken: string, clientId: string) => Promise<GoogleIdentity | null>;
  maintenant?: () => number;
}

/** Google refuse le jeton de rafraîchissement : la connexion de l'espace est à refaire. */
export class ConnexionGoogleRefusee extends Error {
  constructor() { super('Google refuse le jeton de rafraîchissement de cette connexion'); }
}

/** Google répond, mais ni par un jeton ni par un refus du jeton (un client OAuth mal posé, une réponse illisible). */
export class GoogleEnPanne extends Error {
  constructor(readonly statut: number) { super(`Google en panne (${statut})`); }
}

/**
 * Les refus de l'échange, nommés pour la console : `code` (code expiré, déjà utilisé, ou d'un autre client), `sans_jeton`
 * (Google n'a pas rendu de jeton de rafraîchissement, et aucun autre espace n'en prête un : la route le décide),
 * `droit` (accès à Drive décoché), `identite` (jeton d'identité absent, invalide, ou adresse non vérifiée), `panne`
 * (Google indisponible, instance sans client OAuth).
 */
export type RefusEchangeGoogle = 'code' | 'sans_jeton' | 'droit' | 'identite' | 'panne';
export type IssueEchangeGoogle =
  /**
   * `jetonRafraichissement` vaut `null` quand Google n'en rend pas : il ne le rend qu'au PREMIER consentement d'un compte, et
   * le client « code » de GIS ne sait pas forcer ce consentement. L'identité, elle, est toujours vérifiée.
   */
  | { ok: true; jetonRafraichissement: string | null; email: string }
  | { ok: false; cause: RefusEchangeGoogle };

const schemaJetons = z.object({
  access_token: z.string().min(1).max(4096),
  expires_in: z.number().int().positive().max(86_400),
  refresh_token: z.string().min(1).max(4000).optional(),
  scope: z.string().max(4000).optional(),
  id_token: z.string().min(1).max(8192).optional(),
}).passthrough();
const schemaErreur = z.object({ error: z.string().max(200) }).passthrough();

/** Un formulaire posté à Google, 429, 5xx et réseau rejoués. */
async function poster(cfg: ConfigOauthGoogle, url: string, form: Record<string, string>): Promise<ReponseGoogle> {
  return withRetry(async () => {
    const r = await cfg.http.requete('POST', url, { accept: 'application/json' }, { form }, { signal: AbortSignal.timeout(DELAI_GOOGLE_MS) });
    if (r.status === 429 || r.status >= 500) throw new GoogleRejouable(r.status, r.status === 429 ? parseRetryAfter(r.headers) : undefined);
    return r;
  }, cfg.retry);
}

/**
 * Le code de la fenêtre surgissante contre un jeton de rafraîchissement et l'adresse du compte. Ne lève jamais.
 *
 * L'adresse de retour de l'échange : `postmessage`, l'usage du flux en fenêtre surgissante ; si Google la refuse
 * (`redirect_uri_mismatch`), l'origine de la page de la console qui a ouvert la fenêtre, comme le dit le guide du code
 * model. `origine` n'arrive ici que vérifiée contre la liste des origines de la console (la route).
 */
export async function echangerCode(cfg: ConfigOauthGoogle, code: string, origine: string | null = null): Promise<IssueEchangeGoogle> {
  return echanger(cfg, code, origine !== null ? ['postmessage', origine] : ['postmessage'], DROIT_DRIVE_FILE);
}

/**
 * L'échange d'une connexion Gmail (redirection pleine page, `prompt=consent`, `src/google/gmail-autorisation.ts`) : l'adresse
 * de retour exacte de la demande, le droit `gmail.send` exigé, et un jeton de rafraîchissement exigé (`prompt=consent` le fait
 * toujours rendre ; son absence est refusée, jamais une boîte sans accès durable).
 */
export async function echangerCodeGmail(
  cfg: ConfigOauthGoogle, code: string, redirectUri: string,
): Promise<{ ok: true; jetonRafraichissement: string; email: string } | { ok: false; cause: RefusEchangeGoogle }> {
  const r = await echanger(cfg, code, [redirectUri], DROIT_GMAIL_SEND);
  if (!r.ok) return r;
  if (r.jetonRafraichissement === null) return { ok: false, cause: 'sans_jeton' };
  return { ok: true, jetonRafraichissement: r.jetonRafraichissement, email: r.email };
}

/** L'échange commun : chaque adresse de retour essayée dans l'ordre tant que Google répond `redirect_uri_mismatch`. */
async function echanger(cfg: ConfigOauthGoogle, code: string, adresses: readonly string[], droit: string): Promise<IssueEchangeGoogle> {
  if (cfg.clientId === '' || cfg.clientSecret === '') return { ok: false, cause: 'panne' };
  const poste = (redirectUri: string) => poster(cfg, JETONS, {
    code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code',
  });
  let r: ReponseGoogle;
  try {
    r = await poste(adresses[0] ?? 'postmessage');
    for (const suivante of adresses.slice(1)) {
      if (!(r.status === 400 && schemaErreur.safeParse(r.json).data?.error === 'redirect_uri_mismatch')) break;
      r = await poste(suivante);
    }
  } catch {
    return { ok: false, cause: 'panne' };
  }
  if (r.status === 400) return { ok: false, cause: 'code' };
  if (r.status !== 200) return { ok: false, cause: 'panne' };
  const jetons = schemaJetons.safeParse(r.json);
  if (!jetons.success) return { ok: false, cause: 'panne' };
  if (!(jetons.data.scope ?? '').split(' ').includes(droit)) return { ok: false, cause: 'droit' };
  const identite = await (cfg.verifierIdentite ?? verifyGoogleIdToken)(jetons.data.id_token ?? '', cfg.clientId);
  if (!identite || !identite.emailVerified) return { ok: false, cause: 'identite' };
  return { ok: true, jetonRafraichissement: jetons.data.refresh_token ?? null, email: identite.email };
}

export interface JetonsGoogle {
  /** Un jeton d'accès valide encore au moins cinq minutes. Lève `ConnexionGoogleRefusee` ou `GoogleEnPanne`. */
  jetonAcces(jetonRafraichissement: string): Promise<string>;
  /** Oublie le jeton d'accès d'une connexion (débranchée, ou refusée par l'API). */
  oublier(jetonRafraichissement: string): void;
}

/** Les jetons d'accès d'un processus, gardés en mémoire par connexion (désignée par l'empreinte de son jeton). */
export function creerJetonsGoogle(cfg: ConfigOauthGoogle): JetonsGoogle {
  const maintenant = cfg.maintenant ?? (() => Date.now());
  const cache = new Map<string, { jeton: string; expireA: number }>();
  const enVol = new Map<string, Promise<string>>();
  const cle = (jeton: string): string => createHash('sha256').update(jeton).digest('hex');

  const rafraichir = async (k: string, jetonRafraichissement: string): Promise<string> => {
    if (cfg.clientId === '' || cfg.clientSecret === '') throw new GoogleEnPanne(0);
    const r = await poster(cfg, JETONS, {
      client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: jetonRafraichissement, grant_type: 'refresh_token',
    });
    if (r.status === 400 || r.status === 401) {
      const erreur = schemaErreur.safeParse(r.json);
      if (erreur.success && erreur.data.error === 'invalid_grant') throw new ConnexionGoogleRefusee();
      throw new GoogleEnPanne(r.status);
    }
    const jetons = schemaJetons.safeParse(r.json);
    if (r.status !== 200 || !jetons.success) throw new GoogleEnPanne(r.status);
    cache.set(k, { jeton: jetons.data.access_token, expireA: maintenant() + jetons.data.expires_in * 1000 });
    return jetons.data.access_token;
  };

  return {
    async jetonAcces(jetonRafraichissement) {
      const k = cle(jetonRafraichissement);
      const garde = cache.get(k);
      if (garde && garde.expireA - MARGE_RENOUVELLEMENT_MS > maintenant()) return garde.jeton;
      const vol = enVol.get(k);
      if (vol) return vol;
      const demande = rafraichir(k, jetonRafraichissement).finally(() => enVol.delete(k));
      enVol.set(k, demande);
      return demande;
    },
    oublier(jetonRafraichissement) {
      cache.delete(cle(jetonRafraichissement));
    },
  };
}

/** Révoque le jeton chez Google au débranchement. Au mieux : un échec n'empêche pas d'oublier la connexion chez nous. */
export async function revoquerGoogle(cfg: ConfigOauthGoogle, jetonRafraichissement: string): Promise<boolean> {
  try {
    const r = await poster(cfg, REVOCATION, { token: jetonRafraichissement });
    return r.status === 200;
  } catch {
    return false;
  }
}
