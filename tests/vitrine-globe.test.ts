import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { getCountries } from 'libphonenumber-js';
import { lire } from './vitrine-lecture';

/**
 * LE GLOBE DES CLIENTS (/nos-clients-dans-le-monde/, plan 2026-12-25-globe-des-clients.md). La page est du HTML statique,
 * sans build : rien ne relie sa table de pays à ce que l'API peut rendre, sauf ce test.
 */
type Pays = { iso: string; lon: number; lat: number; fuseau: string; region: string };
type Lecture = { pays: Pays[]; dernier: string | null };
type Globe = {
  API: string;
  point(lon: number, lat: number): number[];
  soleil(ms: number): { lon: number; lat: number };
  treillis(pas: number): number[];
  grille(carte: string, pas: number): { points: number[]; isos: string[] };
  coeur(g: { points: number[]; isos: string[] }, iso: string): { lon: number; lat: number } | null;
  lirePays(corps: unknown, lieux: Record<string, [number, number, string]>): Lecture | null;
  region(iso: string, fuseau: string): string | undefined;
  milieu(lieux: { lon: number; lat: number }[]): { lon: number; lat: number };
  cadrer(lieux: { lon: number; lat: number }[]): { lon: number; lat: number };
  pencher(pays: { lon: number; lat: number }[], lon: number): number;
  arrivees(connus: Record<string, true> | null, lu: Lecture): Pays[];
};
const charger = <T,>(fichier: string): T => {
  const module_ = { exports: {} as T };
  runInNewContext(readFileSync(new URL(`../site/globe/${fichier}`, import.meta.url), 'utf8'), { module: module_ });
  // Recopié : un objet né dans l'autre contexte n'a pas les mêmes prototypes, et `toEqual` les compare.
  return module_.exports;
};
const globe = charger<Globe>('globe.js');
const donnees = charger<{ PAS: number; CARTE: string; LIEUX: Record<string, [number, number, string]> }>('donnees.js');
const plat = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const PAGES = ['nos-clients-dans-le-monde/index.html', 'en/our-customers-worldwide/index.html', 'pt/nossos-clientes-no-mundo/index.html', 'es/nuestros-clientes-en-el-mundo/index.html', 'de/unsere-kunden-weltweit/index.html', 'it/i-nostri-clienti-nel-mondo/index.html', 'id/pelanggan-kami-di-seluruh-dunia/index.html'];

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

  it('🔴 chaque pays a sa région, nommée dans chaque page : sinon il s’allumerait sur le globe et manquerait à la liste', () => {
    const regions = Object.entries(donnees.LIEUX).map(([iso, l]) => [iso, globe.region(iso, l[2])] as const);
    expect(regions.filter(([, r]) => !r)).toEqual([]);
    const noms = [...new Set(regions.map(([, r]) => r))];
    expect(noms).toHaveLength(5);
    for (const page of PAGES) for (const r of noms) expect(lire(page), `${page} ${r}`).toMatch(new RegExp(`class="gl-regions"[^>]* data-${r}="[^"]+"`));
    const de = Object.fromEntries(regions);
    expect([de.CY, de.TR, de.BR, de.RE, de.QA, de.ID, de.AU]).toEqual(['europe', 'europe', 'ameriques', 'afrique', 'asie', 'asie', 'oceanie']);
  });

  it('quelques capitales tombent où il faut : une longitude et une latitude échangées allumeraient l’océan', () => {
    const pres = (iso: string, lon: number, lat: number): void => {
      expect(Math.abs(donnees.LIEUX[iso]![0] - lon) < 1.5 && Math.abs(donnees.LIEUX[iso]![1] - lat) < 1.5, iso).toBe(true);
    };
    pres('FR', 2.35, 48.86); pres('BR', -46.6, -23.5); pres('AE', 55.3, 25.2); pres('SN', -17.4, 14.7); pres('AU', 151.2, -33.9);
  });
});

describe('les terres et le soleil', () => {
  const g = globe.grille(donnees.CARTE, donnees.PAS);
  /** Les pays des points autour d'un lieu, à un degré et demi près. */
  const autour = (lon: number, lat: number): string[] =>
    [...g.isos].filter((_, i) => Math.abs(g.points[2 * i]! - lon) < 1.5 && Math.abs(g.points[2 * i + 1]! - lat) < 1.5);

  it('🔴 la carte dit un pays pour chaque point du treillis : décalée d’un seul, tous les pays suivants glisseraient', () => {
    const dits = [...donnees.CARTE.matchAll(/([A-Z]{2}|\.)([0-9a-z]*)/g)];
    expect(dits.map((d) => d[0]).join('')).toBe(donnees.CARTE);
    expect(dits.reduce((n, d) => n + (d[2] ? parseInt(d[2], 36) : 1), 0)).toBe(globe.treillis(donnees.PAS).length / 2);
    expect(g.points).toHaveLength(2 * g.isos.length);
    // Trois terres sur dix de la surface du globe : une carte vide ou pleine se verrait ici.
    expect(g.isos.length / (globe.treillis(donnees.PAS).length / 2)).toBeGreaterThan(0.24);
    expect(g.isos.length / (globe.treillis(donnees.PAS).length / 2)).toBeLessThan(0.36);
  });

  it('un pays s’allume sur toute sa surface, et pas au-delà : l’Amazonie et le sud du Brésil, le Fezzan, Sumatra et la Papouasie', () => {
    for (const [iso, lon, lat] of [['BR', -65, -5], ['BR', -53, -29], ['LY', 15, 26], ['ID', 102, -1], ['ID', 138, -4], ['CL', -72, -45], ['ZW', 30, -19]] as const) {
      expect(new Set(autour(lon, lat)), `${iso} ${lon} ${lat}`).toContain(iso);
    }
    expect(new Set(autour(-64, -35))).toEqual(new Set(['AR']));
    // La Guyane a son indicatif : un client français ne l'allume pas.
    expect(new Set(autour(-53, 4))).not.toContain('FR');
    expect(autour(-35, 30)).toEqual([]);
    expect(autour(34, 43.2)).toEqual([]);
    expect(new Set(autour(34.3, 45.3))).toEqual(new Set(['UA']));
  });

  it('un nom se plante sur le sol de son pays, vers son milieu ; un pays trop petit pour un point garde sa ville', () => {
    const br = globe.coeur(g, 'BR')!;
    expect(Math.abs(br.lon + 53) < 4 && Math.abs(br.lat + 10) < 4).toBe(true);
    // Le milieu de l'Indonésie est en mer : le nom va sur l'île la plus proche.
    const id = globe.coeur(g, 'ID')!;
    expect(new Set(autour(id.lon, id.lat))).toContain('ID');
    expect(globe.coeur(g, 'MC')).toBeNull();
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

describe('ce que la Terre montre', () => {
  const AMERIQUES = ['BR', 'CL', 'CO'].map((iso) => ({ lon: donnees.LIEUX[iso]![0], lat: donnees.LIEUX[iso]![1] }));
  const EUROPE = ['FR', 'DE', 'IT', 'ES'].map((iso) => ({ lon: donnees.LIEUX[iso]![0], lat: donnees.LIEUX[iso]![1] }));

  it('le milieu d’une région tombe entre ses pays, même de part et d’autre du Pacifique', () => {
    const m = globe.milieu(AMERIQUES);
    expect(m.lon).toBeGreaterThan(-74); expect(m.lon).toBeLessThan(-46);
    expect(m.lat).toBeGreaterThan(-33); expect(m.lat).toBeLessThan(4);
    expect(Math.abs(globe.milieu([{ lon: 170, lat: 0 }, { lon: -170, lat: 0 }]).lon)).toBeCloseTo(180, 5);
  });

  it('🔴 une région se cadre sur ses pays les plus éloignés : trois voisins ne repoussent pas l’Indonésie au bord', () => {
    const c = globe.cadrer([{ lon: 45, lat: 24 }, { lon: 51, lat: 25 }, { lon: 55, lat: 25 }, { lon: 117, lat: -1 }]);
    expect(c.lon).toBeGreaterThan(76); expect(c.lon).toBeLessThan(88);
    const seul = globe.cadrer([{ lon: -53, lat: -10 }]);
    expect(seul.lon).toBeCloseTo(-53, 6); expect(seul.lat).toBeCloseTo(-10, 6);
  });

  it('🔴 en tournant seule, elle se penche vers les pays allumés qu’elle a en face : le sud devant l’Amérique du Sud, le nord devant l’Europe', () => {
    const tous = [...AMERIQUES, ...EUROPE];
    expect(globe.pencher(tous, -62)).toBeLessThan(0);
    expect(globe.pencher(tous, 8)).toBeGreaterThan(25);
    // Rien d'allumé, ou un océan vide : une inclinaison douce, jamais un pôle.
    for (const lon of [-180, -100, 0, 150, 180]) expect(Math.abs(globe.pencher([], lon))).toBeLessThan(20);
    expect(globe.pencher(tous, 170)).toBeCloseTo(globe.pencher(tous, -190), 6);
  });
});

describe('la lecture de l’API', () => {
  const L = donnees.LIEUX;
  // Ce que rend la route : l'indicatif reste dans la réponse, la page montre le nom du pays.
  const FR = { iso: 'FR', indicatif: '33' }; const BR = { iso: 'BR', indicatif: '55' };
  const lu = (pays: { iso: string }[], dernier: string | null): Lecture => globe.lirePays({ pays, dernier }, L)!;

  it('🔴 l’adresse appelée est celle que l’API monte', () => {
    expect(globe.API).toBe('https://api.messagingme.app/vitrine/pays');
    expect(readFileSync(new URL('../src/http/pays-vitrine.ts', import.meta.url), 'utf8')).toContain(`'${new URL(globe.API).pathname}'`);
  });

  it('un corps abîmé ne casse rien : il se laisse de côté, un pays inconnu ou doublé aussi', () => {
    for (const corps of [null, undefined, 'x', {}, { pays: 'FR' }, { error: 'x' }]) expect(globe.lirePays(corps, L)).toBeNull();
    const l = globe.lirePays({ pays: [FR, FR, null, { iso: 'ZZ', indicatif: '1' }, { iso: 'constructor', indicatif: '1' }, { iso: 5 }], dernier: 'ZZ' }, L)!;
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
  it.each(PAGES)('%s porte tout ce que le script lit, et sa phrase garde la place du nombre', (page) => {
    const html = lire(page);
    for (const c of ['gl-titre', 'gl-direct', 'gl-dernier', 'gl-regions', 'gl-scene', 'gl-terre', 'gl-plan', 'gl-fiche', 'gl-annonce', 'gl-geste', 'gl-pause']) {
      expect(html, c).toMatch(new RegExp(`class="${c}"`));
    }
    expect(html).toMatch(/data-compte="[^"]*\{n\}[^"]*"/);
    expect(html).toMatch(/data-heure="[^"]*\{h\}[^"]*"/);
    expect(html).toMatch(/data-nouveau="[^"]*\{n\}[^"]*"/);
  });
});
