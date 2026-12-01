import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { PgBossQueue, groupeDuJob, LIMITE_EN_VOL } from '../src/queue/pgboss';

/**
 * 🔴 LES JOBS EN VOL VUS DE L'INTÉRIEUR (incident 8, 2026-12-01). pg-boss tient le plafond par groupe en mémoire et n'en
 * publie rien : l'instantané d'un incident ne pouvait pas dire si un espace en retard était tenu par un traitement
 * pendu. `enVol` le dit, et ne nomme jamais un contact. Un faux `PgBoss` rend le traitement réellement enregistré.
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
      return 'boucle';
    }
    notifyWorker(): void {}
    async start(): Promise<void> {}
    async stop(): Promise<void> {}
  },
}));

beforeEach(() => { etat.travaux.length = 0; });

const ESPACE = '0b8e2f8a-1c2d-4e3f-9a0b-1c2d3e4f5a6b';
const CONTACT = '33612345678:pn-1';

/** Un traitement qu'on libère à la main, pour regarder pendant qu'il tourne. */
function verrou() {
  let liberer!: () => void;
  const fin = new Promise<void>((r) => { liberer = r; });
  return { fin, liberer };
}

describe('🔴 les jobs en vol d’un processus', () => {
  it('un job apparaît pendant son traitement, avec son espace, puis disparaît une fois fini', async () => {
    const q = new PgBossQueue('postgres://faux', 'pgboss');
    const v = verrou();
    await q.work('automation-event', async () => { await v.fin; });
    const traiter = etat.travaux[0]![1];
    const t0 = Date.now();
    const enCours = traiter([{ id: 'j1', data: { tenantId: ESPACE }, groupId: ESPACE }]);
    expect(q.enVol(t0 + 5_000)).toEqual([{ file: 'automation-event', espace: ESPACE, groupe: 'espace', depuis_s: expect.any(Number) }]);
    expect(q.enVol(t0 + 5_000)[0]!.depuis_s).toBeGreaterThanOrEqual(4.9);
    v.liberer();
    await enCours;
    expect(q.enVol()).toEqual([]);
  });

  it('🔴 un job qui échoue sort aussi de la liste (sinon il passerait pour pendu à vie)', async () => {
    const q = new PgBossQueue('postgres://faux', 'pgboss');
    await q.work('automation-event', async () => { throw new Error('panne'); });
    await expect(etat.travaux[0]![1]([{ id: 'j2', data: { tenantId: ESPACE }, groupId: ESPACE }])).rejects.toThrow('panne');
    expect(q.enVol()).toEqual([]);
  });

  it('🔴 un groupe de contact n’est jamais nommé : « contact », et l’espace seulement si le job en porte un', async () => {
    const q = new PgBossQueue('postgres://faux', 'pgboss');
    const v = verrou();
    await q.work('webhook', async () => { await v.fin; });
    const enCours = etat.travaux[0]![1]([{ id: 'j3', data: { entry: [] }, groupId: CONTACT }]);
    expect(q.enVol()).toEqual([{ file: 'webhook', espace: null, groupe: 'contact', depuis_s: expect.any(Number) }]);
    expect(JSON.stringify(q.enVol())).not.toContain('33612345678');
    v.liberer();
    await enCours;
  });

  it('les plus anciens d’abord, et pas plus de la limite', async () => {
    const q = new PgBossQueue('postgres://faux', 'pgboss');
    const v = verrou();
    await q.work('automation-event', async () => { await v.fin; });
    const traiter = etat.travaux[0]![1];
    const lances = [];
    for (let i = 0; i < LIMITE_EN_VOL + 5; i++) {
      lances.push(traiter([{ id: `j${i}`, data: { tenantId: ESPACE }, groupId: ESPACE }]));
      await new Promise((r) => setTimeout(r, 1));
    }
    const vus = q.enVol(Date.now() + 1_000);
    expect(vus).toHaveLength(LIMITE_EN_VOL);
    for (let i = 1; i < vus.length; i++) expect(vus[i - 1]!.depuis_s).toBeGreaterThanOrEqual(vus[i]!.depuis_s);
    v.liberer();
    await Promise.all(lances);
  });

  it('groupeDuJob : l’espace, un contact, ou rien', () => {
    expect(groupeDuJob(ESPACE, ESPACE)).toBe('espace');
    expect(groupeDuJob(ESPACE, CONTACT)).toBe('contact');
    expect(groupeDuJob(null, CONTACT)).toBe('contact');
    expect(groupeDuJob(ESPACE, null)).toBe('aucun');
    expect(groupeDuJob(null, undefined)).toBe('aucun');
  });

  it('🔴 la capture du worker principal joint les jobs en vol à l’instantané', () => {
    // La veille de charge tourne dans le processus qui consomme les files : c'est là que la vue de l'intérieur existe.
    const source = readFileSync('src/worker.ts', 'utf8');
    expect(source).toMatch(/lire: async \(\) => \(\{ \.\.\.\(await store\.lireInstantane\(\)\), en_vol_worker: queue\.enVol\(\) \}\)/);
  });
});
