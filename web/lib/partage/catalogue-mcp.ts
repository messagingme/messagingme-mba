/** Faits mécaniques du catalogue MCP, communs aux handlers et à la documentation publique. */
export type ScopeMcp = 'mcp:read' | 'mcp:write';

export const CATALOGUE_MCP = {
  list_conversations: { scope: 'mcp:read' },
  get_conversation: { scope: 'mcp:read' },
  /**
   * Une lecture, ouverte à une clé et à toutes les offres. Sa traduction (`translate_to`, B10, livraison 8b) dépense le
   * crédit IA : l'outil la refuse sans personne et hors de l'Inbox de l'offre (relecture de la 8b), comme les outils qui
   * le dépensent, la lecture restant telle quelle.
   */
  get_messages: { scope: 'mcp:read' },
  wait_for_messages: { scope: 'mcp:read' },
  get_message_status: { scope: 'mcp:read' },
  get_message_stats: { scope: 'mcp:read' },
  get_campaign_stats: { scope: 'mcp:read' },
  get_conversation_insights: { scope: 'mcp:read' },
  get_ai_stats: { scope: 'mcp:read' },
  /** Le chiffre d'affaires attribué aux envois WhatsApp (Shopify, plan 2026-10-30) : des agrégats, toutes offres. */
  get_revenue_stats: { scope: 'mcp:read' },
  /**
   * Les chiffres du reste de la console (lot 1 du CSM virtuel, B10, livraison 7f-1) : des lectures. Les contacts d'un code
   * d'échec sont les lignes que `list_delivery_errors` rend déjà à une clé. 🔴 Le journal d'audit, au nom d'une personne :
   * ses détails gardent ce que `list_webhook_endpoints`, `list_api_keys` et `list_authorized_apps` lui réservent (l'adresse
   * entière d'un webhook sortant, qui porte le jeton d'un Make ou d'un Zapier, les clés d'API et leurs droits, les
   * applications autorisées), les refus de connexion des administrateurs et les adresses d'anciens membres.
   */
  get_template_stats: { scope: 'mcp:read' },
  get_error_stats: { scope: 'mcp:read' },
  list_error_contacts: { scope: 'mcp:read' },
  get_team_performance: { scope: 'mcp:read' },
  get_assignment_performance: { scope: 'mcp:read' },
  get_roi_stats: { scope: 'mcp:read' },
  get_reachability_stats: { scope: 'mcp:read' },
  get_audit_log: { scope: 'mcp:read', exigePersonne: true },
  /**
   * Le Performance Lab (lot 7 du CSM, livraison 7.12) : la liste des conversations analysées et les compteurs d'un scénario,
   * des lectures ; les tableaux de Mes tableaux, écrits au nom d'une personne, comme les segments enregistrés.
   */
  list_analyzed_conversations: { scope: 'mcp:read' },
  get_scenario_stats: { scope: 'mcp:read' },
  list_scenario_reports: { scope: 'mcp:read' },
  create_scenario_report: { scope: 'mcp:write', exigePersonne: true },
  update_scenario_report: { scope: 'mcp:write', exigePersonne: true },
  delete_scenario_report: { scope: 'mcp:write', exigePersonne: true },
  search_contacts: { scope: 'mcp:read' },
  get_contact: { scope: 'mcp:read' },
  /** Bloquer un contact (2026-10-22) : une décision qui coupe la relation avec un client, signée d'une personne. */
  block_contact: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Supprimer des contacts en masse (2026-10-26) : un aperçu, puis l'effacement, irréversible, que Claude fait lui-même au
   * nom d'une personne, jamais d'une clé. L'aperçu n'efface rien, mais il est du scope d'écriture, comme
   * `prepare_campaign`.
   */
  prepare_contacts_deletion: { scope: 'mcp:write', exigePersonne: true },
  delete_contacts: { scope: 'mcp:write', exigePersonne: true },
  list_members: { scope: 'mcp:read' },
  reply_in_open_window: { scope: 'mcp:write' },
  send_message: { scope: 'mcp:write' },
  tag_conversation: { scope: 'mcp:write' },
  assign_conversation: { scope: 'mcp:write' },
  // L'Inbox depuis Claude (B10, livraison 2a) : les marques comme ses boutons, ouvertes aux opérateurs et à une clé ; la
  // transcription dépense le crédit IA du client, donc une personne, comme les autres outils qui le dépensent (une clé
  // branchée sur un agent qui lit des messages de clients s'exposerait à une injection) ; les réglages, une personne.
  update_conversation: { scope: 'mcp:write' },
  transcribe_message: { scope: 'mcp:write', exigePersonne: true },
  /** Le fichier d'un message (B10, livraison 2c) : une lecture, comme `get_messages` et le média de l'API publique. */
  get_message_media: { scope: 'mcp:read' },
  get_inbox_settings: { scope: 'mcp:read' },
  update_inbox_settings: { scope: 'mcp:write', exigePersonne: true },
  /** Effacer les messages d'une conversation (B10, livraison 2b) : au oui d'un admin, préparé au nom d'une personne. */
  erase_conversation_messages: { scope: 'mcp:write', exigePersonne: true },
  /** Prendre et rendre la main sur un fil (2026-10-22), sans personne exigée : `reply_in_open_window` prend déjà le fil. */
  control_conversation: { scope: 'mcp:write' },
  list_widgets: { scope: 'mcp:read' },
  list_scenarios: { scope: 'mcp:read' },
  /**
   * Les scénarios par leur recette (spec 2026-11-02-scenarios-api) : une écriture sans brouillon publie, donc écrit à de
   * vrais contacts, et un brouillon se met en ligne sur le clic d'un admin : au nom d'une personne, jamais d'une clé.
   */
  get_scenario: { scope: 'mcp:read' },
  /** Jouer un scénario pour un contact fictif (lot 1 du CSM virtuel, B6) : une lecture, rien n'est envoyé ni écrit. */
  simulate_scenario: { scope: 'mcp:read' },
  /**
   * Le lien de test, le déroulé d'un contact et les deux journaux d'erreurs (lot 1 du CSM virtuel, B6b) : des lectures.
   * Le lien de test au nom d'une personne : il fait jouer le brouillon sur le téléphone de qui envoie le mot.
   */
  get_scenario_test_link: { scope: 'mcp:read', exigePersonne: true },
  get_contact_journey: { scope: 'mcp:read' },
  list_delivery_errors: { scope: 'mcp:read' },
  list_system_errors: { scope: 'mcp:read' },
  create_scenario: { scope: 'mcp:write', exigePersonne: true },
  update_scenario: { scope: 'mcp:write', exigePersonne: true },
  delete_scenario: { scope: 'mcp:write', exigePersonne: true },
  rename_scenario: { scope: 'mcp:write', exigePersonne: true },
  send_scenario_to_contact: { scope: 'mcp:write', exigePersonne: true },
  /**
   * L'éditeur de scénario (lot 1 du CSM virtuel, B10, livraison 7e-1) : la copie et l'annulation d'une publication
   * programmée au nom d'une personne ; l'essai d'une Fonction JS aussi, du code du client tournant chez nous ; l'état des
   * modèles d'un scénario, lu par toute connexion, comme le scénario.
   */
  duplicate_scenario: { scope: 'mcp:write', exigePersonne: true },
  test_js_function: { scope: 'mcp:read', exigePersonne: true },
  get_scenario_templates: { scope: 'mcp:read' },
  cancel_scheduled_publication: { scope: 'mcp:write', exigePersonne: true },
  /**
   * La médiathèque (lot 1 du CSM virtuel, B10, livraison 7e-2) : la lire, par toute connexion ; y déposer un fichier, qui
   * est servi publiquement sous notre adresse, ou en retirer un, au nom d'une personne.
   */
  list_media: { scope: 'mcp:read' },
  add_media: { scope: 'mcp:write', exigePersonne: true },
  delete_media: { scope: 'mcp:write', exigePersonne: true },
  /** Les versions publiées d'un scénario (lot 1 du CSM virtuel, B3) : une lecture. */
  list_scenario_versions: { scope: 'mcp:read' },
  /**
   * Le oui de mise en ligne (lot 1 du CSM virtuel, B2) : la proposition, au nom d'une personne, et sa lecture. Aucun
   * outil ne clique : le clic passe par la page de la console, sous la session d'un admin.
   */
  propose_go_live: { scope: 'mcp:write', exigePersonne: true },
  get_go_live: { scope: 'mcp:read' },
  create_widget: { scope: 'mcp:write' },
  update_widget: { scope: 'mcp:write' },
  /** Supprimer une bulle (B10, livraison 7e-2) : au oui d'un admin, préparé au nom d'une personne (son code est à reposer). */
  delete_widget: { scope: 'mcp:write', exigePersonne: true },
  get_plan: { scope: 'mcp:read' },
  get_setup_state: { scope: 'mcp:read' },
  list_agents: { scope: 'mcp:read' },
  get_agent: { scope: 'mcp:read' },
  create_agent: { scope: 'mcp:write', exigePersonne: true },
  update_agent: { scope: 'mcp:write', exigePersonne: true },
  /** Les limites d'une conversation de l'agent (2026-10-23) : elles s'écrivent dans la fiche, au nom d'une personne. */
  set_agent_limits: { scope: 'mcp:write', exigePersonne: true },
  set_agent_tools: { scope: 'mcp:write', exigePersonne: true },
  // Les réglages de l'agent IA (B10, livraison 3a) : les lectures ouvertes à une clé comme `get_agent` ; les écritures,
  // au nom d'une personne, comme les autres réglages d'un agent (l'activation d'un outil porte son activateur).
  list_agent_tool_library: { scope: 'mcp:read' },
  /** Poser un outil à cible sur un agent (B10, livraison 7g-3) : inactif, au nom d'une personne, comme `set_agent_tools`. */
  add_agent_tool: { scope: 'mcp:write', exigePersonne: true },
  update_agent_tool: { scope: 'mcp:write', exigePersonne: true },
  list_agent_tests: { scope: 'mcp:read' },
  get_settings_history: { scope: 'mcp:read' },
  get_ai_disclosure: { scope: 'mcp:read' },
  set_ai_disclosure: { scope: 'mcp:write', exigePersonne: true },
  get_agent_usage: { scope: 'mcp:read' },
  /** Supprimer un agent IA (B10, livraison 3b) : au oui d'un admin, préparé au nom d'une personne. */
  delete_agent: { scope: 'mcp:write', exigePersonne: true },
  /** Les systèmes connectés des agents (B10, livraison 4a) : la clé ne passe jamais par Claude, les écritures signent. */
  // Une sortie vers un tiers se lit au nom d'une personne, comme la liste des webhooks : adresses et identifiant OAuth.
  list_connector_systems: { scope: 'mcp:read', exigePersonne: true },
  create_connector_system: { scope: 'mcp:write', exigePersonne: true },
  update_connector_system: { scope: 'mcp:write', exigePersonne: true },
  delete_connector_system: { scope: 'mcp:write', exigePersonne: true },
  test_connector_system: { scope: 'mcp:write', exigePersonne: true },
  /** Les appels des systèmes connectés et leur branchement sur un agent (B10, livraison 4b) : au nom d'une personne. */
  list_connector_calls: { scope: 'mcp:read', exigePersonne: true },
  create_connector_call: { scope: 'mcp:write', exigePersonne: true },
  update_connector_call: { scope: 'mcp:write', exigePersonne: true },
  delete_connector_call: { scope: 'mcp:write', exigePersonne: true },
  test_connector_call: { scope: 'mcp:write', exigePersonne: true },
  attach_connector_call: { scope: 'mcp:write', exigePersonne: true },
  /** Les serveurs MCP des agents et leurs outils importés (B10, livraison 4c) : au nom d'une personne, la clé jamais. */
  // Une sortie vers un tiers se lit au nom d'une personne, comme les systèmes connectés.
  list_mcp_servers: { scope: 'mcp:read', exigePersonne: true },
  create_mcp_server: { scope: 'mcp:write', exigePersonne: true },
  delete_mcp_server: { scope: 'mcp:write', exigePersonne: true },
  list_mcp_server_tools: { scope: 'mcp:read', exigePersonne: true },
  preview_mcp_import: { scope: 'mcp:write', exigePersonne: true },
  import_mcp_tools: { scope: 'mcp:write', exigePersonne: true },
  update_mcp_tool: { scope: 'mcp:write', exigePersonne: true },
  set_mcp_tool_proposed: { scope: 'mcp:write', exigePersonne: true },
  activate_agent: { scope: 'mcp:write', exigePersonne: true },
  set_default_responder: { scope: 'mcp:write', exigePersonne: true },
  test_agent: { scope: 'mcp:write', exigePersonne: true },
  list_knowledge: { scope: 'mcp:read' },
  add_knowledge: { scope: 'mcp:write', exigePersonne: true },
  delete_knowledge: { scope: 'mcp:write', exigePersonne: true },
  update_knowledge: { scope: 'mcp:write', exigePersonne: true },
  preview_site: { scope: 'mcp:read', exigePersonne: true },
  import_site: { scope: 'mcp:write', exigePersonne: true },
  import_document_text: { scope: 'mcp:write', exigePersonne: true },
  set_transfer_mode: { scope: 'mcp:write', exigePersonne: true },
  set_business_hours: { scope: 'mcp:write', exigePersonne: true },
  /** Les heures d'ouverture et le fuseau, lus (B10, livraison 7e-2) : par toute connexion, comme `get_inbox_settings`. */
  get_business_hours: { scope: 'mcp:read' },
  set_agent_action: { scope: 'mcp:write', exigePersonne: true },
  delete_agent_action: { scope: 'mcp:write', exigePersonne: true },
  get_credit: { scope: 'mcp:read' },
  buy_credit: { scope: 'mcp:write', exigePersonne: true },
  /** La clé de l'application et le paiement du Pro (spec offres v2) : ce qu'une Free ne fait plus dans la console. */
  create_api_key: { scope: 'mcp:write', exigePersonne: true },
  subscribe_pro: { scope: 'mcp:write', exigePersonne: true },
  /** L'option ligne de crédit prise depuis Claude (plan 2026-11-13), avant la connexion du numéro. */
  take_credit_line: { scope: 'mcp:write', exigePersonne: true },
  return_number_at_plan_end: { scope: 'mcp:write', exigePersonne: true },
  /** Les factures et le tarif réel, et les gestes payants de l'offre au oui d'un admin (B10, livraison 6a). */
  get_billing: { scope: 'mcp:read', exigePersonne: true },
  /** Le budget mensuel des messages WhatsApp (lot 4 du budget) : le lire, ou le régler en administrateur. */
  get_message_budget: { scope: 'mcp:read' },
  set_message_budget: { scope: 'mcp:write', exigePersonne: true },
  change_plan_quantity: { scope: 'mcp:write', exigePersonne: true },
  set_pro_cancellation: { scope: 'mcp:write', exigePersonne: true },
  start_pro_now: { scope: 'mcp:write', exigePersonne: true },
  /** Le compte (B10, livraison 6b) : réservé à une personne, comme les pages de la console qu'il sert. */
  list_api_keys: { scope: 'mcp:read', exigePersonne: true },
  revoke_api_key: { scope: 'mcp:write', exigePersonne: true },
  list_authorized_apps: { scope: 'mcp:read', exigePersonne: true },
  revoke_authorized_app: { scope: 'mcp:write', exigePersonne: true },
  get_email_preferences: { scope: 'mcp:read', exigePersonne: true },
  set_email_preferences: { scope: 'mcp:write', exigePersonne: true },
  rename_workspace: { scope: 'mcp:write', exigePersonne: true },
  // L'équipe (B10, livraison 6c) : ce qui donne accès à l'espace et le retrait, préparés au oui ; le reste, direct.
  invite_member: { scope: 'mcp:write', exigePersonne: true },
  rename_member: { scope: 'mcp:write', exigePersonne: true },
  set_member_role: { scope: 'mcp:write', exigePersonne: true },
  set_member_disabled: { scope: 'mcp:write', exigePersonne: true },
  remove_member: { scope: 'mcp:write', exigePersonne: true },
  // Les groupes de l'Inbox (plan du 2026-12-02, lot 2) : les gestes de la carte Groupes, au nom de la personne.
  list_groups: { scope: 'mcp:read', exigePersonne: true },
  create_group: { scope: 'mcp:write', exigePersonne: true },
  update_group: { scope: 'mcp:write', exigePersonne: true },
  delete_group: { scope: 'mcp:write', exigePersonne: true },
  // Le numéro (B10, livraison 6d) : ce que la déconnexion coupera se lit ; délier, relier et déconnecter se préparent.
  get_disconnection_impact: { scope: 'mcp:read', exigePersonne: true },
  set_number_link: { scope: 'mcp:write', exigePersonne: true },
  disconnect_number: { scope: 'mcp:write', exigePersonne: true },
  get_number_subscription: { scope: 'mcp:read' },
  manage_number_subscription: { scope: 'mcp:write', exigePersonne: true },
  resubscribe_number: { scope: 'mcp:write', exigePersonne: true },
  start_whatsapp_connection: { scope: 'mcp:write', exigePersonne: true },
  watch_whatsapp_connection: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Les prérequis d'une mise en service (lot 1 du CSM virtuel, B7), tous au nom d'une personne : l'état du compte est
   * une lecture que la console réserve aux admins ; le code, l'activation et le Support appellent Meta ou écrivent à
   * l'équipe.
   */
  get_account_status: { scope: 'mcp:read', exigePersonne: true },
  request_number_code: { scope: 'mcp:write', exigePersonne: true },
  activate_number: { scope: 'mcp:write', exigePersonne: true },
  contact_support: { scope: 'mcp:write', exigePersonne: true },
  create_webhook_endpoint: { scope: 'mcp:write', exigePersonne: true },
  send_test_event: { scope: 'mcp:write', exigePersonne: true },
  list_webhook_endpoints: { scope: 'mcp:read', exigePersonne: true },
  get_webhook_deliveries: { scope: 'mcp:read', exigePersonne: true },
  replay_webhook_delivery: { scope: 'mcp:write', exigePersonne: true },
  /** Rejouer d'un coup les échecs d'une adresse (B10, livraison 7e-2) : au nom d'une personne, comme le rejeu d'un envoi. */
  replay_failed_deliveries: { scope: 'mcp:write', exigePersonne: true },
  /** Modifier et supprimer une adresse (2026-10-22) : la Free n'a qu'une adresse, et plus de console pour la changer. */
  update_webhook_endpoint: { scope: 'mcp:write', exigePersonne: true },
  delete_webhook_endpoint: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Les webhooks ENTRANTS (lot 1 du CSM virtuel, B10, livraison 7a), tous au nom d'une personne, comme l'écran qui les
   * réserve aux admins : l'adresse porte le code qui ouvre la porte, et le dernier contenu reçu des données de contact.
   */
  list_incoming_webhooks: { scope: 'mcp:read', exigePersonne: true },
  get_incoming_webhook: { scope: 'mcp:read', exigePersonne: true },
  create_incoming_webhook: { scope: 'mcp:write', exigePersonne: true },
  update_incoming_webhook: { scope: 'mcp:write', exigePersonne: true },
  delete_incoming_webhook: { scope: 'mcp:write', exigePersonne: true },
  set_incoming_webhook_secret: { scope: 'mcp:write', exigePersonne: true },
  erase_incoming_webhook_payload: { scope: 'mcp:write', exigePersonne: true },
  /**
   * L'e-mail (lot 1 du CSM virtuel, B10, livraison 7b), au nom d'une personne, comme ses écrans, réservés aux admins : une
   * boîte envoie au nom de l'entreprise, un modèle part aux contacts.
   */
  list_email_accounts: { scope: 'mcp:read', exigePersonne: true },
  update_email_account: { scope: 'mcp:write', exigePersonne: true },
  delete_email_account: { scope: 'mcp:write', exigePersonne: true },
  test_email_account: { scope: 'mcp:write', exigePersonne: true },
  list_email_templates: { scope: 'mcp:read', exigePersonne: true },
  create_email_template: { scope: 'mcp:write', exigePersonne: true },
  update_email_template: { scope: 'mcp:write', exigePersonne: true },
  delete_email_template: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Les formulaires WhatsApp (lot 1 du CSM virtuel, B10, livraison 7c) : lus par toute connexion, comme les scénarios ;
   * écrits au nom d'une personne, la publication et le retrait d'un formulaire publié au clic d'un administrateur.
   */
  list_whatsapp_forms: { scope: 'mcp:read' },
  get_whatsapp_form: { scope: 'mcp:read' },
  create_whatsapp_form: { scope: 'mcp:write', exigePersonne: true },
  update_whatsapp_form: { scope: 'mcp:write', exigePersonne: true },
  duplicate_whatsapp_form: { scope: 'mcp:write', exigePersonne: true },
  refresh_whatsapp_forms: { scope: 'mcp:write', exigePersonne: true },
  publish_whatsapp_form: { scope: 'mcp:write', exigePersonne: true },
  delete_whatsapp_form: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Les automations (lot 1 du CSM virtuel, B10, livraison 7d) : lues par toute connexion, comme les scénarios qu'elles
   * lancent ; écrites au nom d'une personne, l'allumage et tout changement d'une automation allumée au clic d'un admin.
   */
  list_automations: { scope: 'mcp:read' },
  create_automation: { scope: 'mcp:write', exigePersonne: true },
  update_automation: { scope: 'mcp:write', exigePersonne: true },
  delete_automation: { scope: 'mcp:write', exigePersonne: true },
  list_templates: { scope: 'mcp:read' },
  get_template_status: { scope: 'mcp:read' },
  /**
   * Une personne OAuth, jamais une clé d'API (décision du 2026-10-09) : une injection dans un message client pourrait
   * faire créer des modèles en boucle et épuiser le plafond du compte WhatsApp. L'API REST garde son droit explicite
   * `templates:write`.
   */
  create_template: { scope: 'mcp:write', exigePersonne: true },
  /** Corriger et supprimer un modèle (2026-10-22), pour la même raison que la création : une personne, jamais une clé. */
  update_template: { scope: 'mcp:write', exigePersonne: true },
  /**
   * La marque « un document par destinataire » d'un modèle (lot C du plan du 2026-12-18), comme `PATCH /v1/templates` :
   * une personne, pour la même raison que la création.
   */
  set_template_per_recipient_document: { scope: 'mcp:write', exigePersonne: true },
  delete_template: { scope: 'mcp:write', exigePersonne: true },
  /** Un envoi facturé à un contact exige également une personne OAuth. */
  send_template_to_contact: { scope: 'mcp:write', exigePersonne: true },
  /** Les campagnes depuis l'assistant (2026-10-20) : trouver les contacts d'une cible, une lecture. */
  find_contacts: { scope: 'mcp:read' },
  tag_contacts: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Les segments enregistrés (B10, livraison 7g-5) : des critères gardés sous un nom, que la cible commune applique
   * (`saved_segment`). Les lire, comme `find_contacts` les applique, sans personne ; les écrire, au nom d'une personne.
   */
  list_saved_segments: { scope: 'mcp:read' },
  create_saved_segment: { scope: 'mcp:write', exigePersonne: true },
  update_saved_segment: { scope: 'mcp:write', exigePersonne: true },
  delete_saved_segment: { scope: 'mcp:write', exigePersonne: true },
  prepare_campaign: { scope: 'mcp:write', exigePersonne: true },
  launch_campaign: { scope: 'mcp:write', exigePersonne: true },
  /** Les freins et la reprise (2026-10-22) : la reprise passe par un code, puis par `launch_campaign`. */
  control_campaign: { scope: 'mcp:write', exigePersonne: true },
  /**
   * La gestion des campagnes (B10, livraison 5a) : les lire comme `get_campaign_stats` (une lecture sans personne), les
   * ranger au nom d'une personne ; le renvoi à un destinataire part sur le oui d'un admin.
   */
  list_campaigns: { scope: 'mcp:read' },
  get_campaign: { scope: 'mcp:read' },
  list_campaign_failures: { scope: 'mcp:read' },
  archive_campaign: { scope: 'mcp:write', exigePersonne: true },
  delete_campaign: { scope: 'mcp:write', exigePersonne: true },
  retry_campaign_recipient: { scope: 'mcp:write', exigePersonne: true },
  /** Les champs depuis l'assistant (2026-10-20). */
  list_fields: { scope: 'mcp:read' },
  create_field: { scope: 'mcp:write', exigePersonne: true },
  set_contact_field: { scope: 'mcp:write', exigePersonne: true },
  /** Le reste des champs, des étiquettes et la création d'un contact (lot 1 du CSM virtuel, B10, livraison 1a). */
  get_field_usage: { scope: 'mcp:read' },
  update_field: { scope: 'mcp:write', exigePersonne: true },
  delete_field: { scope: 'mcp:write', exigePersonne: true },
  list_tags: { scope: 'mcp:read' },
  /** Déclarer une étiquette sans la poser (B10, livraison 7g-1). */
  create_tag: { scope: 'mcp:write', exigePersonne: true },
  rename_tag: { scope: 'mcp:write', exigePersonne: true },
  delete_tag: { scope: 'mcp:write', exigePersonne: true },
  create_contact: { scope: 'mcp:write', exigePersonne: true },
  /** Le nom d'une fiche et ses champs vidés (B10, livraison 7g-4) : l'écriture de la fiche, au nom d'une personne. */
  update_contact: { scope: 'mcp:write', exigePersonne: true },
  preview_contacts_import: { scope: 'mcp:read' },
  import_contacts: { scope: 'mcp:write', exigePersonne: true },
  list_unsubscribed_contacts: { scope: 'mcp:read' },
  list_possible_refusals: { scope: 'mcp:read' },
  list_blocked_contacts: { scope: 'mcp:read' },
  get_contact_history: { scope: 'mcp:read' },
  get_contact_report: { scope: 'mcp:read' },
  // L'export RGPD se trace au nom de son auteur : une personne, jamais une clé d'API.
  export_contact_history: { scope: 'mcp:read', exigePersonne: true },
  // L'appel prévenu à chaque désabonnement : la console le réserve aux administrateurs, jusqu'à sa lecture (des données
  // de contact partent chez ce tiers). Le choix passe au oui (B10, livraison 1c).
  get_optout_push: { scope: 'mcp:read', exigePersonne: true },
  set_optout_push: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Le consentement posé en masse (B10, livraison 7g-4) : au oui d'un admin, préparé au nom d'une personne. Un accord se
   * déclare au nom de celle qui prépare, et un désabonnement part aux outils branchés du client.
   */
  set_contacts_consent: { scope: 'mcp:write', exigePersonne: true },
  /** Le connecteur Shopify (2026-10-21) : les quatre exigent une personne nommée, la lecture comprise. */
  connect_shopify: { scope: 'mcp:write', exigePersonne: true },
  set_shopify_message: { scope: 'mcp:write', exigePersonne: true },
  get_shopify_state: { scope: 'mcp:read', exigePersonne: true },
  disconnect_shopify: { scope: 'mcp:write', exigePersonne: true },
  /** L'import des clients abonnés (lot 3, 2026-10-22) : compter, puis importer ce que le marchand a choisi. */
  preview_shopify_customers: { scope: 'mcp:read', exigePersonne: true },
  import_shopify_customers: { scope: 'mcp:write', exigePersonne: true },
  /** Le rattrapage des commandes (segments Shopify enrichis, lot 5 ; 24 mois en Pro, lot 7a) : compter, lancer, suivre. */
  preview_shopify_order_history: { scope: 'mcp:read', exigePersonne: true },
  import_shopify_order_history: { scope: 'mcp:write', exigePersonne: true },
  get_shopify_order_history: { scope: 'mcp:read', exigePersonne: true },
  /**
   * La synchronisation des étiquettes des clients Shopify (segments Shopify enrichis, lot 6b) : l'allumer et la lancer, ou
   * l'éteindre ; `get_shopify_state` en dit l'état et les étiquettes lues.
   */
  sync_shopify_customer_tags: { scope: 'mcp:write', exigePersonne: true },
  /**
   * La reprise de la boutique, le retrait de l'attestation et les achats d'une fiche (B10, livraison 7f-2) : au nom d'une
   * personne, comme tout le connecteur.
   */
  resume_shopify_store: { scope: 'mcp:write', exigePersonne: true },
  withdraw_shopify_consent: { scope: 'mcp:write', exigePersonne: true },
  get_shopify_purchases: { scope: 'mcp:read', exigePersonne: true },
  /**
   * L'intégration Klaviyo (lot B, livraison B2) : les MÊMES gestes que Tools > Intégrations > Klaviyo, au nom d'une
   * personne, comme le connecteur Shopify (la clé privée et l'attestation du consentement des profils), Pro et au-delà.
   */
  get_klaviyo_state: { scope: 'mcp:read', exigePersonne: true },
  connect_klaviyo: { scope: 'mcp:write', exigePersonne: true },
  disconnect_klaviyo: { scope: 'mcp:write', exigePersonne: true },
  sync_klaviyo_segments: { scope: 'mcp:write', exigePersonne: true },
  /**
   * HubSpot (lot 7 du CSM, livraison 7.8) : les MÊMES gestes que Tools > Intégrations > HubSpot et l'Accueil, au nom d'une
   * personne comme Klaviyo et le RCS. Relier passe par le lien que l'outil rend et qu'un administrateur du portail approuve.
   */
  get_hubspot_state: { scope: 'mcp:read', exigePersonne: true },
  connect_hubspot: { scope: 'mcp:write', exigePersonne: true },
  set_hubspot_features: { scope: 'mcp:write', exigePersonne: true },
  set_hubspot_inbox: { scope: 'mcp:write', exigePersonne: true },
  set_hubspot_sync: { scope: 'mcp:write', exigePersonne: true },
  disconnect_hubspot: { scope: 'mcp:write', exigePersonne: true },
  // Les automations HubSpot (livraison 7.9) : l'écran Automation > HubSpot, dès le Business, au nom d'une personne.
  list_hubspot_lines: { scope: 'mcp:read', exigePersonne: true },
  get_hubspot_deal_stages: { scope: 'mcp:read', exigePersonne: true },
  create_hubspot_line: { scope: 'mcp:write', exigePersonne: true },
  set_hubspot_line: { scope: 'mcp:write', exigePersonne: true },
  delete_hubspot_line: { scope: 'mcp:write', exigePersonne: true },
  // Les champs importés et les listes HubSpot (livraison 7.10) : Tools > Intégrations > HubSpot et l'import d'une liste,
  // l'Entreprise seule, au nom d'une personne.
  get_hubspot_fields: { scope: 'mcp:read', exigePersonne: true },
  set_hubspot_fields: { scope: 'mcp:write', exigePersonne: true },
  list_hubspot_lists: { scope: 'mcp:read', exigePersonne: true },
  import_hubspot_list: { scope: 'mcp:write', exigePersonne: true },
  // La chaîne WhatsApp (lot 7 du CSM, livraison 7.11) : le menu Chaîne, au nom d'une personne ; un post part au oui.
  get_channel_state: { scope: 'mcp:read', exigePersonne: true },
  connect_channel: { scope: 'mcp:write', exigePersonne: true },
  disconnect_channel: { scope: 'mcp:write', exigePersonne: true },
  list_channel_links: { scope: 'mcp:read', exigePersonne: true },
  create_channel_link: { scope: 'mcp:write', exigePersonne: true },
  set_channel_link: { scope: 'mcp:write', exigePersonne: true },
  list_channel_posts: { scope: 'mcp:read', exigePersonne: true },
  prepare_channel_post: { scope: 'mcp:write', exigePersonne: true },
  request_channel_activation: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Les publicités Click-to-WhatsApp (lot 7 du CSM, livraison 7.14) : au nom d'une personne, lectures comprises, comme les
   * autres intégrations. Créer, publier et relancer une pub n'ont pas d'outil (décision de Julien du 2026-12-09).
   */
  get_ads_state: { scope: 'mcp:read', exigePersonne: true },
  list_ads: { scope: 'mcp:read', exigePersonne: true },
  get_ad: { scope: 'mcp:read', exigePersonne: true },
  pause_ad: { scope: 'mcp:write', exigePersonne: true },
  set_ad_archived: { scope: 'mcp:write', exigePersonne: true },
  list_ad_audiences: { scope: 'mcp:read', exigePersonne: true },
  list_segment_audiences: { scope: 'mcp:read', exigePersonne: true },
  list_ad_drafts: { scope: 'mcp:read', exigePersonne: true },
  get_ad_draft: { scope: 'mcp:read', exigePersonne: true },
  create_ad_draft: { scope: 'mcp:write', exigePersonne: true },
  update_ad_draft: { scope: 'mcp:write', exigePersonne: true },
  delete_ad_draft: { scope: 'mcp:write', exigePersonne: true },
  /**
   * Le RCS (lot 7 du CSM, livraison 7.6) : le canal de l'Accueil et la bibliothèque de messages, l'Entreprise seule, au nom
   * d'une personne comme Klaviyo (la clé du fournisseur passe par `connect_rcs_channel`, essayée puis chiffrée, jamais rendue).
   */
  get_rcs_channel: { scope: 'mcp:read', exigePersonne: true },
  connect_rcs_channel: { scope: 'mcp:write', exigePersonne: true },
  disconnect_rcs_channel: { scope: 'mcp:write', exigePersonne: true },
  list_rcs_messages: { scope: 'mcp:read', exigePersonne: true },
  create_rcs_message: { scope: 'mcp:write', exigePersonne: true },
  update_rcs_message: { scope: 'mcp:write', exigePersonne: true },
  delete_rcs_message: { scope: 'mcp:write', exigePersonne: true },
  /**
   * L'intégration WooCommerce (lot 2, temps 2b) : les MÊMES gestes que la carte et l'écran Automation, au nom d'une personne,
   * comme Shopify, toutes les offres. Aucune clé ne passe par Claude : le marchand approuve chez WordPress.
   */
  get_woocommerce_state: { scope: 'mcp:read', exigePersonne: true },
  connect_woocommerce: { scope: 'mcp:write', exigePersonne: true },
  set_woocommerce_automation: { scope: 'mcp:write', exigePersonne: true },
  disconnect_woocommerce: { scope: 'mcp:write', exigePersonne: true },
  preview_woocommerce_order_history: { scope: 'mcp:read', exigePersonne: true },
  import_woocommerce_order_history: { scope: 'mcp:write', exigePersonne: true },
  get_woocommerce_order_history: { scope: 'mcp:read', exigePersonne: true },
  /**
   * L'intégration Calendly (tâche 9 du plan Calendly) : son état seul, au nom d'une personne comme la carte, réservée aux
   * admins. Brancher et débrancher restent dans la console : un jeton ne passe jamais par une conversation.
   */
  get_calendly_state: { scope: 'mcp:read', exigePersonne: true },
  /**
   * L'intégration Google Sheets (tâche 8 du plan Google Sheets) : son état et les onglets d'une Sheet choisie, au nom d'une
   * personne comme la carte, réservée aux admins. Connecter un compte et choisir une Sheet restent dans la console.
   */
  get_google_sheets_state: { scope: 'mcp:read', exigePersonne: true },
  /**
   * L'agent de Meta (lot 7 du CSM, livraison 7.1), Business et Entreprise : les MÊMES gestes que ses onglets Vue
   * d'ensemble, Informations, FAQ, Compétences et Tester. Les lectures sont ouvertes à toute connexion, comme
   * `list_knowledge` ; les écritures et l'essai se font au nom d'une personne, comme les formulaires de la console.
   */
  get_meta_agent: { scope: 'mcp:read' },
  get_meta_agent_business_info: { scope: 'mcp:read' },
  update_meta_agent_business_info: { scope: 'mcp:write', exigePersonne: true },
  list_meta_agent_faq: { scope: 'mcp:read' },
  add_meta_agent_faq: { scope: 'mcp:write', exigePersonne: true },
  update_meta_agent_faq: { scope: 'mcp:write', exigePersonne: true },
  delete_meta_agent_faq: { scope: 'mcp:write', exigePersonne: true },
  /** L'aperçu d'un import va chercher une page quand la source est une adresse : au nom d'une personne, comme `preview_site`. */
  preview_meta_agent_faq_import: { scope: 'mcp:read', exigePersonne: true },
  import_meta_agent_faq: { scope: 'mcp:write', exigePersonne: true },
  list_meta_agent_skills: { scope: 'mcp:read' },
  add_meta_agent_skill: { scope: 'mcp:write', exigePersonne: true },
  update_meta_agent_skill: { scope: 'mcp:write', exigePersonne: true },
  delete_meta_agent_skill: { scope: 'mcp:write', exigePersonne: true },
  test_meta_agent: { scope: 'mcp:write', exigePersonne: true },
  list_meta_agent_tests: { scope: 'mcp:read' },
  /**
   * Le reste de sa connaissance (livraison 7.2) : ses messages interactifs, ses sites et ses documents, mêmes règles. Un
   * document se dépose depuis une adresse publique, que le serveur télécharge comme `add_media`.
   */
  list_meta_agent_interactive_messages: { scope: 'mcp:read' },
  create_meta_agent_interactive_message: { scope: 'mcp:write', exigePersonne: true },
  update_meta_agent_interactive_message: { scope: 'mcp:write', exigePersonne: true },
  delete_meta_agent_interactive_message: { scope: 'mcp:write', exigePersonne: true },
  list_meta_agent_websites: { scope: 'mcp:read' },
  add_meta_agent_website: { scope: 'mcp:write', exigePersonne: true },
  delete_meta_agent_website: { scope: 'mcp:write', exigePersonne: true },
  list_meta_agent_files: { scope: 'mcp:read' },
  add_meta_agent_file: { scope: 'mcp:write', exigePersonne: true },
  delete_meta_agent_file: { scope: 'mcp:write', exigePersonne: true },
  /** Ses réglages, son interrupteur, son plafond de dépense et son tableau des 30 jours (livraison 7.3). */
  update_meta_agent_settings: { scope: 'mcp:write', exigePersonne: true },
  set_meta_agent_active: { scope: 'mcp:write', exigePersonne: true },
  get_meta_agent_budget: { scope: 'mcp:read' },
  set_meta_agent_budget: { scope: 'mcp:write', exigePersonne: true },
  get_meta_agent_stats: { scope: 'mcp:read' },
  list_meta_agent_tools: { scope: 'mcp:read' },
  list_meta_agent_tool_blocks: { scope: 'mcp:read' },
  list_meta_agent_mcp_tools: { scope: 'mcp:read' },
  add_meta_agent_mcp_tool: { scope: 'mcp:write', exigePersonne: true },
  add_meta_agent_tool: { scope: 'mcp:write', exigePersonne: true },
  update_meta_agent_tool: { scope: 'mcp:write', exigePersonne: true },
  delete_meta_agent_tool: { scope: 'mcp:write', exigePersonne: true },
  reactivate_meta_agent_tool: { scope: 'mcp:write', exigePersonne: true },
  set_meta_agent_hand_off_mode: { scope: 'mcp:write', exigePersonne: true },
  // L'agent de Meta, livraison 7.5 du lot 7 : l'aperçu de son envoi chez Meta, et l'envoi au oui d'un admin.
  get_meta_agent_publication: { scope: 'mcp:read' },
  publish_meta_agent_tools: { scope: 'mcp:write', exigePersonne: true },
} as const satisfies Record<string, { scope: ScopeMcp; exigePersonne?: true }>;

export type NomOutilMcp = keyof typeof CATALOGUE_MCP;

/** Les handlers fournissent l'implémentation ; cette fiche leur donne leurs droits et leur nom. */
export function ficheOutilMcp<N extends NomOutilMcp>(nom: N) {
  return { nom, ...CATALOGUE_MCP[nom] };
}

export const MAX_MESSAGES_MCP = 50;
/**
 * Contacts au plus par suppression en masse (`prepare_contacts_deletion`, `delete_contacts`, plan du 2026-10-26) : une
 * sélection plus grande est refusée, jamais tronquée. Mille, pas cinq mille (relecture du lot) : la purge est UNE
 * transaction et l'audit écrit une ligne par fiche, des durées que personne n'a mesurées derrière le proxy et son délai.
 * Et les fiches que montre l'aperçu.
 */
export const MAX_FICHES_PAR_SUPPRESSION = 1000;
export const FICHES_DE_L_APERCU = 10;
/**
 * Contacts au plus par consentement posé en masse (`set_contacts_consent`, B10, livraison 7g-4) : figés par identifiant à
 * la préparation, comme une suppression ; une cible plus grande est refusée, jamais tronquée.
 */
export const MAX_FICHES_PAR_CONSENTEMENT = 1000;
/** Nombre de fiches que l'ajout en bloc via MCP peut déposer en une fois. */
export const MAX_FICHES_PAR_AJOUT = 50;
