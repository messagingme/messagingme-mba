import { LIBELLE_PAGE_STRIPE, pageDeStripe } from '../../../web/lib/partage/page-stripe';
import { lu } from './cibles';

/**
 * LES ÉCRITURES QUI RENDENT UNE PAGE DE STRIPE (parité des deux CSM, lot 12) : le panneau l'ouvre par un bouton sous leur
 * ligne. Rien n'est payé sans cette page : elle tient lieu d'accord. `tests/csm-paiements.test.ts` les compare aux outils du
 * catalogue dont la description annonce une page de Stripe.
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

/**
 * La page à ouvrir (`null` : rien à ouvrir) et le texte du modèle, sans son adresse. Pas de bouton quand la formule a changé
 * sans rien à payer : une montée déjà réglée (`facture_a_payer: false`), une descente programmée (`paiement_maintenant:
 * false`) rendent l'adresse d'une page de retour, qui dirait « paiement reçu ».
 */
export function pageStripeDeLEcriture(outil: string, valeur: unknown, texte: string): { page: string | null; texte: string } | null {
  if (!ECRITURES_QUI_OUVRENT_STRIPE.has(outil)) return null;
  const url = lu(valeur, 'url');
  if (typeof url !== 'string' || url === '') return null;
  const page = lu(valeur, 'facture_a_payer') === false || lu(valeur, 'paiement_maintenant') === false ? null : pageDeStripe(url);
  const sansAdresse = texte.split(JSON.stringify(url).slice(1, -1)).join(ADRESSE_RETIREE);
  return { page, texte: page === null ? sansAdresse : `${LIGNE_PAGE_STRIPE}\n${sansAdresse}` };
}
