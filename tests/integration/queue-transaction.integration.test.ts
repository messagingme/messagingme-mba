import '../../src/charger-env';
import { describe, it, expect, afterAll } from 'vitest';
import { Pool } from 'pg';
import { PgBossQueue } from '../../src/queue/pgboss';
import { enTransaction } from '../../src/db/transaction';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * 🔴 UN JOB ENFILÉ DANS LA TRANSACTION DE L'APPELANT N'EXISTE QU'À SA VALIDATION (`dansLaTransaction`, plan
 * `2026-12-04-integration-calendly.md`, jaune 2) : l'événement d'un déclencheur Calendly s'écrit avec la fiche qui l'a fait
 * naître. Contre le vrai pg-boss, dont l'option `db` de `send` porte l'insertion du job (et son réveil, livré au `commit`).
 */
describe.skipIf(!url)('enfiler dans la transaction de l’appelant', () => {
  const schema = `itest_transaction_${Date.now()}`;
  let pool: Pool | undefined;
  let file: PgBossQueue | undefined;

  afterAll(async () => {
    await file?.stop().catch(() => {});
    await pool?.query(`drop schema if exists ${schema} cascade`).catch(() => {});
    await pool?.end();
  });

  it('🔴 annulée, la transaction emporte le job ; validée, il existe, invisible avant', async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    const p = pool;
    file = new PgBossQueue(url, schema, { max: 1 });
    await file.start();
    const f = file;
    const compter = async () => (await p.query<{ n: number }>(`select count(*)::int as n from ${schema}.job where name = 'itest-transaction'`)).rows[0]!.n;

    await expect(enTransaction(p, async (client) => {
      await f.enqueue('itest-transaction', { n: 1 }, { dansLaTransaction: { executeSql: (t, v) => client.query(t, v) } });
      throw new Error('annulée');
    })).rejects.toThrow('annulée');
    expect(await compter()).toBe(0);

    await enTransaction(p, async (client) => {
      await f.enqueue('itest-transaction', { n: 2 }, { dansLaTransaction: { executeSql: (t, v) => client.query(t, v) } });
      expect(await compter()).toBe(0);
    });
    expect(await compter()).toBe(1);
  });
});
