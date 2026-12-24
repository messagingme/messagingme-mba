import { PRIX_PRO_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES } from '../offres/offres';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import type { Quantites } from './abonnement.pg';

/**
 * CE QUE PAIE UNE AGENCE, en centimes HT par mois : son espace est gratuit, elle paie chacun de ses clients en Solo ou en Pro
 * dont le numéro est relié (un client en Free, ou sans numéro, ne coûte rien). Le premier est au prix normal, les suivants au
 * tarif agence. `agence` est la ligne à 0 € qui porte l'abonnement et la carte ; `options`, ce qu'elle ajoute pour elle-même. Relu et recoupé chez Stripe avant d'écrire.
 */
export const PRIX_AGENCE_HT_CENTIMES = {
  agence: 0, solo: 1_000, pro: 3_000, premier: { solo: PRIX_SOLO_HT_CENTIMES.mois, pro: PRIX_PRO_HT_CENTIMES.mois },
  options: { support: 10_000, widget: 900 } satisfies Record<OptionAgence, number>,
} as const;

/** Un renouvellement impayé : ce délai avant que l'agence soit suspendue et ses clients repassés en Free. */
export const DELAI_IMPAYE_AGENCE_JOURS = 14;

export const totalMensuelCentimes = (q: Quantites): number =>
  (q.premier === null ? 0 : PRIX_AGENCE_HT_CENTIMES.premier[q.premier]) + q.solo * PRIX_AGENCE_HT_CENTIMES.solo + q.pro * PRIX_AGENCE_HT_CENTIMES.pro
  + q.options.reduce((n, o) => n + PRIX_AGENCE_HT_CENTIMES.options[o], 0);

const pros = (q: Quantites): number => q.pro + Number(q.premier === 'pro');
const clients = (q: Quantites): number => q.solo + q.pro + Number(q.premier !== null);

/**
 * Ce que l'agence doit pour le mois en cours : ce qu'elle a déjà payé, et ce qui le dépasse. Rend `paye` LUI-MÊME quand rien ne
 * dépasse : un client parti laisse sa place payée jusqu'à la fin du mois, il la retrouve s'il revient, et une option arrêtée reste
 * prise. Le premier garde son prix le mois durant ; il ne passe au Pro que si tous y sont.
 */
export function duCeMois(paye: Quantites, voulu: Quantites): Quantites {
  const nPros = Math.max(pros(paye), pros(voulu));
  const n = Math.max(clients(paye), clients(voulu));
  const options = OPTIONS_AGENCE.filter((o) => paye.options.includes(o) || voulu.options.includes(o));
  const placesPayees = nPros === pros(paye) && n === clients(paye);
  if (placesPayees && options.length === paye.options.length) return paye;
  if (placesPayees) return { premier: paye.premier, solo: paye.solo, pro: paye.pro, options };
  const premier = nPros === n ? 'pro' : paye.premier ?? voulu.premier;
  return { premier, pro: nPros - Number(premier === 'pro'), solo: n - nPros - Number(premier === 'solo'), options };
}
