// scripts/vitrine/fragments.ts
// Le remplacement des fragments français par leur traduction, et celui des adresses : ce que partagent les pages
// (`anglais.ts`) et l'en-tête des langues traduites (`entete.ts`). Ce fichier n'importe aucun des deux : une boucle
// d'imports en laisserait un à moitié chargé.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { versionnee } from './images';

export const ORIGINE = 'https://app.messagingme.fr';
export const SITE = fileURLToPath(new URL('../../site/', import.meta.url));

/** Une entrée d'un dictionnaire, dans la langue `K` (`en`, `pt`) : un fragment entier, ou un extrait exact. */
export type EntreeDe<K extends string> = ({ fr: string } | { contexte: string }) & { [k in K]: string };

/**
 * Une langue que l'outil produit depuis le français. Les langues autres que l'anglais gardent ses images, ses films et sa
 * bulle, et un lien vers une page française sans jumelle dans la langue mène à sa jumelle anglaise (`repli`).
 */
export interface Cible<K extends string> {
  cle: K;
  jumelles: Readonly<Record<string, string>>;
  repli?: Readonly<Record<string, string>>;
  /** `<html lang>`, `og:locale` et `inLanguage` du JSON-LD. */
  lang: string;
  locale: string;
  inLanguage: string;
  /** Ce qui a encore l'air français dans un texte de cette langue. */
  francais: RegExp;
  /** Un dernier passage sur le corps traduit, avant le contrôle des restes : la typographie de la langue. */
  finition?: (corps: string) => string;
  /** Le français que cette langue cite exprès (un écran de la console encore en français), en plus de `FRANCAIS_VOULU`. */
  voulu?: readonly string[];
}

/** Les dictionnaires d'un dossier (`anglais/`, `portugais/`), dans l'ordre de leurs noms. */
export function lireDictionnaires<K extends string>(dossier: string): EntreeDe<K>[] {
  const chemin = fileURLToPath(new URL(`${dossier}/`, import.meta.url));
  return readdirSync(chemin).filter((f) => f.endsWith('.json')).sort()
    .flatMap((f) => JSON.parse(readFileSync(chemin + f, 'utf8')) as EntreeDe<K>[]);
}

export const echapper = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const blancs = (s: string): string => s.replace(/\s+/g, ' ');
/** Le motif d'un fragment : chaque espace accepte n'importe quel blanc (un retour à la ligne du HTML). */
const motif = (fr: string): string => echapper(fr).replace(/ /g, '\\s+');

type Fragment<K extends string> = { fr: string } & EntreeDe<K>;
/**
 * Les entrées rangées pour être TROUVÉES plutôt qu'essayées une à une. Essayer chaque entrée sur chaque page prenait près de
 * quatre minutes pour le seul portugais (2026-12-29), ce qui était intenable à huit langues.
 */
interface Index<K extends string> {
  contextes: Array<{ contexte: string } & EntreeDe<K>>;
  /** Les fragments qui portent une balise, du plus long au plus court : seuls ceux-là se cherchent encore dans la page. */
  balises: Array<{ e: Fragment<K>; normalise: string; re: RegExp }>;
  /** Les autres par leur texte aux blancs près, du plus long au plus court à égalité. */
  textes: Map<string, Array<{ e: Fragment<K>; re: RegExp }>>;
  /** Tous, par leur texte exact : les attributs et les chaînes du JSON-LD. La première entrée d'un même texte gagne. */
  exacts: Map<string, Fragment<K>>;
}
const INDEX = new WeakMap<object, unknown>();
function index<K extends string>(entrees: readonly EntreeDe<K>[]): Index<K> {
  const garde = INDEX.get(entrees);
  if (garde) return garde as Index<K>;
  const i: Index<K> = { contextes: [], balises: [], textes: new Map(), exacts: new Map() };
  for (const e of entrees) if ('contexte' in e) i.contextes.push(e as { contexte: string } & EntreeDe<K>);
  const fragments = entrees.filter((e): e is Fragment<K> => 'fr' in e).sort((a, b) => b.fr.length - a.fr.length);
  for (const e of fragments) {
    if (!i.exacts.has(e.fr)) i.exacts.set(e.fr, e);
    if (/[<>]/.test(e.fr)) { i.balises.push({ e, normalise: blancs(e.fr), re: new RegExp(`(>\\s*)${motif(e.fr)}(\\s*<)`, 'g') }); continue; }
    const cle = blancs(e.fr).trim();
    const memes = i.textes.get(cle) ?? [];
    memes.push({ e, re: new RegExp(`^(\\s*)${motif(e.fr)}(\\s*)$`) });
    i.textes.set(cle, memes);
  }
  INDEX.set(entrees, i);
  return i;
}

/** Les attributs lisibles, traduits eux aussi. */
const ATTRIBUTS = /(\s(?:alt|title|aria-label|placeholder|data-copie|data-echec|content)=")([^"]*)(")/g;

/**
 * Le HTML `h` avec ses contextes puis ses fragments remplacés ; les entrées utiles entrent dans `servies`. Un fragment est un
 * nœud de texte ENTIER, un attribut lisible entier ou une chaîne entière du JSON-LD, hors `<script>`, `<style>` et commentaires.
 */
export function traduireFragments<K extends string>(html: string, entrees: readonly EntreeDe<K>[], cle: K, servies: Set<EntreeDe<K>>): string {
  const { contextes, balises, textes, exacts } = index(entrees);
  let h = html;
  // 1. Les contextes exacts, d'abord
  for (const e of contextes) {
    if (!h.includes(e.contexte)) continue;
    servies.add(e);
    h = h.split(e.contexte).join(e[cle]);
  }
  // 2. Les fragments, hors <script> (sauf le JSON-LD), <style> et commentaires
  const morceaux: string[] = [];
  h = h.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, (m) => {
    morceaux.push(m);
    return `\u0001${morceaux.length - 1}\u0001`;
  });
  const page = blancs(h);
  const poser = (e: EntreeDe<K>, avant: string, apres: string): string => {
    if (apres !== avant) servies.add(e);
    return apres;
  };
  for (const { e, normalise, re } of balises) {
    if (page.includes(normalise)) h = poser(e, h, h.replace(re, (_, a: string, b: string) => a + e[cle] + b));
  }
  h = h.replace(/>([^<>]*)(?=<)/g, (tout, texte: string) => {
    for (const { e, re } of textes.get(blancs(texte).trim()) ?? []) {
      const m = re.exec(texte);
      if (m) return poser(e, tout, `>${m[1]}${e[cle]}${m[2]}`);
    }
    return tout;
  });
  h = h.replace(ATTRIBUTS, (tout, a: string, v: string, b: string) => { const e = exacts.get(v); return e ? poser(e, tout, a + e[cle] + b) : tout; });
  return h.replace(/\u0001(\d+)\u0001/g, (_, i: string) => {
    const m = morceaux[Number(i)]!;
    if (!/type="application\/ld\+json"/.test(m)) return m;
    // Une valeur de `@type` (« Question », « Answer ») est un mot de schema.org : elle ne se traduit jamais (le portugais en
    // avait fait « Pergunta » sur 39 pages jusqu'au 2026-12-17). La balise du script n'est pas une chaîne du JSON.
    const debut = m.indexOf('>') + 1;
    return m.slice(0, debut) + m.slice(debut).replace(/("@type":\s*)?"((?:[^"\\]|\\.)*)"/g, (tout, type: string | undefined, v: string) => {
      const e = type ? undefined : exacts.get(v);
      return e ? poser(e, tout, `"${e[cle]}"`) : tout;
    });
  });
}

const enCache = <T>(f: (cle: string) => T): ((cle: string) => T) => {
  const vus = new Map<string, T>();
  return (cle) => { if (!vus.has(cle)) vus.set(cle, f(cle)); return vus.get(cle)!; };
};
const existe = enCache((fichier) => existsSync(SITE + fichier));
const versionGardee = enCache(versionnee);

/** L'adresse d'une page française dans la langue, ou sa jumelle anglaise ; `null` si elle n'a ni l'une ni l'autre. */
export function adresseTraduite(chemin: string, cible: Pick<Cible<string>, 'jumelles' | 'repli'>): string | null {
  const [, page, suite] = /^([^?#]*)([?#].*)?$/.exec(chemin)!;
  const v = cible.jumelles[page!] ?? cible.repli?.[page!];
  return v ? v + (suite ?? '') : null;
}

/** Les adresses de `h`, une page dont la française est `fr` : ses jumelles, la console en `lang=`, les images anglaises. */
export function traduireAdresses(html: string, cible: Cible<string>, fr: string): string {
  let h = html.replace(/href="(\/[^"]*)"/g, (tout, c: string) => { const v = adresseTraduite(c, cible); return v ? `href="${v}"` : tout; });
  h = h.replace(new RegExp(`${echapper(ORIGINE)}(\\/[^"\\s<]*)`, 'g'), (tout, c: string) => { const v = adresseTraduite(c, cible); return v ? ORIGINE + v : tout; });
  h = h.replace(/https:\/\/console\.messagingme\.app\/[^"\s<]*/g, (u) => (/[?&]lang=/.test(u) ? u
    : u.replace(/^([^#]*)(#.*)?$/, (_, a: string, b?: string) => `${a}${a.includes('?') ? '&' : '?'}lang=${cible.cle}${b ?? ''}`)));
  // Un chemin relatif se lit depuis la page : sous /en/, il viserait un fichier qui n'existe pas. On le rend absolu.
  const absolu = (c: string): string => {
    if (!c || /^([a-z][a-z0-9+.-]*:|\/|#|\{)/i.test(c)) return c;
    const u = new URL(c, ORIGINE + fr);
    return u.pathname + u.search + u.hash;
  };
  h = h.replace(/\s(src|href|poster|data-vertical|data-affiche-verticale)="([^"]*)"/g, (_, a: string, c: string) => ` ${a}="${absolu(c)}"`);
  h = h.replace(/\ssrcset="([^"]*)"/g, (_, v: string) => ` srcset="${v.split(',').map((p) => p.trim().replace(/^\S+/, absolu)).join(', ')}"`);
  h = h.replace(/url\((['"]?)([^)'"]+)\1\)/g, (_, q: string, c: string) => `url(${q}${absolu(c)}${q})`);
  // Une image ou un film qui a sa version anglaise (`<nom>-en.<ext>`, `<nom>-en-9x16.<ext>`, à côté de la française) la
  // prend, sans le `?v=` de la française ; les autres restent français. Un sous-dossier compte aussi (`/img/aide/<fiche>/`,
  // `/img/partage/`) : la page Inbox partagée montre les captures des fiches d'aide, qui ont leur version anglaise.
  return h.replace(/\/(films|img)\/([\w/-]+?)(-9x16)?\.(mp4|webp|png|jpg)(\?v=\w+)?(?=["')\s,])/g,
    (tout, dossier: string, nom: string, vertical: string | undefined, ext: string, version: string | undefined) => {
      const anglais = `${dossier}/${nom}-en${vertical ?? ''}.${ext}`;
      if (!existe(anglais)) return tout;
      // Une française versionnée par empreinte (`?v=<hex>`, `versionnee`) : l'anglaise garde la sienne, sinon une capture
      // refaite resterait en cache sur la page traduite. Un `?v=` en chiffres (posé à la main) tombe, comme avant.
      return version && !/^\?v=\d+$/.test(version) ? versionGardee(`/${anglais}`) : `/${anglais}`;
    });
}

/**
 * Les noms qu'une page traduite garde exprès (un prénom, un client, ce qu'une capture française montre) : le détecteur de
 * français ne les lit pas.
 */
export const FRANCAIS_VOULU: readonly string[] = ['Léa', 'Mieux Assuré', 'Ski et spa', 'Alpe d’Huez', 'Boréale'];

/** Le texte de `h`, déjà traduit, qui a encore l'air français. Les scripts et les styles n'y sont pas lus. */
export function francaisReste(h: string, cible: Pick<Cible<string>, 'francais' | 'voulu'>): string[] {
  // La ligne de retour vers messagingme.fr est réécrite par `pageAvecEntete`, dans la langue de la page : hors du contrôle.
  const nu = h.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->|<nav class="cadre retour-site"[\s\S]*?<\/nav>/g, '');
  const noms = [...FRANCAIS_VOULU, ...(cible.voulu ?? [])];
  const francais = (s: string): boolean => cible.francais.test(noms.reduce((t, nom) => t.split(nom).join(' '), s.replace(/&[a-z]+;/g, ' ')));
  const restes = new Set<string>();
  for (const [, t] of nu.matchAll(/>([^<>]+)</g)) {
    const texte = t!.replace(/\s+/g, ' ').trim();
    if (texte && francais(texte)) restes.add(texte);
  }
  // `data-progression` et `data-fin` : le compteur du tunnel, que site.js écrit (2026-12-17, resté en français en portugais).
  for (const [, v] of nu.matchAll(/\s(?:alt|title|aria-label|placeholder|content|data-progression|data-fin)="([^"]*)"/g)) {
    if (/\s/.test(v!) && francais(v!)) restes.add(v!);
  }
  return [...restes];
}
