import type { ClientAgence } from './api/clients';

/**
 * OÙ EN EST UN CLIENT D'AGENCE, en un mot : le plus grave d'abord. `ia` : il a droit à l'IA, et elle est arrêtée (son budget est
 * épuisé, ou le crédit de l'agence est vide). `messages` : la ligne de crédit que l'agence paie pour lui est vide ou finie, rien ne
 * part. `credit` : le crédit de l'agence ne paie plus sa formule, il est en Free. `a_connecter` n'est pas une panne : son numéro n'a jamais été relié.
 */
export type EtatClient = 'coupe' | 'delie' | 'messages' | 'credit' | 'ia' | 'a_connecter' | 'en_service';

export const budgetEpuise = (c: ClientAgence): boolean => c.ia.mode === 'budget' && c.ia.resteMicroEur <= 0;

/** Ses messages passent par la ligne de crédit, et plus aucun ne part : le solde est vide (`vide`), ou la ligne est finie (`finie`). */
export const ligneMuette = (c: ClientAgence): 'vide' | 'finie' | null =>
  !c.ligne?.numeroDessus || c.numero === null || c.numero.etat === 'delie' ? null : c.ligne.etat === null || c.ligne.sansCredit ? 'finie' : c.creditMessagesMicroEur <= 0 ? 'vide' : null;

export function etatClient(c: ClientAgence, creditVide: boolean): EtatClient {
  if (c.numero?.etat === 'coupe') return 'coupe';
  if (c.numero?.etat === 'delie') return 'delie';
  if (c.numero === null) return 'a_connecter';
  if (ligneMuette(c) !== null) return 'messages';
  if (c.sansCredit) return 'credit';
  return c.ia.mode !== 'aucune' && (creditVide || budgetEpuise(c)) ? 'ia' : 'en_service';
}
