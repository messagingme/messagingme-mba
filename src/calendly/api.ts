import { z } from 'zod';
import { parseRetryAfter, withRetry, type RetryOpts } from '../meta/http';

/**
 * LE CLIENT DE L'API CALENDLY (intégration Calendly, tâche 2 du plan `2026-12-04-integration-calendly.md`). Le jeton
 * personnel du client (Bearer), un hôte fixe : `fetch` avec `withRetry`, pas la garde d'adresse publique (comme Klaviyo).
 *
 * Les refus se nomment, et ne lèvent jamais : `jeton` (401), `droits` (403 : un jeton sans le rôle qu'exige la portée),
 * `conflit` (409 : un abonnement existe déjà pour cette adresse), `panne` (tout le reste, réponse mal formée comprise).
 * 429, 5xx et réseau se rejouent (`Retry-After` respecté).
 *
 * 🔴 LE JETON NE PART QUE VERS `api.calendly.com`. Une adresse lue dans une réponse (un abonnement, un rendez-vous) n'est
 * appelée qu'après `estUriCalendly`, et une page suivante se demande par son jeton de page, jamais par une adresse donnée.
 */

export const API_CALENDLY = 'https://api.calendly.com';
/** Les deux événements de l'abonnement. Un report arrive comme une annulation suivie d'une réservation. */
export const EVENEMENTS_ABONNES = ['invitee.created', 'invitee.canceled'] as const;
/** Une page, le plafond de l'API pour les rendez-vous et leurs invités. */
export const PAGE_CALENDLY = 100;
/**
 * Le plafond d'une liste paginée de Calendly (les invités d'un rendez-vous, les abonnements d'une portée) : 200 pages de
 * 100. Les rendez-vous d'un rattrapage, eux, se lisent par passes (`PAGES_PAR_PASSE`, `surveillance.ts`), jusqu'à un an
 * en arrière avec « Relire l'historique ».
 */
export const PAGES_MAX = 200;
const DELAI_MS = 15_000;
const URI_MAX = 500;
const JETON_PAGE_MAX = 500;

export type Methode = 'GET' | 'POST' | 'DELETE';
export interface ReponseHttp { status: number; json: unknown; headers?: Record<string, string> }

/** Le transport, injectable : les tests passent un faux, la production `fetchCalendly`. */
export interface HttpCalendly {
  requete(methode: Methode, url: string, entetes: Record<string, string>, corps?: unknown, opts?: { signal?: AbortSignal }): Promise<ReponseHttp>;
}

export const fetchCalendly: HttpCalendly = {
  async requete(methode, url, entetes, corps, opts) {
    const res = await fetch(url, {
      method: methode,
      headers: corps === undefined ? entetes : { ...entetes, 'content-type': 'application/json' },
      ...(corps === undefined ? {} : { body: JSON.stringify(corps) }),
      ...(opts?.signal ? { signal: opts.signal } : {}),
    });
    let json: unknown = null;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, json, headers: Object.fromEntries(res.headers) };
  },
};

export type CauseRefusCalendly = 'jeton' | 'droits' | 'conflit' | 'panne';
export interface RefusCalendly { ok: false; cause: CauseRefusCalendly; statut: number }
const refus = (cause: CauseRefusCalendly, statut: number): RefusCalendly => ({ ok: false, cause, statut });

/** Une adresse de l'API Calendly, et rien d'autre : le jeton n'est jamais présenté ailleurs. */
export function estUriCalendly(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > URI_MAX) return false;
  try {
    const u = new URL(uri);
    return u.origin === API_CALENDLY && u.username === '' && u.password === '';
  } catch {
    return false;
  }
}

/** Le dernier segment d'une adresse Calendly (l'identifiant d'un invité, d'un abonnement). */
export function idDeUri(uri: string): string {
  return uri.replace(/\/+$/, '').split('/').pop() ?? '';
}

class CalendlyRejouable extends Error {
  readonly retryable = true;
  constructor(readonly statut: number, readonly retryAfterMs: number | undefined) { super(`Calendly ${statut}`); }
}

async function appeler(
  http: HttpCalendly, methode: Methode, url: string, jeton: string, corps: unknown, retry: RetryOpts,
): Promise<{ ok: true; status: number; json: unknown } | RefusCalendly> {
  if (!jeton) return refus('jeton', 0);
  try {
    return await withRetry(async () => {
      const r = await http.requete(methode, url, { authorization: `Bearer ${jeton}`, accept: 'application/json' }, corps, {
        signal: AbortSignal.timeout(DELAI_MS),
      });
      if (r.status === 429 || r.status >= 500) throw new CalendlyRejouable(r.status, r.status === 429 ? parseRetryAfter(r.headers) : undefined);
      if (r.status === 401) return refus('jeton', 401);
      if (r.status === 403) return refus('droits', 403);
      if (r.status === 409) return refus('conflit', 409);
      if (r.status < 200 || r.status >= 300) return refus('panne', r.status);
      return { ok: true as const, status: r.status, json: r.json };
    }, retry);
  } catch (e) {
    return refus('panne', e instanceof CalendlyRejouable ? e.statut : 0);
  }
}

function adresse(chemin: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(`${API_CALENDLY}${chemin}`);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') url.searchParams.set(k, v);
  return url.toString();
}

const uri = z.string().refine((u) => estUriCalendly(u));
const pagination = z.object({ next_page_token: z.string().max(JETON_PAGE_MAX).nullable().optional() }).passthrough().optional();

// ---------------------------------------------------------------------------------------------------------------------
// Le compte d'un jeton

export type PorteeCalendly = 'organization' | 'user';
export interface CompteCalendly {
  utilisateurUri: string;
  /** Le nom de la personne du jeton (Calendly ne donne pas le nom d'une organisation par l'API publique). */
  nom: string;
  organisationUri: string;
  role: 'owner' | 'admin' | 'user';
  /** `organization` pour un propriétaire ou un administrateur : toutes les réservations de ses membres. */
  portee: PorteeCalendly;
  /** L'organisation (portée organization) ou l'utilisateur (portée user) : ce qui désigne le compte chez nous. */
  cibleUri: string;
}

const schemaMoi = z.object({
  resource: z.object({ uri, name: z.string().nullable().optional(), current_organization: uri }).passthrough(),
}).passthrough();
const schemaAdhesions = z.object({
  collection: z.array(z.object({ role: z.string() }).passthrough()),
}).passthrough();

/** Ce que couvre un jeton : la personne, son organisation, son rôle, donc la portée de l'abonnement qu'il peut créer. */
export async function lireCompte(http: HttpCalendly, jeton: string, retry: RetryOpts = {}): Promise<{ ok: true; compte: CompteCalendly } | RefusCalendly> {
  const moi = await appeler(http, 'GET', adresse('/users/me', {}), jeton, undefined, retry);
  if (!moi.ok) return moi;
  const m = schemaMoi.safeParse(moi.json);
  if (!m.success) return refus('panne', 200);
  const utilisateurUri = m.data.resource.uri;
  const organisationUri = m.data.resource.current_organization;
  const adh = await appeler(http, 'GET', adresse('/organization_memberships', { user: utilisateurUri, organization: organisationUri }), jeton, undefined, retry);
  if (!adh.ok) return adh;
  const a = schemaAdhesions.safeParse(adh.json);
  if (!a.success) return refus('panne', 200);
  const roleLu = a.data.collection[0]?.role;
  const role = roleLu === 'owner' || roleLu === 'admin' ? roleLu : 'user';
  const portee: PorteeCalendly = role === 'user' ? 'user' : 'organization';
  const nom = (m.data.resource.name ?? '').trim().slice(0, 255) || 'Calendly';
  return {
    ok: true,
    compte: { utilisateurUri, nom, organisationUri, role, portee, cibleUri: portee === 'organization' ? organisationUri : utilisateurUri },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Les abonnements

export interface AbonnementCalendly { uri: string; url: string; etat: 'active' | 'disabled'; retryStartedAt: string | null }

const schemaAbonnement = z.object({
  uri,
  callback_url: z.string().max(URI_MAX),
  state: z.enum(['active', 'disabled']),
  retry_started_at: z.string().nullable().optional(),
}).passthrough();
const versAbonnement = (r: z.infer<typeof schemaAbonnement>): AbonnementCalendly => ({
  uri: r.uri, url: r.callback_url, etat: r.state, retryStartedAt: r.retry_started_at ?? null,
});

export interface DemandeAbonnement {
  url: string;
  organisationUri: string;
  portee: PorteeCalendly;
  utilisateurUri: string;
  cleSignature: string;
}

/** Crée l'abonnement. `conflit` : un abonnement existe déjà pour cette adresse (le retrouver par `listerAbonnements`). */
export async function creerAbonnement(
  http: HttpCalendly, jeton: string, d: DemandeAbonnement, retry: RetryOpts = {},
): Promise<{ ok: true; abonnement: AbonnementCalendly } | RefusCalendly> {
  if (!d.cleSignature) return refus('panne', 0);
  const corps = {
    url: d.url,
    events: [...EVENEMENTS_ABONNES],
    organization: d.organisationUri,
    scope: d.portee,
    ...(d.portee === 'user' ? { user: d.utilisateurUri } : {}),
    signing_key: d.cleSignature,
  };
  const r = await appeler(http, 'POST', adresse('/webhook_subscriptions', {}), jeton, corps, retry);
  if (!r.ok) return r;
  const lu = z.object({ resource: schemaAbonnement }).passthrough().safeParse(r.json);
  return lu.success ? { ok: true, abonnement: versAbonnement(lu.data.resource) } : refus('panne', r.status);
}

/** Les abonnements de la portée, page après page (pour retrouver le nôtre après un conflit). */
export async function listerAbonnements(
  http: HttpCalendly, jeton: string, c: { organisationUri: string; portee: PorteeCalendly; utilisateurUri: string }, retry: RetryOpts = {},
): Promise<{ ok: true; abonnements: AbonnementCalendly[] } | RefusCalendly> {
  const abonnements: AbonnementCalendly[] = [];
  let page: string | null = null;
  for (let n = 0; n < PAGES_MAX; n += 1) {
    const r = await appeler(http, 'GET', adresse('/webhook_subscriptions', {
      organization: c.organisationUri, scope: c.portee, user: c.portee === 'user' ? c.utilisateurUri : null,
      count: String(PAGE_CALENDLY), page_token: page,
    }), jeton, undefined, retry);
    if (!r.ok) return r;
    const lu = z.object({ collection: z.array(schemaAbonnement), pagination }).passthrough().safeParse(r.json);
    if (!lu.success) return refus('panne', r.status);
    abonnements.push(...lu.data.collection.map(versAbonnement));
    page = lu.data.pagination?.next_page_token ?? null;
    if (!page) return { ok: true, abonnements };
  }
  return refus('panne', 200);
}

export async function lireAbonnement(
  http: HttpCalendly, jeton: string, abonnementUri: string, retry: RetryOpts = {},
): Promise<{ ok: true; abonnement: AbonnementCalendly } | { ok: true; abonnement: null } | RefusCalendly> {
  if (!estUriCalendly(abonnementUri)) return refus('panne', 0);
  const r = await appeler(http, 'GET', abonnementUri, jeton, undefined, retry);
  if (!r.ok) return r.statut === 404 ? { ok: true, abonnement: null } : r;
  const lu = z.object({ resource: schemaAbonnement }).passthrough().safeParse(r.json);
  return lu.success ? { ok: true, abonnement: versAbonnement(lu.data.resource) } : refus('panne', r.status);
}

/** Supprime l'abonnement ; un abonnement déjà parti (404) est un succès. */
export async function supprimerAbonnement(
  http: HttpCalendly, jeton: string, abonnementUri: string, retry: RetryOpts = {},
): Promise<{ ok: true } | RefusCalendly> {
  if (!estUriCalendly(abonnementUri)) return refus('panne', 0);
  const r = await appeler(http, 'DELETE', abonnementUri, jeton, undefined, retry);
  if (!r.ok) return r.statut === 404 ? { ok: true } : r;
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------------
// L'historique (le rattrapage) : des objets BRUTS, que le traitement lit avec le même schéma que le webhook.

const schemaPage = z.object({ collection: z.array(z.unknown()), pagination }).passthrough();

/** Une page des rendez-vous du compte dont le début est postérieur à `depuis`, annulés compris. */
export async function pageRendezVous(
  http: HttpCalendly, jeton: string,
  c: { portee: PorteeCalendly; organisationUri: string; utilisateurUri: string; depuis: Date; page: string | null },
  retry: RetryOpts = {},
): Promise<{ ok: true; rendezVous: unknown[]; suivant: string | null } | RefusCalendly> {
  const r = await appeler(http, 'GET', adresse('/scheduled_events', {
    ...(c.portee === 'organization' ? { organization: c.organisationUri } : { user: c.utilisateurUri }),
    min_start_time: c.depuis.toISOString(), sort: 'start_time:asc', count: String(PAGE_CALENDLY), page_token: c.page,
  }), jeton, undefined, retry);
  if (!r.ok) return r;
  const lu = schemaPage.safeParse(r.json);
  if (!lu.success) return refus('panne', r.status);
  return { ok: true, rendezVous: lu.data.collection, suivant: lu.data.pagination?.next_page_token ?? null };
}

/** Une page des invités d'un rendez-vous, annulés compris. */
export async function pageInvites(
  http: HttpCalendly, jeton: string, rendezVousUri: string, page: string | null, retry: RetryOpts = {},
): Promise<{ ok: true; invites: unknown[]; suivant: string | null } | RefusCalendly> {
  if (!estUriCalendly(rendezVousUri)) return refus('panne', 0);
  const url = new URL(`${rendezVousUri.replace(/\/+$/, '')}/invitees`);
  url.searchParams.set('count', String(PAGE_CALENDLY));
  if (page) url.searchParams.set('page_token', page);
  const r = await appeler(http, 'GET', url.toString(), jeton, undefined, retry);
  if (!r.ok) return r;
  const lu = schemaPage.safeParse(r.json);
  if (!lu.success) return refus('panne', r.status);
  return { ok: true, invites: lu.data.collection, suivant: lu.data.pagination?.next_page_token ?? null };
}
