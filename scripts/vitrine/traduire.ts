// scripts/vitrine/traduire.ts
// Les pages des langues traduites, GÉNÉRÉES depuis les françaises : `npm run vitrine:langues` les réécrit toutes et dit, langue
// par langue, ce qui reste de français et les entrées qui ne servent plus ; `npm run vitrine:portugais` n'en fait qu'une.
// 🔴 Une page française retouchée se retraduit dans CHAQUE langue : le texte neuf entre dans un dictionnaire, puis on régénère.
import { pathToFileURL } from 'node:url';
import { ecrirePages, pageTraduite, type Traduction } from './anglais';
import { enteteTraduit } from './entete';
import { CLES_TRADUITES, TRADUITES, dictionnairesDe, type CleTraduite } from './langues-traduites';

/** Les pages que l'outil traduit dans une langue : toutes celles qui y ont une adresse. */
export const pagesDe = (cle: CleTraduite): readonly string[] => Object.keys(TRADUITES[cle].jumelles);

/**
 * Les mots de la recherche du centre d'aide (`data-mots`, 2026-12-17) : en français, `aide.ts` les tire du titre, du
 * chapeau ou de la réponse ; dans une langue traduite, ils se recalculent sur le texte que l'élément montre, déjà traduit, avec la
 * normalisation du filtre de `site.js` (minuscules, sans accents, mots séparés par une espace).
 */
export function motsDeRecherche(h: string): string {
  const normaliser = (t: string): string => t.replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;|&#\d+;/g, ' ').toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const ouvrant = /<(a|li|details)\b([^>]*?)\sdata-mots="[^"]*"([^>]*)>/g;
  let sortie = '';
  let curseur = 0;
  for (let m = ouvrant.exec(h); m; m = ouvrant.exec(h)) {
    const [tout, balise, avant, apres] = m as unknown as [string, string, string, string];
    const debut = m.index + tout.length;
    // La fermeture de CET élément : une carte de l'accueil de l'aide (`li`) contient la liste de ses étapes (relecture
    // du lot A, 2026-12-17) ; on compte les balises du même nom, jamais la première fermeture venue.
    const balises = new RegExp(`<${balise}\\b|</${balise}>`, 'g');
    balises.lastIndex = debut;
    let profondeur = 1;
    let fin = -1;
    for (let b = balises.exec(h); b; b = balises.exec(h)) {
      profondeur += b[0].startsWith('</') ? -1 : 1;
      if (profondeur === 0) { fin = b.index; break; }
    }
    if (fin < 0) continue;
    sortie += `${h.slice(curseur, m.index)}<${balise}${avant} data-mots="${normaliser(h.slice(debut, fin))}"${apres}>`;
    curseur = debut;
  }
  return sortie + h.slice(curseur);
}

/** La page de la langue `cle` de la page française `fr` (son adresse, `/tarifs/`), depuis son HTML. */
export function pageEnLangue<K extends CleTraduite>(cle: K, html: string, fr: string): Traduction<K> {
  const t = pageTraduite<K>(html, fr, dictionnairesDe(cle), TRADUITES[cle]);
  return { ...t, html: motsDeRecherche(t.html) };
}

/** Écrit les pages d'une langue par `pageEnLangue`, la même fonction que les tests comparent ; rend le nombre de pages réécrites. */
export function ecrireLangue(cle: CleTraduite, ecrire?: (fichier: string, html: string) => void): number {
  const entete = enteteTraduit(cle);
  for (const r of entete?.restes ?? []) console.log(`${cle} en-tête ou pied : reste en français : ${r}`);
  return ecrirePages(pagesDe(cle), dictionnairesDe(cle), TRADUITES[cle], (html, fr) => pageEnLangue(cle, html, fr), entete?.servies, ecrire);
}

function main(demandees: readonly string[]): void {
  const inconnues = demandees.filter((c) => !(c in TRADUITES));
  if (inconnues.length > 0) throw new Error(`langue inconnue : ${inconnues.join(', ')} (connues : ${CLES_TRADUITES.join(', ')})`);
  for (const cle of CLES_TRADUITES.filter((c) => demandees.length === 0 || demandees.includes(c))) ecrireLangue(cle);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
