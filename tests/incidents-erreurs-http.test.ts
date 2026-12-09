import { describe, it, expect } from 'vitest';
import type { Pool } from 'pg';
import { PgIncidentsStore } from '../src/ops/incidents.pg';
import { FENETRE_HTTP_SANTE_HEURES } from '../src/ops/sante-lecture';

/**
 * 🔴 LES 5xx PAR ROUTE DANS L'INSTANTANÉ (incident 22, 2026-12-09). L'alerte `api` jugeait 1,3 % d'erreurs sur l'heure
 * et l'instantané ne nommait aucune route : `http_lent` ne lit que les requêtes de plus de 2 s. La lecture
 * `http_erreurs` doit juger le MÊME périmètre que `partErreurs` (`src/ops/sante.ts`) : la même fenêtre, sans la sonde
 * de vie ni `/ops`. Le SQL lui-même tourne sur un vrai Postgres dans `tests/integration/incidents.integration.test.ts`.
 */
function capturer(): { pool: Pool; requetes: string[] } {
  const requetes: string[] = [];
  const client = {
    query: async (sql: string) => { requetes.push(sql); return { rows: [] }; },
    release: () => {},
  };
  return { pool: { connect: async () => client } as unknown as Pool, requetes };
}

async function sqlDeHttpErreurs(): Promise<{ inst: Record<string, unknown>; sql: string }> {
  const { pool, requetes } = capturer();
  const inst = await new PgIncidentsStore(pool, 'pgboss').lireInstantane();
  const sql = requetes.find((q) => /from http_latences[\s\S]*code >= 500/.test(q));
  expect(sql, 'aucune lecture des 5xx dans l’instantané').toBeDefined();
  return { inst, sql: sql! };
}

describe('🔴 l’instantané nomme les routes en 5xx', () => {
  it('la lecture existe et rend sa clé dans l’instantané', async () => {
    const { inst } = await sqlDeHttpErreurs();
    expect(inst.http_erreurs).toEqual([]);
  });

  it('elle lit la fenêtre où la veille juge, pas le quart d’heure des autres lectures', async () => {
    const { sql } = await sqlDeHttpErreurs();
    expect(sql).toContain(`make_interval(hours => ${FENETRE_HTTP_SANTE_HEURES})`);
    expect(sql).not.toContain(`interval '15 minutes'`);
  });

  it('elle écarte la sonde de vie et /ops, comme le jugement', async () => {
    const { sql } = await sqlDeHttpErreurs();
    expect(sql).toContain(`route <> '/live'`);
    expect(sql).toContain(`route <> '/ops'`);
    expect(sql).toContain(`route not like '/ops/%'`);
  });

  it('elle compte les requêtes par la somme des tranches, et se borne à dix lignes', async () => {
    const { sql } = await sqlDeHttpErreurs();
    expect(sql).toMatch(/sum\(\(select sum\(n\) from unnest\(seaux\) n\)\)::int as requetes/);
    expect(sql).toMatch(/order by requetes desc, route limit 10/);
  });
});
