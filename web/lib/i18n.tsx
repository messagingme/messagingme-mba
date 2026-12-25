'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

/**
 * i18n léger, sans dépendance : chaque chaîne porte son français et son anglais AU POINT D'APPEL via
 * `t('texte FR', 'EN text')`. Les autres langues (es, pt, de, it, tr, id, ar) ont un dictionnaire dans `lib/langues/`, cherché
 * par le texte anglais et chargé seulement quand la langue est choisie ; un texte absent s'affiche en ANGLAIS
 * (`lib/dictionnaire.ts`). Rien à faire donc en ajoutant un texte : `npm run console:langues` dit ce qui reste à traduire.
 *
 * Usage dans un composant :  const t = useT();  ...  {t('Bonjour', 'Hello')}
 * `useLocale().locale` est la BASE (`fr` ou `en`), pour les dates et les textes à deux langues ; `langue` est la vraie.
 * La langue à l'ouverture suit `langueInitiale` (`lib/locale.ts`), la même règle que les messages d'erreur de `http.ts`.
 */
import {
  LOCALE_STORAGE_KEY, PAYS_STORAGE_KEY, adresseSansLangue, baseDe, estPartielle, langueInitiale, pageDeLArrivee, poserLangueAffichee, sourcesDeLangue,
  type Langue, type Locale, type Traduire,
} from './locale';
import { creerTraducteur, type Dictionnaire } from './dictionnaire';
import { nommer } from './marque';
import { sensDe } from './partage/langues';
import { useMarque } from './marque-contexte';
export type { Langue, Locale } from './locale';

/** Un fichier par langue, chacun dans son propre morceau : une console en français ou en anglais n'en charge aucun. */
const DICTIONNAIRES: Record<Exclude<Langue, 'fr' | 'en'>, () => Promise<{ default: Dictionnaire }>> = {
  es: () => import('./langues/es.json'),
  pt: () => import('./langues/pt.json'),
  de: () => import('./langues/de.json'),
  it: () => import('./langues/it.json'),
  tr: () => import('./langues/tr.json'),
  id: () => import('./langues/id.json'),
  ar: () => import('./langues/ar.json'),
};

interface Etat { langue: Langue; traduire: Traduire | null }
interface LocaleCtx {
  langue: Langue;
  locale: Locale;
  setLangue: (l: Langue) => void;
  traduire: Traduire | null;
  /** Le dictionnaire chargé, même là où une langue partielle s'écrit en anglais : `ZoneLangue` le remet. */
  dictionnaire: Traduire | null;
}
const Ctx = createContext<LocaleCtx>({ langue: 'fr', locale: 'fr', setLangue: () => {}, traduire: null, dictionnaire: null });

export function LocaleProvider({ children }: { children: ReactNode }) {
  // Défaut 'fr' au 1er rendu (identique serveur/client -> pas de mismatch d'hydratation). La langue retenue est
  // appliquée APRÈS le montage (effet client), au prix d'un bref flash du français pour une console dans une autre langue.
  const [etat, setEtat] = useState<Etat>({ langue: 'fr', traduire: null });
  const chemin = usePathname();
  const derniere = useRef(0);

  /** Une langue à dictionnaire s'affiche une fois celui-ci arrivé (un seul changement à l'écran) ; en échec, en anglais. */
  const appliquer = useCallback((langue: Langue) => {
    const tour = ++derniere.current;
    const poser = (dico: Dictionnaire | null): void => {
      if (tour !== derniere.current) return; // une autre langue a été choisie entre-temps
      setEtat({ langue, traduire: dico ? creerTraducteur(dico) : null });
    };
    if (langue === 'fr' || langue === 'en') poser(null);
    else void DICTIONNAIRES[langue]().then((m) => poser(m.default), () => poser(null));
  }, []);

  useEffect(() => {
    const { langue, memoriser, demanderPays } = langueInitiale(sourcesDeLangue(window));
    appliquer(langue);
    // Un lien `?lang=` devient le choix mémorisé ; le navigateur et le pays, jamais. Mémorisé, le paramètre a servi et
    // quitte l'adresse (jaune A2 de la relecture du lot 2) : resté, il contredirait une bascule ultérieure. S'il n'a pas
    // pu être mémorisé (stockage bloqué), il reste : c'est alors le seul porteur de la langue au rechargement.
    // Un `?lang=` écarté (`langueInitiale`) la quitte aussi, sans rien mémoriser.
    try {
      if (memoriser) window.localStorage.setItem(LOCALE_STORAGE_KEY, langue);
      const sans = adresseSansLangue(window.location.href);
      if (sans !== null) window.history.replaceState(null, '', sans);
    } catch { /* non bloquant */ }
    if (!demanderPays) return;
    // Le navigateur ne parle aucune des nôtres : le pays de l'IP départage (`app/pays/route.ts`). Sans réponse, l'anglais reste.
    const tour = derniere.current;
    void fetch('/pays').then((r) => r.json()).then((corps: unknown) => {
      const pays = (corps as { pays?: unknown } | null)?.pays;
      try { window.sessionStorage.setItem(PAYS_STORAGE_KEY, typeof pays === 'string' ? pays : ''); } catch { /* non bloquant */ }
      const trouvee = langueInitiale({ ...sourcesDeLangue(window), pays: typeof pays === 'string' ? pays : '' }).langue;
      if (tour === derniere.current) appliquer(trouvee); // jamais par-dessus un clic
    }).catch(() => { /* l'anglais reste */ });
  }, [appliquer]);

  const setLangue = useCallback((l: Langue) => {
    try { window.localStorage.setItem(LOCALE_STORAGE_KEY, l); } catch { /* non bloquant */ }
    appliquer(l);
  }, [appliquer]);

  // Une langue partielle ne s'affiche que sur les pages de l'arrivée ; ailleurs, l'anglais, `langue` restant celle choisie.
  const affichee: Langue = estPartielle(etat.langue) && !pageDeLArrivee(chemin) ? 'en' : etat.langue;
  const traduire = affichee === etat.langue ? etat.traduire : null;
  // Au rendu et non dans un effet : les fonctions ordinaires (`dire`, `balise`) sont appelées par les enfants DE CE rendu.
  if (typeof window !== 'undefined') poserLangueAffichee(affichee, traduire);
  useEffect(() => {
    // <html lang> suit (le layout SSR pose lang="fr") : sans ça, une console en espagnol se déclarerait française.
    document.documentElement.lang = affichee === 'pt' ? 'pt-BR' : affichee;
  }, [affichee]);

  const valeur = useMemo<LocaleCtx>(() => ({
    langue: etat.langue, locale: baseDe(etat.langue), setLangue, traduire, dictionnaire: etat.traduire,
  }), [etat, setLangue, traduire]);
  return <Ctx.Provider value={valeur}>{children}</Ctx.Provider>;
}

/**
 * Une langue IMPOSÉE, sans mémoire ni effet : pour rendre une page hors du navigateur (la doc en Markdown, lot 17,
 * `lib/doc-md.test.ts`). L'écran ne s'en sert jamais : il passe par `LocaleProvider`.
 */
export function LocaleFixe({ locale, children }: { locale: Locale; children?: ReactNode }) {
  return <Ctx.Provider value={{ langue: locale, locale, setLangue: () => {}, traduire: null, dictionnaire: null }}>{children}</Ctx.Provider>;
}

/**
 * LE CONTENU D'UNE PAGE, dans la langue de la personne et dans SON SENS DE LECTURE. Seul l'arabe y change quelque chose : la
 * coquille (menu, entête) reste en anglais et de gauche à droite, le contenu des pages de l'arrivée passe en arabe, de droite
 * à gauche. `partout` : la fenêtre de bienvenue, qui s'ouvre sur l'Accueil. 🔴 Le `div` est toujours là (`contents`, sans
 * effet sur la mise en page) : l'ajouter au changement de langue remonterait la page et perdrait la saisie.
 */
export function ZoneLangue({ partout = false, children }: { partout?: boolean; children?: ReactNode }) {
  const ctx = useContext(Ctx);
  const chemin = usePathname();
  const active = estPartielle(ctx.langue) && (partout || pageDeLArrivee(chemin));
  const valeur = useMemo(() => (active ? { ...ctx, traduire: ctx.dictionnaire } : ctx), [active, ctx]);
  return <Ctx.Provider value={valeur}><div className="contents" {...(active ? { dir: sensDe(ctx.langue), lang: ctx.langue } : {})}>{children}</div></Ctx.Provider>;
}

/** La coquille autour de cette zone : en anglais pour une langue partielle, même sur une page de l'arrivée. */
export function HorsZoneLangue({ children }: { children?: ReactNode }) {
  const ctx = useContext(Ctx);
  const valeur = useMemo(() => (estPartielle(ctx.langue) ? { ...ctx, traduire: null } : ctx), [ctx]);
  return <Ctx.Provider value={valeur}>{children}</Ctx.Provider>;
}

export function useLocale(): LocaleCtx {
  return useContext(Ctx);
}

/** Retourne `t(fr, en?)` -> la chaîne dans la langue courante (repli FR si l'anglais n'est pas fourni). */
export function useT(): (fr: string, en?: string) => string {
  return useTraduction(useMarque().nom); // chez une agence, notre nom devient le sien dans TOUS les textes, ici et nulle part ailleurs
}

/**
 * Un texte qui cite l'écran d'un AUTRE (la fenêtre de Meta, un workflow HubSpot) : notre application y porte notre nom, même
 * pour le client d'une agence. Remplacé, il enverrait chercher un libellé qui n'existe pas.
 */
export const useTEcranTiers = (): ((fr: string, en?: string) => string) => useTraduction(null);

function useTraduction(nom: string | null): (fr: string, en?: string) => string {
  const { locale, traduire } = useContext(Ctx);
  return useCallback((fr: string, en?: string) => {
    if (locale === 'fr' || en === undefined) return nommer(fr, nom);
    return nommer(traduire ? traduire(fr, en) : en, nom);
  }, [locale, traduire, nom]);
}
