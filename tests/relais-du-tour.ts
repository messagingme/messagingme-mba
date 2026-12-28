import type { RelaisDuTour } from '../src/agent/relais';

/**
 * Aucun message n'arrive pendant le tour : l'hypothèse des suites qui ne portent pas sur les messages rapprochés, DITE
 * plutôt qu'omise (la dépendance est requise). Un relais appelé ici est une erreur : il le dit.
 */
export const aucunMessageArrive: RelaisDuTour = {
  dernierRecu: async () => null,
  garder: async () => { throw new Error('aucun tour n’est refusé : rien à garder'); },
  redemander: async () => { throw new Error('aucun message n’est arrivé : aucun tour à redemander'); },
  confier: async () => { throw new Error('aucun message n’est arrivé : rien à confier'); },
};
