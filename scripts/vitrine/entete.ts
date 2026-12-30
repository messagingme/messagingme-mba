// scripts/vitrine/entete.ts
// L'en-tête et le pied de page de la vitrine, écrits UNE fois (lots 6 et 6 bis, plan
// docs/superpowers/plans/2026-10-16-cas-d-usage-solutions-depot.md, tâche 4).
//
// Les gabarits sont à côté de ce fichier (`entete.<langue>.html`, `pied.<langue>.html`) : un menu se change là, puis
// `npm run vitrine:entete` réécrit chaque page de `site/`. `tests/vitrine-entete.test.ts` exige que chaque page soit
// égale à sa génération. Ce qui varie d'une page à l'autre est calculé ici : le lien actif (`aria-current`), le groupe
// et le sous-groupe du burger qui le contiennent (ouverts), et le drapeau vers la page jumelle, lue dans son
// `<link rel="alternate">`. Une langue sans gabarit (toutes, après le portugais) reçoit l'en-tête français passé par ses
// dictionnaires : une ligne de menu neuve y est une entrée de plus, pas un gabarit à reprendre.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ENTREES } from '../../web/lib/registre-vitrine';
import { estPrivee } from './privees';
import { TEXTES_CARREFOUR } from './cas-textes';
import { TEXTES_ATTENTE, TEXTES_SECTEURS } from './secteurs-textes';
import { TEXTES_BOUTIQUES } from './boutique-textes';
import { SOLUTIONS_CRM } from './hubspot-textes';
import { ORIGINE, francaisReste, traduireAdresses, traduireFragments, type EntreeDe } from './fragments';
import { LANGUES, TRADUITES, avecHreflang, dictionnairesDe, type CleTraduite, type LangueTraduite } from './langues-traduites';
import type { LangueDuSite } from './prix';

export type Langue = 'fr' | 'en';

const ENTETE = /<header class="cadre entete">[\s\S]*?<\/header>/;
const PIED = /<footer class="pied">[\s\S]*?<\/footer>/;
/** La fin de la barre collante, et la ligne de retour qui la suit quand elle est déjà posée. */
const APRES_BARRE = /<\/header>\n<\/div>\n(?:<nav class="cadre retour-site".*\n)?/;

/**
 * La ligne « Retour sur messagingme.fr » (demande de Julien du 2026-11-06) : le site institutionnel, d'un clic. Elle
 * se pose APRÈS la barre collante (`.barre`), jamais dedans : on la voit en arrivant, et elle part dès qu'on défile.
 * La vitrine anglaise mène à la version anglaise du site institutionnel (`/en/`). Un repère `nav` : un lecteur d'écran
 * la trouve parmi les zones de la page.
 */
const RETOUR: Readonly<Partial<Record<LangueDuSite, string>>> & { fr: string } = {
  fr: '<nav class="cadre retour-site" aria-label="Site institutionnel"><a href="https://www.messagingme.fr/"><svg class="ic" aria-hidden="true"><use href="#i-arrow-left"/></svg>Retour sur messagingme.fr</a></nav>',
  en: '<nav class="cadre retour-site" aria-label="Corporate website"><a href="https://www.messagingme.fr/en/"><svg class="ic" aria-hidden="true"><use href="#i-arrow-left"/></svg>Back to messagingme.fr</a></nav>',
  pt: '<nav class="cadre retour-site" aria-label="Site institucional"><a href="https://www.messagingme.fr/en/" hreflang="en"><svg class="ic" aria-hidden="true"><use href="#i-arrow-left"/></svg>Voltar para messagingme.fr</a></nav>',
};

/** Un gabarit tel qu'il s'insère : en LF même si le dépôt l'a extrait en CRLF, sans son saut de ligne final. */
export const normaliserGabarit = (texte: string): string => texte.replace(/\r\n/g, '\n').replace(/\n$/, '');

const gabarit = (nom: string): string => normaliserGabarit(readFileSync(fileURLToPath(new URL(nom, import.meta.url)), 'utf8'));

type Morceaux = { entete: string; pied: string; retour: string };
const MENUS = { '{{secteurs}}': [liensSecteurs, 12], '{{secteurs-burger}}': [liensSecteurs, 14], '{{integrations}}': [liensIntegrations, 12], '{{integrations-burger}}': [liensIntegrations, 14] } as const;
/** Un gabarit avec ses menus générés (secteurs, intégrations), dans la langue de ses lignes. */
const avecMenus = (entete: string, langue: Langue, traduire = (lignes: string): string => lignes): string =>
  Object.entries(MENUS).reduce((h, [repere, [liens, retrait]]) => h.replace(repere, () => traduire(liens(langue, ' '.repeat(retrait)))), entete);

/** L'en-tête, le pied et la ligne de retour français passés par les dictionnaires d'une langue. */
export function morceauxTraduits<K extends CleTraduite>(cible: LangueTraduite<K>, entrees: readonly EntreeDe<K>[]): { morceaux: Morceaux; servies: Set<EntreeDe<K>>; restes: string[] } {
  const servies = new Set<EntreeDe<K>>();
  const passer = (h: string): string => traduireAdresses(traduireFragments(h, entrees, cible.cle, servies), cible, '/');
  const morceaux = {
    entete: passer(avecMenus(gabarit('entete.fr.html'), 'fr')).replace(/ data-page="([^"]*)"/g, (tout, a: string) => { const v = cible.jumelles[a] ?? cible.repli?.[a]; return v ? ` data-page="${v}"` : tout; }),
    pied: passer(gabarit('pied.fr.html')),
    // Le site institutionnel n'existe qu'en français et en anglais.
    retour: passer(RETOUR.fr).replace('href="https://www.messagingme.fr/"', 'href="https://www.messagingme.fr/en/" hreflang="en"'),
  };
  // La ligne de retour, que le contrôle des restes saute dans une page, se lit ici hors de sa balise `nav`.
  return { morceaux, servies, restes: francaisReste(morceaux.entete + morceaux.pied + morceaux.retour.replace(/<\/?nav/g, '<p'), cible) };
}

const aSonGabarit = (langue: LangueDuSite): boolean => existsSync(fileURLToPath(new URL(`entete.${langue}.html`, import.meta.url)));
/** Ce que les dictionnaires d'une langue sans gabarit ont servi dans l'en-tête et le pied ; `null` pour une langue qui a le sien. */
export const enteteTraduit = <K extends CleTraduite>(cle: K): ReturnType<typeof morceauxTraduits<K>> | null =>
  (aSonGabarit(cle) ? null : morceauxTraduits<K>(TRADUITES[cle], dictionnairesDe(cle)));

function lireMorceaux(langue: LangueDuSite): Morceaux {
  if (langue === 'fr' || langue === 'en') return { entete: avecMenus(gabarit(`entete.${langue}.html`), langue), pied: gabarit(`pied.${langue}.html`), retour: RETOUR[langue]! };
  const traduit = enteteTraduit(langue);
  if (traduit) return traduit.morceaux;
  const retour = RETOUR[langue];
  if (!retour) throw new Error(`${langue} : gabarit d'en-tête sans sa ligne de retour (RETOUR)`);
  return { entete: avecMenus(gabarit(`entete.${langue}.html`), 'fr', (l) => lignesTraduites(l, TRADUITES[langue])), pied: gabarit(`pied.${langue}.html`), retour };
}
const PRETS = new Map<LangueDuSite, Morceaux>();
const morceauxDe = (langue: LangueDuSite): Morceaux => {
  if (!PRETS.has(langue)) PRETS.set(langue, lireMorceaux(langue));
  return PRETS.get(langue)!;
};

/** La même page dans chaque langue où elle existe, la sienne comprise. */
export type Jumelles = Readonly<Partial<Record<LangueDuSite, string>>>;
/** La liste de la planète : la langue de la page est cochée, les autres mènent à sa jumelle. */
const planete = (langue: LangueDuSite, jumelles: Jumelles): string => LANGUES.flatMap((l) => (l.cle === langue
  ? [`<li><span class="langue" aria-current="true" lang="${l.hreflang}">${l.drapeau}${l.nom}<span class="coche" aria-hidden="true">✓</span></span></li>`]
  : jumelles[l.cle] ? [`<li><a class="langue" href="${jumelles[l.cle]}" hreflang="${l.hreflang}" lang="${l.hreflang}">${l.drapeau}${l.nom}</a></li>`] : [])).join('\n          ');

/**
 * La page où l'adresse d'inscription de l'en-tête est lue (`?src=site-tarifs`) : un assistant IA qui la donne sans clic, ou
 * quelqu'un qui la recopie, s'affiche « Venu de site-tarifs » dans `/ops`. Un vrai clic l'écrase (`decorer`, `site.js`).
 */
const pageLue = (adresse: string): string => `site-${adresse.replace(/(index)?\.html$/, '').split('/').filter(Boolean).join('-') || 'accueil'}`;

/** L'en-tête d'une page : `adresse` est la sienne (`/buildwithyourai/`), `jumelles` la même page dans les autres langues. */
export function enteteVitrine(langue: LangueDuSite, adresse: string, jumelles: Jumelles): string {
  return ouvrirGroupesActifs(morceauxDe(langue).entete
    .replaceAll('{{page}}', () => pageLue(adresse))
    .replaceAll('{{langues}}', () => planete(langue, jumelles))
    // Le logo et les langues de la planète ne sont jamais « la page actuelle », même quand ils y mènent.
    .replace(/<a ([^>]*?)href="([^"]+)"/g, (tout: string, attributs: string, href: string) =>
      href === adresse && !/class="(marque|langue)"/.test(attributs) ? `${tout} aria-current="page"` : tout));
}

export const piedVitrine = (langue: LangueDuSite): string => morceauxDe(langue).pied;

/**
 * Dans le burger, le groupe (Solutions, Ressources) et le sous-groupe (Fonctionnalités, Secteurs…) qui contiennent la
 * page active s'ouvrent. Les `details` s'imbriquent : la fin d'un groupe se trouve en comptant les `details` ouverts et
 * fermés depuis le sien, jamais par une recherche non gourmande, qui s'arrêterait à la fin du premier sous-groupe.
 */
export function ouvrirGroupesActifs(entete: string): string {
  const aOuvrir: number[] = [];
  for (const m of entete.matchAll(/<details class="burger-(?:sous-)?groupe"[^>]*>/g)) {
    const balises = /<details\b|<\/details>/g;
    balises.lastIndex = m.index;
    let profondeur = 0;
    let fin = entete.length;
    for (let b = balises.exec(entete); b; b = balises.exec(entete)) {
      profondeur += b[0] === '</details>' ? -1 : 1;
      if (profondeur === 0) { fin = b.index; break; }
    }
    if (entete.slice(m.index, fin).includes('aria-current="page"')) aOuvrir.push(m.index + m[0].length - 1);
  }
  return aOuvrir.reverse().reduce((html, i) => `${html.slice(0, i)} open${html.slice(i)}`, entete);
}

/** Une ligne de menu : son icône, son titre, sa phrase courte. Même forme sur le bureau et dans le burger. */
const ligne = (retrait: string, adresse: string, icone: string, titre: string, phrase: string): string =>
  `${retrait}<a href="${adresse}"><span class="menu-ic"><svg class="ic" aria-hidden="true"><use href="#${icone}"/></svg></span><span><strong>${titre}</strong><small>${phrase}</small></span></a>`;

/**
 * Solutions > Secteurs (Julien, 2026-11-18) : les secteurs EN LIGNE au registre, puis la page chapeau « SaaS et app
 * builders », en ligne ordinaire. Ses sept cas sont sortis du menu (un quatrième niveau) : sa page les liste.
 */
export function liensSecteurs(langue: Langue, retrait: string): string {
  const lignes = ENTREES.filter((e) => e.enLigne && e.nature === 'secteur').map((e) => {
    const t = e.attente ? TEXTES_ATTENTE[e.cle]?.[langue] : TEXTES_SECTEURS[e.cle]?.[langue];
    if (!t) throw new Error(`${e.cle} : secteur en ligne sans ses textes (scripts/vitrine/secteurs-textes.ts)`);
    return ligne(retrait, e[langue].adresse, t.icone, e[langue].titre, t.menu);
  });
  const c = TEXTES_CARREFOUR[langue];
  return [...lignes, ligne(retrait, c.adresse, 'i-code', c.fil, c.menu)].join('\n');
}

/** Solutions > Intégrations : les pages boutique EN LIGNE au registre (Boutiques Shopify), puis les pages CRM (`SOLUTIONS_CRM`). */
export function liensIntegrations(langue: Langue, retrait: string): string {
  const lignes = ENTREES.filter((e) => e.enLigne && e.nature === 'boutique').map((e) => {
    const t = TEXTES_BOUTIQUES[e.cle]?.[langue];
    if (!t) throw new Error(`${e.cle} : boutique en ligne sans ses textes (scripts/vitrine/boutique-textes.ts)`);
    return ligne(retrait, e[langue].adresse, t.icone, e[langue].titre, t.menu);
  });
  const crm = SOLUTIONS_CRM.map((s) => ligne(retrait, s[langue].adresse, s.icone, s[langue].titre, s[langue].menu));
  return [...lignes, ...crm].join('\n');
}

/** Des lignes de menu françaises dans une langue qui a son gabarit : l'adresse de la jumelle, le titre et la phrase de `menu`. */
function lignesTraduites(lignesFr: string, { cle, jumelles, menu }: LangueTraduite<string>): string {
  return lignesFr.replace(/<a href="([^"]+)">(.*?)<strong>[^<]*<\/strong><small>[^<]*<\/small>/g, (_, fr: string, icone: string) => {
    const adresse = jumelles[fr], t = menu?.[fr];
    if (!adresse || !t) throw new Error(`${fr} : ligne de menu sans sa version « ${cle} » (menu et jumelles de la langue)`);
    return `<a href="${adresse}">${icone}<strong>${t[0]}</strong><small>${t[1]}</small>`;
  });
}

/** L'adresse publique d'une page, depuis son chemin dans `site/` : `contact/index.html` -> `/contact/`. */
export const adressePage = (chemin: string): string =>
  chemin.endsWith('index.html') ? `/${chemin.slice(0, -'index.html'.length)}` : `/${chemin}`;

/** La langue d'une page, par son chemin dans `site/`. */
export const langueDe = (chemin: string): LangueDuSite => LANGUES.find((l) => l.cle !== 'fr' && chemin.startsWith(`${l.cle}/`))?.cle ?? 'fr';
const declaree = (html: string, hreflang: string): string | undefined =>
  html.match(new RegExp(`<link rel="alternate" hreflang="${hreflang}" href="${ORIGINE.replace(/\./g, '\\.')}(/[^"]*)"`))?.[1];

/**
 * La même page dans les autres langues, telle qu'elle les déclare dans ses `<link rel="alternate">`. Le français et l'anglais
 * sont exigés : sans eux, un drapeau partirait vers l'accueil en silence. Seule la page 404, qui n'en a pas, y renvoie.
 */
export function jumellesDe(html: string, chemin: string): Jumelles {
  if (chemin === '404.html') return { fr: '/', en: '/en/' };
  const langue = langueDe(chemin);
  return Object.fromEntries(LANGUES.filter((l) => l.cle !== langue).flatMap((l) => {
    const jumelle = declaree(html, l.hreflang);
    if (!jumelle && (l.cle === 'fr' || l.cle === 'en')) throw new Error(`${chemin} : aucune jumelle déclarée (<link rel="alternate" hreflang="${l.hreflang}">), à poser avant la génération`);
    return jumelle ? [[l.cle, jumelle]] : [];
  }));
}

/** La page avec son bloc hreflang, son en-tête et son pied de page régénérés ; `chemin` est relatif à `site/`. */
export function pageAvecEntete(brut: string, chemin: string): string {
  const html = avecHreflang(brut, adressePage(chemin));
  if (!ENTETE.test(html) || !PIED.test(html)) throw new Error(`${chemin} : en-tête ou pied de page introuvable`);
  // Sans la barre fermée juste après l'en-tête, la ligne de retour ne saurait pas où se poser : refusé, plutôt qu'une
  // page qui la perdrait en silence.
  if (!APRES_BARRE.test(html)) throw new Error(`${chemin} : la barre (<div class="barre">) ne se ferme pas juste après l'en-tête (ou la page est en CRLF)`);
  const langue = langueDe(chemin);
  return html
    .replace(ENTETE, () => enteteVitrine(langue, adressePage(chemin), jumellesDe(html, chemin)))
    .replace(APRES_BARRE, () => `</header>\n</div>\n${morceauxDe(langue).retour}\n`)
    .replace(PIED, () => piedVitrine(langue));
}

function main(): void {
  const site = fileURLToPath(new URL('../../site/', import.meta.url));
  const pages = readdirSync(site, { recursive: true, encoding: 'utf8' })
    .map((p) => p.split('\\').join('/'))
    .filter((p) => p.endsWith('.html') && !estPrivee(p));
  let reecrites = 0;
  for (const chemin of pages) {
    const avant = readFileSync(site + chemin, 'utf8');
    const apres = pageAvecEntete(avant, chemin);
    if (apres !== avant) { writeFileSync(site + chemin, apres); reecrites++; }
  }
  console.log(`${pages.length} pages lues, ${reecrites} réécrites`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
