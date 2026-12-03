import type { Besoin } from '../types';

/**
 * Relancer un devis ou un panier (décision 1 du lot 2). La relance de panier renvoie à la compétence `shopify` du plugin,
 * qui la mène déjà : le catalogue n'en écrit que l'aiguillage (`Niveau.competence`), et son essai réel attend un espace
 * qui a une boutique. Écrit à la livraison 5.
 */
export const RELANCE_DEVIS_PANIER: Besoin = {
  id: 'relance_devis_panier',
  titre: 'Relancer un devis ou un panier',
  etat: 'a_ecrire',
  declencheurs: [
    'Mes clients ne répondent pas à mes devis.',
    'Relancer les paniers abandonnés de ma boutique.',
  ],
};
