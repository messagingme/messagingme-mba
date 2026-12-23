import { describe, it, expect } from 'vitest';
import { contrasteSurBlanc, sousDomaineDe } from '../src/agences/marque';
import { PgMarquesStore } from '../src/agences/marque.pg';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';

/** LA MARQUE D'UNE ADRESSE D'AGENCE (0377), par la route publique. La base : `tests/integration/marque-agence.integration.test.ts`. */
const LOGO = { bytes: Buffer.from([0x89, 0x50]), mime: 'image/png' as const };
const CODE = 'a'.repeat(32);
const PAUL = { agenceId: 'g1', nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', sousDomaine: 'paul', logo: `${CODE}.png` };

function monter(domaineAgences = 'agences.exemple') {
  const lus: string[] = [];
  return {
    lus,
    server: buildServer({
      queue: new FakeQueue(),
      marquePublique: {
        domaineAgences,
        marques: {
          duSousDomaine: async (s) => { lus.push(s); return s === 'paul' ? PAUL : null; },
          logo: async (c) => (c === CODE ? LOGO : null),
        },
      },
    }),
  };
}

describe('la marque d’une adresse d’agence', () => {
  it('🔴 rend la marque validée, sans l’identifiant de l’agence ; toute autre adresse rend la même réponse vide', async () => {
    const m = monter();
    const lire = async (q: string) => (await m.server.inject({ method: 'GET', url: `/marque${q}` }));
    expect((await lire('?hote=Paul.agences.exemple')).json()).toEqual({
      marque: { nom: 'Agence Paul', couleur: '#0066aa', emailSupport: 'aide@paul.test', logo: `/marque/logo/${CODE}.png` },
    });
    const vides = new Set<string>();
    for (const q of ['', '?hote=', '?hote=marie.agences.exemple', '?hote=paul.autre.exemple', '?hote=agences.exemple', '?hote=x.paul.agences.exemple', '?hote=a&hote=b']) {
      const res = await lire(q);
      expect(res.statusCode, q).toBe(200);
      vides.add(res.body);
    }
    expect([...vides]).toEqual(['{"marque":null}']);
    await m.server.close();
  });

  it('sans domaine d’agences, aucune adresse n’en est une et la base n’est pas lue', async () => {
    const m = monter('');
    expect((await m.server.inject({ method: 'GET', url: '/marque?hote=paul.' })).json()).toEqual({ marque: null });
    expect(m.lus).toEqual([]);
    await m.server.close();
  });

  it('sert un logo validé sous le type de ses octets, sans laisser le navigateur en deviner un autre ; le reste est introuvable', async () => {
    const m = monter();
    const res = await m.server.inject({ method: 'GET', url: `/marque/logo/${CODE}.png` });
    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff' });
    for (const f of [`${'b'.repeat(32)}.png`, `${CODE}.svg`, CODE, 'x.png']) expect((await m.server.inject({ method: 'GET', url: `/marque/logo/${f}` })).statusCode, f).toBe(404);
    await m.server.close();
  });

  it('le contraste est celui du WCAG, et un sous-domaine ne se lit que sous le domaine des agences', () => {
    expect(contrasteSurBlanc('#ffffff')).toBeCloseTo(1, 5);
    expect(contrasteSurBlanc('#000000')).toBeCloseTo(21, 5);
    expect(contrasteSurBlanc('#777777')).toBeCloseTo(4.48, 2);
    expect(sousDomaineDe('paul.agences.exemple', 'agences.exemple')).toBe('paul');
    expect(sousDomaineDe('paulagences.exemple', 'agences.exemple')).toBeNull();
  });

  it('🔴 les marques servies se lisent une fois par demi-minute, et une lecture ratée n’est pas gardée', async () => {
    let t = 0; let appels = 0; let panne = true;
    const pool = { query: async () => { appels += 1; if (panne) throw new Error('base'); return { rows: [] }; } };
    const store = new PgMarquesStore(pool as never, () => t);
    await expect(store.duSousDomaine('paul')).rejects.toThrow('base');
    panne = false;
    await store.duSousDomaine('paul');
    await store.duSousDomaine('marie');
    expect(appels).toBe(2);
    t = 30_000;
    await store.duSousDomaine('paul');
    expect(appels).toBe(3);
  });
});
