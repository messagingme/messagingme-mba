import { z } from 'zod';
import { parseRetryAfter, withRetry, type RetryOpts } from '../meta/http';
import { DELAI_GOOGLE_MS, GoogleRejouable, type HttpGoogle, type MethodeGoogle } from './http';

/**
 * LE CLIENT DE L'API SHEETS v4 (intégration Google Sheets, tâche 4 du plan `2026-12-04-integration-google-sheets.md`).
 * Hôte fixe, `fetch` avec `withRetry` ; le jeton d'accès d'une connexion (droit `drive.file` : seules les Sheets choisies
 * dans le sélecteur s'ouvrent).
 *
 * 🔴 TOUT S'ÉCRIT EN `RAW` : une valeur qui commence par `=`, `+`, `-` ou `@` (un nom, une réponse, un résumé) est rangée
 * telle quelle, en texte, jamais interprétée comme une formule.
 *
 * Les échecs se lèvent, nommés : `GoogleOccupe` (429, 5xx ou réseau, après les reprises : à rejouer plus tard),
 * `JetonGoogleExpire` (401 : le jeton d'accès gardé ne vaut plus, l'appelant l'oublie et recommence une fois),
 * `SheetInaccessible` (403, 404 : la Sheet supprimée, plus partagée, ou jamais choisie), `OngletIntrouvable` (400 sur une
 * plage : l'onglet a été renommé ou supprimé).
 */

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
/** L'identifiant d'une Sheet, tel que le donne le sélecteur (la même borne que la table `google_sheets`). */
export const MOTIF_ID_SHEET = /^[A-Za-z0-9_-]{10,200}$/;

export class GoogleOccupe extends Error {
  constructor(readonly statut: number, readonly retryAfterMs: number | undefined) { super(`Google occupé (${statut})`); }
}
export class JetonGoogleExpire extends Error {
  constructor() { super('Le jeton d’accès Google ne vaut plus'); }
}
export class SheetInaccessible extends Error {
  constructor(readonly statut: number) { super(`La Sheet n’est pas accessible (${statut})`); }
}
export class OngletIntrouvable extends Error {
  constructor(readonly onglet: string) { super(`L’onglet « ${onglet} » est introuvable`); }
}

/** Une plage en notation A1 : le nom de l'onglet entre apostrophes, les siennes doublées. */
export function plage(onglet: string, a1: string): string {
  return `'${onglet.replace(/'/g, "''")}'!${a1}`;
}

/** La lettre d'une colonne (0 : A, 25 : Z, 26 : AA). */
export function lettreDeColonne(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

async function appeler(
  http: HttpGoogle, methode: MethodeGoogle, url: string, jeton: string, corps: unknown, retry: RetryOpts | undefined,
  onglet: string | null,
): Promise<unknown> {
  try {
    return await withRetry(async () => {
      const r = await http.requete(
        methode, url, { authorization: `Bearer ${jeton}`, accept: 'application/json' },
        corps === undefined ? undefined : { json: corps }, { signal: AbortSignal.timeout(DELAI_GOOGLE_MS) },
      );
      if (r.status === 429 || r.status >= 500) throw new GoogleRejouable(r.status, r.status === 429 ? parseRetryAfter(r.headers) : undefined);
      if (r.status === 401) throw new JetonGoogleExpire();
      if (r.status === 403 || r.status === 404) throw new SheetInaccessible(r.status);
      if (r.status === 400) throw onglet === null ? new SheetInaccessible(400) : new OngletIntrouvable(onglet);
      if (r.status < 200 || r.status >= 300) throw new GoogleOccupe(r.status, undefined);
      return r.json;
    }, retry);
  } catch (e) {
    if (e instanceof GoogleRejouable) throw new GoogleOccupe(e.statut, e.retryAfterMs);
    // Réseau ou délai dépassé, au-delà des reprises : Google n'a pas répondu, l'écriture se rejouera. Toute autre erreur
    // (un défaut de notre code) remonte telle quelle : la rejouer 24 h la cacherait.
    if (estPanneReseau(e)) throw new GoogleOccupe(0, undefined);
    throw e;
  }
}

function estPanneReseau(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true;
  const code = (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code ?? '';
  return /^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|UND_ERR)/.test(code) || (e instanceof TypeError && /fetch failed|network/i.test(e.message));
}

const schemaSheet = z.object({
  properties: z.object({ title: z.string().max(1000) }).passthrough(),
  sheets: z.array(z.object({ properties: z.object({ title: z.string().max(1000) }).passthrough() }).passthrough()).max(1000).optional(),
}).passthrough();
const schemaValeurs = z.object({ values: z.array(z.array(z.unknown())).optional() }).passthrough();
const schemaLot = z.object({ valueRanges: z.array(schemaValeurs).optional() }).passthrough();

/** Le titre d'une Sheet et ses onglets, dans l'ordre. */
export async function lireOnglets(http: HttpGoogle, jeton: string, id: string, retry?: RetryOpts): Promise<{ titre: string; onglets: string[] }> {
  const json = await appeler(http, 'GET', `${API}/${encodeURIComponent(id)}?fields=properties.title,sheets.properties.title`, jeton, undefined, retry, null);
  const r = schemaSheet.safeParse(json);
  if (!r.success) throw new GoogleOccupe(200, undefined);
  return { titre: r.data.properties.title, onglets: (r.data.sheets ?? []).map((s) => s.properties.title) };
}

/** La première ligne d'un onglet : ses en-têtes, tels qu'affichés. */
export async function lireEntetes(http: HttpGoogle, jeton: string, id: string, onglet: string, retry?: RetryOpts): Promise<string[]> {
  const url = `${API}/${encodeURIComponent(id)}/values/${encodeURIComponent(plage(onglet, '1:1'))}?valueRenderOption=FORMATTED_VALUE`;
  const r = schemaValeurs.safeParse(await appeler(http, 'GET', url, jeton, undefined, retry, onglet));
  if (!r.success) throw new GoogleOccupe(200, undefined);
  return (r.data.values?.[0] ?? []).map((v) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v)));
}

/** La première ligne de chaque onglet, en UNE requête : le panneau de l'action propose ses en-têtes. */
export async function lireEntetesDesOnglets(
  http: HttpGoogle, jeton: string, id: string, onglets: readonly string[], retry?: RetryOpts,
): Promise<Array<{ onglet: string; entetes: string[] }>> {
  if (onglets.length === 0) return [];
  const params = new URLSearchParams({ majorDimension: 'ROWS', valueRenderOption: 'FORMATTED_VALUE' });
  for (const o of onglets) params.append('ranges', plage(o, '1:1'));
  const r = schemaLot.safeParse(await appeler(http, 'GET', `${API}/${encodeURIComponent(id)}/values:batchGet?${params.toString()}`, jeton, undefined, retry, null));
  if (!r.success) throw new GoogleOccupe(200, undefined);
  return onglets.map((onglet, i) => ({
    onglet,
    entetes: (r.data.valueRanges?.[i]?.values?.[0] ?? []).map((v) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))),
  }));
}

/**
 * Des colonnes entières d'un onglet (index 0 : la ligne 1, les en-têtes), en valeurs BRUTES : un téléphone que la Sheet
 * a pris pour un nombre revient en nombre, jamais en « 3,36E+10 ». Une colonne vide rend un tableau vide.
 */
export async function lireColonnes(
  http: HttpGoogle, jeton: string, id: string, onglet: string, colonnes: readonly number[], retry?: RetryOpts,
): Promise<unknown[][]> {
  const params = new URLSearchParams({ majorDimension: 'COLUMNS', valueRenderOption: 'UNFORMATTED_VALUE' });
  for (const c of colonnes) params.append('ranges', plage(onglet, `${lettreDeColonne(c)}:${lettreDeColonne(c)}`));
  const r = schemaLot.safeParse(await appeler(http, 'GET', `${API}/${encodeURIComponent(id)}/values:batchGet?${params.toString()}`, jeton, undefined, retry, onglet));
  if (!r.success) throw new GoogleOccupe(200, undefined);
  return colonnes.map((_, i) => r.data.valueRanges?.[i]?.values?.[0] ?? []);
}

/** Une ligne neuve sous la dernière ligne remplie, les seules colonnes données remplies, en `RAW`. */
export async function ajouterLigne(
  http: HttpGoogle, jeton: string, id: string, onglet: string, cellules: ReadonlyMap<number, string>, retry?: RetryOpts,
): Promise<void> {
  const largeur = Math.max(-1, ...cellules.keys()) + 1;
  const ligne = Array.from({ length: largeur }, (_, i) => cellules.get(i) ?? '');
  const url = `${API}/${encodeURIComponent(id)}/values/${encodeURIComponent(plage(onglet, 'A1'))}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  await appeler(http, 'POST', url, jeton, { values: [ligne] }, retry, onglet);
}

/** Les seules cellules données d'une ligne existante (1 : la ligne des en-têtes), en `RAW` : les autres gardent leur contenu. */
export async function ecrireCellules(
  http: HttpGoogle, jeton: string, id: string, onglet: string, ligne: number, cellules: ReadonlyMap<number, string>, retry?: RetryOpts,
): Promise<void> {
  const data = [...cellules].map(([col, valeur]) => ({ range: plage(onglet, `${lettreDeColonne(col)}${ligne}`), values: [[valeur]] }));
  await appeler(http, 'POST', `${API}/${encodeURIComponent(id)}/values:batchUpdate`, jeton, { valueInputOption: 'RAW', data }, retry, onglet);
}
