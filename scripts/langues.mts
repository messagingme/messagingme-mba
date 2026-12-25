/**
 * LES TEXTES DE LA CONSOLE ET LEURS TRADUCTIONS (plan 2026-12-22-console-six-langues) : relève chaque texte écrit en
 * français et en anglais dans `web/`, et le compare aux dictionnaires `web/lib/langues/<langue>.json`.
 *
 *   npm run console:langues                              ce qui manque et ce qui ne sert plus, par langue
 *   npm run console:langues -- --manquants es            les textes à traduire, en JSON (clé -> français)
 *   npm run console:langues -- --manquants es <chemin…>  les mêmes, pour ces fichiers ou dossiers seulement
 *   npm run console:langues -- --verser es <fichier>     ajoute des traductions (clé -> texte), retire les entrées mortes ;
 *                                                       plusieurs langues d'un coup : --verser es <f1> pt <f2>
 *
 * Un texte sans traduction n'est PAS une erreur : il s'affiche en anglais (`web/lib/dictionnaire.ts`).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { releverTextes } from './langues/relever';

const RACINE = resolve(import.meta.dirname, '..');
/** L'arabe n'y est que pour l'inscription et le tunnel du numéro (`estPartielle`) : ses manques ailleurs sont voulus. */
const NEUVES = ['es', 'pt', 'de', 'it', 'tr', 'id', 'ar'] as const;
const chemin = (l: string): string => join(RACINE, 'web', 'lib', 'langues', `${l}.json`);
const lire = (f: string): Record<string, string> => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as Record<string, string> : {});

const [geste, langue, ...reste] = process.argv.slice(2);
const tous = releverTextes(join(RACINE, 'web'));

if (geste === '--manquants') {
  const dico = lire(chemin(langue!));
  const choisis = reste.length === 0 ? tous : new Map([...tous].filter(([, x]) => x.fichiers.some((f) => reste.some((r) => f === r || f.startsWith(`${r}/`)))));
  process.stdout.write(`${JSON.stringify(Object.fromEntries([...choisis].filter(([k]) => dico[k] === undefined).map(([k, x]) => [k, x.fr])), null, 1)}\n`);
} else if (geste === '--verser') {
  for (const [l, fichier] of [[langue!, reste[0]!], ...Array.from({ length: Math.floor((reste.length - 1) / 2) }, (_, i) => [reste[2 * i + 1]!, reste[2 * i + 2]!])] as Array<[string, string]>) {
    const dico = { ...lire(chemin(l)), ...lire(resolve(fichier)) };
    const range = Object.fromEntries(Object.keys(dico).filter((k) => tous.has(k)).sort().map((k) => [k, dico[k]!]));
    writeFileSync(chemin(l), `${JSON.stringify(range, null, 1)}\n`);
    console.log(`${l} : ${Object.keys(range).length} textes, ${Object.keys(dico).length - Object.keys(range).length} entrées mortes retirées`);
  }
} else {
  console.log(`${tous.size} textes dans la console`);
  for (const l of NEUVES) {
    const dico = lire(chemin(l));
    const manquants = [...tous.keys()].filter((k) => dico[k] === undefined).length;
    console.log(`${l} : ${manquants} sans traduction (affichés en anglais), ${Object.keys(dico).filter((k) => !tous.has(k)).length} qui ne servent plus`);
  }
}
