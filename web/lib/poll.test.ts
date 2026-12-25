import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { repeterAvecGigue, repeterHorsPage } from './poll';
import { SESSION_EXPIRED_EVENT } from './http';

/**
 * Le relevé périodique s'arrête à l'expiration de la session : sans session, chaque relevé rend 401, et un onglet
 * expiré laissé ouvert les enchaînait jusqu'à sa fermeture. `window` est un simple `EventTarget` (tests en Node).
 */
describe('repeterAvecGigue', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', new EventTarget()); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('répète à la période, à 20 % près', () => {
    let n = 0;
    const arreter = repeterAvecGigue(() => { n += 1; }, 1000);
    vi.advanceTimersByTime(1200 * 3);
    expect(n).toBeGreaterThanOrEqual(3);
    arreter();
  });

  it('🔴 s’arrête de lui-même quand la session expire', () => {
    let n = 0;
    repeterAvecGigue(() => { n += 1; }, 1000);
    vi.advanceTimersByTime(1200);
    const avant = n;
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    vi.advanceTimersByTime(60_000);
    expect(avant).toBe(1);
    expect(n).toBe(avant);
  });

  it('la fonction d’arrêt arrête toujours, et décroche l’écoute', () => {
    let n = 0;
    const arreter = repeterAvecGigue(() => { n += 1; }, 1000);
    arreter();
    vi.advanceTimersByTime(60_000);
    expect(n).toBe(0);
  });
});

/**
 * Le même relevé, battu HORS DE LA PAGE : un navigateur ralentit à une minute les minuteurs d'un onglet caché, et c'est justement là que
 * la cloche de l'Inbox doit entendre.
 */
describe('repeterHorsPage', () => {
  class FauxWorker {
    static nes: FauxWorker[] = [];
    onmessage: (() => void) | null = null;
    onerror: (() => void) | null = null;
    recus: unknown[] = [];
    arrete = false;
    constructor(readonly adresse: string) { FauxWorker.nes.push(this); }
    postMessage(m: unknown): void { this.recus.push(m); }
    terminate(): void { this.arrete = true; }
  }
  beforeEach(() => { FauxWorker.nes = []; vi.useFakeTimers(); vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('Worker', FauxWorker); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('🔴 c’est le worker qui bat, jamais un minuteur de la page', () => {
    let n = 0;
    const arreter = repeterHorsPage(() => { n += 1; }, 10_000);
    const w = FauxWorker.nes[0]!;
    expect([w.adresse, w.recus]).toEqual(['/guet.js', [10_000]]);
    vi.advanceTimersByTime(60_000);
    expect(n).toBe(0);
    w.onmessage!();
    w.onmessage!();
    expect(n).toBe(2);
    arreter();
    expect(w.arrete).toBe(true);
  });

  it('🔴 il s’arrête quand la session expire, comme les autres relevés', () => {
    repeterHorsPage(() => {}, 10_000);
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    expect(FauxWorker.nes[0]!.arrete).toBe(true);
  });

  it('sans worker, ou si son fichier ne se charge pas, la page bat elle-même', () => {
    let n = 0;
    const arreter = repeterHorsPage(() => { n += 1; }, 1000);
    FauxWorker.nes[0]!.onerror!();
    FauxWorker.nes[0]!.onerror!();
    vi.advanceTimersByTime(1200);
    expect(n).toBe(1);
    arreter();
    vi.advanceTimersByTime(60_000);
    expect(n).toBe(1);

    vi.stubGlobal('Worker', class { constructor() { throw new Error('aucun worker ici'); } });
    const encore = repeterHorsPage(() => { n += 1; }, 1000);
    vi.advanceTimersByTime(1200);
    expect(n).toBe(2);
    encore();
  });

  it('le fichier du worker bat à la période reçue, à 20 % près, sans fin', () => {
    const messages: unknown[] = [];
    const attentes: number[] = [];
    let suivant: (() => void) | null = null;
    const portee: { onmessage?: (e: { data: number }) => void } & Record<string, unknown> = {
      postMessage: (m: unknown) => messages.push(m),
      setTimeout: (f: () => void, ms: number) => { attentes.push(ms); suivant = f; },
      Math,
    };
    runInNewContext(readFileSync(new URL('../public/guet.js', import.meta.url), 'utf8'), portee);
    portee.onmessage!({ data: 10_000 });
    for (let i = 0; i < 50; i += 1) suivant!();
    expect(messages).toHaveLength(50);
    expect(attentes.every((ms) => ms >= 8000 && ms <= 12_000)).toBe(true);
    expect(new Set(attentes).size).toBeGreaterThan(10);
  });
});
