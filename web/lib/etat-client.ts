import type { ClientAgence } from './api/clients';

/**
 * OÙ EN EST UN CLIENT D'AGENCE, en un mot : le plus grave d'abord. `ia` : il a droit à l'IA, et elle est arrêtée (son budget est
 * épuisé, ou le Crédit IA de l'agence est vide). `a_connecter` n'est pas une panne : son numéro n'a jamais été relié.
 */
export type EtatClient = 'coupe' | 'delie' | 'ia' | 'a_connecter' | 'en_service';

export const budgetEpuise = (c: ClientAgence): boolean => c.ia.mode === 'budget' && c.ia.resteMicroEur <= 0;

export function etatClient(c: ClientAgence, creditVide: boolean): EtatClient {
  if (c.numero?.etat === 'coupe') return 'coupe';
  if (c.numero?.etat === 'delie') return 'delie';
  if (c.numero === null) return 'a_connecter';
  return c.ia.mode !== 'aucune' && (creditVide || budgetEpuise(c)) ? 'ia' : 'en_service';
}
