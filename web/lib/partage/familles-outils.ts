/**
 * Les outils du serveur MCP, rangés par famille (Julien, 2026-10-21), pour le README du plugin, la page Boutiques Shopify
 * de la vitrine et la page Serveur MCP de la console, qui les lit d'ici (`web/lib/partage/`, comme le catalogue, depuis le
 * 2026-10-31). `tests/plugin-readme.test.ts`
 * exige que chaque outil du catalogue figure dans une famille, et dans une seule : un outil ajouté sans y être rangé rend
 * la CI rouge, au lieu de manquer en silence au README.
 * Le README du plugin prend `titre.en`. Écrits en `{ fr, en }`, ces titres entrent dans les traductions de la console
 * (`npm run console:langues`) : le tableau des outils par formule les montre dans le tunnel.
 */
import type { NomOutilMcp } from './catalogue-mcp';

export const FAMILLES_OUTILS: ReadonlyArray<{ readonly titre: { readonly fr: string; readonly en: string }; readonly outils: readonly NomOutilMcp[] }> = [
  { titre: { fr: 'Mise en service et offre', en: 'Setup and plan' }, outils: ['get_setup_state', 'get_plan', 'get_message_budget', 'set_message_budget', 'subscribe_pro', 'take_credit_line', 'get_credit', 'buy_credit', 'get_billing', 'change_plan_quantity', 'set_pro_cancellation', 'start_pro_now', 'create_api_key', 'list_api_keys', 'revoke_api_key', 'list_authorized_apps', 'revoke_authorized_app', 'get_email_preferences', 'set_email_preferences', 'rename_workspace', 'list_members', 'invite_member', 'rename_member', 'set_member_role', 'set_member_disabled', 'remove_member', 'list_groups', 'create_group', 'update_group', 'delete_group', 'contact_support'] },
  {
    titre: { fr: 'Numéro WhatsApp', en: 'WhatsApp number' },
    outils: ['start_whatsapp_connection', 'watch_whatsapp_connection', 'get_account_status', 'request_number_code', 'activate_number', 'get_number_subscription', 'manage_number_subscription', 'resubscribe_number', 'return_number_at_plan_end', 'get_disconnection_impact', 'set_number_link', 'disconnect_number'],
  },
  {
    titre: { fr: 'Agent IA', en: 'AI agent' },
    outils: [
      'list_agents', 'get_agent', 'create_agent', 'update_agent', 'set_agent_limits', 'set_agent_tools', 'set_agent_action', 'delete_agent_action',
      'test_agent', 'activate_agent', 'set_default_responder', 'set_transfer_mode', 'set_business_hours', 'get_business_hours',
      'list_agent_tool_library', 'add_agent_tool', 'update_agent_tool', 'list_agent_tests', 'get_settings_history', 'get_ai_disclosure',
      'set_ai_disclosure', 'get_agent_usage', 'delete_agent',
      // Les systèmes connectés des agents (B10, livraison 4a).
      'list_connector_systems', 'create_connector_system', 'update_connector_system', 'delete_connector_system', 'test_connector_system',
      // Les appels des systèmes et leur branchement (B10, livraison 4b).
      'list_connector_calls', 'create_connector_call', 'update_connector_call', 'delete_connector_call', 'test_connector_call',
      'attach_connector_call',
      // Les serveurs MCP des agents et leurs outils importés (B10, livraison 4c).
      'list_mcp_servers', 'create_mcp_server', 'delete_mcp_server', 'list_mcp_server_tools', 'preview_mcp_import',
      'import_mcp_tools', 'update_mcp_tool', 'set_mcp_tool_proposed',
    ],
  },
  { titre: { fr: 'Connaissance de l’agent IA', en: 'Agent knowledge' }, outils: ['list_knowledge', 'add_knowledge', 'update_knowledge', 'delete_knowledge', 'preview_site', 'import_site', 'import_document_text'] },
  { titre: { fr: 'Meta Business Agent', en: 'Meta Business Agent' }, outils: ['get_meta_agent', 'get_meta_agent_business_info', 'update_meta_agent_business_info', 'list_meta_agent_faq', 'add_meta_agent_faq', 'update_meta_agent_faq', 'delete_meta_agent_faq', 'preview_meta_agent_faq_import', 'import_meta_agent_faq', 'list_meta_agent_skills', 'add_meta_agent_skill', 'update_meta_agent_skill', 'delete_meta_agent_skill', 'test_meta_agent', 'list_meta_agent_tests', 'list_meta_agent_interactive_messages', 'create_meta_agent_interactive_message', 'update_meta_agent_interactive_message', 'delete_meta_agent_interactive_message', 'list_meta_agent_websites', 'add_meta_agent_website', 'delete_meta_agent_website', 'list_meta_agent_files', 'add_meta_agent_file', 'delete_meta_agent_file', 'update_meta_agent_settings', 'set_meta_agent_active', 'get_meta_agent_budget', 'set_meta_agent_budget', 'get_meta_agent_stats', 'list_meta_agent_tools', 'list_meta_agent_tool_blocks', 'list_meta_agent_mcp_tools', 'add_meta_agent_mcp_tool', 'add_meta_agent_tool', 'update_meta_agent_tool', 'delete_meta_agent_tool', 'reactivate_meta_agent_tool', 'set_meta_agent_hand_off_mode', 'get_meta_agent_publication', 'publish_meta_agent_tools'] },
  {
    titre: { fr: 'Conversations', en: 'Conversations' },
    outils: [
      'list_conversations', 'get_conversation', 'get_messages', 'wait_for_messages', 'reply_in_open_window', 'send_message', 'control_conversation',
      'tag_conversation', 'assign_conversation', 'update_conversation', 'transcribe_message', 'get_message_media', 'get_inbox_settings',
      'update_inbox_settings', 'erase_conversation_messages', 'get_conversation_insights', 'list_analyzed_conversations',
    ],
  },
  { titre: { fr: 'Modèles', en: 'Templates' }, outils: ['list_templates', 'get_template_status', 'create_template', 'update_template', 'set_template_per_recipient_document', 'delete_template', 'send_template_to_contact', 'get_message_status'] },
  {
    titre: { fr: 'Contacts et campagnes', en: 'Contacts and campaigns' },
    outils: ['search_contacts', 'get_contact', 'create_contact', 'update_contact', 'preview_contacts_import', 'import_contacts', 'get_contact_history', 'get_contact_report', 'export_contact_history', 'list_unsubscribed_contacts', 'list_possible_refusals', 'list_blocked_contacts', 'get_optout_push', 'set_optout_push', 'set_contacts_consent', 'block_contact', 'prepare_contacts_deletion', 'delete_contacts', 'find_contacts', 'tag_contacts', 'list_saved_segments', 'create_saved_segment', 'update_saved_segment', 'delete_saved_segment', 'create_tag', 'list_tags', 'rename_tag', 'delete_tag', 'list_fields', 'create_field', 'update_field', 'delete_field', 'get_field_usage', 'set_contact_field', 'prepare_campaign', 'launch_campaign', 'control_campaign', 'list_campaigns', 'get_campaign', 'list_campaign_failures', 'archive_campaign', 'delete_campaign', 'retry_campaign_recipient', 'list_scenarios', 'get_scenario', 'simulate_scenario', 'get_scenario_test_link', 'get_contact_journey', 'list_delivery_errors', 'list_system_errors', 'create_scenario', 'update_scenario', 'rename_scenario', 'delete_scenario', 'send_scenario_to_contact', 'list_scenario_versions', 'duplicate_scenario', 'test_js_function', 'get_scenario_templates', 'cancel_scheduled_publication', 'list_media', 'add_media', 'delete_media', 'propose_go_live', 'get_go_live'],
  },
  { titre: { fr: 'Bulle WhatsApp', en: 'Chat bubble' }, outils: ['list_widgets', 'create_widget', 'update_widget', 'delete_widget'] },
  { titre: { fr: 'Boutique Shopify', en: 'Shopify store' }, outils: ['connect_shopify', 'set_shopify_message', 'get_shopify_state', 'preview_shopify_customers', 'import_shopify_customers', 'preview_shopify_order_history', 'import_shopify_order_history', 'get_shopify_order_history', 'sync_shopify_customer_tags', 'disconnect_shopify', 'resume_shopify_store', 'withdraw_shopify_consent', 'get_shopify_purchases'] },
  { titre: { fr: 'Klaviyo', en: 'Klaviyo' }, outils: ['get_klaviyo_state', 'connect_klaviyo', 'sync_klaviyo_segments', 'disconnect_klaviyo'] },
  { titre: { fr: 'HubSpot', en: 'HubSpot' }, outils: ['get_hubspot_state', 'connect_hubspot', 'set_hubspot_features', 'set_hubspot_inbox', 'set_hubspot_sync', 'disconnect_hubspot', 'list_hubspot_lines', 'get_hubspot_deal_stages', 'create_hubspot_line', 'set_hubspot_line', 'delete_hubspot_line', 'get_hubspot_fields', 'set_hubspot_fields', 'list_hubspot_lists', 'import_hubspot_list'] },
  { titre: { fr: 'Chaîne WhatsApp', en: 'WhatsApp channel' }, outils: ['get_channel_state', 'connect_channel', 'disconnect_channel', 'list_channel_links', 'create_channel_link', 'set_channel_link', 'list_channel_posts', 'prepare_channel_post', 'request_channel_activation'] },
  { titre: { fr: 'Publicités', en: 'Ads' }, outils: ['get_ads_state', 'list_ads', 'get_ad', 'pause_ad', 'set_ad_archived', 'list_ad_audiences', 'list_segment_audiences', 'list_ad_drafts', 'get_ad_draft', 'create_ad_draft', 'update_ad_draft', 'delete_ad_draft'] },
  { titre: { fr: 'RCS', en: 'RCS' }, outils: ['get_rcs_channel', 'connect_rcs_channel', 'disconnect_rcs_channel', 'list_rcs_messages', 'create_rcs_message', 'update_rcs_message', 'delete_rcs_message'] },
  { titre: { fr: 'Boutique WooCommerce', en: 'WooCommerce store' }, outils: ['connect_woocommerce', 'set_woocommerce_automation', 'get_woocommerce_state', 'preview_woocommerce_order_history', 'import_woocommerce_order_history', 'get_woocommerce_order_history', 'disconnect_woocommerce'] },
  { titre: { fr: 'Calendly', en: 'Calendly' }, outils: ['get_calendly_state'] },
  { titre: { fr: 'Google Sheets', en: 'Google Sheets' }, outils: ['get_google_sheets_state'] },
  { titre: { fr: 'Webhooks', en: 'Webhooks' }, outils: ['create_webhook_endpoint', 'list_webhook_endpoints', 'update_webhook_endpoint', 'delete_webhook_endpoint', 'send_test_event', 'get_webhook_deliveries', 'replay_webhook_delivery', 'replay_failed_deliveries', 'list_incoming_webhooks', 'get_incoming_webhook', 'create_incoming_webhook', 'update_incoming_webhook', 'delete_incoming_webhook', 'set_incoming_webhook_secret', 'erase_incoming_webhook_payload'] },
  { titre: { fr: 'E-mail', en: 'Email' }, outils: ['list_email_accounts', 'update_email_account', 'delete_email_account', 'test_email_account', 'list_email_templates', 'create_email_template', 'update_email_template', 'delete_email_template'] },
  { titre: { fr: 'Formulaires WhatsApp', en: 'WhatsApp forms' }, outils: ['list_whatsapp_forms', 'get_whatsapp_form', 'create_whatsapp_form', 'update_whatsapp_form', 'duplicate_whatsapp_form', 'refresh_whatsapp_forms', 'publish_whatsapp_form', 'delete_whatsapp_form'] },
  { titre: { fr: 'Automations', en: 'Automations' }, outils: ['list_automations', 'create_automation', 'update_automation', 'delete_automation'] },
  {
    titre: { fr: 'Statistiques', en: 'Statistics' },
    outils: [
      'get_message_stats', 'get_campaign_stats', 'get_ai_stats', 'get_revenue_stats',
      // Les chiffres du reste de la console (B10, livraison 7f-1), le journal d'audit compris.
      'get_template_stats', 'get_error_stats', 'list_error_contacts', 'get_team_performance', 'get_assignment_performance',
      'get_roi_stats', 'get_reachability_stats', 'get_audit_log',
      // Les compteurs d'un scénario et Mes tableaux (lot 7 du CSM, livraison 7.12).
      'get_scenario_stats', 'list_scenario_reports', 'create_scenario_report', 'update_scenario_report', 'delete_scenario_report',
    ],
  },
];
