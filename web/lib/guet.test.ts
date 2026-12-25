import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttenteRecente } from './api/inbox';

/**
 * LA CLOCHE DE L'INBOX (`lib/guet.ts`). Une fausse alerte la fait éteindre, et la vraie demande n'est plus entendue : ce qui sonne, une fois
 * et une seule, est jugé ici ; ce que le navigateur en fait (son, notification) l'est dans `e2e/cloche-inbox.spec.ts`.
 */
class Garde {
  private m = new Map<string, string>();
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void { this.m.set(k, v); }
  removeItem(k: string): void { this.m.delete(k); }
}
const page = (visibilite = 'visible') => vi.stubGlobal('document', { visibilityState: visibilite });
let guet: typeof import('./guet');
/** Un autre onglet du même navigateur : le même stockage, une autre page. */
const autreOnglet = async (): Promise<typeof import('./guet')> => { vi.resetModules(); return import('./guet'); };
const attente = (o: Partial<AttenteRecente> = {}): AttenteRecente => ({
  id: 'c1', nom: 'Claire', waId: '33600000001', apercu: 'Vous livrez en Suisse ?', depuis: '2026-12-25T10:00:00.000Z', ...o,
});

beforeEach(async () => {
  const fenetre = Object.assign(new EventTarget(), { localStorage: new Garde(), focus: vi.fn() });
  vi.stubGlobal('window', fenetre);
  vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
  page();
  guet = await autreOnglet();
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('ce qui sonne', () => {
  it('🔴 une conversation qui entre sonne une fois, même relue dix fois, même dans un second onglet', async () => {
    expect(guet.vientDEntrer('t1', attente())).toBe(true);
    expect(guet.vientDEntrer('t1', attente())).toBe(false);
    expect((await autreOnglet()).vientDEntrer('t1', attente())).toBe(false);
  });

  it('la suivante sonne, une plus ancienne que la dernière signalée jamais', () => {
    guet.vientDEntrer('t1', attente());
    expect(guet.vientDEntrer('t1', attente({ id: 'c2', depuis: '2026-12-25T10:00:07.000Z' }))).toBe(true);
    // c2 traitée, la relecture rend de nouveau c1 : elle a déjà sonné.
    expect(guet.vientDEntrer('t1', attente())).toBe(false);
  });

  it('chaque espace a la sienne', () => {
    guet.vientDEntrer('t1', attente());
    expect(guet.vientDEntrer('t2', attente({ depuis: '2026-12-25T09:00:00.000Z' }))).toBe(true);
  });

  it('🔴 la conversation qu’on a sous les yeux ne sonne pas, ni quand on la quitte ; cachée derrière un autre onglet, elle sonne', () => {
    guet.poserConversationOuverte('c1');
    expect(guet.vientDEntrer('t1', attente())).toBe(false);
    guet.poserConversationOuverte(null);
    expect(guet.vientDEntrer('t1', attente())).toBe(false);

    guet.poserConversationOuverte('c1');
    page('hidden');
    expect(guet.vientDEntrer('t1', attente({ depuis: '2026-12-25T10:05:00.000Z' }))).toBe(true);
  });

  it('une autre conversation sonne pendant qu’on en tient une', () => {
    guet.poserConversationOuverte('c1');
    expect(guet.vientDEntrer('t1', attente({ id: 'c2' }))).toBe(true);
  });
});

describe('la cloche de ce navigateur', () => {
  it('éteinte par défaut, allumée puis éteinte d’un clic, et retenue', async () => {
    expect(guet.clocheAllumee()).toBe(false);
    guet.basculerCloche(true);
    expect((await autreOnglet()).clocheAllumee()).toBe(true);
    guet.basculerCloche(false);
    expect(guet.clocheAllumee()).toBe(false);
  });

  it('un stockage bloqué la laisse éteinte, sans rien casser', () => {
    vi.stubGlobal('window', { get localStorage(): never { throw new Error('bloqué'); }, dispatchEvent: () => true });
    expect(guet.clocheAllumee()).toBe(false);
    expect(() => guet.basculerCloche(true)).not.toThrow();
    expect(guet.vientDEntrer('t1', attente())).toBe(false);
  });
});

describe('la notification', () => {
  const montrees: Array<{ titre: string; options: NotificationOptions; onclick?: () => void; close: () => void }> = [];
  class FausseNotification {
    static permission: NotificationPermission = 'granted';
    static requestPermission = vi.fn(async () => FausseNotification.permission);
    onclick?: () => void;
    close = vi.fn();
    constructor(readonly titre: string, readonly options: NotificationOptions) { montrees.push(this); }
  }
  beforeEach(() => { montrees.length = 0; FausseNotification.permission = 'granted'; FausseNotification.requestPermission.mockClear(); vi.stubGlobal('Notification', FausseNotification); });

  it('🔴 dit qui attend et ce qu’il a écrit ; un clic ramène la console devant et ouvre la conversation', () => {
    const ouvrir = vi.fn();
    expect(guet.notifier({ titre: 'À traiter : Claire', corps: 'Vous livrez en Suisse ?', marque: 'c1' }, ouvrir)).toBe(true);
    expect(montrees[0]).toMatchObject({ titre: 'À traiter : Claire', options: { body: 'Vous livrez en Suisse ?', tag: 'c1' } });
    montrees[0]!.onclick!();
    expect(window.focus).toHaveBeenCalled();
    expect(montrees[0]!.close).toHaveBeenCalled();
    expect(ouvrir).toHaveBeenCalledTimes(1);
  });

  it('muette quand notre son part ; elle sonne elle-même tant que personne n’a cliqué dans la page, où un navigateur nous l’interdit', () => {
    guet.notifier({ titre: 'x', corps: '', marque: 'a' });
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: false } });
    guet.notifier({ titre: 'x', corps: '', marque: 'b' });
    vi.stubGlobal('navigator', {});
    guet.notifier({ titre: 'x', corps: '', marque: 'c' });
    expect(montrees.map((n) => n.options.silent)).toEqual([true, false, false]);
  });

  it('refusée, absente (iPhone) ou interdite à une page (Android) : rien ne casse, et l’écran le sait', async () => {
    const exemple = { titre: 'x', corps: 'y' };
    FausseNotification.permission = 'denied';
    expect(guet.notifier({ ...exemple, marque: 'a' })).toBe(false);
    expect(await guet.demanderNotifications(exemple)).toBe('bloquees');
    expect(FausseNotification.requestPermission).not.toHaveBeenCalled();

    vi.stubGlobal('Notification', class { static permission = 'granted'; constructor() { throw new TypeError('Illegal constructor'); } });
    expect(guet.notifier({ ...exemple, marque: 'a' })).toBe(false);
    expect(await guet.demanderNotifications(exemple)).toBe('absentes');

    vi.stubGlobal('Notification', undefined);
    expect(guet.notifier({ ...exemple, marque: 'a' })).toBe(false);
    expect(await guet.demanderNotifications(exemple)).toBe('absentes');
  });

  it('la première fois, le navigateur demande ; acceptée, une notification d’exemple le montre', async () => {
    FausseNotification.permission = 'default';
    FausseNotification.requestPermission.mockImplementationOnce(async () => { FausseNotification.permission = 'granted'; return 'granted' as const; });
    expect(await guet.demanderNotifications({ titre: 'Vous serez prévenu ici', corps: '' })).toBe('permises');
    expect(montrees.map((n) => n.titre)).toEqual(['Vous serez prévenu ici']);
  });
});

describe('le son', () => {
  let notes: number[] = [];
  let permettre: (() => void) | null = null;
  let suspendu = 0;
  class FauxSon {
    static crees = 0;
    currentTime = 0;
    destination = {};
    constructor() { FauxSon.crees += 1; }
    resume(): Promise<void> { return permettre === null ? Promise.resolve() : new Promise((ok) => { permettre = ok; }); }
    suspend(): Promise<void> { suspendu += 1; return Promise.resolve(); }
    createOscillator() { const n = { frequency: { value: 0 }, onended: null as null | (() => void), connect: (x: unknown) => x, start: () => { notes.push(n.frequency.value); }, stop: () => { n.onended?.(); } }; return n; }
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x: unknown) => x }; }
  }
  beforeEach(() => { notes = []; permettre = null; suspendu = 0; FauxSon.crees = 0; vi.stubGlobal('AudioContext', FauxSon); });

  it('deux notes, puis le son du poste est rendu : une sortie audio gardée ouverte l’empêcherait de se mettre en veille', async () => {
    guet.sonner();
    await vi.waitFor(() => expect(notes).toHaveLength(2));
    expect(suspendu).toBe(1);
    guet.sonner();
    await vi.waitFor(() => expect(notes).toHaveLength(4));
    expect(FauxSon.crees).toBe(1);
  });

  it('🔴 interdit par le navigateur puis rendu au clic d’après, il ne sonne pas dix minutes trop tard', async () => {
    vi.useFakeTimers();
    permettre = () => {};
    guet.sonner();
    vi.advanceTimersByTime(600_000);
    permettre();
    await vi.advanceTimersByTimeAsync(0);
    expect(notes).toEqual([]);
  });

  it('sans son possible, rien ne casse', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(() => guet.sonner()).not.toThrow();
  });
});
