// scripts/vitrine/langues-traduites.ts
// Le REGISTRE des langues du site (2026-12-29, plan docs/superpowers/plans/2026-12-29-vitrine-neuf-langues.md).
//
// Ajouter une langue : `LANGUES_DU_SITE` (prix.ts) la nomme, et la compilation échoue alors partout où elle manque, d'abord
// ici. Sa configuration est un fichier (`portugais.ts` en est le modèle), ses dictionnaires un dossier. Elle n'a pas besoin de
// gabarit d'en-tête : sans `entete.<cle>.html`, l'en-tête français passe par ses dictionnaires (`entete.ts`).
import { ORIGINE, lireDictionnaires, type Cible, type EntreeDe } from './fragments';
import { JUMELLES } from './jumelles-en';
import { ALLEMAND } from './allemand';
import { ITALIEN } from './italien';
import { INDONESIEN } from './indonesien';
import { ESPAGNOL } from './espagnol';
import { PORTUGAIS } from './portugais';
import type { LangueDuSite } from './prix';

/** Les langues dont toutes les pages se génèrent depuis les françaises ; l'anglais a aussi des pages écrites à la main. */
export type CleTraduite = Exclude<LangueDuSite, 'fr' | 'en'>;

export interface LangueTraduite<K extends string> extends Cible<K> {
  /** Son nom dans sa langue, et son drapeau, pour la planète. */
  nom: string;
  drapeau: string;
  /** Sa balise dans `hreflang`, dont les deux premières lettres sont sa clé (`site.js` en fait le cookie du choix). */
  hreflang: string;
  /** Le dossier de ses dictionnaires, à côté de ce fichier. */
  dictionnaires: string;
  /** Les lignes générées du menu, par adresse française : seulement pour une langue qui a son gabarit d'en-tête. */
  menu?: Readonly<Record<string, readonly [string, string]>>;
}

export const TRADUITES: { readonly [K in CleTraduite]: LangueTraduite<K> } = { pt: PORTUGAIS, es: ESPAGNOL, de: ALLEMAND, it: ITALIEN, id: INDONESIEN };
export const CLES_TRADUITES = Object.keys(TRADUITES) as CleTraduite[];

const symbole = (id: string): string => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
/** Les langues du site dans l'ordre de la planète et du bloc `hreflang`. */
export const LANGUES: ReadonlyArray<{ cle: LangueDuSite; nom: string; hreflang: string; drapeau: string }> = [
  { cle: 'fr', nom: 'Français', hreflang: 'fr', drapeau: symbole('drapeau-fr') },
  { cle: 'en', nom: 'English', hreflang: 'en', drapeau: symbole('drapeau-uk') },
  ...CLES_TRADUITES.map((cle) => TRADUITES[cle]),
];

/** L'adresse, dans une langue, de la page française `fr` ; `undefined` si elle n'y est pas traduite. */
export const jumelleEn = (langue: LangueDuSite, fr: string): string | undefined =>
  (langue === 'fr' ? fr : langue === 'en' ? JUMELLES[fr] : TRADUITES[langue].jumelles[fr]);

/** Le bloc hreflang d'une page et de ses jumelles : toutes ses langues, réciproque, le français par défaut. */
export function blocHreflang(fr: string): string {
  return [...LANGUES.map((l) => [l.hreflang, jumelleEn(l.cle, fr)] as const), ['x-default', fr] as const].filter(([, a]) => a !== undefined)
    .map(([l, a]) => `<link rel="alternate" hreflang="${l}" href="${ORIGINE}${a}">`).join('\n');
}

const ALTERNES = /(?:<link rel="alternate" hreflang="[^"]*" href="[^"]*">\n)+/;
const FRANCAISE = new Map(LANGUES.flatMap(({ cle }) => Object.keys(JUMELLES).flatMap((fr) => { const a = jumelleEn(cle, fr); return a ? [[a, fr] as const] : []; })));
/**
 * La page `adresse` avec le bloc hreflang du registre : une langue ouverte se déclare ainsi d'elle-même sur les pages écrites à
 * la main, françaises d'abord. Une page hors du registre (la 404) garde le sien.
 */
export function avecHreflang(html: string, adresse: string): string {
  const fr = FRANCAISE.get(adresse);
  return fr === undefined ? html : html.replace(ALTERNES, () => `${blocHreflang(fr)}\n`);
}

const LUS = new Map<CleTraduite, readonly EntreeDe<CleTraduite>[]>();
/** Les entrées d'une langue, lues une fois : l'en-tête et les pages partagent le même tableau, donc le même index. */
export function dictionnairesDe<K extends CleTraduite>(cle: K): readonly EntreeDe<K>[] {
  if (!LUS.has(cle)) LUS.set(cle, lireDictionnaires(TRADUITES[cle].dictionnaires));
  return LUS.get(cle) as readonly EntreeDe<K>[];
}
