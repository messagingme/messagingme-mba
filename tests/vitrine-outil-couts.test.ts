import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { MARCHES_META } from '../src/credit-whatsapp/marches-meta';
import { PRIX_OPTION_WA_HT_CENTIMES } from '../src/stripe/option-credit-whatsapp';
import type { GrilleVitrine, PrixDuMarche } from '../scripts/vitrine/grille-whatsapp';
import { TABLEAU_GRILLE, tableauGrille, type LangueTableau } from '../scripts/vitrine/tableau-grille';

/**
 * LE SIMULATEUR DE COÛTS WHATSAPP (2026-12-15, /outils/simulateur-couts-whatsapp/). La vitrine est statique : elle
 * porte une copie datée de la grille de Meta (`site/outils/grille-whatsapp.json`, `npm run vitrine:grille`). Ce test
 * tient trois choses qu'aucun écran ne montrerait fausses : la copie couvre les marchés de `marches-meta.ts` avec leurs
 * pays, le calcul applique les réponses offertes et le tarif international comme il le dit, et les chiffres écrits en
 * dur dans la page (la France, la ligne de crédit) sont ceux de la grille et du code.
 */
const lire = (chemin: string): string => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const grille = JSON.parse(lire('site/outils/grille-whatsapp.json')) as GrilleVitrine;

type Ligne = { volume: number; offerts: number; unitaire: number; cout: number };
type Outils = {
  calculer(prix: PrixDuMarche, volumes: Record<string, number | string>, numeros: number | string, intl: boolean): { lignes: Record<string, Ligne>; total: number };
  marcheDuPays(g: GrilleVitrine, pays: string): string;
  SERVICE_OFFERT_PAR_NUMERO: number;
  USD_PAR_EUR: { taux: number; le: string };
  enDevise(microEuros: number, devise: string): number;
};
const module_ = { exports: {} as Outils };
runInNewContext(lire('site/outils/simulateur-couts-whatsapp.js'), { module: module_ });
const outils = module_.exports;

describe('la copie de la grille de Meta', () => {
  it('a une date d’entrée en vigueur', () => expect(grille.enVigueurLe).toMatch(/^\d{4}-\d{2}-\d{2}$/));

  it('couvre exactement les marchés de marches-meta.ts, chacun avec ses pays', () => {
    expect(Object.keys(grille.marches).sort()).toEqual(MARCHES_META.map((m) => m.cle).sort());
    for (const m of MARCHES_META) {
      expect(grille.marches[m.cle]!.pays, m.cle).toEqual([...m.pays, ...(m.memeIndicatif ?? [])].sort());
    }
  });

  it('donne à chaque marché ses quatre prix de base, en micro-euros entiers', () => {
    for (const [cle, { prix }] of Object.entries(grille.marches)) {
      for (const c of ['marketing', 'utility', 'authentication', 'service'] as const) {
        expect(Number.isInteger(prix[c]) && prix[c] >= 0, `${cle} ${c}`).toBe(true);
      }
    }
  });
});

// Le tableau écrit dans la page (2026-12-28) : le seul prix qu'une IA ou un moteur sans JavaScript y lit.
describe('le tableau des prix par pays', () => {
  const PAGES: Array<[LangueTableau, string]> = [['fr', 'site/outils/simulateur-couts-whatsapp/index.html'], ['en', 'site/en/tools/whatsapp-cost-calculator/index.html'],
    ['pt', 'site/pt/ferramentas/calculadora-de-custos-whatsapp/index.html'], ['es', 'site/es/herramientas/calculadora-de-precios-whatsapp/index.html'],
    ['de', 'site/de/tools/whatsapp-kostenrechner/index.html'], ['it', 'site/it/strumenti/calcolatore-costi-whatsapp/index.html'], ['id', 'site/id/alat/kalkulator-biaya-whatsapp/index.html']];

  it.each(PAGES)('%s : c’est celui de la grille', (l, page) => {
    expect(TABLEAU_GRILLE.exec(lire(page))?.[0], 'npm run vitrine:grille, puis vitrine:anglais et vitrine:langues').toBe(tableauGrille(grille, l));
  });

  it.each(PAGES)('%s : la grille en PDF que la page propose existe', (_, page) => {
    const pdf = /href="(\/outils\/[^"]+\.pdf)"/.exec(lire(page))?.[1];
    expect(pdf).toBeDefined();
    expect(readFileSync(new URL(`../site${pdf}`, import.meta.url)).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('refuse d’écrire une seule colonne le jour où Meta sépare les trois prix', () => {
    const g = structuredClone(grille);
    g.marches.FR!.prix.service += 100;
    expect(() => tableauGrille(g, 'fr')).toThrow(/FR/);
  });
});

// Les dollars (2026-12-16, demande de Julien) : un interrupteur € / $, l'euro par défaut, au taux de la BCE, daté.
describe('la conversion en dollars', () => {
  it('a un taux plausible et une date', () => {
    expect(outils.USD_PAR_EUR.le).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(outils.USD_PAR_EUR.taux).toBeGreaterThan(0.8);
    expect(outils.USD_PAR_EUR.taux).toBeLessThan(1.5);
  });

  it('convertit des micro-euros en euros et en dollars', () => {
    expect(outils.enDevise(2_500_000, 'EUR')).toBe(2.5);
    expect(outils.enDevise(2_500_000, 'USD')).toBeCloseTo(2.5 * outils.USD_PAR_EUR.taux, 10);
  });

  it.each([['site/outils/simulateur-couts-whatsapp/index.html'], ['site/en/tools/whatsapp-cost-calculator/index.html']])('%s propose l’euro et le dollar, l’euro coché', (page) => {
    const html = lire(page);
    expect([...html.matchAll(/name="c-devise" value="([A-Z]+)"/g)].map((m) => m[1])).toEqual(['EUR', 'USD']);
    expect(html).toMatch(/name="c-devise" value="EUR" checked/);
    expect(html).toContain('data-o="taux-valeur"');
  });
});

describe('le calcul', () => {
  const fr = grille.marches.FR!.prix;

  it('multiplie chaque volume par son prix', () => {
    const r = outils.calculer(fr, { marketing: 1000, utility: 2000, authentication: 0, service: 0 }, 1, false);
    expect(r.lignes.marketing!.cout).toBe(1000 * fr.marketing);
    expect(r.total).toBe(1000 * fr.marketing + 2000 * fr.utility);
  });

  it('offre 1 000 réponses par numéro et par mois, jamais plus que le volume', () => {
    expect(outils.SERVICE_OFFERT_PAR_NUMERO).toBe(1000);
    const un = outils.calculer(fr, { service: 2500 }, 1, false);
    expect(un.lignes.service).toMatchObject({ offerts: 1000, cout: 1500 * fr.service });
    const deux = outils.calculer(fr, { service: 2500 }, 2, false);
    expect(deux.lignes.service!.cout).toBe(500 * fr.service);
    expect(outils.calculer(fr, { service: 300 }, 3, false).lignes.service).toMatchObject({ offerts: 300, cout: 0 });
  });

  it('prend le tarif d’authentification international seulement quand il est demandé et que le marché en a un', () => {
    const [cle, avec] = Object.entries(grille.marches).find(([, m]) => m.prix.authentication_international !== undefined)!;
    const v = { authentication: 100 };
    expect(outils.calculer(avec.prix, v, 1, true).total, cle).toBe(100 * avec.prix.authentication_international!);
    expect(outils.calculer(avec.prix, v, 1, false).total).toBe(100 * avec.prix.authentication);
    const sans = Object.values(grille.marches).find((m) => m.prix.authentication_international === undefined)!;
    expect(outils.calculer(sans.prix, v, 1, true).total).toBe(100 * sans.prix.authentication);
  });

  it('lit un volume vide, négatif ou décimal sans casser le total', () => {
    const r = outils.calculer(fr, { marketing: '', utility: -5, authentication: '12.7', service: 'abc' }, '', false);
    expect(r.total).toBe(12 * fr.authentication);
  });

  it('range un pays dans son marché, un pays absent dans « other »', () => {
    expect(outils.marcheDuPays(grille, 'BE')).toBe('rest_of_western_europe');
    expect(outils.marcheDuPays(grille, 'US')).toBe('north_america');
    expect(outils.marcheDuPays(grille, 'AQ')).toBe('other');
  });
});

describe('les chiffres écrits dans la page', () => {
  const euros = (micro: number, langue: 'fr' | 'en'): string =>
    langue === 'fr' ? `${(micro / 1e6).toFixed(4).replace('.', ',')} €` : `€${(micro / 1e6).toFixed(4)}`;
  for (const [page, langue] of [
    ['site/outils/simulateur-couts-whatsapp/index.html', 'fr'],
    ['site/en/tools/whatsapp-cost-calculator/index.html', 'en'],
  ] as const) {
    it(`${page} : les prix de la France sont ceux de la grille, la ligne de crédit celui du code`, () => {
      const html = lire(page);
      const fr = grille.marches.FR!.prix;
      expect(html).toContain(euros(fr.marketing, langue));
      expect(fr.utility === fr.service && fr.authentication === fr.service).toBe(true);
      expect(html).toContain(euros(fr.service, langue));
      expect(/data-offre="option-wa.prix-mois">(\d+)</.exec(html)?.[1]).toBe(String(PRIX_OPTION_WA_HT_CENTIMES / 100));
      expect(html).toContain('<script src="/outils/simulateur-couts-whatsapp.js" defer></script>');
    });
  }
});
