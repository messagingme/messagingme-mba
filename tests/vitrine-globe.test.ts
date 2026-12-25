import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { getCountries } from 'libphonenumber-js';
import { lire } from './vitrine-lecture';

/**
 * LE GLOBE DES CLIENTS (/nos-clients-dans-le-monde/, plan 2026-12-25-globe-des-clients.md). La page est du HTML statique,
 * sans build : rien ne relie sa table de pays à ce que l'API peut rendre, sauf ce test.
 */
type Pays = { iso: string; indicatif: string; lon: number; lat: number; fuseau: string };
type Lecture = { pays: Pays[]; dernier: string | null };
type Globe = {
  API: string;
  point(lon: number, lat: number): number[];
  soleil(ms: number): { lon: number; lat: number };
  grille(terres: number[][], eaux: number[][], pas: number): number[];
  lirePays(corps: unknown, lieux: Record<string, [number, number, string]>): Lecture | null;
  arrivees(connus: Record<string, true> | null, lu: Lecture): Pays[];
};
const charger = <T,>(fichier: string): T => {
  const module_ = { exports: {} as T };
  runInNewContext(readFileSync(new URL(`../site/globe/${fichier}`, import.meta.url), 'utf8'), { module: module_ });
  // Recopié : un objet né dans l'autre contexte n'a pas les mêmes prototypes, et `toEqual` les compare.
  return module_.exports;
};
const globe = charger<Globe>('globe.js');
const donnees = charger<{ TERRES: number[][]; EAUX: number[][]; LIEUX: Record<string, [number, number, string]> }>('donnees.js');
const plat = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('la table des pays', () => {
  it('🔴 a un lieu pour chaque pays qu’un numéro peut désigner : sinon un client n’allumerait rien, sans erreur', () => {
    expect(getCountries().filter((iso) => !Object.hasOwn(donnees.LIEUX, iso))).toEqual([]);
  });

  it('chaque lieu est sur la Terre, et son fuseau donne une heure', () => {
    for (const [iso, [lon, lat, fuseau]] of Object.entries(donnees.LIEUX)) {
      expect(Math.abs(lon) <= 180 && Math.abs(lat) <= 90, iso).toBe(true);
      expect(() => new Intl.DateTimeFormat('fr', { timeZone: fuseau }), iso).not.toThrow();
    }
  });

  it('quelques capitales tombent où il faut : une longitude et une latitude échangées allumeraient l’océan', () => {
    const pres = (iso: string, lon: number, lat: number): void => {
      expect(Math.abs(donnees.LIEUX[iso]![0] - lon) < 1.5 && Math.abs(donnees.LIEUX[iso]![1] - lat) < 1.5, iso).toBe(true);
    };
    pres('FR', 2.35, 48.86); pres('BR', -46.6, -23.5); pres('AE', 55.3, 25.2); pres('SN', -17.4, 14.7); pres('AU', 151.2, -33.9);
  });
});

describe('les terres et le soleil', () => {
  it('la grille met des points au Sahara et en Sibérie, aucun dans l’Atlantique ni la mer Noire', () => {
    const g = globe.grille(donnees.TERRES, donnees.EAUX, 1.25);
    const autour = (lon: number, lat: number): number => {
      let n = 0;
      for (let i = 0; i < g.length; i += 2) if (Math.abs(g[i]! - lon) < 2 && Math.abs(g[i + 1]! - lat) < 1.5) n++;
      return n;
    };
    expect(autour(10, 23)).toBeGreaterThan(4);
    expect(autour(100, 62)).toBeGreaterThan(2);
    expect(autour(-35, 30)).toBe(0);
    expect(autour(34, 43.2)).toBe(0);
    // Trois terres sur dix de la surface du globe : une grille vide ou pleine se verrait ici.
    const total = 4 * Math.PI / ((1.25 * Math.PI / 180) ** 2 * 0.866);
    expect(g.length / 2 / total).toBeGreaterThan(0.24);
    expect(g.length / 2 / total).toBeLessThan(0.36);
  });

  it('le soleil est au bon endroit au solstice et à l’équinoxe', () => {
    const noel = globe.soleil(Date.UTC(2026, 11, 21, 12));
    expect(noel.lat).toBeCloseTo(-23.4, 0);
    expect(Math.abs(noel.lon)).toBeLessThan(1);
    const mars = globe.soleil(Date.UTC(2026, 2, 20, 18));
    expect(Math.abs(mars.lat)).toBeLessThan(0.5);
    // Six heures après midi à Greenwich : le soleil est passé à l'ouest, au-dessus des Amériques.
    expect(mars.lon).toBeGreaterThan(-92);
    expect(mars.lon).toBeLessThan(-86);
  });

  it('un point de la sphère est à un rayon du centre, le nord en haut', () => {
    expect(Math.hypot(...globe.point(37, -12))).toBeCloseTo(1, 10);
    expect(globe.point(0, 90)[1]).toBeCloseTo(1, 10);
  });
});

describe('la lecture de l’API', () => {
  const L = donnees.LIEUX;
  const FR = { iso: 'FR', indicatif: '33' }; const BR = { iso: 'BR', indicatif: '55' };
  const lu = (pays: { iso: string; indicatif: string }[], dernier: string | null): Lecture => globe.lirePays({ pays, dernier }, L)!;

  it('🔴 l’adresse appelée est celle que l’API monte', () => {
    expect(globe.API).toBe('https://api.messagingme.app/vitrine/pays');
    expect(readFileSync(new URL('../src/http/pays-vitrine.ts', import.meta.url), 'utf8')).toContain(`'${new URL(globe.API).pathname}'`);
  });

  it('un corps abîmé ne casse rien : il se laisse de côté, un pays inconnu ou doublé aussi', () => {
    for (const corps of [null, undefined, 'x', {}, { pays: 'FR' }, { error: 'x' }]) expect(globe.lirePays(corps, L)).toBeNull();
    const l = globe.lirePays({ pays: [FR, FR, null, { iso: 'ZZ', indicatif: '1' }, { iso: 'constructor', indicatif: '1' }, { iso: 'BR', indicatif: '<b>' }], dernier: 'ZZ' }, L)!;
    expect(l.pays.map((p) => p.iso)).toEqual(['FR']);
    expect(l.dernier).toBeNull();
  });

  it('🔴 la première lecture n’annonce personne ; ensuite, seul un pays jamais vu : un client inventé ne s’annonce pas', () => {
    const isos = (connus: Record<string, true> | null, b: Lecture): string[] => plat(globe.arrivees(connus, b)).map((p) => p.iso);
    const AE = { iso: 'AE', indicatif: '971' };
    expect(isos(null, lu([FR, BR], 'BR'))).toEqual([]);
    expect(isos({ FR: true }, lu([FR, BR], 'BR'))).toEqual(['BR']);
    // Le dernier arrivé recule (un numéro délié, une copie de l'API en retard) : personne n'est arrivé.
    expect(isos({ FR: true, BR: true }, lu([FR, BR], 'FR'))).toEqual([]);
    expect(isos({ FR: true, BR: true }, lu([FR], 'FR'))).toEqual([]);
    // Plusieurs d'un coup : le dernier arrivé est en fin de liste, c'est lui que la page annonce.
    expect(isos({ FR: true }, lu([FR, BR, AE], 'BR'))).toEqual(['AE', 'BR']);
  });
});

describe('la page', () => {
  const PAGES = ['nos-clients-dans-le-monde/index.html', 'en/our-customers-worldwide/index.html', 'pt/nossos-clientes-no-mundo/index.html'];
  it.each(PAGES)('%s porte tout ce que le script lit, et sa phrase garde la place du nombre', (page) => {
    const html = lire(page);
    for (const c of ['gl-titre', 'gl-direct', 'gl-dernier', 'gl-codes', 'gl-scene', 'gl-terre', 'gl-plan', 'gl-fiche', 'gl-annonce', 'gl-pause']) {
      expect(html, c).toMatch(new RegExp(`class="${c}"`));
    }
    expect(html).toMatch(/data-compte="[^"]*\{n\}[^"]*"/);
    expect(html).toMatch(/data-heure="[^"]*\{h\}[^"]*"/);
    expect(html).toMatch(/data-nouveau="[^"]*\{n\}[^"]*"/);
  });
});
