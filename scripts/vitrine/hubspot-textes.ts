// Les pages d'intégration CRM du menu Solutions, écrites à la main, leur jumelle anglaise générée par `vitrine:anglais` :
// « Deep HubSpot integration » (2026-11-15, `site/solutions/deep-hubspot-integration/`), « Salesforce » (2026-11-18,
// `site/solutions/salesforce/`), « Dynamics 365 » (2026-12-04, `site/solutions/dynamics-365/`, le canal de Customer Insights -
// Journeys) et « Klaviyo » (2026-12-04, `site/solutions/klaviyo/`, l'outil e-mail de la boutique). Le menu Solutions (`entete.ts`), la page Solutions et `llms.txt` (`cas.ts`) les placent
// après les boutiques, dans l'ordre de `SOLUTIONS_CRM`.
export const HUBSPOT_SOLUTION = {
  icone: 'i-arrows-left-right',
  fr: {
    adresse: '/solutions/deep-hubspot-integration/',
    titre: 'Deep HubSpot integration',
    menu: 'WhatsApp au cœur de votre HubSpot',
    description: 'Chaque conversation WhatsApp remonte analysée dans HubSpot et devient une action.',
  },
  en: {
    adresse: '/en/solutions/deep-hubspot-integration/',
    titre: 'Deep HubSpot integration',
    menu: 'WhatsApp at the heart of your HubSpot',
    description: 'Every WhatsApp conversation comes back analyzed in HubSpot and becomes an action.',
  },
} as const;

export const SALESFORCE_SOLUTION = {
  icone: 'i-buildings',
  fr: {
    adresse: '/solutions/salesforce/',
    titre: 'Salesforce',
    menu: 'WhatsApp dans tout votre Salesforce',
    description: 'Marketing, ventes, service client : chaque conversation WhatsApp arrive dans Salesforce, analysée, et devient une action.',
  },
  en: {
    adresse: '/en/solutions/salesforce/',
    titre: 'Salesforce',
    menu: 'WhatsApp across your whole Salesforce',
    description: 'Marketing, sales, customer service: every WhatsApp conversation reaches Salesforce analyzed and becomes an action.',
  },
} as const;

export const DYNAMICS_SOLUTION = {
  icone: 'i-funnel',
  fr: {
    adresse: '/solutions/dynamics-365/',
    titre: 'Dynamics 365',
    menu: 'WhatsApp dans vos parcours Dynamics',
    description: 'WhatsApp devient un canal de vos parcours Customer Insights - Journeys, et chaque réponse revient dans la fiche du contact.',
  },
  en: {
    adresse: '/en/solutions/dynamics-365/',
    titre: 'Dynamics 365',
    menu: 'WhatsApp in your Dynamics journeys',
    description: 'WhatsApp becomes a channel of your Customer Insights - Journeys journeys, and every reply comes back to the contact record.',
  },
} as const;

export const KLAVIYO_SOLUTION = {
  icone: 'i-envelope',
  fr: {
    adresse: '/solutions/klaviyo/',
    titre: 'Klaviyo',
    menu: 'WhatsApp dans vos flows Klaviyo',
    description: 'Vos flows Klaviyo envoient des messages WhatsApp, vos segments deviennent des campagnes, et chaque réponse revient sur le profil.',
  },
  en: {
    adresse: '/en/solutions/klaviyo/',
    titre: 'Klaviyo',
    menu: 'WhatsApp in your Klaviyo flows',
    description: 'Your Klaviyo flows send WhatsApp messages, your segments become campaigns, and every reply comes back to the profile.',
  },
} as const;

// La page WooCommerce et PrestaShop (2026-12-15, recherche de mots-clés OpenSEO) : écrite à la main comme les pages CRM,
// rangée ici pour entrer dans le menu Solutions › Intégrations, le carrefour des solutions et llms.txt. PrestaShop y est
// annoncé « bientôt » tant que son connecteur n'existe pas (décision de Julien, 2026-12-15).
export const WOOCOMMERCE_PRESTASHOP_SOLUTION = {
  icone: 'i-cart',
  fr: {
    adresse: '/solutions/woocommerce-prestashop/',
    titre: 'WooCommerce et PrestaShop',
    menu: 'Commandes et expéditions sur WhatsApp',
    description: 'Vos clients WooCommerce reçoivent sur WhatsApp la confirmation de leur commande et son expédition, et peuvent y répondre. PrestaShop arrive bientôt.',
  },
  en: {
    adresse: '/en/solutions/woocommerce-prestashop/',
    titre: 'WooCommerce and PrestaShop',
    menu: 'Orders and shipping on WhatsApp',
    description: 'Your WooCommerce customers get their order confirmation and its shipping notice on WhatsApp, and can reply there. PrestaShop is coming soon.',
  },
} as const;

export const SOLUTIONS_CRM = [HUBSPOT_SOLUTION, SALESFORCE_SOLUTION, DYNAMICS_SOLUTION, KLAVIYO_SOLUTION, WOOCOMMERCE_PRESTASHOP_SOLUTION] as const;
