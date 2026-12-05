import { describe, it, expect, beforeAll } from 'vitest';
import { routesDeConsole, type RouteDeConsole } from './parite/inventaire';
import { ADRESSES } from './parite/adresses';
import { OFFRES_SUPERIEURES } from './parite/offres-superieures';
import { OUTILS } from '../src/mcp/outils';
import { DROITS } from '../src/offres/offres';

/**
 * LES ROUTES BUSINESS ET ENTREPRISE (lot 1 du CSM virtuel, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-parite-criteres-et-offres.md`) : la table `tests/parite/offres-superieures.ts`
 * nomme EXACTEMENT les routes que l'inventaire trouve fermées au Pro, chacune avec ce qu'un outil devra en exposer au
 * lot 7. Avec `ADRESSES`, chaque route de console a désormais une ligne quelque part, et une seule.
 */

let routes: RouteDeConsole[] = [];
beforeAll(async () => {
  routes = await routesDeConsole();
}, 120_000);

const fermees = (): RouteDeConsole[] => routes.filter((r) => !r.ouverteAuPro);

describe('les routes Business et Entreprise : chacune nommée, pour le lot 7', () => {
  it('la garde de la garde : l’inventaire trouve des routes fermées au Pro', () => {
    expect(fermees().length).toBeGreaterThan(0);
  });

  it('🔴 chaque route fermée au Pro a son entrée', () => {
    const absentes = fermees().filter((r) => !Object.hasOwn(OFFRES_SUPERIEURES, r.cle)).map((r) => `${r.cle} (module ${r.module})`);
    expect(absentes, 'Une route Business ou Entreprise n’est nommée nulle part : ajoutez-la à tests/parite/offres-superieures.ts, '
      + 'avec ce qu’un outil devra en exposer.').toEqual([]);
  });

  it('🔴 aucune entrée morte : une route rouverte au Pro sort d’ici pour entrer dans ADRESSES', () => {
    const cles = new Set(fermees().map((r) => r.cle));
    expect(Object.keys(OFFRES_SUPERIEURES).filter((c) => !cles.has(c))).toEqual([]);
  });

  it('aucune route n’est à la fois dans les deux tables, et chaque entrée dit ce qu’il faudra exposer', () => {
    expect(Object.keys(OFFRES_SUPERIEURES).filter((c) => Object.hasOwn(ADRESSES, c))).toEqual([]);
    expect(Object.entries(OFFRES_SUPERIEURES).filter(([, r]) => 'quoi' in r && r.quoi.trim().length < 10).map(([c]) => c)).toEqual([]);
    // Une exclusion dit pourquoi aucun outil ne servira la route (livraison 7.4, l'assistant de l'agent de Meta).
    expect(Object.entries(OFFRES_SUPERIEURES).filter(([, r]) => 'exclue' in r && r.exclue.trim().length < 10).map(([c]) => c)).toEqual([]);
  });

  it('🔴 une route servie nomme des outils qui existent, chacun fermé au Pro comme elle (lot 7)', () => {
    const servies = Object.entries(OFFRES_SUPERIEURES).filter(([, r]) => 'outils' in r);
    expect(servies.length, 'la garde de la garde : la livraison 7.1 sert des routes').toBeGreaterThan(0);
    const fautes = servies.flatMap(([cle, r]) => ('outils' in r ? r.outils : []).flatMap((nom) => {
      const o = OUTILS.find((x) => x.nom === nom);
      if (!o) return [`${cle} : l’outil ${nom} n’existe pas`];
      if (o.fonction === null || DROITS.pro.fonctions.has(o.fonction)) return [`${cle} : ${nom} est ouvert au Pro, la route ne l’est pas`];
      return [];
    }));
    expect(fautes).toEqual([]);
  });
});
