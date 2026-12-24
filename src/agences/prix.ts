import { PRIX_PRO_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES } from '../offres/offres';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import type { ClientFacture, Quantites } from './abonnement.pg';

/**
 * CE QUE PAIE UNE AGENCE, en centimes HT par mois : son espace est gratuit, elle paie chacun de ses clients en Solo ou en Pro
 * dont le numéro est relié (un client en Free, ou sans numéro, ne coûte rien). Le premier est au prix normal, les suivants au
 * tarif agence. `agence` est la ligne à 0 € qui porte l'abonnement et la carte ; `options`, ce qu'elle ajoute pour elle-même. Relu et recoupé chez Stripe avant d'écrire.
 */
export const PRIX_AGENCE_HT_CENTIMES = {
  agence: 0, solo: 1_000, pro: 3_000, premier: { solo: PRIX_SOLO_HT_CENTIMES.mois, pro: PRIX_PRO_HT_CENTIMES.mois },
  /** La ligne de crédit d'un client en Pro (0386), en plus de sa formule. */
  ligne: 2_000,
  options: { support: 10_000, widget: 900 } satisfies Record<OptionAgence, number>,
} as const;

/** Un renouvellement impayé : ce délai avant que l'agence soit suspendue et ses clients repassés en Free. */
export const DELAI_IMPAYE_AGENCE_JOURS = 14;

export const totalMensuelCentimes = (q: Quantites): number =>
  (q.premier === null ? 0 : PRIX_AGENCE_HT_CENTIMES.premier[q.premier]) + q.solo * PRIX_AGENCE_HT_CENTIMES.solo + q.pro * PRIX_AGENCE_HT_CENTIMES.pro
  + q.lignes * PRIX_AGENCE_HT_CENTIMES.ligne + q.options.reduce((n, o) => n + PRIX_AGENCE_HT_CENTIMES.options[o], 0);

const pros = (q: Quantites): number => q.pro + Number(q.premier === 'pro');
const clients = (q: Quantites): number => q.solo + q.pro + Number(q.premier !== null);

/**
 * Ce que l'agence doit pour le mois en cours : ce qu'elle a déjà payé, et ce qui le dépasse. Rend `paye` LUI-MÊME quand rien ne
 * dépasse : un client parti laisse sa place payée jusqu'à la fin du mois, il la retrouve s'il revient ; une ligne de crédit et une option
 * arrêtées restent de même. Le premier garde son prix le mois durant ; il ne passe au Pro que si tous y sont.
 */
export function duCeMois(paye: Quantites, voulu: Quantites): Quantites {
  const nPros = Math.max(pros(paye), pros(voulu));
  const n = Math.max(clients(paye), clients(voulu));
  const options = OPTIONS_AGENCE.filter((o) => paye.options.includes(o) || voulu.options.includes(o));
  const placesPayees = nPros === pros(paye) && n === clients(paye);
  const lignes = Math.max(paye.lignes, voulu.lignes);
  if (placesPayees && options.length === paye.options.length && lignes === paye.lignes) return paye;
  if (placesPayees) return { premier: paye.premier, solo: paye.solo, pro: paye.pro, lignes, options };
  const premier = nPros === n ? 'pro' : paye.premier ?? voulu.premier;
  return { premier, pro: nPros - Number(premier === 'pro'), solo: n - nPros - Number(premier === 'solo'), lignes, options };
}

/** Rien de confirmé par Stripe : pas d'abonnement vivant. */
export const RIEN_DE_PAYE: Quantites = { premier: null, solo: 0, pro: 0, lignes: 0, options: [] };

/**
 * LE MOIS EN COURS D'UNE AGENCE, tel qu'il se facture (`duCeMois`), détaillé client par client. 🔴 Le prix normal va au premier client de
 * la formule que Stripe porte à ce prix, pas au plus ancien du jour : quand le premier part, le suivant ne le devient qu'à la prochaine
 * facture. `libreCentimes` : ce qui est payé et que plus aucun client n'occupe, `lignesFinies` les lignes de crédit payées qui
 * ne servent plus à personne, jamais négatifs ; le détail fait donc toujours le total.
 */
export function moisDeLAgence(paye: Quantites, clients: readonly ClientFacture[], options: readonly OptionAgence[]): {
  totalCentimes: number; libreCentimes: number; lignesFinies: number; clients: Array<ClientFacture & { centimes: number }>;
} {
  const premier = clients.find((c) => c.premier) ?? null;
  const suivants = clients.filter((c) => !c.premier);
  const du = duCeMois(paye, {
    premier: premier?.formule ?? null, solo: suivants.filter((c) => c.formule === 'solo').length, pro: suivants.filter((c) => c.formule === 'pro').length,
    lignes: clients.filter((c) => c.ligne).length, options: [...options],
  });
  const auPrixNormal = clients.find((c) => c.formule === du.premier)?.id;
  const lignes = clients.map((c) => {
    const normal = c.id === auPrixNormal;
    return { ...c, premier: normal, centimes: normal ? PRIX_AGENCE_HT_CENTIMES.premier[c.formule] : PRIX_AGENCE_HT_CENTIMES[c.formule] };
  });
  const totalCentimes = totalMensuelCentimes(du);
  const libreCentimes = totalCentimes - lignes.reduce((n, c) => n + c.centimes, 0) - du.options.reduce((n, o) => n + PRIX_AGENCE_HT_CENTIMES.options[o], 0)
    - du.lignes * PRIX_AGENCE_HT_CENTIMES.ligne;
  return { totalCentimes, libreCentimes, lignesFinies: du.lignes - clients.filter((c) => c.ligne).length, clients: lignes };
}
