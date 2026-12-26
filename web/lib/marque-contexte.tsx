'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { BASE } from './http';
import { API_PUBLIQUE } from './demarrer';
import { ATTENDENT_EVENT } from './guet';
import { DOMAINE_AGENCES, NOM_NEUTRE, echelleDe, estAdresseDAgence, lireMarque, poserNomAffiche, type Marque } from './marque';
import { MARQUE_ESPACE_EVENT, type AgenceTenante } from './offre';

/**
 * LA MARQUE DE LA PAGE. `nom` vaut `null` chez nous (nos textes passent tels quels) ; `sue` est faux tant que la page n'a pas lu
 * sa propre adresse : le HTML est le même pour toutes, donc il ne porte NOTRE marque que si aucune agence n'a d'adresse.
 */
export interface MarqueAffichee { nom: string | null; marque: Marque | null; sue: boolean }
const NOUS: MarqueAffichee = { nom: null, marque: null, sue: true };
const INCONNUE: MarqueAffichee = { nom: NOM_NEUTRE, marque: null, sue: false };
const Ctx = createContext<MarqueAffichee>(NOUS);
export const useMarque = (): MarqueAffichee => useContext(Ctx);
/** Sûrement chez nous : ce qui ne vaut que sous notre nom (Google, inscription libre, mesure, notre accroche) l'attend. */
export const useChezNous = (): boolean => { const { nom, sue } = useMarque(); return sue && nom === null; };
/** L'API à montrer et à copier : la nôtre, ou l'adresse neutre chez le client d'une agence, même entré par notre console. */
export const useAdresseApi = (): string => (useChezNous() ? API_PUBLIQUE : `https://api.${DOMAINE_AGENCES}`);

export function MarqueProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<MarqueAffichee>(DOMAINE_AGENCES === '' ? NOUS : INCONNUE);
  /** L'agence de l'espace ouvert, dite par son offre : elle l'emporte sur l'adresse (un marchand qui garde un ancien lien vers la nôtre). */
  const [tenante, setTenante] = useState<AgenceTenante | null>(null);
  /** Les conversations qui attendent, dites par la coquille à chaque relevé : l'onglet du navigateur en porte le nombre. */
  const [attendent, setAttendent] = useState(0);
  const chemin = usePathname();

  useEffect(() => {
    const changer = (e: Event): void => {
      const agence = (e as CustomEvent<AgenceTenante | null>).detail;
      setTenante(agence && { nom: agence.nom, marque: lireMarque(agence.marque, BASE) });
    };
    // Sans domaine d'agence, la console reste la nôtre pour tous, le marchand compris : rien ne change au déploiement.
    if (DOMAINE_AGENCES !== '') window.addEventListener(MARQUE_ESPACE_EVENT, changer);
    let vivant = true;
    if (!estAdresseDAgence(window.location.hostname)) setPage(NOUS);
    else {
      const neutre = { ...INCONNUE, sue: true };
      void fetch(`${BASE}/marque?hote=${encodeURIComponent(window.location.hostname)}`).then((r) => r.json()).then((corps: unknown) => {
        const marque = lireMarque((corps as { marque?: unknown } | null)?.marque, BASE);
        if (vivant) setPage(marque ? { nom: marque.nom, marque, sue: true } : neutre);
      }).catch(() => { if (vivant) setPage(neutre); });
    }
    return () => { vivant = false; window.removeEventListener(MARQUE_ESPACE_EVENT, changer); };
  }, []);

  useEffect(() => {
    const compter = (e: Event): void => setAttendent((e as CustomEvent<number>).detail);
    window.addEventListener(ATTENDENT_EVENT, compter);
    return () => window.removeEventListener(ATTENDENT_EVENT, compter);
  }, []);

  // La page de connexion n'a plus d'espace ouvert : l'adresse seule y décide, jamais la marque ni l'Inbox de la personne d'avant.
  useEffect(() => { if (chemin === '/login') { setTenante(null); setAttendent(0); } }, [chemin]);

  const vue = useMemo<MarqueAffichee>(() => {
    const v = tenante === null ? page : { nom: tenante.marque?.nom ?? tenante.nom, marque: tenante.marque, sue: true };
    poserNomAffiche(v.nom); // avant le rendu des enfants : les textes hors contexte (`dire`, `ici`) le lisent pendant ce rendu
    return v;
  }, [page, tenante]);

  useEffect(() => {
    if (!vue.sue) return;
    const racine = document.documentElement;
    if (vue.nom === null) delete racine.dataset.marque; else racine.dataset.marque = 'agence';
    if (vue.marque?.menuFonce) racine.dataset.menu = 'fonce'; else delete racine.dataset.menu;
    const echelle = vue.marque ? echelleDe(vue.marque.couleur) : null;
    for (const n of [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]) {
      if (echelle) racine.style.setProperty(`--brand-${n}`, echelle[n]!); else racine.style.removeProperty(`--brand-${n}`);
    }
  }, [vue]);

  // Le titre et l'icône de l'onglet, à chaque page : Next y remet ceux du HTML, communs à toutes les adresses. Quand quelqu'un attend, le
  // titre le dit : un onglet laissé derrière un autre ne montre que lui.
  useEffect(() => {
    if (!vue.sue) return;
    const titre = attendent > 0 ? `(${attendent > 99 ? '99+' : attendent}) Inbox` : vue.nom ?? 'Messaging Me';
    const icone = vue.nom === null ? '/icon.svg' : vue.marque?.icone ?? vue.marque?.logo ?? '/icone-neutre.svg';
    const poser = (): void => {
      if (document.title !== titre) document.title = titre;
      const lien = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (lien && !lien.href.endsWith(icone) && (vue.nom !== null || DOMAINE_AGENCES !== '')) { lien.removeAttribute('type'); lien.href = icone; }
    };
    poser();
    const veille = new MutationObserver(poser);
    veille.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => veille.disconnect();
  }, [vue, chemin, attendent]);

  return <Ctx.Provider value={vue}>{children}</Ctx.Provider>;
}
