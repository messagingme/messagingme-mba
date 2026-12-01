import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgBossQueue } from '../src/queue/pgboss';
import { capturerJournal } from './journal';

/**
 * 🔴 LE VIDAGE NE DOIT JAMAIS FAIRE REFUSER LE DÉMARRAGE (2026-12-01). Le vidage enregistre une boucle de concurrence 1
 * par unité de concurrence ; pg-boss refuse au démarrage un plafond par groupe supérieur à la concurrence de la boucle
 * (`localGroupConcurrency (4) cannot exceed localConcurrency (1)`), mesuré au banc le même jour. Le worker principal
 * planterait alors en boucle, sans qu'aucun typecheck le voie. Un faux `PgBoss` rend les options réellement passées.
 */
const etat = vi.hoisted(() => ({ enregistrements: [] as Array<{ nom: string; o: Record<string, unknown> }> }));

vi.mock('pg-boss', () => ({
  PgBoss: class {
    on(): void {}
    async createQueue(): Promise<void> {}
    async updateQueue(): Promise<void> {}
    async work(nom: string, o: Record<string, unknown>): Promise<string> {
      etat.enregistrements.push({ nom, o });
      return `boucle-${etat.enregistrements.length}`;
    }
    notifyWorker(): void {}
    async start(): Promise<void> {}
    async stop(): Promise<void> {}
  },
}));

beforeEach(() => { etat.enregistrements.length = 0; });

/** La règle que pg-boss applique au démarrage, sur chaque enregistrement. */
function demarrable(o: Record<string, unknown>): boolean {
  return ((o.localGroupConcurrency as number | undefined) ?? 0) <= ((o.localConcurrency as number | undefined) ?? 1);
}

describe('🔴 le vidage et le plafond par groupe', () => {
  it('une file vidée sous un plafond de 1 : une boucle de concurrence 1 par unité, toutes démarrables', async () => {
    const q = new PgBossQueue('postgres://faux', 'pgboss');
    await q.work('webhook', async () => {}, { concurrency: 8, groupConcurrency: 1 });
    expect(etat.enregistrements).toHaveLength(8);
    for (const e of etat.enregistrements) expect([e.o.localConcurrency, e.o.localGroupConcurrency, demarrable(e.o)]).toEqual([1, 1, true]);
  });

  it('une exception (`agent-turn`, plafond de 4) garde son enregistrement normal', async () => {
    const q = new PgBossQueue('postgres://faux', 'pgboss');
    await q.work('agent-turn', async () => {}, { concurrency: 12, groupConcurrency: 4 });
    expect(etat.enregistrements.map((e) => [e.o.localConcurrency, e.o.localGroupConcurrency, demarrable(e.o)])).toEqual([[12, 4, true]]);
  });

  it('🔴 une file vidée à qui l’on donnerait un plafond de 4 retombe sur l’enregistrement normal, et le journalise', async () => {
    const q = new PgBossQueue('postgres://faux', 'pgboss');
    const { lignes } = await capturerJournal(() => q.work('campaign-run', async () => {}, { concurrency: 8, groupConcurrency: 4 }));
    expect(etat.enregistrements.map((e) => [e.o.localConcurrency, e.o.localGroupConcurrency, demarrable(e.o)])).toEqual([[8, 4, true]]);
    expect(lignes).toContainEqual(expect.objectContaining({ msg: 'vidage_impossible_plafond_par_groupe', file: 'campaign-run', plafond: 4 }));
  });
});
