// scripts/vitrine/jumelles-en.ts
// Chaque page française et sa jumelle anglaise, à part : l'en-tête, les pages et le registre des langues la lisent tous.
import { jumellesAide } from './aide-pages';

/** Chaque page française et sa jumelle anglaise : les liens internes d'une page anglaise y passent. */
export const JUMELLES: Readonly<Record<string, string>> = {
  '/': '/en/',
  '/fonctionnalites/whatsapp-et-rcs/': '/en/features/whatsapp-and-rcs/',
  '/fonctionnalites/campagnes-et-scenarios/': '/en/features/campaigns-and-scenarios/',
  '/fonctionnalites/csm-virtuel/': '/en/features/virtual-csm/',
  '/fonctionnalites/chaines-whatsapp/': '/en/features/whatsapp-channels/',
  '/fonctionnalites/conversations-en-actions/': '/en/features/conversations-into-actions/',
  '/fonctionnalites/publicites-click-to-whatsapp/': '/en/features/click-to-whatsapp-ads/',
  '/fonctionnalites/pilotage-des-couts/': '/en/features/cost-control/',
  '/fonctionnalites/inbox-partagee/': '/en/features/shared-inbox/',
  '/solutions/': '/en/solutions/',
  '/tarifs/': '/en/pricing/',
  // Le tunnel du numéro WhatsApp (2026-10-30) : ses deux langues viennent de `tunnel-textes.ts` (npm run vitrine:cas).
  '/demarrer/': '/en/get-started/',
  '/integrations/': '/en/integrations/',
  // La page « Avec votre IA » (écrite à la main dans ses deux langues), et depuis le 2026-12-16 le carrefour de la doc
  // développeurs, qui a repris l'adresse /developpeurs/ (traduit par l'outil).
  '/buildwithyourai/': '/en/buildwithyourai/',
  '/developpeurs/': '/en/developers/',
  '/developpeurs/compte-meta-business/': '/en/developers/meta-business-account/',
  '/solutions/saas-et-app-builders/': '/en/solutions/saas-and-app-builders/',
  '/solutions/transport-et-mobilites/': '/en/solutions/transport-and-mobility/',
  '/solutions/enseignement-superieur/': '/en/solutions/higher-education/',
  '/solutions/assurance/': '/en/solutions/insurance/',
  '/solutions/voyage-et-tourisme/': '/en/solutions/travel-and-tourism/',
  '/solutions/shopify/': '/en/solutions/shopify-stores/',
  '/solutions/deep-hubspot-integration/': '/en/solutions/deep-hubspot-integration/',
  '/solutions/salesforce/': '/en/solutions/salesforce/',
  '/solutions/dynamics-365/': '/en/solutions/dynamics-365/',
  '/solutions/klaviyo/': '/en/solutions/klaviyo/',
  '/solutions/woocommerce-prestashop/': '/en/solutions/woocommerce-prestashop/',
  '/cas-d-usage/rappels-rendez-vous/': '/en/use-cases/appointment-reminders/',
  '/cas-d-usage/notifications-de-commande/': '/en/use-cases/order-notifications/',
  '/cas-d-usage/prise-de-rendez-vous/': '/en/use-cases/appointment-booking/',
  '/cas-d-usage/accueil-activation-saas/': '/en/use-cases/saas-onboarding-activation/',
  '/cas-d-usage/relance-paiement-echoue/': '/en/use-cases/failed-payment-recovery/',
  '/cas-d-usage/support-ia-relais-humain/': '/en/use-cases/ai-support-human-handover/',
  '/cas-d-usage/bulle-whatsapp-site-lovable/': '/en/use-cases/whatsapp-bubble-lovable-site/',
  '/contact/': '/en/contact/',
  '/contact/merci/': '/en/contact/thanks/',
  // Le livre blanc des écoles (2026-10-28) : le PDF reste en français, la page anglaise le dit.
  '/livre-blanc/whatsapp-education/': '/en/white-paper/whatsapp-education/',
  '/livre-blanc/whatsapp-education/merci/': '/en/white-paper/whatsapp-education/thanks/',
  // Où Shopify mène le marchand après « Installer » (l'`application_url` de l'app que la skill shopify crée).
  '/shopify/installe/': '/en/shopify/installed/',
  // La même page pour le parcours de la console (conception 2026-10-22) : « revenez dans votre console ».
  '/shopify/console/': '/en/shopify/console/',
  // Le Centre de confiance (2026-11-12) : sécurité, RGPD, AI Act et sous-traitants.
  '/confiance/': '/en/trust/',
  '/confiance/rgpd/': '/en/trust/gdpr/',
  '/confiance/ia/': '/en/trust/ai-act/',
  '/confiance/sous-traitants/': '/en/trust/subprocessors/',
  // Les guides (2026-11-24, plan docs/superpowers/plans/2026-11-24-guides-vitrine.md) : le hub et ses articles.
  '/guides/': '/en/guides/',
  '/comparatif-rcs-sms-whatsapp/': '/en/rcs-sms-whatsapp-comparison/',
  '/opt-in-whatsapp/': '/en/whatsapp-opt-in/',
  '/facturation-messages-whatsapp/': '/en/whatsapp-message-pricing/',
  '/api-whatsapp-gratuite/': '/en/free-whatsapp-api/',
  '/coexistence-whatsapp/': '/en/whatsapp-coexistence/',
  // Le guide MCP WhatsApp (2026-12-15, recherche de mots-clés OpenSEO : « mcp whatsapp »).
  '/mcp-whatsapp/': '/en/whatsapp-mcp/',
  // Le guide Chatbot WhatsApp (2026-12-15, même recherche : « bot whatsapp », « chatbot whatsapp »).
  '/chatbot-whatsapp/': '/en/whatsapp-chatbot/',
  // Le guide Serveur MCP (2026-12-16, recherche OpenSEO : « mcp server » et « serveur mcp », difficulté 3 en France).
  '/serveur-mcp/': '/en/mcp-server/',
  // Le comparatif Evolution API, Z-API ou API officielle (2026-12-16, pilote portugais : « evolution api » 22 200 recherches au Brésil).
  '/evolution-api-z-api/': '/en/evolution-api-z-api/',
  // La page produit de l'API (lot 3) : dans Ressources, juste après la documentation développeurs.
  '/api-whatsapp-business/': '/en/whatsapp-business-api/',
  // L'offre marque blanche (2026-12-24) : la page des agences, qui mène à l'inscription (`signup?offre=agence`).
  '/agences/': '/en/agencies/',
  '/tarifs/agences/': '/en/pricing/agencies/',
  // Les outils gratuits (2026-12-15) : lien wa.me, QR code et bulle, calculés dans le navigateur.
  '/outils/lien-whatsapp/': '/en/tools/whatsapp-link/',
  // Une page par recherche (2026-12-15, volumes OpenSEO : « qr code whatsapp » 720, « widget whatsapp » 90), même outil.
  '/outils/qr-code-whatsapp/': '/en/tools/whatsapp-qr-code/',
  '/outils/widget-whatsapp/': '/en/tools/whatsapp-widget/',
  // Le simulateur de coûts (2026-12-15) : la grille de Meta en euros, copie datée (npm run vitrine:grille).
  '/outils/simulateur-couts-whatsapp/': '/en/tools/whatsapp-cost-calculator/',
  // Le carrefour des outils gratuits (2026-12-16), en tête de leur cascade dans Ressources.
  '/outils/': '/en/tools/',
  // Le globe des clients (2026-12-25) : les pays allumés viennent de l'API, en direct ; le lien est en pied de page.
  '/nos-clients-dans-le-monde/': '/en/our-customers-worldwide/',
  // Le centre d'aide : ses deux langues viennent des fiches et de leur version anglaise (npm run vitrine:aide).
  ...jumellesAide(),
};
