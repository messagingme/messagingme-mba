import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { PgRelancesCalendlyStore } from '../src/calendly/relances.pg';

/**
 * 🔴 LA RELANCE S'ENFILE DANS LA TRANSACTION DE SA DÉCISION (pilote Calendly du CSM, lot A, relecture du lot). Le banc PGlite
 * n'a qu'une connexion : une écriture faite par le pool, hors de la transaction, y tombe quand même dans la transaction, et
 * le test d'intégration ne peut pas voir la différence en local (il la voit en CI, sur un vrai Postgres). Ce test la voit
 * partout : un faux pool dont la connexion de la transaction et le pool lui-même tiennent chacun leur journal.
 */
function fauxPool(opts: { claimPris: boolean }) {
  const journal: string[] = [];
  const client = {
    async query(text: string) {
      const sql = text.trim().split(/\s+/).slice(0, 3).join(' ');
      journal.push(`transaction: ${sql}`);
      if (/^insert into calendly_relances/.test(text.trim())) return { rows: [], rowCount: opts.claimPris ? 1 : 0 };
      return { rows: [], rowCount: 0 };
    },
    release() { journal.push('relâchée'); },
  };
  const pool = {
    async connect() { return client; },
    async query(text: string) { journal.push(`pool: ${text.trim().split(/\s+/).slice(0, 3).join(' ')}`); return { rows: [], rowCount: 0 }; },
  };
  return { pool: pool as unknown as Pool, journal };
}

const INV = { id: 'i1', waId: '33611', le: new Date('2026-12-07T09:00:00Z') };

describe('ecrireDecision et son enfilement', () => {
  it('🔴 l’enfilement passe par la connexion de la transaction, entre son début et sa validation', async () => {
    const { pool, journal } = fauxPool({ claimPris: true });
    const m = new PgRelancesCalendlyStore(pool);
    const pris = await m.ecrireDecision('t1', 'a1', INV, new Date('2026-12-08T09:00:00Z'), 'c1', { etat: 'publiee' }, async (tx) => {
      await tx.executeSql('insert into pgboss.job (name) values ($1)', ['automation-event']);
    });
    expect(pris).toBe(true);
    expect(journal).toEqual([
      'transaction: begin',
      'transaction: insert into calendly_relances',
      'transaction: insert into pgboss.job',
      'transaction: commit',
      'relâchée',
    ]);
  });

  it('🔴 un enfilement qui lève annule la décision (rollback), et l’erreur remonte', async () => {
    const { pool, journal } = fauxPool({ claimPris: true });
    const m = new PgRelancesCalendlyStore(pool);
    await expect(m.ecrireDecision('t1', 'a1', INV, new Date(), 'c1', { etat: 'publiee' }, async () => { throw new Error('file'); }))
      .rejects.toThrow('file');
    expect(journal).toEqual(['transaction: begin', 'transaction: insert into calendly_relances', 'transaction: rollback', 'relâchée']);
  });

  it('une décision qui ne prend pas la ligne, ou qui n’est pas « publiée », n’enfile rien', async () => {
    const pasPrise = fauxPool({ claimPris: false });
    let enfile = 0;
    const m = new PgRelancesCalendlyStore(pasPrise.pool);
    expect(await m.ecrireDecision('t1', 'a1', INV, new Date(), 'c1', { etat: 'publiee' }, async () => { enfile += 1; })).toBe(false);
    const suspendue = fauxPool({ claimPris: true });
    const m2 = new PgRelancesCalendlyStore(suspendue.pool);
    expect(await m2.ecrireDecision('t1', 'a1', INV, new Date(), 'c1', { etat: 'suspendue', motif: 'calendly_injoignable' }, async () => { enfile += 1; })).toBe(true);
    expect(enfile).toBe(0);
  });
});
