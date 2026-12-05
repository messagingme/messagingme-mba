import { z } from 'zod';
import { parseRetryAfter, withRetry, type RetryOpts } from '../meta/http';
import type { HttpGet } from '../lib/http-get';
import { CURSEUR_KLAVIYO_MAX, MOTIF_ID_KLAVIYO, NOM_SEGMENT_KLAVIYO_MAX } from './bornes';

/**
 * LE CLIENT DE L'API KLAVIYO (intégration Klaviyo, lot B, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-b-segments.md`,
 * tâche 2). Lecture seule : la liste des segments et les profils d'un segment, avec la clé privée du marchand (droits
 * `segments:read` et `profiles:read`). Ses en-têtes (`entetesKlaviyo`) servent aussi à l'ÉCRITURE des événements de la
 * remontée des signaux (lot C, `src/signaux/klaviyo.ts`, droit `events:write`). Klaviyo est un hôte fixe : `fetch` avec `withRetry`, pas la garde d'adresse publique.
 *
 * Les refus se nomment, et ne lèvent jamais : `cle` (401, mesuré le 2026-12-04 pour une clé fausse ou absente), `droits`
 * (403, une clé valide sans les droits de lecture), `panne` (tout le reste : un autre 4xx, un 5xx ou un 429 qui dure, une
 * réponse mal formée, un lien de page suivante hors de Klaviyo). 429, 5xx et réseau se rejouent (`Retry-After` respecté).
 */

export const API_KLAVIYO = 'https://a.klaviyo.com/api';
/** La révision de l'API, épinglée ici et nulle part ailleurs : changer d'une révision à l'autre se relit. */
export const REVISION_KLAVIYO = '2026-10-15';
/** Une page de profils, le plafond de l'API. */
export const PAGE_PROFILS_KLAVIYO = 100;
/** Une liste de segments s'arrête là : 10 par page chez Klaviyo, donc 2 000 segments, bien au-delà d'un vrai compte. */
const PAGES_SEGMENTS_MAX = 200;
const DELAI_MS = 30_000;
const ID = new RegExp(MOTIF_ID_KLAVIYO);

export type CauseRefusKlaviyo = 'cle' | 'droits' | 'panne';
export interface RefusKlaviyo { ok: false; cause: CauseRefusKlaviyo; statut: number }
export interface SegmentKlaviyo { id: string; nom: string }
export interface ProfilKlaviyo { id: string; telephone: string | null; prenom: string | null; nom: string | null }

export function entetesKlaviyo(cle: string): Record<string, string> {
  return { authorization: `Klaviyo-API-Key ${cle}`, revision: REVISION_KLAVIYO, accept: 'application/vnd.api+json' };
}

class KlaviyoRejouable extends Error {
  readonly retryable = true;
  constructor(readonly statut: number, readonly retryAfterMs: number | undefined) { super(`Klaviyo ${statut}`); }
}

const liens = z.object({ next: z.string().nullable().optional() }).passthrough().optional();
const texte = z.string().nullable().optional();
const schemaSegments = z.object({
  data: z.array(z.object({ id: z.string(), attributes: z.object({ name: z.string().nullable().optional() }).passthrough() }).passthrough()),
  links: liens,
}).passthrough();
const schemaProfils = z.object({
  data: z.array(z.object({
    id: z.string(),
    attributes: z.object({ phone_number: texte, first_name: texte, last_name: texte }).passthrough(),
  }).passthrough()),
  links: liens,
}).passthrough();

const refus = (cause: CauseRefusKlaviyo, statut: number): RefusKlaviyo => ({ ok: false, cause, statut });

/** Un GET : le JSON d'une réponse 2xx, ou le refus nommé. */
async function lire(http: HttpGet, url: string, cle: string, retry: RetryOpts): Promise<{ ok: true; json: unknown } | RefusKlaviyo> {
  try {
    return await withRetry(async () => {
      const r = await http.get(url, entetesKlaviyo(cle), { signal: AbortSignal.timeout(DELAI_MS) });
      if (r.status === 429 || r.status >= 500) throw new KlaviyoRejouable(r.status, r.status === 429 ? parseRetryAfter(r.headers) : undefined);
      if (r.status === 401) return refus('cle', 401);
      if (r.status === 403) return refus('droits', 403);
      if (r.status < 200 || r.status >= 300) return refus('panne', r.status);
      return { ok: true as const, json: r.json };
    }, retry);
  } catch (e) {
    return refus('panne', e instanceof KlaviyoRejouable ? e.statut : 0);
  }
}

/**
 * Le curseur de la page suivante, lu dans `links.next` : seulement sur l'hôte de l'API (on ne suit jamais une adresse que
 * la réponse donnerait ailleurs). `null` = dernière page ; `undefined` = un lien illisible, donc une panne.
 */
function curseurSuivant(next: string | null | undefined): string | null | undefined {
  if (next === null || next === undefined) return null;
  let url: URL;
  try { url = new URL(next); } catch { return undefined; }
  if (url.origin !== new URL(API_KLAVIYO).origin) return undefined;
  const c = url.searchParams.get('page[cursor]');
  return c && c.length <= CURSEUR_KLAVIYO_MAX ? c : undefined;
}

function adresse(chemin: string, params: Record<string, string>, curseur: string | null): string {
  const url = new URL(`${API_KLAVIYO}${chemin}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (curseur) url.searchParams.set('page[cursor]', curseur);
  return url.toString();
}

const propre = (s: string | null | undefined): string | null => {
  const t = (s ?? '').trim();
  return t === '' ? null : t;
};

/** La clé marche-t-elle ? Une page de la liste des segments, rien de plus. */
export async function testerCle(http: HttpGet, cle: string, retry: RetryOpts = {}): Promise<{ ok: true } | RefusKlaviyo> {
  const r = await lire(http, adresse('/segments/', { 'fields[segment]': 'name' }, null), cle, retry);
  return r.ok ? { ok: true } : r;
}

/** Tous les segments du compte, page après page. Un identifiant douteux est écarté, un nom borné. */
export async function listerSegments(http: HttpGet, cle: string, retry: RetryOpts = {}): Promise<{ ok: true; segments: SegmentKlaviyo[] } | RefusKlaviyo> {
  const segments: SegmentKlaviyo[] = [];
  let curseur: string | null = null;
  for (let page = 0; page < PAGES_SEGMENTS_MAX; page += 1) {
    const r = await lire(http, adresse('/segments/', { 'fields[segment]': 'name' }, curseur), cle, retry);
    if (!r.ok) return r;
    const lu = schemaSegments.safeParse(r.json);
    if (!lu.success) return refus('panne', 200);
    for (const s of lu.data.data) {
      const nom = propre(s.attributes.name);
      if (ID.test(s.id) && nom) segments.push({ id: s.id, nom: nom.slice(0, NOM_SEGMENT_KLAVIYO_MAX) });
    }
    const suivant = curseurSuivant(lu.data.links?.next);
    if (suivant === undefined) return refus('panne', 200);
    if (suivant === null) return { ok: true, segments };
    curseur = suivant;
  }
  return refus('panne', 200);
}

/** Une page de profils d'un segment, et le curseur de la suivante (`null` à la dernière). */
export async function pageProfils(
  http: HttpGet, cle: string, segmentId: string, curseur: string | null, retry: RetryOpts = {},
): Promise<{ ok: true; profils: ProfilKlaviyo[]; suivant: string | null } | RefusKlaviyo> {
  if (!ID.test(segmentId)) return refus('panne', 0);
  const url = adresse(`/segments/${segmentId}/profiles/`, {
    'page[size]': String(PAGE_PROFILS_KLAVIYO), 'fields[profile]': 'phone_number,first_name,last_name',
  }, curseur);
  const r = await lire(http, url, cle, retry);
  if (!r.ok) return r;
  const lu = schemaProfils.safeParse(r.json);
  if (!lu.success) return refus('panne', 200);
  const suivant = curseurSuivant(lu.data.links?.next);
  if (suivant === undefined) return refus('panne', 200);
  return {
    ok: true,
    suivant,
    profils: lu.data.data.filter((p) => ID.test(p.id)).map((p) => ({
      id: p.id,
      telephone: propre(p.attributes.phone_number),
      prenom: propre(p.attributes.first_name),
      nom: propre(p.attributes.last_name),
    })),
  };
}
