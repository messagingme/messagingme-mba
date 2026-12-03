import type { Besoin } from '../types';

/**
 * Qualifier des leads (décision 1 du lot 2) : poser les bonnes questions avant de passer la main à l'équipe. Le parcours du
 * pilote B9 (essai 290 : simulation, lien de test, mise en ligne au oui, relecture des premiers passages) en devient le
 * niveau 1. Écrit à la livraison 4.
 */
export const QUALIFICATION_LEADS: Besoin = {
  id: 'qualification_leads',
  titre: 'Qualifier des leads',
  etat: 'a_ecrire',
  declencheurs: [
    'Je reçois beaucoup de demandes, je voudrais savoir lesquelles sont sérieuses.',
    'Poser quelques questions avant de passer la main à mon équipe.',
  ],
};
