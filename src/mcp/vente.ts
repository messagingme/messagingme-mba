import { adresseOffre } from '../offres/refus';
import type { SchemaEntree } from './outils';

/**
 * LE CATALOGUE SANS VENTE DES CLIENTS D'OPENAI (plan `docs/superpowers/plans/2026-12-15-openai-sans-vente.md`).
 *
 * L'annuaire de plugins d'OpenAI (lignes directrices § 5.1, lues le 2026-12-15) n'admet la vente que de biens physiques :
 * dans ChatGPT et Codex, un plugin ne vend ni abonnement ni crédit, n'affiche pas les offres et ne renvoie pas vers une
 * page de paiement ; il peut dire qu'une fonction demande une autre offre et renvoyer vers une page d'INFORMATION.
 * Messaging Me reste payant : l'abonnement et le crédit se prennent dans la console. Pour un client d'OpenAI
 * (`estClientOpenai`), et pour lui seul, `/mcp` ne liste ni n'exécute ces outils, et réécrit l'adresse de l'Offre de la
 * console (où l'on paie) en page publique des tarifs. Claude, la console et l'API ne changent pas.
 */
/** Les outils qui lancent un paiement ou changent un abonnement payant. Une skill livrée à OpenAI n'en nomme aucun. */
export const OUTILS_QUI_VENDENT: ReadonlySet<string> = new Set([
  'subscribe_pro', 'start_pro_now', 'buy_credit', 'take_credit_line', 'change_plan_quantity', 'set_pro_cancellation',
  'manage_number_subscription', 'resubscribe_number', 'return_number_at_plan_end',
]);

/**
 * Ce qu'un numéro AJOUTÉ à un compte ne fait pas par un outil (`src/comptes/achats.ts`) : tout ce qui touche à la formule,
 * qui est celle de son principal, et la ligne de crédit, prise pour le compte. Acheter du crédit (`buy_credit`) et gérer
 * l'abonnement de son propre numéro lui restent.
 */
export const ACHATS_DU_COMPTE: ReadonlySet<string> = new Set([
  'subscribe_pro', 'start_pro_now', 'change_plan_quantity', 'set_pro_cancellation', 'return_number_at_plan_end', 'take_credit_line',
]);
/**
 * Les lectures qui affichent la grille des offres et leurs prix, les factures et leurs liens de paiement, le prix de
 * l'abonnement du numéro. Une skill qui en nomme une reste juste dans ChatGPT : l'outil y est seulement absent.
 */
export const OUTILS_DES_OFFRES: ReadonlySet<string> = new Set(['get_plan', 'get_billing', 'get_number_subscription']);

/** Ce qu'un client d'OpenAI ne voit pas. */
export const OUTILS_DE_VENTE: ReadonlySet<string> = new Set([...OUTILS_QUI_VENDENT, ...OUTILS_DES_OFFRES]);

/**
 * Ce qu'un appel achète dans l'espace d'une agence ou d'un marchand (0367) : `tous`, refusé aux deux (une formule) ;
 * `marchand`, refusé au marchand seul (tout autre outil de vente) ; `null`, rien. Le numéro fourni, payant, ne se prend par
 * aucun outil : la page du lien ne le propose pas à ces espaces (`sansVente` du lien), et la route qui le vend le leur
 * refuse (`agenceRefuse`, `src/server.ts`).
 */
export function achatDeLOutil(nom: string): 'tous' | 'marchand' | null {
  if (nom === 'subscribe_pro') return 'tous';
  return OUTILS_DE_VENTE.has(nom) ? 'marchand' : null;
}

/** Dans la description de `start_whatsapp_connection` : la seule phrase qui nomme un outil de vente (`varianteSansVente`). */
export const LIGNE_DE_CREDIT_AVANT_LE_LIEN =
  ' When the person chose the credit line and the workspace has not taken it yet (on Pro or a confirmed Business), call '
  + 'take_credit_line first and give this link only once the option is paid: a number connected before would stay paid by '
  + 'its card at Meta.';

/** La description et le schéma d'un outil tels qu'un client sans vente les lit : sans renvoi vers un outil qu'il n'a pas. */
export function varianteSansVente(nom: string, v: { description: string; entree: SchemaEntree }): { description: string; entree: SchemaEntree } {
  return nom === 'start_whatsapp_connection' ? { ...v, description: v.description.replace(LIGNE_DE_CREDIT_AVANT_LE_LIEN, '') } : v;
}

/** La page publique des tarifs de la vitrine : elle informe, elle ne vend pas. */
export const PAGE_TARIFS = 'https://app.messagingme.fr/en/pricing/';

/**
 * Une réponse sans lien de vente : chaque adresse de l'Offre de la console (`/offre`, ses onglets compris) devient la page
 * des tarifs. Sur la réponse JSON entière, pour n'oublier ni un refus (`action`), ni un résultat, ni `structuredContent`.
 */
export function sansLienDeVente<T>(reponse: T): T {
  const offre = adresseOffre().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const texte = JSON.stringify(reponse);
  // L'adresse s'arrête à un guillemet, une espace ou une barre oblique inverse : le résultat d'un outil est du JSON rangé
  // dans un texte, où elle est suivie de `\"`, ou en prose, suivie de `)`, `.`, `,` ou `;`, qu'on garde. `/offres` ou
  // `/offre-x` ne sont pas l'Offre.
  const motif = new RegExp(offre + String.raw`(?=[/?#"\\\s).,;]|$)[^"\\\s).,;]*`, 'g');
  const nettoye = texte.replace(motif, PAGE_TARIFS);
  return nettoye === texte ? reponse : JSON.parse(nettoye) as T;
}
