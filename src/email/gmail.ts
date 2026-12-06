import MailComposer from 'nodemailer/lib/mail-composer';
import { z } from 'zod';
import { parseRetryAfter, withRetry, type RetryOpts } from '../meta/http';
import { ConnexionGoogleRefusee, type JetonsGoogle } from '../google/oauth';
import { DELAI_GOOGLE_MS, GoogleRejouable, type HttpGoogle, type ReponseGoogle } from '../google/http';
import type { JournalAppels } from '../agent/catalog';
import type { DecryptedEmailAccount } from './types';
import type { SmtpMessage } from './smtp';
import type { PreparedEmailSender } from './resolver';

/**
 * L'ENVOI PAR UNE BOÎTE GMAIL (plan `2026-12-06-gmail-smtp-email.md`, tâche 3) : le message est compilé par nodemailer,
 * puis posté à l'API Gmail (`users.messages.send`) avec un jeton d'accès tiré du jeton de rafraîchissement de la boîte.
 * Le droit `gmail.send` seul : l'envoi SMTP en XOAUTH2 exigerait le droit restreint `https://mail.google.com/`.
 *
 * 🔴 LA COPIE CACHÉE EST GARDÉE DANS LE MESSAGE BRUT (`keepBcc`). L'API Gmail lit les destinataires dans les en-têtes, et
 * nodemailer retire `Bcc` du message qu'il compile : sans `keepBcc`, les destinataires cachés du bloc « Envoi de mail » ne
 * recevraient rien, en silence. Gmail retire l'en-tête des copies livrées.
 * 🔴 Un envoi refusé AVANT d'être pris (429 de débit, 403 de débit) se rejoue ; un 5xx, un délai dépassé ou une coupure
 * réseau ne se rejouent PAS : on ne sait pas si Gmail a envoyé, et un second essai enverrait le mail deux fois au client.
 * 🔴 Le jeton (de rafraîchissement ou d'accès) ne sort jamais d'ici : ni message d'erreur, ni journal.
 */

export const ENVOI_GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

/** Google a retiré l'accès à la boîte : le jeton ne vaut plus, ou l'administrateur Workspace bloque l'application. */
export class AccesGmailRetire extends Error {
  constructor(
    /** Vrai si CET envoi a marqué la boîte : le journal des erreurs n'en dit qu'une ligne. */
    readonly premiere: boolean,
    /** Le libellé de la boîte, que le journal des erreurs nomme. */
    readonly libelle: string,
    readonly cause: 'jeton' | 'domaine' = 'jeton',
  ) {
    super(cause === 'domaine'
      ? 'L’administrateur de ce compte Google Workspace bloque Messaging Me : demandez-lui d’autoriser l’application, puis reconnectez la boîte dans Tools > SMTP email.'
      : 'Google a retiré l’accès à cette boîte : reconnectez-la dans Tools > SMTP email.');
  }
}

/** Google indisponible ou trop sollicité, au-delà des reprises : le message n'est pas parti, ou on ne sait pas. */
export class GmailIndisponible extends Error {
  constructor() { super('Gmail n’a pas pu envoyer ce message (Google indisponible ou trop sollicité) : réessayez plus tard.'); }
}

/** Le compte Gmail a atteint son plafond d'envoi (500 destinataires par jour en gmail.com, 2 000 en Workspace). */
export class PlafondGmailAtteint extends Error {
  constructor(readonly libelle: string) { super('Plafond d’envoi quotidien de Gmail atteint : les envois reprendront demain.'); }
}

export interface DepsGmail {
  jetons: JetonsGoogle;
  http: HttpGoogle;
  retry?: RetryOpts;
  marquerAccesRetire(tenantId: string, id: string): Promise<boolean>;
}

/** Le message RFC 2822 de l'envoi, avec les mêmes champs que `sendSmtpEmail`, la copie cachée GARDÉE. */
export async function compilerMessageBrut(account: DecryptedEmailAccount, msg: SmtpMessage): Promise<Buffer> {
  const noeud = new MailComposer({
    from: account.fromName ? { name: account.fromName, address: account.fromAddress } : account.fromAddress,
    to: msg.to,
    ...(msg.bcc && msg.bcc.length > 0 ? { bcc: msg.bcc } : {}),
    ...(account.replyTo ? { replyTo: account.replyTo } : {}),
    subject: msg.subject,
    ...(msg.text !== undefined ? { text: msg.text } : {}),
    ...(msg.html !== undefined ? { html: msg.html } : {}),
  }).compile();
  noeud.keepBcc = true;
  return noeud.build();
}

const schemaErreur = z.object({
  error: z.object({
    message: z.string().max(2000).optional(),
    status: z.string().max(200).optional(),
    errors: z.array(z.object({ reason: z.string().max(200).optional() }).passthrough()).max(20).optional(),
  }).passthrough(),
}).passthrough();

function lireErreur(r: ReponseGoogle): { message: string; raisons: string[]; statut: string } {
  const e = schemaErreur.safeParse(r.json);
  if (!e.success) return { message: '', raisons: [], statut: '' };
  return {
    message: e.data.error.message ?? '',
    raisons: (e.data.error.errors ?? []).map((x) => x.reason ?? ''),
    statut: e.data.error.status ?? '',
  };
}

/** Le plafond d'envoi du compte : « 429 Too many requests: User-rate limit exceeded (Mail sending) » (aide de l'API Gmail). */
function estPlafondEnvoi(r: ReponseGoogle): boolean {
  return r.status === 429 && /mail sending/i.test(lireErreur(r).message);
}

/** Refusé pour débit, donc jamais envoyé : on peut rejouer. */
function estRefusDeDebit(r: ReponseGoogle): boolean {
  if (r.status === 429) return !estPlafondEnvoi(r);
  if (r.status !== 403) return false;
  const { raisons } = lireErreur(r);
  return raisons.includes('rateLimitExceeded') || raisons.includes('userRateLimitExceeded');
}

/** Le droit d'envoyer manque (décoché, retiré) : l'accès est à refaire. */
function estDroitManquant(r: ReponseGoogle): boolean {
  if (r.status !== 403) return false;
  const { raisons, statut, message } = lireErreur(r);
  return raisons.includes('insufficientPermissions') || statut === 'PERMISSION_DENIED' && /scope/i.test(message);
}

function estBloqueParLeDomaine(r: ReponseGoogle): boolean {
  return r.status === 403 && lireErreur(r).raisons.includes('domainPolicy');
}

/**
 * L'envoyeur d'une boîte Gmail. Une boîte déjà marquée « accès retiré » ne sollicite plus Google : sa reconnexion lève la
 * marque et vide le cache du résolveur.
 */
export function envoyeurGmail(deps: DepsGmail, account: DecryptedEmailAccount): PreparedEmailSender {
  const retirer = async (cause: 'jeton' | 'domaine'): Promise<never> => {
    throw new AccesGmailRetire(await deps.marquerAccesRetire(account.tenantId, account.id), account.label, cause);
  };
  const jeton = async (): Promise<string> => {
    try {
      return await deps.jetons.jetonAcces(account.password);
    } catch (err) {
      if (err instanceof ConnexionGoogleRefusee) return retirer('jeton');
      throw err;
    }
  };
  const poster = (acces: string, raw: string): Promise<ReponseGoogle> => withRetry(async () => {
    let r: ReponseGoogle;
    try {
      r = await deps.http.requete('POST', ENVOI_GMAIL, { authorization: `Bearer ${acces}`, accept: 'application/json' }, { json: { raw } },
        { signal: AbortSignal.timeout(DELAI_GOOGLE_MS) });
    } catch {
      // Une coupure peut survenir APRÈS que Gmail a pris le message : jamais rejouée (`withRetry` rejoue `fetch failed`).
      throw new GmailIndisponible();
    }
    if (estRefusDeDebit(r)) throw new GoogleRejouable(r.status, parseRetryAfter(r.headers));
    return r;
  }, deps.retry);

  return async (msg) => {
    if (account.accesRetireLe !== null) throw new AccesGmailRetire(false, account.label);
    const raw = (await compilerMessageBrut(account, msg)).toString('base64url');
    let r: ReponseGoogle;
    try {
      r = await poster(await jeton(), raw);
      if (r.status === 401) {
        // Un jeton d'accès révoqué entre-temps : un neuf, une seule fois ; un second 401 dit l'accès retiré.
        deps.jetons.oublier(account.password);
        r = await poster(await jeton(), raw);
      }
    } catch (err) {
      // Rafraîchissement en panne, réseau, délai, débit au-delà des reprises : jamais le détail, qui pourrait citer un jeton.
      if (err instanceof AccesGmailRetire) throw err;
      throw new GmailIndisponible();
    }
    if (r.status >= 200 && r.status < 300) return;
    if (r.status === 401 || estDroitManquant(r)) return retirer('jeton');
    if (estBloqueParLeDomaine(r)) return retirer('domaine');
    if (estPlafondEnvoi(r)) throw new PlafondGmailAtteint(account.label);
    throw new Error(`Gmail a refusé ce message (statut ${r.status}).`);
  };
}

/**
 * Une ligne du journal des erreurs système pour un envoi Gmail d'un scénario (même forme que `noterEchecSheets`), au nom de
 * la boîte, sans aucune donnée du contact. Un journal muet ne fait jamais échouer le parcours.
 */
export async function noterEchecGmail(
  journal: Pick<JournalAppels, 'ouvrir' | 'clore'>, tenantId: string, libelle: string, statut: 'refuse' | 'erreur_outil', erreur: string,
): Promise<void> {
  try {
    const id = await journal.ouvrir({
      tenantId, sessionId: null, toolId: null, toolName: `Envoi de mail : ${libelle}`.slice(0, 200), origin: 'scenario',
      argsRediges: {}, source: 'scenario',
    });
    await journal.clore({ tenantId, id, status: statut, dureeMs: 0, erreur: erreur.slice(0, 500) });
  } catch {
    // Un journal muet ne doit pas faire échouer le parcours.
  }
}

/**
 * Ce qu'un envoi Gmail raté d'un scénario écrit au journal des erreurs système : l'accès retiré une seule fois (au marquage),
 * le plafond quotidien une fois par boîte et par jour (UTC), retenu en mémoire du processus (au pire une ligne par copie du
 * worker). Tout autre échec reste ce qu'il était : compté par l'exécuteur, sans ligne.
 */
export function creerNoteurEchecsGmail(
  journal: Pick<JournalAppels, 'ouvrir' | 'clore'>, maintenant: () => Date = () => new Date(),
): (tenantId: string, accountId: string, err: unknown) => Promise<void> {
  const plafondsNotes = new Set<string>();
  let jour = '';
  return async (tenantId, accountId, err) => {
    if (err instanceof AccesGmailRetire) {
      if (err.premiere) await noterEchecGmail(journal, tenantId, err.libelle, 'refuse', err.message);
      return;
    }
    if (!(err instanceof PlafondGmailAtteint)) return;
    const aujourdhui = maintenant().toISOString().slice(0, 10);
    if (aujourdhui !== jour) {
      plafondsNotes.clear();
      jour = aujourdhui;
    }
    const cle = `${tenantId}:${accountId}`;
    if (plafondsNotes.has(cle)) return;
    plafondsNotes.add(cle);
    await noterEchecGmail(journal, tenantId, err.libelle, 'erreur_outil', err.message);
  };
}
