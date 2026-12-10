/**
 * LES ZONES DE LA CONSOLE QUE LE CSM MONTRE (lot 4 du CSM virtuel, livraison 4.4), partagées par l'API (l'outil `montrer`,
 * la consigne) et la console (le cadre, la flèche tirée d'une phrase du CSM vers sa zone). Une liste FERMÉE : le modèle
 * ne nomme qu'une clé, jamais un sélecteur ni une adresse, et le panneau n'entoure que ce qu'elle désigne.
 * 🔴 Chaque repère vise un écran de la carte de la console (`ecran`, sa clé ; `null` : la page déjà ouverte, celle du oui)
 * à l'adresse `chemin`, et un `data-testid` qui EXISTE dans `web/` : `tests/csm-reperes.test.ts` vérifie les trois.
 */
export interface RepereCsm {
  /** Ce que le modèle nomme : l'argument de `montrer`, ou la cible d'un lien `[phrase](repere:cle)` de son texte. */
  cle: string;
  /** La clé de l'écran de la carte qui porte l'élément ; `null` : la page déjà ouverte (la page du oui). */
  ecran: string | null;
  /** L'adresse de cet écran, son onglet ou son volet compris (`?tab=credit`, `#integration-shopify`) ; `null` sans écran. */
  chemin: string | null;
  /** Le `data-testid` de l'élément, tel que l'écran le porte. */
  testid: string;
  /** Ce que le modèle lit : ce qu'est l'élément, et quand le montrer. */
  quoi: string;
}

export const REPERES_CSM: readonly RepereCsm[] = [
  {
    cle: 'brancher_numero', ecran: 'accueil', chemin: '/accueil', testid: 'accueil-sans-numero',
    quoi: 'la carte de l’Accueil qui reprend le branchement du numéro WhatsApp, quand l’espace n’en a pas encore',
  },
  {
    cle: 'activer_numero', ecran: 'accueil', chemin: '/accueil', testid: 'activer-numero',
    quoi: 'l’encadré de l’Accueil qui active chez Meta un numéro branché mais pas encore activé',
  },
  {
    cle: 'choisir_repondeur', ecran: 'accueil', chemin: '/accueil', testid: 'qui-repond',
    quoi: 'la carte « Qui répond au client » de l’Accueil : qui répond aujourd’hui (l’équipe, un agent IA, un scénario,'
      + ' l’agent de Meta, l’application) et où le changer ; montrez-la dès que vous parlez de qui répond',
  },
  {
    cle: 'recharger_credit_ia', ecran: 'offre', chemin: '/offre?tab=credit', testid: 'credit-recharger',
    quoi: 'la recharge du crédit IA, dans l’onglet Crédit IA de l’Offre (le paiement se fait chez Stripe)',
  },
  {
    cle: 'brancher_shopify', ecran: 'integrations', chemin: '/integrations#integration-shopify', testid: 'shopify-brancher',
    quoi: 'le branchement de la boutique Shopify, dans Intégrations (les clés de l’application de la boutique)',
  },
  {
    cle: 'brancher_woocommerce', ecran: 'integrations', chemin: '/integrations#integration-woocommerce', testid: 'woocommerce-brancher',
    quoi: 'le bouton « Brancher la boutique » de WooCommerce, dans Intégrations (l’écran « Approuver » de son WordPress suit)',
  },
  {
    cle: 'mettre_en_ligne', ecran: null, chemin: null, testid: 'mise-en-ligne-bouton',
    quoi: 'le bouton de la page du oui, qui met en ligne ; la console ouvre cette page et l’entoure d’elle-même quand l’outil prépare la mise en ligne, `montrer` le remontre',
  },
];

/** Le repère de cette clé, ou `undefined` (une clé inconnue ne vise rien). */
export function repereCsm(cle: string): RepereCsm | undefined {
  return REPERES_CSM.find((r) => r.cle === cle);
}
