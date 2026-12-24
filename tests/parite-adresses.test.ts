import { describe, it, expect, beforeAll } from 'vitest';
import { OUTILS } from '../src/mcp/outils';
import { NOMS_OUTILS_AGENCE } from '../src/mcp/outils-agence';
import { routesDeConsole, type RouteDeConsole } from './parite/inventaire';
import { ADRESSES, type Decision } from './parite/adresses';

/**
 * LA PARITÉ DES ADRESSES (lot 1 du CSM virtuel, brique B1, plan `docs/superpowers/plans/2026-11-24-csm-lot1-b1-parite.md`).
 *
 * 🔴 CE QUE CE TEST TIENT : chaque route de console ouverte au Pro a une décision dans `tests/parite/adresses.ts` (un
 * outil MCP, un geste humain ou une exclusion motivée). Une route ajoutée sans décision le rend rouge : c'est ainsi que la
 * liste de travail du lot 1 ne se rouvre pas en silence. Les inventaires du cadrage avaient chacun oublié quelque chose ;
 * celui-ci vient du registre et se mesure (`tests/parite/inventaire.ts`). Et depuis la fin du lot 1 (B10, livraison 8e),
 * aucune route n'y est plus « à faire » ni servie « en partie ».
 */

let routes: RouteDeConsole[] = [];
beforeAll(async () => {
  routes = await routesDeConsole();
}, 120_000);

const ouvertes = (): RouteDeConsole[] => routes.filter((r) => r.ouverteAuPro);
const textes = (d: Decision): string[] => ('outils' in d ? [...d.outils] : 'humain' in d ? [d.humain] : [d.exclue]);
/** Les trois formes d'une décision, et aucune autre : `aFaire` et `reste` ont quitté le type à la fin du lot 1. */
const FORMES: readonly string[] = ['outils', 'humain', 'exclue'];

describe('parité des adresses : chaque route de console ouverte au Pro a son outil MCP, ou une raison écrite', () => {
  it('la garde de la garde : l’inventaire trouve des routes ouvertes au Pro ET des routes que l’offre lui refuse', () => {
    // Sans routes refusées, la mesure de l'offre ne prouverait rien : toutes passeraient pour ouvertes, et la table
    // devrait accueillir le lot 7. Sans routes ouvertes, le test vérifierait une table vide.
    expect(ouvertes().length).toBeGreaterThan(0);
    expect(routes.some((r) => !r.ouverteAuPro)).toBe(true);
  });

  it('🔴 deux routes ouvertes au Pro ne partagent jamais une clé', () => {
    const vues = new Map<string, string>();
    const doublons: string[] = [];
    for (const r of ouvertes()) {
      const deja = vues.get(r.cle);
      if (deja !== undefined) doublons.push(`${r.cle} : ${deja} et ${r.chemin}`);
      vues.set(r.cle, r.chemin);
    }
    expect(doublons).toEqual([]);
  });

  it('🔴 chaque route ouverte au Pro a sa décision dans la table', () => {
    const sansDecision = ouvertes().filter((r) => !Object.hasOwn(ADRESSES, r.cle)).map((r) => `${r.cle} (module ${r.module})`);
    expect(sansDecision, 'Une route de console ouverte au Pro n’a pas de décision : ajoutez-la à tests/parite/adresses.ts '
      + '(l’outil MCP qui la sert, un geste humain ou une exclusion motivée, avec sa raison).').toEqual([]);
  });

  it('🔴 la table n’a aucune entrée morte, ni aucune route que l’offre refuse au Pro (lot 7)', () => {
    const cles = new Set(ouvertes().map((r) => r.cle));
    const mortes = Object.keys(ADRESSES).filter((c) => !cles.has(c));
    expect(mortes, 'Ces entrées ne désignent aucune route ouverte au Pro : route renommée, supprimée, ou réservée '
      + 'au Business et à l’Entreprise.').toEqual([]);
  });

  it('🔴 chaque outil nommé existe dans le catalogue MCP, ou parmi ceux d’une agence', () => {
    const connus = new Set<string>([...OUTILS.map((o) => o.nom), ...NOMS_OUTILS_AGENCE]);
    const inconnus = Object.entries(ADRESSES).flatMap(([cle, d]) =>
      'outils' in d ? d.outils.filter((o) => !connus.has(o)).map((o) => `${cle} : ${o}`) : []);
    expect(inconnus).toEqual([]);
  });

  it('chaque décision dit pourquoi, ou quoi : aucune liste d’outils vide, aucune raison vide', () => {
    const muettes = Object.entries(ADRESSES)
      .filter(([, d]) => ('outils' in d && d.outils.length === 0) || textes(d).some((t) => t.trim() === ''))
      .map(([cle]) => cle);
    expect(muettes).toEqual([]);
  });

  it('🔴 le lot 1 est fini : aucune route n’est à faire, ni servie en partie', () => {
    // Le type `Decision` n'a plus ni `aFaire` ni `reste` (B10, livraison 8e) : le compilateur refuse de les écrire. Ce test
    // tient ce qu'il ne voit pas, une décision passée par une conversion de type, ou faite d'une autre forme que les trois.
    const horsForme = Object.entries(ADRESSES)
      .filter(([, d]) => Object.keys(d).length !== 1 || !FORMES.includes(Object.keys(d)[0]!))
      .map(([cle, d]) => `${cle} : ${Object.keys(d).join(', ')}`);
    expect(horsForme, 'Le lot 1 du CSM virtuel est fini : une route ne se laisse plus « à faire » (aFaire), ni servie « en '
      + 'partie » (un reste). Servez-la par un outil (outils), laissez-la à la personne (humain) ou excluez-la (exclue), '
      + 'chaque fois avec sa raison ; ce que la recette d’un scénario laisse à l’éditeur s’écrit dans RESTE_A_L_EDITEUR, '
      + 'avec son graphe d’exemple (tests/parite-editeur.test.ts).').toEqual([]);
  });
});
