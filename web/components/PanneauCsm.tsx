'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useT } from '@/lib/i18n';
import { blocsDuCsm, destinationDuLien, liensAOuvrir, liensDuCsm, nomCite, segmentsDuCsm, type SegmentCsm } from '@/lib/csm-texte';
import {
  blocDuMessage, CHEMIN_CSM, demandeLEssai, estIdCsm, estUnGeste, LIBELLE_AJOUT_MEDIATHEQUE, mentionSansOuverture, ouiAttendu, PAGE_DU_OUI,
  zoneCsm, type GesteDeOui,
} from '@/lib/partage/cibles-console';
import { accompagneLeTunnel, CSM_TUNNEL_EVENT, PAGE_DU_TUNNEL, type EtapeAffichee } from '@/lib/partage/tunnel-csm';
import { LIBELLE_RENDEZ_VOUS, pageDeRendezVous } from '@/lib/partage/rendez-vous';
import { LIBELLE_PAGE_STRIPE, pageDeStripe } from '@/lib/partage/page-stripe';
import { inputCls } from '@/lib/ui';
import { ApiError, ECRITURE_REUSSIE_EVENT } from '@/lib/http';
import { lireMiseEnLigne } from '@/lib/api';
import { TARIFS_HT, type Devise } from '@/lib/partage/devises';
import { prixEn } from '@/lib/prix';
import { relireOffre, useOffre } from '@/lib/use-offre';
import { refusAvantEnvoi, typesAcceptes } from '@/lib/champ-fichier';
import { deposerDansLaMediatheque } from '@/lib/depot-mediatheque';
import { CATALOGUE_MCP } from '@/lib/partage/catalogue-mcp';
import { LIBELLES_AUTOMATIONS } from '@/lib/partage/shopify-messages';
import { LIBELLES_AUTOMATIONS_WOO } from '@/lib/partage/woocommerce-messages';
import { GardeDeRendu } from './GardeDeRendu';
import { lignesDeLAccord } from '@/lib/accord-csm';
import { useChampsFiltrables } from '@/lib/use-champs-filtrables';
import { basculerVers } from '@/lib/basculer';
import { noterClientOuvert } from '@/lib/espace-agence';
import { deposerDemandeCsm } from '@/lib/use-panneau-csm';
import {
  accorderAuCsm, CSM_CLIENT_REGLE_EVENT, CSM_ECRAN_A_JOUR_EVENT, CSM_ESSAI_EVENT, CSM_OUI_EVENT, ecrireAuCsm, essaiAuCsm, fermerSeanceCsm, lireSeanceCsm, NON_ENREGISTRE,
  ouiAuCsm, ouvrirSeanceCsm, pasDuCsm, rouvrirSeanceCsm, tunnelAuCsm, type ClientRegleCsm, type EcranCsm, type ElementHistoriqueCsm, type EntreeCsm,
  type EssaiCsm, type EtatActionCsm, type GesteOuiCsm, type SeanceCsm,
} from '@/lib/api-csm';
import { Bouton, classesBouton } from '@/components/Bouton';
import { CadreRepere } from '@/components/CadreRepere';
import { FlecheRepere, LARGEUR_GUIDAGE_MIN } from '@/components/FlecheRepere';
import { HistoriqueCsm } from '@/components/HistoriqueCsm';
import { Icone } from '@/components/Icone';

/**
 * LE PANNEAU DU CSM (lot 4 du CSM virtuel, livraison 4.3) : la séance de l'admin, à côté de l'écran qu'il regarde. Monté
 * une seule fois par `AppShell` (une colonne à droite au-delà de 1024 px, une feuille en surimpression en dessous), il se
 * remonte à chaque page : la séance vit au serveur, il la relit et reprend la boucle là où elle en était.
 *
 * 🔴 LE PANNEAU MÈNE LA BOUCLE, un pas par requête (`pasDuCsm`) tant que la suite est due : un appel d'outil, ou un appel
 * au modèle. Démonté (l'admin change d'écran, ou le CSM l'emmène ailleurs), il cesse de la mener après la requête en vol ;
 * le panneau de la page suivante la reprend, et attend la fin de ce pas-là (409 `occupee`). Il ne clique jamais à la place
 * de l'admin : la mise en ligne reste le bouton de la page du oui, et un appel qui attend l'accord n'est accordé que par
 * ses boutons à lui.
 * ⚠️ 409 `occupee` et 524 (le délai de Cloudflare) relisent l'état et reprennent ; 409 `pleine` demande une séance neuve ;
 * une route absente (404 sans code, 503) dit que l'accompagnement n'est pas encore ouvert.
 */

/** Ce que le panneau dit d'un outil, en clair ; un outil absent d'ici se dit par sa portée (lecture ou réglage). */
const VERBES: Readonly<Record<string, readonly [string, string]>> = {
  get_setup_state: ['Je lis votre espace', 'Reading your workspace'],
  noter_besoin: ['Je note votre besoin', 'Noting your need'],
  lire_besoin: ['Je relis la recette de ce besoin', 'Reading the recipe for this need'],
  lire_outils_du_client: ['Je relis comment brancher votre outil', 'Reading how to connect your tool'],
  emmener: ['J’ouvre l’écran à côté', 'Opening the screen next to this panel'],
  montrer: ['J’entoure le bouton à cliquer', 'Highlighting the button to click'],
  // Parité des deux CSM : un outil hors du socle se cherche et se lit (lot 1) ; sous `appeler_outil`, la ligne porte le vrai
  // nom de l'outil appelé (`nomEffectif`), et son libellé n'est qu'un filet. Les savoirs se lisent à la demande (lot 2).
  chercher_outils: ['Je cherche l’outil qu’il faut', 'Looking for the right tool'],
  lire_outil: ['Je lis le mode d’emploi d’un outil', 'Reading how a tool works'],
  appeler_outil: ['J’utilise un outil de Messaging Me', 'Using a Messaging Me tool'],
  lire_faq: ['Je relis la FAQ de Messaging Me', 'Reading the Messaging Me FAQ'],
  lire_regles: ['Je relis les règles de WhatsApp', 'Reading the WhatsApp rules'],
  lire_fiche: ['Je relis la fiche d’aide', 'Reading the help article'],
  // L'espace d'une agence (2026-12-30) : ses clients et son compte, jamais un réglage chez un client.
  list_clients: ['Je regarde vos clients', 'Looking at your clients'],
  create_client: ['Je crée votre client', 'Creating your client'],
  set_client_ai: ['Je règle l’IA de ce client', 'Setting this client’s AI'],
  set_client_plan: ['Je prépare le changement de formule', 'Preparing the plan change'],
  set_client_credit_line: ['Je prépare la ligne de crédit de ce client', 'Preparing this client’s credit line'],
  top_up_client_credit_line: ['Je prépare la recharge de sa ligne de crédit', 'Preparing the top-up of their credit line'],
  get_agency_billing: ['Je lis votre compte d’agence', 'Reading your agency account'],
  get_agency_history: ['Je relis l’historique de vos coûts', 'Reading your cost history'],
  ouvrir_client: ['Je prépare l’ouverture de ce client', 'Getting this client ready to open'],
  create_scenario: ['Je crée le scénario', 'Creating the scenario'],
  update_scenario: ['Je règle le scénario', 'Adjusting the scenario'],
  simulate_scenario: ['Je teste le scénario', 'Testing the scenario'],
  create_template: ['Je prépare un modèle de message', 'Preparing a message template'],
  create_agent: ['Je crée l’agent IA', 'Creating the AI agent'],
  update_agent: ['Je règle l’agent IA', 'Adjusting the AI agent'],
  test_agent: ['J’essaie l’agent IA', 'Trying the AI agent'],
  preview_site: ['Je lis votre site', 'Reading your website'],
  import_site: ['J’importe votre site dans la connaissance de l’agent', 'Importing your website into the agent’s knowledge'],
  // Les outils branchés au service des audiences (parité des deux CSM, lot 5).
  sync_shopify_customer_tags: ['Je synchronise les étiquettes et les segments de vos clients Shopify', 'Syncing your Shopify customers’ tags and segments'],
  import_shopify_customers: ['J’importe vos clients Shopify abonnés', 'Importing your subscribed Shopify customers'],
  import_shopify_order_history: ['Je rattrape les commandes passées de votre boutique Shopify', 'Catching up your Shopify store’s past orders'],
  import_woocommerce_order_history: ['Je rattrape les commandes passées de votre boutique WooCommerce', 'Catching up your WooCommerce store’s past orders'],
  sync_klaviyo_segments: ['Je synchronise vos segments Klaviyo', 'Syncing your Klaviyo segments'],
  import_hubspot_list: ['J’importe une liste HubSpot', 'Importing a HubSpot list'],
  resume_shopify_store: ['Je reprends votre boutique Shopify', 'Resuming your Shopify store'],
  propose_go_live: ['Je prépare le bouton de mise en ligne', 'Preparing the go-live button'],
  create_automation: ['Je prépare une automation', 'Preparing an automation'],
  update_automation: ['Je règle l’automation', 'Adjusting the automation'],
  set_default_responder: ['Je règle qui répond', 'Setting who answers'],
  create_field: ['Je crée un champ de fiche', 'Creating a contact field'],
  test_connector_system: ['J’essaie votre système', 'Testing your system'],
  test_connector_call: ['J’essaie l’appel de votre système', 'Testing the call to your system'],
  contact_support: ['J’écris à l’équipe Messaging Me', 'Writing to the Messaging Me team'],
  get_messages: ['Je lis des messages de vos contacts', 'Reading your contacts’ messages'],
  get_conversation: ['Je lis une conversation', 'Reading a conversation'],
  list_conversations: ['Je lis vos conversations', 'Reading your conversations'],
  // La famille des campagnes, de leurs audiences et des étiquettes (cartographie des campagnes), exclusions comprises : le
  // CSM ne les appelle jamais, il montre leur bouton.
  find_contacts: ['Je cherche les contacts visés', 'Finding the targeted contacts'],
  prepare_campaign: ['Je prépare la campagne, sans rien envoyer', 'Preparing the campaign, without sending anything'],
  launch_campaign: ['Je relis le lancement de la campagne, ou je reprends un envoi coupé', 'Reading the campaign launch, or resuming an interrupted send'],
  // L'arrêt définitif n'en est pas : il reste à la personne (une exclusion, son « Arrêter » montré).
  control_campaign: ['Je mets la campagne en pause, la déprogramme ou prépare sa reprise', 'Pausing, unscheduling or preparing to resume the campaign'],
  archive_campaign: ['Je range la campagne', 'Filing the campaign'],
  retry_campaign_recipient: ['Je prépare le renvoi à un destinataire', 'Preparing a resend to a recipient'],
  create_saved_segment: ['J’enregistre le segment', 'Saving the segment'],
  update_saved_segment: ['Je règle le segment', 'Adjusting the segment'],
  create_tag: ['Je crée l’étiquette', 'Creating the tag'],
  rename_tag: ['Je renomme l’étiquette', 'Renaming the tag'],
  tag_contacts: ['J’étiquette les contacts visés', 'Tagging the targeted contacts'],
  tag_conversation: ['J’étiquette le contact de la conversation', 'Tagging the conversation’s contact'],
  delete_campaign: ['Je vous montre le bouton qui supprime la campagne', 'Showing you the button that deletes the campaign'],
  delete_saved_segment: ['Je vous montre le bouton qui supprime le segment', 'Showing you the button that deletes the segment'],
  delete_tag: ['Je vous montre le bouton qui supprime l’étiquette', 'Showing you the button that deletes the tag'],
  // Les contacts, les champs et l'Inbox (parité des deux CSM, lot 7).
  update_contact: ['Je mets à jour la fiche du contact', 'Updating the contact record'],
  set_contact_field: ['Je remplis un champ de fiche', 'Filling in a contact field'],
  block_contact: ['Je bloque ou débloque le contact', 'Blocking or unblocking the contact'],
  update_field: ['Je règle un champ de fiche', 'Adjusting a contact field'],
  assign_conversation: ['J’assigne la conversation', 'Assigning the conversation'],
  update_conversation: ['Je marque la conversation', 'Marking the conversation'],
  transcribe_message: ['Je transcris le vocal, sur votre crédit IA', 'Transcribing the voice message, on your AI credit'],
  update_inbox_settings: ['Je règle votre Inbox', 'Adjusting your Inbox settings'],
  set_ai_disclosure: ['Je règle l’annonce de l’IA à vos contacts', 'Setting how the AI introduces itself to your contacts'],
  set_optout_push: ['Je prépare la poussée des désabonnements, sans rien changer', 'Preparing the unsubscription push, without changing anything'],
  send_scenario_to_contact: ['Je prépare l’envoi du scénario, sans rien envoyer', 'Preparing the scenario send, without sending anything'],
  // Les scénarios, les formulaires, ce qu'un scénario envoie et les publicités (parité des deux CSM, lot 8).
  rename_scenario: ['Je renomme le scénario', 'Renaming the scenario'],
  create_scenario_report: ['J’enregistre un tableau dans Mes tableaux', 'Saving a report in My reports'],
  update_scenario_report: ['Je règle le tableau', 'Adjusting the report'],
  update_whatsapp_form: ['Je remplace le brouillon du formulaire', 'Replacing the form draft'],
  duplicate_whatsapp_form: ['Je duplique le formulaire', 'Duplicating the form'],
  refresh_whatsapp_forms: ['Je relis vos formulaires chez Meta', 'Reading your forms at Meta again'],
  create_email_template: ['Je crée le modèle d’e-mail', 'Creating the email template'],
  // Un modèle qu'un scénario envoie ne change qu'au clic de la personne : la ligne ne dit jamais que c'est fait.
  update_email_template: ['Je modifie le modèle d’e-mail, ou je prépare le changement pour votre clic', 'Changing the email template, or preparing the change for your click'],
  create_rcs_message: ['J’enregistre le message RCS, sans rien envoyer', 'Saving the RCS message, without sending anything'],
  update_rcs_message: ['Je remplace le message RCS', 'Replacing the RCS message'],
  create_ad_draft: ['Je prépare un brouillon de publicité, sans rien dépenser', 'Preparing an ad draft, without spending anything'],
  update_ad_draft: ['Je règle le brouillon de publicité', 'Adjusting the ad draft'],
  pause_ad: ['Je mets la publicité en pause chez Meta', 'Pausing the ad at Meta'],
  set_ad_archived: ['Je range la publicité, ou je la remets dans la liste', 'Filing the ad, or putting it back in the list'],
  // L'agent de Meta (parité des deux CSM, lot 9) : ce qu'il sait, ce qu'il fait, ses réglages, puis ce que vous seul supprimez.
  update_meta_agent_business_info: ['Je complète les informations du Meta Business Agent', 'Completing the Meta Business Agent’s information'],
  add_meta_agent_faq: ['J’ajoute une question à la FAQ du Meta Business Agent', 'Adding a question to the Meta Business Agent’s FAQ'],
  update_meta_agent_faq: ['Je corrige une question de la FAQ du Meta Business Agent', 'Correcting a question of the Meta Business Agent’s FAQ'],
  preview_meta_agent_faq_import: ['Je regarde ce que cette FAQ ajouterait ou changerait', 'Checking what this FAQ would add or change'],
  import_meta_agent_faq: ['J’importe la FAQ du Meta Business Agent', 'Importing the Meta Business Agent’s FAQ'],
  add_meta_agent_website: ['J’ajoute un site à la connaissance du Meta Business Agent', 'Adding a website to the Meta Business Agent’s knowledge'],
  add_meta_agent_file: ['J’ajoute un document à la connaissance du Meta Business Agent', 'Adding a document to the Meta Business Agent’s knowledge'],
  add_meta_agent_skill: ['Je donne une consigne au Meta Business Agent', 'Giving the Meta Business Agent an instruction'],
  update_meta_agent_skill: ['Je corrige une consigne du Meta Business Agent', 'Correcting an instruction of the Meta Business Agent'],
  create_meta_agent_interactive_message: ['Je prépare un message interactif du Meta Business Agent', 'Preparing an interactive message of the Meta Business Agent'],
  update_meta_agent_interactive_message: ['Je règle un message interactif du Meta Business Agent', 'Adjusting an interactive message of the Meta Business Agent'],
  add_meta_agent_tool: ['Je prépare un outil pour le Meta Business Agent, à envoyer chez Meta', 'Preparing a tool for the Meta Business Agent, to be sent to Meta'],
  add_meta_agent_mcp_tool: ['Je donne un outil MCP au Meta Business Agent, à envoyer chez Meta', 'Giving the Meta Business Agent an MCP tool, to be sent to Meta'],
  update_meta_agent_tool: ['Je règle un outil du Meta Business Agent', 'Adjusting a tool of the Meta Business Agent'],
  reactivate_meta_agent_tool: ['Je réactive un outil du Meta Business Agent', 'Reactivating a tool of the Meta Business Agent'],
  publish_meta_agent_tools: ['Je prépare l’envoi des outils chez Meta, à valider d’un clic', 'Preparing the sending of the tools to Meta, for you to confirm with a click'],
  update_meta_agent_settings: ['Je règle le Meta Business Agent', 'Adjusting the Meta Business Agent'],
  set_meta_agent_hand_off_mode: ['Je règle quand le Meta Business Agent passe la main à l’équipe', 'Setting when the Meta Business Agent hands over to the team'],
  set_meta_agent_budget: ['Je règle le plafond du Meta Business Agent', 'Setting the Meta Business Agent’s cap'],
  test_meta_agent: ['J’essaie le Meta Business Agent, sans rien envoyer à personne', 'Testing the Meta Business Agent, without sending anything to anyone'],
  delete_meta_agent_faq: ['Je vous montre le bouton qui supprime la question', 'Showing you the button that deletes the question'],
  delete_meta_agent_skill: ['Je vous montre le bouton qui supprime la consigne', 'Showing you the button that deletes the instruction'],
  delete_meta_agent_interactive_message: ['Je vous montre le bouton qui supprime le message interactif', 'Showing you the button that deletes the interactive message'],
  delete_meta_agent_website: ['Je vous montre le bouton qui retire le site', 'Showing you the button that removes the website'],
  delete_meta_agent_file: ['Je vous montre le bouton qui supprime le document', 'Showing you the button that deletes the document'],
  delete_meta_agent_tool: ['Je vous montre le bouton qui supprime l’outil', 'Showing you the button that deletes the tool'],
  // HubSpot, Shopify et WooCommerce (parité des deux CSM, lot 10), débranchements compris : le CSM ne les fait jamais.
  create_hubspot_line: ['Je prépare une automation HubSpot, éteinte', 'Preparing a HubSpot automation, off'],
  set_hubspot_line: ['Je règle l’automation HubSpot', 'Adjusting the HubSpot automation'],
  set_hubspot_features: ['Je règle ce qui est branché entre Messaging Me et HubSpot', 'Setting what is connected between Messaging Me and HubSpot'],
  set_hubspot_fields: ['Je choisis les champs HubSpot à importer', 'Choosing the HubSpot fields to import'],
  set_hubspot_inbox: ['Je règle vos conversations dans l’Inbox HubSpot', 'Setting your conversations in the HubSpot inbox'],
  set_hubspot_sync: ['Je règle la synchronisation HubSpot du numéro', 'Setting the HubSpot sync of the number'],
  set_shopify_message: ['Je règle le message automatique de votre boutique Shopify', 'Setting your Shopify store’s automatic message'],
  withdraw_shopify_consent: ['Je retire l’attestation de votre boutique Shopify', 'Withdrawing your Shopify store’s attestation'],
  set_woocommerce_automation: ['Je règle le message automatique de votre boutique WooCommerce', 'Setting your WooCommerce store’s automatic message'],
  delete_hubspot_line: ['Je vous montre le bouton qui supprime l’automation HubSpot', 'Showing you the button that deletes the HubSpot automation'],
  disconnect_shopify: ['Je vous montre le bouton qui débranche votre boutique Shopify', 'Showing you the button that disconnects your Shopify store'],
  disconnect_woocommerce: ['Je vous montre le bouton qui débranche votre boutique WooCommerce', 'Showing you the button that disconnects your WooCommerce store'],
  disconnect_klaviyo: ['Je vous montre le bouton qui débranche Klaviyo', 'Showing you the button that disconnects Klaviyo'],
  disconnect_hubspot: ['Je vous montre où déconnecter HubSpot', 'Showing you where to disconnect HubSpot'],
  // L'agent IA, les connecteurs, les webhooks sortants, l'équipe, la chaîne, le widget et le numéro (lot 11).
  set_agent_action: ['Je règle une action de l’agent IA', 'Setting an action of the AI agent'],
  set_agent_limits: ['Je règle les limites de l’agent IA', 'Setting the AI agent’s limits'],
  update_knowledge: ['Je corrige une fiche de connaissance de l’agent IA', 'Correcting a knowledge entry of the AI agent'],
  update_connector_call: ['Je règle l’appel du connecteur', 'Adjusting the connector call'],
  preview_mcp_import: ['Je regarde ce que le serveur MCP propose', 'Checking what the MCP server offers'],
  import_mcp_tools: ['J’importe les outils du serveur MCP', 'Importing the MCP server’s tools'],
  set_mcp_tool_proposed: ['Je propose l’outil MCP à vos agents, ou je le retire', 'Offering the MCP tool to your agents, or withdrawing it'],
  update_mcp_tool: ['Je règle l’outil MCP', 'Adjusting the MCP tool'],
  send_test_event: ['J’envoie un essai à votre webhook sortant', 'Sending a test to your outgoing webhook'],
  replay_failed_deliveries: ['Je rejoue les envois en échec de votre webhook sortant', 'Replaying your outgoing webhook’s failed deliveries'],
  replay_webhook_delivery: ['Je rejoue un envoi de votre webhook sortant', 'Replaying a delivery of your outgoing webhook'],
  create_group: ['Je crée le groupe', 'Creating the group'],
  update_group: ['Je règle le groupe', 'Adjusting the group'],
  rename_workspace: ['Je renomme votre espace', 'Renaming your workspace'],
  set_email_preferences: ['Je règle les e-mails que vous recevez de Messaging Me', 'Setting the emails you get from Messaging Me'],
  test_email_account: ['J’envoie un e-mail d’essai depuis la boîte', 'Sending a test email from the mailbox'],
  create_channel_link: ['Je crée le lien de la chaîne', 'Creating the channel link'],
  set_channel_link: ['Je règle le bouton du lien de la chaîne', 'Setting the channel link’s button'],
  prepare_channel_post: ['Je prépare la publication, à valider d’un clic', 'Preparing the post, for you to confirm with a click'],
  request_channel_activation: ['Je demande votre chaîne WhatsApp', 'Requesting your WhatsApp channel'],
  update_widget: ['Je règle le widget WhatsApp', 'Adjusting the WhatsApp widget'],
  set_number_link: ['Je prépare le changement du numéro, à valider d’un clic', 'Preparing the number change, for you to confirm with a click'],
  // L'argent, l'abonnement et la marque d'un modèle (lot 12) : ce qui se paie passe par la page de Stripe ou par un clic.
  subscribe_pro: ['Je prépare votre changement de formule', 'Preparing your plan change'],
  buy_credit: ['Je prépare la recharge, à payer sur la page de Stripe', 'Preparing the top-up, to pay on the Stripe page'],
  take_credit_line: ['Je prépare l’option Ligne de crédit, à payer sur la page de Stripe', 'Preparing the Credit line option, to pay on the Stripe page'],
  change_plan_quantity: ['Je prépare le changement de votre offre, à valider d’un clic', 'Preparing the change to your plan, for you to confirm with a click'],
  start_pro_now: ['Je prépare le démarrage de votre formule Pro, à valider d’un clic', 'Preparing the start of your Pro plan, for you to confirm with a click'],
  set_pro_cancellation: ['Je prépare la résiliation de votre formule Pro, ou son annulation, à valider d’un clic', 'Preparing the cancellation of your Pro plan, or its withdrawal, for you to confirm with a click'],
  return_number_at_plan_end: ['Je règle ce que devient votre numéro à la fin de la formule Pro', 'Setting what becomes of your number when the Pro plan ends'],
  manage_number_subscription: ['J’ouvre la gestion de l’abonnement de votre numéro', 'Opening the management of your number subscription'],
  resubscribe_number: ['Je prépare le renouvellement de l’abonnement de votre numéro', 'Preparing the renewal of your number subscription'],
  set_template_per_recipient_document: ['Je règle quel document part avec le modèle', 'Setting which document goes with the template'],
  delete_agent: ['Je vous montre le bouton qui supprime l’agent IA', 'Showing you the button that deletes the AI agent'],
  delete_agent_action: ['Je vous montre le bouton qui supprime l’action', 'Showing you the button that deletes the action'],
  delete_connector_system: ['Je vous montre le bouton qui supprime le connecteur', 'Showing you the button that deletes the connector'],
  delete_connector_call: ['Je vous montre le bouton qui supprime l’appel', 'Showing you the button that deletes the call'],
  delete_mcp_server: ['Je vous montre le bouton qui supprime le serveur MCP', 'Showing you the button that deletes the MCP server'],
  delete_webhook_endpoint: ['Je vous montre le bouton qui supprime le webhook sortant', 'Showing you the button that deletes the outgoing webhook'],
  delete_group: ['Je vous montre le bouton qui supprime le groupe', 'Showing you the button that deletes the group'],
  delete_email_account: ['Je vous montre le bouton qui supprime la boîte d’envoi', 'Showing you the button that deletes the mailbox'],
  delete_widget: ['Je vous montre le bouton qui supprime le widget', 'Showing you the button that deletes the widget'],
  disconnect_number: ['Je vous montre le bouton qui déconnecte le numéro', 'Showing you the button that disconnects the number'],
  disconnect_channel: ['Je vous montre où déconnecter la chaîne', 'Showing you where to disconnect the channel'],
  // Les derniers gestes de la personne à recevoir leur bouton (2026-12-24).
  update_webhook_endpoint: ['Je règle votre webhook sortant', 'Adjusting your outgoing webhook'],
  delete_scenario: ['Je vous montre le bouton qui supprime le scénario', 'Showing you the button that deletes the scenario'],
  delete_automation: ['Je vous montre le bouton qui supprime l’automation', 'Showing you the button that deletes the automation'],
  delete_incoming_webhook: ['Je vous montre le bouton qui supprime le webhook entrant', 'Showing you the button that deletes the incoming webhook'],
  erase_incoming_webhook_payload: ['Je vous montre où effacer le dernier contenu reçu', 'Showing you where to erase the last content received'],
  delete_whatsapp_form: ['Je vous montre le bouton qui supprime le formulaire', 'Showing you the button that deletes the form'],
  delete_email_template: ['Je vous montre le bouton qui supprime le modèle d’e-mail', 'Showing you the button that deletes the email template'],
  delete_rcs_message: ['Je vous montre le bouton qui supprime le message RCS', 'Showing you the button that deletes the RCS message'],
  delete_scenario_report: ['Je vous montre le bouton qui supprime le tableau', 'Showing you the button that deletes the report'],
  delete_ad_draft: ['Je vous montre le bouton qui supprime le brouillon de publicité', 'Showing you the button that deletes the ad draft'],
  delete_template: ['Je vous montre le bouton qui supprime le modèle', 'Showing you the button that deletes the template'],
  delete_field: ['Je vous montre le bouton qui supprime le champ', 'Showing you the button that deletes the field'],
  delete_media: ['Je vous montre le bouton qui supprime le fichier', 'Showing you the button that deletes the file'],
  erase_conversation_messages: ['Je vous montre le bouton qui efface la conversation', 'Showing you the button that erases the conversation'],
  delete_knowledge: ['Je vous montre où supprimer la fiche de connaissance', 'Showing you where to delete the knowledge entry'],
  delete_contacts: ['Je vous montre où supprimer ces contacts', 'Showing you where to delete these contacts'],
  prepare_contacts_deletion: ['Je vous montre où supprimer ces contacts', 'Showing you where to delete these contacts'],
  revoke_api_key: ['Je vous montre le bouton qui révoque la clé', 'Showing you the button that revokes the key'],
  revoke_authorized_app: ['Je vous montre le bouton qui révoque l’application', 'Showing you the button that revokes the app'],
  remove_member: ['Je vous montre le bouton qui supprime le membre', 'Showing you the button that removes the member'],
  rename_member: ['Je vous montre où renommer le membre', 'Showing you where to rename the member'],
  set_member_role: ['Je vous montre où changer son rôle', 'Showing you where to change their role'],
  set_member_disabled: ['Je vous montre où couper ou rendre son accès', 'Showing you where to cut or restore their access'],
  set_incoming_webhook_secret: ['Je vous montre où régler le secret du webhook', 'Showing you where to set the webhook’s secret'],
  update_email_account: ['Je vous montre où modifier la boîte d’envoi', 'Showing you where to edit the mailbox'],
  connect_shopify: ['Je vous montre où brancher votre boutique Shopify', 'Showing you where to connect your Shopify store'],
  connect_woocommerce: ['Je vous montre où brancher votre boutique WooCommerce', 'Showing you where to connect your WooCommerce store'],
  connect_klaviyo: ['Je vous montre où brancher Klaviyo', 'Showing you where to connect Klaviyo'],
  connect_hubspot: ['Je vous montre où connecter HubSpot', 'Showing you where to connect HubSpot'],
  connect_rcs_channel: ['Je vous montre où activer le RCS', 'Showing you where to turn on RCS'],
  connect_channel: ['Je vous montre où connecter la chaîne', 'Showing you where to connect the channel'],
  disconnect_rcs_channel: ['Je vous montre où couper le RCS', 'Showing you where to turn off RCS'],
};

/**
 * Ce que l'accord d'un écrasement dit quand l'outil remplace un CONTENU (parité des deux CSM, lot 8) : ce qui est
 * remplacé, jamais la phrase des fiches de contacts. Une entrée par outil d'`ECRITURES_QUI_REMPLACENT_UN_CONTENU`
 * (`src/csm/console/fil.ts`), comparées par `tests/csm-cibles.test.ts`.
 */
const ECRASEMENTS: Readonly<Record<string, readonly [string, string]>> = {
  update_whatsapp_form: [
    'Cette modification remplace tout le contenu du brouillon de ce formulaire (ses écrans et ses questions), sans retour arrière. Elle attend votre accord :',
    'This change replaces the whole content of this form’s draft (its screens and questions), with no way back. It waits for your consent:',
  ],
  update_rcs_message: [
    'Cette modification remplace le nom et tout le contenu de ce message RCS de votre bibliothèque, sans retour arrière. Elle attend votre accord :',
    'This change replaces the name and the whole content of this RCS message in your library, with no way back. It waits for your consent:',
  ],
  // Le serveur ne sait pas encore si un scénario l'envoie : la phrase dit les deux cas, et le second clic du second.
  update_email_template: [
    'Cette modification remplace le sujet, le corps ou le format de ce modèle d’e-mail, sans retour arrière. Si un scénario l’envoie, rien ne changera avant un second clic de votre part, sur la page qui montre le changement. Elle attend votre accord :',
    'This change replaces the subject, body or format of this email template, with no way back. If a scenario sends it, nothing will change before a second click from you, on the page that shows the change. It waits for your consent:',
  ],
  update_ad_draft: [
    'Cette modification vide au moins un champ de ce brouillon de publicité, sans retour arrière. Elle attend votre accord :',
    'This change empties at least one field of this ad draft, with no way back. It waits for your consent:',
  ],
  update_scenario_report: [
    'Cette modification remplace toutes les mesures de ce tableau, sans retour arrière. Elle attend votre accord :',
    'This change replaces all the measures of this report, with no way back. It waits for your consent:',
  ],
  // L'agent de Meta (lot 9) : Meta n'en garde aucune version, et un agent allumé répond aussitôt avec le neuf.
  update_meta_agent_business_info: [
    'Cette modification remplace, dans les informations du Meta Business Agent, chaque champ donné ; un champ vide l’efface. S’il est allumé, il répond aussitôt avec les nouvelles. Elle attend votre accord :',
    'This change replaces each field provided in the Meta Business Agent’s information; an empty field clears it. If the agent is on, it answers with the new information at once. It waits for your consent:',
  ],
  update_meta_agent_faq: [
    'Cette modification remplace cette question de la FAQ du Meta Business Agent, ou sa réponse, chez Meta. S’il est allumé, il répond aussitôt avec la nouvelle. Elle attend votre accord :',
    'This change replaces this question of the Meta Business Agent’s FAQ, or its answer, at Meta. If the agent is on, it answers with the new one at once. It waits for your consent:',
  ],
  // L'import remplace ET, avec une adresse, la fait lire par notre serveur : une seule phrase dit les deux.
  import_meta_agent_faq: [
    'Cet import ajoute les questions nouvelles à la FAQ du Meta Business Agent, et les réponses changées remplacent celles qui y sont. Quand une adresse est donnée, notre serveur la lira. Il attend votre accord :',
    'This import adds the new questions to the Meta Business Agent’s FAQ, and the changed answers replace the ones there. When an address is given, our server will read it. It waits for your consent:',
  ],
  update_meta_agent_skill: [
    'Cette modification remplace cette consigne du Meta Business Agent, chez Meta, qui la relit avant qu’il la suive. Elle attend votre accord :',
    'This change replaces this instruction of the Meta Business Agent, at Meta, which reviews it before the agent follows it. It waits for your consent:',
  ],
  update_meta_agent_interactive_message: [
    'Cette modification remplace le contenu de ce message interactif du Meta Business Agent, ou le moment où il l’envoie. S’il est allumé, il s’en sert aussitôt. Elle attend votre accord :',
    'This change replaces the content of this interactive message of the Meta Business Agent, or when it sends it. If the agent is on, it uses it at once. It waits for your consent:',
  ],
  update_meta_agent_tool: [
    'Cette modification remplace ce que cet outil du Meta Business Agent fait, ou les mots qui lui disent quand s’en servir ; un agent IA qui partage l’outil change aussi. Elle attend votre accord :',
    'This change replaces what this tool of the Meta Business Agent does, or the words that tell it when to use it; an AI agent that shares the tool changes too. It waits for your consent:',
  ],
  update_meta_agent_settings: [
    'Cette modification remplace les phrases que le Meta Business Agent ne doit jamais dire, ou le message par lequel il passe la main. S’il est allumé, elle vaut aussitôt. Elle attend votre accord :',
    'This change replaces the phrases the Meta Business Agent must never say, or the message it hands over with. If the agent is on, it applies at once. It waits for your consent:',
  ],
  // 🔴 Meta remplace d'un coup tous les plafonds du Business Manager, partagés avec d'autres espaces (`set_meta_agent_budget`).
  set_meta_agent_budget: [
    'Ce réglage remplace d’un coup tous les plafonds de votre Business Manager chez Meta, partagés avec vos autres numéros et espaces ; retirer le plafond laisse la dépense de l’agent sans borne. Il attend votre accord :',
    'This setting replaces at once all the caps of your Business Manager at Meta, shared with your other numbers and workspaces; removing the cap leaves the agent’s spending without a limit. It waits for your consent:',
  ],
  // HubSpot, Shopify et WooCommerce (lot 10). Allumée ou éteinte, l'automation garde son état : l'appel ne le dit pas.
  set_hubspot_line: [
    'Cette modification remplace le premier message de cette automation HubSpot. Si elle reste allumée, le nouveau part dès le prochain envoi. Elle attend votre accord :',
    'This change replaces the first message of this HubSpot automation. If it stays on, the new one goes out from the next send. It waits for your consent:',
  ],
  set_shopify_message: [
    'Cette modification remplace le premier message de cette automation Shopify et la laisse éteinte. Elle attend votre accord :',
    'This change replaces the first message of this Shopify automation and leaves it off. It waits for your consent:',
  ],
  set_hubspot_fields: [
    'Cette modification remplace toute la liste des champs HubSpot importés : un champ absent de la nouvelle liste n’est plus mis à jour sur les fiches. Elle attend votre accord :',
    'This change replaces the whole list of imported HubSpot fields: a field missing from the new list is no longer updated on the records. It waits for your consent:',
  ],
  // 🔴 « Créer des tâches » est un réglage du PORTAIL, pas de l'espace.
  set_hubspot_features: [
    'Ce réglage change « Créer des tâches dans HubSpot » pour tout le portail HubSpot, donc aussi pour les autres espaces qui y sont reliés ; s’il change d’autres fonctions, elles sont dans le détail. Il attend votre accord :',
    'This setting changes “Create tasks in HubSpot” for the whole HubSpot portal, so also for the other workspaces linked to it; if it changes other features, they are in the details. It waits for your consent:',
  ],
  set_woocommerce_automation: [
    'Ce geste retire l’attestation de votre boutique WooCommerce : ses deux messages automatiques s’éteignent, un rattrapage de commandes en cours s’arrête, et rien ne se rallume sans une nouvelle attestation. Il attend votre accord :',
    'This withdraws your WooCommerce store’s attestation: its two automatic messages turn off, a running order catch-up stops, and nothing turns on again without a new attestation. It waits for your consent:',
  ],
  withdraw_shopify_consent: [
    'Ce geste retire l’attestation de votre boutique Shopify : ses messages automatiques s’éteignent, un rattrapage de commandes en cours s’arrête, et rien ne se rallume sans une nouvelle attestation. Il attend votre accord :',
    'This withdraws your Shopify store’s attestation: its automatic messages turn off, a running order catch-up stops, and nothing turns on again without a new attestation. It waits for your consent:',
  ],
  // L'agent IA et les serveurs MCP (lot 11) : la console n'en garde aucune version.
  update_knowledge: [
    'Cette modification remplace le texte de cette fiche de connaissance de l’agent IA, sans retour arrière. S’il est actif, il répond aussitôt avec le nouveau. Elle attend votre accord :',
    'This change replaces the text of this knowledge entry of the AI agent, with no way back. If the agent is active, it answers with the new text at once. It waits for your consent:',
  ],
  set_agent_action: [
    'Cette modification remplace la consigne de cette action de l’agent IA, ou toute la liste des champs qu’elle remplit, sans retour arrière. Elle attend votre accord :',
    'This change replaces the instruction of this action of the AI agent, or the whole list of fields it fills in, with no way back. It waits for your consent:',
  ],
  update_mcp_tool: [
    'Cette modification remplace le texte « Quand ne pas l’appeler » de cet outil MCP, sans retour arrière, pour tous les agents qui l’ont ; irréversible, il perd aussi l’autonomie que vous lui aviez accordée. Elle attend votre accord :',
    'This change replaces the “When not to call it” text of this MCP tool, with no way back, for every agent that has it; if irreversible, it also loses the autonomy you had granted it. It waits for your consent:',
  ],
  import_mcp_tools: [
    'Cet import met à jour les outils de ce serveur MCP : un outil qu’il a retiré ne sert plus aux agents qui l’ont, et un outil qu’il a changé non plus, tant que vous ne l’avez pas réactivé. Il attend votre accord :',
    'This import updates this MCP server’s tools: a tool it removed no longer serves the agents that have it, nor does a tool it changed, until you reactivate it. It waits for your consent:',
  ],
  update_connector_call: [
    'Cette modification remplace en entier les paramètres, les en-têtes, les données ou le corps de cet appel, sans retour arrière : une clé que vous y aviez mise à la main serait perdue. Elle attend votre accord :',
    'This change replaces the whole parameters, headers, data or body of this call, with no way back: a key you typed there yourself would be lost. It waits for your consent:',
  ],
  update_webhook_endpoint: [
    'Cette modification remplace les événements que ce webhook sortant reçoit, ou le met en pause : ce qui arrive pendant une pause ne lui sera pas envoyé plus tard. Elle attend votre accord :',
    'This change replaces the events this outgoing webhook receives, or pauses it: what happens during a pause will not be sent later. It waits for your consent:',
  ],
};
/** Les outils qui règlent une automation d'une boutique ou de HubSpot (lot 10) : leur accord la nomme, elle ne change pas de nom. */
const MESSAGES_AUTOMATIQUES: ReadonlySet<string> = new Set(['set_shopify_message', 'set_woocommerce_automation', 'set_hubspot_line']);
/** Allumer autre chose qu'un message automatique : la phrase commune annonce des envois facturés par Meta (lot 11). */
const ALLUMAGES: Readonly<Record<string, readonly [string, string]>> = {
  set_channel_link: [
    'Avec ce réglage, le bouton de ce lien de votre chaîne est allumé : son scénario démarre tout seul pour chaque abonné qui envoie sa phrase. Il attend votre accord :',
    'With this setting, the button of this channel link is on: its scenario starts by itself for each subscriber who sends its phrase. It waits for your consent:',
  ],
  update_widget: [
    'Avec ce réglage, la bulle de ce widget est allumée sur les sites où elle est posée : chaque visiteur qui écrit reçoit la réponse prévue par le widget. Il attend votre accord :',
    'With this setting, this widget’s bubble is on, on the sites where it is placed: each visitor who writes gets the answer set for the widget. It waits for your consent:',
  ],
};
/** L'écrasement des valeurs de fiches de contacts (relecture du lot 7), et de toute écriture sans phrase à elle. */
const ECRASEMENT_DE_FICHES: readonly [string, string] = [
  'Cette écriture remplace ou vide des valeurs sur des fiches de contacts, sans retour arrière. Elle attend votre accord :',
  'This change replaces or clears values on contact records, with no way back. It waits for your consent:',
];

/** Ce que l'admin accorde, par raison ; l'écrasement a une phrase par outil (`ECRASEMENTS`). */
const PHRASES_DACCORD: Readonly<Record<string, readonly [string, string]>> = {
  // Parité des deux CSM, lot 10 : ce clic tient lieu de la page du oui des autres automations.
  allumage: [
    'Avec ce réglage, ce message automatique est allumé : il part ensuite tout seul à vos clients, à chaque événement, et Meta facture chaque envoi. Il attend votre accord :',
    'With this setting, this automatic message is on: it then goes out by itself to your customers, at each event, and Meta charges for each send. It waits for your consent:',
  ],
  attestation: [
    'Ce réglage enregistre, en votre nom, l’attestation que les clients de votre boutique ont accepté vos messages WhatsApp, offres comprises, sans allumer de message. Pour WooCommerce, ses messages standard partent alors en validation chez Meta. Il attend votre accord :',
    'This setting records, in your name, the attestation that your store’s customers agreed to receive your WhatsApp messages, offers included, without turning any message on. For WooCommerce, its standard messages are then sent to Meta for approval. It waits for your consent:',
  ],
  sortie: ['Le CSM veut appeler une adresse hors de Messaging Me :', 'The assistant wants to call an address outside Messaging Me:'],
  // Parité des deux CSM, lot 5 : l'effet en clair, ce que l'import crée et ce qu'il déclare.
  import: [
    'Cet import crée ou complète des fiches de contacts, déclarées consentantes à vos messages WhatsApp sous l’attestation donnée pour votre boutique ou votre outil (pour une liste HubSpot, le consentement géré dans HubSpot) ; les fiches créées prennent des places de votre offre. Il attend votre accord :',
    'This import creates or updates contact records, declared as consenting to your WhatsApp messages under the attestation given for your store or tool (for a HubSpot list, the consent managed in HubSpot); the records created take places in your plan. It waits for your consent:',
  ],
  // Parité des deux CSM, lot 7 : le coût se dit avant de partir, comme le bouton « Transcrire » de l'Inbox.
  cout: [
    'Transcrire ce vocal est payé sur le crédit IA de votre espace, sauf s’il est déjà transcrit (une traduction dans une autre langue est payée en plus). Il attend votre accord :',
    'Transcribing this voice message is paid from your workspace’s AI credit, unless it is already transcribed (a translation into another language is paid on top). It waits for your consent:',
  ],
};
/** Le même allumage, quand l'appel donne un modèle : il remplace le premier message. */
const ALLUMAGE_AVEC_MODELE: readonly [string, string] = [
  'Avec ce réglage, ce message automatique est allumé : il part ensuite tout seul à vos clients, à chaque événement, et Meta facture chaque envoi. Le modèle donné remplace son premier message. Il attend votre accord :',
  'With this setting, this automatic message is on: it then goes out by itself to your customers, at each event, and Meta charges for each send. The template given replaces its first message. It waits for your consent:',
];
/** Rendre le numéro fourni à la fin de la formule Pro (raison `abonnement`, lot 12) ; le garder se dit avec son prix (`numeroGarde`). */
const NUMERO_RENDU: readonly [string, string] = [
  'Votre numéro fourni sera rendu à la fin de votre formule Pro : ses envois seront coupés, puis il sera libéré 7 jours après. Ce choix se change tant que la formule court. Il attend votre accord :',
  'Your provided number will be given back when your Pro plan ends: its sending stops, and it is released 7 days later. You can change this choice while the plan runs. It waits for your consent:',
];

/** Une écriture après une lecture de tiers, et toute raison qu'une API plus récente ajouterait. */
const ACCORD_APRES_LECTURE: readonly [string, string] = [
  'Le CSM a lu des messages ou des fiches de vos contacts ; avant de faire ce réglage, il vous demande votre accord :',
  'The assistant read your contacts’ messages or records; before making this change, it asks for your consent:',
];

/** Garder le numéro fourni après la formule Pro : son prix, écrit dans la devise de l'espace. */
const numeroGarde = (prix: string): readonly [string, string] => [
  `Votre numéro fourni sera gardé à la fin de votre formule Pro : il coûtera alors ${prix} HT par mois, sur la même carte. Ce choix attend votre accord :`,
  `Your provided number will be kept when your Pro plan ends: it will then cost ${prix} excl. VAT a month, on the same card. This choice waits for your consent:`,
];

/** L'IA que le CSM d'une agence donnerait à un client : son montant, ou sans limite. */
function iaDuClient(args: string): readonly [string, string] {
  let budget: unknown;
  try { budget = (JSON.parse(args) as { ai_budget_eur?: unknown }).ai_budget_eur; } catch { /* des arguments coupés : le détail les montre */ }
  return typeof budget === 'number' ? [
    `Ce client aura une IA avec ${budget} € de budget, pris sur votre crédit à mesure qu’elle répond. Ce réglage attend votre accord :`,
    `This client will have an AI with a budget of €${budget}, taken from your credit as it answers. This setting waits for your consent:`,
  ] : [
    'Ce client aura une IA sans limite de budget, payée par votre crédit à mesure qu’elle répond. Ce réglage attend votre accord :',
    'This client will have an AI with no budget limit, paid from your credit as it answers. This setting waits for your consent:',
  ];
}

/** La phrase d'un accord. */
function phraseDAccord({ raison, outil, arguments: args }: NonNullable<SeanceCsm['accord']>, devise: Devise): readonly [string, string] {
  // Relecture du lot 7 : l'action en masse de la console fait cliquer ; le CSM n'écrase ni ne vide rien de lui-même.
  if (raison === 'ecrasement') return (Object.hasOwn(ECRASEMENTS, outil) ? ECRASEMENTS[outil] : undefined) ?? ECRASEMENT_DE_FICHES;
  if (raison === 'allumage' && Object.hasOwn(ALLUMAGES, outil)) return ALLUMAGES[outil]!;
  if (raison === 'allumage' && args.includes('"template":')) return ALLUMAGE_AVEC_MODELE;
  if (raison === 'cout' && REGLENT_L_IA_D_UN_CLIENT.has(outil)) return iaDuClient(args);
  if (raison === 'abonnement') return args.includes('"rendre":true') ? NUMERO_RENDU : numeroGarde(prixEn(TARIFS_HT[devise].numero.mois, devise));
  return (raison !== undefined && Object.hasOwn(PHRASES_DACCORD, raison) ? PHRASES_DACCORD[raison] : undefined) ?? ACCORD_APRES_LECTURE;
}

/** L'automation d'une boutique que l'accord nomme, dans la langue de l'écran : l'API en donne le libellé français (`NOMS_ACTUELS`, `src/csm/console/executeur.ts`). */
function nomDeLAutomation(objet: string, t: (fr: string, en?: string) => string): string {
  const [, fr, boutique] = /^(.+) \((Shopify|WooCommerce)\)$/.exec(objet) ?? [];
  const libelle = Object.values<readonly [string, string]>(boutique === 'Shopify' ? LIBELLES_AUTOMATIONS : LIBELLES_AUTOMATIONS_WOO).find((l) => l[0] === fr);
  return libelle === undefined ? objet : `${t(libelle[0], libelle[1])} (${boutique})`;
}

/** Chez une agence, l'accord d'un coût porte sur l'IA d'un client (`donneUneIa`, `src/csm/console/fil.ts`), qu'il nomme. */
const REGLENT_L_IA_D_UN_CLIENT: ReadonlySet<string> = new Set(['create_client', 'set_client_ai']);
/** Ce que le CSM d'une agence prépare sur la page « Clients » et que la personne confirme : son écran s'ouvre comme par `emmener`. */
const A_CONFIRMER_CHEZ_L_AGENCE: ReadonlySet<string> = new Set(['set_client_plan', 'set_client_credit_line']);
/** Le CSM a-t-il préparé ce que la personne vient de confirmer (ce client, cette formule ou sa ligne de crédit), sans le savoir déjà ? */
function attendLaConfirmation(fil: readonly EntreeCsm[], g: ClientRegleCsm): boolean {
  const i = fil.findLastIndex((x) => {
    if (x.role !== 'outil' || !A_CONFIRMER_CHEZ_L_AGENCE.has(x.outil) || x.erreur || typeof x.emmener !== 'string') return false;
    const p = new URL(x.emmener, window.location.origin).searchParams;
    return p.get('client') === g.client && p.get('formule') === g.formule;
  });
  return i >= 0 && !fil.slice(i + 1).some((x) => x.role === 'client' && x.texte === g.phrase);
}

/**
 * Un outil permis dont UN geste, sans retour, n'est jamais fait par le CSM : son refus ouvre l'écran du bouton (seul un
 * refus d'exclusion porte `emmener`, `src/csm/console/pas.ts`) et se dit par ce bouton. Un arrêt refusé n'est pas une pause.
 */
const VERBES_DU_BOUTON_MONTRE: Readonly<Record<string, readonly [string, string]>> = {
  control_campaign: ['Je vous montre le bouton qui arrête la campagne', 'Showing you the button that stops the campaign'],
  // Ce que la personne crée elle-même (essai 417).
  create_webhook_endpoint: ['Je vous montre où créer l’adresse', 'Showing you where to create the address'],
  create_api_key: ['Je vous montre où créer la clé', 'Showing you where to create the key'],
  update_webhook_endpoint: ['Je vous montre où renouveler le secret', 'Showing you where to rotate the secret'],
  invite_member: ['Je vous montre où inviter un membre', 'Showing you where to invite a member'],
  create_mcp_server: ['Je vous montre où déclarer le serveur MCP', 'Showing you where to declare the MCP server'],
  // Écrire à un contact : la personne envoie, dans l'Inbox.
  send_message: ['Je vous montre où l’envoyer', 'Showing you where to send it'],
  reply_in_open_window: ['Je vous montre où répondre', 'Showing you where to reply'],
};

/** Un refus d'exclusion qui ouvre l'écran et y entoure le bouton de la personne : ce que le CSM devait faire, pas un échec. */
const montreUnBouton = (e: { erreur: boolean; montrer?: string | null }): boolean => e.erreur && typeof e.montrer === 'string';

/** Le libellé d'une ligne d'outil : celui du bouton qu'un refus montre, sinon celui de l'outil. */
function libelleDeLaLigne(e: { outil: string; erreur: boolean; emmener: string | null }, t: (fr: string, en?: string) => string): string {
  const bouton = e.erreur && e.emmener !== null && Object.hasOwn(VERBES_DU_BOUTON_MONTRE, e.outil) ? VERBES_DU_BOUTON_MONTRE[e.outil] : undefined;
  return bouton === undefined ? libelleOutil(e.outil, t) : t(bouton[0], bouton[1]);
}

function libelleOutil(outil: string, t: (fr: string, en?: string) => string): string {
  const verbe = VERBES[outil];
  if (verbe) return t(verbe[0], verbe[1]);
  const fiche = Object.hasOwn(CATALOGUE_MCP, outil) ? (CATALOGUE_MCP as Record<string, { scope?: string }>)[outil] : undefined;
  return fiche?.scope === 'mcp:write' ? t('Je fais un réglage dans votre espace', 'Making a change in your workspace')
    : t('Je consulte votre espace', 'Looking at your workspace');
}

/** Ce que l'admin autorise, en clair (`lignesDeLAccord`) ; rien quand l'appel ne porte rien de lisible, « Le détail » reste. */
function LignesDeLAccord({ accord, tenantId }: { accord: NonNullable<SeanceCsm['accord']>; tenantId: string | null }) {
  const t = useT();
  const lignes = lignesDeLAccord(accord, useChampsFiltrables(tenantId), t);
  if (lignes.length === 0) return null;
  return (
    <dl className="mt-1 grid max-h-48 grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 overflow-auto" data-testid="csm-accord-lignes">
      {lignes.map(([libelle, valeur], i) => (
        <Fragment key={i}>
          <dt className="text-ink-700">{libelle}</dt>
          <dd className="min-w-0 break-words font-medium text-ink-900">{valeur}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

const ETAT_ACTION: Readonly<Record<EtatActionCsm, readonly [string, string]>> = {
  propose: ['Proposé', 'Proposed'],
  valide: ['Validé', 'Approved'],
  construit: ['Construit', 'Built'],
  teste: ['Testé', 'Tested'],
  en_ligne: ['En ligne', 'Live'],
};

/** Le chemin d'une adresse de la console, pour l'ouvrir à côté du panneau ; une adresse d'ailleurs ne s'ouvre pas. */
function cheminDe(adresse: string): string | null {
  try {
    const url = new URL(adresse, window.location.origin);
    return url.origin === window.location.origin && !url.pathname.startsWith('//') ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch {
    return null;
  }
}

/** Le code d'un refus de la route (`occupee`, `pleine`, `introuvable`, `credit`, `plafond`), absent pour une route absente. */
function codeDuRefus(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const corps = err.corps as { code?: unknown } | null | undefined;
  return typeof corps?.code === 'string' ? corps.code : null;
}

type Erreur = { texte: string; action: 'credit' | 'reprendre' | 'nouvelle' | null };

const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Le style d'une adresse cliquable du texte du CSM. */
const CLASSE_LIEN = 'break-all font-medium text-brand-700 underline hover:text-brand-800';

/**
 * Une adresse du texte du CSM (parité des deux CSM, lot 6, Julien à l'essai 401 : « le lien n'était pas cliquable ») : un
 * écran de la console s'ouvre à côté du panneau, comme ses autres liens ; une page d'ailleurs, dans un nouvel onglet, son
 * adresse toujours lisible (un libellé seul cacherait où il mène) ; une adresse illisible reste du texte.
 */
function LienDuCsm({ s }: { s: SegmentCsm & { lien: string } }) {
  const d = typeof window === 'undefined' ? null : destinationDuLien(s.lien, window.location.origin);
  const texte = s.gras ? <strong className="font-semibold">{s.texte}</strong> : s.texte;
  if (d === null) return <>{texte}</>;
  if ('interne' in d) return <Link href={d.interne} className={CLASSE_LIEN} data-testid="csm-lien">{texte}</Link>;
  const lien = <a href={d.externe} target="_blank" rel="noopener noreferrer" className={CLASSE_LIEN} data-testid="csm-lien-externe">{s.etiquette ? d.externe : texte}</a>;
  return s.etiquette ? <>{texte} ({lien})</> : lien;
}

/**
 * Le texte du CSM mis en forme (`blocsDuCsm` : paragraphes, listes à puces ou numérotées, titres ; gras, code, adresses,
 * et les phrases liées à une zone, `[phrase](repere:cle)`) ; jamais du HTML. Une phrase liée devient un bouton d'où part la
 * flèche (`data-fleche-source`, numérotée dans l'ordre du message) ; une clé inconnue reste du texte.
 */
function TexteDuCsm({ texte, idMessage, onRepere, titre }: {
  texte: string; idMessage: string; onRepere: (cle: string, source: string) => void; titre: string;
}) {
  let rang = 0;
  const enLigne = (t: string) => segmentsDuCsm(t).map((s, j) => {
    if (s.repere !== undefined && zoneCsm(s.repere)) {
      const source = `${idMessage}:${rang++}`;
      const cle = s.repere;
      return (
        // En couleur, une petite flèche, sans soulignement (essai 372, Julien : soulignée, la phrase se lisait comme un lien
        // d'action) : elle montre l'endroit de l'écran, elle ne fait rien d'autre.
        <button key={j} type="button" data-fleche-source={source} data-repere={cle} onClick={() => onRepere(cle, source)} title={titre}
          className="rounded-controle font-medium text-brand-700 hover:bg-brand-50">
          {s.texte}
          <Icone nom="montrer" taille="mini" className="ml-0.5 inline-block" />
        </button>
      );
    }
    if (s.lien !== undefined) return <LienDuCsm key={j} s={{ ...s, lien: s.lien }} />;
    return s.gras ? <strong key={j} className="font-semibold">{s.texte}</strong>
      : s.code ? <code key={j} className="rounded-controle bg-ink-100 px-1 text-xs">{s.texte}</code>
        : <Fragment key={j}>{s.texte}</Fragment>;
  });
  return (
    <>
      {blocsDuCsm(texte).map((b, i) => {
        if (b.type === 'titre') return <p key={i} className="font-semibold">{enLigne(b.texte)}</p>;
        if (b.type === 'puces') return <ul key={i} className="list-disc space-y-1 pl-5">{b.items.map((it, j) => <li key={j}>{enLigne(it)}</li>)}</ul>;
        if (b.type === 'numeros') return <ol key={i} className="list-decimal space-y-1 pl-5">{b.items.map((it, j) => <li key={j}>{enLigne(it)}</li>)}</ol>;
        return <p key={i}>{b.lignes.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{enLigne(l)}</Fragment>)}</p>;
      })}
    </>
  );
}

/** Combien de pas une relance enchaîne au plus avant de rendre la main (le serveur borne déjà les pas par message). */
const PAS_PAR_RELANCE = 60;

/**
 * Le temps qu'une action reste à l'écran avant le pas suivant (4.4 c, Julien : « guider step by step »). Tenu par le
 * module, pas par le panneau : l'écran que l'action ouvre remonte la coquille, et le panneau de la page suivante, qui
 * reprend la boucle, doit l'attendre lui aussi.
 */
const PAUSE_MONTRER_MS = 3000;
const PAUSE: { jusqua: number } = { jusqua: 0 };

/**
 * Le bouton entouré, d'une page à l'autre : `montrer` ouvre l'écran du bouton, la navigation remonte la coquille et le
 * panneau avec elle ; le module, lui, reste. Deux minutes au plus, comme le cadre lui-même.
 */
const CADRE_MAX_MS = 120_000;
/**
 * Le temps qu'un cadre laisse à son élément pour arriver à l'écran (une liste qui se charge) ; au-delà, le panneau dit qu'il
 * n'y est pas au lieu de l'attendre deux minutes en silence (relecture de la 4.4 e : un champ de base, un uuid inventé).
 */
const CADRE_ABSENT_MS = 10_000;
/**
 * Les cadres en cours, et la flèche de chacun : plusieurs quand un message demande plusieurs gestes (essai 371, Julien :
 * « ce qui serait top c'est qu'il y ait 2 flèches sur le même texte »), un seul pour une action, un « voir » ou un clic.
 */
const CADRE: { cadres: readonly Cadre[]; jusqua: number; tenantId: string | null; page: string | null } = {
  cadres: [], jusqua: 0, tenantId: null, page: null,
};
/**
 * `defiler` : posé à la création, sur le premier cadre d'un message (relecture de l'essai 371) ; tenu par le cadre et non
 * par son rang, pour que l'effacement du premier ne remonte pas le suivant, qui ferait sauter la page pendant une saisie.
 */
type Cadre = { testid: string; source: string | null; defiler: boolean };
/** Le chemin seul d'une adresse de la console (sans requête ni ancre), ou `null`. */
function cheminSeul(adresse: string): string | null {
  try {
    return new URL(adresse, window.location.origin).pathname;
  } catch {
    return null;
  }
}
/**
 * Le cadre en cours DE CET ESPACE (un changement d'espace, navigation sans rechargement, ne l'emporte pas) et DE CETTE PAGE
 * (4.5, relecture de la 4.4 f : la personne partie d'elle-même sur un autre écran n'y emporte pas le cadre, ni sa note
 * « pas affiché »), et la phrase d'où part sa flèche (`null` : un `montrer`, sans flèche).
 */
function cadresEnCours(tenantId: string): readonly Cadre[] {
  const ici = CADRE.page === null || CADRE.page === window.location.pathname;
  return CADRE.tenantId === tenantId && ici && Date.now() < CADRE.jusqua ? CADRE.cadres : [];
}

/** L'élément d'un `data-testid` est-il affiché sur la page ? */
function affiche(testid: string): boolean {
  const el = document.querySelector(`[data-testid="${CSS.escape(testid)}"]`);
  const r = el?.getBoundingClientRect();
  return r !== undefined && r.width > 0 && r.height > 0;
}

/**
 * L'adresse d'un objet est-elle exactement celle de l'écran affiché, sa requête comprise (4.4 c) : la liste des agents et
 * la fiche d'un agent partagent leur chemin, pas leur requête.
 */
function memeAdresse(chemin: string): boolean {
  try {
    const u = new URL(chemin, window.location.origin);
    return u.pathname === window.location.pathname && u.search === window.location.search;
  } catch {
    return false;
  }
}

/** Le chemin d'un repère est-il celui de l'écran affiché (le même chemin, onglet et volet à part) ? */
function surCetEcran(chemin: string | null): boolean {
  if (chemin === null) return true;
  try {
    return new URL(chemin, window.location.origin).pathname === window.location.pathname;
  } catch {
    return false;
  }
}

/**
 * Un champ de la page (hors du panneau) est-il en cours de saisie ? Remonter la page viderait ce qui n'est pas enregistré :
 * le panneau propose alors de recharger l'écran au lieu de le faire (relecture de la 4.4).
 */
function saisieEnCours(): boolean {
  return estUnChampDeLaPage(document.activeElement);
}

/** Un champ de saisie de la page, hors du panneau. */
function estUnChampDeLaPage(el: Element | null): boolean {
  if (!(el instanceof HTMLElement) || el.closest('[data-testid="panneau-csm"]')) return false;
  return el.isContentEditable || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/** Une recherche ne s'enregistre nulle part : ce qui y est resté tapé ne retient pas l'écran où l'assistant mène. */
const estUneRecherche = (el: Element | null): boolean =>
  el instanceof HTMLInputElement && (el.type === 'search' || el.getAttribute('role') === 'searchbox');

const adresseAffichee = (): string => `${window.location.pathname}${window.location.search}`;

/**
 * L'adresse de la page où la personne a SAISI quelque chose, même sans le focus (relecture de la 4.4 c : elle écrit
 * ensuite au panneau, et une écriture du CSM quittait la page, son formulaire à moitié rempli perdu). Tenue par le
 * module : le panneau se remonte à chaque page, et l'oublie quand la page affichée n'est plus celle-là.
 */
const SAISIE: { adresse: string | null; champs: Element[] } = { adresse: null, champs: [] };
/**
 * Un formulaire de la page déclare-t-il des changements non enregistrés (4.4 f) ? L'éditeur d'un appel le fait : ses
 * onglets démontent leurs champs (« Essayer » ouvre la Réponse), qu'aucun champ touché ne suivrait.
 */
function brouillonDeclare(): boolean {
  return Array.from(document.querySelectorAll(`[${NON_ENREGISTRE}]`)).some((el) => !el.closest('[data-testid="panneau-csm"]'));
}
/**
 * La page affichée porte-t-elle une saisie NON ENREGISTRÉE : un brouillon déclaré, ou un champ texte touché depuis son
 * ouverture ou la dernière écriture réussie de la page, encore à l'écran et encore rempli (4.4 e : la clé collée puis
 * enregistrée vide son champ). Une case ou une liste n'est jamais « vide » : elle ne retient plus l'écran (relecture de la
 * 4.4 e, où une case cochée le retenait toute la visite).
 */
function pageModifiee(): boolean {
  if (brouillonDeclare()) return true;
  if (SAISIE.adresse === null || SAISIE.adresse !== adresseAffichee()) return false;
  return SAISIE.champs.some((c) => {
    if (!c.isConnected || c instanceof HTMLSelectElement) return false;
    if (c instanceof HTMLInputElement && (c.type === 'checkbox' || c.type === 'radio')) return false;
    if (c instanceof HTMLInputElement || c instanceof HTMLTextAreaElement) return c.value.trim() !== '';
    return (c.textContent ?? '').trim() !== '';
  });
}

/**
 * Une écriture qui n'enregistre rien de la page : un essai, un aperçu, une route du CSM lui-même, ou un fichier déposé dans
 * la médiathèque (le bouton du panneau, lot 6, ou le champ d'image d'un formulaire, que son « Enregistrer » garde ensuite).
 */
const ECRITURE_SANS_ENREGISTREMENT = /\/csm\/|\/(?:test|apercu|preview)(?:$|[/?])|\/embedded-signup\/(?:etape|contact-perdu|aide)(?:$|[/?])|\/rcs\/media(?:$|[/?])/;

/**
 * CE QUE LA CONSOLE A ANNONCÉ ET QUE LE PANNEAU N'A PAS ENCORE TRANSMIS (4.5) : le dernier essai d'un appel, et la dernière
 * étape de la page « Connecter WhatsApp ». Tenus et écoutés par le MODULE, pas par le panneau (relecture de la 4.4 f) : un
 * clic pendant que le CSM travaille, juste après un remontage, ou panneau fermé (au téléphone, sa feuille couvre la page)
 * ne se perd plus ; le panneau suivant le transmet dès qu'il peut, s'il est toujours attendu. Un essai de plus de dix
 * minutes ne part plus ; une étape ne part qu'une fois par séance, et de nouveau quand ce qui se clique à l'écran change.
 */
const EN_ATTENTE: {
  essai: { e: EssaiCsm; le: number } | null; etape: EtapeAffichee | null; etapeTransmise: string | null; prevenir: (() => void) | null;
  /** Le dernier clic sur un bouton que le CSM a pu préparer (lot 6) : la page du oui, ou le « Publier » d'un scénario. */
  oui: { g: GesteOuiCsm; le: number } | null;
  /** Ce que l'agence vient de confirmer pour un client (`CSM_CLIENT_REGLE_EVENT`). */
  regle: { g: ClientRegleCsm; le: number } | null;
} = { essai: null, etape: null, etapeTransmise: null, prevenir: null, oui: null, regle: null };
const ESSAI_ATTENTE_MAX_MS = 10 * 60_000;
/**
 * Une étape ne part qu'une fois l'écran posé (essai 372) : sans annonce nouvelle pendant ce délai. Un bouton qui en
 * remplace un autre une fois l'abonnement lu ne fait ainsi pas parler le CSM deux fois, la première de travers. Tant que
 * sa minuterie court, l'étape attend : c'est elle qui rappelle le panneau, jamais une comparaison à l'horloge du poste,
 * qui peut reculer (relecture de l'essai 372).
 */
const ECRAN_STABLE_MS = 700;
let minuterieEtape: ReturnType<typeof setTimeout> | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener(CSM_ESSAI_EVENT, (ev) => {
    const d = (ev as CustomEvent<EssaiCsm | undefined>).detail;
    if (d === undefined) return;
    EN_ATTENTE.essai = { e: d, le: Date.now() };
    EN_ATTENTE.prevenir?.();
  });
  window.addEventListener(CSM_OUI_EVENT, (ev) => {
    const d = (ev as CustomEvent<GesteOuiCsm | undefined>).detail;
    if (d === undefined) return;
    EN_ATTENTE.oui = { g: d, le: Date.now() };
    EN_ATTENTE.prevenir?.();
  });
  window.addEventListener(CSM_CLIENT_REGLE_EVENT, (ev) => {
    EN_ATTENTE.regle = { g: (ev as CustomEvent<ClientRegleCsm>).detail, le: Date.now() };
    EN_ATTENTE.prevenir?.();
  });
  window.addEventListener(CSM_TUNNEL_EVENT, (ev) => {
    const d = (ev as CustomEvent<EtapeAffichee | undefined>).detail;
    if (d === undefined) return;
    EN_ATTENTE.etape = d;
    if (minuterieEtape !== null) clearTimeout(minuterieEtape);
    minuterieEtape = setTimeout(() => { minuterieEtape = null; EN_ATTENTE.prevenir?.(); }, ECRAN_STABLE_MS);
  });
}

/** Les états d'une mise en ligne qui ne changent plus : lus une fois, ils ne se relisent pas à chaque page. */
const OUI_FIGES: ReadonlySet<string> = new Set(['faite', 'echouee', 'expiree', 'remplacee']);
/** L'état lu de chaque bouton du oui du résumé, par son identifiant (lot 6) ; un état figé y reste. */
const ETATS_DU_OUI = new Map<string, string>();

/** Les boutons du oui du résumé lus au plus : les plus récents. */
const OUIS_DU_RESUME_MAX = 5;

/**
 * Les boutons du oui que le CSM a préparés dans la séance, du plus récent au plus ancien, chacun une fois : son identifiant
 * et sa page. Une ligne qui ne garde pas de bouton (`go_live` absent d'une API d'avant le lot 6, ou `null` sur une ligne
 * écrite avant lui) se replie sur un `propose_go_live`, comme avant, son identifiant lu dans l'adresse de sa page.
 */
function ouisDuFil(fil: readonly EntreeCsm[]): Array<{ id: string; chemin: string }> {
  const ouis: Array<{ id: string; chemin: string }> = [];
  for (let i = fil.length - 1; i >= 0 && ouis.length < OUIS_DU_RESUME_MAX; i--) {
    const e = fil[i]!;
    if (e.role !== 'outil' || e.etat !== 'fait' || e.erreur) continue;
    let oui: { id: string; chemin: string } | null = null;
    if (typeof e.go_live === 'string') oui = { id: e.go_live, chemin: CHEMIN_CSM.miseEnLigne(e.go_live) };
    else if (e.outil === 'propose_go_live' && e.ecran !== null) {
      const chemin = cheminDe(e.ecran);
      const id = chemin === null ? null : new URL(chemin, window.location.origin).searchParams.get('id');
      if (chemin !== null) oui = { id: id ?? chemin, chemin };
    }
    if (oui !== null && !ouis.some((o) => o.id === oui.id)) ouis.push(oui);
  }
  return ouis;
}

/** Le geste transmis à la route, tel que la règle commune du clic le lit (`ouiAttendu`). */
const gesteDe = (g: GesteOuiCsm): GesteDeOui => ('go_live_id' in g
  ? { go_live: g.go_live_id, ...(g.refus === undefined ? {} : { refus: g.refus }) }
  : { scenario: g.scenario_id });

/**
 * La page du oui affichée a-t-elle encore un bouton qui attend son clic (le oui, ou la reprise d'une interruption) ? La
 * page les déclare (`data-oui-attend`), comme un formulaire déclare ses changements non enregistrés.
 */
const ouiQuiAttend = (): boolean => window.location.pathname === PAGE_DU_OUI
  && Array.from(document.querySelectorAll('[data-oui-attend]')).some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });

/** La zone est-elle, à l'écran, la réponse déjà choisie de sa question (`aria-pressed`) ? */
function estChoisieALEcran(testid: string): boolean {
  return document.querySelector(`[data-testid="${CSS.escape(testid)}"]`)?.getAttribute('aria-pressed') === 'true';
}

/** L'adresse qu'un outil a rendue est-elle celle de l'écran affiché (le même chemin, requête et ancre à part) ? */
function estLEcranAffiche(adresse: string): boolean {
  try {
    const url = new URL(adresse, window.location.origin);
    return url.origin === window.location.origin && url.pathname === window.location.pathname;
  } catch {
    return false;
  }
}

interface PropsPanneauCsm {
  tenantId: string;
  /** L'espace d'une agence : son CSM s'occupe de ses clients et de son compte (`src/csm/console/agence.ts`). */
  agence?: boolean;
  ecranCle: string;
  /** Une demande préparée par l'écran (`DemanderAuCsm`) : écrite dans la saisie, jamais envoyée à la place de la personne. */
  amorce: { phrase: string } | null;
  onFermer: () => void;
}

/** Le panneau sous sa garde : ce qu'il montre vient en partie du modèle, et l'écran d'à côté ne tombe pas avec lui. */
export function PanneauCsm(props: PropsPanneauCsm) {
  const t = useT();
  return (
    <GardeDeRendu repli={(reessayer) => (
      <div role="alert" data-testid="csm-tombe" className="flex flex-col items-start gap-3 px-4 py-4 text-sm text-danger-800">
        <p>{t('Le CSM n’a pas pu s’afficher. Le reste de la console fonctionne.', 'The assistant could not be displayed. The rest of the console works.')}</p>
        <div className="flex gap-2">
          <Bouton taille="petite" onClick={reessayer}>{t('Réessayer', 'Retry')}</Bouton>
          <Bouton taille="petite" variante="secondaire" onClick={props.onFermer} data-testid="csm-tombe-fermer">{t('Fermer', 'Close')}</Bouton>
        </div>
      </div>
    )}>
      <Panneau {...props} />
    </GardeDeRendu>
  );
}

function Panneau({ tenantId, agence = false, ecranCle, amorce, onFermer }: PropsPanneauCsm) {
  const t = useT();
  const router = useRouter();
  const devise = useOffre(tenantId)?.devise.code ?? 'eur';
  const [seance, setSeance] = useState<SeanceCsm | null>(null);
  const [erreur, setErreur] = useState<Erreur | null>(null);
  const [travaille, setTravaille] = useState(false);
  // L'historique des séances (plan 2026-12-21-csm-historique) : la liste à la place du fil, le message trouvé à rejoindre
  // une fois le fil affiché, puis surligné quelques secondes.
  const [historiqueOuvert, setHistoriqueOuvert] = useState(false);
  // Une référence, pas un état : la vider ne doit pas relancer le défilement, qui redescendrait alors en bas du fil.
  const aRejoindre = useRef<string | null>(null);
  const [surligne, setSurligne] = useState<string | null>(null);
  const [texte, setTexte] = useState('');
  const saisie = useRef<HTMLTextAreaElement>(null);
  const derniereAmorce = useRef('');
  useEffect(() => {
    if (!amorce) return;
    setHistoriqueOuvert(false);
    // Une autre proposition remplace la précédente, jamais ce que la personne a écrit elle-même.
    const precedente = derniereAmorce.current; // lue ici : React peut appeler la fonction après l'écriture d'en dessous
    setTexte((v) => (v.trim() === '' || v === precedente ? amorce.phrase : v));
    derniereAmorce.current = amorce.phrase;
  }, [amorce]);
  // La saisie ne prend le curseur qu'une fois la séance lue : avant, elle est fermée.
  useEffect(() => { if (amorce && seance) saisie.current?.focus(); }, [amorce, seance?.id]);
  /** Une réponse d'accord en vol : ses deux boutons se désactivent (un second clic rendrait un 404 trompeur). */
  const [accordEnCours, setAccordEnCours] = useState(false);
  /**
   * Les outils FAITS déjà traités (l'écran ouvert, le bouton entouré, l'écran remis à jour) : relus au premier chargement,
   * ils ne se rejouent pas à chaque page.
   */
  const traites = useRef<Set<string> | null>(null);
  /** Le bouton entouré (`montrer`) : repris d'une page à l'autre, puisque `emmener` remonte le panneau avec la coquille. */
  const [cadres, setCadres] = useState<readonly Cadre[]>(() => cadresEnCours(tenantId));
  /** Les outils dont l'écran affiché a été remis à jour (la ligne du fil le dit). */
  const [aJour, setAJour] = useState<ReadonlySet<string>>(() => new Set());
  /**
   * L'état lu du bouton du oui du résumé (lot 6), par son identifiant : relu à chaque page tant qu'il peut encore changer,
   * et dès qu'un clic sur une page du oui ou un « Publier » est annoncé (`CSM_OUI_EVENT`).
   */
  const [etatsDuOui, setEtatsDuOui] = useState<Readonly<Record<string, string>>>(() => Object.fromEntries(ETATS_DU_OUI));
  const [clicsAnnonces, setClicsAnnonces] = useState(0);
  useEffect(() => {
    const clic = (): void => setClicsAnnonces((n) => n + 1);
    window.addEventListener(CSM_OUI_EVENT, clic);
    return () => window.removeEventListener(CSM_OUI_EVENT, clic);
  }, []);
  /** Un cadre servi (son élément cliqué, son échéance), ou tous (`testid` absent) : chacun s'efface seul (essai 371). */
  const finDuCadre = useCallback((testid?: string) => {
    const reste = (l: readonly Cadre[]): readonly Cadre[] => (testid === undefined ? [] : l.filter((c) => c.testid !== testid));
    CADRE.cadres = reste(CADRE.cadres);
    setCadres(reste);
  }, []);
  /** `vers` : l'écran qui va s'ouvrir pour eux (leurs cadres l'y attendent) ; sans lui, l'écran affiché. */
  const poserCadres = useCallback((liste: readonly Omit<Cadre, 'defiler'>[], vers?: string) => {
    const page = vers === undefined ? window.location.pathname : cheminSeul(vers);
    // Un élément, un cadre : deux liens vers le même élément n'en posent qu'un (sa clé de rendu est son `testid`).
    const cadres = liste.filter((c, i) => liste.findIndex((d) => d.testid === c.testid) === i).map((c, i) => ({ ...c, defiler: i === 0 }));
    Object.assign(CADRE, { cadres, jusqua: Date.now() + CADRE_MAX_MS, tenantId, page });
    setCadres(cadres);
  }, [tenantId]);
  const poserCadre = useCallback((testid: string, source: string | null, vers?: string) => {
    poserCadres([{ testid, source }], vers);
  }, [poserCadres]);
  /**
   * Une phrase liée cliquée : la zone entourée et la flèche tirée ; si elle n'est pas sur cet écran, le sien s'ouvre d'abord
   * (le cadre et la flèche suivent : le module les garde pendant que la coquille se remonte).
   */
  const montrerRepere = useCallback((cle: string, source: string) => {
    const r = zoneCsm(cle);
    if (!r) return;
    if (affiche(r.testid)) {
      poserCadre(r.testid, source);
      return;
    }
    // Un objet (4.4 c) vit à une adresse précise, son onglet compris (`/agents` et la fiche `/agents?id=` sont deux écrans) ;
    // une zone, sur le chemin de son écran.
    const ailleurs = r.chemin !== null && (r.objet ? !memeAdresse(r.chemin) : !surCetEcran(r.chemin));
    if (r.chemin !== null && ailleurs) {
      poserCadre(r.testid, source, r.chemin);
      router.push(r.chemin);
      return;
    }
    // La zone n'est ni ici ni ailleurs (l'espace n'en a pas besoin, ou la page du oui est fermée) : le dire.
    setNote(t('Cette zone n’est pas affichée sur cet écran.', 'This area is not shown on this screen.'));
  }, [poserCadre, router, t]);
  /**
   * Le « voir » d'une action (4.4 c) : ce qu'elle a fait entouré, la flèche tirée de sa ligne, son écran rouvert s'il n'est
   * pas celui-ci, son adresse comprise (relecture de la 4.4 c : la fiche d'un autre agent au même onglet n'est pas la sienne).
   */
  const revoir = useCallback((chemin: string, testid: string, source: string) => {
    const ici = memeAdresse(chemin);
    poserCadre(testid, source, ici ? undefined : chemin);
    if (!ici) router.push(chemin);
  }, [poserCadre, router]);
  /** Une ligne brève du panneau (une zone absente de l'écran), qui s'efface d'elle-même. */
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (note === null) return;
    const fin = window.setTimeout(() => setNote(null), 6000);
    return () => window.clearTimeout(fin);
  }, [note]);
  /** Un cadre dont l'élément n'arrive pas à l'écran le dit, au lieu d'attendre deux minutes (relecture de la 4.4 e). */
  useEffect(() => {
    if (cadres.length === 0) return;
    const verif = window.setTimeout(() => {
      // Au téléphone, le panneau couvre la page : aucun cadre ne s'y pose, il n'y a rien à dire.
      if (window.innerWidth < LARGEUR_GUIDAGE_MIN) return;
      const absents = cadres.filter((c) => !affiche(c.testid));
      if (absents.length === 0) return;
      // Un geste parmi d'autres qui n'arrive pas s'efface sans un mot : les flèches qui restent guident (essai 371).
      if (absents.length === cadres.length) {
        setNote(t('Ce que je voulais vous montrer n’est pas affiché sur cet écran.', 'What I wanted to show you is not displayed on this screen.'));
      }
      for (const c of absents) finDuCadre(c.testid);
    }, CADRE_ABSENT_MS);
    return () => window.clearTimeout(verif);
  }, [cadres, finDuCadre, t]);
  /** Une saisie dans la page, hors du panneau : notée avec son adresse, oubliée quand la page affichée en change (4.4 c). */
  useEffect(() => {
    if (SAISIE.adresse !== adresseAffichee()) Object.assign(SAISIE, { adresse: null, champs: [] });
    const noter = (e: Event) => {
      const el = e.target as Element | null;
      if (!estUnChampDeLaPage(el) || estUneRecherche(el)) return;
      if (SAISIE.adresse !== adresseAffichee()) Object.assign(SAISIE, { adresse: adresseAffichee(), champs: [] });
      if (!SAISIE.champs.includes(el!)) SAISIE.champs.push(el!);
    };
    // Une écriture réussie de la page (4.4 f) : ce qui y était saisi est enregistré, et ne retient plus l'écran.
    const enregistre = (e: Event) => {
      const chemin = (e as CustomEvent<{ chemin?: unknown }>).detail?.chemin;
      if (typeof chemin === 'string' && !ECRITURE_SANS_ENREGISTREMENT.test(chemin)) SAISIE.champs = [];
    };
    document.addEventListener('input', noter, true);
    document.addEventListener('change', noter, true);
    window.addEventListener(ECRITURE_REUSSIE_EVENT, enregistre);
    return () => {
      document.removeEventListener('input', noter, true);
      document.removeEventListener('change', noter, true);
      window.removeEventListener(ECRITURE_REUSSIE_EVENT, enregistre);
    };
  }, []);
  /** Les messages du CSM déjà vus : relus au premier chargement, leur flèche ne se tire pas d'elle-même à chaque page. */
  const vusCsm = useRef<Set<string> | null>(null);
  /** L'outil dont l'écran affiché attend d'être rechargé (une saisie en cours sur la page l'a retenu), ou `null`. */
  const [aRecharger, setARecharger] = useState<string | null>(null);
  const rechargerLEcran = () => {
    if (aRecharger === null) return;
    window.dispatchEvent(new Event(CSM_ECRAN_A_JOUR_EVENT));
    setAJour((a) => new Set(a).add(aRecharger));
    setARecharger(null);
  };
  const enMarche = useRef(false);
  const vivant = useRef(true);
  const bas = useRef<HTMLDivElement | null>(null);
  /** La séance telle que relue en dernier : l'écouteur des essais (posé une fois) la lit (4.4 f). */
  const seanceLue = useRef<SeanceCsm | null>(null);
  /** Transmet ce qui attend (`EN_ATTENTE`) ; posé plus bas, appelé à la fin de chaque boucle et après l'ouverture (4.5). */
  const transmettreEnAttente = useRef<() => void>(() => undefined);

  useEffect(() => {
    vivant.current = true;
    return () => { vivant.current = false; };
  }, []);

  /** Le refus dit à l'écran, ou `null` pour un refus qui se relit (409 `occupee`, 524). */
  const erreurDe = useCallback((err: unknown): Erreur | null => {
    const statut = err instanceof ApiError ? err.status : 0;
    const code = codeDuRefus(err);
    const message = err instanceof Error && err.message ? err.message : t('Le CSM ne répond pas.', 'The assistant is not responding.');
    if ((statut === 409 && code === 'occupee') || statut === 524) return null;
    if (statut === 402) return { texte: message, action: code === 'agence' ? null : 'credit' };
    if (statut === 409 || (statut === 404 && code === 'introuvable')) return { texte: message, action: 'nouvelle' };
    if (statut === 404 || statut === 503) {
      return { texte: t('L’accompagnement n’est pas encore ouvert sur votre espace.', 'Guidance is not open on your workspace yet.'), action: null };
    }
    return { texte: message, action: 'reprendre' };
  }, [t]);

  /**
   * La séance relue. Chaque outil fait pour la première fois : l'écran qu'il ouvre (`emmener`), le bouton qu'il entoure
   * (`montrer`), et, s'il a écrit l'objet que l'écran affiché montre (son adresse `ecran`), la page remise à jour par la
   * coquille (`CSM_ECRAN_A_JOUR_EVENT`) : aucun écran n'est retouché un par un.
   */
  const recevoir = useCallback((s: SeanceCsm) => {
    if (!vivant.current) return;
    seanceLue.current = s;
    setSeance(s);
    const faits = s.fil.filter((e): e is Extract<EntreeCsm, { role: 'outil' }> => e.role === 'outil' && e.etat === 'fait');
    const messages = s.fil.filter((e): e is Extract<EntreeCsm, { role: 'csm' }> => e.role === 'csm');
    if (vusCsm.current === null) vusCsm.current = new Set(messages.map((e) => e.id));
    else {
      for (const m of messages) {
        if (vusCsm.current.has(m.id)) continue;
        vusCsm.current.add(m.id);
        // Le lien du GESTE que le message demande d'abord (4.4 f, Julien : « particulièrement si tu demandes au client de faire
        // des trucs »), sinon son premier lien, trouvé comme le rendu le numérote ; le bloc d'une question dont il lie
        // plusieurs réponses (4.5). Sa zone AFFICHÉE : la flèche se tire d'elle-même. Une zone absente de l'écran ne pose
        // pas de cadre invisible (relecture de la 4.4 b).
        // Essai 371 (Julien : « 2 flèches sur le même texte ») : CHACUN des gestes que le message demande s'entoure, sa flèche
        // tirée de sa phrase, sur l'écran du premier ; un geste d'un autre écran attend le message qui l'y mène.
        // Rejeu de l'essai 372 (Julien : « il faut que directement à ce moment là la flèche pointe vers Connecter mon
        // numéro ») : une réponse déjà CHOISIE à l'écran se nomme, elle ne se fait pas. Ni geste à entourer, ni alternative
        // qui pose sa question : nommée avec l'autre réponse, elle faisait entourer la question répondue, pas le geste demandé.
        const choisie = (cle: string) => { const t = zoneCsm(cle)?.testid; return typeof t === 'string' && estChoisieALEcran(t); };
        const demande = (c: string): boolean => estUnGeste(c) && !choisie(c);
        // Essais 406 et 413 : une simple mention ne prend ni le cadre de ce que le CSM vient de faire, ni l'écran.
        const avant = s.fil.slice(0, s.fil.indexOf(m));
        if (mentionSansOuverture(liensDuCsm(m.texte ?? '', (c) => zoneCsm(c) !== undefined), avant, demande)) continue;
        const liens = liensAOuvrir(m.texte, (c) => zoneCsm(c) !== undefined, demande,
          (cles) => blocDuMessage(cles.map((c) => (choisie(c) ? '' : c))))
          .flatMap((l) => { const z = zoneCsm(l.cle); return z === undefined ? [] : [{ rang: l.rang, z }]; });
        const r = liens[0]?.z;
        const cadresDuMessage = r === undefined ? []
          : liens.filter((l) => l.z.chemin === r.chemin).map((l) => ({ testid: l.z.testid, source: `${m.id}:${l.rang}` }));
        if (r && affiche(r.testid)) poserCadres(cadresDuMessage);
        // 4.4 e (Julien : « à ce moment-là il faut que tu réouvres le bon écran ») : la zone qu'un AUTRE écran montre s'ouvre et
        // s'entoure d'elle-même, avec les gardes d'une écriture (une saisie dans la page, le téléphone). Une zone de CET écran
        // qu'il n'affiche pas ne pose toujours rien (relecture de la 4.4 b : pas de cadre invisible). 4.4 f : jamais quand un
        // outil suit (il ouvre son propre écran juste après), ni depuis la page du oui, dont le bouton reste le geste à faire.
        else if (r && r.chemin !== null && (r.objet ? !memeAdresse(r.chemin) : !surCetEcran(r.chemin))
          && !s.suite_due && window.location.pathname !== PAGE_DU_OUI
          && window.innerWidth >= LARGEUR_GUIDAGE_MIN && !pageModifiee() && !saisieEnCours()) {
          poserCadres(cadresDuMessage, r.chemin);
          router.push(r.chemin);
        }
      }
    }
    if (traites.current === null) {
      traites.current = new Set(faits.map((e) => e.id));
      return;
    }
    const vus = traites.current;
    for (const e of faits) {
      if (vus.has(e.id)) continue;
      vus.add(e.id);
      // 4.4 c (Julien, essai 369) : chaque action ouvre l'écran où elle se fait, et la flèche part de SA ligne jusqu'à ce
      // qu'elle entoure. Jamais pendant une saisie dans la page (en cours, ou faite depuis son ouverture : elle serait
      // perdue), ni au téléphone pour une écriture (le panneau couvre la page : ni cadre ni flèche) ; le « voir » reste.
      // `emmener` et `montrer`, que le modèle appelle pour montrer, gardent leur geste au téléphone. Rien ne QUITTE ni ne
      // remonte une page qui porte une saisie non enregistrée (4.5, relecture de la 4.4 f : un brouillon déclaré s'y
      // perdait) : l'écran attend, son cadre avec lui, et le « voir » de la ligne y ramène. Entourer un élément de l'écran
      // affiché ne quitte rien : toujours (relecture de la 4.5, « cliquez Enregistrer » sur un formulaire modifié ne
      // s'entourait plus).
      // La page Offre et la barre gardent l'offre une minute : un essai ouvert ou un numéro rendu s'y lirait tel qu'avant (lot 12).
      if (!e.erreur && e.emmener?.startsWith(CHEMIN_CSM.offre)) void relireOffre(tenantId);
      const demande = e.outil === 'emmener' || e.outil === 'montrer' || A_CONFIRMER_CHEZ_L_AGENCE.has(e.outil);
      const large = window.innerWidth >= LARGEUR_GUIDAGE_MIN;
      const montrable = demande || (large && !pageModifiee());
      const ailleurs = typeof e.emmener === 'string' && !memeAdresse(e.emmener);
      // Relecture du lot 6 : une page du oui dont le bouton attend encore son clic ne se quitte pas d'office ; le « voir » y
      // mène ensuite. La même page, si : c'est elle que l'outil ouvre.
      const retenu = ailleurs && (saisieEnCours() || pageModifiee() || ouiQuiAttend());
      const ouvert = Boolean(e.emmener) && montrable && !saisieEnCours() && !retenu;
      if (ouvert && e.emmener) {
        // Le même écran, un autre onglet ou volet : remplacé, pour que « retour » ne rejoue pas chaque pas.
        if (surCetEcran(e.emmener)) router.replace(e.emmener);
        else router.push(e.emmener);
      }
      if (e.montrer && montrable && !retenu) poserCadre(e.montrer, `outil:${e.id}`, ouvert && e.emmener ? e.emmener : undefined);
      if ((e.emmener || e.montrer) && montrable && !retenu && large) PAUSE.jusqua = Date.now() + PAUSE_MONTRER_MS;
      if (!e.erreur && e.ecran && estLEcranAffiche(e.ecran)) {
        if (saisieEnCours() || pageModifiee()) setARecharger(e.id);
        else {
          window.dispatchEvent(new Event(CSM_ECRAN_A_JOUR_EVENT));
          setAJour((a) => new Set(a).add(e.id));
        }
      }
    }
  }, [poserCadre, poserCadres, router, tenantId]);

  /** Un pas après l'autre tant que la suite est due, et tant que le panneau est monté. */
  const avancer = useCallback(async (id: string) => {
    if (enMarche.current) return;
    enMarche.current = true;
    setTravaille(true);
    setErreur(null);
    try {
      let suite = true;
      for (let i = 0; i < PAS_PAR_RELANCE && vivant.current && suite; i++) {
        // L'action montrée reste à l'écran le temps qu'on la voie (4.4 c) ; l'écran ouvert remonte le panneau, d'où la pause
        // tenue par le module : le panneau de la page suivante l'attend aussi.
        // Bornée : une horloge qui recule ne fige pas la boucle.
        const reste = Math.min(PAUSE.jusqua - Date.now(), PAUSE_MONTRER_MS);
        if (reste > 0) {
          await attendre(reste);
          if (!vivant.current) break;
        }
        try {
          const r = await pasDuCsm(tenantId, id);
          recevoir(r.seance);
          suite = r.suite;
        } catch (err) {
          const e = erreurDe(err);
          if (e !== null) {
            if (vivant.current) setErreur(e);
            suite = false;
            break;
          }
          // Un pas tourne déjà (l'écran précédent, un autre onglet), ou Cloudflare a coupé l'attente : relire, puis reprendre.
          await attendre(2000);
          const r = await lireSeanceCsm(tenantId, id);
          recevoir(r.seance);
          suite = r.seance.suite_due;
        }
      }
      // Arrêtée à sa borne, la suite encore due : le dire, et proposer de continuer (relecture de la 4.3).
      if (suite && vivant.current) setErreur({ texte: t('Je fais une pause après une longue série d’étapes.', 'I am pausing after a long series of steps.'), action: 'reprendre' });
    } catch (err) {
      if (vivant.current) setErreur(erreurDe(err) ?? { texte: t('Le CSM ne répond pas.', 'The assistant is not responding.'), action: 'reprendre' });
    } finally {
      enMarche.current = false;
      if (vivant.current) setTravaille(false);
      // Ce qui est arrivé pendant qu'il travaillait (un essai, une étape de la page du numéro) part maintenant.
      transmettreEnAttente.current();
    }
  }, [erreurDe, recevoir, t, tenantId]);

  // Au montage : la séance ouverte (créée s'il n'y en a pas), et la boucle reprise si la suite est due.
  const demarrer = useRef<() => void>(() => undefined);
  demarrer.current = () => {
    ouvrirSeanceCsm(tenantId)
      .then((r) => {
        recevoir(r.seance);
        if (r.seance.suite_due) void avancer(r.seance.id);
        // Rien à reprendre : ce qui attendait pendant que le panneau était fermé ou remontait part maintenant.
        else transmettreEnAttente.current();
      })
      .catch((err: unknown) => {
        if (vivant.current) setErreur(erreurDe(err) ?? { texte: t('Réessayez dans un instant.', 'Try again in a moment.'), action: null });
      });
  };
  useEffect(() => { demarrer.current(); }, [tenantId]);

  // L'état des derniers boutons du oui, relus par la route de la page du oui (lot 6) ; un état figé ne se relit plus.
  const idsDesOuis = seance ? ouisDuFil(seance.fil).map((o) => o.id).filter(estIdCsm).join(',') : '';
  useEffect(() => {
    const aLire = idsDesOuis === '' ? [] : idsDesOuis.split(',').filter((id) => !OUI_FIGES.has(ETATS_DU_OUI.get(id) ?? ''));
    let vivant = true;
    for (const id of aLire) {
      lireMiseEnLigne(tenantId, id)
        .then((v) => {
          ETATS_DU_OUI.set(id, v.etat);
          if (vivant) setEtatsDuOui((m) => ({ ...m, [id]: v.etat }));
        })
        // Illisible (la page du oui d'un autre espace, une panne) : le bouton reste ouvert, comme avant.
        .catch(() => undefined);
    }
    return () => { vivant = false; };
  }, [idsDesOuis, clicsAnnonces, tenantId]);

  // Le fil descend à son dernier message SANS faire défiler la page : `scrollIntoView` sur un élément du panneau (fixe)
  // déplaçait aussi le document, et annulait le défilement du cadre vers le geste demandé (rejeu de l'essai 372 : sur un
  // écran de 720 px, « Connecter mon numéro » restait sous la fenêtre, et sa flèche ne se tirait pas).
  // 🔴 Le message trouvé dans l'historique passe avant le bas du fil : sans quoi ce défilement, relancé par le fil rouvert,
  // l'emmènerait hors de la vue. Le décalage se mesure par les rectangles, jamais par `scrollIntoView` (ci-dessus).
  useEffect(() => {
    const fil = bas.current?.closest('[data-testid="csm-fil"]');
    if (!(fil instanceof HTMLElement)) return;
    if (aRejoindre.current !== null) {
      const cible = fil.querySelector(`[data-entree="${CSS.escape(aRejoindre.current)}"]`);
      aRejoindre.current = null;
      if (cible instanceof HTMLElement) {
        fil.scrollTop += cible.getBoundingClientRect().top - fil.getBoundingClientRect().top - 12;
        setSurligne(cible.dataset.entree ?? null);
        return;
      }
    }
    fil.scrollTop = fil.scrollHeight;
  }, [seance?.id, seance?.fil.length, travaille, historiqueOuvert]);
  useEffect(() => {
    if (surligne === null) return;
    const minuterie = setTimeout(() => setSurligne(null), 3000);
    return () => clearTimeout(minuterie);
  }, [surligne]);

  const ecran = (): EcranCsm => ({ cle: ecranCle, chemin: `${window.location.pathname}${window.location.search}` });

  const envoyer = async () => {
    const message = texte.trim();
    if (!seance || message === '' || travaille) return;
    setTexte('');
    try {
      const r = await ecrireAuCsm(tenantId, seance.id, message, ecran());
      recevoir(r.seance);
      await avancer(r.seance.id);
    } catch (err) {
      setTexte(message);
      setErreur(erreurDe(err) ?? { texte: t('Le CSM travaille encore : renvoyez dans un instant.', 'The assistant is still working: send again in a moment.'), action: null });
    }
  };

  const repondreAccord = async (accorde: boolean) => {
    if (!seance?.accord || accordEnCours) return;
    setAccordEnCours(true);
    let suivante: string | null = null;
    try {
      const r = await accorderAuCsm(tenantId, seance.id, seance.accord.appel_id, accorde);
      recevoir(r.seance);
      suivante = r.seance.id;
    } catch (err) {
      setErreur(erreurDe(err) ?? { texte: t('Réponse non prise en compte : réessayez.', 'Answer not recorded: try again.'), action: null });
    } finally {
      if (vivant.current) setAccordEnCours(false);
    }
    if (suivante !== null) await avancer(suivante);
  };

  /**
   * Ce que la console a annoncé et qui attend (`EN_ATTENTE`) : l'essai que la personne vient de faire (4.4 f, Julien : « le
   * CSM voit lui-même le résultat »), s'il l'a demandé ; puis l'étape de la page du numéro (4.5), s'il l'accompagne et ne
   * l'a pas déjà reçue. Transmis dès qu'il ne travaille pas (le serveur vérifie les mêmes règles), puis la boucle reprend.
   */
  transmettreEnAttente.current = () => {
    const s = seanceLue.current;
    if (!vivant.current || s === null || !s.ouverte || enMarche.current) return;
    const essai = EN_ATTENTE.essai;
    if (essai !== null) {
      EN_ATTENTE.essai = null;
      if (Date.now() - essai.le <= ESSAI_ATTENTE_MAX_MS && demandeLEssai(s.fil, essai.e.requete_id)) {
        void aLaSeance(() => essaiAuCsm(tenantId, s.id, essai.e), true);
        return;
      }
    }
    // Le clic sur un bouton que le CSM a préparé (lot 6, Julien à l'essai 401 : « le CSM aurait dû avancer ») : transmis s'il
    // l'attend (`ouiAttendu`, la règle de la route), jamais pendant qu'un accord attend l'admin (ses boutons d'abord). Une
    // séance occupée le garde pour la prochaine occasion ; une API d'avant (404), un clic qu'il n'attend pas : rien.
    const oui = EN_ATTENTE.oui;
    if (oui !== null && (Date.now() - oui.le > ESSAI_ATTENTE_MAX_MS || ouiAttendu(s.fil, gesteDe(oui.g)) === null)) EN_ATTENTE.oui = null;
    else if (oui !== null && s.accord === null) {
      EN_ATTENTE.oui = null;
      void aLaSeance(() => ouiAuCsm(tenantId, s.id, oui.g), false, (err) => {
        if (codeDuRefus(err) === 'occupee' && EN_ATTENTE.oui === null) EN_ATTENTE.oui = oui;
      });
      return;
    }
    // La formule ou la ligne de crédit confirmée par l'agence : dite à la séance comme la personne l'aurait écrite, si le CSM l'attendait.
    const regle = EN_ATTENTE.regle;
    if (regle !== null && (Date.now() - regle.le > ESSAI_ATTENTE_MAX_MS || !attendLaConfirmation(s.fil, regle.g))) EN_ATTENTE.regle = null;
    else if (regle !== null && s.accord === null) {
      EN_ATTENTE.regle = null;
      void aLaSeance(() => ecrireAuCsm(tenantId, s.id, regle.g.phrase, ecran()), false, (err) => {
        if (codeDuRefus(err) === 'occupee' && EN_ATTENTE.regle === null) EN_ATTENTE.regle = regle;
      });
      return;
    }
    // L'étape d'une page qu'on n'affiche plus est périmée (relecture de la 4.5 : la page parcourue seule, puis l'Inbox, et
    // l'écran du numéro retenu par une saisie, l'étape partait quand même) ; la page la réannonce à sa réouverture.
    if (EN_ATTENTE.etape !== null && window.location.pathname !== PAGE_DU_TUNNEL) EN_ATTENTE.etape = null;
    const etape = EN_ATTENTE.etape;
    // L'écran pas encore posé : la minuterie de l'annonce rappellera (essai 372).
    if (etape !== null && minuterieEtape !== null) return;
    // Ce qui se clique (et la réponse choisie) entre dans la clé, pas les libellés : un bouton qui apparaît fait repartir
    // l'étape (le numéro obtenu, « Ouvrir la fenêtre de Meta »), pas un libellé qui passe en attente.
    const cle = etape === null ? null
      : `${s.id}|${JSON.stringify([etape.etape, etape.deja, (etape.ecran ?? []).map((z) => [z.zone, z.choisie])])}`;
    if (etape !== null && cle !== null && cle !== EN_ATTENTE.etapeTransmise && accompagneLeTunnel(s.fil)) {
      EN_ATTENTE.etapeTransmise = cle;
      // Refusée pour une autre raison que « plus attendue » (occupée par un autre onglet, la route pas encore déployée, le
      // réseau) : elle repartira à la prochaine occasion (relecture de la 4.5 : elle ne repartait jamais, en silence).
      void aLaSeance(() => tunnelAuCsm(tenantId, s.id, etape), false, (err) => {
        if (codeDuRefus(err) !== 'non_demande' && EN_ATTENTE.etapeTransmise === cle) EN_ATTENTE.etapeTransmise = null;
      });
    }
  };
  /**
   * Une transmission à la séance, puis la boucle. Un refus (occupée, plus attendue, ou la route pas encore déployée : la
   * console part au push, l'API à son déploiement) ne bloque jamais le panneau ; un essai perdu le dit, pour que la personne
   * le dise elle-même.
   */
  const aLaSeance = async (appel: () => Promise<{ seance: SeanceCsm }>, essai: boolean, siRefus?: (err: unknown) => void) => {
    let r: { seance: SeanceCsm };
    try {
      r = await appel();
    } catch (err) {
      siRefus?.(err);
      if (essai && vivant.current) setNote(t('Le CSM n’a pas reçu cet essai : dites-lui ce qu’il a donné.', 'The assistant did not receive this test: tell it what it gave.'));
      return;
    }
    recevoir(r.seance);
    await avancer(r.seance.id);
  };
  useEffect(() => {
    const prevenir = () => transmettreEnAttente.current();
    EN_ATTENTE.prevenir = prevenir;
    return () => { if (EN_ATTENTE.prevenir === prevenir) EN_ATTENTE.prevenir = null; };
  }, []);

  /** Le client dont l'espace s'ouvre : la session change, la page se recharge ; son CSM l'attend, la demande écrite. */
  const [entree, setEntree] = useState<string | null>(null);
  const ouvrirLeClient = async (c: NonNullable<Extract<EntreeCsm, { role: 'outil' }>['client_a_ouvrir']>) => {
    setEntree(c.id);
    noterClientOuvert({ agence: tenantId, client: c.id, nom: c.nom });
    if (c.csm) deposerDemandeCsm(c.id, c.demande ?? '');
    try {
      await basculerVers(tenantId, c.id, c.vers === '/connecter-whatsapp' ? c.vers : undefined);
    } catch (err) {
      if (!vivant.current) return;
      setEntree(null);
      setErreur({ texte: err instanceof Error && err.message ? err.message : t('L’espace ne s’est pas ouvert : réessayez.', 'The workspace did not open: try again.'), action: null });
    }
  };

  const nouvelleSeance = async () => {
    try {
      // Déjà fermée (rouverte ailleurs depuis l'historique, un autre onglet) : 404, et on ouvre quand même la neuve, sinon
      // chaque « + » échouerait sur la même séance (relecture du lot).
      if (seance?.ouverte) {
        await fermerSeanceCsm(tenantId, seance.id).catch((err: unknown) => {
          if (!(err instanceof ApiError && err.status === 404)) throw err;
        });
      }
      PAUSE.jusqua = 0;
      traites.current = null;
      vusCsm.current = null;
      finDuCadre();
      const r = await ouvrirSeanceCsm(tenantId);
      recevoir(r.seance);
      setErreur(null);
      setHistoriqueOuvert(false);
    } catch (err) {
      setErreur(erreurDe(err) ?? { texte: t('Séance non ouverte : réessayez.', 'Session not opened: try again.'), action: null });
    }
  };

  /**
   * Une séance choisie dans l'historique : rouverte (celle d'avant y passe), l'état local remis à zéro comme pour une
   * séance neuve, puis le fil, descendu au message trouvé. La boucle reprend si la suite est due, comme au montage.
   */
  const choisirSeance = async (e: ElementHistoriqueCsm) => {
    if (travaille) return;
    if (seance?.id === e.id) {
      aRejoindre.current = e.entree_id;
      setHistoriqueOuvert(false);
      return;
    }
    try {
      const r = await rouvrirSeanceCsm(tenantId, e.id);
      PAUSE.jusqua = 0;
      traites.current = null;
      vusCsm.current = null;
      finDuCadre();
      recevoir(r.seance);
      setErreur(null);
      aRejoindre.current = e.entree_id;
      setHistoriqueOuvert(false);
      if (r.seance.suite_due) void avancer(r.seance.id);
    } catch (err) {
      // Retour au fil : l'erreur ne s'affiche que là (relecture du lot : la liste restait ouverte, le clic semblait sans effet).
      setHistoriqueOuvert(false);
      setErreur(erreurDe(err) ?? { texte: t('Séance non rouverte : réessayez.', 'Session not reopened: try again.'), action: null });
    }
  };

  /**
   * AJOUTER UN DOCUMENT À LA MÉDIATHÈQUE DEPUIS LE PANNEAU (parité des deux CSM, lot 6, Julien à l'essai 401 : « ce qui
   * serait top c'est qu'on puisse le faire à partir de la fenêtre du CSM avec un petit bouton »). 🔴 La même route et les
   * mêmes bornes que l'écran Médiathèque (`refusAvantEnvoi`, `deposerDansLaMediatheque`, les cinq types de `tout`), un
   * fichier à la fois. Puis la séance le sait : un message de la personne qui nomme le document et son adresse, pour que
   * le CSM s'en serve sans la redemander. Un message refusé (le CSM travaille encore) reste dans la saisie, à renvoyer.
   */
  const fichierRef = useRef<HTMLInputElement>(null);
  const [depot, setDepot] = useState(false);
  const deposer = async (f: File) => {
    if (!seance || !seance.ouverte || travaille || depot) return;
    const avant = refusAvantEnvoi(f, 'tout', t);
    if (avant) {
      setNote(`« ${f.name} » : ${avant}`);
      return;
    }
    setDepot(true);
    let r: Awaited<ReturnType<typeof deposerDansLaMediatheque>>;
    try {
      r = await deposerDansLaMediatheque(tenantId, f);
    } catch (err) {
      setNote(`« ${f.name} » : ${err instanceof Error && err.message ? err.message : t('dépôt impossible.', 'upload failed.')}`);
      return;
    } finally {
      setDepot(false);
    }
    // Le nom vient du poste : cité borné, sur une ligne, sans rien qui sorte de sa citation (relecture du lot 6).
    const nom = nomCite(r.media.nom ?? f.name);
    const message = r.existant === true
      ? t(`« ${nom} » est déjà dans la médiathèque, à cette adresse : ${r.url}`, `“${nom}” is already in the media library, at this address: ${r.url}`)
      : t(`J’ai ajouté « ${nom} » à la médiathèque, à cette adresse : ${r.url}`, `I added “${nom}” to the media library, at this address: ${r.url}`);
    try {
      const lu = await ecrireAuCsm(tenantId, seance.id, message, ecran());
      recevoir(lu.seance);
      await avancer(lu.seance.id);
    } catch (err) {
      setTexte(message);
      setErreur(erreurDe(err) ?? { texte: t('Le CSM travaille encore : renvoyez dans un instant.', 'The assistant is still working: send again in a moment.'), action: null });
    }
  };

  const fiche = seance?.fiche ?? null;
  const niveau = fiche?.niveau_choisi != null ? fiche.niveaux_proposes?.[fiche.niveau_choisi - 1] : undefined;
  const actions = (fiche?.actions ?? []).filter((a) => typeof a.quoi === 'string' && a.quoi !== '');
  const ecrans = (fiche?.ecrans ?? []).filter((e) => typeof e.quoi === 'string' && typeof e.ou === 'string');
  const questions = (fiche?.questions_ouvertes ?? []).filter((q) => typeof q === 'string' && q !== '');
  // La page du oui : le dernier bouton que le CSM a préparé ET qui attend encore son clic (relecture du lot 6 : un bouton
  // récent déjà cliqué ne masque pas une publication plus ancienne qui attend), qu'on ouvre à côté du panneau ; le clic
  // reste celui de l'admin. Aucun n'attend : le plus récent, grisé.
  // 🔴 GRISÉ DÈS QUE LE CLIC EST FAIT, OU QUE LE BOUTON A EXPIRÉ OU ÉTÉ REMPLACÉ (lot 6, Julien à l'essai 401 : « une fois
  // cliqué pour publier, le bouton est toujours apparent ; il devrait a minima être grisé ») : son clic transmis au CSM (ce
  // que le serveur en a relu), ou son état relu (la même lecture que la page, qui marche avec une API d'avant).
  const etatDe = (id: string): string | undefined => {
    const transmis = [...(seance?.fil ?? [])].reverse().find((e) => e.role === 'oui' && e.go_live === id && e.etat !== 'refuse');
    if (transmis !== undefined && transmis.role === 'oui') return transmis.etat === 'echouee' ? 'echouee' : 'faite';
    return etatsDuOui[id];
  };
  const attend = (etat: string | undefined): boolean => etat === undefined || etat === 'proposee' || etat === 'interrompue';
  const ouisDuResume = seance ? ouisDuFil(seance.fil) : [];
  const ouiDuResume = ouisDuResume.find((o) => attend(etatDe(o.id))) ?? ouisDuResume[0] ?? null;
  const cheminDuOui = ouiDuResume?.chemin ?? null;
  const etatDuOui = ouiDuResume === null ? undefined : etatDe(ouiDuResume.id);
  const ouiActif = attend(etatDuOui);

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="panneau-csm">
      {cadres.map((c) => (
        // Seul le premier cadre d'un message fait défiler la page jusqu'à lui : deux défilements se disputeraient l'écran.
        <CadreRepere key={c.testid} testid={c.testid} jusqua={CADRE.jusqua} defiler={c.defiler} onFini={finDuCadre} />
      ))}
      {cadres.map((c) => (c.source ? <FlecheRepere key={c.testid} source={c.source} testid={c.testid} /> : null))}
      <div className="flex items-start gap-2 border-b border-ink-200 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink-900">{t('Assistant IA de Messaging Me', 'Messaging Me AI assistant')}</p>
          {seance && (
            <p className="text-xs text-ink-500" data-testid="csm-budget">
              {seance.budget.sur_credit
                ? agence ? t('Sur votre crédit', 'On your credit') : t('Sur votre crédit IA', 'On your AI credit')
                : t(`Accompagnement offert : ${seance.budget.offert_restant_eur.toFixed(2).replace('.', ',')} € restants`,
                  `Free guidance: €${seance.budget.offert_restant_eur.toFixed(2)} left`)}
            </p>
          )}
        </div>
        {/* Fermé pendant un pas : la boucle en vol avancerait une séance que la réouverture vient de fermer. */}
        <button type="button" onClick={() => setHistoriqueOuvert((o) => !o)} disabled={travaille} aria-pressed={historiqueOuvert}
          className="rounded-controle p-1.5 text-ink-500 hover:bg-ink-100 disabled:cursor-default disabled:opacity-40" data-testid="csm-historique">
          <Icone nom="historique" taille="petite" titre={t('Historique des séances', 'Session history')} />
        </button>
        <button type="button" onClick={() => void nouvelleSeance()} className="rounded-controle p-1.5 text-ink-500 hover:bg-ink-100" data-testid="csm-nouvelle">
          <Icone nom="ajouter" taille="petite" titre={t('Nouvelle séance', 'New session')} />
        </button>
        <button type="button" onClick={onFermer} className="rounded-controle p-1.5 text-ink-500 hover:bg-ink-100" data-testid="csm-fermer">
          <Icone nom="fermer" taille="petite" titre={t('Fermer le panneau', 'Close the panel')} />
        </button>
      </div>

      {historiqueOuvert ? (
        <HistoriqueCsm tenantId={tenantId} onChoisir={(e) => void choisirSeance(e)} onRetour={() => setHistoriqueOuvert(false)} />
      ) : (<>

      {fiche && typeof fiche.demande === 'string' && (
        <details className="border-b border-ink-200 px-4 py-2 text-sm" data-testid="csm-fiche">
          <summary className="cursor-pointer font-medium text-ink-900">{t('Votre besoin', 'Your need')}</summary>
          <p className="mt-1 text-ink-700">« {fiche.demande} »</p>
          {niveau?.titre && <p className="mt-1 text-ink-700">{t('Solution choisie :', 'Chosen solution:')} {niveau.titre}</p>}
          {questions.length > 0 && (
            <ul className="mt-1 list-inside list-disc text-ink-500">{questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
          )}
        </details>
      )}

      {(actions.length > 0 || cheminDuOui) && (
        <div className="border-b border-ink-200 px-4 py-2 text-sm" data-testid="csm-chantier">
          <p className="font-medium text-ink-900">{t('Le chantier', 'The work')}</p>
          <ul className="mt-1 space-y-1">
            {actions.map((a, i) => (
              <li key={i} className="flex items-center gap-2 text-ink-700">
                <span className="shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-700">
                  {a.etat && ETAT_ACTION[a.etat] ? t(ETAT_ACTION[a.etat][0], ETAT_ACTION[a.etat][1]) : t('Prévu', 'Planned')}
                </span>
                <span className="min-w-0 flex-1">{a.quoi}</span>
              </li>
            ))}
          </ul>
          {ecrans.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-ink-500">
              {ecrans.map((e, i) => {
                const chemin = e.ou ? cheminDe(e.ou) : null;
                return <li key={i}>{e.quoi} : {chemin ? <Link href={chemin} className="text-brand-700 underline">{t('ouvrir', 'open')}</Link> : e.ou}</li>;
              })}
            </ul>
          )}
          {cheminDuOui && (ouiActif ? (
            <Link href={cheminDuOui} className="mt-2 inline-block rounded-controle bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700" data-testid="csm-oui">
              {t('Ouvrir la page de mise en ligne', 'Open the go-live page')}
            </Link>
          ) : (
            <span aria-disabled="true" data-etat={etatDuOui} className="mt-2 inline-block cursor-default rounded-controle bg-ink-100 px-3 py-1.5 text-xs font-semibold text-ink-500" data-testid="csm-oui">
              {etatDuOui === 'faite' ? t('Mise en ligne faite', 'Go-live done')
                : etatDuOui === 'echouee' ? t('Mise en ligne refusée', 'Go-live refused')
                  : etatDuOui === 'expiree' ? t('Bouton expiré', 'Button expired')
                    : etatDuOui === 'remplacee' ? t('Bouton remplacé', 'Button replaced')
                      : t('Mise en ligne en cours', 'Go-live in progress')}
            </span>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm" data-testid="csm-fil">
        {seance && seance.fil.length === 0 && (
          <p className="text-ink-500">
            {agence ? t('Dites en une phrase ce que vous voulez faire : je crée vos clients, je prépare leur formule et je vous guide jusqu’à leur premier message. Je suis une IA : relisez ce que je propose avant de confirmer.',
              'Say in one sentence what you want to do: I create your clients, prepare their plan and guide you to their first message. I am an AI: review what I suggest before confirming.')
              : t('Dites en une phrase ce que vous voulez mettre en place sur WhatsApp : je regarde votre espace, je vous propose des solutions, puis je les construis avec vous. Je suis une IA : relisez ce que je propose avant de le mettre en ligne.',
              'Say in one sentence what you want to set up on WhatsApp: I look at your workspace, suggest solutions, then build them with you. I am an AI: review what I suggest before putting it live.')}
          </p>
        )}
        {(seance?.fil ?? []).map((e: EntreeCsm) => {
          if (e.role === 'client') {
            return (
              <div key={e.id} className="flex justify-end">
                <p className={`max-w-[85%] whitespace-pre-wrap rounded-carte bg-brand-50 px-3 py-2 text-ink-900${surligne === e.id ? ' ring-2 ring-brand-400' : ''}`}
                  data-testid="csm-message-client" data-entree={e.id} data-trouve={surligne === e.id ? '1' : undefined}>{e.texte}</p>
              </div>
            );
          }
          if (e.role === 'csm') {
            return (
              <div key={e.id} className={`max-w-[85%] space-y-2 rounded-carte bg-ink-50 px-3 py-2 text-ink-900${surligne === e.id ? ' ring-2 ring-brand-400' : ''}`}
                data-testid="csm-message-csm" data-entree={e.id} data-trouve={surligne === e.id ? '1' : undefined}>
                <TexteDuCsm texte={e.texte} idMessage={e.id} onRepere={montrerRepere} titre={t('Montrer sur l’écran', 'Show on screen')} />
              </div>
            );
          }
          if (e.role === 'tunnel') {
            // L'étape de la page du numéro transmise (4.5), du côté de la personne : la question que la page affiche.
            return (
              <div key={e.id} className="flex justify-end">
                <p className="max-w-[85%] rounded-carte bg-brand-50 px-3 py-2 text-xs text-ink-700" data-testid="csm-tunnel">
                  {e.question !== null
                    ? t(`La page vous demande : « ${e.question} »`, `The page asks you: “${e.question}”`)
                    : t('La page passe à l’étape suivante.', 'The page moves to the next step.')}
                </p>
              </div>
            );
          }
          if (e.role === 'oui') {
            // Le clic transmis (lot 6), du côté de la personne : le bouton qu'elle a cliqué, et ce que le serveur en a relu.
            return (
              <div key={e.id} className="flex justify-end">
                <p className="max-w-[85%] rounded-carte bg-brand-50 px-3 py-2 text-xs text-ink-700" data-testid="csm-oui-transmis">
                  {e.etat === 'echouee' || e.etat === 'refuse'
                    ? t(`Vous avez cliqué « ${e.bouton} » : refusé, le CSM regarde pourquoi.`, `You clicked “${e.bouton}”: refused, the assistant is looking into why.`)
                    : t(`Vous avez cliqué « ${e.bouton} » : c’est fait.`, `You clicked “${e.bouton}”: done.`)}
                </p>
              </div>
            );
          }
          if (e.role === 'essai') {
            // L'essai transmis (4.4 f), du côté de la personne : ce qu'elle a fait, et ce que le CSM a reçu en une ligne.
            const statut = e.statut === null ? '' : ` (${e.statut})`;
            return (
              <div key={e.id} className="flex justify-end">
                <p className="max-w-[85%] rounded-carte bg-brand-50 px-3 py-2 text-xs text-ink-700" data-testid="csm-essai">
                  {e.ok
                    ? t(`Essai de « ${e.nom} » transmis au CSM : réponse${statut}.`, `Test of “${e.nom}” sent to the assistant: response${statut}.`)
                    : t(`Essai de « ${e.nom} » transmis au CSM : échec${statut}.`, `Test of “${e.nom}” sent to the assistant: failed${statut}.`)}
                </p>
              </div>
            );
          }
          const lien = e.emmener ?? (e.ecran ? cheminDe(e.ecran) : null);
          const cible = e.montrer ?? null;
          const rendezVous = pageDeRendezVous(e.rendez_vous);
          const pageStripe = pageDeStripe(e.page_stripe);
          return (
            <Fragment key={e.id}>
              {/* La ligne de l'action : d'elle part la flèche vers ce qu'elle a fait (4.4 c). */}
              {/* Un refus qui montre à la personne SON bouton n'est pas une panne : ni rouge, ni alerte (essais 413 et 417). */}
              <p className={`flex items-center gap-1.5 text-xs ${e.erreur && !montreUnBouton(e) ? 'text-danger-700' : 'text-ink-500'}`} data-testid="csm-outil" data-fleche-source={`outil:${e.id}`}>
                <Icone nom={montreUnBouton(e) ? 'voir' : e.erreur ? 'attention' : e.etat === 'fait' ? 'valide' : 'chrono'} taille="petite" />
                <span>{libelleDeLaLigne(e, t)}</span>
                {e.etat === 'refuse' && <span>{t('(refusé)', '(refused)')}</span>}
                {aJour.has(e.id) && <span className="whitespace-nowrap" data-testid="csm-ecran-a-jour">{t('· écran à jour', '· screen updated')}</span>}
                {lien && cible === null && <Link href={lien} className="text-brand-700 underline">{t('voir', 'view')}</Link>}
                {/* « voir » y ramène, l'élément entouré et la flèche tirée de cette ligne, comme au moment de l'action. */}
                {lien && cible !== null && (
                  <button type="button" data-testid="csm-outil-voir" onClick={() => revoir(lien, cible, `outil:${e.id}`)} className="text-brand-700 underline">
                    {t('voir', 'view')}
                  </button>
                )}
              </p>
              {/* 4.6 a : la demande au Support partie, la page de réservation de l'équipe, en bouton, dans un autre onglet. */}
              {rendezVous && (
                <a href={rendezVous} target="_blank" rel="noopener noreferrer" data-testid="csm-rendez-vous" className={`self-start ${classesBouton('principal', 'petite')}`}>
                  {t(LIBELLE_RENDEZ_VOUS.fr, LIBELLE_RENDEZ_VOUS.en)}
                </a>
              )}
              {/* L'agence entre chez un client d'un clic, jamais seule. */}
              {e.client_a_ouvrir && (
                <Bouton taille="petite" enCours={entree === e.client_a_ouvrir.id} disabled={entree !== null}
                  onClick={() => void ouvrirLeClient(e.client_a_ouvrir!)} data-testid="csm-ouvrir-client">
                  {t(`Ouvrir ${e.client_a_ouvrir.nom}`, `Open ${e.client_a_ouvrir.nom}`)}
                </Bouton>
              )}
              {/* Lot 12 : la page de Stripe que l'outil a rendue, en bouton : son adresse ne se recopie pas dans le texte. */}
              {pageStripe && (
                <a href={pageStripe} target="_blank" rel="noopener noreferrer" data-testid="csm-page-stripe" className={`self-start ${classesBouton('principal', 'petite')}`}>
                  {t(LIBELLE_PAGE_STRIPE.fr, LIBELLE_PAGE_STRIPE.en)}
                </a>
              )}
            </Fragment>
          );
        })}
        {note && <p className="text-xs text-ink-500" data-testid="csm-note">{note}</p>}
        {travaille && (
          <p className="text-xs text-ink-500" data-testid="csm-travaille">
            {seance?.prochain_outil ? `${libelleOutil(seance.prochain_outil, t)}…` : t('Je réfléchis…', 'Thinking…')}
          </p>
        )}
        <div ref={bas} />
      </div>

      {aRecharger !== null && (
        <div className="flex items-center gap-2 border-t border-ink-200 bg-ink-50 px-4 py-2 text-sm" data-testid="csm-a-recharger">
          <p className="min-w-0 flex-1 text-ink-700">
            {t('Le CSM a modifié l’écran à côté pendant que vous y écriviez.', 'The assistant changed the screen next to this panel while you were typing in it.')}
          </p>
          <Bouton taille="petite" variante="secondaire" onClick={rechargerLEcran} data-testid="csm-recharger-ecran">{t('Recharger l’écran', 'Reload the screen')}</Bouton>
        </div>
      )}

      {seance?.accord && (
        <div className="border-t border-alerte-300 bg-alerte-50 px-4 py-3 text-sm" data-testid="csm-accord">
          <p className="font-medium text-alerte-900">
            {t(...phraseDAccord(seance.accord, devise))}
          </p>
          <p className="mt-1 text-ink-900">{libelleOutil(seance.accord.outil, t)}</p>
          {seance.accord.destination && <p className="mt-1 max-h-24 overflow-auto break-all font-medium text-ink-900" data-testid="csm-accord-destination">{seance.accord.destination}</p>}
          {/* Lot 8 : l'objet dont le contenu serait remplacé, par son nom ; l'appel n'en porte que l'identifiant. Absent d'une API d'avant. */}
          {typeof seance.accord.objet === 'string' && (
            <p className="mt-1 break-words font-medium text-ink-900" data-testid="csm-accord-objet">
              {MESSAGES_AUTOMATIQUES.has(seance.accord.outil)
                ? t(`Automation : « ${nomDeLAutomation(seance.accord.objet, t)} »`, `Automation: “${nomDeLAutomation(seance.accord.objet, t)}”`)
                : seance.accord.outil === 'set_channel_link'
                  // Un lien de chaîne n'a pas de nom : sa phrase le désigne, à l'écran aussi (lot 11).
                  ? t(`Phrase du lien : « ${seance.accord.objet} »`, `Link phrase: “${seance.accord.objet}”`)
                  : REGLENT_L_IA_D_UN_CLIENT.has(seance.accord.outil) ? t(`Client : « ${seance.accord.objet} »`, `Client: “${seance.accord.objet}”`)
                  : t(`Nom actuel : « ${seance.accord.objet} »`, `Current name: “${seance.accord.objet}”`)}
            </p>
          )}
          <LignesDeLAccord accord={seance.accord} tenantId={agence ? null : tenantId} />
          {/* Les deux relances du panier sont exclusives (Julien, 2026-11-20) : dit si l'autre est allumée, ou si on ne le sait pas. */}
          {seance.accord.outil === 'set_shopify_message' && seance.accord.raison === 'allumage' && seance.accord.arguments.includes('checkout_abandoned')
            && seance.accord.autre_relance !== false && (
            <p className="mt-1 text-ink-900" data-testid="csm-accord-relance">
              {seance.accord.autre_relance === true ? t('Votre autre relance de panier s’éteint : une seule part à la fois.', 'Your other checkout reminder turns off: only one goes out at a time.')
                : t('Si l’autre relance de panier est allumée, elle s’éteint.', 'If the other checkout reminder is on, it turns off.')}
            </p>
          )}
          {/* 🔴 L'attestation du marchand que l'appel enregistre EN PLUS de ce qu'il fait ; seule, la phrase d'accord la dit. */}
          {seance.accord.attestation === true && seance.accord.raison !== 'attestation' && (
            <p className="mt-1 font-medium text-ink-900" data-testid="csm-accord-attestation">
              {t('Il enregistre aussi, en votre nom, l’attestation que les clients de votre boutique ont accepté vos messages WhatsApp, offres comprises.',
                'It also records, in your name, the attestation that your store’s customers agreed to receive your WhatsApp messages, offers included.')}
            </p>
          )}
          {/* 4.6 a : ce qui part en plus du message, quand quelque chose part, et ce que c'est (relecture de la 4.6 a : l'admin
              accorde ce qu'il voit, fiche comprise). */}
          {seance.accord.fiche_jointe && (
            <p className="mt-1 text-xs text-ink-700" data-testid="csm-accord-fiche">
              {t('La fiche de besoin de cet accompagnement part avec la demande : elle est dans le détail.', 'The needs sheet of this session is sent with the request: it is in the details.')}
            </p>
          )}
          <details className="mt-1 text-xs text-ink-700">
            <summary className="cursor-pointer">{t('Le détail', 'Details')}</summary>
            <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all" data-testid="csm-accord-arguments">{seance.accord.arguments}</pre>
            {seance.accord.fiche_jointe && (
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words border-t border-alerte-300 pt-1" data-testid="csm-accord-fiche-texte">{seance.accord.fiche_jointe}</pre>
            )}
          </details>
          <div className="mt-2 flex gap-2">
            <Bouton taille="petite" onClick={() => void repondreAccord(true)} disabled={accordEnCours} enCours={accordEnCours} data-testid="csm-accorder">{t('Autoriser', 'Allow')}</Bouton>
            <Bouton taille="petite" variante="secondaire" onClick={() => void repondreAccord(false)} disabled={accordEnCours} data-testid="csm-refuser">{t('Refuser', 'Refuse')}</Bouton>
          </div>
        </div>
      )}

      {erreur && (
        <div className="border-t border-danger-200 bg-danger-50 px-4 py-2 text-sm text-danger-700" data-testid="csm-erreur">
          <p>{erreur.texte}</p>
          {erreur.action === 'credit' && (agence
            ? <Link href="/agence#credit" className="font-medium underline">{t('Recharger mon crédit', 'Top up my credit')}</Link>
            : <Link href="/offre?tab=credit" className="font-medium underline">{t('Recharger le crédit IA', 'Top up the AI credit')}</Link>)}
          {erreur.action === 'reprendre' && seance && (
            <button type="button" className="font-medium underline" onClick={() => void avancer(seance.id)}>{t('Réessayer', 'Retry')}</button>
          )}
          {erreur.action === 'nouvelle' && (
            <button type="button" className="font-medium underline" onClick={() => void nouvelleSeance()}>{t('Ouvrir une nouvelle séance', 'Open a new session')}</button>
          )}
        </div>
      )}

      {/* La médiathèque d'une agence ne sert aucun de ses clients : chacun a la sienne. */}
      {!agence && <div className="flex items-center border-t border-ink-200 px-4 pt-2">
        <button type="button" onClick={() => fichierRef.current?.click()} disabled={!seance || travaille || !seance.ouverte || depot}
          className="inline-flex items-center gap-1 rounded-controle text-xs font-medium text-brand-700 hover:text-brand-800 disabled:cursor-default disabled:text-ink-400"
          data-testid="csm-mediatheque">
          <Icone nom="televerser" taille="petite" />
          {depot ? t('Envoi du document…', 'Uploading the document…') : t(LIBELLE_AJOUT_MEDIATHEQUE.fr, LIBELLE_AJOUT_MEDIATHEQUE.en)}
        </button>
        <input ref={fichierRef} type="file" accept={typesAcceptes('tout')} className="hidden" data-testid="csm-mediatheque-fichier"
          onChange={(ev) => {
            const f = ev.target.files?.[0];
            // Remis à zéro : sans ça, re-choisir LE MÊME fichier après un refus n'émet aucun événement.
            ev.target.value = '';
            if (f) void deposer(f);
          }} />
      </div>}
      <form className={`flex gap-2 px-4 pb-3 pt-2${agence ? ' border-t border-ink-200' : ''}`} onSubmit={(ev) => { ev.preventDefault(); void envoyer(); }}>
        <textarea
          ref={saisie}
          value={texte}
          onChange={(ev) => setTexte(ev.target.value)}
          onKeyDown={(ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); void envoyer(); } }}
          rows={2}
          maxLength={4000}
          placeholder={t('Votre message', 'Your message')}
          className={`${inputCls} min-h-0 flex-1 resize-none`}
          disabled={!seance || travaille || !seance.ouverte}
          data-testid="csm-saisie"
        />
        <Bouton type="submit" taille="petite" disabled={!seance || travaille || texte.trim() === ''} data-testid="csm-envoyer">
          {t('Envoyer', 'Send')}
        </Bouton>
      </form>
      </>)}
    </div>
  );
}
