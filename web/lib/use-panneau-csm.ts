'use client';

import { useCallback, useEffect, useState } from 'react';
import { CSM_ECRAN_A_JOUR_EVENT } from './api-csm';

/**
 * LE PANNEAU DU CSM OUVERT, d'un écran à l'autre (lot 4 du CSM virtuel) : la coquille se remonte à chaque page, l'état vit
 * dans l'onglet (`sessionStorage`, une commodité : illisible ou bloqué, le panneau reste fermé). La séance, elle, vit au
 * serveur. Deux coquilles s'en servent : la console (`AppShell`) et l'espace d'une agence (`CoquilleAgence`).
 */
const CLE_OUVERT = 'mm.csm.ouvert';
/** Une demande déposée pour le CSM d'un AUTRE espace, où l'agence entre : `{ espace, phrase }`, lue une fois, là-bas. */
const CLE_DEMANDE = 'mm.csm.demande';

/** Ouvrir le panneau avec une demande déjà écrite (`DemanderAuCsm`). */
export const CSM_OUVRIR_EVENT = 'mm:csm-ouvrir';

export function csmOuvertIci(): boolean {
  try { return window.sessionStorage.getItem(CLE_OUVERT) === '1'; } catch { return false; }
}

function noterOuvert(ouvert: boolean): void {
  try {
    if (ouvert) window.sessionStorage.setItem(CLE_OUVERT, '1');
    else window.sessionStorage.removeItem(CLE_OUVERT);
  } catch {
    // Stockage bloqué : le panneau ne suivra pas d'un écran à l'autre, rien d'autre ne change.
  }
}

/** Le CSM de cet espace s'ouvrira à l'arrivée, la demande écrite dans sa saisie, jamais envoyée. */
export function deposerDemandeCsm(espace: string, phrase: string): void {
  noterOuvert(true);
  try { window.sessionStorage.setItem(CLE_DEMANDE, JSON.stringify({ espace, phrase })); } catch { /* la personne l'écrira elle-même */ }
}

function reprendreDemandeCsm(espace: string): string | null {
  try {
    const d = JSON.parse(window.sessionStorage.getItem(CLE_DEMANDE) ?? 'null') as { espace?: unknown; phrase?: unknown } | null;
    if (d === null || d.espace !== espace || typeof d.phrase !== 'string') return null;
    window.sessionStorage.removeItem(CLE_DEMANDE);
    return d.phrase;
  } catch {
    return null;
  }
}

export interface EtatPanneauCsm {
  ouvert: boolean;
  basculer: (ouvert: boolean) => void;
  /** Une demande préparée hors du panneau (la carte de l'Accueil, un écran vide, l'agence qui entre) : écrite dans la saisie. */
  amorce: { phrase: string } | null;
  /**
   * La version du contenu de la page : le panneau la fait monter quand il vient d'écrire l'objet que l'écran affiche (4.4), et la
   * page, remontée, relit ses données. La coquille et le panneau, eux, restent.
   */
  version: number;
}

export function usePanneauCsm(tenantId: string | null): EtatPanneauCsm {
  // Fermé au premier rendu (le serveur ne lit pas l'onglet), relu dans l'onglet au montage.
  const [ouvert, setOuvert] = useState(false);
  const [amorce, setAmorce] = useState<{ phrase: string } | null>(null);
  const [version, setVersion] = useState(0);
  const basculer = useCallback((o: boolean): void => {
    noterOuvert(o);
    setOuvert(o);
    if (!o) setAmorce(null); // rouvert plus tard, le panneau ne réécrit pas une demande déjà envoyée
  }, []);
  useEffect(() => { setOuvert(csmOuvertIci()); }, []);
  useEffect(() => {
    const phrase = tenantId === null ? null : reprendreDemandeCsm(tenantId);
    if (phrase !== null) setAmorce({ phrase });
  }, [tenantId]);
  useEffect(() => {
    const ouvrir = (e: Event): void => { basculer(true); setAmorce({ phrase: (e as CustomEvent<string>).detail }); };
    const remonter = (): void => setVersion((v) => v + 1);
    window.addEventListener(CSM_OUVRIR_EVENT, ouvrir);
    window.addEventListener(CSM_ECRAN_A_JOUR_EVENT, remonter);
    return () => { window.removeEventListener(CSM_OUVRIR_EVENT, ouvrir); window.removeEventListener(CSM_ECRAN_A_JOUR_EVENT, remonter); };
  }, [basculer]);
  return { ouvert, basculer, amorce, version };
}
