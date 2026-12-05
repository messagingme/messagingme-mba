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
 */

export type RouteOffreSuperieure =
  | { readonly quoi: string }
  | { readonly outils: readonly string[] }
  | { readonly exclue: string };

const lot7 = (quoi: string): RouteOffreSuperieure => ({ quoi });
const outil = (...outils: string[]): RouteOffreSuperieure => ({ outils });
const exclue = (raison: string): RouteOffreSuperieure => ({ exclue: raison });
// L'agent de Meta et le RCS emportent au lot 7 leurs blocs de scénario, que la recette ne dit pas (B10, livraison 8e) ;
// les autres blocs qu'elle ne dit pas sont laissés à l'éditeur (`RESTE_A_L_EDITEUR`, `tests/parite/adresses.ts`).
// L'assistant de configuration de l'agent de Meta : chacune de ses opérations a son outil (livraisons 7.1 à 7.3).
const MBA_ASSISTANT = exclue('l’assistant de configuration de l’agent de Meta : Claude en tient lieu, chacune de ses opérations ayant son outil, comme pour l’assistant de l’agent IA au lot 1');
// Les routes de l'agent de Meta sont servies (livraisons 7.1 à 7.4), sauf sa publication (livraison 7.5). Son bloc de
// scénario « Envoyer au MBA », que la recette ne dit pas, n'a aucune route : il voyage avec elle, et `RESTE_A_L_EDITEUR`
// le renvoie ici.
const MBA_PUBLICATION = lot7('la publication de l’agent de Meta ; et l’envoi au MBA d’un scénario (son bloc « Envoyer au MBA »), que la recette ne dit pas');
const PUBS = lot7('les publicités Click-to-WhatsApp : connexion du compte publicitaire, brouillons, vidéos, audiences, publication et cycle de vie');
const AUDIENCES_SEGMENT = lot7('les audiences publicitaires construites depuis un segment de contacts : la création chez Meta et le suivi de leur poussée');
const CHANNELS_ME = lot7('Channels Me : connexion, liens, publications et demande d’activation');
const SALESFORCE = lot7('le connecteur Salesforce');
const BATCH = lot7('l’intégration Batch');
const HUBSPOT = lot7('HubSpot : les automations, les listes à importer, le lien d’installation, la correspondance des champs et les étapes de vente');
const RCS = lot7('le RCS : le canal et ses messages enregistrés ; et le bloc « Message RCS » d’un scénario, que la recette ne dit pas');
const STATS = lot7('les statistiques des conversations et des parcours des offres supérieures');
const RAPPORTS = lot7('les rapports programmés des parcours');
const GROUPES = lot7('les groupes de l’Inbox (Compte & équipe) et leurs membres : servis dès leur livraison par list_groups, create_group, update_group et delete_group (plan du 2026-12-02, lot 2)');
const AIDE = lot7('le bot d’aide de la console et ses fiches');
const REGLES_AFFECTATION = lot7('les deux règles de réaffectation de l’Inbox (Paramètres > Général) : servies dès leur livraison par get_inbox_settings et update_inbox_settings (agents_can_reassign, managers_outside_groups), plan du 2026-12-02, lot 3');

export const OFFRES_SUPERIEURES: Readonly<Record<string, RouteOffreSuperieure>> = {

  // les groupes de l’Inbox
  'GET /groupes': GROUPES,
  'POST /groupes': GROUPES,
  'PATCH /groupes/:groupeId': GROUPES,
  'DELETE /groupes/:groupeId': GROUPES,
  'PUT /groupes/:groupeId/membres/:userId': GROUPES,
  'DELETE /groupes/:groupeId/membres/:userId': GROUPES,
  'GET /regles-affectation': REGLES_AFFECTATION,
  'PATCH /regles-affectation': REGLES_AFFECTATION,

  // le RCS
  'GET /rcs-messages': RCS,
  'POST /rcs-messages': RCS,
  'PATCH /rcs-messages/:id': RCS,
  'DELETE /rcs-messages/:id': RCS,
  'GET /rcs/channel': RCS,
  'POST /rcs/channel': RCS,
  'DELETE /rcs/channel': RCS,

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

  // les statistiques des conversations et des parcours des offres supérieures
  'GET /stats/workflow/:workflowId': STATS,
  'GET /stats/conversations/jours': STATS,
  'GET /stats/conversations': STATS,
  'GET /stats/conversations/nuage': STATS,
  'GET /stats/conversations/list': STATS,

  // la publication de l’agent de Meta
  'GET /mba-publication': MBA_PUBLICATION,
  'POST /mba-publication': MBA_PUBLICATION,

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
  'GET /pubs/connexion': PUBS,
  'POST /pubs/connexion/echange': PUBS,
  'POST /pubs/connexion/choix': PUBS,
  'GET /pubs': PUBS,
  'GET /pubs/brouillons': PUBS,
  'GET /pubs/brouillons/:id': PUBS,
  'POST /pubs/brouillons': PUBS,
  'PUT /pubs/brouillons/:id': PUBS,
  'DELETE /pubs/brouillons/:id': PUBS,
  'POST /pubs/videos': PUBS,
  'POST /pubs/videos/:sessionId/morceaux': PUBS,
  'POST /pubs/videos/:sessionId/fin': PUBS,
  'GET /pubs/videos/:videoId': PUBS,
  'GET /pubs/audiences': PUBS,
  'POST /pubs/audiences': AUDIENCES_SEGMENT,
  'GET /pubs/audiences/listes': AUDIENCES_SEGMENT,
  'POST /pubs': PUBS,
  'POST /pubs/:id/publier': PUBS,
  'GET /pubs/:id': PUBS,
  'POST /pubs/:id/pause': PUBS,
  'POST /pubs/:id/reprendre': PUBS,
  'POST /pubs/:id/archiver': PUBS,
  'POST /pubs/:id/desarchiver': PUBS,
  'DELETE /pubs/connexion': PUBS,

  // l’assistant de configuration de l’agent de Meta
  'GET /mba/assistant': MBA_ASSISTANT,
  'DELETE /mba/assistant': MBA_ASSISTANT,
  'POST /mba/assistant': MBA_ASSISTANT,
  'POST /mba/assistant/appliquer': MBA_ASSISTANT,

  // le bot d’aide de la console et ses fiches
  'POST /aide': AIDE,
  'POST /aide/recap': AIDE,
  'GET /aide/fiches/:cle': AIDE,

  // les rapports programmés des parcours
  'GET /workflow-reports': RAPPORTS,
  'POST /workflow-reports': RAPPORTS,
  'DELETE /workflow-reports/:id': RAPPORTS,

  // HubSpot
  'GET /hubspot/lignes': HUBSPOT,
  'POST /hubspot/lignes': HUBSPOT,
  'PUT /hubspot/lignes/:id': HUBSPOT,
  'DELETE /hubspot/lignes/:id': HUBSPOT,

  // Channels Me
  'GET /channels-me/connection': CHANNELS_ME,
  'PUT /channels-me/connection': CHANNELS_ME,
  'DELETE /channels-me/connection': CHANNELS_ME,
  'POST /channels-me/connection/test': CHANNELS_ME,
  'GET /channels-me/links': CHANNELS_ME,
  'POST /channels-me/links': CHANNELS_ME,
  'GET /channels-me/links/conversations': CHANNELS_ME,
  'POST /channels-me/links/:id/disable': CHANNELS_ME,
  'POST /channels-me/links/:id/enable': CHANNELS_ME,
  'GET /channels-me/posts': CHANNELS_ME,
  'POST /channels-me/posts': CHANNELS_ME,
  'POST /channels-me/activation-request': CHANNELS_ME,

  // HubSpot
  'GET /hubspot/lists': HUBSPOT,
  'POST /hubspot/import': HUBSPOT,
  'POST /hubspot/install-link': HUBSPOT,
  'GET /hubspot/champs': HUBSPOT,
  'PUT /hubspot/champs': HUBSPOT,
  'GET /hubspot/deal-stages': HUBSPOT,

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
