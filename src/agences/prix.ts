/**
 * CE QUE PAIE UNE AGENCE, en centimes HT par mois : son abonnement, et chacun de ses clients en Solo ou en Pro dont le numéro
 * est relié (un client en Free, ou sans numéro, ne coûte rien). Relu et recoupé chez Stripe avant tout paiement.
 */
export const PRIX_AGENCE_HT_CENTIMES = { agence: 15_000, solo: 1_000, pro: 3_000 } as const;

/** Un renouvellement impayé : ce délai avant que l'agence soit suspendue et ses clients repassés en Free. */
export const DELAI_IMPAYE_AGENCE_JOURS = 14;

export const totalMensuelCentimes = (q: { solo: number; pro: number }): number =>
  PRIX_AGENCE_HT_CENTIMES.agence + q.solo * PRIX_AGENCE_HT_CENTIMES.solo + q.pro * PRIX_AGENCE_HT_CENTIMES.pro;
