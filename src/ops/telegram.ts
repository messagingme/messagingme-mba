import { Agent, fetch as fetchUndici } from 'undici';
import { config } from '../config';
import { messageDe } from '../lib/erreur';

/**
 * L'issue d'un envoi à Telegram : `recue` sur un 2xx ; `non_recue` sur un refus net (une réponse d'erreur), sans
 * configuration, ou une connexion jamais établie ; `incertaine` sur un délai dépassé ou une coupure en cours, quand
 * l'alerte a pu partir (relecture du lot E7 du Crédit WhatsApp, jaune 7 ; du lot V5, jaune 8).
 */
export type IssueTelegram = 'recue' | 'non_recue' | 'incertaine';

export interface OptionsTelegram {
  token?: string;
  chatId?: string;
  timeoutMs?: number;
  /** Des boutons sous le message ; `donnee` (64 octets au plus chez Telegram) revient au clic. */
  boutons?: ReadonlyArray<{ texte: string; donnee: string }>;
}

/**
 * Les échecs d'établissement de la connexion (le code de la cause d'un `fetch failed` d'undici) : la requête n'est
 * jamais partie, l'alerte n'a pas pu arriver.
 */
const CONNEXION_JAMAIS_ETABLIE: ReadonlySet<string> = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT',
]);

/**
 * 🔴 IPV4 SEUL, ET UNE CONNEXION QUI N'ABOUTIT PAS SE RETENTE (2026-12-18). Mesuré depuis la machine des workers : 8
 * connexions sur 30 vers Telegram n'aboutissent jamais (Meta : 30 sur 30), et aucune adresse IPv6 n'est joignable. Le
 * `fetch` intégré donne 250 ms à l'IPv4 avant de passer à l'IPv6 (`autoSelectFamily`), qui échoue aussitôt : un seul
 * paquet perdu suffisait à perdre l'alerte, et Julien n'en recevait plus aucune (l'espace warxg3, les fenêtres sans
 * retour). Ici l'IPv4 seule, une connexion bornée à `DELAI_CONNEXION_MS`, et jusqu'à `TENTATIVES` essais tant que la
 * connexion n'a jamais été établie, donc sans risque de doublon, dans le délai total de l'envoi.
 * `fetch` et `Agent` viennent du même paquet `undici` (`src/lib/connexion-publique.ts` dit pourquoi).
 */
export const DELAI_CONNEXION_MS = 1500;
export const TENTATIVES = 3;
const agentIPv4 = new Agent({ connect: { family: 4, autoSelectFamily: false, timeout: DELAI_CONNEXION_MS } });

/** Ce que l'envoi demande au réseau : un POST, sa réponse. Remplaçable par les tests (`brancherTransportTelegram`). */
export type TransportTelegram = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const transportParDefaut: TransportTelegram = (url, init) => fetchUndici(url, { ...init, dispatcher: agentIPv4 });
let transport: TransportTelegram = transportParDefaut;

/** Les tests branchent leur transport ; `null` rend celui de la production. */
export function brancherTransportTelegram(t: TransportTelegram | null): void {
  transport = t ?? transportParDefaut;
}

/**
 * Un POST à Telegram, retenté tant que la connexion n'a JAMAIS été établie (`CONNEXION_JAMAIS_ETABLIE`) et que le délai
 * total court encore. Toute autre erreur remonte tout de suite : une coupure en cours a pu livrer le message.
 */
async function posterTelegram(url: string, body: string, signal: AbortSignal): Promise<Awaited<ReturnType<TransportTelegram>>> {
  for (let essai = 1; ; essai++) {
    try {
      return await transport(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal });
    } catch (err) {
      const code = codeDeLaCause(err);
      if (essai >= TENTATIVES || signal.aborted || code === null || !CONNEXION_JAMAIS_ETABLIE.has(code)) throw err;
    }
  }
}

/** Le code de la cause d'une erreur de `fetch` (undici la porte en `cause.code`), `null` sans cause codée. */
function codeDeLaCause(err: unknown): string | null {
  const cause = err instanceof Error ? (err as Error & { cause?: unknown }).cause : undefined;
  const code = typeof cause === 'object' && cause !== null ? (cause as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : null;
}

/**
 * Le libelleur branché au démarrage (`src/index.ts`, `src/worker.ts`) : il ajoute nom et code aux UUID d'espace d'une
 * alerte (`creerLibelleurEspaces`). `null` (défaut, et tests) : le texte part tel quel.
 */
let libelleur: ((texte: string) => Promise<string>) | null = null;

export function brancherLibelleur(f: ((texte: string) => Promise<string>) | null): void {
  libelleur = f;
}

/** Le texte libellé, ou le texte d'origine si le libelleur manque ou lève : une alerte ne se perd jamais pour lui. */
async function libeller(texte: string): Promise<string> {
  if (libelleur === null) return texte;
  try {
    return await libelleur(texte);
  } catch {
    return texte;
  }
}

/**
 * Petit client d'alerte Telegram (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID). Il ne bloque ni ne lève jamais :
 * no-op sans configuration, timeout dur. Une panne Telegram ne doit pas pouvoir tuer le worker, le seul process qui
 * envoie les messages. Rend l'issue de l'envoi (`IssueTelegram`).
 */
export async function envoyerTelegram(
  text: string,
  opts: OptionsTelegram = {},
): Promise<IssueTelegram> {
  return (await envoyerTelegramDetaille(text, opts)).issue;
}

/**
 * `envoyerTelegram`, avec le MOTIF d'un échec : le statut et la description que Telegram rend, ou le code de l'erreur
 * réseau. Jamais le jeton du bot. Le rapport d'un incident le rend à son appelant (incident 1, 2026-11-23 : un envoi
 * refusé dont le motif n'était écrit que dans les journaux de l'API).
 */
export async function envoyerTelegramDetaille(
  text: string,
  opts: OptionsTelegram = {},
): Promise<{ issue: IssueTelegram; detail?: string }> {
  const token = opts.token ?? config.TELEGRAM_BOT_TOKEN;
  const chatId = opts.chatId ?? config.TELEGRAM_CHAT_ID;
  if (token === '' || chatId === '') return { issue: 'non_recue', detail: 'Telegram non configuré' }; // alerting facultatif : non configuré = no-op
  // Après le test de configuration : sans Telegram, aucune lecture en base pour rien.
  const corps = await libeller(text);
  try {
    const res = await posterTelegram(`https://api.telegram.org/bot${token}/sendMessage`,
      // Telegram plafonne un message à 4096 caractères : on tronque (une alerte n'a pas besoin du corps entier).
      JSON.stringify({
        chat_id: chatId,
        text: corps.slice(0, 4000),
        // Une rangée de boutons (décision d'un incident, plan 2026-11-21) : chaque clic revient en `callback_query`.
        ...(opts.boutons?.length ? { reply_markup: { inline_keyboard: [opts.boutons.map((b) => ({ text: b.texte, callback_data: b.donnee }))] } } : {}),
      }),
      AbortSignal.timeout(opts.timeoutMs ?? 5000));
    if (!res.ok) {
      // Le motif ne fait jamais échouer le refus lui-même : un corps illisible laisse le seul statut.
      const description = await Promise.resolve().then(() => res.json()).then((j) => String((j as { description?: unknown } | null)?.description ?? '')).catch(() => '');
      const detail = `${res.status} ${description}`.trim().slice(0, 300);
      // eslint-disable-next-line no-console
      console.error('[telegram] envoi KO:', detail);
      return { issue: 'non_recue', detail };
    }
    return { issue: 'recue' };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[telegram] envoi erreur:', messageDe(err));
    const code = codeDeLaCause(err);
    const detail = `${code ?? 'erreur'} ${messageDe(err)}`.split(token).join('<bot>').slice(0, 300);
    return { issue: code !== null && CONNEXION_JAMAIS_ETABLIE.has(code) ? 'non_recue' : 'incertaine', detail };
  }
}

/**
 * Répond au clic d'un bouton (`answerCallbackQuery` : le bouton cesse de tourner, une bulle affiche le texte), puis
 * confirme dans la conversation. Ne lève jamais.
 */
export async function repondreClic(callbackId: string, texte: string): Promise<void> {
  const token = config.TELEGRAM_BOT_TOKEN;
  if (token === '') return;
  try {
    await posterTelegram(`https://api.telegram.org/bot${token}/answerCallbackQuery`,
      JSON.stringify({ callback_query_id: callbackId, text: texte.slice(0, 200) }), AbortSignal.timeout(5000));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[telegram] réponse au clic en erreur:', messageDe(err));
  }
  await envoyerTelegram(texte);
}

/** `envoyerTelegram`, réduit à « reçue » : `true` seulement sur un 2xx. */
export async function sendTelegram(
  text: string,
  opts: OptionsTelegram = {},
): Promise<boolean> {
  return (await envoyerTelegram(text, opts)) === 'recue';
}
