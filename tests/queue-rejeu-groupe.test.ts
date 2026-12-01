import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PgBossQueue } from '../src/queue/pgboss';
import { REJEU_DANS_LE_GROUPE_MS, rejeuDansLeGroupe, BASE_QUEUES } from '../src/queue/names';

/**
 * 🔴 LE REJEU DANS LE GROUPE (incident 8, 2026-12-01). Un message reçu qui échoue est retenté sur place, son contact
 * restant tenu, avant de rendre la main à pg-boss : sinon le message suivant du même contact passe devant. L'ordre
 * lui-même se prouve sur un vrai Postgres (`tests/integration/queue-ordre-entrants.integration.test.ts`) ; ici, les
 * attentes et le nombre d'essais. Un faux `PgBoss` rend le traitement réellement enregistré par la file.
 */
const etat = vi.hoisted(() => ({
  travaux: [] as Array<[string, (jobs: Array<{ id: string; data: unknown; groupId?: string | null }>) => Promise<void>]>,
}));

vi.mock('pg-boss', () => ({
  PgBoss: class {
    on(): void {}
    async createQueue(): Promise<void> {}
    async updateQueue(): Promise<void> {}
    async work(nom: string, _o: unknown, h: (jobs: Array<{ id: string; data: unknown; groupId?: string | null }>) => Promise<void>): Promise<string> {
      etat.travaux.push([nom, h]);
      return `boucle-${etat.travaux.length}`;
    }
    notifyWorker(): void {}
    async start(): Promise<void> {}
    async stop(): Promise<void> {}
  },
}));

beforeEach(() => { etat.travaux.length = 0; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Une file dont le traitement échoue `echecs` fois puis réussit ; rend le traitement enregistré et le compte d'appels. */
async function file(nom: string, echecs: number) {
  const q = new PgBossQueue('postgres://faux', 'pgboss');
  let appels = 0;
  await q.work(nom, async () => { appels += 1; if (appels <= echecs) throw new Error(`panne ${appels}`); });
  return { traiter: etat.travaux[0]![1], appels: () => appels, q };
}

describe('🔴 le rejeu dans le groupe', () => {
  it('les messages reçus, et eux seuls, se rejouent sur place : 1 s puis 3 s, 4 s au plus (décision de Julien)', () => {
    expect(Object.keys(REJEU_DANS_LE_GROUPE_MS).sort()).toEqual(['application-entrant', 'webhook']);
    for (const f of ['webhook', 'application-entrant']) expect(rejeuDansLeGroupe(f)).toEqual([1_000, 3_000]);
    for (const f of BASE_QUEUES.filter((x) => x !== 'webhook' && x !== 'application-entrant')) expect(rejeuDansLeGroupe(f), f).toEqual([]);
  });

  it('une panne passagère se rattrape sur place, après 1 s, sans rendre la main à pg-boss', async () => {
    const { traiter, appels } = await file('webhook', 1);
    let fini = false;
    const p = traiter([{ id: 'j1', data: {}, groupId: 'c1:pn' }]).then(() => { fini = true; });
    await vi.advanceTimersByTimeAsync(999);
    expect([appels(), fini]).toEqual([1, false]);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect([appels(), fini]).toEqual([2, true]);
  });

  it('🔴 une panne qui dure rend la main à pg-boss après 4 s et trois essais, sans tenir le contact davantage', async () => {
    const { traiter, appels } = await file('application-entrant', 99);
    let erreur: unknown = null;
    const p = traiter([{ id: 'j2', data: {}, groupId: 't1' }]).catch((e: unknown) => { erreur = e; });
    await vi.advanceTimersByTimeAsync(3_999);
    expect([appels(), erreur]).toEqual([2, null]);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(appels()).toBe(3);
    expect(String(erreur)).toContain('panne 3');
  });

  it('une file hors de la liste rend l’échec tout de suite, au premier essai, comme avant', async () => {
    const { traiter, appels } = await file('campaign-run', 1);
    await expect(traiter([{ id: 'j3', data: {}, groupId: 't1' }])).rejects.toThrow('panne 1');
    expect(appels()).toBe(1);
  });

  it('pendant le rejeu, le job reste « en vol » (l’instantané d’un incident le voit), puis en sort', async () => {
    const { traiter, q } = await file('webhook', 1);
    const p = traiter([{ id: 'j4', data: {}, groupId: 'c1:pn' }]);
    await vi.advanceTimersByTimeAsync(500);
    expect(q.enVol().map((j) => j.file)).toEqual(['webhook']);
    await vi.advanceTimersByTimeAsync(500);
    await p;
    expect(q.enVol()).toEqual([]);
  });
});
