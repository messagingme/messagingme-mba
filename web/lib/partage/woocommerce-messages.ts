import { EXEMPLES_DONNEES, LIBELLES_DONNEES, type DonneeShopify } from './shopify-messages';

/**
 * LES MESSAGES DE COMMANDE WOOCOMMERCE, CE QUE LA CONSOLE ET LE SERVEUR PARTAGENT (plan 2026-12-06, lot 2, tâche 2) : les
 * deux automations, les données que chacune sait remplir, les textes proposés au branchement.
 *
 * 🔴 LES DONNÉES PORTENT LES NOMS DE CELLES DE SHOPIFY (`first_name`, `order_number`, `order_total`) : l'envoi du premier
 * bloc, ses variables de destinataire et le sélecteur de variable de la console les lisent déjà. Trois seulement, celles
 * qu'une commande WooCommerce porte TOUJOURS sans extension : aucun lien de suivi (l'extension de suivi est payante, la
 * donnée n'existe pas), aucun lien de commande (il porterait la clé d'accès de la commande).
 */

export const AUTOMATIONS_WOO = ['commande_payee', 'commande_expediee'] as const;
export type AutomationWoo = (typeof AUTOMATIONS_WOO)[number];

export const estAutomationWoo = (v: unknown): v is AutomationWoo =>
  typeof v === 'string' && (AUTOMATIONS_WOO as readonly string[]).includes(v);

export const DONNEES_WOO = ['first_name', 'order_number', 'order_total'] as const satisfies readonly DonneeShopify[];
export type DonneeWoo = (typeof DONNEES_WOO)[number];

/** Ce que chaque automation sait remplir : la commande entière arrive dans les deux cas. */
export const DONNEES_PAR_AUTOMATION_WOO: Readonly<Record<AutomationWoo, readonly DonneeWoo[]>> = {
  commande_payee: DONNEES_WOO,
  commande_expediee: DONNEES_WOO,
};

/** Les libellés des automations, dans la console, Campagnes et les e-mails. */
export const LIBELLES_AUTOMATIONS_WOO: Readonly<Record<AutomationWoo, readonly [string, string]>> = {
  commande_payee: ['Commande payée', 'Order paid'],
  commande_expediee: ['Commande expédiée', 'Order shipped'],
};

/** Les libellés et les exemples des données : ceux de Shopify, une seule source. */
export const LIBELLES_DONNEES_WOO: Readonly<Record<DonneeWoo, readonly [string, string]>> = {
  first_name: LIBELLES_DONNEES.first_name,
  order_number: LIBELLES_DONNEES.order_number,
  order_total: LIBELLES_DONNEES.order_total,
};
export const EXEMPLES_DONNEES_WOO: Readonly<Record<DonneeWoo, string>> = {
  first_name: EXEMPLES_DONNEES.first_name,
  order_number: EXEMPLES_DONNEES.order_number,
  order_total: EXEMPLES_DONNEES.order_total,
};

/**
 * LES MESSAGES STANDARD, proposés et soumis à Meta au branchement (Utility, prénom en tête). Ils finissent par une phrase :
 * Meta refuse un corps qui commence ou finit par une variable.
 */
export const TEXTES_PROPOSES_WOO: Readonly<Record<AutomationWoo, Readonly<Record<'fr' | 'en', string>>>> = {
  commande_payee: {
    fr: 'Bonjour {{first_name}}, merci pour votre commande {{order_number}} de {{order_total}}.\nNous la préparons et vous prévenons dès son expédition.\nÀ très vite !',
    en: 'Hello {{first_name}}, thank you for your order {{order_number}} of {{order_total}}.\nWe are preparing it and will let you know as soon as it ships.\nSee you soon!',
  },
  commande_expediee: {
    fr: 'Bonjour {{first_name}}, votre commande {{order_number}} est en route.\nMerci pour votre confiance.\nÀ très vite !',
    en: 'Hello {{first_name}}, your order {{order_number}} is on its way.\nThank you for your trust.\nSee you soon!',
  },
};
