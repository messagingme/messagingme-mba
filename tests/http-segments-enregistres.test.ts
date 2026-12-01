import { describe, it, expect, beforeAll } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { ContactFilters } from '../web/lib/partage/contact-filters';
import { NomDeSegmentPris, type SegmentEnregistre } from '../src/crm/segments-enregistres.pg';

/**
 * LES SEGMENTS ENREGISTRÉS, PAR LEURS ROUTES (spec du 2026-12-01). Ce que la route décide : des filtres revalidés à
 * l'écriture ET à la lecture, jamais un segment qui viserait tout l'espace. L'isolation entre espaces est tenue par
 * `tests/scope-tenant.test.ts` ; le SQL, par `tests/integration/segments-enregistres.integration.test.ts`.
 *
 * Le faux store est une CLASSE dont les méthodes lisent `this` : un câblage qui détacherait une méthode échouerait ici.
 */
const SECRET = 'test-secret';
const T = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
let admin = '';
let agent = '';
beforeAll(async () => {
  admin = await signSession({ userId: 'u1', tenantId: T, role: 'admin' }, SECRET);
  agent = await signSession({ userId: 'u2', tenantId: T, role: 'agent' }, SECRET);
});
const personne: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const LE = new Date('2026-12-01T10:00:00Z');

class FauxStore {
  lignes: SegmentEnregistre[] = [];
  crees: Array<{ nom: string; filtres: ContactFilters; par: string | null }> = [];
  async lister(): Promise<SegmentEnregistre[]> { return this.lignes; }
  async creer(_t: string, nom: string, filtres: ContactFilters, par: string | null): Promise<SegmentEnregistre> {
    if (this.lignes.some((l) => l.nom.toLowerCase() === nom.toLowerCase())) throw new NomDeSegmentPris();
    this.crees.push({ nom, filtres, par });
    const s = { id: ID, nom, filtres, creePar: par, modifieLe: LE };
    this.lignes.push(s);
    return s;
  }
  async modifier(_t: string, id: string, patch: { nom?: string; filtres?: ContactFilters }): Promise<SegmentEnregistre | null> {
    const l = this.lignes.find((x) => x.id === id);
    if (!l) return null;
    Object.assign(l, patch.nom !== undefined ? { nom: patch.nom } : {}, patch.filtres !== undefined ? { filtres: patch.filtres } : {});
    return l;
  }
  async supprimer(_t: string, id: string): Promise<boolean> {
    const n = this.lignes.length;
    this.lignes = this.lignes.filter((x) => x.id !== id);
    return this.lignes.length < n;
  }
}

function monter() {
  const store = new FauxStore();
  const server = buildServer({ queue: new FakeQueue(), auth: { users: personne, secret: SECRET }, segmentsEnregistres: { store } });
  return { server, store };
}
const URL_BASE = `/tenants/${T}/contacts/segments-enregistres`;
const entete = (jeton: string) => ({ authorization: `Bearer ${jeton}` });

describe('segments enregistrés : création', () => {
  it('crée avec les filtres NORMALISÉS, le nom sans ses espaces et l’auteur de la session', async () => {
    const { server, store } = monter();
    const res = await server.inject({
      method: 'POST', url: URL_BASE, headers: entete(admin),
      payload: { nom: '  Acheteurs 06 ', filtres: { phonePrefix: '06', tags: ['vip', ''] } },
    });
    expect(res.statusCode).toBe(201);
    expect(store.crees).toEqual([{ nom: 'Acheteurs 06', filtres: { phonePrefix: '06', tags: ['vip'] }, par: 'u1' }]);
    expect(res.json()).toMatchObject({ nom: 'Acheteurs 06', illisible: false, filtres: { phonePrefix: '06', tags: ['vip'] } });
  });

  it('🔴 refuse des filtres qui ne désignent rien (ils viseraient tout l’espace), sans rien écrire', async () => {
    const { server, store } = monter();
    for (const filtres of [{}, { tags: [''] }, { inconnu: 'x' }]) {
      const res = await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: 'Tous', filtres } });
      expect(res.statusCode).toBe(400);
    }
    expect(store.crees).toEqual([]);
  });

  it('refuse un filtre invalide avec son message', async () => {
    const { server, store } = monter();
    const res = await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: 'R', filtres: { risque: 'enorme' } } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/risque/);
    expect(store.crees).toEqual([]);
  });

  it('refuse un nom vide ou trop long, et rend 409 sur un nom pris', async () => {
    const { server } = monter();
    const filtres = { tags: ['vip'] };
    expect((await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: '  ', filtres } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: 'x'.repeat(81), filtres } })).statusCode).toBe(400);
    expect((await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: 'VIP', filtres } })).statusCode).toBe(201);
    expect((await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: 'vip', filtres } })).statusCode).toBe(409);
  });

  it('🔴 refuse une exclusion seule, qui viserait presque tout l’espace (la règle des outils MCP)', async () => {
    const { server, store } = monter();
    for (const filtres of [{ tagsExclude: ['client'] }, { joignabiliteWhatsApp: 'connu_injoignable' }, { fieldFilters: [{ key: 'ville', op: 'not_contains', value: 'Paris' }] }]) {
      const res = await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: 'Sauf', filtres } });
      expect(res.statusCode).toBe(400);
    }
    expect(store.crees).toEqual([]);
    const accompagnee = await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: 'VIP sauf clients', filtres: { tags: ['vip'], tagsExclude: ['client'] } } });
    expect(accompagnee.statusCode).toBe(201);
  });

  it('🔴 refuse un critère que ce serveur jetterait, plutôt que d’enregistrer un segment élargi', async () => {
    const { server, store } = monter();
    for (const filtres of [{ tags: ['vip'], critereDeDemain: 'x' }, { tags: ['vip'], optIn: 'peut-etre' }, { tags: ['vip'], tagMode: 'xor' }]) {
      const res = await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: 'Élargi', filtres } });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatch(/critère inconnu ou illisible/);
    }
    expect(store.crees).toEqual([]);
  });

  it('accepte ce que le panneau envoie sans rien perdre : le mode « tous » par défaut, des valeurs vides', async () => {
    const { server, store } = monter();
    const res = await server.inject({
      method: 'POST', url: URL_BASE, headers: entete(admin),
      payload: { nom: 'Panneau', filtres: { tags: ['vip'], tagMode: 'and', tagsExclude: [], phonePrefix: '', optIn: undefined, fieldFilters: [] } },
    });
    expect(res.statusCode).toBe(201);
    expect(store.crees[0]?.filtres).toEqual({ tags: ['vip'] });
  });

  it('compte le nom en caractères, comme la base', async () => {
    const { server } = monter();
    const res = await server.inject({ method: 'POST', url: URL_BASE, headers: entete(admin), payload: { nom: '🛒'.repeat(80), filtres: { tags: ['vip'] } } });
    expect(res.statusCode).toBe(201);
  });

  it('est réservée aux admins, comme le mini CRM', async () => {
    const { server } = monter();
    const res = await server.inject({ method: 'POST', url: URL_BASE, headers: entete(agent), payload: { nom: 'VIP', filtres: { tags: ['vip'] } } });
    expect(res.statusCode).toBe(403);
  });
});

describe('segments enregistrés : lecture', () => {
  it('🔴 marque illisible un segment dont les filtres stockés ne passent plus, et rend les autres', async () => {
    const { server, store } = monter();
    store.lignes = [
      { id: 'a', nom: 'Bon', filtres: { tags: ['vip'] }, creePar: null, modifieLe: LE },
      { id: 'b', nom: 'Risque retiré', filtres: { risque: 'enorme' }, creePar: null, modifieLe: LE },
      { id: 'c', nom: 'Vide', filtres: {}, creePar: null, modifieLe: LE },
      { id: 'd', nom: 'Pas un objet', filtres: ['x'], creePar: null, modifieLe: LE },
      { id: 'e', nom: 'Critère disparu', filtres: { tags: ['vip'], critereRetire: 'x' }, creePar: null, modifieLe: LE },
      { id: 'f', nom: 'Exclusion seule', filtres: { tagsExclude: ['client'] }, creePar: null, modifieLe: LE },
    ];
    const res = await server.inject({ method: 'GET', url: URL_BASE, headers: entete(admin) });
    expect(res.statusCode).toBe(200);
    expect(res.json().segments.map((s: { nom: string; illisible: boolean; filtres: unknown }) => [s.nom, s.illisible, s.filtres])).toEqual([
      ['Bon', false, { tags: ['vip'] }], ['Risque retiré', true, null], ['Vide', true, null], ['Pas un objet', true, null],
      ['Critère disparu', true, null], ['Exclusion seule', true, null],
    ]);
  });
});

describe('segments enregistrés : modification et suppression', () => {
  it('renommer seul ne touche pas aux filtres ; un corps vide est refusé', async () => {
    const { server, store } = monter();
    store.lignes = [{ id: ID, nom: 'A', filtres: { tags: ['vip'] }, creePar: null, modifieLe: LE }];
    const res = await server.inject({ method: 'PATCH', url: `${URL_BASE}/${ID}`, headers: entete(admin), payload: { nom: 'B' } });
    expect(res.statusCode).toBe(200);
    expect(store.lignes[0]).toMatchObject({ nom: 'B', filtres: { tags: ['vip'] } });
    expect((await server.inject({ method: 'PATCH', url: `${URL_BASE}/${ID}`, headers: entete(admin), payload: {} })).statusCode).toBe(400);
  });

  it('🔴 remplacer par des filtres vides est refusé', async () => {
    const { server, store } = monter();
    store.lignes = [{ id: ID, nom: 'A', filtres: { tags: ['vip'] }, creePar: null, modifieLe: LE }];
    const res = await server.inject({ method: 'PATCH', url: `${URL_BASE}/${ID}`, headers: entete(admin), payload: { filtres: {} } });
    expect(res.statusCode).toBe(400);
    expect(store.lignes[0]?.filtres).toEqual({ tags: ['vip'] });
  });

  it('rend 404 pour un segment inconnu ou un identifiant qui n’en est pas un', async () => {
    const { server } = monter();
    const autre = '33333333-3333-4333-8333-333333333333';
    expect((await server.inject({ method: 'PATCH', url: `${URL_BASE}/${autre}`, headers: entete(admin), payload: { nom: 'B' } })).statusCode).toBe(404);
    expect((await server.inject({ method: 'DELETE', url: `${URL_BASE}/${autre}`, headers: entete(admin) })).statusCode).toBe(404);
    expect((await server.inject({ method: 'DELETE', url: `${URL_BASE}/pas-un-id`, headers: entete(admin) })).statusCode).toBe(404);
  });

  it('supprime', async () => {
    const { server, store } = monter();
    store.lignes = [{ id: ID, nom: 'A', filtres: { tags: ['vip'] }, creePar: null, modifieLe: LE }];
    expect((await server.inject({ method: 'DELETE', url: `${URL_BASE}/${ID}`, headers: entete(admin) })).statusCode).toBe(204);
    expect(store.lignes).toEqual([]);
  });
});
