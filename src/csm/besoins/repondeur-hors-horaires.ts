import type { Besoin } from '../types';

/**
 * Répondre hors horaires (décision 1 du lot 2) : un contact qui écrit quand l'équipe n'est pas là reçoit une réponse.
 * Écrit à la livraison 7.
 */
export const REPONDEUR_HORS_HORAIRES: Besoin = {
  id: 'repondeur_hors_horaires',
  titre: 'Répondre hors horaires',
  etat: 'a_ecrire',
  declencheurs: [
    'Répondre aux clients quand nous sommes fermés.',
    'Un message automatique le soir et le week-end.',
  ],
};
