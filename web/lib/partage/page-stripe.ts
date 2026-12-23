/**
 * La page de Stripe qu'une écriture du CSM ouvre (parité des deux CSM, lot 12) : un paiement, une facture à payer ou le
 * portail d'un abonnement. L'adresse vient du résultat de l'outil et s'ouvre par un bouton du panneau, dans un autre onglet :
 * longue de plusieurs centaines de caractères, elle ne se recopie pas dans le texte du CSM. Le serveur et le panneau
 * vérifient la même chose, ici.
 */

/** La longueur qu'une entrée du fil garde. */
const PAGE_STRIPE_MAX = 4_000;

/**
 * Au-delà, la page n'existe plus chez Stripe : plus de bouton. Une session de paiement vit vingt-quatre heures ; une session du
 * portail expire au bout de cinq minutes si personne ne l'ouvre (https://docs.stripe.com/customer-management).
 */
export const PAGE_STRIPE_VIE_MS = 24 * 60 * 60 * 1000;
export const PORTAIL_STRIPE_VIE_MS = 5 * 60 * 1000;

/**
 * L'adresse, si le panneau peut l'ouvrir ; sinon `null`. ⚠️ L'hôte n'est pas vérifié, comme `estPageDePaiement` de la
 * console : une page de paiement peut vivre sous un domaine du compte Stripe. Elle ne vient jamais du modèle.
 */
export function pageDeStripe(url: unknown): string | null {
  return typeof url === 'string' && url.length <= PAGE_STRIPE_MAX && /^https:\/\/[^\s/]+(?:\/\S*)?$/.test(url) ? url : null;
}

/** L'adresse, si Stripe la sert encore à cet âge ; sinon `null`. Le portail se reconnaît à son hôte, `billing.stripe.com`. */
export function pageDeStripeServie(url: unknown, ageMs: number): string | null {
  const page = pageDeStripe(url);
  if (page === null) return null;
  return ageMs < (/^https:\/\/billing\.stripe\.com(?:\/|$)/.test(page) ? PORTAIL_STRIPE_VIE_MS : PAGE_STRIPE_VIE_MS) ? page : null;
}

/** Le libellé du bouton, dans les deux langues sources : le panneau l'affiche, le modèle le nomme tel quel. */
export const LIBELLE_PAGE_STRIPE = { fr: 'Ouvrir la page de Stripe', en: 'Open the Stripe page' } as const;
