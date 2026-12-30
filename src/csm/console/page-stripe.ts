import { LIBELLE_PAGE_STRIPE, pageDeStripe } from '../../../web/lib/partage/page-stripe';
import { lu } from './cibles';

/**
 * LES ÉCRITURES QUI RENDENT UNE PAGE DE STRIPE (parité des deux CSM, lot 12) : le panneau l'ouvre par un bouton sous leur
 * ligne. Rien n'est payé sans cette page : elle tient lieu d'accord. `subscribe_pro` y est pour tout paiement, de Solo à Pro
 * compris ; de Pro à Solo, rien n'est à payer : il ne rend aucune page, mais un bouton du oui (`go_live`), que `cibles.ts` ouvre.
 * `tests/csm-paiements.test.ts` les compare aux outils du catalogue dont la description annonce une page de Stripe.
 */
export const ECRITURES_QUI_OUVRENT_STRIPE: ReadonlySet<string> = new Set([
  'subscribe_pro', 'buy_credit', 'take_credit_line', 'manage_number_subscription', 'resubscribe_number',
]);

/** Ce que le modèle lit à la place de l'adresse. */
const ADRESSE_RETIREE = '[adresse retirée]';

/** Ce que le modèle lit en tête d'un résultat qui a sa page. */
export const LIGNE_PAGE_STRIPE = `Le panneau montre sous cette action le bouton « ${LIBELLE_PAGE_STRIPE.fr} » (« ${LIBELLE_PAGE_STRIPE.en} » dans une`
  + ' console en anglais) : dites à la personne de cliquer dessus, sous ce libellé, sans écrire d’adresse. Rien n’est payé tant qu’elle'
  + ' ne l’a pas fait sur cette page : relisez l’offre ou le crédit avant de dire que c’est fait.';

/** La page à ouvrir (`null` : rien à ouvrir) et le texte du modèle, sans son adresse. */
export function pageStripeDeLEcriture(outil: string, valeur: unknown, texte: string): { page: string | null; texte: string } | null {
  return ECRITURES_QUI_OUVRENT_STRIPE.has(outil) ? pageStripeRendue(valeur, texte) : null;
}

/** La même lecture, pour un outil dont l'appelant sait qu'il rend une page de Stripe (la recharge d'un client d'agence). */
export function pageStripeRendue(valeur: unknown, texte: string): { page: string | null; texte: string } | null {
  const url = lu(valeur, 'url');
  if (typeof url !== 'string' || url === '') return null;
  const page = pageDeStripe(url);
  const sansAdresse = texte.split(JSON.stringify(url).slice(1, -1)).join(ADRESSE_RETIREE);
  return { page, texte: page === null ? sansAdresse : `${LIGNE_PAGE_STRIPE}\n${sansAdresse}` };
}
