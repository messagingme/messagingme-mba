import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Pool } from 'pg';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { MAX_ESPACES_PAR_VIDAGE, MesureHttpEspaces, type LigneEspace } from '../src/ops/http-espaces';
import { PgHttpEspacesStore, viderEspacesVersLaBase } from '../src/ops/http-espaces.pg';
import type { Session } from '../src/auth/token';

/**
 * LA CHARGE HTTP PAR ESPACE (incident 12 du 2026-12-06) : l'instantané disait quelle route peinait (`POST /mcp`),
 * jamais qui l'appelait. Ici la mesure, le crochet sur un VRAI serveur et le vidage ; le SQL est éprouvé en intégration.
 */

const ESPACE_A = '11111111-1111-4111-8111-111111111111';
const ESPACE_B = '22222222-2222-4222-8222-222222222222';

describe('la mesure par espace', () => {
  it('compte, cumule, garde la plus longue et SA route', () => {
    const m = new MesureHttpEspaces();
    m.enregistrer(ESPACE_A, '/mcp', 6000);
    m.enregistrer(ESPACE_A, '/tenants/:tenantId/account-status', 300);
    m.enregistrer(ESPACE_B, '/tenants/:tenantId/settings', 20);
    const lignes = m.vider();
    expect(lignes.find((l) => l.espace === ESPACE_A)).toEqual({ espace: ESPACE_A, requetes: 2, sommeMs: 6300, maxMs: 6000, routeMax: '/mcp' });
    expect(lignes.find((l) => l.espace === ESPACE_B)?.requetes).toBe(1);
    expect(m.vider()).toEqual([]);
  });

  it('une requête sans espace (anonyme) ou à l’identifiant hors forme n’est pas comptée', () => {
    const m = new MesureHttpEspaces();
    m.enregistrer(undefined, '/health', 1);
    m.enregistrer('', '/x', 1);
    m.enregistrer('a'.repeat(65), '/x', 1);
    m.enregistrer("x' or 1=1", '/x', 1);
    expect(m.vider()).toEqual([]);
  });

  it('une durée invalide compte la requête pour zéro', () => {
    const m = new MesureHttpEspaces();
    m.enregistrer(ESPACE_A, '/x', Number.NaN);
    m.enregistrer(ESPACE_A, '/y', -3);
    expect(m.vider()[0]).toMatchObject({ requetes: 2, sommeMs: 0, maxMs: 0, routeMax: '/x' });
  });

  it('au-delà du plafond, un espace NEUF n’est plus compté, un espace déjà là continue', () => {
    const m = new MesureHttpEspaces();
    for (let i = 0; i < MAX_ESPACES_PAR_VIDAGE; i += 1) m.enregistrer(`e${i}`, '/x', 1);
    m.enregistrer('neuf', '/x', 1);
    m.enregistrer('e0', '/x', 1);
    const lignes = m.vider();
    expect(lignes).toHaveLength(MAX_ESPACES_PAR_VIDAGE);
    expect(lignes.find((l) => l.espace === 'e0')?.requetes).toBe(2);
  });

  it('réinjecter fusionne avec ce qui s’est accumulé, et garde la route de la plus longue', () => {
    const m = new MesureHttpEspaces();
    m.enregistrer(ESPACE_A, '/court', 10);
    m.reinjecter([{ espace: ESPACE_A, requetes: 3, sommeMs: 900, maxMs: 800, routeMax: '/long' }]);
    expect(m.vider()).toEqual([{ espace: ESPACE_A, requetes: 4, sommeMs: 910, maxMs: 800, routeMax: '/long' }]);
  });
});

describe('🔴 le crochet, sur un VRAI serveur', () => {
  const avecSession = (tenantId: string) => async (req: { auth?: Session }) => {
    req.auth = { tenantId, userId: 'u1' } as Session;
  };

  it('compte sous l’espace de la SESSION, jamais celui de l’URL, et laisse l’anonyme dehors', async () => {
    const mesure = new MesureHttpEspaces();
    const app = buildServer({ queue: new FakeQueue(), mesureEspaces: mesure });
    app.get('/tenants/:tenantId/essai', { preHandler: avecSession(ESPACE_A) }, async () => ({ ok: true }));
    expect((await app.inject({ method: 'GET', url: `/tenants/${ESPACE_B}/essai` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    const lignes = mesure.vider();
    await app.close();
    expect(lignes.map((l) => [l.espace, l.requetes, l.routeMax])).toEqual([[ESPACE_A, 1, '/tenants/:tenantId/essai']]);
  });

  it('un refus après authentification compte aussi (c’est de la charge)', async () => {
    const mesure = new MesureHttpEspaces();
    const app = buildServer({ queue: new FakeQueue(), mesureEspaces: mesure });
    app.get('/refus', { preHandler: avecSession(ESPACE_A) }, async (_req, reply) => reply.code(403).send({}));
    expect((await app.inject({ method: 'GET', url: '/refus' })).statusCode).toBe(403);
    const lignes = mesure.vider();
    await app.close();
    expect(lignes[0]?.requetes).toBe(1);
  });

  it('sans mesure (les tests), le serveur sert normalement', async () => {
    const app = buildServer({ queue: new FakeQueue() });
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    await app.close();
  });
});

describe('le vidage en base', () => {
  it('🔴 les lignes partent TRIÉES par espace, le maximum borné, la route tronquée', async () => {
    const appels: unknown[][] = [];
    const store = new PgHttpEspacesStore({ query: async (_sql: string, params: unknown[]) => { appels.push(params); return { rows: [], rowCount: 0 }; } } as unknown as Pool);
    const l = (espace: string, maxMs = 1, routeMax = '/x'): LigneEspace => ({ espace, requetes: 1, sommeMs: 1, maxMs, routeMax });
    await store.enregistrer('api', new Date(), [l('c'), l('a', 9e12), l('b', 1, 'r'.repeat(500))]);
    const [, processus, espaces, , , maxima, routes] = appels[0]!;
    expect(processus).toBe('api');
    expect(espaces).toEqual(['a', 'b', 'c']);
    expect((maxima as number[])[0]).toBe(2_147_483_647);
    expect((routes as string[])[1]).toHaveLength(200);
  });

  it('rien à écrire au repos : aucune écriture, `false`', async () => {
    const ecrits: unknown[] = [];
    expect(await viderEspacesVersLaBase({ enregistrer: async (...a) => { ecrits.push(a); } }, new MesureHttpEspaces(), 'api', new Date())).toBe(false);
    expect(ecrits).toEqual([]);
  });

  it('une écriture en échec ne lève pas et reprend ses lignes au vidage suivant', async () => {
    const m = new MesureHttpEspaces();
    m.enregistrer(ESPACE_A, '/mcp', 5);
    const erreurs: unknown[] = [];
    const ecrit = await viderEspacesVersLaBase({ enregistrer: async () => { throw new Error('base pleine'); } }, m, 'api', new Date(), (e) => erreurs.push(e));
    expect(ecrit).toBe(false);
    expect(erreurs).toHaveLength(1);
    expect(m.vider()).toEqual([{ espace: ESPACE_A, requetes: 1, sommeMs: 5, maxMs: 5, routeMax: '/mcp' }]);
  });
});

describe('🔴 le câblage', () => {
  const lire = (f: string): string => readFileSync(resolve(__dirname, '..', f), 'utf8');

  it('l’API donne la mesure au serveur et la vide avec les latences', () => {
    const index = lire('src/index.ts');
    expect(index).toMatch(/\n {4}mesureEspaces,\n/);
    expect(index).toMatch(/viderEspacesVersLaBase\(httpEspacesStore, mesureEspaces, NOM_API/);
  });

  it('le worker purge la table, et l’instantané d’incident la lit', () => {
    expect(lire('src/worker.ts')).toMatch(/httpEspacesStore\.purgeOlderThan\(RETENTION_HTTP_ESPACES_JOURS\)/);
    expect(lire('src/ops/incidents.pg.ts')).toMatch(/http_par_espace:[\s\S]*from http_espaces/);
  });
});
