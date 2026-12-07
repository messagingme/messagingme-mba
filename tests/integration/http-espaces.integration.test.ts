import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgHttpEspacesStore } from '../../src/ops/http-espaces.pg';
import { fenetreDe } from '../../src/ops/latence-http.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA CHARGE PAR ESPACE EN BASE (migration 0353, incident 12). Le `on conflict` doit additionner, garder la route de la
 * PLUS LONGUE requête des deux vidages, et la purge ne toucher que l'ancien.
 */
describe.skipIf(!url)('charge HTTP par espace (Postgres)', () => {
  let pool: Pool;
  let store: PgHttpEspacesStore;
  const espace = `itest-${Math.abs(Date.now() % 100000)}`;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 2 });
    store = new PgHttpEspacesStore(pool);
  });

  afterAll(async () => {
    await pool.query(`delete from http_espaces where espace like 'itest-%'`).catch(() => {});
    await pool.end().catch(() => {});
  });

  it('🔴 deux vidages dans la même fenêtre additionnent, et la route suit le maximum', async () => {
    const fenetre = fenetreDe(new Date());
    await store.enregistrer('api', fenetre, [{ espace, requetes: 3, sommeMs: 300, maxMs: 200, routeMax: '/a' }]);
    await store.enregistrer('api', fenetre, [{ espace, requetes: 2, sommeMs: 6100, maxMs: 6000, routeMax: '/mcp' }]);
    await store.enregistrer('api', fenetre, [{ espace, requetes: 1, sommeMs: 50, maxMs: 50, routeMax: '/b' }]);
    const r = await pool.query<{ requetes: number; somme_ms: string; max_ms: number; route_max: string }>(
      'select requetes, somme_ms::text, max_ms, route_max from http_espaces where espace = $1', [espace],
    );
    expect(r.rows).toEqual([{ requetes: 6, somme_ms: '6450', max_ms: 6000, route_max: '/mcp' }]);
  });

  it('la purge ne touche que les fenêtres anciennes', async () => {
    const vieux = `${espace}-vieux`;
    await store.enregistrer('api', new Date(Date.now() - 10 * 86_400_000), [{ espace: vieux, requetes: 1, sommeMs: 1, maxMs: 1, routeMax: '/x' }]);
    await store.purgeOlderThan(7);
    const r = await pool.query<{ espace: string }>(`select espace from http_espaces where espace like $1`, [`${espace}%`]);
    expect(r.rows.map((x) => x.espace)).toEqual([espace]);
  });
});
