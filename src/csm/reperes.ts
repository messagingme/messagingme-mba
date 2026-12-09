import { CARTE_CONSOLE } from '../aide/carte-console';

/**
 * LES BOUTONS QUE LE CSM DE LA CONSOLE MONTRE (lot 4 du CSM virtuel, livraison 4.4) : ceux que la personne doit cliquer
 * elle-même (brancher le numéro, recharger le crédit IA, brancher une boutique, mettre en ligne). L'outil de séance
 * `montrer` ouvre l'écran du repère, et le panneau entoure son élément d'un cadre jusqu'au clic.
 * 🔴 Chaque repère vise un écran de `CARTE_CONSOLE` (ou aucun : la page du oui, ouverte avant par `emmener` avec
 * l'adresse que l'outil a rendue) et un `data-testid` qui EXISTE dans `web/` : `tests/csm-reperes.test.ts` vérifie les
 * deux, sinon le cadre attendrait un élément qu'aucun écran ne porte.
 */
export interface Repere {
  /** Ce que le modèle passe à `montrer`. */
  cle: string;
  /** L'écran de la carte qui porte l'élément ; `null` : la page déjà ouverte (la page du oui). */
  ecran: string | null;
  /** Ajouté à l'adresse de l'écran : l'onglet (`?tab=credit`) ou le volet à ouvrir (`#integration-shopify`). */
  suite?: string;
  /** Le `data-testid` de l'élément, tel que l'écran le porte. */
  testid: string;
  /** Ce que le modèle lit : ce qu'est l'élément, et quand le montrer. */
  quoi: string;
}

export const REPERES: readonly Repere[] = [
  {
    cle: 'brancher_numero', ecran: 'accueil', testid: 'accueil-sans-numero',
    quoi: 'la carte de l’Accueil qui reprend le branchement du numéro WhatsApp, quand l’espace n’en a pas encore',
  },
  {
    cle: 'activer_numero', ecran: 'accueil', testid: 'activer-numero',
    quoi: 'l’encadré de l’Accueil qui active chez Meta un numéro branché mais pas encore activé',
  },
  {
    cle: 'recharger_credit_ia', ecran: 'offre', suite: '?tab=credit', testid: 'credit-recharger',
    quoi: 'la recharge du crédit IA, dans l’onglet Crédit IA de l’Offre (le paiement se fait chez Stripe)',
  },
  {
    cle: 'brancher_shopify', ecran: 'integrations', suite: '#integration-shopify', testid: 'shopify-brancher',
    quoi: 'le branchement de la boutique Shopify, dans Intégrations (les clés de l’application de la boutique)',
  },
  {
    cle: 'brancher_woocommerce', ecran: 'integrations', suite: '#integration-woocommerce', testid: 'woocommerce-brancher',
    quoi: 'le bouton « Brancher la boutique » de WooCommerce, dans Intégrations (l’écran « Approuver » de son WordPress suit)',
  },
  {
    cle: 'mettre_en_ligne', ecran: null, testid: 'mise-en-ligne-bouton',
    quoi: 'le bouton de la page du oui, qui met en ligne ; ouvrez d’abord cette page (`emmener`, avec l’adresse que l’outil a rendue)',
  },
];

/** Le repère de cette clé, ou `undefined`. */
export function repere(cle: string): Repere | undefined {
  return REPERES.find((r) => r.cle === cle);
}

/** Le chemin de l'écran d'un repère, sa suite comprise ; `null` pour un repère sans écran (la page déjà ouverte). */
export function cheminDuRepere(r: Repere): string | null {
  if (r.ecran === null) return null;
  const ecran = CARTE_CONSOLE.find((e) => e.cle === r.ecran);
  return ecran === undefined ? null : `${ecran.href}${r.suite ?? ''}`;
}
