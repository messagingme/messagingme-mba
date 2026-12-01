import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import {
  MAX_SEGMENTS_PAR_ESPACE, NomDeSegmentPris, PgSegmentsEnregistresStore, TropDeSegments,
} from '../../src/crm/segments-enregistres.pg';

/**
 * LES SEGMENTS ENREGISTRÉS EN BASE (migration 0333) : l'unicité du nom sans tenir compte de la casse, le plafond par
 * espace, et l'isolation (un segment d'un autre espace n'est ni lu, ni modifié, ni supprimé).
 *
 * ⚠️ Jamais joué en local (le `DATABASE_URL` local pointe l'ancienne production), joué par le job `integration`.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('segments enregistrés, en base', () => {
  let pool: Pool;
  let store: PgSegmentsEnregistresStore;
  let a = '';
  let b = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 5 });
    store = new PgSegmentsEnregistresStore(pool);
    const espace = async (nom: string) => (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    a = await espace('itest-segments-a');
    b = await espace('itest-segments-b');
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[a, b].filter(Boolean)]).catch(() => {});
    await pool.end().catch(() => {});
  });

  it('crée, puis liste par nom, les filtres rendus tels qu’écrits', async () => {
    await store.creer(a, '  Zèbres ', { tags: ['z'] }, null);
    await store.creer(a, 'acheteurs', { phonePrefix: '06' }, null);
    const lus = await store.lister(a);
    expect(lus.map((s) => [s.nom, s.filtres])).toEqual([['acheteurs', { phonePrefix: '06' }], ['Zèbres', { tags: ['z'] }]]);
    expect(await store.lister(b)).toEqual([]);
  });

  it('refuse un nom déjà pris sans tenir compte de la casse ni des espaces, mais pas dans un autre espace', async () => {
    await expect(store.creer(a, ' ACHETEURS ', { tags: ['x'] }, null)).rejects.toBeInstanceOf(NomDeSegmentPris);
    await expect(store.creer(b, 'acheteurs', { tags: ['x'] }, null)).resolves.toMatchObject({ nom: 'acheteurs' });
    const z = (await store.lister(a)).find((s) => s.nom === 'Zèbres')!;
    await expect(store.modifier(a, z.id, { nom: 'Acheteurs' })).rejects.toBeInstanceOf(NomDeSegmentPris);
  });

  it('🔴 n’atteint ni ne modifie ni ne supprime le segment d’un autre espace', async () => {
    const deB = (await store.lister(b))[0]!;
    expect(await store.modifier(a, deB.id, { nom: 'volé', filtres: { tags: ['x'] } })).toBeNull();
    expect(await store.supprimer(a, deB.id)).toBe(false);
    expect((await store.lister(b))[0]).toMatchObject({ id: deB.id, nom: 'acheteurs', filtres: { tags: ['x'] } });
  });

  it('modifie le nom seul ou les filtres seuls, et supprime', async () => {
    const s = (await store.lister(a)).find((x) => x.nom === 'acheteurs')!;
    expect(await store.modifier(a, s.id, { nom: 'Acheteurs 06' })).toMatchObject({ nom: 'Acheteurs 06', filtres: { phonePrefix: '06' } });
    expect(await store.modifier(a, s.id, { filtres: { phonePrefix: '07' } })).toMatchObject({ nom: 'Acheteurs 06', filtres: { phonePrefix: '07' } });
    expect(await store.supprimer(a, s.id)).toBe(true);
    expect((await store.lister(a)).map((x) => x.nom)).toEqual(['Zèbres']);
  });

  it(`refuse le ${MAX_SEGMENTS_PAR_ESPACE + 1}e segment d’un espace`, async () => {
    const deja = (await store.lister(a)).length;
    await pool.query(
      `insert into segments_enregistres (tenant_id, nom, filtres)
       select $1, 'rempli ' || g, '{"tags":["x"]}'::jsonb from generate_series(1, $2::int) g`,
      [a, MAX_SEGMENTS_PAR_ESPACE - deja],
    );
    await expect(store.creer(a, 'un de trop', { tags: ['x'] }, null)).rejects.toBeInstanceOf(TropDeSegments);
  });
});
