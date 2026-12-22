/**
 * LES LANGUES DE LA CONSOLE, dans un fichier .ts PUR (sans JSX) : importable par les libs (day.ts, format.ts) ET par
 * le tsc RACINE (qui type-check tests/ sans --jsx : importer un type depuis i18n.tsx y échoue en TS6142).
 * i18n.tsx le ré-exporte pour que les composants continuent d'importer { Locale } depuis '@/lib/i18n'.
 */
export const LANGUES = ['fr', 'en', 'es', 'pt', 'de', 'it', 'tr'] as const;

/** Une langue que la console propose (plan 2026-12-22-console-six-langues). `pt` est le portugais du Brésil. */
export type Langue = (typeof LANGUES)[number];

/**
 * LA LANGUE DE BASE : celle dans laquelle chaque texte est écrit dans le code, `t('fr', 'en')`. 🔴 Les autres langues
 * ont l'ANGLAIS pour base : tout `locale === 'en' ? … : …` leur rend donc l'anglais, jamais le français, et leur
 * dictionnaire (`lib/langues/`) vient par-dessus.
 */
export type Locale = 'fr' | 'en';
export const baseDe = (l: Langue): Locale => (l === 'fr' ? 'fr' : 'en');

/**
 * LA LANGUE AFFICHÉE, posée par `LocaleProvider` : pour les fonctions ordinaires (`format.ts`, `day.ts`, `meta-errors.ts`)
 * qui ne reçoivent que la base. `balise` règle les dates et les nombres, `dire` rend un texte, `ici` aussi quand la fonction
 * ne reçoit même pas la base (les phrases de l'assistant de campagne). Dans un composant : `useT()`.
 */
let affichee: { langue: Langue; traduire: Traduire | null } = { langue: 'fr', traduire: null };
export type Traduire = (fr: string, en: string) => string;
export const poserLangueAffichee = (langue: Langue, traduire: Traduire | null): void => { affichee = { langue, traduire }; };

const BALISES: Readonly<Record<Langue, string>> = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', pt: 'pt-BR', de: 'de-DE', it: 'it-IT', tr: 'tr-TR' };
export const balise = (locale: Locale): string => BALISES[locale === 'fr' ? 'fr' : affichee.langue === 'fr' ? 'en' : affichee.langue];
export const dire = (locale: Locale, fr: string, en: string): string => (locale === 'fr' ? fr : affichee.traduire?.(fr, en) ?? en);
export const ici = (fr: string, en: string): string => dire(baseDe(affichee.langue), fr, en);

/** Chaque langue nommée dans SA langue : c'est ainsi qu'on la reconnaît dans une liste. */
export const NOMS_LANGUES: Readonly<Record<Langue, string>> = {
  fr: 'Français', en: 'English', es: 'Español', pt: 'Português', de: 'Deutsch', it: 'Italiano', tr: 'Türkçe',
};

const estLangue = (l: string | null | undefined): l is Langue => (LANGUES as readonly string[]).includes(l ?? '');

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
 * LA LANGUE DU NAVIGATEUR si c'est l'une des nôtres, `null` sinon (« nl », « ar », ou rien de dit).
 * `navigator.language` est la PREMIÈRE langue de `navigator.languages`, celle que la personne a mise en tête.
 */
export function langueDuNavigateur(langue: string | null | undefined): Langue | null {
  const l = langue?.trim().toLowerCase().split('-')[0];
  return estLangue(l) ? l : null;
}

/**
 * LA LANGUE D'UN PAYS (code ISO à deux lettres), pour un navigateur qui ne parle aucune des nôtres. Un pays à plusieurs
 * langues dont le choix se discute (Suisse, Belgique, Canada) n'y est pas : il ouvre en anglais, comme tout pays absent.
 */
const PAYS: Readonly<Record<Exclude<Langue, 'en'>, string>> = {
  fr: 'FR MC LU RE GP MQ GF YT NC PF PM WF BL MF MA DZ TN SN CI ML BF NE TG BJ GA CG CD GN MG CM CF TD DJ KM HT',
  es: 'ES AD MX AR CO CL PE VE EC GT CU BO DO HN PY SV NI CR PA UY PR GQ',
  pt: 'BR PT AO MZ CV GW ST TL',
  de: 'DE AT LI',
  it: 'IT SM VA',
  tr: 'TR',
};
export function langueDuPays(pays: string | null | undefined): Langue | null {
  const p = pays?.trim().toUpperCase();
  if (!p || p.length !== 2) return null;
  return (Object.keys(PAYS) as Array<keyof typeof PAYS>).find((l) => PAYS[l].split(' ').includes(p)) ?? null;
}

export interface SourcesDeLangue {
  chemin?: string;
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
 * `demanderPays` : rien n'a tranché avant le pays, et il n'a pas été demandé.
 */
export function langueInitiale(o: SourcesDeLangue): { langue: Langue; memoriser: boolean; demanderPays: boolean } {
  const choisie = estLangue(o.memorisee) ? o.memorisee : null;
  const sue = choisie ?? langueDuNavigateur(o.navigateur) ?? langueDuPays(o.pays);
  const demanderPays = sue === null && o.pays === null;
  const parLAdresse = langueDeLAdresse(o.recherche);
  // Le lien de l'e-mail de confirmation dit `en` pour toute langue autre que le français (le serveur n'en connaît que deux
  // jusqu'au lot 3) : « pas en français », donc une personne inscrite en espagnol y garde l'espagnol.
  const vague = parLAdresse === 'en' && o.chemin?.startsWith('/signup/confirm') === true && sue !== 'fr';
  if (parLAdresse && !vague) return { langue: parLAdresse, memoriser: true, demanderPays: false };
  return { langue: sue ?? 'en', memoriser: false, demanderPays };
}

/** Les sources lues dans la fenêtre. Un stockage refusé (navigation privée stricte) ne dit rien : la source suivante décide. */
export function sourcesDeLangue(w: Window): SourcesDeLangue {
  const lire = (stockage: 'localStorage' | 'sessionStorage', cle: string): string | null => {
    try { return w[stockage].getItem(cle); } catch { return null; }
  };
  return {
    chemin: w.location?.pathname ?? '',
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
