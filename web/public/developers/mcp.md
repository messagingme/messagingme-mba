<!-- Version Markdown de https://console.messagingme.app/developers/mcp, générée depuis la page (npm run doc:md). English: https://console.messagingme.app/developers/mcp.en.md -->

# Serveur MCP

Brancher un assistant (Claude, ou tout client compatible MCP) sur l’espace, sans intégration à développer.

<a id="api-ou-mcp"></a>

## API ou MCP ?

| En bref | API | MCP |
| --- | --- | --- |
| Qui agit | Votre code, à chaque événement de votre application | Un assistant (Claude, ChatGPT…), quand vous le lui demandez |
| Ce qu’on branche | Une clé d’API, dans votre serveur | Le plugin Claude Code, ou l’adresse du serveur MCP |
| Pour | Envoyer à chaque commande, inscription ou rendez-vous, et recevoir chaque message par un webhook signé | Mettre l’espace en service, régler l’agent IA, répondre, préparer une campagne, lire vos chiffres, en conversation |
| Commencer | [Démarrer avec l’API](https://console.messagingme.app/developers/api/quickstart.md) | [Serveur MCP](https://console.messagingme.app/developers/mcp.md) |

Les deux se complètent : Claude met l’espace en service et crée la clé de votre application, votre code envoie et reçoit.

<a id="plugin"></a>

## Chemin 1 : Claude Code, avec le plugin (recommandé)

Le plus simple dans Claude Code. Aucune clé à copier : tous les outils, et la mise en service pas à pas (numéro, agent IA, bulle, essai).

1. Installez le plugin, une commande après l’autre :

  _Commande 1_

  ```
  /plugin marketplace add https://github.com/messagingme/messagingme-plugin.git
  ```

  _Commande 2_

  ```
  /plugin install messagingme@messagingme
  ```
2. Autorisez : `/mcp`, choisissez `plugin:messagingme:messagingme`, puis `Authenticate`. Notre page d’autorisation s’ouvre ; un administrateur se connecte et choisit l’espace. Pas encore de compte ? L’espace se crée à ce moment-là.
3. Lancez la mise en service :

  _Puis, dans Claude Code_

  ```
  /messagingme:demarrer
  ```

Vérifier, sans rien changer : demandez « Où en est mon espace ? ». L’assistant lit l’état de l’espace (get_setup_state) et dit l’étape suivante.

<a id="oauth"></a>

## Chemin 2 : un autre client, par OAuth (ChatGPT, Cursor, VS Code, Lovable)

Sans clé à copier : l’autorisation OAuth. Les mêmes outils qu’avec le plugin, au nom de l’administrateur qui a autorisé ; la mise en service guidée est propre au plugin.

1. Ajoutez un serveur MCP distant (ou un connecteur) à cette adresse :

  _Adresse_

  ```
  https://api.messagingme.app/mcp
  ```
2. Choisissez l’authentification OAuth. Le client ouvre notre page d’autorisation, où un administrateur de l’espace se connecte et choisit l’espace.
3. Vérifier, sans rien changer : demandez « Où en est mon espace ? ». L’assistant lit l’état de l’espace (get_setup_state) et dit l’étape suivante.

- La page d’autorisation dit d’où vient le nom du client : vérifié pour Claude, publié par son domaine pour un client qui a une fiche d’identité (ChatGPT), non vérifié pour un client qui s’enregistre (Cursor, VS Code).
- Le client reçoit son code sur une adresse https, ou sur localhost, 127.0.0.1 et [::1] : un retour par un schéma d’application (cursor://) est refusé.

<a id="cle"></a>

## Chemin 3 : à la main, avec une clé d’API

Pour un client qui ne sait pas faire OAuth, ou un script.

1. Créez une clé d’API avec le droit `mcp:read`, et `mcp:write` pour agir. [Créer une clé](https://console.messagingme.app/developers/keys)
2. Remplacez VOTRE_CLE par cette clé, puis lancez :

  _Commande à copier_

  ```
  claude mcp add --transport http mba https://api.messagingme.app/mcp --header "Authorization: Bearer VOTRE_CLE"
  ```
3. Vérifier, sans rien changer : demandez « Où en est mon espace ? ». L’assistant lit l’état de l’espace (get_setup_state) et dit l’étape suivante.

> **Attention**
>
> Une clé n’ouvre pas les outils qui agissent au nom d’une personne, c’est-à-dire la plupart des écritures (modèles, webhooks, campagnes, agent IA, crédit, suppression de contacts) : la colonne « Droit » plus bas les marque « connexion OAuth requise ». Une clé en lecture seule ne voit pas ceux qui écrivent. Avec le plugin, n’ajoutez pas aussi cette commande : Claude Code garderait ce serveur-là, qui n’ouvre pas les outils de mise en service.

<a id="limites"></a>

## Ce qu’il ne fait pas

- **Pas d’envoi sans votre oui.** Il prépare une campagne ou un scénario pour une personne (en formule Pro), ou un modèle pour une personne (toutes les offres), et vous en montre le récapitulatif ; rien ne part que sur le clic d’un administrateur dans la console, sur la page dont il donne le lien.
- **Hors de la fenêtre de 24 h, seul un modèle approuvé part.** Un message libre est refusé, avec la raison ; un modèle approuvé se prépare par send_template_to_contact.
- **Numéro WhatsApp délié, rien ne part.** L’outil refuse, avec la raison, jusqu’à ce qu’un administrateur relie le numéro depuis l’Accueil.
- **Les automations ne se déclenchent pas.** Un tag posé par l’assistant classe le contact, sans réveiller les automations qui écoutent ce tag.
- **Activer un agent IA ne le fait pas répondre.** Créé et activé par l’assistant, il parle aux clients dans un scénario publié qui le contient, ou une fois choisi pour répondre au client (set_default_responder, mode « agent ») : il répond alors à tout message que personne ne tient, et l’agent de Meta, s’il est allumé, reste en veille.

<a id="acces"></a>

## Retirer l’accès, et si ça ne marche pas

- **Couper un assistant.** Une clé comme une connexion OAuth porte l’espace et les droits : révoquez l’une ou l’autre dans Developers > Clés d’API.
- **Un refus 401.** La clé est révoquée ou mal copiée ; avec OAuth, autorisez de nouveau (dans Claude Code : /mcp, puis Authenticate).
- **Connecté, mais aucun outil.** La clé n’a pas de droit MCP : donnez-lui `mcp:read`, et `mcp:write` pour agir.
- **Les outils de mise en service manquent dans Claude Code.** Un serveur ajouté à la main avec une clé masque celui du plugin : retirez-le (`claude mcp remove mba`, ou le nom que vous lui avez donné).
- **Le plugin ne se met pas à jour tout seul.** Dans Claude Code : /plugin, onglet Marketplaces, messagingme, « Update marketplace ».
- **Un outil refuse pour trop d’appels.** L’espace a atteint son nombre d’appels de l’heure ou du jour ; le refus dit quand ils reprennent. [Le détail](https://console.messagingme.app/developers/api/reference.md#debit).

<a id="par-formule"></a>

## Les outils, formule par formule

Un outil MCP est un geste que Claude Code, Codex ou ChatGPT fait pour vous. Un point d’API fait la même chose depuis votre code.

|  | Free | Solo | Pro | Business | Entreprise |
| --- | --- | --- | --- | --- | --- |
| Outils MCP | 148 | 253 | 253 | 318 | 348 |
| Mise en service et offre | 27 | 27 | 27 | 31 | 31 |
| Numéro WhatsApp | 12 | 12 | 12 | 12 | 12 |
| Agent IA | 23 | 42 | 42 | 42 | 42 |
| Connaissance de l’agent IA | 7 | 7 | 7 | 7 | 7 |
| Meta Business Agent | 0 | 0 | 0 | 41 | 41 |
| Conversations | 7 | 15 | 15 | 15 | 17 |
| Modèles | 8 | 8 | 8 | 8 | 8 |
| Contacts et campagnes | 30 | 65 | 65 | 65 | 65 |
| Bulle WhatsApp | 4 | 4 | 4 | 4 | 4 |
| Boutique Shopify | 13 | 13 | 13 | 13 | 13 |
| Klaviyo | 0 | 4 | 4 | 4 | 4 |
| HubSpot | 0 | 0 | 0 | 15 | 15 |
| Chaîne WhatsApp | 0 | 0 | 0 | 0 | 9 |
| Publicités | 0 | 0 | 0 | 0 | 12 |
| RCS | 0 | 0 | 0 | 0 | 7 |
| Boutique WooCommerce | 7 | 7 | 7 | 7 | 7 |
| Calendly | 0 | 1 | 1 | 1 | 1 |
| Google Sheets | 0 | 1 | 1 | 1 | 1 |
| Webhooks | 8 | 15 | 15 | 15 | 15 |
| E-mail | 0 | 8 | 8 | 8 | 8 |
| Formulaires WhatsApp | 0 | 8 | 8 | 8 | 8 |
| Automations | 0 | 4 | 4 | 4 | 4 |
| Statistiques | 2 | 12 | 12 | 17 | 17 |
| Points d’API | 34 | 38 | 38 | 38 | 40 |
| Contacts | 8 | 8 | 8 | 8 | 8 |
| Messages | 2 | 2 | 2 | 2 | 3 |
| Conversations | 5 | 5 | 5 | 5 | 5 |
| Envois | 4 | 4 | 4 | 4 | 4 |
| Modèles | 3 | 3 | 3 | 3 | 3 |
| Scénarios | 0 | 4 | 4 | 4 | 4 |
| Webhooks sortants | 10 | 10 | 10 | 10 | 10 |
| Catalogues | 2 | 2 | 2 | 2 | 3 |

<a id="outils"></a>

## Ce que l’assistant peut faire

Les outils marqués « connexion OAuth requise » agissent au nom d’une personne : une clé d’API ne les voit pas. Ils s’ouvrent quand l’assistant se connecte à l’espace avec l’accord d’un administrateur, qui signe ce qu’ils font.

### Mise en service et offre

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_setup_state | mcp:read | Où en est la mise en service de l’espace (numéro, agent IA, répondeur, bulle, crédit, offre, progression « Bien démarrer »), et l’étape suivante avec ses outils. À appeler en premier pour mettre un espace en service, ou reprendre. |
| get_plan | mcp:read | L’offre de l’espace, ses limites et ce qui en est consommé, avec le lien pour passer en formule Pro. Après un lien de paiement, attend que la formule soit ouverte et le dit. |
| get_message_budget | mcp:read | Le budget mensuel des messages WhatsApp (HT) d’un numéro payé par carte chez Meta : son montant, ce que le mois a consommé, ce qui reste ; au-delà, plus aucun message facturé par Meta ne part. |
| set_message_budget | mcp:write connexion OAuth requise | Poser, relever, baisser ou retirer le budget mensuel des messages WhatsApp, en administrateur ; il s’applique tout de suite. |
| subscribe_pro | mcp:write connexion OAuth requise | Ouvrir l’essai gratuit sans carte de la formule Pro (14 jours) ou Solo (7 jours) quand l’espace y a droit, sinon le paiement de la formule, au mois ou à l’année, montant hors taxe ; la personne paie elle-même sur la page de Stripe, et revient sur « Paiement reçu ». De la formule Solo à la formule Pro, la page de Stripe montre la différence à payer ; de Pro à Solo, un admin clique dans la console, sans rien payer. |
| take_credit_line | mcp:write connexion OAuth requise | Ouvrir le paiement de l’option ligne de crédit, facturée par numéro et par mois, avant de connecter le numéro ; la personne paie elle-même sur la page de Stripe, et revient sur « Paiement reçu ». |
| get_credit | mcp:read | Le solde du crédit IA et ses derniers mouvements ; avec les formules Pro et Business, l’état de la ligne de crédit et de son option. |
| buy_credit | mcp:write connexion OAuth requise | Ouvrir le paiement d’une recharge, montant hors taxe ; la personne paie elle-même sur la page de Stripe. |
| get_billing | mcp:read connexion OAuth requise | Les factures de l’espace lues chez Stripe, avec leur page et leur PDF, et le tarif réel de la formule Pro en cours. |
| change_plan_quantity | mcp:write connexion OAuth requise | Préparer un utilisateur, un pack de 1 000 contacts ou un numéro de la ligne de crédit en plus ou en moins ; rien ne change avant le clic d’un admin, qui débite la carte. |
| set_pro_cancellation | mcp:write connexion OAuth requise | Préparer la résiliation de la formule Pro à la fin de sa période, ou l’annuler ; rien ne change avant le clic d’un admin. |
| start_pro_now | mcp:write connexion OAuth requise | Préparer le démarrage de la formule Pro pendant l’essai ; au clic d’un admin, Stripe prélève tout de suite le premier paiement. |
| create_api_key | mcp:write connexion OAuth requise | Créer la clé d’API de votre application, montrée une seule fois : elle passe par la conversation, à ranger aussitôt dans le fichier .env. |
| list_api_keys | mcp:read connexion OAuth requise | Les clés d’API de l’espace : nom, droits, création, dernier usage, révocation, et l’application qui l’a créée. |
| revoke_api_key | mcp:write connexion OAuth requise | Préparer la révocation d’une clé d’API ; rien ne change avant le clic d’un admin, et une clé révoquée ne se rétablit pas. |
| list_authorized_apps | mcp:read connexion OAuth requise | Les applications autorisées dans l’espace, qui les a autorisées, leur dernier usage et ce qu’elles ont créé. |
| revoke_authorized_app | mcp:write connexion OAuth requise | Préparer la révocation d’une application autorisée et de ce qu’elle a créé ; rien ne change avant le clic d’un admin. |
| get_email_preferences | mcp:read connexion OAuth requise | Les préférences d’e-mails de la personne connectée : langue, e-mails d’information, alertes de conversation. |
| set_email_preferences | mcp:write connexion OAuth requise | Régler les préférences d’e-mails de la personne connectée, comme sa page Mon compte. |
| rename_workspace | mcp:write connexion OAuth requise | Renommer l’espace, comme la page Compte & équipe. |
| list_members | mcp:read | Les membres de l’espace, leur rôle et leur état, pour pouvoir leur confier un fil. |
| invite_member | mcp:write connexion OAuth requise | Préparer l’invitation d’un membre ; l’e-mail part au clic d’un admin, une invitation donne accès à l’espace. |
| rename_member | mcp:write connexion OAuth requise | Renommer un membre, comme la page Compte & équipe. |
| set_member_role | mcp:write connexion OAuth requise | Changer le rôle d’un membre ; nommer administrateur se prépare, et attend le clic d’un admin. |
| set_member_disabled | mcp:write connexion OAuth requise | Désactiver un compte, ou préparer sa réactivation, qui attend le clic d’un admin. |
| remove_member | mcp:write connexion OAuth requise | Préparer la suppression d’un compte ; rien ne change avant le clic d’un admin, et c’est irréversible. |
| list_groups | mcp:read connexion OAuth requise | Lister les groupes de l’Inbox, leur règle et leurs membres, comme la page Compte & équipe. |
| create_group | mcp:write connexion OAuth requise | Créer un groupe de l’Inbox, avec sa règle d’affectation. |
| update_group | mcp:write connexion OAuth requise | Renommer un groupe, changer sa règle ou poser ses membres et leurs poids. |
| delete_group | mcp:write connexion OAuth requise | Supprimer un groupe ; ses conversations reviennent dans les non affectées. |
| contact_support | mcp:write connexion OAuth requise | Écrire au Support de Messaging Me, avec le contexte de l’espace joint par le serveur. |

### Numéro WhatsApp

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| start_whatsapp_connection | mcp:write connexion OAuth requise | Donner le lien qui ouvre la connexion du numéro WhatsApp, sans passer par la console, valable une heure : numéro fourni ou apporté, ou celui de l’application WhatsApp Business, en gardant l’application (les messages qui partent par Messaging Me sont facturés par Meta). Un numéro fourni peut aussi aller dans l’application WhatsApp Business, gardée de la même façon. Sans compte Meta Business, la fenêtre de Meta le crée en chemin. |
| watch_whatsapp_connection | mcp:write connexion OAuth requise | Suivre la connexion du numéro jusqu’au bout : numéro attribué, code de vérification à lire à la personne, numéro connecté, ou relié en gardant l’application WhatsApp Business. |
| get_account_status | mcp:read connexion OAuth requise | L’état du compte WhatsApp, relu chez Meta : le nom affiché, la qualité, le palier d’envoi, la vérification d’entreprise, Marketing Messages. |
| request_number_code | mcp:write connexion OAuth requise | Faire envoyer par Meta le code de vérification du numéro, par appel ou par SMS. |
| activate_number | mcp:write connexion OAuth requise | Activer le numéro relié, avec son code de vérification. |
| get_number_subscription | mcp:read | L’abonnement du numéro fourni : son statut, la fin de la période payée et le numéro. |
| manage_number_subscription | mcp:write connexion OAuth requise | Ouvrir le portail de Stripe pour l’abonnement du numéro : carte, factures, résiliation. |
| resubscribe_number | mcp:write connexion OAuth requise | Renouveler l’abonnement du numéro quand il est impayé ou terminé : le portail de Stripe, ou un nouveau paiement qui rend le même numéro. |
| return_number_at_plan_end | mcp:write connexion OAuth requise | Choisir de rendre le numéro fourni à la fin de la formule Pro, ou de le garder, facturé au mois sur la même carte. |
| get_disconnection_impact | mcp:read connexion OAuth requise | Ce que la déconnexion du numéro couperait, comme la confirmation de l’Accueil le montre. |
| set_number_link | mcp:write connexion OAuth requise | Préparer le déliement du numéro, ou son retour ; rien ne change avant le clic d’un admin. |
| disconnect_number | mcp:write connexion OAuth requise | Préparer la déconnexion du numéro ; rien ne change avant le clic d’un admin, et elle ne se rattrape pas. |

### Agent IA

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| list_agents | mcp:read | Les agents IA, leur statut, et ce qui manque encore avant de pouvoir les activer. |
| get_agent | mcp:read | Un agent IA : sa fiche, son modèle, ses limites, sa connaissance, ce qui lui manque, les modèles proposés avec leur prix et ses outils ; un outil en entier, avec ce que le modèle en voit. |
| create_agent | mcp:write connexion OAuth requise | Créer un agent IA en brouillon. Le premier agent d’un espace demande un peu de crédit. |
| update_agent | mcp:write connexion OAuth requise | Modifier un agent IA (son libellé, le nom qu’il se donne face au contact, objectif, ton, transferts, règles d’arrêt) et son modèle, journalisé au nom de la personne. |
| set_agent_limits | mcp:write connexion OAuth requise | Régler les limites d’une conversation d’un agent IA (réponses, actions, crédit dépensé, inactivité) et resserrer ce qu’il fait pour un contact inconnu, journalisé au nom de la personne. |
| set_agent_tools | mcp:write connexion OAuth requise | Ajouter et activer les quatre outils sûrs d’un agent IA (terminer, chercher, lire le contact, passer la main). |
| set_agent_action | mcp:write connexion OAuth requise | Créer ou modifier une action d’un agent IA : ce qu’il recueille et envoie à votre application (webhook agent.action) quand le client fait une demande, une fois par jour et par contact. |
| delete_agent_action | mcp:write connexion OAuth requise | Supprimer une action d’un agent IA. |
| test_agent | mcp:write connexion OAuth requise | Essayer un agent IA sur une conversation fictive. Chaque essai est débité du crédit. |
| activate_agent | mcp:write connexion OAuth requise | Activer un agent IA complet, ou le désactiver. Il répond dans un scénario publié, ou s’il est choisi pour répondre au client. |
| set_default_responder | mcp:write connexion OAuth requise | Choisir qui répond au client (à un nouveau contact, et à tout message que personne ne tient) : l’agent de Meta, un agent IA actif, un scénario publié, l’équipe, ou votre application (une adresse de webhooks sortants). Un robot (l’agent de Meta, un agent IA, un scénario) se fait au clic d’un admin ; l’équipe et votre application, tout de suite. Hors du mode agent de Meta, celui-ci reste en veille. |
| set_transfer_mode | mcp:write connexion OAuth requise | Régler ce que les agents IA promettent de la disponibilité de l’équipe quand ils passent la main. |
| set_business_hours | mcp:write connexion OAuth requise | Régler les heures d’ouverture de l’espace et son fuseau : celles que les agents IA annoncent hors des heures. |
| get_business_hours | mcp:read | Lire les heures d’ouverture de l’espace et son fuseau. |
| list_agent_tool_library | mcp:read | La bibliothèque d’outils de l’espace, ou ce qu’on peut encore donner à un agent IA. |
| add_agent_tool | mcp:write connexion OAuth requise | Poser sur un agent IA un outil à cible, inactif : étiquette, information, étapes enchaînées, qualification et, à partir de la formule Pro, un bloc ou un scénario, dont l’autonomie se coche dans la console. |
| update_agent_tool | mcp:write connexion OAuth requise | Rattacher, activer, désactiver ou modifier un outil d’un agent IA (mots, gestes, cible), ou lui retirer son autonomie ; seul ce qui est donné change. |
| list_agent_tests | mcp:read | Les derniers essais gardés d’un agent IA : la conversation, la réponse, les outils appelés, le coût. |
| get_settings_history | mcp:read | Qui a changé quoi dans les réglages d’un agent IA, ou de l’agent de Meta (Business et Entreprise). |
| get_ai_disclosure | mcp:read | À quelle fréquence les agents IA disent qu’ils sont une IA, et ce que chacun en dit. |
| set_ai_disclosure | mcp:write connexion OAuth requise | Régler à quelle fréquence les agents IA disent qu’ils sont une IA. |
| get_agent_usage | mcp:read | Ce qu’un agent IA a consommé sur 30 jours : conversations, coût, messages. |
| delete_agent | mcp:write connexion OAuth requise | Préparer la suppression d’un agent IA ; rien ne part avant le clic d’un admin, et rien ne la rattrape. |
| list_connector_systems | mcp:read connexion OAuth requise | Les systèmes que vos agents IA appellent (CRM, ERP, outil de réservation) : adresse, mode d’authentification, statut. |
| create_connector_system | mcp:write connexion OAuth requise | Déclarer un système que vos agents IA appelleront ; sa clé se colle dans la console, jamais dans Claude. |
| update_connector_system | mcp:write connexion OAuth requise | Modifier, activer ou désactiver un système connecté ; seul ce qui est donné change. |
| delete_connector_system | mcp:write connexion OAuth requise | Supprimer un système connecté, avec sa clé ; refusé tant que des outils actifs en dépendent. |
| test_connector_system | mcp:write connexion OAuth requise | Éprouver un système connecté : un appel réel, et s’il répond. |
| list_connector_calls | mcp:read connexion OAuth requise | Les appels enregistrés sur vos systèmes connectés : méthode, chemin, données envoyées, champs lus. |
| create_connector_call | mcp:write connexion OAuth requise | Enregistrer un appel vers un système connecté, vérifié à l’enregistrement. |
| update_connector_call | mcp:write connexion OAuth requise | Modifier un appel enregistré ; seul ce qui est donné change. |
| delete_connector_call | mcp:write connexion OAuth requise | Supprimer un appel enregistré ; refusé tant qu’un agent ou un scénario s’en sert. |
| test_connector_call | mcp:write connexion OAuth requise | Essayer un appel qui lit, pour de vrai, et voir ce que le système répond. |
| attach_connector_call | mcp:write connexion OAuth requise | Donner un appel à un agent IA comme outil, inactif, avec ce qu’il enverra. |
| list_mcp_servers | mcp:read connexion OAuth requise | Les serveurs MCP que vos agents IA peuvent appeler : adresse, mode d’authentification, statut. |
| create_mcp_server | mcp:write connexion OAuth requise | Déclarer un serveur MCP sans clé ; un serveur à clé se déclare dans la console, jamais dans Claude. |
| delete_mcp_server | mcp:write connexion OAuth requise | Supprimer un serveur MCP et ses outils importés ; refusé tant qu’un agent en a un actif. |
| list_mcp_server_tools | mcp:read connexion OAuth requise | Les outils importés d’un serveur MCP : leurs paramètres, leur risque, les agents qui les ont. |
| preview_mcp_import | mcp:write connexion OAuth requise | Voir ce que l’import d’un serveur MCP ajoutera, changera ou retirera, sans rien écrire. |
| import_mcp_tools | mcp:write connexion OAuth requise | Importer les outils d’un serveur MCP ; aucun ne sert un agent avant d’y être activé. |
| update_mcp_tool | mcp:write connexion OAuth requise | Régler un outil importé : ses paramètres, son risque (qui ne fait que monter), quand ne pas l’appeler. |
| set_mcp_tool_proposed | mcp:write connexion OAuth requise | Proposer un outil importé à vos agents IA, ou le leur retirer. |

### Connaissance de l’agent IA

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| list_knowledge | mcp:read | Les fiches de connaissance d’un agent IA, avec leur provenance. |
| add_knowledge | mcp:write connexion OAuth requise | Ajouter des fiches de connaissance écrites, 50 au plus par appel. |
| update_knowledge | mcp:write connexion OAuth requise | Modifier le titre ou le corps d’une fiche de connaissance ; seul ce qui est donné change. |
| delete_knowledge | mcp:write connexion OAuth requise | Supprimer des fiches de connaissance ; leur contenu reste dans l’historique. |
| preview_site | mcp:read connexion OAuth requise | Lire un site depuis le serveur et voir ce qu’un import en ferait, sans rien écrire. |
| import_site | mcp:write connexion OAuth requise | Importer les pages d’un site en connaissance ; une page relue remplace ses fiches. |
| import_document_text | mcp:write connexion OAuth requise | Importer le texte d’un document sous son nom, rangé comme un document déposé. |

### Meta Business Agent

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_meta_agent | mcp:read | L’agent de Meta du numéro : ouvert par Meta, configuré, allumé, ses réglages et ce qui reste à faire. |
| get_meta_agent_business_info | mcp:read | La fiche d’activité dont l’agent de Meta tire ses réponses. |
| update_meta_agent_business_info | mcp:write connexion OAuth requise | Modifier la fiche d’activité de l’agent de Meta, champ par champ. |
| list_meta_agent_faq | mcp:read | La FAQ de l’agent de Meta, et le nombre de ses entrées. |
| add_meta_agent_faq | mcp:write connexion OAuth requise | Ajouter une question et sa réponse à la FAQ de l’agent de Meta. |
| update_meta_agent_faq | mcp:write connexion OAuth requise | Remplacer une question et sa réponse de la FAQ de l’agent de Meta. |
| delete_meta_agent_faq | mcp:write connexion OAuth requise | Supprimer une entrée de la FAQ de l’agent de Meta ; l’historique la garde. |
| preview_meta_agent_faq_import | mcp:read connexion OAuth requise | Voir ce qu’un import de FAQ créerait et changerait, sans rien écrire. |
| import_meta_agent_faq | mcp:write connexion OAuth requise | Importer une FAQ dans l’agent de Meta : une liste, un CSV ou une page. |
| list_meta_agent_skills | mcp:read | Les compétences de l’agent de Meta, et leur état de relecture chez Meta. |
| add_meta_agent_skill | mcp:write connexion OAuth requise | Ajouter une compétence à l’agent de Meta : quand l’appliquer, et quoi faire. |
| update_meta_agent_skill | mcp:write connexion OAuth requise | Remplacer une compétence de l’agent de Meta. |
| delete_meta_agent_skill | mcp:write connexion OAuth requise | Supprimer une compétence de l’agent de Meta ; l’historique la garde. |
| test_meta_agent | mcp:write connexion OAuth requise | Essayer l’agent de Meta dans le bac à sable de Meta, sans destinataire réel. |
| list_meta_agent_tests | mcp:read | Les derniers essais de l’agent de Meta. |
| list_meta_agent_interactive_messages | mcp:read | Les messages interactifs de l’agent de Meta : boutons, liste, lien, formulaire, carrousel. |
| create_meta_agent_interactive_message | mcp:write connexion OAuth requise | Créer un message interactif de l’agent de Meta, et dire quand il l’envoie. |
| update_meta_agent_interactive_message | mcp:write connexion OAuth requise | Modifier un message interactif de l’agent de Meta, ou l’éteindre. |
| delete_meta_agent_interactive_message | mcp:write connexion OAuth requise | Supprimer un message interactif de l’agent de Meta ; l’historique le garde. |
| list_meta_agent_websites | mcp:read | Les sites que Meta lit pour l’agent de Meta, et où il en est. |
| add_meta_agent_website | mcp:write connexion OAuth requise | Ajouter un site à la connaissance de l’agent de Meta. |
| delete_meta_agent_website | mcp:write connexion OAuth requise | Retirer un site de la connaissance de l’agent de Meta. |
| list_meta_agent_files | mcp:read | Les documents de la connaissance de l’agent de Meta. |
| add_meta_agent_file | mcp:write connexion OAuth requise | Déposer un document dans la connaissance de l’agent de Meta, depuis son adresse. |
| delete_meta_agent_file | mcp:write connexion OAuth requise | Retirer un document de la connaissance de l’agent de Meta. |
| update_meta_agent_settings | mcp:write connexion OAuth requise | Régler l’agent de Meta : phrases interdites, relance, message du passage à l’équipe. |
| set_meta_agent_active | mcp:write connexion OAuth requise | Allumer ou éteindre l’agent de Meta ; allumé quand l’équipe répond, il devient le répondeur, au clic d’un admin. |
| get_meta_agent_budget | mcp:read | Le plafond de l’agent de Meta : en jetons, la dépense ; en réponses, chaque conversation. |
| set_meta_agent_budget | mcp:write connexion OAuth requise | Poser ou retirer le plafond de l’agent de Meta, en jetons (la dépense) ou en réponses (par conversation). |
| get_meta_agent_stats | mcp:read | Le tableau de l’agent de Meta sur 30 jours : conversations, outils, messages. |
| list_meta_agent_tools | mcp:read | Les outils de l’agent de Meta, comme l’onglet Outils : tag, champ, bloc, scénario, connecteur, MCP. |
| list_meta_agent_tool_blocks | mcp:read | Les blocs d’un scénario publié qu’un outil de l’agent de Meta peut envoyer. |
| list_meta_agent_mcp_tools | mcp:read | Les outils MCP de l’espace qu’on peut donner à l’agent de Meta. |
| add_meta_agent_mcp_tool | mcp:write connexion OAuth requise | Donner un outil MCP de l’espace à l’agent de Meta. |
| add_meta_agent_tool | mcp:write connexion OAuth requise | Créer un outil de l’agent de Meta : poser un tag, remplir un champ, envoyer un bloc, lancer un scénario, appeler une API. |
| update_meta_agent_tool | mcp:write connexion OAuth requise | Corriger un outil de l’agent de Meta : ses mots ou sa cible. |
| delete_meta_agent_tool | mcp:write connexion OAuth requise | Retirer un outil de l’agent de Meta. |
| reactivate_meta_agent_tool | mcp:write connexion OAuth requise | Rallumer un outil de l’agent de Meta éteint au départ de son auteur. |
| set_meta_agent_hand_off_mode | mcp:write connexion OAuth requise | Quand l’agent de Meta passe la main à l’équipe : toujours, jamais ou aux heures d’ouverture. |
| get_meta_agent_publication | mcp:read | Ce que l’envoi des outils de l’agent de Meta changerait chez Meta, sans rien écrire. |
| publish_meta_agent_tools | mcp:write connexion OAuth requise | Préparer l’envoi chez Meta des outils de l’agent de Meta : il part au clic d’un administrateur. |

### Conversations

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| list_conversations | mcp:read | Les conversations, la plus active en premier, sur une période si besoin, par dossier (urgentes, signalées, traitées, en attente, archivées), par membre, par groupe ou par recherche, avec le contact de chacune. |
| get_conversation | mcp:read | Le détail d’un fil, à qui ou à quel groupe il est confié, et surtout si la fenêtre de 24 h est ouverte. |
| get_messages | mcp:read | Les 50 derniers messages d’un fil, du plus ancien au plus récent, et before pour remonter plus loin, e-mails de la conversation compris ; les messages reçus traduits dans l’une des langues de la console si on le demande, sur le crédit IA. |
| wait_for_messages | mcp:read | Attendre le prochain message d’un client, 25 secondes au plus, et recevoir les nouveaux messages reçus avec leur conversation, sans relire la liste en boucle ; le repère rendu se repasse tel quel, rien n’est perdu ni répété. |
| reply_in_open_window | mcp:write | Répondre, uniquement si la fenêtre de 24 h est ouverte ; sur un numéro relié par QR code, hors de la fenêtre, la réponse à un client qui a écrit part en file ; ce numéro n’écrit jamais en premier. |
| send_message | mcp:write | Envoyer dans la fenêtre de 24 h une image, un document, un lieu, des boutons, une liste ou un bouton lien, au format de Meta ; un fichier de la médiathèque se donne par son adresse. |
| control_conversation | mcp:write | Prendre la main sur un fil, ou la rendre au répondeur automatique, qui répondra au message suivant. |
| tag_conversation | mcp:write | Poser des tags sur le contact d’un fil. |
| assign_conversation | mcp:write | Confier un fil à un membre ou à un groupe, ou le libérer. |
| update_conversation | mcp:write | Archiver, signaler, marquer urgente, traitée, en attente ou lue une conversation, comme ses boutons. |
| transcribe_message | mcp:write connexion OAuth requise | Transcrire le vocal d’un message, et le traduire si besoin ; payé sur le crédit IA, une seule fois. |
| get_message_media | mcp:read | Voir la photo qu’un contact a envoyée ; un autre fichier s’ouvre dans la console. |
| get_inbox_settings | mcp:read | Qui peut prendre une conversation du pot commun, le délai avant que l’automatique reprenne la main, qui peut réaffecter, et ce que voit chaque rôle. |
| update_inbox_settings | mcp:write connexion OAuth requise | Régler qui peut prendre une conversation, le délai de reprise, qui peut réaffecter et ce que voit chaque rôle ; seul ce qui est donné change. |
| erase_conversation_messages | mcp:write connexion OAuth requise | Préparer l’effacement des messages d’une conversation ; rien ne part avant le clic d’un admin, et rien ne les rattrape. |
| get_conversation_insights | mcp:read | Ce que l’analyse a compris des conversations : sentiment, intentions, résolution, sujets, la satisfaction et l’urgence par maille, et le damier satisfaction x urgence. |
| list_analyzed_conversations | mcp:read | Les conversations analysées de la période, une par une : sentiment, intention, sujet, résumé et action suggérée, filtrables. |

### Modèles

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| list_templates | mcp:read | Les modèles WhatsApp de l’espace, avec leur langue, leur catégorie et leur statut chez Meta. |
| get_template_status | mcp:read | Le statut d’un modèle chez Meta, langue par langue, avec le motif d’un refus et la durée de validité de chaque langue. |
| create_template | mcp:write connexion OAuth requise | Créer un modèle au format de Meta, sa durée de validité comprise, et le soumettre à sa validation ; une image d’en-tête se donne par son adresse, et un en-tête Document peut attendre le PDF de chaque destinataire, donné à l’envoi ou lu sur sa fiche. |
| update_template | mcp:write connexion OAuth requise | Corriger une langue d’un modèle, au format de Meta, sa durée de validité comprise, qui repart en validation ; un en-tête média ne se corrige pas. |
| set_template_per_recipient_document | mcp:write connexion OAuth requise | Marquer un modèle à en-tête Document « un document par destinataire », ou retirer la marque : marqué, son fichier d’exemple ne part plus, chaque envoi porte le PDF de son destinataire. |
| delete_template | mcp:write connexion OAuth requise | Supprimer un modèle, toutes ses langues ; refusé tant qu’une campagne active l’utilise. |
| send_template_to_contact | mcp:write connexion OAuth requise | Préparer l’envoi d’un modèle approuvé à une personne, même hors de la fenêtre de 24 h : il part sur le clic d’un administrateur dans la console, une fois, avec les règles des envois (STOP, modèles du mois) ; l’accord de la personne est déclaré par le client, et un en-tête Document peut porter le PDF propre à cette personne. |
| get_message_status | mcp:read | Le statut de livraison d’un message envoyé : envoyé, distribué, lu ou en échec, avec le motif de Meta. |

### Contacts et campagnes

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| search_contacts | mcp:read | Chercher un contact par nom ou par numéro, avec sa dernière analyse. |
| get_contact | mcp:read | La fiche d’un contact à partir de son numéro ou de son identifiant : sa dernière analyse et son résumé, le lien de sa conversation dans l’Inbox, son risque, sa joignabilité WhatsApp et son BSUID. |
| create_contact | mcp:write connexion OAuth requise | Ajouter un contact à la main : numéro, nom, champs, étiquettes, et son accord, toujours dit (oui ou non). |
| update_contact | mcp:write connexion OAuth requise | Modifier une fiche : son nom, ou vider des champs ; sans toucher à ses étiquettes ni à son consentement. |
| preview_contacts_import | mcp:read | Lire un fichier CSV de contacts sans rien écrire : ses colonnes, des exemples, la correspondance proposée et les places de l’offre. |
| import_contacts | mcp:write connexion OAuth requise | Importer un fichier CSV de contacts : les fiches créées ou mises à jour, l’accord toujours dit (oui ou non), un STOP reste un STOP. |
| get_contact_history | mcp:read | L’historique d’une fiche : les envois reçus et les conversations tenues. |
| get_contact_report | mcp:read | Le bilan d’une fiche : ce que ses envois ont coûté chez Meta, et jusqu’où ses parcours sont allés. |
| export_contact_history | mcp:read connexion OAuth requise | Exporter tous les envois d’une fiche pour une demande d’accès RGPD ; l’export est tracé au journal à votre nom. |
| list_unsubscribed_contacts | mcp:read | Les contacts qui ont demandé à ne plus être contactés, du plus récent au plus ancien, avec la date et la source du refus. |
| list_possible_refusals | mcp:read | Les messages des 30 derniers jours qui ressemblent à une demande d’arrêt sans être un STOP net, à relire : personne n’est désabonné. |
| list_blocked_contacts | mcp:read | Les contacts bloqués, du plus récemment bloqué au plus ancien. |
| get_optout_push | mcp:read connexion OAuth requise | L’appel de connecteur prévenu à chaque désabonnement, et ceux que l’espace peut choisir. |
| set_optout_push | mcp:write connexion OAuth requise | Choisir l’appel prévenu à chaque désabonnement, ou n’en prévenir aucun : un administrateur clique pour l’accepter. |
| set_contacts_consent | mcp:write connexion OAuth requise | Préparer le passage en opt-in ou en opt-out des contacts d’une cible, 1 000 au plus : un administrateur clique pour l’accepter ; un STOP ne se lève jamais ainsi. |
| block_contact | mcp:write connexion OAuth requise | Bloquer ou débloquer un contact : plus rien ne lui part, ses messages restent enregistrés. |
| prepare_contacts_deletion | mcp:write connexion OAuth requise | Montrer ce qu’une suppression de contacts emporterait, sans rien effacer (étiquettes, consentement, une liste, les N plus anciens, 1 000 au plus) : leur nombre et 10 fiches au plus. |
| delete_contacts | mcp:write connexion OAuth requise | Supprimer la sélection, sur l’accord de la personne : fiches, conversations et messages effacés, comme dans la console. Définitif. |
| find_contacts | mcp:read | Les contacts d’une cible, comme les filtres de la liste des contacts, ou d’un segment enregistré : étiquettes à viser ou à exclure, consentement, numéro, nom, risque, champs de la fiche, activité, pays et, avec une boutique Shopify branchée, commandes (nombre, dépense, dernière commande) et, en Entreprise, la dernière analyse. Le total, et 100 contacts au plus par page. |
| tag_contacts | mcp:write connexion OAuth requise | Poser ou retirer des étiquettes sur les contacts d’une cible (les critères de find_contacts) ou d’une liste de conversations : l’étiquette fige les contacts du moment, là où un segment enregistré garde des critères. Par l’action en masse de la console, sans déclencher d’automation. |
| list_saved_segments | mcp:read | Les segments enregistrés de l’espace, ceux de la liste des contacts : leur nom, leurs critères, et s’ils sont encore lisibles. |
| create_saved_segment | mcp:write connexion OAuth requise | Enregistrer les critères d’une cible sous un nom, comme « Enregistrer comme segment » : appliqué plus tard, le segment retrouve aussi les nouveaux contacts qui y répondent. |
| update_saved_segment | mcp:write connexion OAuth requise | Renommer un segment enregistré, ou remplacer ses critères. |
| delete_saved_segment | mcp:write connexion OAuth requise | Supprimer un segment enregistré pour toute l’équipe ; aucun contact n’est touché. |
| create_tag | mcp:write connexion OAuth requise | Déclarer une étiquette sans la poser : l’API publique l’accepte alors sur une fiche, et une cible peut l’exclure. |
| list_tags | mcp:read | Les étiquettes de l’espace, avec le nombre de contacts qui portent chacune. |
| rename_tag | mcp:write connexion OAuth requise | Renommer une étiquette sur toutes les fiches ; un nom déjà pris fusionne les deux étiquettes. |
| delete_tag | mcp:write connexion OAuth requise | Retirer une étiquette de toutes les fiches, sans retour en arrière. |
| list_fields | mcp:read | Les champs personnalisés des contacts : clé, libellé, type. Une variable de modèle peut en venir. |
| create_field | mcp:write connexion OAuth requise | Créer un champ personnalisé, comme dans la console : sa clé vient du libellé. |
| update_field | mcp:write connexion OAuth requise | Modifier le libellé ou le type d’un champ : sa clé ne change pas. |
| delete_field | mcp:write connexion OAuth requise | Supprimer un champ : les valeurs déjà écrites restent dans les fiches, cachées. |
| get_field_usage | mcp:read | Combien de fiches ont chaque champ rempli, sur le total : avant de modifier ou de supprimer un champ. |
| set_contact_field | mcp:write connexion OAuth requise | Remplir un champ sur les contacts d’une cible (les critères de find_contacts) ou d’une liste de conversations, comme l’action en masse de la console, sans déclencher d’automation. |
| prepare_campaign | mcp:write connexion OAuth requise | Préparer une campagne de modèle sans rien envoyer, pour une cible (les critères de find_contacts) : un brouillon visible dans la console, un récapitulatif (ciblés, partants, écartés et pourquoi, cinq noms, le volume facturable) et le lien du bouton qu’un administrateur clique pour envoyer ; ou une campagne de scénario, chaque contact démarrant sa version en ligne, dont la page du bouton dit l’ouverture et chaque envoi du parcours. |
| launch_campaign | mcp:write connexion OAuth requise | Ce que le clic d’un administrateur a fait d’une campagne préparée : partie, programmée à sa date ou reprise ; rien ne part sans ce clic dans la console. Reprend un envoi coupé sans rien renvoyer. |
| control_campaign | mcp:write connexion OAuth requise | Mettre en pause une campagne qui envoie, déprogrammer une campagne programmée, arrêter pour de bon une campagne au fil de l’eau, ou préparer la reprise d’une campagne en pause (un récapitulatif et le lien du bouton qui la reprend). |
| list_campaigns | mcp:read | Les campagnes de l’espace et leur statut, ou celles de l’archive. |
| get_campaign | mcp:read | Une campagne : sa chaîne, ses variables, ses destinataires en échec et ceux qui se renvoient. |
| list_campaign_failures | mcp:read | Tous les destinataires en échec d’une campagne, page par page, et ceux qui se renvoient. |
| archive_campaign | mcp:write connexion OAuth requise | Archiver une campagne, ou la sortir de l’archive ; rien ne part ni ne s’arrête. |
| delete_campaign | mcp:write connexion OAuth requise | Supprimer une campagne qui n’a rien envoyé ; une campagne partie s’archive. |
| retry_campaign_recipient | mcp:write connexion OAuth requise | Préparer le renvoi d’une campagne à un destinataire en échec, une fois sa fiche corrigée ; rien ne part avant le clic d’un admin. |
| list_scenarios | mcp:read | Les scénarios, et lesquels sont publiés : un widget ne démarre qu’un scénario publié. Si on le demande, aussi ceux que lancent les automations, chacun avec son rayon. |
| get_scenario | mcp:read | N’importe quel scénario : sa recette, avec l’empreinte qui garde son remplacement, et son brouillon s’il en a un ; ce qu’une recette ne dit pas, en lecture seule, bloc par bloc ; et ce qui le lance. |
| simulate_scenario | mcp:read | Jouer un scénario pour un contact fictif, sans rien envoyer ni écrire : les blocs passés, la branche prise par chaque réponse, les effets prévus et la fin. |
| get_scenario_test_link | mcp:read connexion OAuth requise | Le lien de test d’un scénario : un lien WhatsApp vers votre numéro, le mot de test déjà écrit, pour essayer le brouillon depuis votre téléphone. |
| get_contact_journey | mcp:read | Où en est un contact dans un scénario : ses parcours, les blocs passés et leurs dates, les erreurs de son numéro. |
| list_delivery_errors | mcp:read | Le journal des erreurs de livraison : ce que Meta a répondu quand un message n’est pas parti ou pas arrivé. |
| list_system_errors | mcp:read | Le journal des erreurs du système : les appels vers vos systèmes qui n’ont pas abouti. |
| create_scenario | mcp:write connexion OAuth requise | Créer un scénario par sa recette (template et boutons, lien compris, messages à réponses rapides et fichier, questions et actions, attentes, formulaires WhatsApp, valeurs tirées d’un champ JSON, e-mails, appels API, fonctions JS, conditions, agent IA et ses sorties, équipe), publié aussitôt, ou en brouillon qu’un administrateur met en ligne d’un clic. |
| update_scenario | mcp:write connexion OAuth requise | Remplacer un scénario, publié aussitôt s’il vient de l’API ou de Claude, ou en brouillon, console comprise, si personne ne l’a changé entre-temps. |
| rename_scenario | mcp:write connexion OAuth requise | Renommer un scénario, celui de la console compris, tout de suite : seul son nom change (une application qui l’envoyait par son nom doit passer au nouveau, ou à son code). |
| delete_scenario | mcp:write connexion OAuth requise | Supprimer un scénario si plus rien ne l’utilise : aussitôt s’il a été créé par l’API ou par Claude, au clic d’un administrateur s’il a été fait dans la console ou s’il est une copie, après avoir lu ce que la suppression coupe. |
| send_scenario_to_contact | mcp:write connexion OAuth requise | Préparer le départ d’un scénario publié vers une personne, même hors de la fenêtre de 24 h, par son template d’ouverture : il part sur le clic d’un administrateur dans la console, une fois, avec les règles des envois (STOP, modèles du mois) ; l’accord de la personne est déclaré par le client. |
| list_scenario_versions | mcp:read | Les versions publiées d’un scénario, la plus récente d’abord, et celle qui est en ligne. |
| duplicate_scenario | mcp:write connexion OAuth requise | Dupliquer un scénario : la copie naît en brouillon. |
| test_js_function | mcp:read connexion OAuth requise | Éprouver une Fonction JS sur une valeur d’essai, dans le bac à sable du scénario. |
| get_scenario_templates | mcp:read | L’état chez Meta des modèles écrits depuis un bloc de l’éditeur que nomme un scénario, et sa publication programmée. |
| cancel_scheduled_publication | mcp:write connexion OAuth requise | Annuler la publication programmée d’un scénario. |
| list_media | mcp:read | La médiathèque : chaque fichier, son adresse pour l’envoyer dans une conversation, et le stockage utilisé. |
| add_media | mcp:write connexion OAuth requise | Ajouter un fichier à la médiathèque par son adresse publique, avec les contrôles de l’écran. |
| delete_media | mcp:write connexion OAuth requise | Supprimer un fichier de la médiathèque qui ne sert plus. |
| propose_go_live | mcp:write connexion OAuth requise | Préparer une mise en ligne (publier un brouillon, restaurer une version, brancher le répondeur) : rend le lien de la page où un administrateur l’accepte d’un clic ; rien n’est fait avant ce clic. |
| get_go_live | mcp:read | Où en est une mise en ligne, ou le bouton d’un envoi préparé : en attente du clic, faite ou arrêtée, et le résultat de chaque action (l’identifiant d’un envoi parti). |

### Bulle WhatsApp

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| list_widgets | mcp:read | Les widgets WhatsApp de l’espace, avec la balise à coller sur le site. |
| create_widget | mcp:write | Créer un widget WhatsApp, avec les contrôles de l’écran, et recevoir sa balise. |
| update_widget | mcp:write | Modifier un widget ; sa balise ne change jamais. |
| delete_widget | mcp:write connexion OAuth requise | Préparer la suppression d’un widget, au clic d’un administrateur : sa balise devient inerte. |

### Boutique Shopify

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| connect_shopify | mcp:write connexion OAuth requise | Brancher la boutique Shopify du marchand avec l’app que la skill shopify a créée dans son organisation ; la connexion est vérifiée chez Shopify avant de garder le secret, chiffré. |
| set_shopify_message | mcp:write connexion OAuth requise | Régler le premier message de l’automation d’un événement Shopify (commande payée ou expédiée, panier abandonné), ou l’éteindre : un modèle approuvé, avec les données Shopify, par les règles des envois (STOP, modèles du mois, limite de contacts) ; la suite du scénario se règle dans la console. La fiche du client devient consentante, sous la responsabilité du marchand. Un numéro relié par QR code ne peut pas les envoyer : il n’écrit jamais en premier. |
| get_shopify_state | mcp:read connexion OAuth requise | La boutique Shopify branchée : son état, sa pause, ses automations (allumées ou non, leur premier modèle et son état chez Meta, leur nombre d’étapes), le dernier événement reçu, les issues des 30 derniers jours, les paniers des 7 derniers, et les étiquettes Shopify lues avec l’état de leur synchronisation. |
| preview_shopify_customers | mcp:read connexion OAuth requise | Compter, sans rien écrire, les clients Shopify abonnés au marketing (e-mail ou SMS) qui ont un téléphone : déjà dans l’espace, nouveaux, places libres de l’offre, importables. |
| import_shopify_customers | mcp:write connexion OAuth requise | Importer les clients Shopify abonnés que le marchand a choisis, les plus récents d’abord : des fiches étiquetées Shopify, consentantes par la déclaration du client, dans la limite de l’offre. |
| preview_shopify_order_history | mcp:read connexion OAuth requise | Compter, sans rien écrire, les commandes payées de la boutique Shopify (60 jours, ou 24 mois en formule Pro si l’app a le droit read_all_orders) : déjà connues, à rattacher, fiches d’acheteurs à créer dans les places de l’offre, sans fiche ou sans numéro, jamais payées. |
| import_shopify_order_history | mcp:write connexion OAuth requise | Rattraper les commandes payées (60 jours, ou 24 mois en formule Pro si l’app a le droit read_all_orders) : chacune rejoint la fiche de son numéro, ou celle créée pour son acheteur, consentante sur la foi de l’attestation du marchand, avec son montant et ses produits ; aucun message envoyé. |
| get_shopify_order_history | mcp:read connexion OAuth requise | L’état du dernier rattrapage des commandes : en cours, terminé ou arrêté, et ses comptes (lues, rattachées, fiches créées, hors limite de l’offre, déjà connues, sans fiche, sans numéro). |
| sync_shopify_customer_tags | mcp:write connexion OAuth requise | Allumer et lancer, ou éteindre, la synchronisation des étiquettes que le marchand pose sur ses clients dans Shopify : une liste à part, jamais mêlée aux étiquettes Messaging Me ; aucune fiche créée. Relue chaque jour en Pro, à la demande au plus une fois par 24 h en Free. |
| disconnect_shopify | mcp:write connexion OAuth requise | Couper la boutique Shopify : plus aucun message ne part, les demandes RGPD de la boutique restent traitées. |
| resume_shopify_store | mcp:write connexion OAuth requise | Reprendre une boutique Shopify en pause : ses automations allumées envoient de nouveau. |
| withdraw_shopify_consent | mcp:write connexion OAuth requise | Retirer l’attestation du consentement des clients Shopify : les automations allumées s’éteignent. |
| get_shopify_purchases | mcp:read connexion OAuth requise | Les achats Shopify d’une fiche : ses commandes, ses paniers, ce que WhatsApp a rapporté. |

### Klaviyo

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_klaviyo_state | mcp:read connexion OAuth requise | L’état de Klaviyo : branché ou non, la clé refusée, l’attestation du consentement, la dernière synchronisation et les segments du compte. |
| connect_klaviyo | mcp:write connexion OAuth requise | Brancher Klaviyo avec une clé privée, essayée avant d’être gardée, et l’attestation du consentement des profils. |
| sync_klaviyo_segments | mcp:write connexion OAuth requise | Choisir les segments Klaviyo suivis et les lire : leurs profils au mobile utilisable deviennent des contacts, ciblables en campagne. |
| disconnect_klaviyo | mcp:write connexion OAuth requise | Débrancher Klaviyo : la clé, les segments suivis et leurs membres partent, les contacts créés restent. |

### HubSpot

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_hubspot_state | mcp:read connexion OAuth requise | L’état de HubSpot : le portail relié, les fonctions allumées, la synchro du numéro et l’Inbox HubSpot. |
| connect_hubspot | mcp:write connexion OAuth requise | Le lien qui relie le portail HubSpot à l’espace, ou lui fait autoriser de nouveau, qu’un administrateur du portail approuve. |
| set_hubspot_features | mcp:write connexion OAuth requise | Allumer ou éteindre les fonctions HubSpot : analyse, tâches, réponse depuis la carte, workflows, automations, STOP, listes. |
| set_hubspot_inbox | mcp:write connexion OAuth requise | Brancher la ligne WhatsApp sur une boîte de l’Inbox HubSpot, ou la débrancher. |
| set_hubspot_sync | mcp:write connexion OAuth requise | Mettre en pause ou reprendre la synchro HubSpot d’un numéro ; la reprise rattrape les analyses. |
| disconnect_hubspot | mcp:write connexion OAuth requise | Déconnecter HubSpot : l’espace est délié du portail et ses numéros ne se synchronisent plus. |
| list_hubspot_lines | mcp:read connexion OAuth requise | Les automations HubSpot : étape de vente, rendez-vous ou workflow, leur scénario, leur premier modèle et leur état. |
| get_hubspot_deal_stages | mcp:read connexion OAuth requise | Les pipelines de vente du portail HubSpot et leurs étapes, pour régler une automation d’étape. |
| create_hubspot_line | mcp:write connexion OAuth requise | Créer une automation HubSpot éteinte, avec son scénario : une étape de vente, un rendez-vous ou un workflow. |
| set_hubspot_line | mcp:write connexion OAuth requise | Poser le premier message d’une automation HubSpot, et l’allumer ou l’éteindre. |
| delete_hubspot_line | mcp:write connexion OAuth requise | Supprimer une automation HubSpot : ses parcours s’arrêtent, son scénario reste. |
| get_hubspot_fields | mcp:read connexion OAuth requise | Les champs HubSpot importés sur les fiches, et les propriétés du portail qu’on peut y ajouter. |
| set_hubspot_fields | mcp:write connexion OAuth requise | Choisir les champs HubSpot importés sur les fiches : la liste entière, chaque champ créé dans l’espace. |
| list_hubspot_lists | mcp:read connexion OAuth requise | Les listes du portail HubSpot, à importer comme contacts. |
| import_hubspot_list | mcp:write connexion OAuth requise | Importer une liste HubSpot comme contacts, taggés et consentants ; un STOP reste un STOP. |

### Chaîne WhatsApp

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_channel_state | mcp:read connexion OAuth requise | La chaîne WhatsApp : la connexion à Channels Me, l’organisation et ses chaînes, lues en direct. |
| connect_channel | mcp:write connexion OAuth requise | Relier la chaîne WhatsApp : les identifiants Channels Me essayés, puis gardés chiffrés. |
| disconnect_channel | mcp:write connexion OAuth requise | Débrancher la chaîne WhatsApp : les identifiants oubliés, les boutons déjà parus gardent leur effet. |
| list_channel_links | mcp:read connexion OAuth requise | Les liens de la chaîne : chaque phrase, son scénario, son bouton et combien de personnes l’ont envoyée. |
| create_channel_link | mcp:write connexion OAuth requise | Créer un lien de chaîne : une phrase qui lance un scénario, son bouton éteint jusqu’au premier post. |
| set_channel_link | mcp:write connexion OAuth requise | Allumer ou éteindre le bouton « Discuter » d’un lien de chaîne. |
| list_channel_posts | mcp:read connexion OAuth requise | Les posts parus sur la chaîne, avec leur statut lu en direct. |
| prepare_channel_post | mcp:write connexion OAuth requise | Préparer un post de chaîne, publié à tous les abonnés au clic d’un administrateur. |
| request_channel_activation | mcp:write connexion OAuth requise | Demander à l’équipe Messaging Me d’ouvrir la chaîne WhatsApp de l’espace. |

### Publicités

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_ads_state | mcp:read connexion OAuth requise | La connexion du compte publicitaire : le compte, la Page, la devise, et l’état du compte chez Meta. |
| list_ads | mcp:read connexion OAuth requise | Les publicités Click-to-WhatsApp : leur état, leur statut chez Meta, leur dépense et leurs chiffres. |
| get_ad | mcp:read connexion OAuth requise | Une publicité et son entonnoir : dépense, impressions, clics, prospects, qualifiés, non pris en charge. |
| pause_ad | mcp:write connexion OAuth requise | Mettre une publicité en pause : sa dépense s’arrête. Publier et relancer restent dans la console. |
| set_ad_archived | mcp:write connexion OAuth requise | Ranger une publicité hors de la liste, ou l’y remettre ; refusé tant qu’elle peut dépenser. |
| list_ad_audiences | mcp:read connexion OAuth requise | Les audiences personnalisées du compte publicitaire, lues chez Meta, utilisables ou non. |
| list_segment_audiences | mcp:read connexion OAuth requise | Les audiences construites depuis un segment, et le suivi de leur poussée chez Meta. |
| list_ad_drafts | mcp:read connexion OAuth requise | Les brouillons de publicité, sans leur visuel. |
| get_ad_draft | mcp:read connexion OAuth requise | Un brouillon de publicité, chaque champ, sans son visuel. |
| create_ad_draft | mcp:write connexion OAuth requise | Préparer un brouillon de publicité sans visuel : l’admin ajoute l’image ou la vidéo, puis publie dans la console. |
| update_ad_draft | mcp:write connexion OAuth requise | Modifier un brouillon de publicité ; le visuel posé par l’admin reste. |
| delete_ad_draft | mcp:write connexion OAuth requise | Supprimer un brouillon de publicité. |

### RCS

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_rcs_channel | mcp:read connexion OAuth requise | L’état du canal RCS : connecté ou non, l’agent que voient les destinataires, son statut. Jamais la clé. |
| connect_rcs_channel | mcp:write connexion OAuth requise | Connecter le canal RCS avec la clé du fournisseur, essayée avant d’être gardée, chiffrée, jamais rendue. |
| disconnect_rcs_channel | mcp:write connexion OAuth requise | Déconnecter le canal RCS : plus aucun message RCS ne part, la bibliothèque reste. |
| list_rcs_messages | mcp:read connexion OAuth requise | Les messages RCS enregistrés dans la bibliothèque : texte, carte ou carrousel, avec leurs boutons. |
| create_rcs_message | mcp:write connexion OAuth requise | Enregistrer un message RCS dans la bibliothèque : un texte, une carte ou un carrousel. Rien ne part. |
| update_rcs_message | mcp:write connexion OAuth requise | Remplacer le nom et le contenu d’un message RCS de la bibliothèque. |
| delete_rcs_message | mcp:write connexion OAuth requise | Supprimer un message RCS de la bibliothèque : un scénario garde sa propre copie. |

### Boutique WooCommerce

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| connect_woocommerce | mcp:write connexion OAuth requise | Brancher une boutique WooCommerce : le lien de l’écran « Approuver » de WordPress, à ouvrir en administrateur ; aucune clé ne passe par Claude. |
| set_woocommerce_automation | mcp:write connexion OAuth requise | Allumer ou éteindre un message de commande WooCommerce (payée, terminée), et attester le consentement des clients. |
| get_woocommerce_state | mcp:read connexion OAuth requise | L’état de la boutique WooCommerce : branchée ou non, ses webhooks, l’attestation du consentement, et ses deux messages de commande. |
| preview_woocommerce_order_history | mcp:read connexion OAuth requise | Compter, sans rien écrire, les commandes payées de la boutique WooCommerce (60 jours, ou 24 mois en formule Pro) : déjà connues, à rattacher, fiches d’acheteurs à créer dans les places de l’offre, sans fiche ou sans numéro, écartées. |
| import_woocommerce_order_history | mcp:write connexion OAuth requise | Rattraper les commandes payées de la boutique WooCommerce (60 jours, ou 24 mois en formule Pro) : chacune rejoint la fiche de son numéro, ou celle créée pour son acheteur, consentante sur la foi de l’attestation du marchand, avec son montant et ses produits ; aucun message envoyé. |
| get_woocommerce_order_history | mcp:read connexion OAuth requise | L’état du dernier rattrapage des commandes WooCommerce : en cours, terminé ou arrêté, et ses comptes. |
| disconnect_woocommerce | mcp:write connexion OAuth requise | Débrancher la boutique WooCommerce : ses webhooks et ses clés partent, les messages s’éteignent, contacts et commandes restent. |

### Calendly

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_calendly_state | mcp:read connexion OAuth requise | L’état de Calendly : les comptes branchés, leur abonnement, un jeton refusé, les rendez-vous reçus et ignorés, et les champs que les rendez-vous remplissent. |

### Google Sheets

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_google_sheets_state | mcp:read connexion OAuth requise | L’état de Google Sheets : le compte Google connecté, les Sheets choisies, et les onglets d’une Sheet avec leurs en-têtes, pour régler l’action « Écrire dans Google Sheets » d’un scénario. |

### Webhooks

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| create_webhook_endpoint | mcp:write connexion OAuth requise | Inscrire l’adresse HTTPS de l’application qui recevra les événements choisis (webhook sortant, signé) ; le secret de signature est montré une seule fois. |
| list_webhook_endpoints | mcp:read connexion OAuth requise | Les adresses de webhooks sortants, leurs types d’événements et leur état, et la limite de l’offre. |
| update_webhook_endpoint | mcp:write connexion OAuth requise | Modifier une adresse : ses types d’événements, sa pause, ou un nouveau secret, montré une fois. |
| delete_webhook_endpoint | mcp:write connexion OAuth requise | Supprimer une adresse et son journal ; pour changer d’URL, la supprimer puis la recréer. |
| send_test_event | mcp:write connexion OAuth requise | Envoyer tout de suite un événement d’essai signé à une adresse, et lire ce que l’application a répondu. |
| get_webhook_deliveries | mcp:read connexion OAuth requise | Le journal d’une adresse : chaque envoi, son statut, la réponse de l’application et le corps envoyé. |
| replay_webhook_delivery | mcp:write connexion OAuth requise | Rejouer un envoi terminé : même corps, même identifiant d’événement. |
| replay_failed_deliveries | mcp:write connexion OAuth requise | Rejouer d’un coup les échecs d’une adresse depuis une date. |
| list_incoming_webhooks | mcp:read connexion OAuth requise | Les webhooks entrants : s’ils exigent un secret, ce qu’ils rangent et les contacts qu’ils ont créés ; leur adresse ne se relit que dans la console. |
| get_incoming_webhook | mcp:read connexion OAuth requise | Un webhook entrant et le dernier contenu qu’il a reçu, sur lequel se règle ce qu’il range. |
| create_incoming_webhook | mcp:write connexion OAuth requise | Créer un webhook entrant, l’adresse qu’un formulaire, un outil d’automatisation ou une application appelle pour écrire des contacts. |
| update_incoming_webhook | mcp:write connexion OAuth requise | Modifier un webhook entrant ; ce qui change ce qu’envoie un webhook actif passe au clic d’un admin. |
| delete_incoming_webhook | mcp:write connexion OAuth requise | Préparer la suppression d’un webhook entrant ; rien ne change avant le clic d’un admin, et elle ne se rattrape pas. |
| set_incoming_webhook_secret | mcp:write connexion OAuth requise | Poser un secret neuf sur un webhook entrant, montré une seule fois, ou préparer son retrait au clic d’un admin. |
| erase_incoming_webhook_payload | mcp:write connexion OAuth requise | Effacer le dernier contenu reçu par un webhook entrant. |

### E-mail

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| list_email_accounts | mcp:read connexion OAuth requise | Les boîtes d’envoi du bloc « Envoi de mail », jamais leur mot de passe, et les scénarios qui envoient par elles. |
| update_email_account | mcp:write connexion OAuth requise | Modifier une boîte d’envoi, et lui faire recevoir les réponses dans l’Inbox ; son serveur et son mot de passe se règlent dans la console. |
| delete_email_account | mcp:write connexion OAuth requise | Préparer la suppression d’une boîte d’envoi ; rien ne change avant le clic d’un admin. |
| test_email_account | mcp:write connexion OAuth requise | Envoyer le message de test d’une boîte d’envoi à une adresse. |
| list_email_templates | mcp:read connexion OAuth requise | Les modèles d’e-mail et les scénarios qui les envoient. |
| create_email_template | mcp:write connexion OAuth requise | Créer un modèle d’e-mail : un sujet et un corps, en texte ou en HTML. |
| update_email_template | mcp:write connexion OAuth requise | Modifier un modèle d’e-mail ; celui qu’envoie un scénario change au clic d’un admin. |
| delete_email_template | mcp:write connexion OAuth requise | Supprimer un modèle d’e-mail ; celui qu’envoie un scénario, au clic d’un admin. |

### Formulaires WhatsApp

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| list_whatsapp_forms | mcp:read | Les formulaires WhatsApp, leurs champs, où chaque réponse s’écrit, et les scénarios qui les envoient. |
| get_whatsapp_form | mcp:read | Un formulaire WhatsApp en entier : ses écrans et ce qu’il renvoie. |
| create_whatsapp_form | mcp:write connexion OAuth requise | Créer un formulaire WhatsApp en brouillon : ses écrans, ses questions, où chaque réponse s’écrit. |
| update_whatsapp_form | mcp:write connexion OAuth requise | Remplacer un brouillon de formulaire WhatsApp. |
| duplicate_whatsapp_form | mcp:write connexion OAuth requise | Dupliquer un formulaire WhatsApp en un brouillon, pour changer un formulaire publié. |
| refresh_whatsapp_forms | mcp:write connexion OAuth requise | Relire chez Meta les formulaires du compte WhatsApp. |
| publish_whatsapp_form | mcp:write connexion OAuth requise | Préparer la publication d’un formulaire WhatsApp ; rien ne change avant le clic d’un admin. |
| delete_whatsapp_form | mcp:write connexion OAuth requise | Supprimer un brouillon de formulaire WhatsApp ; un formulaire publié se retire au clic d’un admin. |

### Automations

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| list_automations | mcp:read | Les automations : ce qui les déclenche, le scénario qu’elles lancent, et les actions d’agent qui peuvent les déclencher. |
| create_automation | mcp:write connexion OAuth requise | Créer une automation, toujours éteinte : un déclencheur et le scénario qu’il lance. |
| update_automation | mcp:write connexion OAuth requise | Modifier une automation ; l’allumer, ou changer une automation allumée, se fait au clic d’un admin. |
| delete_automation | mcp:write connexion OAuth requise | Supprimer une automation ; son scénario reste. |

### Statistiques

| Outil | Droit | Ce qu’il fait |
| --- | --- | --- |
| get_message_stats | mcp:read | Les chiffres des messages en séries pour un graphique : modèles envoyés, livrés, lus, en échec ; avec les statistiques de l’offre, les catégories, les échanges, les contacts et le coût estimé, filtrable par campagnes ou par modèles. |
| get_campaign_stats | mcp:read | Les campagnes de la période avec leur coût estimé, leurs clics et les erreurs de Meta, les archivées comprises si on le demande, ou l’entonnoir d’une campagne. |
| get_ai_stats | mcp:read | Les chiffres des agents IA : coût des tours d’agent sur le crédit, messages écrits par l’IA, demandes ouvertes pour l’équipe et actions déclenchées. |
| get_revenue_stats | mcp:read | Ce que vos envois WhatsApp ont rapporté sur la boutique Shopify : le chiffre brut par devise, sa part prouvée, le détail par source, et les paniers relancés et récupérés ; les commandes de test à part. |
| get_template_stats | mcp:read | Les modèles envoyés sur la période, avec leur catégorie et leurs envois, et ce que Meta a facturé : son total, le coût et le volume par catégorie, et la marge de l’espace. |
| get_error_stats | mcp:read | Les erreurs de Meta sur les envois de campagne de la période, par code, avec leur détail par modèle et par campagne. |
| list_error_contacts | mcp:read | Les contacts touchés par un code d’erreur de Meta sur les campagnes de la période : le numéro, la campagne et la réponse de Meta. |
| get_team_performance | mcp:read | Le temps de réponse et de résolution de l’équipe : médiane et 90e centile, demandes résolues et encore ouvertes, par jour et par membre. |
| get_assignment_performance | mcp:read | Comment chaque personne traite les conversations qu’on lui affecte : affectations reçues, temps de réponse et de clôture, avec et sans le temps « En attente », ce qui est en cours et en attente. |
| get_roi_stats | mcp:read | Le retour des envois WhatsApp sur la boutique Shopify : ce que les leviers ont coûté en face du chiffre qu’ils ont ramené, le ROI par source et les deux courbes cumulées. |
| get_reachability_stats | mcp:read | La joignabilité WhatsApp des commandes Shopify expédiées : livrées, contact supprimé, sans numéro, numéro invalide, en attente ou sans message livrable. |
| get_audit_log | mcp:read connexion OAuth requise | Le journal d’audit de l’espace : qui a fait quoi et quand, filtrable par cible, texte, auteur ou numéro. |
| get_scenario_stats | mcp:read | Les compteurs d’un scénario bloc par bloc sur une période : envoyés, délivrés, lus, réponses et clics. |
| list_scenario_reports | mcp:read | Les tableaux enregistrés de Mes tableaux : leur scénario et les mesures qu’ils montrent. |
| create_scenario_report | mcp:write connexion OAuth requise | Enregistrer un tableau dans Mes tableaux : un scénario et les mesures à montrer. |
| update_scenario_report | mcp:write connexion OAuth requise | Renommer un tableau enregistré, ou remplacer son scénario et ses mesures. |
| delete_scenario_report | mcp:write connexion OAuth requise | Supprimer un tableau enregistré, pour toute l’équipe. |
