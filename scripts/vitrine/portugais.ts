// scripts/vitrine/portugais.ts
// Le pilote portugais du Brésil (2026-12-16, plan docs/superpowers/plans/2026-12-16-vitrine-portugais.md) : dix pages
// GÉNÉRÉES depuis leur jumelle française, comme la vitrine anglaise (`anglais.ts`, dont il reprend la mécanique).
//
// Chaque entrée de `portugais/` est `{ fr, pt }` (un fragment entier) ou `{ contexte, pt }` (un extrait exact). Une page
// portugaise garde les images, les films et la bulle de la vitrine anglaise (la console qu'elle montre est en anglais),
// ouvre la console en anglais, et un lien vers une page française sans jumelle portugaise mène à sa jumelle anglaise.
// `npm run vitrine:portugais` réécrit les pages et dit ce qui reste de français ; `tests/vitrine-portugais.test.ts`
// exige que chaque page soit égale à sa génération.
//
// 🔴 Une page française retouchée se retraduit ICI aussi : le texte neuf entre dans un dictionnaire, puis on régénère.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JUMELLES, pageTraduite, type Cible, type EntreeDe, type Traduction } from './anglais';
import { JUMELLES_PT } from './jumelles-pt';

export { JUMELLES_PT };
export type EntreePt = EntreeDe<'pt'>;

const SITE = fileURLToPath(new URL('../../site/', import.meta.url));

/**
 * Ce qui a encore l'air français dans un texte portugais. Pas d'accents communs aux deux langues (é, ê, à, ç, ô), pas
 * de « la » (« usá-la »), mais les lettres que le portugais n'a pas, les petits mots que le français seul emploie et ses
 * élisions (l’, d’, qu’). Les bornes de mot sont celles de l'Unicode : avec `\b`, « está » contiendrait « est ».
 */
export const FRANCAIS_PT = /[èùîûœë]|(?<!\p{L})(?:le|les|des|un|une|du|au|aux|il|ce|ni|ne|sur|faut|vous|votre|vos|pour|avec|sans|dans|chaque|qui|est|sont|et)(?!\p{L})|(?<!\p{L})(?:[ldjnmst]|qu)’/iu;

export const PORTUGAIS: Cible<'pt'> = {
  cle: 'pt', jumelles: JUMELLES_PT, repli: JUMELLES, lang: 'pt-BR', locale: 'pt_BR', inLanguage: 'pt-BR', francais: FRANCAIS_PT,
};

/** Les pages que l'outil traduit en portugais : toutes celles du pilote. */
export const GENEREES_PT: readonly string[] = Object.keys(JUMELLES_PT);

/** Les dictionnaires de `portugais/`, dans l'ordre de leurs noms. */
export function dictionnairesPt(): EntreePt[] {
  const dossier = fileURLToPath(new URL('portugais/', import.meta.url));
  return readdirSync(dossier).filter((f) => f.endsWith('.json')).sort()
    .flatMap((f) => JSON.parse(readFileSync(dossier + f, 'utf8')) as EntreePt[]);
}

/** La page portugaise de la page française `fr` (son adresse, `/tarifs/`), depuis son HTML. */
export const pagePortugaise = (html: string, fr: string, entrees: readonly EntreePt[]): Traduction<'pt'> =>
  pageTraduite(html, fr, entrees, PORTUGAIS);

function main(): void {
  const entrees = dictionnairesPt();
  const servies = new Set<EntreePt>();
  let reecrites = 0;
  for (const fr of GENEREES_PT) {
    const t = pagePortugaise(readFileSync(`${SITE}${fr.slice(1)}index.html`, 'utf8'), fr, entrees);
    const sortie = `${SITE}${JUMELLES_PT[fr]!.slice(1)}index.html`;
    let avant = '';
    try { avant = readFileSync(sortie, 'utf8'); } catch { /* page neuve */ }
    if (t.html !== avant) { mkdirSync(dirname(sortie), { recursive: true }); writeFileSync(sortie, t.html); reecrites++; }
    t.servies.forEach((e) => servies.add(e));
    for (const r of t.restes) console.log(`${fr} : reste en français : ${r}`);
  }
  for (const e of entrees.filter((x) => !servies.has(x))) console.log(`entrée qui ne sert plus : ${'fr' in e ? e.fr : e.contexte}`);
  console.log(`${GENEREES_PT.length} pages générées, ${reecrites} réécrites`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
