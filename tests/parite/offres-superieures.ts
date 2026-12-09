/**
 * LES ROUTES RÉSERVÉES AU BUSINESS ET À L'ENTREPRISE, ET CE QU'ELLES FONT (lot 1 du CSM virtuel, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-parite-criteres-et-offres.md`).
 *
 * 🔴 LA TABLE DES ADRESSES N'Y VOIT RIEN, ET C'EST VOULU, MAIS RIEN D'AUTRE NE LES LISTAIT. L'inventaire écarte ces
 * routes en MESURANT l'offre (un espace Pro reçoit 402 avant le handler), et le plan du lot 1 les renvoie au lot 7 ; or
 * aucune liste ne disait lesquelles, donc le lot 7 aurait dû les retrouver de mémoire. Cette table les nomme, une par une
 * (le grain est la méthode, comme pour les adresses), avec ce qu'un outil devra en exposer.
 *
 * `tests/parite-offres-superieures.test.ts` exige EXACTEMENT les routes que l'inventaire trouve fermées au Pro : une route
 * Business ou Entreprise ajoutée sans entrée casse la CI, une route rouverte au Pro doit sortir d'ici pour entrer dans
 * `ADRESSES`. Ce n'est pas une liste de travail du lot 1 : c'est celle du lot 7.
 *
 * Trois formes, comme la table du lot 1 (plan `docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`) : `quoi`, ce
 * qu'un outil devra exposer (la route attend sa livraison), `outils`, les outils qui la servent, et `exclue`, une route
 * qu'aucun outil ne servira, avec sa raison (livraison 7.4). Le test exige que chaque outil nommé existe et porte une
 * fonction d'offre fermée au Pro, comme la route, et qu'une exclusion dise pourquoi.
 * Une seule exception, écrite (livraison 7.13) : un outil OUVERT au Pro peut servir une route fermée quand il porte
 * aussi des réglages du Pro et pose lui-même la garde de l'offre (`ouvertAuPro`) ; il dit pourquoi, et nomme le test qui
 * prouve son refus hors offre (le test exige que ce fichier nomme l'outil et son refus `plan_required`).
 */

export type RouteOffreSuperieure =
  | { readonly quoi: string }
  | { readonly outils: readonly string[]; readonly ouvertAuPro?: { readonly pourquoi: string; readonly test: string } }
  | { readonly exclue: string };

const lot7 = (quoi: string): RouteOffreSuperieure => ({ quoi });
const outil = (...outils: string[]): RouteOffreSuperieure => ({ outils });
const outilOuvertAuPro = (pourquoi: string, test: string, ...outils: string[]): RouteOffreSuperieure => ({ outils, ouvertAuPro: { pourquoi, test } });
const exclue = (raison: string): RouteOffreSuperieure => ({ exclue: raison });
// Le RCS a ses outils (livraison 7.6), et son bloc de scénario est dans la recette (7.7), comme celui de l'agent de Meta
// (« Envoyer au MBA », livraison 7.5) ; les autres blocs qu'elle ne dit pas sont laissés à l'éditeur
// (`RESTE_A_L_EDITEUR`, `tests/parite/adresses.ts`).
// L'assistant de configuration de l'agent de Meta : chacune de ses opérations a son outil (livraisons 7.1 à 7.3).
const MBA_ASSISTANT = exclue('l’assistant de configuration de l’agent de Meta : Claude en tient lieu, chacune de ses opérations ayant son outil, comme pour l’assistant de l’agent IA au lot 1');
// Les publicités (livraison 7.14, décisions de Julien du 2026-12-09, plan `docs/superpowers/plans/2026-12-09-csm-lot7-publicites.md`).
const PUB_CONNEXION = exclue('la connexion du compte publicitaire est une connexion Facebook (son code, puis le choix du compte et de la Page dans la fenêtre de Meta) : elle reste à la console, comme le lien d’installation de HubSpot');
const PUB_DECONNEXION = exclue('la déconnexion du compte publicitaire reste à la console : sans connexion, le bouton pause d’une publicité qui diffuse ne marche plus, et l’écran le montre');
const PUB_DEPENSE = exclue('créer, publier ou relancer une publicité fait dépenser le budget du client chez Meta, et la création exige un visuel : boutons de la console seule (décision de Julien du 2026-12-09) ; Claude prépare des brouillons sans visuel');
const PUB_VIDEO = exclue('le dépôt d’une vidéo depuis l’ordinateur reste à la console : un brouillon de Claude n’a pas de visuel (décision de Julien du 2026-12-09)');
const AUDIENCE_DEPUIS_SEGMENT = exclue('créer une audience depuis un segment envoie les numéros des contacts chez Meta : console seule (décision de Julien du 2026-12-09) ; Claude lit les audiences et leur poussée');
// Salesforce et Batch restent dans la console seule (décision de Julien du 2026-12-08, plan `docs/superpowers/plans/2026-12-08-csm-lot7-chaine.md`).
const SALESFORCE = exclue('le connecteur Salesforce reste dans la console seule, sans outil pour Claude (décision de Julien du 2026-12-08)');
const BATCH = exclue('l’intégration Batch reste dans la console seule, sans outil pour Claude (décision de Julien du 2026-12-08)');
// Le bot d'aide de la console (livraison 7.13) : comme les assistants de configuration, Claude en tient lieu.
const AIDE = exclue('le bot d’aide de la console, son récapitulatif et ses fiches : Claude en tient lieu, comme pour les assistants de configuration ; le plugin porte la FAQ du produit, et les fiches publiques vivent dans le centre d’aide de la vitrine');
// Les règles des groupes (livraison 7.13) : servies par les réglages de l'Inbox, qui portent aussi des réglages du Pro.
const REGLES_POURQUOI = 'les deux règles des groupes vivent dans les réglages de l’Inbox, qui portent aussi des réglages du Pro : update_inbox_settings refuse de les écrire sans la fonction groupes, AVANT toute écriture ; get_inbox_settings les rend partout, sans effet en Pro, où il n’y a pas de groupe';
const REGLES_TEST = 'tests/mcp-affectation-groupes.test.ts';

export const OFFRES_SUPERIEURES: Readonly<Record<string, RouteOffreSuperieure>> = {

  // Les groupes de l'Inbox (livraison 7.13) : leurs outils, fonction `groupes`, et les membres par la liste COMPLÈTE
  // d'`update_group` (la console ajoute et retire un membre à la fois).
  'GET /groupes': outil('list_groups'),
  'POST /groupes': outil('create_group'),
  'PATCH /groupes/:groupeId': outil('update_group'),
  'DELETE /groupes/:groupeId': outil('delete_group'),
  'PUT /groupes/:groupeId/membres/:userId': outil('update_group'),
  'DELETE /groupes/:groupeId/membres/:userId': outil('update_group'),
  'GET /regles-affectation': outilOuvertAuPro(REGLES_POURQUOI, REGLES_TEST, 'get_inbox_settings'),
  'PATCH /regles-affectation': outilOuvertAuPro(REGLES_POURQUOI, REGLES_TEST, 'update_inbox_settings'),

  // le RCS (livraison 7.6) : le canal de l'Accueil et la bibliothèque de messages
  'GET /rcs-messages': outil('list_rcs_messages'),
  'POST /rcs-messages': outil('create_rcs_message'),
  'PATCH /rcs-messages/:id': outil('update_rcs_message'),
  'DELETE /rcs-messages/:id': outil('delete_rcs_message'),
  'GET /rcs/channel': outil('get_rcs_channel'),
  'POST /rcs/channel': outil('connect_rcs_channel'),
  'DELETE /rcs/channel': outil('disconnect_rcs_channel'),

  // l’intégration Batch
  'GET /integrations/batch': BATCH,
  'PUT /integrations/batch': BATCH,
  'DELETE /integrations/batch': BATCH,

  // le connecteur Salesforce
  'GET /integrations/salesforce': SALESFORCE,
  'PATCH /integrations/salesforce/actif': SALESFORCE,
  'POST /integrations/salesforce/connexion': SALESFORCE,
  'PUT /integrations/salesforce/reglages': SALESFORCE,
  'DELETE /integrations/salesforce': SALESFORCE,

  // Les statistiques de l'Entreprise (livraison 7.12) : la synthèse, les journées et le damier par l'outil de l'analyse,
  // déjà servi (`get_conversation_insights`), la liste et les compteurs d'un scénario par les outils du Performance Lab.
  'GET /stats/workflow/:workflowId': outil('get_scenario_stats'),
  'GET /stats/conversations/jours': outil('get_conversation_insights'),
  'GET /stats/conversations': outil('get_conversation_insights'),
  'GET /stats/conversations/nuage': outil('get_conversation_insights'),
  'GET /stats/conversations/list': outil('list_analyzed_conversations'),

  // la publication de l’agent de Meta (livraison 7.5) : l'aperçu, et l'envoi au oui d'un admin
  'GET /mba-publication': outil('get_meta_agent_publication'),
  'POST /mba-publication': outil('publish_meta_agent_tools'),

  // les outils de l’agent de Meta (blocs, serveurs MCP, activation)
  'GET /mba-outils': outil('list_meta_agent_tools'),
  'GET /mba-outils/blocs': outil('list_meta_agent_tool_blocks'),
  'GET /mba-outils/mcp': outil('list_meta_agent_mcp_tools'),
  'POST /mba-outils/mcp/:outilId': outil('add_meta_agent_mcp_tool'),
  'POST /mba-outils': outil('add_meta_agent_tool'),
  'PATCH /mba-outils/:outilId': outil('update_meta_agent_tool'),
  'DELETE /mba-outils/:outilId': outil('delete_meta_agent_tool'),
  'PUT /mba-outils/:outilId/actif': outil('reactivate_meta_agent_tool'),

  // les publicités Click-to-WhatsApp
  'GET /pubs/connexion': outil('get_ads_state'),
  'POST /pubs/connexion/echange': PUB_CONNEXION,
  'POST /pubs/connexion/choix': PUB_CONNEXION,
  'GET /pubs': outil('list_ads'),
  'GET /pubs/brouillons': outil('list_ad_drafts'),
  'GET /pubs/brouillons/:id': outil('get_ad_draft'),
  'POST /pubs/brouillons': outil('create_ad_draft'),
  'PUT /pubs/brouillons/:id': outil('update_ad_draft'),
  'DELETE /pubs/brouillons/:id': outil('delete_ad_draft'),
  'POST /pubs/videos': PUB_VIDEO,
  'POST /pubs/videos/:sessionId/morceaux': PUB_VIDEO,
  'POST /pubs/videos/:sessionId/fin': PUB_VIDEO,
  'GET /pubs/videos/:videoId': PUB_VIDEO,
  'GET /pubs/audiences': outil('list_ad_audiences'),
  'POST /pubs/audiences': AUDIENCE_DEPUIS_SEGMENT,
  'GET /pubs/audiences/listes': outil('list_segment_audiences'),
  'POST /pubs': PUB_DEPENSE,
  'POST /pubs/:id/publier': PUB_DEPENSE,
  'GET /pubs/:id': outil('get_ad'),
  'POST /pubs/:id/pause': outil('pause_ad'),
  'POST /pubs/:id/reprendre': PUB_DEPENSE,
  'POST /pubs/:id/archiver': outil('set_ad_archived'),
  'POST /pubs/:id/desarchiver': outil('set_ad_archived'),
  'DELETE /pubs/connexion': PUB_DECONNEXION,

  // l’assistant de configuration de l’agent de Meta
  'GET /mba/assistant': MBA_ASSISTANT,
  'DELETE /mba/assistant': MBA_ASSISTANT,
  'POST /mba/assistant': MBA_ASSISTANT,
  'POST /mba/assistant/appliquer': MBA_ASSISTANT,

  // le bot d’aide de la console et ses fiches
  'POST /aide': AIDE,
  'POST /aide/recap': AIDE,
  'GET /aide/fiches/:cle': AIDE,

  // Les tableaux enregistrés d'Analytics > Mes tableaux (livraison 7.12) : la route écrit avec ou sans `id`, deux outils.
  'GET /workflow-reports': outil('list_scenario_reports'),
  'POST /workflow-reports': outil('create_scenario_report', 'update_scenario_report'),
  'DELETE /workflow-reports/:id': outil('delete_scenario_report'),

  // HubSpot
  // Les automations HubSpot (livraison 7.9) : les MÊMES fonctions que l'écran Automation > HubSpot.
  'GET /hubspot/lignes': outil('list_hubspot_lines'),
  'POST /hubspot/lignes': outil('create_hubspot_line'),
  'PUT /hubspot/lignes/:id': outil('set_hubspot_line'),
  'DELETE /hubspot/lignes/:id': outil('delete_hubspot_line'),

  // Channels Me
  // La chaîne WhatsApp (livraison 7.11) : les MÊMES fonctions que le menu Chaîne ; un post part au oui.
  'GET /channels-me/connection': outil('get_channel_state'),
  'PUT /channels-me/connection': outil('connect_channel'),
  'DELETE /channels-me/connection': outil('disconnect_channel'),
  'POST /channels-me/connection/test': outil('connect_channel'),
  'GET /channels-me/links': outil('list_channel_links'),
  'POST /channels-me/links': outil('create_channel_link'),
  'GET /channels-me/links/conversations': outil('list_channel_links'),
  'POST /channels-me/links/:id/disable': outil('set_channel_link'),
  'POST /channels-me/links/:id/enable': outil('set_channel_link'),
  'GET /channels-me/posts': outil('list_channel_posts'),
  'POST /channels-me/posts': outil('prepare_channel_post'),
  'POST /channels-me/activation-request': outil('request_channel_activation'),

  // HubSpot
  // Les listes à importer et les champs importés (livraison 7.10) : les MÊMES fonctions que la console.
  'GET /hubspot/lists': outil('list_hubspot_lists'),
  'POST /hubspot/import': outil('import_hubspot_list'),
  // Le lien d'installation (livraison 7.8) : l'Entreprise seule, comme sa route.
  'POST /hubspot/install-link': outil('connect_hubspot'),
  'GET /hubspot/champs': outil('get_hubspot_fields'),
  'PUT /hubspot/champs': outil('set_hubspot_fields'),
  'GET /hubspot/deal-stages': outil('get_hubspot_deal_stages'),

  // l’agent de Meta (Meta Business Agent)
  'GET /mba-budget': outil('get_meta_agent_budget'),
  'PUT /mba-budget': outil('set_meta_agent_budget'),
  'GET /mba-insights': outil('get_meta_agent_stats'),
  'GET /mba/:phoneNumberId/completion': outil('get_meta_agent'),
  'GET /mba/:phoneNumberId/messages': outil('get_meta_agent'),
  'GET /mba/:phoneNumberId/status': outil('get_meta_agent'),
  'PATCH /mba/:phoneNumberId/settings': outil('update_meta_agent_settings'),
  'PUT /mba/:phoneNumberId/rollout': outil('set_meta_agent_active'),
  'GET /mba/:phoneNumberId/business-info': outil('get_meta_agent_business_info'),
  'PATCH /mba/:phoneNumberId/business-info': outil('update_meta_agent_business_info'),
  'GET /mba/:phoneNumberId/faq': outil('list_meta_agent_faq'),
  'POST /mba/:phoneNumberId/faq': outil('add_meta_agent_faq'),
  'PUT /mba/:phoneNumberId/faq/:faqId': outil('update_meta_agent_faq'),
  'DELETE /mba/:phoneNumberId/faq/:faqId': outil('delete_meta_agent_faq'),
  'POST /mba/:phoneNumberId/faq/preview': outil('preview_meta_agent_faq_import'),
  'POST /mba/:phoneNumberId/faq/import': outil('import_meta_agent_faq'),
  'GET /mba/:phoneNumberId/skills': outil('list_meta_agent_skills'),
  'POST /mba/:phoneNumberId/skills': outil('add_meta_agent_skill'),
  'PUT /mba/:phoneNumberId/skills/:skillId': outil('update_meta_agent_skill'),
  'DELETE /mba/:phoneNumberId/skills/:skillId': outil('delete_meta_agent_skill'),
  'GET /mba/:phoneNumberId/messages-interactifs': outil('list_meta_agent_interactive_messages'),
  'POST /mba/:phoneNumberId/messages-interactifs': outil('create_meta_agent_interactive_message'),
  'PUT /mba/:phoneNumberId/messages-interactifs/:messageId': outil('update_meta_agent_interactive_message'),
  'DELETE /mba/:phoneNumberId/messages-interactifs/:messageId': outil('delete_meta_agent_interactive_message'),
  'GET /mba/:phoneNumberId/websites': outil('list_meta_agent_websites'),
  'POST /mba/:phoneNumberId/websites': outil('add_meta_agent_website'),
  'DELETE /mba/:phoneNumberId/websites/:websiteId': outil('delete_meta_agent_website'),
  'GET /mba/:phoneNumberId/files': outil('list_meta_agent_files'),
  'POST /mba/:phoneNumberId/files': outil('add_meta_agent_file'),
  'DELETE /mba/:phoneNumberId/files/:fileId': outil('delete_meta_agent_file'),
  'POST /mba/:phoneNumberId/test': outil('test_meta_agent'),
  'GET /mba/:phoneNumberId/test/essais': outil('list_meta_agent_tests'),
  'PUT /mba-activation': outil('set_meta_agent_active'),
};
