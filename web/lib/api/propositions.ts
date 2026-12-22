'use client';

/** L'onglet « Pages devis » de `/ops`, côté appels (`src/http/ops-propositions.ts`). */

import { appelOps, fichierOps, imageOps } from './compte';
import type { ReglagesPage } from '../partage/proposition';

export type StatutProposition = 'brouillon' | 'en_ligne' | 'archivee';

export interface IdentiteProposition {
  entreprise: string;
  /** L'adresse, sous `/devis/`. */
  nom: string;
  siren: string | null;
  site: string | null;
}

/** `supprime` : il n'existe plus chez Pennylane. */
export type StatutDevis = 'en_attente' | 'accepte' | 'facture' | 'refuse' | 'expire' | 'archive' | 'supprime';

/** Le devis Pennylane d'une page, tel qu'à notre dernier échange avec elle. */
export interface DevisDePage {
  numero: string;
  statut: StatutDevis;
  /** Hors taxes. */
  montantMicroEur: number;
  ecritLe: string;
}

/** Ce qu'est devenu le devis après un enregistrement, qui, lui, a toujours réussi. */
export type SuiteDevis = 'ok' | 'inconnue' | 'en_cours' | 'ferme' | 'siren_introuvable' | 'panne' | 'pas_configure';

export interface EtatProposition extends IdentiteProposition {
  id: string;
  statut: StatutProposition;
  devis: DevisDePage | null;
  /** `false` : la page a changé, pas encore son devis. */
  devisAJour: boolean;
  version: number;
  creePar: string;
  creeLe: string;
  modifiePar: string;
  modifieLe: string;
}

export interface PageProposition extends EtatProposition {
  reglages: ReglagesPage;
  aUnMotDePasse: boolean;
  /** Le client a changé des réglages au dernier devis : son montant n'est pas le total au départ. */
  regleeParLeClient: boolean;
  /** Refusés, expirés, archivés ou supprimés, du plus ancien au plus récent. */
  anciensDevis: DevisDePage[];
  /** Change avec le logo, `null` sans logo. Absent d'une API d'avant, qui ne connaît ni logo ni documents. */
  logo?: string | null;
}

/** Un PDF de conformité, commun à toutes les pages. */
export interface DocumentRssi {
  id: string;
  titre: string;
  /** Le thème sous lequel le client le trouve, vide s'il n'en a pas. */
  groupe: string;
  octets: number;
  ajoutePar: string;
  ajouteLe: string;
}

export const adressePublique = (nom: string): string => `https://app.messagingme.fr/devis/${nom}/`;

const CHEMIN = '/ops/propositions';

export const listerPropositions = (jeton: string): Promise<{ pages: EtatProposition[] }> => appelOps(jeton, CHEMIN);

export const lireProposition = (jeton: string, id: string): Promise<{ page: PageProposition }> => appelOps(jeton, `${CHEMIN}/${id}`);

export const creerProposition = (jeton: string, corps: IdentiteProposition & { depuis: string | null }): Promise<{ page: PageProposition }> =>
  appelOps(jeton, CHEMIN, { method: 'POST', corps });

export const enregistrerProposition = (
  jeton: string, id: string, corps: IdentiteProposition & { version: number; reglages: ReglagesPage },
): Promise<{ page: PageProposition; devis: SuiteDevis }> => appelOps(jeton, `${CHEMIN}/${id}`, { method: 'PUT', corps });

/** « Réessayer » : le devis n'avait pas suivi un enregistrement. */
export const suivreDevisProposition = (jeton: string, id: string): Promise<{ page: PageProposition; devis: SuiteDevis }> =>
  appelOps(jeton, `${CHEMIN}/${id}/devis`, { method: 'POST' });

export const mettreEnLigneProposition = (
  jeton: string, id: string, version: number,
): Promise<{ page: PageProposition; motDePasse: string; devis: SuiteDevis }> =>
  appelOps(jeton, `${CHEMIN}/${id}/mise-en-ligne`, { method: 'POST', corps: { version } });

export const archiverProposition = (jeton: string, id: string): Promise<{ page: PageProposition }> =>
  appelOps(jeton, `${CHEMIN}/${id}/archive`, { method: 'POST' });

export const lireMotDePasseProposition = (jeton: string, id: string): Promise<{ motDePasse: string }> =>
  appelOps(jeton, `${CHEMIN}/${id}/mot-de-passe`);

export const changerMotDePasseProposition = (jeton: string, id: string): Promise<{ motDePasse: string }> =>
  appelOps(jeton, `${CHEMIN}/${id}/mot-de-passe`, { method: 'POST' });

/** Le logo se range aussitôt, à part du formulaire. `fichier` : une data URL, ici comme pour un document. */
const logo = (jeton: string, id: string, method: string, corps?: object): Promise<{ page: PageProposition }> =>
  appelOps(jeton, `${CHEMIN}/${id}/logo`, { method, ...(corps ? { corps } : {}) });
export const chercherLogoProposition = (jeton: string, id: string, site: string) => logo(jeton, id, 'POST', { site });
export const deposerLogoProposition = (jeton: string, id: string, fichier: string) => logo(jeton, id, 'PUT', { fichier });
export const retirerLogoProposition = (jeton: string, id: string) => logo(jeton, id, 'DELETE');
export const lireLogoProposition = (jeton: string, id: string): Promise<string> => imageOps(jeton, `${CHEMIN}/${id}/logo`);

const DOCUMENTS = `${CHEMIN}/documents`;
export const listerDocumentsRssi = (jeton: string): Promise<{ documents: DocumentRssi[] }> => appelOps(jeton, DOCUMENTS);
export const ajouterDocumentRssi = (jeton: string, corps: { titre: string; groupe: string; fichier: string }): Promise<{ document: DocumentRssi }> =>
  appelOps(jeton, DOCUMENTS, { method: 'POST', corps });
export const modifierDocumentRssi = (
  jeton: string, id: string, corps: { titre?: string; groupe?: string; fichier?: string },
): Promise<{ document: DocumentRssi }> => appelOps(jeton, `${DOCUMENTS}/${id}`, { method: 'PUT', corps });
export const retirerDocumentRssi = (jeton: string, id: string): Promise<{ ok: true }> => appelOps(jeton, `${DOCUMENTS}/${id}`, { method: 'DELETE' });
export const lireDocumentRssi = (jeton: string, id: string): Promise<Blob> => fichierOps(jeton, `${DOCUMENTS}/${id}/pdf`);
