import '../../src/charger-env';
import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { Pool } from 'pg';
import { PgBossQueue } from '../../src/queue/pgboss';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * 🔴 L'ORDRE DES MESSAGES REÇUS D'UN CONTACT APRÈS UNE PANNE (incident 8, 2026-12-01), sur un vrai Postgres et le vrai
 * pg-boss, avec les réglages de production des files d'entrants (8 boucles, un job à la fois par groupe). Un contact envoie
 * trois messages, le premier échoue. Avant le rejeu dans le groupe, `webhook` les traitait dans l'ordre 2, 3, puis 1.
 * Chaque cas a son schéma pg-boss : ses files, ses boucles et ses jobs ne voient rien des autres tests.
 */
describe.skipIf(!url)('🔴 l’ordre des messages reçus après une panne (Postgres)', () => {
  const ouvertes: PgBossQueue[] = [];
  const schemas: string[] = [];
  afterEach(async () => { for (const q of ouvertes.splice(0)) await q.stop().catch(() => {}); });
  afterAll(async () => {
    const pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 1 });
    for (const s of schemas) await pool.query(`drop schema if exists ${s} cascade`).catch(() => {});
    await pool.end().catch(() => {});
  });
  const dort = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** Rend l'ordre de traitement des messages 1, 2, 3 d'un même contact, le 1er échouant `echecs` fois. */
  async function rejouer(file: 'webhook' | 'application-entrant' | 'chat-site-entrant', echecs: number, attendus: number): Promise<{ journal: string[]; essais1: number }> {
    // Un schéma neuf à chaque passage : aucun job d'un passage précédent (resté en rejeu) ne s'y mêle.
    const schema = `itest_ordre_${file.replaceAll('-', '_')}_${echecs}_${Date.now()}`;
    schemas.push(schema);
    const worker = new PgBossQueue(url, schema, { max: 2, ecouteNotifications: true, supervise: false });
    const producteur = new PgBossQueue(url, schema, { max: 1 });
    ouvertes.push(worker, producteur);
    await worker.start();
    await producteur.start();
    const journal: string[] = [];
    let essais1 = 0;
    await worker.work(file, async (data) => {
      const n = (data as { n: number }).n;
      if (n === 1 && essais1++ < echecs) throw new Error('panne');
      journal.push(String(n));
    }, { concurrency: 8, groupConcurrency: 1 });
    for (const n of [1, 2, 3]) { await producteur.enqueue(file, { n }, { groupId: 'itest-contact:pn' }); await dort(100); }
    for (let i = 0; i < 200 && journal.length < attendus; i++) await dort(100);
    return { journal, essais1 };
  }

  for (const file of ['webhook', 'application-entrant', 'chat-site-entrant'] as const) {
    it(`${file} : une panne passagère du 1er message ne fait passer personne devant lui`, async () => {
      const { journal, essais1 } = await rejouer(file, 1, 3);
      expect(journal).toEqual(['1', '2', '3']);
      expect(essais1).toBe(2);
    });

    it(`${file} : une panne qui dure ne tient le contact que trois essais, puis laisse passer les suivants`, async () => {
      const { journal, essais1 } = await rejouer(file, 99, 2);
      // Le 1er a eu ses trois essais (sur place, 1 s puis 3 s) AVANT que le 2e ne parte, puis il est rendu à pg-boss.
      expect(journal.slice(0, 2)).toEqual(['2', '3']);
      expect(essais1).toBeGreaterThanOrEqual(3);
    });
  }
});
