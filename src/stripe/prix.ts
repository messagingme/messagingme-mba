import { lirePrixStripe, type TransportStripe } from './client';
import { estDevise, TARIFS_HT } from '../../web/lib/partage/devises';

/** Ce qui se vend chez Stripe en abonnement, sous son nom dans la grille. */
export type ArticleEnLigne = 'solo' | 'pro' | 'siege' | 'packContacts' | 'numero' | 'ligneCredit';

/**
 * 🔴 LE PRIX POSÉ CHEZ STRIPE EST-IL CELUI DE LA GRILLE, dans cette devise et à cette période ? Relu AVANT d'ouvrir un
 * paiement ou de changer un abonnement. `null` : il est juste. Sinon, ce que le journal dit de l'écart : l'appelant refuse,
 * rien n'est créé, et jamais un repli en euros. `devise` est celle de l'espace, ou celle qu'un abonnement porte déjà.
 */
export async function ecartDePrix(
  s: { cle: string; transport: TransportStripe },
  o: { prix: string; article: ArticleEnLigne; periodicite: 'mois' | 'an'; devise: string },
): Promise<Record<string, unknown> | null> {
  if (!estDevise(o.devise)) return { prix: o.prix, deviseVoulue: o.devise, horsGrille: true };
  const tarif: { mois: number; an?: number } = TARIFS_HT[o.devise][o.article];
  const attendu = tarif[o.periodicite];
  const lu = await lirePrixStripe(s.transport, { cle: s.cle, prix: o.prix, devise: o.devise });
  const recurrenceJuste = lu.recurrence?.intervalle === (o.periodicite === 'an' ? 'year' : 'month') && lu.recurrence.nombre === 1;
  // Hors de l'euro, chaque montant porte son propre réglage de la taxe : oublié, il la prendrait sur notre prix.
  const taxeJuste = o.devise === 'eur' || lu.taxe === 'exclusive';
  if (attendu !== undefined && lu.montantCentimes === attendu && lu.devise === o.devise && recurrenceJuste && taxeJuste) return null;
  return {
    prix: o.prix, attenduCentimes: attendu, luCentimes: lu.montantCentimes, devise: lu.devise, deviseVoulue: o.devise,
    taxe: lu.taxe, recurrence: lu.recurrence,
  };
}
