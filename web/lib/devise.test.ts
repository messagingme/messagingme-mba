import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proposerDevise } from './devise';
import type { VueOffre } from './offre';
import type { Devise } from './partage/devises';

/**
 * LA DEVISE PROPOSÉE D'APRÈS LE PAYS : une fois par onglet, à un administrateur, tant que rien n'est payé, et jamais au prix
 * de l'écran : une panne rend la vue reçue.
 */
const vue = (code: Devise = 'eur', o: Partial<VueOffre['devise']> = {}): VueOffre =>
  ({ devise: { code, figee: false, enVente: ['eur', 'usd', 'try'], ...o } }) as unknown as VueOffre;

const memoire = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
};

let appels: string[];
let relue: VueOffre | null;
vi.mock('./api/offre', () => ({ lireOffre: async (tenant: string) => { appels.push(`relit ${tenant}`); return relue; } }));
function monter(o: { pays?: string | null; role?: string; observation?: true; retenue?: Devise; refus?: number } = {}): void {
  appels = [];
  relue = vue('try');
  const local = memoire();
  local.setItem('mba.session', JSON.stringify({ token: 'j', userId: 'u', tenantId: 't1', role: o.role ?? 'admin', email: 'a@x.fr', ...(o.observation ? { observation: { nom: 'x' } } : {}) }));
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('window', { localStorage: local, sessionStorage: memoire(), dispatchEvent: () => true, addEventListener: () => {}, location: { pathname: '/', search: '' } });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    appels.push(`${init?.method ?? 'GET'} ${url.replace(/^.*\/tenants/, '/tenants')} ${typeof init?.body === 'string' ? init.body : ''}`.trim());
    if (url === '/pays') return Response.json({ pays: o.pays === undefined ? 'TR' : o.pays });
    if (o.refus) return Response.json({ error: 'non' }, { status: o.refus });
    return Response.json({ devise: o.retenue ?? 'try' });
  }));
}

describe('proposerDevise', () => {
  beforeEach(() => { monter(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('🔴 depuis la Turquie : la livre est retenue comme proposée, et la vue est relue avant d’être rendue', async () => {
    const r = await proposerDevise('t1', vue());
    expect(appels).toEqual(['GET /pays', 'POST /tenants/t1/offre/devise {"devise":"try","choisie":false}', 'relit t1']);
    expect(r?.devise.code).toBe('try');
    // Une fois par onglet et par espace : la page suivante n'écrit plus rien.
    appels = [];
    await proposerDevise('t1', vue('try'));
    expect(appels).toEqual([]);
  });

  it('🔴 un choix déjà fait n’est pas repris : le serveur garde la sienne, rien n’est relu', async () => {
    monter({ retenue: 'usd' });
    const recue = vue('usd');
    expect(await proposerDevise('t1', recue)).toBe(recue);
    expect(appels).toHaveLength(2);
  });

  it('rien ne part : une seule devise en vente, une devise figée, un agent, une observation, une offre inconnue', async () => {
    const cas: Array<[string, () => VueOffre | null]> = [
      ['seule', () => vue('eur', { enVente: ['eur'] })],
      ['figée', () => vue('eur', { figee: true })],
      ['inconnue', () => null],
    ];
    for (const [nom, v] of cas) {
      const recue = v();
      expect(await proposerDevise('t1', recue), nom).toBe(recue);
    }
    expect(appels).toEqual([]);
    for (const o of [{ role: 'agent' }, { observation: true as const }]) {
      monter(o);
      await proposerDevise('t1', vue());
      expect(appels, JSON.stringify(o)).toEqual([]);
    }
  });

  it('🔴 un pays inconnu n’écrit rien : l’espace garde l’euro, sans que ce soit un choix', async () => {
    monter({ pays: null });
    const recue = vue();
    expect(await proposerDevise('t1', recue)).toBe(recue);
    expect(appels).toEqual(['GET /pays']);
    // Une fois par onglet là aussi, même si la mémoire du pays n'a rien gardé (la route a tardé) : la page suivante n'attend pas.
    window.sessionStorage.removeItem('mba_pays');
    await proposerDevise('t1', recue);
    expect(appels).toEqual(['GET /pays']);
  });

  it('🔴 une panne rend la vue reçue : la page s’ouvre avec ses prix en euros', async () => {
    monter({ refus: 500 });
    const recue = vue();
    expect(await proposerDevise('t1', recue)).toBe(recue);
    // La relecture qui manque ne remplace pas la vue par « offre inconnue ».
    monter();
    relue = null;
    expect(await proposerDevise('t1', recue)).toBe(recue);
  });
});
