/**
 * LES LANGUES DE LA CONSOLE, dans un fichier .ts PUR (sans JSX) : importable par les libs (day.ts, format.ts) ET par
 * le tsc RACINE (qui type-check tests/ sans --jsx : importer un type depuis i18n.tsx y échoue en TS6142).
 * i18n.tsx le ré-exporte pour que les composants continuent d'importer { Locale } depuis '@/lib/i18n'.
 */
import { nommerIci } from './marque';
import { BALISES, LANGUES as TOUTES, baseDe, estLangue as estUneLangue, estPartielle, langueDuPays as langueDuPaysParmiToutes, type Langue } from './partage/langues';
export { baseDe, estPartielle, type Langue };

/**
 * 🔴 PAS ENCORE proposées : cette console se publie au push, et l'API d'avant refuserait ces langues (la base aussi, avant 0391).
 * À retirer une fois l'API déployée, avec les tests qui attendent neuf langues (plan 2026-12-25-console-indonesien-arabe).
 */
const PAS_ENCORE: ReadonlySet<Langue> = new Set<Langue>(['id', 'ar']);
export const LANGUES: readonly Langue[] = TOUTES.filter((l) => !PAS_ENCORE.has(l));
export const estLangue = (v: unknown): v is Langue => estUneLangue(v) && !PAS_ENCORE.has(v);
export const langueDuPays = (pays: string | null | undefined): Langue | null => {
  const l = langueDuPaysParmiToutes(pays);
  return estLangue(l) ? l : null;
};

/** Les pages écrites dans une langue partielle (l'arabe) : les pages sans session et le tunnel du numéro. */
const PAGES_DE_L_ARRIVEE = /^\/(signup|login|forgot|reset|invite|brancher|demarrer|connecter-whatsapp)(\/|$)/;
export const pageDeLArrivee = (chemin: string | null): boolean => PAGES_DE_L_ARRIVEE.test(chemin ?? '');

/**
 * LA LANGUE DE BASE : celle dans laquelle chaque texte est écrit dans le code, `t('fr', 'en')`. 🔴 Les autres langues
 * ont l'ANGLAIS pour base : tout `locale === 'en' ? … : …` leur rend donc l'anglais, jamais le français, et leur
 * dictionnaire (`lib/langues/`) vient par-dessus.
 */
export type Locale = 'fr' | 'en';

/**
 * LA LANGUE AFFICHÉE, posée par `LocaleProvider` : pour les fonctions ordinaires (`format.ts`, `day.ts`, `meta-errors.ts`)
 * qui ne reçoivent que la base. `balise` règle les dates et les nombres, `dire` rend un texte, `ici` aussi quand la fonction
 * ne reçoit même pas la base (les phrases de l'assistant de campagne). Dans un composant : `useT()`.
 */
let affichee: { langue: Langue; traduire: Traduire | null } = { langue: 'fr', traduire: null };
export type Traduire = (fr: string, en: string) => string;
export const poserLangueAffichee = (langue: Langue, traduire: Traduire | null): void => { affichee = { langue, traduire }; };

export const balise = (locale: Locale): string => BALISES[locale === 'fr' ? 'fr' : affichee.langue === 'fr' ? 'en' : affichee.langue];
export const dire = (locale: Locale, fr: string, en: string): string => nommerIci(locale === 'fr' ? fr : affichee.traduire?.(fr, en) ?? en);
export const ici = (fr: string, en: string): string => dire(baseDe(affichee.langue), fr, en);

/** Chaque langue nommée dans SA langue : c'est ainsi qu'on la reconnaît dans une liste. */
export const NOMS_LANGUES: Readonly<Record<Langue, string>> = {
  fr: 'Français', en: 'English', es: 'Español', pt: 'Português', de: 'Deutsch', it: 'Italiano', tr: 'Türkçe',
  id: 'Indonesia', ar: 'العربية',
};

/** Clé de persistance de la langue CHOISIE (un clic, un lien `?lang=`). */
export const LOCALE_STORAGE_KEY = 'mba_locale';

/** Le pays de l'adresse IP, gardé le temps de l'onglet (`sessionStorage`) : un code à deux lettres, vide s'il est inconnu. */
export const PAYS_STORAGE_KEY = 'mba_pays';

/**
 * La langue portée par l'adresse (`?lang=en`), ou `null` (lot 18) : la page anglaise de la vitrine envoie vers
 * l'inscription et la doc avec ce paramètre, sinon le visiteur arriverait sur une console en français. L'adresse
 * l'emporte sur le choix mémorisé (le lien dit ce que le visiteur vient de choisir). Une valeur inconnue ne dit rien.
 */
export function langueDeLAdresse(recherche: string): Langue | null {
  const l = new URLSearchParams(recherche).get('lang')?.toLowerCase();
  return estLangue(l) ? l : null;
}

/**
 * LA LANGUE DU NAVIGATEUR si c'est l'une des nôtres, `null` sinon (« nl », « pl », ou rien de dit).
 * `navigator.language` est la PREMIÈRE langue de `navigator.languages`, celle que la personne a mise en tête.
 */
export function langueDuNavigateur(langue: string | null | undefined): Langue | null {
  const l = langue?.trim().toLowerCase().split('-')[0];
  return estLangue(l) ? l : null;
}

export interface SourcesDeLangue {
  recherche: string;
  memorisee: string | null;
  navigateur: string | null | undefined;
  /** `null` = pas encore demandé ; vide = demandé, inconnu. */
  pays: string | null;
}

/**
 * LA LANGUE À L'OUVERTURE, une seule règle pour ses deux lecteurs (`LocaleProvider` et `langue()` de `http.ts`, qui jette les
 * messages d'erreur depuis des fonctions ordinaires) : l'adresse (`?lang=`, qui devient le choix mémorisé), le choix
 * mémorisé, la langue du navigateur, le pays de l'IP, puis l'ANGLAIS (décision de Julien, 2026-12-22 : « quand on ne sait
 * pas, l'anglais »). Le navigateur et le pays ne sont JAMAIS mémorisés : seul un choix explicite s'impose ensuite.
 *
 * 🔴 Un navigateur en ARABE cède au pays quand celui-ci s'ouvre dans une autre de nos langues : au Maroc, en Algérie, en
 * Tunisie, une console entière en français vaut mieux qu'un tunnel en arabe suivi d'une console en anglais.
 *
 * `demanderPays` : rien n'a tranché avant le pays, et il n'a pas été demandé.
 */
export function langueInitiale(o: SourcesDeLangue): { langue: Langue; memoriser: boolean; demanderPays: boolean } {
  const choisie = estLangue(o.memorisee) ? o.memorisee : null;
  const navigateur = langueDuNavigateur(o.navigateur);
  const ferme = navigateur !== null && !estPartielle(navigateur) ? navigateur : null;
  const sue = choisie ?? ferme ?? langueDuPays(o.pays) ?? navigateur;
  const demanderPays = choisie === null && ferme === null && o.pays === null;
  const parLAdresse = langueDeLAdresse(o.recherche);
  if (parLAdresse) return { langue: parLAdresse, memoriser: true, demanderPays: false };
  return { langue: sue ?? 'en', memoriser: false, demanderPays };
}

/** Les sources lues dans la fenêtre. Un stockage refusé (navigation privée stricte) ne dit rien : la source suivante décide. */
export function sourcesDeLangue(w: Window): SourcesDeLangue {
  const lire = (stockage: 'localStorage' | 'sessionStorage', cle: string): string | null => {
    try { return w[stockage].getItem(cle); } catch { return null; }
  };
  return {
    recherche: w.location?.search ?? '',
    memorisee: lire('localStorage', LOCALE_STORAGE_KEY),
    // `window.navigator`, jamais le `navigator` global : sous Node, ce dernier dit la langue de la machine.
    navigateur: w.navigator?.language,
    pays: lire('sessionStorage', PAYS_STORAGE_KEY),
  };
}

/**
 * L'adresse sans son paramètre `lang` (chemin, autres paramètres et fragment gardés), ou `null` s'il n'y en a pas. Une
 * fois la langue de l'adresse appliquée et mémorisée, `LocaleProvider` le retire (jaune A2 de la relecture du lot 2) :
 * resté là, il contredirait une bascule ultérieure, au rechargement comme dans les messages d'erreur de `http.ts`, qui
 * lisent l'adresse avant le choix mémorisé.
 */
export function adresseSansLangue(href: string): string | null {
  const u = new URL(href);
  if (!u.searchParams.has('lang')) return null;
  u.searchParams.delete('lang');
  return `${u.pathname}${u.search}${u.hash}`;
}
