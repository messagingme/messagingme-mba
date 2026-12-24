/**
 * LA PARITÉ DES ADRESSES : CHAQUE ROUTE DE CONSOLE OUVERTE AU PRO, ET CE QUI LA SERT EN OUTIL MCP (lot 1 du CSM virtuel,
 * brique B1, plan `docs/superpowers/plans/2026-11-24-csm-lot1-b1-parite.md`).
 *
 * 🔴 CETTE TABLE A ÉTÉ LA LISTE DE TRAVAIL DU LOT 1, ET ELLE EN RESTE LA GARDE. Les outils MCP appellent les services, pas
 * les routes : le lien d'une route à son outil ne se déduit pas, il s'écrit ici. `tests/parite-adresses.test.ts` exige une
 * entrée pour chaque route que l'inventaire trouve ouverte au Pro (`tests/parite/inventaire.ts`), et aucune autre : une
 * route ajoutée sans décision casse la CI. Les routes Business et Entreprise n'y sont pas, l'inventaire les écarte en
 * mesurant l'offre (lot 7).
 *
 * Trois décisions :
 * - `outils` : les outils qui servent la route ;
 * - `humain` : un geste que les garde-fous du plan laissent à la personne ;
 * - `exclue` : pas d'outil, exprès, et pourquoi.
 * 🔴 Le lot 1 est fini (B10, livraison 8e) : il ne reste aucune route `aFaire` (la brique qui la couvrirait) ni servie en
 * partie (le `reste` d'un outil), et les deux formes ont quitté le type : une route neuve se décide tout de suite, servie,
 * humaine ou exclue, avec sa raison. Le compilateur tient la forme, et le test ce qu'il ne voit pas (une décision passée
 * par une conversion de type). Ce que la recette d'un scénario ne dit pas n'est pas un `reste` des routes des scénarios,
 * mais une décision écrite bloc par bloc : `RESTE_A_L_EDITEUR`, ci-dessous.
 *
 * ⚠️ Une route dont la page s'ouvre par le lien d'un outil (`start_whatsapp_connection`) est servie par cet outil : la
 * personne y agit elle-même, et c'est le modèle des garde-fous (« l'outil rend un lien, la personne valide »).
 */

export type Decision =
  | { readonly outils: readonly string[] }
  | { readonly humain: string }
  | { readonly exclue: string };

const outil = (...outils: string[]): Decision => ({ outils });
const humain = (raison: string): Decision => ({ humain: raison });
const exclue = (raison: string): Decision => ({ exclue: raison });

/** Ce que la console fait pour son propre affichage : celui qui pilote par outils n'en a pas l'usage. */
const ecran = (quoi: string): Decision => exclue(`plomberie d’écran : ${quoi}`);
/** Une fonction d'une offre supérieure dont la route reste ouverte au Pro (pour débrancher, ou parce que le handler refuse). */
const lot7 = (quoi: string): Decision => exclue(`${quoi} : offre Business ou Entreprise, au lot 7`);
const ASSISTANT = exclue('l’assistant de construction de l’agent IA : exclu exprès du lot 1');
/** La séance du CSM de la console (lot 4) : c'est le CSM lui-même, que Claude Code est déjà ; aucun outil ne la mène. */
const CSM_DE_LA_CONSOLE = exclue('la séance du CSM de la console (lot 4) : Claude Code est lui-même le CSM, il n’a pas à en ouvrir une');
/** Une agence : ses outils sont à part (`src/mcp/outils-agence.ts`), et ce qui l'engage auprès de nous reste à sa page « Facturation ». */
const ENGAGE_L_AGENCE = humain('l’agence ouvre son compte, pose sa carte et choisit ses options elle-même ; get_agency_billing lui en donne la page');
const MARQUE_D_AGENCE = humain('la marque et le domaine d’une agence : un logo se choisit à l’écran, sur la page « Ma marque »');
const ICI_PAR_LE_LIEN = outil('start_whatsapp_connection');

/** Les deux raisons qui laissent un bloc à l'éditeur, et aucune autre (`RESTE_A_L_EDITEUR`). */
const DECISION_Q1A = 'cadrage de la 7g, décision de Julien du 2026-12-01, Q1 (a) : la recette n’apprend que les blocs '
  + 'utiles, celui-ci se règle dans l’éditeur de la console';
const CONSENTEMENT = 'le consentement n’entre jamais dans une recette : ce bloc se règle dans l’éditeur de la console, '
  + 'par une personne';
export const RAISONS_DE_L_EDITEUR = [DECISION_Q1A, CONSENTEMENT] as const;

/** Un bloc, ou une forme de bloc, que la recette laisse à l'éditeur : tel que la console le nomme, et pourquoi. */
interface BlocDeLEditeur {
  readonly bloc: string;
  readonly raison: (typeof RAISONS_DE_L_EDITEUR)[number];
}

/**
 * 🔴 CE QUE LA RECETTE D'UN SCÉNARIO LAISSE À L'ÉDITEUR (B10, livraison 8e) : une décision écrite, bloc par bloc ou
 * forme par forme, et non plus le `reste` des deux routes d'écriture des scénarios (ce n'est plus du travail à faire).
 * Ni `create_scenario` ni `update_scenario` ne l'écrivent, ni `POST|PUT /v1/scenarios` ; un scénario de la console qui en
 * porte un se lit par `get_scenario`, en vue (`not_describable` dit le bloc en cause), et se réécrit dans le Builder. La
 * recette a appris les autres blocs en trois temps (7g-7 à 7g-9).
 *
 * `tests/parite-editeur.test.ts` lie chaque entrée à un graphe minimal de la console que `decompilerGraphe` refuse pour
 * elle (`scenario_not_describable`), et le même graphe sans le bloc se décrit : le jour où la recette apprend l'un d'eux,
 * le test rougit et dit de retirer son entrée (et le bloc de la liste que nomme la description de `get_scenario`, qui en
 * cite une partie). L'envoi à l'agent de Meta (« Envoyer au MBA ») y est entré avec la livraison 7.5 du lot 7
 * (`{ "vers_mba": {} }`), le bloc « Message RCS » avec la 7.7 (`{ "rcs": … }`).
 */
export const RESTE_A_L_EDITEUR = {
  // Le saut vers un bloc de n'importe quel scénario de l'espace, par son code public (RC5).
  aller_a: { bloc: 'le bloc « Aller à »', raison: DECISION_Q1A },
  // Une recette est un arbre : chaque sortie mène à une étape à elle.
  branches_qui_se_rejoignent: { bloc: 'deux branches qui mènent au même bloc', raison: DECISION_Q1A },
  // Ses réponses rapides vivent dans ses cartes (`card:<i>:btn:<j>`) ; `create_scenario` refuse un template carrousel.
  carrousel: { bloc: 'un template carrousel, et la suite d’un bouton de ses cartes', raison: DECISION_Q1A },
  fichier_attendu: { bloc: 'une Question qui attend un fichier (sa sortie « Fichier reçu »)', raison: DECISION_Q1A },
  // La recette pose et relit un membre OU un groupe (2026-12-04) ; les deux à la fois ne viennent que d'une donnée bancale.
  affectation_double: { bloc: 'un bloc « Assigner » qui vise à la fois une personne et un groupe', raison: DECISION_Q1A },
  // 🔴 Il peut retirer une case de consentement au rangement du formulaire (7g-7).
  rangement_du_formulaire: { bloc: 'le rangement des réponses propre à un bloc Formulaire', raison: CONSENTEMENT },
  // Avant la 7g déjà, la décision 26 du menu « Scénario » (lot 2) : ce délai ne se règle que dans la console.
  delai_du_template: { bloc: 'le délai « pas de réponse » d’un template', raison: DECISION_Q1A },
  puis_sans_attendre: {
    bloc: 'la suite « Puis, sans attendre » d’un Message rapide à réponses rapides', raison: DECISION_Q1A,
  },
  condition_sur_le_consentement: { bloc: 'une condition sur le consentement', raison: CONSENTEMENT },
} as const satisfies Readonly<Record<string, BlocDeLEditeur>>;

export const ADRESSES: Readonly<Record<string, Decision>> = {
  // Webhooks entrants (webhooksAdmin) : B10, livraison 7a. Ce qui change ce qu'envoie un webhook actif, sa suppression et le
  // retrait de son secret passent au oui d'un admin.
  'GET /webhooks': outil('list_incoming_webhooks'),
  'GET /webhooks/:id': outil('get_incoming_webhook'),
  'POST /webhooks': outil('create_incoming_webhook'),
  'PATCH /webhooks/:id': outil('update_incoming_webhook'),
  'DELETE /webhooks/:id': outil('delete_incoming_webhook'),
  'POST /webhooks/:id/secret': outil('set_incoming_webhook_secret'),
  'DELETE /webhooks/:id/secret': outil('set_incoming_webhook_secret'),
  'DELETE /webhooks/:id/payload': outil('erase_incoming_webhook_payload'),

  // Applications autorisées (oauthConsentement)
  'POST /oauth/autoriser': humain('connexion OAuth : la personne autorise elle-même une application'),
  // Le compte (B10, livraison 6b) : révoquer passe au oui d'un admin, une intégration s'arrête.
  'GET /oauth/autorisations': outil('list_authorized_apps'),
  'DELETE /oauth/autorisations/:id': outil('revoke_authorized_app'),

  // Outils de l'agent IA (agentTools)
  // B10, livraison 7g-2 : chaque outil en détail dans get_agent (ses mots, ses gestes, son risque, son autonomie, sa cible ou
  // ce que lit un connecteur, ce que le modèle en voit). Le catalogue de l'écran n'y est pas : add_agent_tool l'annonce.
  'GET /agents/:agentId/tools': outil('get_agent'),
  // B10, livraison 7g-3 : les outils à cible par add_agent_tool, inactifs (« Marquer la conversation urgente » reste à la
  // console, RC2) ; les outils sûrs par set_agent_tools, l'action par set_agent_action.
  'POST /agents/:agentId/tools': outil('add_agent_tool', 'set_agent_tools', 'set_agent_action'),
  'POST /agents/:agentId/tools/connecteur': outil('attach_connector_call'),
  // B10, livraison 7g-3 : la correction de la route (`modifierOutilDAgent`), et l'autonomie retirée quand Claude réécrit un
  // outil irréversible qui agit seul.
  'PATCH /agents/:agentId/tools/:outilId': outil('update_agent_tool', 'set_agent_action'),
  'PUT /agents/:agentId/tools/:outilId/activation': outil('update_agent_tool'),
  // L'outil la retire seulement : la donner reste un clic dans la console, outil par outil.
  'PUT /agents/:agentId/tools/:outilId/autonomie': outil('update_agent_tool'),
  // Décision écrite (B10, livraison 7g-1, sur 3a et 3b) : une action se supprime par delete_agent_action ; détacher un autre
  // outil reste à la console, qui dit ce qui part avec lui (une action et son historique, un appel de connecteur qu'aucun
  // autre agent n'a) avant de le faire ; depuis Claude, update_agent_tool le désactive (enabled false).
  'DELETE /agents/:agentId/tools/:outilId': outil('delete_agent_action', 'update_agent_tool'),
  'PUT /agents/:agentId/tools/:outilId/rattachement': outil('update_agent_tool'),
  'GET /agents/:agentId/tools/offrables': outil('list_agent_tool_library'),

  // Shopify
  'GET /integrations/shopify': outil('get_shopify_state'),
  'DELETE /integrations/shopify': outil('disconnect_shopify'),
  'POST /integrations/shopify': outil('connect_shopify'),
  // Le chantier Shopify à part (décision du 23 novembre) est fini le 2026-11-26 : chaque route a reçu sa décision.
  // La reprise de la boutique et le retrait de l'attestation (B10, livraison 7f-2). La pause ne se pose plus nulle part
  // depuis la carte refaite (2026-11-26) : la route garde le geste, la console et l'outil ne font que reprendre.
  'PATCH /integrations/shopify': outil('resume_shopify_store'),
  'POST /integrations/shopify/attestation': outil('set_shopify_message', 'withdraw_shopify_consent'),
  'PUT /integrations/shopify/lignes/:evenement': outil('set_shopify_message'),
  'POST /integrations/shopify/messages': exclue('route retirée : elle répond 410, l’assistant des messages Shopify n’existe plus'),
  'PATCH /integrations/shopify/messages/:evenement': outil('set_shopify_message'),
  'GET /integrations/shopify/clients/apercu': outil('preview_shopify_customers'),
  'POST /integrations/shopify/clients/import': outil('import_shopify_customers'),
  'GET /integrations/shopify/commandes/apercu': outil('preview_shopify_order_history'),
  'POST /integrations/shopify/commandes/rattrapage': outil('import_shopify_order_history'),
  'GET /integrations/shopify/commandes/rattrapage': outil('get_shopify_order_history'),
  // Les étiquettes des clients Shopify (segments Shopify enrichis, lot 6b) : allumer et lancer, ou éteindre.
  'PUT /integrations/shopify/etiquettes': outil('sync_shopify_customer_tags'),
  'POST /integrations/shopify/etiquettes/synchro': outil('sync_shopify_customer_tags'),
  'PUT /integrations/shopify/segments': outil('sync_shopify_customer_tags'),

  // Klaviyo (intégration Klaviyo, lot B) : les routes de la carte (B1) et la liste du volet des filtres (B2), servies par
  // les quatre outils de B2 ; le choix des segments suivis passe par `sync_klaviyo_segments` avec `segments`.
  'GET /integrations/klaviyo': outil('get_klaviyo_state'),
  'PUT /integrations/klaviyo/cle': outil('connect_klaviyo'),
  'DELETE /integrations/klaviyo': outil('disconnect_klaviyo'),
  'PUT /integrations/klaviyo/segments': outil('sync_klaviyo_segments'),
  'POST /integrations/klaviyo/synchroniser': outil('sync_klaviyo_segments'),
  // Lot C : la remontée des signaux, sans outil exprès (comme Batch).
  'PUT /integrations/klaviyo/signaux': humain('envoyer les événements WhatsApp des contacts dans Klaviyo, et coché le résumé de leurs '
    + 'conversations : la décision de l’admin, sur la carte qui montre ce qui part'),
  // Calendly (plan docs/superpowers/plans/2026-12-04-integration-calendly.md) : son état arrive à Claude avec la tâche 9 ;
  // le jeton, lui, ne passe jamais par une conversation.
  'GET /integrations/calendly': outil('get_calendly_state'),
  'POST /integrations/calendly': humain('le jeton Calendly se colle dans la console : un secret ne passe jamais par une conversation'),
  'POST /integrations/calendly/:compteId/rattrapage': exclue('relire l’historique d’un compte Calendly : un geste rare de la carte, le branchement relit déjà trente jours'),
  'DELETE /integrations/calendly/:compteId': humain('débrancher Calendly coupe la remontée des rendez-vous : un geste de l’admin, dans la console'),
  // WooCommerce, lot 1 (plan docs/superpowers/plans/2026-12-05-woocommerce-lot-1-branchement.md) : les outils de Claude
  // arrivent au lot 2 avec l'annonce publique (un outil ajouté entre dans les tarifs et la doc des développeurs).
  'GET /integrations/woocommerce': outil('get_woocommerce_state'),
  'POST /integrations/woocommerce': outil('connect_woocommerce'),
  'DELETE /integrations/woocommerce': outil('disconnect_woocommerce'),
  'POST /integrations/woocommerce/attestation': outil('set_woocommerce_automation'),
  'PUT /integrations/woocommerce/lignes/:evenement': outil('set_woocommerce_automation'),
  'GET /integrations/woocommerce/commandes/apercu': outil('preview_woocommerce_order_history'),
  'POST /integrations/woocommerce/commandes/rattrapage': outil('import_woocommerce_order_history'),
  'GET /integrations/woocommerce/commandes/rattrapage': outil('get_woocommerce_order_history'),
  // Google Sheets (plan docs/superpowers/plans/2026-12-04-integration-google-sheets.md) : connecter un compte et choisir une
  // Sheet passent par les fenêtres de Google, dans la console ; l'état et les onglets arrivent à Claude avec la tâche 8.
  'GET /integrations/google-sheets': outil('get_google_sheets_state'),
  'POST /integrations/google-sheets/connexion': humain('connecter un compte Google passe par la fenêtre de connexion de Google, dans la console'),
  'DELETE /integrations/google-sheets/connexion': humain('déconnecter le compte Google arrête les écritures de tous les scénarios : un geste de l’admin'),
  'GET /integrations/google-sheets/jeton-selecteur': humain('le sélecteur de fichiers de Google s’ouvre dans la console du membre qui a connecté le compte'),
  'POST /integrations/google-sheets/sheets': humain('une Sheet se choisit dans le sélecteur de Google (droit drive.file), dans la console'),
  'DELETE /integrations/google-sheets/sheets/:spreadsheetId': humain('retirer une Sheet arrête les écritures qui la visent : un geste de l’admin'),
  'GET /integrations/google-sheets/sheets/:spreadsheetId/onglets': outil('get_google_sheets_state'),

  // L'abonnement du numéro fourni (abonnementNumero)
  'GET /abonnement-numero': outil('get_number_subscription'),

  // Devenir une agence et poser sa carte (agence)
  'GET /agence': outil('get_agency_billing'),
  'GET /agence/historique': outil('get_agency_history'),
  'POST /agence/ouvrir': ENGAGE_L_AGENCE,
  'POST /agence/options': ENGAGE_L_AGENCE,
  'POST /agence/paiement': ENGAGE_L_AGENCE,
  'POST /agence/portail': ENGAGE_L_AGENCE,
  // Les clients d'une agence (clientsAgence)
  'GET /clients': outil('list_clients'),
  'POST /clients': outil('create_client'),
  'GET /clients/marque': MARQUE_D_AGENCE,
  'PUT /clients/marque': MARQUE_D_AGENCE,
  'PUT /clients/domaine': MARQUE_D_AGENCE,
  'DELETE /clients/domaine': MARQUE_D_AGENCE,
  // L'outil prépare, la page « Clients » montre le prix et confirme.
  'PATCH /clients/:clientId': outil('set_client_plan'),
  'PUT /clients/:clientId/ia': outil('set_client_ai'),
  'PUT /clients/:clientId/ligne': outil('set_client_credit_line'),
  'POST /clients/:clientId/ligne/recharge': outil('top_up_client_credit_line'),
  // Dans l'espace du client (`client`). ⚠️ Sans le mot de l'agence dans l'e-mail, ni la carte exigée, comme l'écran Équipe du client.
  'POST /clients/:clientId/invitations': outil('invite_member'),

  // La séance (me)
  'GET /me': ecran('l’identité de la séance (personne, espace, rôle)'),
  'POST /moi/accueil': ecran('le choix fait dans la fenêtre de bienvenue'),
  'GET /espaces': ecran('les espaces de la personne ; un jeton MCP vaut pour un seul espace'),
  'POST /changer-espace': ecran('changer d’espace dans la console ; un jeton MCP vaut pour un seul espace'),

  // Ce que reçoit la personne (emailsMoi)
  'GET /moi/emails': outil('get_email_preferences'),
  'PUT /moi/emails': outil('set_email_preferences'),
  'GET /moi/partage-meta': ecran('l’état du partage avec Meta, que la personne règle elle-même'),
  'PUT /moi/partage-meta': humain('le partage avec Meta reste à la personne'),

  // Le numéro fourni et la filière application (numeroFourni) : la page ouverte par le lien de l'outil les appelle
  'POST /numero-fourni': ICI_PAR_LE_LIEN,
  'POST /numero-fourni/destination': ICI_PAR_LE_LIEN,
  'POST /numero-fourni/abonnement': ICI_PAR_LE_LIEN,
  'POST /numero-fourni/portail': outil('manage_number_subscription'),
  'GET /numero-fourni': outil('watch_whatsapp_connection'),
  'GET /connexion-numero': outil('watch_whatsapp_connection'),
  'POST /application/relier': ICI_PAR_LE_LIEN,
  'GET /application/qr': ICI_PAR_LE_LIEN,
  // Des boutons du parcours de connexion, que le lien de l'outil ouvre avec leurs confirmations (B10, livraison 6d).
  'POST /numero-fourni/remplacer': ICI_PAR_LE_LIEN,
  'POST /numero-fourni/abandonner': ICI_PAR_LE_LIEN,

  // La connexion du numéro (embeddedSignup)
  'GET /embedded-signup/config': ICI_PAR_LE_LIEN,
  'POST /embedded-signup/complete': humain('connexion à Meta : la personne passe la fenêtre de Meta, sur la page du lien de start_whatsapp_connection'),
  'GET /embedded-signup/lien': humain('connexion à Meta sur téléphone, par redirection : la personne part chez Meta depuis la console, et Meta l’y renvoie'),
  'POST /embedded-signup/contact-perdu': ecran('le signalement d’une fenêtre de Meta rendue sans code, qui alerte Julien'),
  'POST /embedded-signup/etape': ecran('les étapes de la fenêtre de Meta, signalées par la page pour le journal du parcours'),
  'POST /numero/code': outil('request_number_code'),
  'POST /numero/activer': outil('activate_number'),
  // Le numéro (B10, livraison 6d) : délier, relier et déconnecter, préparés au oui d'un admin.
  'POST /numero/delier': outil('set_number_link'),
  'POST /numero/relier': outil('set_number_link'),
  'GET /numero/deconnexion': outil('get_disconnection_impact'),
  'POST /numero/deconnecter': outil('disconnect_number'),

  // L'équipe et l'espace (admin)
  'GET /users': outil('list_members'),
  // L'équipe (B10, livraison 6c) : ce qui donne accès à l'espace et le retrait, préparés au oui d'un admin.
  'POST /invitations': outil('invite_member'),
  'POST /users/:userId/lien-invitation': humain('le lien d’une invitation est un secret au porteur (qui le tient entre dans l’espace) : il se tire sur la page Compte & équipe, jamais dans la conversation'),
  'PATCH /users/:userId/name': outil('rename_member'),
  'PATCH /users/:userId/role': outil('set_member_role'),
  'PATCH /users/:userId/disabled': outil('set_member_disabled'),
  'DELETE /users/:userId': outil('remove_member'),
  'DELETE /users/:userId/mfa': humain('réinitialiser le second facteur d’un membre reste à la personne'),
  // Le nom de l'espace (B10, livraison 7e-2) : get_setup_state le rend, la première lecture avant d'écrire.
  'GET /nom': outil('get_setup_state'),
  'PATCH /nom': outil('rename_workspace'),
  'GET /second-facteur': ecran('l’exigence du second facteur, que la personne règle elle-même'),
  'PUT /second-facteur': humain('exiger le second facteur reste à la personne'),

  // L'e-mail (email)
  // L'e-mail : B10, livraison 7b. Le mot de passe d'une boîte ne passe jamais par Claude : elle se connecte dans la console.
  'GET /email/accounts': outil('list_email_accounts'),
  'POST /email/accounts': humain('une boîte d’envoi se connecte dans la console, où la personne tape son mot de passe SMTP : il ne passe jamais par Claude'),
  'PATCH /email/accounts/:id': outil('update_email_account'),
  'DELETE /email/accounts/:id': outil('delete_email_account'),
  'POST /email/accounts/:id/test': outil('test_email_account'),
  'POST /email/gmail/autorisation': humain('connecter une boîte Gmail passe par la fenêtre de Google, où l’admin choisit son compte et accepte l’envoi, dans la console'),
  'POST /email/gmail/connexion': humain('la page de retour de Google passe le code à l’API, sous la session de l’admin qui a consenti : aucun outil ne le reçoit'),
  'GET /email/templates': outil('list_email_templates'),
  'POST /email/templates': outil('create_email_template'),
  'PATCH /email/templates/:id': outil('update_email_template'),
  'DELETE /email/templates/:id': outil('delete_email_template'),

  // Les systèmes des connecteurs API (agentSources)
  // B10, livraison 4a : 🔴 la clé ne passe jamais par Claude (elle se colle sur la page Connecteurs API de la console).
  'GET /agent-sources': outil('list_connector_systems'),
  'POST /agent-sources': outil('create_connector_system'),
  'PATCH /agent-sources/:id': outil('update_connector_system'),
  'DELETE /agent-sources/:id': outil('delete_connector_system'),
  'POST /agent-sources/:id/epreuve': outil('test_connector_system'),

  // Bien démarrer (demarrage)
  // B10, livraison 7g-1 : get_setup_state rend les cinq oui ou non de la checklist (bien_demarrer), par la MÊME lecture
  // (`PgDemarrageStore.etat`) ; l'étape suivante qu'il conseille garde sa règle.
  'GET /demarrage': outil('get_setup_state'),

  // Les champs (fields)
  'GET /user-fields/usage': outil('get_field_usage'),
  'GET /champs-fiche': ecran('le catalogue des champs et des opérateurs de filtre de l’écran des contacts ; find_contacts annonce les siens'),
  'GET /user-fields': outil('list_fields'),
  'POST /user-fields': outil('create_field'),
  'PATCH /user-fields/:key': outil('update_field'),
  'DELETE /user-fields/:key': outil('delete_field'),

  // Les médias d'en-tête des modèles (media)
  // L'en-tête d'un modèle (B10, livraison 7e-2) : la console le dépose avant de créer, create_template le prend par son adresse.
  'POST /media': outil('create_template'),

  // Le bac à sable de l'agent IA (agentTest)
  'GET /agents/:agentId/tests': outil('list_agent_tests'),
  'POST /agents/:agentId/test': outil('test_agent'),

  // Les étiquettes (tags)
  'GET /tags': outil('list_tags'),
  // B10, livraison 7g-1, relecture : une étiquette déclarée vide n'est pas qu'une entrée de liste, elle est CONNUE de
  // l'espace (`etiquettesInconnues`), donc acceptée par l'API publique sur une fiche et dans l'exclusion d'une cible.
  // create_tag la déclare par la MÊME fonction que la route (`creerEtiquette`) ; tag_contacts la crée en la posant.
  'POST /tags': outil('create_tag', 'tag_contacts'),
  'PATCH /tags': outil('rename_tag'),
  'DELETE /tags': outil('delete_tag'),

  // Les clés d'API (apiKeys)
  'POST /api-keys': outil('create_api_key'),
  'GET /api-keys': outil('list_api_keys'),
  'DELETE /api-keys/:id': outil('revoke_api_key'),

  // HubSpot, resté ouvert au Pro pour pouvoir débrancher (hubspotInbox, hubspotChoix, account, settings) : ses outils au lot 7
  // du CSM, livraison 7.8 (plan `docs/superpowers/plans/2026-12-08-csm-lot7-hubspot.md`), les MÊMES fonctions que ses routes.
  'GET /hubspot/inbox': outil('get_hubspot_state'),
  'PUT /hubspot/inbox': outil('set_hubspot_inbox'),
  'PUT /hubspot/choix': outil('set_hubspot_features'),
  'POST /hubspot/deconnexion': outil('disconnect_hubspot'),
  'PATCH /phone-numbers/:phoneNumberId/hubspot': outil('set_hubspot_sync', 'disconnect_hubspot'),
  'PATCH /settings/hubspot-lists': exclue('la route d’avant le lot 1bis, qu’aucun écran n’appelle plus : les listes se règlent par le choix des fonctions (`lists` de set_hubspot_features), qui juge l’offre, quand cette route ne la juge pas'),
  'PATCH /settings/hubspot-actif': ecran('l’affichage du bloc HubSpot de l’Accueil (`hubspotActif`), qui ne relie ni ne coupe rien : get_hubspot_state dit l’état réel'),

  // L'offre et ses paiements (offre, creditPaiement, offrePaiement)
  'GET /offre': outil('get_plan'),
  'POST /credit/paiement': outil('buy_credit'),
  // La facture d'un achat précis, par sa session : la page « Paiement reçu » la montre au retour de Stripe (B10, livraison 6a).
  'GET /credit/factures/:sessionId': ecran('la facture que la page « Paiement reçu » montre au retour de Stripe ; get_billing rend les dernières factures, achats de crédit compris'),
  'POST /offre/paiement': outil('subscribe_pro'),
  // L'essai sans carte (2026-12-17) : `subscribe_pro` l'ouvre quand l'espace y a droit, par la même fonction.
  'POST /offre/essai': outil('subscribe_pro'),
  'DELETE /offre/essai': humain('le retour en Free dans le tunnel de la console, avant la connexion du numéro (2026-12-18) : par Claude, l’essai se choisit (subscribe_pro), et rester en Free ne demande aucun geste'),
  // Le portail d'un Pro : subscribe_pro le rend à un espace déjà Pro (portail: true), la personne y agit (B10, livraison 6a).
  'POST /offre/portail': outil('subscribe_pro'),
  // Un siège, un pack ou une place se paient sur la carte dès le clic : depuis Claude, ils passent au oui d'un admin (6a).
  'POST /offre/sieges': outil('change_plan_quantity'),
  'POST /offre/packs-contacts': outil('change_plan_quantity'),
  'POST /offre/resiliation': outil('set_pro_cancellation'),
  'POST /offre/pro/demarrer': outil('start_pro_now'),
  'GET /offre/factures': outil('get_billing'),
  'GET /offre/tarif': outil('get_billing'),
  'PUT /offre/numero': outil('return_number_at_plan_end'),

  // Les widgets (widgets)
  'GET /widgets': outil('list_widgets'),
  'POST /widgets': outil('create_widget'),
  'PATCH /widgets/:id': outil('update_widget'),
  // Supprimer une bulle (B10, livraison 7e-2) : au oui d'un admin, sa balise est à reposer.
  'DELETE /widgets/:id': outil('delete_widget'),

  // Les formulaires WhatsApp (flows) : B10, livraison 7c. La publication et le retrait d'un formulaire publié, au oui.
  'POST /flows': outil('create_whatsapp_form'),
  'PATCH /flows/:flowId': outil('update_whatsapp_form'),
  'POST /flows/:flowId/duplicate': outil('duplicate_whatsapp_form'),
  'GET /flows': outil('list_whatsapp_forms'),
  'POST /flows/refresh': outil('refresh_whatsapp_forms'),
  'GET /flows/:flowId/sorties': outil('get_whatsapp_form'),
  // Le Flow JSON d'un formulaire (2026-12-04) : `get_whatsapp_form` avec `with_flow_json`.
  'GET /flows/:flowId/json': outil('get_whatsapp_form'),
  'POST /flows/:flowId/publish': outil('publish_whatsapp_form'),
  'POST /flows/:flowId/whatsapp': exclue('porter sur WhatsApp un formulaire né dans un espace qui n’a que le chat de son site : son outil arrive avec la mise en vente du chat'),
  'DELETE /flows/:flowId': outil('delete_whatsapp_form'),

  // Le Support (support)
  'POST /support': outil('contact_support'),
  'GET /support/whatsapp': ecran('notre numéro WhatsApp, en tête du panneau d’aide de la console'),
  'POST /support/connexion': humain('« Écrivez-nous » pendant la connexion du numéro : la personne colle ses captures d’écran dans la console ; '
    + 'par Claude, `contact_support` écrit au support avec l’état de l’espace'),

  // Le rangement en dossiers (dossiers)
  'GET /dossiers': ecran('le rangement des scénarios et des modèles en dossiers'),
  'POST /dossiers': ecran('le rangement des scénarios et des modèles en dossiers'),
  'PATCH /dossiers/:id': ecran('le rangement des scénarios et des modèles en dossiers'),
  'DELETE /dossiers/:id': ecran('le rangement des scénarios et des modèles en dossiers'),
  'PUT /dossiers/rangement': ecran('le rangement des scénarios et des modèles en dossiers'),

  // L'Inbox (inbox)
  'GET /conversations': outil('list_conversations'),
  'GET /conversations/counts': ecran('les compteurs des onglets de l’Inbox'),
  'POST /conversations/:conversationId/archive': outil('update_conversation'),
  'POST /conversations/:conversationId/unarchive': outil('update_conversation'),
  'POST /conversations/:conversationId/signaler': outil('update_conversation'),
  'POST /conversations/:conversationId/ne-plus-signaler': outil('update_conversation'),
  'POST /conversations/:conversationId/urgent': outil('update_conversation'),
  'POST /conversations/:conversationId/ne-plus-urgent': outil('update_conversation'),
  'POST /conversations/:conversationId/traiter': outil('update_conversation'),
  'POST /conversations/:conversationId/ne-plus-traiter': outil('update_conversation'),
  'POST /contacts/:contactId/conversation': ecran('ouvrir le fil d’un contact depuis sa fiche ; un envoi crée le fil de lui-même'),
  'POST /conversations/:conversationId/prendre': outil('control_conversation'),
  'GET /conversations/:conversationId/messages/:messageId/media': outil('get_message_media'),
  'POST /conversations/:conversationId/messages/:messageId/transcrire': outil('transcribe_message'),
  'POST /conversations/:conversationId/traduire': exclue('traduction à l’écran : le modèle qui pilote lit la conversation dans sa langue'),
  'GET /conversations/todo-count': ecran('le compteur « À traiter » de la barre'),
  'GET /conversations/unread-count': ecran('le compteur des non-lus de la barre'),
  'POST /conversations/:conversationId/read': outil('update_conversation'),
  'DELETE /conversations/:conversationId/messages': outil('erase_conversation_messages'),
  'GET /conversations/:conversationId/messages': outil('get_messages'),
  'GET /conversations/:conversationId/detail': outil('get_conversation'),
  'GET /conversations/membres-affectables': outil('list_members'),
  'POST /conversations/:conversationId/assignee/moi': outil('assign_conversation'),
  'PATCH /conversations/:conversationId/assignee': outil('assign_conversation'),
  'POST /conversations/:conversationId/reply': outil('reply_in_open_window', 'send_message'),
  // La pièce jointe de l'Inbox (2026-12-09) : `send_message` envoie le même fichier par son adresse de la médiathèque.
  'POST /conversations/:conversationId/send-file': outil('send_message'),
  'POST /conversations/:conversationId/send-rcs': lot7('le RCS'),
  'GET /conversations/:conversationId/template-params': ecran('les variables d’un modèle préremplies depuis la fiche, pour l’écran d’envoi'),
  'POST /conversations/:conversationId/send-template': outil('send_template_to_contact'),
  'POST /conversations/:conversationId/workflow': outil('send_scenario_to_contact'),
  'POST /conversations/:conversationId/release': outil('control_conversation'),

  // La liste des contacts et l'import (import)
  // Chaque critère d'audience de la console a son argument (B10, livraison 5b) : `tests/parite/criteres.ts` le tient.
  // La page suivante de la liste (`offset`) n'a pas d'outil, par décision : `find_contacts` rend le total et une page
  // bornée, et un geste sur une cible la prend entière (`tag_contacts`, `prepare_campaign`, `set_contact_field`), sans
  // liste d'identifiants recopiée ; `/ids` n'a d'ailleurs plus d'appelant à l'écran.
  'GET /contacts': outil('find_contacts', 'search_contacts'),
  // La boutique (get_shopify_state), et les dates du suivi et du rattrapage dans la réponse de find_contacts.
  'GET /contacts/segments': outil('get_shopify_state', 'find_contacts'),
  // Les segments enregistrés (spec du 2026-12-01 ; B10, livraison 7g-5) : directs, aucun contact touché, par les MÊMES
  // gestes que les routes (`creerSegment`, `modifierSegment`, `supprimerSegment`, `relireFiltres`). Appliquer un segment,
  // comme l'écran le fait de la liste, c'est `saved_segment` dans la cible commune (find_contacts, prepare_campaign,
  // tag_contacts, set_contact_field), qui relit le segment et rejoue tous ses contrôles.
  'GET /contacts/segments-enregistres': outil('list_saved_segments', 'find_contacts', 'prepare_campaign'),
  'POST /contacts/segments-enregistres': outil('create_saved_segment'),
  'PATCH /contacts/segments-enregistres/:id': outil('update_saved_segment'),
  'DELETE /contacts/segments-enregistres/:id': outil('delete_saved_segment'),
  // La recherche des sélecteurs du volet Shopify (B10, livraison 7f-2) : get_shopify_state la prend sous search.
  'GET /contacts/segments/produits': outil('get_shopify_state'),
  'GET /contacts/segments/collections': outil('get_shopify_state'),
  // Les étiquettes Shopify lues et l'état de leur synchronisation (lot 6b) : `get_shopify_state` les rend (shopify_tags).
  'GET /contacts/segments/etiquettes-shopify': outil('get_shopify_state'),
  'GET /contacts/segments/segments-shopify': outil('get_shopify_state'),
  'GET /contacts/segments/segments-klaviyo': outil('get_klaviyo_state'),
  'GET /contacts/count': outil('find_contacts'),
  'GET /contacts/ids': outil('find_contacts'),
  'POST /contacts/import/preview': outil('preview_contacts_import'),
  'POST /contacts/import': outil('import_contacts'),

  // Les automations (automations)
  // B10, livraison 7d : l'allumage, et tout changement d'une automation allumée, au oui.
  'GET /automations': outil('list_automations'),
  'GET /automations/actions-agent': outil('list_automations'),
  'POST /automations': outil('create_automation'),
  'PATCH /automations/:id': outil('update_automation'),
  'DELETE /automations/:id': outil('delete_automation'),

  // La fiche contact, le journal et les erreurs (contacts)
  'GET /contacts/desabonnes': outil('list_unsubscribed_contacts'),
  'GET /contacts/refus-possibles': outil('list_possible_refusals'),
  'GET /contacts/blocked': outil('list_blocked_contacts'),
  'PATCH /contacts/:contactId/blocked': outil('block_contact'),
  // La fiche (B10, livraison 7g-4) : le nom et les champs à vider par update_contact, la MÊME écriture que la fiche
  // (`creerEditionFicheOperateur`), sans ajout d'étiquette ni consentement (un ajout y publierait « tag ajouté », donc une
  // automation sur étiquette partirait sans clic) ; une valeur, l'e-mail compris, par set_contact_field ; les étiquettes,
  // posées ou retirées, par tag_contacts, qui ne déclenche aucune automation ; le consentement par set_contacts_consent, au
  // oui. 🔴 Lever un STOP reste à l'opérateur devant la fiche (autorité `fiche`, livraison 1b) : jamais depuis Claude.
  'PATCH /contacts/:contactId': outil('update_contact', 'set_contact_field', 'tag_contacts', 'set_contacts_consent'),
  'GET /contacts/:contactId/history': outil('get_contact_history'),
  // B10, livraison 7g-1 : get_contact rend aussi ce que la fiche montre (le risque, la joignabilité WhatsApp par le verdict
  // partagé, le BSUID) et `resume_perime`, par la lecture de cette route ; il désigne la fiche par son numéro ou son identifiant.
  'GET /contacts/:contactId/resume': outil('get_contact'),
  // La fiche par son identifiant (parité des deux CSM, lot 7), que la page des contacts ouvre après une écriture du CSM de
  // la console : la lecture de get_contact, qui désigne aussi une fiche par son identifiant.
  'GET /contacts/:contactId/fiche': outil('get_contact'),
  // Les achats d'une fiche (B10, livraison 7f-2).
  'GET /contacts/:contactId/shopify': outil('get_shopify_purchases'),
  'GET /contacts/:contactId/bilan': outil('get_contact_report'),
  'GET /contacts/:contactId/history/export': outil('export_contact_history'),
  // 🔴 Le BSUID reste exclu de la création (B10, livraison 7g-1) : donné pour un numéro déjà connu, il remplacerait celui de
  // la fiche (l'upsert le pose par-dessus) et y rattacherait les messages d'une autre personne ; get_contact le lit.
  'POST /contacts': outil('create_contact'),
  // L'action en masse (B10, livraison 7g-4) : les étiquettes posées ou retirées par tag_contacts, un champ par
  // set_contact_field, le consentement par set_contacts_consent, au oui dans les deux sens (décision Q2 de la 7g), les
  // identifiants figés à la préparation. 🔴 Un STOP ne se lève pas en masse (`LEVE_UN_STOP.action_en_masse`), et chaque
  // fiche passée en opt-out part, comme un STOP, aux outils branchés du client : la page du oui le dit.
  'POST /contacts/bulk': outil('tag_contacts', 'set_contact_field', 'set_contacts_consent'),
  'POST /contacts/export': humain('extraire des données personnelles dans un fichier : la personne coche chaque colonne, et le geste est tracé au journal'),
  // Les chiffres (B10, livraison 7f-1) : le journal d'audit, par la MÊME lecture que Sécurité > Audit trails.
  'GET /audit': outil('get_audit_log'),
  'GET /erreurs-livraison': outil('list_delivery_errors'),
  'GET /erreurs-systeme': outil('list_system_errors'),
  'POST /contacts/purge': outil('prepare_contacts_deletion', 'delete_contacts'),
  'GET /contacts/effacement': exclue('le certificat d’effacement se lit dans la console (Sécurité > Audit trails) ; son outil Claude est au backlog (todo.md, 2026-12-09)'),

  // L'historique des réglages (historique)
  'GET /historique': outil('get_settings_history'),

  // Les chiffres (stats) ; ceux de la livraison 7f-1 (B10) par les MÊMES fonctions que la route et son MÊME câblage.
  'GET /stats': outil('get_message_stats'),
  'GET /accueil/volumes': outil('get_message_stats'),
  'GET /stats/templates': outil('get_template_stats'),
  'GET /stats/campaign-funnel': outil('get_campaign_stats'),
  'GET /stats/errors': outil('get_error_stats'),
  'GET /stats/errors/:code/contacts': outil('list_error_contacts'),
  'GET /stats/cost': outil('get_message_stats'),
  'GET /stats/cost/campaigns': outil('get_campaign_stats'),
  'GET /stats/cost/pubs': lot7('les publicités'),
  'GET /stats/cost/messages': outil('get_message_stats'),
  'GET /stats/cost/ia': outil('get_ai_stats'),
  'GET /stats/performance': outil('get_team_performance'),
  'GET /stats/ventes': outil('get_revenue_stats'),
  'GET /stats/roi': outil('get_roi_stats'),
  'GET /stats/joignabilite': outil('get_reachability_stats'),
  'GET /stats/cost/campaigns/:campaignId': outil('get_campaign_stats'),

  // Le CSM de la console (csm, lot 4)
  'POST /csm/seance': CSM_DE_LA_CONSOLE,
  'GET /csm/seance/:id': CSM_DE_LA_CONSOLE,
  'POST /csm/seance/:id/message': CSM_DE_LA_CONSOLE,
  'POST /csm/seance/:id/pas': CSM_DE_LA_CONSOLE,
  'POST /csm/seance/:id/accord': CSM_DE_LA_CONSOLE,
  'POST /csm/seance/:id/fermer': CSM_DE_LA_CONSOLE,
  // L'essai fait dans la console, transmis à la séance (4.4 f) : Claude Code lit lui-même l'essai d'un appel qui lit
  // (`test_connector_call`), et celui d'un appel qui écrit, la personne le lui dit.
  'POST /csm/seance/:id/essai': CSM_DE_LA_CONSOLE,
  // L'étape de la page « Connecter WhatsApp », transmise à la séance (4.5) : Claude Code pose lui-même les questions du
  // numéro (la compétence `mise-en-service`), il n'accompagne pas une page.
  'POST /csm/seance/:id/tunnel': CSM_DE_LA_CONSOLE,
  // Le clic sur un bouton que le CSM a préparé, transmis à la séance (parité des deux CSM, lot 6) : Claude Code relit
  // lui-même le bouton (`get_go_live`) quand la personne lui dit avoir cliqué.
  'POST /csm/seance/:id/oui': CSM_DE_LA_CONSOLE,
  // L'historique des séances et la réouverture de l'une d'elles (plan 2026-12-21-csm-historique) : Claude Code garde
  // lui-même l'historique de ses conversations.
  'GET /csm/seances': CSM_DE_LA_CONSOLE,
  'POST /csm/seance/:id/rouvrir': CSM_DE_LA_CONSOLE,

  // L'assistant de construction de l'agent IA (agentSetup)
  'GET /agents/:agentId/setup': ASSISTANT,
  'GET /agents/:agentId/setup/suggestions': ASSISTANT,
  'DELETE /agents/:agentId/setup': ASSISTANT,
  'DELETE /agents/:agentId/setup/proposition': ASSISTANT,
  'POST /agents/:agentId/setup/piece-jointe': ASSISTANT,
  'POST /agents/:agentId/setup': ASSISTANT,

  // La connaissance de l'agent IA (agentKnowledge)
  'GET /agents/:agentId/knowledge': outil('list_knowledge'),
  'POST /agents/:agentId/knowledge': outil('add_knowledge'),
  'PATCH /agents/:agentId/knowledge/:ficheId': outil('update_knowledge'),
  'DELETE /agents/:agentId/knowledge/:ficheId': outil('delete_knowledge'),
  'POST /agents/:agentId/knowledge/supprimer': outil('delete_knowledge'),
  // Décision du 2026-12-01 (B10, livraison 7g-1) : le fichier ne passe jamais par la conversation ; seul son texte, extrait
  // sur le poste de la personne, passe par l'outil.
  'POST /agents/:agentId/knowledge/document': outil('import_document_text'),
  'POST /agents/:agentId/knowledge/apercu': outil('preview_site'),
  'POST /agents/:agentId/knowledge/import': outil('import_site'),

  // Les réglages de l'espace (settings)
  // Les réglages lus (B10, livraisons 7e-2 et 7g-1), chacun par son outil : les heures d'ouverture et le fuseau
  // (get_business_hours), le répondeur (get_setup_state, comme GET /repondeur), la prise et la reprise de main
  // (get_inbox_settings), l'appel prévenu au STOP (get_optout_push), la mention d'IA (get_ai_disclosure), la promesse du
  // transfert (get_agent, par agent depuis 0330, celle de l'espace en repli). HubSpot (ses listes, leur pause, ses choix,
  // son interrupteur), le RCS et l'agent de Meta relèvent du lot 7 ; la relance automatique des échecs n'est plus un réglage
  // (aucune route ne l'écrit, elle n'est lue que pour les campagnes d'avant la case « Réessayer » de chaque campagne).
  'GET /settings': outil('get_business_hours', 'get_setup_state', 'get_inbox_settings', 'get_optout_push', 'get_ai_disclosure', 'get_agent'),
  // Le drapeau seul, que la console n'appelle plus : la déclarer servie lui demanderait un schéma qu'aucun écran n'emploie.
  'PUT /settings': exclue('le drapeau seul de l’agent de Meta, que la console n’appelle plus : set_meta_agent_active l’écrit, après Meta (lot 7, livraison 7.4)'),
  'GET /settings/poussee-optout': outil('get_optout_push'),
  'PATCH /settings/poussee-optout': outil('set_optout_push'),
  'GET /settings/mention-ia': outil('get_ai_disclosure'),
  'PATCH /settings/mention-ia': outil('set_ai_disclosure'),
  // Depuis 0330 la promesse se choisit par agent : `get_agent` la rend (transfer_mode), `set_transfer_mode` l'écrit.
  'GET /settings/transfert-agent': outil('get_agent'),
  'PATCH /settings/transfert-agent': outil('set_transfer_mode'),
  'GET /settings/agents-peuvent-prendre': outil('get_inbox_settings'),
  'PATCH /settings/agents-peuvent-prendre': outil('update_inbox_settings'),
  // Le plus ancien laisse sa place (lot 2 du 2026-11-24) : le handler refuse le Pro (409).
  'GET /settings/contacts-remplacer-anciens': lot7('Contacts : le plus ancien laisse sa place'),
  'PATCH /settings/contacts-remplacer-anciens': lot7('Contacts : le plus ancien laisse sa place'),
  // Les contacts sans message depuis X jours (2026-12-07), comme l'option voisine : le handler refuse le Pro (409).
  'GET /settings/contacts-inactifs': lot7('Contacts : effacer ceux sans message depuis X jours'),
  'PATCH /settings/contacts-inactifs': lot7('Contacts : effacer ceux sans message depuis X jours'),
  'PATCH /settings/control-handback': outil('update_inbox_settings'),
  'PATCH /settings/mba-handoff': outil('set_meta_agent_hand_off_mode'),
  // Le fuseau seul : set_business_hours le prend sans les jours (B10, livraison 6b).
  'PATCH /settings/timezone': outil('set_business_hours'),
  'PATCH /settings/business-hours': outil('set_business_hours'),

  // Les modèles WhatsApp (templates)
  // La durée de validité de chaque langue, que la liste porte (`ttlSecondes`) : get_template_status la rend, lue dans la
  // même liste que list_templates, comme l'éditeur la montre (B10, livraison 9g).
  'GET /templates': outil('list_templates', 'get_template_status'),
  'POST /templates': outil('create_template'),
  // Le rattachement des variables (B10, livraison 7e-2) : get_template_status le rend, langue par langue.
  'GET /templates/:templateName/param-hints': outil('get_template_status'),
  'PATCH /templates/:templateName': outil('update_template'),
  'DELETE /templates/:templateName': outil('delete_template'),

  // Les webhooks sortants (evenements)
  'GET /evenements/adresses': outil('list_webhook_endpoints'),
  'POST /evenements/adresses': outil('create_webhook_endpoint'),
  'PATCH /evenements/adresses/:adresseId': outil('update_webhook_endpoint'),
  'POST /evenements/adresses/:adresseId/rotation': outil('update_webhook_endpoint'),
  'DELETE /evenements/adresses/:adresseId': outil('delete_webhook_endpoint'),
  'POST /evenements/adresses/:adresseId/essai': outil('send_test_event'),
  'GET /evenements/adresses/:adresseId/envois': outil('get_webhook_deliveries'),
  'POST /evenements/envois/:envoiId/rejeu': outil('replay_webhook_delivery'),
  'POST /evenements/adresses/:adresseId/rejeu-echecs': outil('replay_failed_deliveries'),

  // L'état du compte WhatsApp (account)
  'GET /account-status': outil('get_account_status'),

  // Les appels des connecteurs API (agentRequetes)
  // B10, livraison 4b : 🔴 depuis Claude, seul un appel qui lit s'essaie (un essai écrit pour de vrai chez le client).
  'GET /agent-requetes': outil('list_connector_calls'),
  'POST /agent-requetes': outil('create_connector_call'),
  'PATCH /agent-requetes/:id': outil('update_connector_call'),
  'DELETE /agent-requetes/:id': outil('delete_connector_call'),
  'POST /agent-requetes/:id/test': outil('test_connector_call'),
  'POST /agent-requetes/test': ecran('l’essai d’un brouillon sert à cocher les champs de sortie avant le premier enregistrement ; depuis Claude, on enregistre l’appel, puis test_connector_call l’essaie'),

  // Le catalogue des outils d'agent (agentCatalogue)
  'GET /agent-tools': outil('list_agent_tool_library'),

  // Les agents IA et le répondeur (agents)
  'GET /agents/solde': outil('get_credit'),
  'GET /agents/mouvements': outil('get_credit'),
  'GET /agents/:agentId/consommation': outil('get_agent_usage'),
  'GET /agents/:agentId/messages': outil('get_agent_usage'),
  'GET /agents': outil('list_agents'),
  // Le mode Simple (2026-12-21) : un parcours de console. Claude Code garde create_agent et son propre entretien (décision
  // de Julien du 2026-12-21, grill du mode Simple).
  'POST /agents/simple': exclue('le mode Simple est un parcours de console ; Claude Code garde create_agent et son entretien (décision de Julien du 2026-12-21)'),
  'POST /agents/:agentId/simple/terminer': exclue('la fin du mode Simple, parcours de console ; depuis Claude, update_agent, set_agent_tools et activate_agent (décision de Julien du 2026-12-21)'),
  // Le mode, et la cible du mode qui répond vraiment : l'agent, le scénario et son délai, l'adresse de l'application (B10,
  // livraison 7g-1, relecture : get_setup_state ne rendait que l'agent).
  'GET /repondeur': outil('get_setup_state'),
  'PUT /repondeur': outil('set_default_responder'),
  'PUT /agents/repondeur': outil('set_default_responder'),
  'GET /agents/:agentId': outil('get_agent'),
  'POST /agents': outil('create_agent'),
  'GET /agents/:agentId/manques': outil('get_agent'),
  'GET /agents/modeles': outil('get_agent'),
  // B10, livraison 7g-2 : le libellé et le nom donné au contact par update_agent, directs ; l'inactivité et le contact
  // inconnu par set_agent_limits, qui ne fait que le resserrer (« tous » reste à la console) ; la mention d'IA en texte
  // libre reste à la console (spec du lot 8a).
  'PATCH /agents/:agentId': outil('update_agent', 'set_agent_limits', 'activate_agent'),
  'DELETE /agents/:agentId': outil('delete_agent'),

  // La médiathèque (rcsMedia)
  // La médiathèque (B10, livraison 7e-2) : un fichier y entre par son adresse publique.
  'POST /rcs/media': outil('add_media'),
  'GET /rcs/media': outil('list_media'),
  'GET /rcs/media/:code/fichier': ecran('le fichier servi à la console pour son aperçu'),
  'DELETE /rcs/media/:code': outil('delete_media'),
  'GET /m/:fichier': exclue('le visuel servi sans séance à Meta et aux destinataires'),

  // Les campagnes (campaigns)
  // B10, livraison 5a : la gestion des campagnes. Les brouillons du formulaire sont l'état d'un écran en cours d'écriture,
  // sans rapport avec une campagne en brouillon ; depuis Claude, prepare_campaign prépare la campagne entière.
  'GET /campaign-drafts': ecran('les brouillons du formulaire de campagne de la console ; prepare_campaign prépare la campagne entière'),
  'POST /campaign-drafts': ecran('les brouillons du formulaire de campagne de la console ; prepare_campaign prépare la campagne entière'),
  'PUT /campaign-drafts/:draftId': ecran('les brouillons du formulaire de campagne de la console ; prepare_campaign prépare la campagne entière'),
  'DELETE /campaign-drafts/:draftId': ecran('les brouillons du formulaire de campagne de la console ; prepare_campaign prépare la campagne entière'),
  'GET /campaigns': outil('list_campaigns'),
  // Les destinataires : leurs compteurs, et les échecs (au plus 100, ceux qui se renvoient signalés) ; les chiffres de
  // remise sont dans get_campaign_stats.
  'GET /campaigns/:campaignId': outil('get_campaign', 'get_campaign_stats'),
  'GET /phone-numbers': outil('get_setup_state'),
  'GET /rcs-agents': lot7('le RCS'),
  'POST /campaigns': outil('prepare_campaign'),
  'POST /campaigns/:campaignId/run': outil('launch_campaign'),
  // Avec la liste des destinataires en échec (GET /campaigns/:campaignId, en partie) : sans elle, un outil de renvoi n'a
  // rien à viser (B8, livraison 2, 2026-11-26). Au clic d'un admin, comme tout envoi.
  'POST /campaigns/:campaignId/recipients/:recipientId/retry': outil('retry_campaign_recipient'),
  'POST /campaigns/:campaignId/pause': outil('control_campaign'),
  'POST /campaigns/:campaignId/cancel-schedule': outil('control_campaign'),
  'POST /campaigns/:campaignId/stop': outil('control_campaign'),
  'POST /campaigns/:campaignId/archive': outil('archive_campaign'),
  'POST /campaigns/:campaignId/unarchive': outil('archive_campaign'),
  'DELETE /campaigns/:campaignId': outil('delete_campaign'),

  // Les scénarios (workflows)
  'POST /workflows/js-test': outil('test_js_function'),
  // La Question et l'Action entrent dans la recette avec B5 ; l'Attente, le Formulaire, « Extraire du JSON », la sortie
  // « A cliqué sur le lien » et le champ rempli par la date ou la dernière saisie avec la 7g-7 (B10) ; l'E-mail, l'Appel API
  // et la Fonction JS avec la 7g-8 ; la Condition et les suites des sorties d'un agent avec la 7g-9. Décision écrite (B10,
  // livraison 8e) : ce qu'elle ne dit pas reste à l'éditeur, bloc par bloc (`RESTE_A_L_EDITEUR`), sauf le bloc « Message
  // RCS », au lot 7 (`OFFRES_SUPERIEURES`, `RCS`) ; l'envoi à l'agent de Meta y est entré avec la livraison 7.5 du lot 7.
  'POST /workflows': outil('create_scenario'),
  'POST /workflows/:id/duplicate': outil('duplicate_scenario'),
  'GET /workflows': outil('list_scenarios'),
  'GET /nodes': ecran('le catalogue des blocs de l’éditeur ; la recette décrit les siens'),
  // B10, livraison 7g-6. `get_scenario` lit TOUT scénario du Builder : ce que la recette ne dit pas se rend en vue de
  // lecture (ses blocs, leur contenu, leurs sorties et où elles mènent), avec ce qui le lance, lu par les fonctions de la
  // console (ses départs, ce qui le vise, plus ses outils d'agent, son lien d'essai et ses contacts en cours). Décision
  // écrite : RÉÉCRIRE ce que la recette ne dit pas reste à l'éditeur (`RESTE_A_L_EDITEUR`, chaque bloc avec sa raison), la
  // vue le dit (`not_describable`) ; la lecture, elle, n'en laisse rien.
  'GET /workflows/:id': outil('get_scenario'),
  // Le brouillon (B4) : `update_scenario` avec `brouillon`, y compris sur un scénario de la console qu'une recette dit. Ce
  // qu'elle ne dit pas, comme à la création : à l'éditeur (`RESTE_A_L_EDITEUR`), ou au lot 7 (B10, livraison 8e).
  // Le nom seul (lot « parité du lot 1 », point 4) : rename_scenario, pour tout scénario, celui de la console compris.
  'PATCH /workflows/:id': outil('update_scenario', 'rename_scenario'),
  // La publication passe par le oui de mise en ligne (B2) : `propose_go_live` (action « publier »), puis le clic d'un admin.
  'POST /workflows/:id/publish': outil('propose_go_live'),
  // B10, livraison 7e-1, tranché en 7g-1. Le modèle d'un bloc : Claude le crée (create_template), puis la recette le nomme
  // une fois approuvé (elle refuse un modèle en validation), et propose_go_live publie au clic d'un admin ; l'éditeur, lui,
  // le crée depuis le bloc ouvert, dont aucun outil ne voit l'identifiant, et la mise en ligne programmée à son
  // approbation reste à l'éditeur.
  'POST /workflows/:id/blocs/:nodeId/modele': outil('create_template', 'update_scenario'),
  'GET /workflows/:id/modeles': outil('get_scenario_templates'),
  'DELETE /workflows/:id/programmation': outil('cancel_scheduled_publication'),
  // B10, livraison 7g-6 (décision de la 7g) : un scénario fait dans la console se supprime au oui d'un admin
  // (`suppression_scenario`), par la MÊME suppression que la console (`supprimerScenarioDeLaConsole`) : la page dit ce qu'elle
  // coupe, ce que la console refuse est refusé avec sa phrase. Un scénario de l'API ou de Claude, directement, comme avant.
  'DELETE /workflows/:id': outil('delete_scenario'),
  'POST /workflows/:id/test-link': outil('get_scenario_test_link'),

  // Le oui de mise en ligne (misesEnLigne, B2)
  'GET /mises-en-ligne/:id': outil('get_go_live'),
  'POST /mises-en-ligne/:id/accepter': humain('le clic d’un admin sur la page vaut accord (décision du 24 novembre) : le CSM ne peut pas se le donner, aucun outil ne clique'),

  // Les connecteurs MCP de l'agent IA (agentMcp)
  // B10, livraison 4c : 🔴 la clé ne passe jamais par Claude (un serveur à clé se déclare dans la console, sa clé avec
  // lui : aucune route n'en ajoute une après) ; le risque d'un outil importé ne fait que monter depuis Claude.
  'GET /mcp': outil('list_mcp_servers'),
  'POST /mcp': outil('create_mcp_server'),
  'DELETE /mcp/:sourceId': outil('delete_mcp_server'),
  'GET /mcp/:sourceId/outils': outil('list_mcp_server_tools'),
  'POST /mcp/:sourceId/apercu': outil('preview_mcp_import'),
  'POST /mcp/:sourceId/importer': outil('import_mcp_tools'),
  'PATCH /mcp/outils/:outilId': outil('update_mcp_tool'),
  'PUT /mcp/outils/:outilId/propose': outil('set_mcp_tool_proposed'),

  // La ligne de crédit WhatsApp (creditWhatsapp)
  // L'état des cartes « Qui règle Meta ? » et l'onglet : get_credit, son ligne_de_credit (fenêtre du partenaire et
  // Entreprise compris) et son credit_whatsapp (B10, livraison 6a).
  'GET /credit-whatsapp/etat': outil('get_credit'),
  'GET /credit-whatsapp': outil('get_credit'),
  'POST /credit-whatsapp/option': outil('take_credit_line'),
  'PATCH /credit-whatsapp/option': outil('change_plan_quantity'),
  'POST /credit-whatsapp/achat': outil('buy_credit'),
};
