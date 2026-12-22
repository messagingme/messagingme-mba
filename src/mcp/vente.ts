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
 * Les lectures qui affichent la grille des offres et leurs prix, les factures et leurs liens de paiement, le prix de
 * l'abonnement du numéro. Une skill qui en nomme une reste juste dans ChatGPT : l'outil y est seulement absent.
 */
export const OUTILS_DES_OFFRES: ReadonlySet<string> = new Set(['get_plan', 'get_billing', 'get_number_subscription']);

/** Ce qu'un client d'OpenAI ne voit pas. */
export const OUTILS_DE_VENTE: ReadonlySet<string> = new Set([...OUTILS_QUI_VENDENT, ...OUTILS_DES_OFFRES]);

/**
 * Les modes de connexion d'un numéro que Messaging Me FOURNIT : payants, ils ouvrent une page où l'on paie le numéro avant
 * de l'avoir. Sans vente, les deux outils de la connexion ne les annoncent ni ne les acceptent ; la personne branche son
 * propre numéro (`apporte`, `coexistence`), ou prend un numéro fourni dans la console.
 */
const MODES_PAYANTS: ReadonlySet<string> = new Set(['fourni', 'fourni_application']);
const OUTILS_A_MODE: ReadonlySet<string> = new Set(['start_whatsapp_connection', 'watch_whatsapp_connection']);

/** Cet appel prend-il un numéro fourni, payant ? */
const prendUnNumeroFourni = (nom: string, args: Record<string, unknown>): boolean =>
  OUTILS_A_MODE.has(nom) && typeof args.mode === 'string' && MODES_PAYANTS.has(args.mode);

/**
 * Ce qu'un appel achète dans l'espace d'une agence ou d'un marchand (0367) : `tous`, refusé aux deux (une formule, un numéro
 * fourni) ; `marchand`, refusé au marchand seul (tout autre outil de vente) ; `null`, rien.
 */
export function achatDeLOutil(nom: string, args: Record<string, unknown>): 'tous' | 'marchand' | null {
  if (nom === 'subscribe_pro' || prendUnNumeroFourni(nom, args)) return 'tous';
  return OUTILS_DE_VENTE.has(nom) ? 'marchand' : null;
}

/** Le refus d'un appel qui ouvrirait une page de paiement, pour un client sans vente ; `null` sinon. */
export function refusSansVente(nom: string, args: Record<string, unknown>): string | null {
  return prendUnNumeroFourni(nom, args)
    ? 'Un numéro fourni par Messaging Me se prend dans la console Messaging Me. Ici, la personne branche son propre numéro : '
      + 'mode apporte, ou coexistence pour le garder dans l’application WhatsApp Business.'
    : null;
}

/** La description de la connexion du numéro, pour un client sans vente : ses seuls modes gratuits, sans prix. */
const CONNEXION_SANS_VENTE =
  'Returns the link that opens the connection page of the workspace\'s WhatsApp number, without going through the '
  + 'console, valid for one hour: the person goes through Meta\'s window there. `apporte`: the person\'s own number, used '
  + 'in no WhatsApp app; a number used in WhatsApp (the regular app, or the WhatsApp Business app) goes through '
  + '`coexistence`. `coexistence`: the person\'s own number, kept in the WhatsApp Business app on their phone; messages '
  + 'sent through Messaging Me are official templates billed by Meta, those typed in the app stay free. Without a Meta '
  + 'Business account, Meta\'s window creates it along the way. A number provided by Messaging Me is taken in the '
  + 'Messaging Me console. The connection is followed with watch_whatsapp_connection. Refused if the workspace already '
  + 'has a connected number, except `coexistence` for a number linked by QR code, which moves to the API on the same '
  + 'number.';

/** La description et le schéma d'un outil tels qu'un client sans vente les lit : sans les modes payants. */
export function varianteSansVente(nom: string, v: { description: string; entree: SchemaEntree }): { description: string; entree: SchemaEntree } {
  if (!OUTILS_A_MODE.has(nom)) return v;
  const proprietes = v.entree.properties ?? {};
  const mode = proprietes.mode;
  const entree = mode?.enum === undefined ? v.entree : {
    ...v.entree,
    properties: {
      ...proprietes,
      mode: {
        ...mode,
        enum: mode.enum.filter((m) => typeof m !== 'string' || !MODES_PAYANTS.has(m)),
        description: 'apporte: the person\'s own number; coexistence: the person\'s own number, kept in the WhatsApp Business app.',
      },
    },
  };
  return { description: nom === 'start_whatsapp_connection' ? CONNEXION_SANS_VENTE : v.description, entree };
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
