import type { Besoin } from '../types';

/**
 * Rappeler un rendez-vous pris ailleurs (décision 1 du lot 2) : un agenda ou un logiciel métier tient le rendez-vous, et
 * le client veut que son contact ne l'oublie pas. La source du rendez-vous le sépare de l'agenda, qui le fait prendre.
 * Écrit à la livraison 6.
 */
export const RAPPEL_RENDEZ_VOUS: Besoin = {
  id: 'rappel_rendez_vous',
  titre: 'Rappeler un rendez-vous pris ailleurs',
  etat: 'a_ecrire',
  declencheurs: [
    'Mes clients oublient leurs rendez-vous.',
    'Envoyer un rappel la veille du rendez-vous.',
  ],
};
