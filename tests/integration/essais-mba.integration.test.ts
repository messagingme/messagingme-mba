import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgEssaisMbaStore } from '../../src/mba/essais.pg';

/**
 * LES ESSAIS DE L'ONGLET « TESTER » DE L'AGENT DE META, EN BASE (migration 0340) : l'ordre et la limite de la lecture,
 * l'isolation par espace ET par numéro, la purge par âge, la cascade à la suppression d'un espace.
 *
 * ⚠️ Jamais joué en local (le `DATABASE_URL` local pointe l'ancienne production), joué par le job `integration`.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('essais de l’agent de Meta, en base', () => {
  let pool: Pool;
  let store: PgEssaisMbaStore;
  let a = '';
  let b = '';
  const PN = '1412408368613377';
  const tour = (message: string, conversationId: string | null = 'conv-1') => ({
    conversationId, message, reponse: `réponse à ${message}`, raisonPassage: null, raisonSansReponse: null,
  });

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 5 });
    store = new PgEssaisMbaStore(pool);
    const espace = async (nom: string) => (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    a = await espace('itest-essais-mba-a');
    b = await espace('itest-essais-mba-b');
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[a, b].filter(Boolean)]).catch(() => {});
    await pool.end().catch(() => {});
  });

  it('écrit chaque tour et les relit du plus récent au plus ancien, champs nuls compris', async () => {
    await store.ecrire(a, PN, tour('premier'));
    await store.ecrire(a, PN, { conversationId: null, message: 'second', reponse: null, raisonPassage: 'customer_request', raisonSansReponse: null });
    await store.ecrire(a, PN, { conversationId: 'conv-2', message: 'troisième', reponse: null, raisonPassage: null, raisonSansReponse: 'policy' });
    // Des heures posées : deux écritures coup sur coup peuvent partager la même, et l'ordre ne se juge pas au hasard.
    await pool.query(
      `update mba_test_runs set created_at = now() - make_interval(mins => case message when 'premier' then 3 when 'second' then 2 else 1 end)
        where tenant_id = $1`,
      [a],
    );
    const lus = await store.lister(a, PN, 20);
    expect(lus.map((e) => e.message)).toEqual(['troisième', 'second', 'premier']);
    expect(lus[0]).toMatchObject({ conversationId: 'conv-2', reponse: null, raisonPassage: null, raisonSansReponse: 'policy' });
    expect(lus[1]).toMatchObject({ conversationId: null, reponse: null, raisonPassage: 'customer_request', raisonSansReponse: null });
    expect(lus[2]).toMatchObject({ conversationId: 'conv-1', reponse: 'réponse à premier' });
    expect(lus[0]!.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('ne rend que les derniers, à la limite demandée', async () => {
    expect((await store.lister(a, PN, 2)).map((e) => e.message)).toEqual(['troisième', 'second']);
  });

  it('🔴 ne lit ni le même numéro d’un autre espace, ni un autre numéro du même espace', async () => {
    await store.ecrire(b, PN, tour('chez b'));
    await store.ecrire(a, '999', tour('autre numéro'));
    expect((await store.lister(a, PN, 20)).map((e) => e.message)).not.toContain('chez b');
    expect((await store.lister(a, PN, 20)).map((e) => e.message)).not.toContain('autre numéro');
    expect((await store.lister(b, PN, 20)).map((e) => e.message)).toEqual(['chez b']);
  });

  it('la purge efface ce qui dépasse l’âge, et rien d’autre', async () => {
    await pool.query(
      `insert into mba_test_runs (tenant_id, phone_number_id, message, created_at) values ($1, $2, 'vieux', now() - interval '15 days')`,
      [a, PN],
    );
    expect(await store.purger(14)).toBe(1);
    const restants = (await store.lister(a, PN, 20)).map((e) => e.message);
    expect(restants).not.toContain('vieux');
    expect(restants).toContain('premier');
  });

  it('la suppression d’un espace emporte ses essais', async () => {
    await pool.query('delete from tenants where id = $1', [b]);
    const { rows } = await pool.query<{ n: string }>('select count(*) as n from mba_test_runs where tenant_id = $1', [b]);
    expect(Number(rows[0]!.n)).toBe(0);
    b = '';
  });
});
