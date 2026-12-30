// scripts/vitrine/portugais.ts
// Le pilote portugais du Brésil (2026-12-16, plan docs/superpowers/plans/2026-12-16-vitrine-portugais.md) : dix pages
// GÉNÉRÉES depuis leur jumelle française, comme la vitrine anglaise (`anglais.ts`, dont il reprend la mécanique).
//
// Chaque entrée de `portugais/` est `{ fr, pt }` (un fragment entier) ou `{ contexte, pt }` (un extrait exact). Une page
// portugaise garde les images, les films et la bulle de la vitrine anglaise, ouvre la console en portugais (`?lang=pt`,
// 2026-12-22), et un lien vers une page française sans jumelle portugaise mène à sa jumelle anglaise.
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
 * élisions (l’, d’, qu’), plus les mots d'un bouton ou d'une étape, sans accent ni petit mot, qu'il laissait passer
 * (« Installez », « Voir », vus sur le tunnel le 2026-12-30). Les bornes de mot sont celles de l'Unicode : avec `\b`, « está » contiendrait « est ».
 */
export const FRANCAIS_PT = /[èùîûœë]|(?<!\p{L})(?:le|les|des|un|une|du|au|aux|il|ce|ni|ne|sur|faut|vous|votre|vos|pour|avec|sans|dans|chaque|qui|est|sont|et|voir|savoir|fermer|installez|choisissez|collez|ajoutez|reliez|utilitaire|relance|rappel|connexion)(?!\p{L})|(?<!\p{L})(?:[ldjnmst]|qu)’/iu;

/**
 * La typographie portugaise sur le texte resté entre deux balises (2026-12-17) : une phrase coupée par un lien ou un gras
 * laisse entre ses morceaux l'espace insécable française d'avant « : » ou les guillemets « », qu'aucune entrée ne porte.
 * Les scripts (dont le JSON-LD) et les attributs n'y passent pas.
 */
export const typographiePt = (h: string): string => h.replace(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)|>([^<]*)</g,
  (_, bloc: string | undefined, t: string | undefined) => (bloc !== undefined ? bloc : `>${t!
    .replace(/(?:&nbsp;|\u00a0|\u202f)([:;?!])/g, '$1')
    .replace(/«(?:&nbsp;|\u00a0|\u202f| )?/g, '“')
    .replace(/(?:&nbsp;|\u00a0|\u202f| )?»/g, '”')}<`));

/**
 * Les mots de la recherche du centre d'aide (`data-mots`, 2026-12-17) : en français, `aide.ts` les tire du titre, du
 * chapeau ou de la réponse ; en portugais, ils se recalculent sur le texte que l'élément montre, déjà traduit, avec la
 * normalisation du filtre de `site.js` (minuscules, sans accents, mots séparés par une espace).
 */
export function motsPt(h: string): string {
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

/**
 * Le français que l'aide portugaise cite EXPRÈS, entre guillemets (2026-12-17) : des écrans de la console encore en
 * français (l'assistant de campagne), les messages Shopify que l'application écrit en français, les champs Calendly que le
 * produit remplit en français. L'aide anglaise les cite de même. Avec leurs guillemets, pour ne rien masquer d'autre.
 */
export const FRANCAIS_CITE_PT: readonly string[] = [
  '“Ignorer et terminer la configuration”', '“Le répondeur automatique prend la main”', '“Partir d’un message enregistré”',
  '“Au fil de l’eau”', '“Quand?”', '“Maintenant”', '“Lancer la campagne”', '“Plus tard”', '“Créer sans envoyer”',
  '“Créer et programmer”', '“Revenir à un message simple”', '“Quel répondeur?”', '“Répondez STOP pour ne plus recevoir ces messages”',
  '“Vous avez une question?”', '“à vous”', '“Bonjour à vous”', '“Je lance le test.”', '“Date du RDV (Calendly)”',
  '“RDV pris (Calendly)”', '“Pièce reçue le …”',
];

export const PORTUGAIS: Cible<'pt'> = {
  cle: 'pt', jumelles: JUMELLES_PT, repli: JUMELLES, lang: 'pt-BR', locale: 'pt_BR', inLanguage: 'pt-BR', francais: FRANCAIS_PT,
  finition: (h) => motsPt(typographiePt(h)),
  voulu: FRANCAIS_CITE_PT,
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
