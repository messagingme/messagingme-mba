import { describe, it, expect } from 'vitest';
import type { HttpGet } from '../src/lib/http-get';
import { API_KLAVIYO, REVISION_KLAVIYO, listerSegments, pageProfils, testerCle } from '../src/klaviyo/client';

/**
 * LE CLIENT DE L'API KLAVIYO (intégration Klaviyo, lot B, tâche 2), sur un faux transport : les en-têtes exacts, les refus
 * nommés (401 = la clé, mesuré le 2026-12-04 ; 403 = ses droits ; le reste = une panne), les réessais sur 429 et 5xx avec
 * `Retry-After`, le curseur suivi jusqu'à la dernière page, et une réponse mal formée refusée plutôt que lue de travers.
 */
type Reponse = { status: number; json: unknown; headers?: Record<string, string> };
function faux(reponses: Reponse[]): HttpGet & { appels: Array<{ url: string; headers: Record<string, string> }> } {
  const appels: Array<{ url: string; headers: Record<string, string> }> = [];
  return {
    appels,
    async get(url, headers) {
      appels.push({ url, headers });
      const r = reponses.shift();
      if (!r) throw new Error('appel de trop : ' + url);
      return r;
    },
  };
}
const sansAttente = { sleep: async () => undefined, random: () => 0.5 };
const segments = (ids: Array<[string, string]>, next: string | null = null) => ({
  status: 200, json: { data: ids.map(([id, name]) => ({ type: 'segment', id, attributes: { name } })), links: { next } },
});
const profils = (liste: Array<{ id: string; phone_number?: string | null; first_name?: string | null }>, next: string | null = null) => ({
  status: 200, json: { data: liste.map(({ id, ...a }) => ({ type: 'profile', id, attributes: a })), links: { next } },
});
const suite = (chemin: string, curseur: string) => `${API_KLAVIYO}${chemin}?page%5Bcursor%5D=${curseur}`;

describe('le client Klaviyo', () => {
  it('🔴 les en-têtes exacts : la clé privée, la révision épinglée, le JSON:API', async () => {
    const http = faux([segments([['Y6nRLr', 'Paniers abandonnés']])]);
    expect(await testerCle(http, 'pk_abc')).toEqual({ ok: true });
    expect(http.appels[0]!.headers).toEqual({ authorization: 'Klaviyo-API-Key pk_abc', revision: REVISION_KLAVIYO, accept: 'application/vnd.api+json' });
    expect(REVISION_KLAVIYO).toBe('2026-10-15');
    expect(http.appels[0]!.url.startsWith(`${API_KLAVIYO}/segments/`)).toBe(true);
  });

  it('🔴 401 refuse la clé, 403 ses droits, un autre 4xx est une panne ; aucun réessai sur eux', async () => {
    expect(await testerCle(faux([{ status: 401, json: { errors: [] } }]), 'pk_x', sansAttente)).toEqual({ ok: false, cause: 'cle', statut: 401 });
    expect(await testerCle(faux([{ status: 403, json: { errors: [] } }]), 'pk_x', sansAttente)).toEqual({ ok: false, cause: 'droits', statut: 403 });
    expect(await testerCle(faux([{ status: 404, json: null }]), 'pk_x', sansAttente)).toEqual({ ok: false, cause: 'panne', statut: 404 });
  });

  it('🔴 un 429 attend son Retry-After, un 5xx se rejoue, puis la lecture aboutit', async () => {
    const attentes: number[] = [];
    const http = faux([{ status: 429, json: null, headers: { 'retry-after': '2' } }, { status: 503, json: null }, segments([['Abc123', 'VIP']])]);
    const r = await listerSegments(http, 'pk_x', { sleep: async (ms) => { attentes.push(ms); }, random: () => 0.5 });
    expect(r).toEqual({ ok: true, segments: [{ id: 'Abc123', nom: 'VIP' }] });
    expect(attentes[0]).toBe(2000);
    expect(http.appels).toHaveLength(3);
  });

  it('un 5xx qui dure finit en panne, sans lever', async () => {
    const http = faux(Array.from({ length: 5 }, () => ({ status: 500, json: null })));
    expect(await testerCle(http, 'pk_x', sansAttente)).toEqual({ ok: false, cause: 'panne', statut: 500 });
  });

  it('🔴 la liste suit le curseur jusqu’à la dernière page, écarte un identifiant douteux et borne un nom', async () => {
    const http = faux([
      segments([['Y6nRLr', 'Paniers abandonnés'], ['../x', 'Douteux']], suite('/segments/', 'c2')),
      segments([['Abc123', 'n'.repeat(300)], ['Def456', '   ']]),
    ]);
    const r = await listerSegments(http, 'pk_x', sansAttente);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.segments.map((s) => s.id)).toEqual(['Y6nRLr', 'Abc123']);
      expect(r.segments[1]!.nom).toHaveLength(255);
    }
    expect(new URL(http.appels[1]!.url).searchParams.get('page[cursor]')).toBe('c2');
  });

  it('🔴 une page de profils : téléphone, prénom, nom, et le curseur suivant ; rien d’autre n’est demandé', async () => {
    const http = faux([profils([{ id: '01GD', phone_number: '+33600000001', first_name: 'Léa' }, { id: '01GE', phone_number: null }], suite('/segments/Y6nRLr/profiles/', 'p2'))]);
    const r = await pageProfils(http, 'pk_x', 'Y6nRLr', null, sansAttente);
    expect(r).toEqual({ ok: true, suivant: 'p2', profils: [
      { id: '01GD', telephone: '+33600000001', prenom: 'Léa', nom: null },
      { id: '01GE', telephone: null, prenom: null, nom: null },
    ] });
    const url = new URL(http.appels[0]!.url);
    expect(url.pathname).toBe('/api/segments/Y6nRLr/profiles/');
    expect(url.searchParams.get('page[size]')).toBe('100');
    expect(url.searchParams.get('fields[profile]')).toBe('phone_number,first_name,last_name');
  });

  it('🔴 un identifiant de segment douteux est refusé sans appel ; un lien suivant hors de Klaviyo est une panne', async () => {
    const http = faux([]);
    expect(await pageProfils(http, 'pk_x', '../segments', null, sansAttente)).toEqual({ ok: false, cause: 'panne', statut: 0 });
    expect(http.appels).toHaveLength(0);
    const ailleurs = faux([profils([{ id: '01GD' }], 'https://exemple.test/api/segments/Y6nRLr/profiles/?page%5Bcursor%5D=p2')]);
    expect(await pageProfils(ailleurs, 'pk_x', 'Y6nRLr', null, sansAttente)).toEqual({ ok: false, cause: 'panne', statut: 200 });
  });

  it('🔴 une réponse mal formée est une panne, jamais lue de travers', async () => {
    expect(await pageProfils(faux([{ status: 200, json: { data: 'pas une liste' } }]), 'pk_x', 'Y6nRLr', null, sansAttente))
      .toEqual({ ok: false, cause: 'panne', statut: 200 });
    expect(await listerSegments(faux([{ status: 200, json: null }]), 'pk_x', sansAttente)).toEqual({ ok: false, cause: 'panne', statut: 200 });
  });
});
