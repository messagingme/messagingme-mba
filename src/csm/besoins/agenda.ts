import type { Besoin } from '../types';

/**
 * Faire prendre rendez-vous, l'agenda (décision 1 du lot 2) : le rendez-vous se prend depuis WhatsApp. Le cadrage en donne
 * l'exemple à quatre niveaux (un bouton vers l'agenda, le suivi des réservations, l'agent IA qui réserve, un formulaire),
 * que le premier jet reprend. Écrit à la livraison 3.
 */
export const AGENDA: Besoin = {
  id: 'agenda',
  titre: 'Faire prendre rendez-vous',
  etat: 'a_ecrire',
  declencheurs: [
    'Je voudrais que mes clients prennent rendez-vous par WhatsApp.',
    'Et pour mon agenda ?',
  ],
};
