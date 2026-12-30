// scripts/vitrine/anglais.ts
// La vitrine anglaise, GÉNÉRÉE depuis la française (2026-10-16, plan docs/superpowers/plans/2026-10-16-vitrine-en-anglais.md).
//
// Chaque page anglaise est sa jumelle française passée aux dictionnaires de `anglais/` : une entrée `{ fr, en }`
// remplace un fragment ENTIER (nœud de texte, attribut lisible, chaîne du JSON-LD), du plus long au plus court ; une
// entrée `{ contexte, en }` remplace un extrait exact, tel quel. Puis la langue, les adresses internes vers leur jumelle,
// la console en `lang=en`, les films et la bulle anglais, le bloc hreflang ; l'en-tête et le pied de page ne sont pas
// traduits, `pageAvecEntete` (entete.ts) les écrit. `npm run vitrine:anglais` réécrit les pages de `GENEREES` et dit ce
// qui reste de français ; `tests/vitrine-anglais.test.ts` exige que chaque page soit égale à sa génération.
//
// 🔴 Une page française retouchée se traduit ICI : le texte neuf entre dans un dictionnaire, puis on régénère. Retoucher
// la page anglaise à la main serait défait à la génération suivante, et le test le refuse.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ADRESSES_CLAUDE_FR } from './aide-pages';
import { pageAvecEntete } from './entete';
import { SITE, francaisReste, lireDictionnaires, traduireAdresses, traduireFragments, type Cible, type EntreeDe } from './fragments';
import { FICHIER_GRILLE, type GrilleVitrine } from './grille-whatsapp';
import { JUMELLES } from './jumelles-en';
import { blocHreflang } from './langues-traduites';
import type { LangueDuSite } from './prix';
import { TABLEAU_GRILLE, tableauGrille } from './tableau-grille';

export { JUMELLES };

/**
 * Les pages françaises que l'outil traduit. Les pages développeurs n'y sont pas : la jumelle de `/buildwithyourai/` (la page « Avec votre IA ») est
 * écrite à la main (lot 18), et le guide Meta reçoit ses étapes dans les deux langues de `etapes-meta.ts`.
 */
const ECRITES_A_LA_MAIN = new Set(['/buildwithyourai/', '/developpeurs/compte-meta-business/']);
/** Les pages de Solutions écrites à la main en français seulement, que l'outil traduit : les pages CRM de `hubspot-textes.ts`. */
const SOLUTIONS_A_TRADUIRE = new Set(['/solutions/deep-hubspot-integration/', '/solutions/salesforce/', '/solutions/dynamics-365/', '/solutions/klaviyo/', '/solutions/woocommerce-prestashop/']);
/**
 * Les pages de cas et leur carrefour ont leurs deux langues dans `scripts/vitrine/cas-textes.ts`, la page « Démarrer »
 * dans `tunnel-textes.ts` (npm run vitrine:cas) ;
 * le centre d'aide, dans les fiches et leur version anglaise (npm run vitrine:aide).
 */
const hors = (p: string): boolean => ECRITES_A_LA_MAIN.has(p) || p === '/demarrer/' || p.startsWith('/cas-d-usage/') || (p.startsWith('/solutions/') && !SOLUTIONS_A_TRADUIRE.has(p))
  || p.startsWith('/aide/') || ADRESSES_CLAUDE_FR.has(p);
export const GENEREES: readonly string[] = Object.keys(JUMELLES).filter((p) => !hors(p));

export type Entree = EntreeDe<'en'>;

const ENTETE = /<header class="cadre entete">[\s\S]*?<\/header>/;
const PIED = /<footer class="pied">[\s\S]*?<\/footer>/;
// Les élisions (l’, d’, qu’) et d'autres petits mots comptent aussi : « l’API WhatsApp officielle » et « Faut-il savoir
// coder ? » n'avaient ni accent ni mot de la liste, et ils sont restés en français dans trois pages anglaises jusqu'au
// 2026-12-16 (vus en écrivant le détecteur du portugais).
const FRANCAIS = /[éèêàçùôîûœ]|\b(le|la|les|des|un|une|du|au|aux|il|ce|ou|ni|ne|sur|mais|faut|vous|votre|vos|pour|avec|sans|dans|chaque|qui|est|sont|et)\b|(?<!\p{L})(?:[ldjnmst]|qu)’/iu;
export const ANGLAIS: Cible<'en'> = { cle: 'en', jumelles: JUMELLES, lang: 'en', locale: 'en_US', inLanguage: 'en-US', francais: FRANCAIS };

/** Les dictionnaires de `anglais/`, dans l'ordre de leurs noms. */
export const dictionnaires = (): Entree[] => lireDictionnaires<'en'>('anglais');

export interface Traduction<K extends LangueDuSite = 'en'> {
  html: string;
  /** Les entrées qui ont servi sur cette page (un dictionnaire n'en garde aucune morte). */
  servies: Set<EntreeDe<K>>;
  /** Le texte du corps qui a encore l'air français, les noms de `FRANCAIS_VOULU` mis à part. */
  restes: string[];
}

/** La page anglaise de la page française `fr` (son adresse, `/contact/`), depuis son HTML. */
export const pageAnglaise = (html: string, fr: string, entrees: readonly Entree[]): Traduction => pageTraduite(html, fr, entrees, ANGLAIS);

const TEXTES_DE_SITE_JS: ReadonlySet<string> = new Set(['fr', 'en', 'pt']);

/** La page de la langue `cible` de la page française `fr`, depuis son HTML. */
export function pageTraduite<K extends LangueDuSite>(html: string, fr: string, entrees: readonly EntreeDe<K>[], cible: Cible<K>): Traduction<K> {
  const en = cible.jumelles[fr];
  if (!en) throw new Error(`page sans jumelle : ${fr}`);
  const servies = new Set<EntreeDe<K>>();
  // L'en-tête et le pied ne se traduisent pas : `pageAvecEntete` les réécrit à la fin.
  const entete = html.match(ENTETE)?.[0], pied = html.match(PIED)?.[0];
  if (!entete || !pied) throw new Error(`${fr} : en-tête ou pied de page introuvable`);
  // Le tableau des prix par pays non plus : il se refait dans la langue, depuis la grille (`tableau-grille.ts`).
  const tableau = TABLEAU_GRILLE.test(html) ? tableauGrille(JSON.parse(readFileSync(FICHIER_GRILLE, 'utf8')) as GrilleVitrine, cible.cle) : '';
  let h = html.replace(ENTETE, '\u0002E\u0002').replace(PIED, '\u0002P\u0002').replace(TABLEAU_GRILLE, '\u0002T\u0002');

  h = traduireFragments(h, entrees, cible.cle, servies);

  // La langue et les adresses
  h = h.replace('<html lang="fr">', `<html lang="${cible.lang}">`);
  h = h.replace('<meta property="og:locale" content="fr_FR">', `<meta property="og:locale" content="${cible.locale}">\n<meta property="og:locale:alternate" content="fr_FR">`);
  h = traduireAdresses(h, cible, fr);
  // Une capture d'aide sans version `-en` montrerait un écran en français : la page traduite s'en passe, comme l'anglaise du
  // centre d'aide (`captureExiste`, `./aide.ts`).
  h = h.replace(/(<div class="aide-etape)("[^\n]*?)<a class="aide-capture" href="[^"]*\/etape-\d+(?:-console)?\.webp[^\n]*?<\/a>(<\/div>)/g, '$1 sans-capture$2$3');
  // La langue que le JSON-LD déclare, pour la page comme pour ses films.
  // Le JSON-LD écrit à la main est parfois compact (`"inLanguage":"fr-FR"`) : l'espace est gardé tel quel.
  h = h.replace(/"inLanguage":(\s*)"fr-FR"/g, (_, espace: string) => `"inLanguage":${espace}"${cible.inLanguage}"`);

  // hreflang, réciproque dans toutes les langues : `pageAvecEntete` y lit les jumelles des drapeaux
  h = h.replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*">\n?/g, '');
  h = h.replace(/(<link rel="canonical" href="[^"]*">)/, `$1\n${blocHreflang(fr)}`);

  // Les textes que `site.js` écrit (cookies, formulaires) : il porte ceux du français, de l'anglais et du portugais ; une langue
  // d'après a les siens dans son fichier, chargé avant lui, pour ne pas faire porter neuf langues à chaque visiteur.
  if (!TEXTES_DE_SITE_JS.has(cible.cle)) h = h.replace('<script src="/site.js"', () => `<script src="/textes/${cible.cle}.js" defer></script>\n<script src="/site.js"`);

  if (cible.finition) h = cible.finition(h);

  // Ce qui a encore l'air français dans le corps, avant d'y remettre l'en-tête et le pied
  const restes = francaisReste(h, cible);

  h = h.replace('\u0002E\u0002', () => entete).replace('\u0002P\u0002', () => pied).replace('\u0002T\u0002', () => tableau);
  return {
    html: pageAvecEntete(h, `${en.slice(1)}index.html`),
    servies,
    restes,
  };
}

function ecrireSurDisque(fichier: string, html: string): void {
  mkdirSync(dirname(fichier), { recursive: true });
  writeFileSync(fichier, html);
}

/** Écrit les pages d'une langue par `traduire`, la fonction que ses tests comparent, et dit ce qui manque : le français resté, les entrées mortes. */
export function ecrirePages<K extends LangueDuSite>(pages: readonly string[], entrees: readonly EntreeDe<K>[], cible: Cible<K>, traduire: (html: string, fr: string, entrees: readonly EntreeDe<K>[]) => Traduction<K>,
  deja: ReadonlySet<EntreeDe<K>> = new Set(), ecrire: (fichier: string, html: string) => void = ecrireSurDisque): number {
  const servies = new Set(deja);
  let reecrites = 0;
  for (const fr of pages) {
    const t = traduire(readFileSync(`${SITE}${fr.slice(1)}index.html`, 'utf8'), fr, entrees);
    const sortie = `${SITE}${cible.jumelles[fr]!.slice(1)}index.html`;
    const avant = existsSync(sortie) ? readFileSync(sortie, 'utf8') : '';
    if (t.html !== avant) { ecrire(sortie, t.html); reecrites++; }
    t.servies.forEach((e) => servies.add(e));
    for (const r of t.restes) console.log(`${cible.cle} ${fr} : reste en français : ${r}`);
  }
  for (const e of entrees.filter((x) => !servies.has(x))) console.log(`${cible.cle} : entrée qui ne sert plus : ${'fr' in e ? e.fr : e.contexte}`);
  console.log(`${cible.cle} : ${pages.length} pages générées, ${reecrites} réécrites`);
  return reecrites;
}

/** `npm run vitrine:anglais`, que son test appelle avec un `ecrire` qui n'écrit pas. */
export const ecrireAnglais = (ecrire?: (fichier: string, html: string) => void): number => ecrirePages(GENEREES, dictionnaires(), ANGLAIS, pageAnglaise, undefined, ecrire);

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) ecrireAnglais();
