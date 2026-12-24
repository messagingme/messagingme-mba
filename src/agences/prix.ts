import { PRIX_PRO_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES } from '../offres/offres';
import type { Quantites } from './abonnement.pg';

/**
 * CE QUE PAIE UNE AGENCE, en centimes HT par mois : son espace est gratuit, elle paie chacun de ses clients en Solo ou en Pro
 * dont le numéro est relié (un client en Free, ou sans numéro, ne coûte rien). Le premier est au prix normal, les suivants au
 * tarif agence. `agence` est la ligne à 0 € qui porte l'abonnement et la carte. Relu et recoupé chez Stripe avant d'écrire.
 */
export const PRIX_AGENCE_HT_CENTIMES = {
  agence: 0, solo: 1_000, pro: 3_000, premier: { solo: PRIX_SOLO_HT_CENTIMES.mois, pro: PRIX_PRO_HT_CENTIMES.mois },
} as const;

/** Un renouvellement impayé : ce délai avant que l'agence soit suspendue et ses clients repassés en Free. */
export const DELAI_IMPAYE_AGENCE_JOURS = 14;

export const totalMensuelCentimes = (q: Quantites): number =>
  (q.premier === null ? 0 : PRIX_AGENCE_HT_CENTIMES.premier[q.premier]) + q.solo * PRIX_AGENCE_HT_CENTIMES.solo + q.pro * PRIX_AGENCE_HT_CENTIMES.pro;

/**
 * Ce changement ajoute-t-il un client ou une formule plus chère ? Seul un ajout se paie dans le mois en cours. Au même tarif pour tous :
 * le premier client part et le suivant prend son prix normal, la facture monte, mais au mois suivant.
 */
export const estUnAjout = (avant: Quantites, apres: Quantites): boolean => {
  const poids = (q: Quantites): number => (q.solo + Number(q.premier === 'solo')) * PRIX_AGENCE_HT_CENTIMES.solo + (q.pro + Number(q.premier === 'pro')) * PRIX_AGENCE_HT_CENTIMES.pro;
  return poids(apres) > poids(avant);
};
