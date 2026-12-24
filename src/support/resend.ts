import { envoyerTelegram } from '../ops/telegram';
import { signerParLAgence, type Signature } from '../agences/signature';
import { creerVeilleResend, lireCompteurs, SANS_COMPTEURS, type VeilleResend } from './resend-veille';

/** Le transport HTTP minimal de Resend (POST /emails), partagé par tous les e-mails de l'application. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export class ResendError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ResendError';
  }
}

export interface SendEmailInput {
  from: string;
  to: string;
  subject: string;
  text: string;
  /** Corps HTML (facultatif) : les clients qui le rendent l'affichent, `text` reste le repli. */
  html?: string;
  /** Adresse de réponse (l'expéditeur réel du message de support). */
  replyTo?: string;
  /** En-têtes de l'e-mail (lot 7 : `List-Unsubscribe` des e-mails qu'une personne peut couper). */
  headers?: Record<string, string>;
  /** Étiquettes Resend (lot 7 : le modèle), relues dans son tableau de bord et ses webhooks. */
  tags?: Array<{ name: string; value: string }>;
  /** En-tête `Idempotency-Key` (lot 7) : la même clé pendant 24 h rend la même réponse, sans second envoi. */
  cleIdempotence?: string;
  /**
   * Les pièces jointes (lot 4 du tunnel du numéro, 2026-12-18 : les captures d'un client bloqué). Le nom et le type sont
   * ceux que l'APPELANT a fabriqués et vérifiés, jamais ceux d'un client ; le contenu part en base64, comme Resend l'attend.
   */
  piecesJointes?: ReadonlyArray<{ nom: string; type: string; contenu: Buffer }>;
}

export type MessageResend = Omit<SendEmailInput, 'from'>;

/**
 * La seule porte de sortie vers Resend. Les appelants composent le message ; ce module possède la clé, le délai et
 * les identités d'expéditeur. Les propriétés sont des fermetures : elles peuvent être passées à un worker sans perdre
 * un `this`, contrairement aux méthodes d'une instance.
 */
export interface EnvoisResend {
  /** E-mails d'authentification et du produit, signés « Messaging Me », ou par l'agence qui tient l'espace. */
  produit: (message: MessageResend, signature?: Signature | null) => Promise<{ id: string }>;
  /** Messages adressés à l'équipe depuis le support de la console ou la vitrine. */
  support: (message: MessageResend) => Promise<{ id: string }>;
}

/** Un en-tête de la réponse, `null` sans lui ; une réponse sans `headers` (un faux de test) n'en a aucun. */
function enTete(res: Response, nom: string): string | null {
  const h = (res as { headers?: { get?: (n: string) => string | null } }).headers;
  return typeof h?.get === 'function' ? h.get(nom) : null;
}

/** La veille prévient ; elle ne fait jamais échouer un envoi, même mal écrite (`src/support/resend-veille.ts`). */
function sansRisque(f: () => void): void {
  try {
    f();
  } catch {
    // Rien ne remonte à l'envoi.
  }
}

export class ResendClient {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly baseUrl = 'https://api.resend.com',
    /** Lit les compteurs de chaque réponse et prévient d'un refus (2026-12-15) ; `null` : personne ne regarde. */
    private readonly veille: VeilleResend | null = null,
  ) {}

  async send(input: SendEmailInput): Promise<{ id: string }> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/emails`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json',
          ...(input.cleIdempotence ? { 'idempotency-key': input.cleIdempotence } : {}),
        },
        body: JSON.stringify({
          from: input.from,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          ...(input.html ? { html: input.html } : {}),
          ...(input.replyTo ? { reply_to: input.replyTo } : {}),
          ...(input.headers && Object.keys(input.headers).length > 0 ? { headers: input.headers } : {}),
          ...(input.tags && input.tags.length > 0 ? { tags: input.tags } : {}),
          ...(input.piecesJointes && input.piecesJointes.length > 0
            ? { attachments: input.piecesJointes.map((p) => ({ filename: p.nom, content: p.contenu.toString('base64'), content_type: p.type })) }
            : {}),
        }),
      });
    } catch (err) {
      // Panne réseau ou délai dépassé : l'appelant reçoit l'erreur telle quelle, la veille prévient.
      const message = err instanceof Error ? err.message : String(err);
      sansRisque(() => this.veille?.apresRefus({ statut: 0, nom: null, message, compteurs: SANS_COMPTEURS }));
      throw err;
    }
    const compteurs = lireCompteurs((nom) => enTete(res, nom));
    const json = (await res.json().catch(() => null)) as { id?: string; message?: string; name?: unknown } | null;
    if (!res.ok) {
      const message = json?.message ?? `Resend HTTP ${res.status}`;
      // Le `name` de l'erreur dit la cause : `daily_quota_exceeded`, `monthly_quota_exceeded`, `rate_limit_exceeded`…
      const nom = typeof json?.name === 'string' ? json.name : null;
      sansRisque(() => this.veille?.apresRefus({ statut: res.status, nom, message, compteurs }));
      throw new ResendError(res.status, message);
    }
    sansRisque(() => this.veille?.apresEnvoi(compteurs));
    return { id: json?.id ?? '' };
  }
}

/** La veille de la production : une alerte Telegram, sans l'attendre (`envoyerTelegram` ne lève jamais). */
function veilleTelegram(): VeilleResend {
  return creerVeilleResend({ alerter: (texte) => { void envoyerTelegram(texte); } });
}

/** Ce qu'on attend au plus de Resend pour un e-mail : au-delà, l'envoi est un échec passager, réessayé. */
export const DELAI_RESEND_MS = 30_000;

/**
 * Un client, deux politiques d'expéditeur, le même délai, le même contrat d'erreur et la même veille pour tous les
 * appelants : l'API (comptes, support) et les workers (e-mails du produit) préviennent chacun de ce qu'ils voient.
 */
export function creerEnvoisResend(apiKey: string, supportFrom: string, fetchImpl: FetchLike = fetch, veille: VeilleResend = veilleTelegram()): EnvoisResend {
  const client = new ResendClient(apiKey, (url, init) => fetchImpl(url, { ...init, signal: AbortSignal.timeout(DELAI_RESEND_MS) }), undefined, veille);
  return {
    produit: (message, signature) => client.send(signature ? signerParLAgence(message, signature) : { ...message, from: `Messaging Me <${supportFrom}>` }),
    support: (message) => client.send({ ...message, from: supportFrom }),
  };
}
