'use client';

/** L'onglet « Pages devis » de `/ops`, côté appels (`src/http/ops-propositions.ts`). */

import { appelOps } from './compte';
import type { ReglagesPage } from '../partage/proposition';

export type StatutProposition = 'brouillon' | 'en_ligne' | 'archivee';

export interface IdentiteProposition {
  entreprise: string;
  /** L'adresse, sous `/devis/`. */
  nom: string;
  siren: string | null;
  site: string | null;
}

export interface EtatProposition extends IdentiteProposition {
  id: string;
  statut: StatutProposition;
  version: number;
  creePar: string;
  creeLe: string;
  modifiePar: string;
  modifieLe: string;
}

export interface PageProposition extends EtatProposition {
  reglages: ReglagesPage;
  aUnMotDePasse: boolean;
}

export const adressePublique = (nom: string): string => `https://app.messagingme.fr/devis/${nom}/`;

const CHEMIN = '/ops/propositions';

export const listerPropositions = (jeton: string): Promise<{ pages: EtatProposition[] }> => appelOps(jeton, CHEMIN);

export const lireProposition = (jeton: string, id: string): Promise<{ page: PageProposition }> => appelOps(jeton, `${CHEMIN}/${id}`);

export const creerProposition = (jeton: string, corps: IdentiteProposition & { depuis: string | null }): Promise<{ page: PageProposition }> =>
  appelOps(jeton, CHEMIN, { method: 'POST', corps });

export const enregistrerProposition = (
  jeton: string, id: string, corps: IdentiteProposition & { version: number; reglages: ReglagesPage },
): Promise<{ page: PageProposition }> => appelOps(jeton, `${CHEMIN}/${id}`, { method: 'PUT', corps });

export const mettreEnLigneProposition = (jeton: string, id: string, version: number): Promise<{ page: PageProposition; motDePasse: string }> =>
  appelOps(jeton, `${CHEMIN}/${id}/mise-en-ligne`, { method: 'POST', corps: { version } });

export const archiverProposition = (jeton: string, id: string): Promise<{ page: PageProposition }> =>
  appelOps(jeton, `${CHEMIN}/${id}/archive`, { method: 'POST' });

export const lireMotDePasseProposition = (jeton: string, id: string): Promise<{ motDePasse: string }> =>
  appelOps(jeton, `${CHEMIN}/${id}/mot-de-passe`);

export const changerMotDePasseProposition = (jeton: string, id: string): Promise<{ motDePasse: string }> =>
  appelOps(jeton, `${CHEMIN}/${id}/mot-de-passe`, { method: 'POST' });
