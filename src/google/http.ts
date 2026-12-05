/**
 * LE TRANSPORT HTTP DE GOOGLE (intégration Google Sheets, plan `2026-12-04-integration-google-sheets.md`) : des hôtes
 * fixes (`oauth2.googleapis.com`, `sheets.googleapis.com`), donc `fetch` avec `withRetry`, pas la garde d'adresse
 * publique, comme Calendly et Klaviyo. Injectable : les tests passent un faux, la production `fetchGoogle`.
 *
 * 🔴 UN JETON GOOGLE NE PART QUE VERS CES HÔTES : les adresses s'écrivent ici et dans `sheets.ts`, jamais lues d'une
 * réponse.
 */

export type MethodeGoogle = 'GET' | 'POST' | 'PUT';
export interface ReponseGoogle { status: number; json: unknown; headers: Record<string, string> }
/** Un corps en JSON (l'API Sheets) ou en formulaire (les jetons OAuth). */
export type CorpsGoogle = { json: unknown } | { form: Record<string, string> };

export interface HttpGoogle {
  requete(
    methode: MethodeGoogle, url: string, entetes: Record<string, string>, corps?: CorpsGoogle, opts?: { signal?: AbortSignal },
  ): Promise<ReponseGoogle>;
}

export const fetchGoogle: HttpGoogle = {
  async requete(methode, url, entetes, corps, opts) {
    const type: Record<string, string> = corps === undefined ? {}
      : { 'content-type': 'json' in corps ? 'application/json' : 'application/x-www-form-urlencoded' };
    const body = corps === undefined ? undefined : 'json' in corps ? JSON.stringify(corps.json) : new URLSearchParams(corps.form).toString();
    const res = await fetch(url, {
      method: methode,
      headers: { ...entetes, ...type },
      ...(body === undefined ? {} : { body }),
      ...(opts?.signal ? { signal: opts.signal } : {}),
    });
    let json: unknown = null;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, json, headers: Object.fromEntries(res.headers) };
  },
};

/** Un 429 ou un 5xx de Google : rejouable par `withRetry`, son `Retry-After` respecté. */
export class GoogleRejouable extends Error {
  readonly retryable = true;
  constructor(readonly statut: number, readonly retryAfterMs: number | undefined) { super(`Google ${statut}`); }
}

/** Le délai d'une requête à Google, au-delà duquel elle est abandonnée (puis rejouée). */
export const DELAI_GOOGLE_MS = 15_000;
