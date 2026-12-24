'use client';

import { useEffect, useState } from 'react';
import { avecVisiteursDe, champsFiltrablesDe, chargerLaFicheDecrite, type ChampFiltrable } from './champs-fiche';

/** Ce que `lire` tire de la réponse de la route ; `avant` tant qu'elle n'est pas arrivée. `lire` est une fonction de module. */
function useFicheDecrite<T>(tenantId: string | null | undefined, lire: (reponse: unknown) => T, avant: T): T {
  const [lu, setLu] = useState<T>(avant);
  useEffect(() => {
    if (!tenantId) return;
    let vivant = true;
    void chargerLaFicheDecrite(tenantId).then((r) => { if (vivant) setLu(lire(r)); });
    return () => { vivant = false; };
  }, [tenantId, lire]);
  return lu;
}

const AUCUN: ChampFiltrable[] = [];
/**
 * Les champs filtrables de l'espace ; vide tant qu'ils ne sont pas lus, et si la route ne répond pas. À part de
 * `./champs-fiche`, qui reste sans React pour que la suite racine le teste.
 */
export const useChampsFiltrables = (tenantId: string | null | undefined): ChampFiltrable[] => useFicheDecrite(tenantId, champsFiltrablesDe, AUCUN);

/** L'espace reçoit-il des visiteurs de son site (son chat est ouvert) ? Tant qu'on ne le sait pas, non. */
export const useVisiteursDuSite = (tenantId: string | null | undefined): boolean => useFicheDecrite(tenantId, avecVisiteursDe, false);
