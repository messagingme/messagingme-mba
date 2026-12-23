# Parité des deux CSM, lot 11 : agent IA, connecteurs, webhooks, équipe, chaîne, widget et numéro

## Le constat

Après le lot 10, trente et une écritures restent dans `ECRITURES_A_CARTOGRAPHIER` (`src/csm/console/cibles.ts`) : le CSM de la
console les fait faire, alors que Claude Code les fait lui-même. Ce lot prend toutes celles qui n'engagent aucune dépense.
Restent ensuite l'argent et l'abonnement (lot 12, `resubscribe_number` compris, qui rend une page de paiement), et
`set_template_per_recipient_document`, que l'écran Modèles ne montre pas.

## Les écritures du lot (vingt-deux)

`set_agent_action`, `set_agent_limits`, `update_knowledge`, `update_connector_call`, `preview_mcp_import`, `import_mcp_tools`,
`set_mcp_tool_proposed`, `update_mcp_tool`, `send_test_event`, `replay_failed_deliveries`, `replay_webhook_delivery`,
`create_group`, `update_group`, `rename_workspace`, `set_email_preferences`, `test_email_account`, `create_channel_link`,
`set_channel_link`, `prepare_channel_post`, `request_channel_activation`, `update_widget`, `set_number_link`.

## Tâche 1 : les cartographier

| Écriture | Écran | Entouré |
|---|---|---|
| une action de l'agent IA | sa fiche, onglet Outils | la ligne de l'action |
| ses limites | sa fiche, « Périmètre et garde-fous » | l'onglet |
| une fiche de connaissance corrigée | sa fiche, onglet Connaissance | la ligne de la fiche |
| un appel de connecteur | Tools > Connecteurs, son système déplié | la ligne de l'appel, jamais son éditeur |
| l'aperçu ou l'import d'un serveur MCP | Connecteurs MCP | le serveur |
| un outil MCP proposé ou réglé | Connecteurs MCP | la ligne de l'outil |
| un essai ou un rejeu de webhook sortant | Développeurs > Webhooks sortants | l'adresse, son journal ouvert |
| un groupe créé ou réglé | Compte et équipe | sa ligne |
| le nom de l'espace, les e-mails de la personne | Compte et équipe, Mon compte | leur carte |
| une boîte d'envoi essayée | SMTP email | sa ligne, « Vérifiée » |
| un lien de chaîne créé, allumé ou éteint | Chaîne | la liste des liens ; la publication qui le porte |
| une demande de chaîne | Chaîne | sa carte |
| un widget réglé | Widget WhatsApp | sa carte |
| une publication de chaîne, le numéro délié ou relié | la page du oui | son bouton |

`replay_webhook_delivery` ne reçoit qu'un envoi : il rend désormais l'adresse de cet envoi (`endpoint_id`), pour Claude Code
aussi.

Les exclusions de ces familles reçoivent leur bouton : supprimer un agent IA, une de ses actions, un système, un appel, un
serveur MCP, une adresse de webhook, un groupe, une boîte d'envoi ou un widget (un seul type d'objet, `objet_supprimer`, sa clé
portant le genre et l'identifiant, comme pour l'agent de Meta) ; déconnecter le numéro ou la chaîne. Une fiche de connaissance
n'en a pas : son « Supprimer » n'existe qu'une fois la fiche ouverte.

Cinq écrans déclarent une saisie que la règle des champs touchés ne voit pas (`NON_ENREGISTRE`) : la composition d'un groupe,
les réglages d'un outil MCP, les événements cochés d'une adresse, la composition d'une publication, un widget en édition. 🔴 Et le
secret d'une adresse, montré une seule fois : une page remontée le ferait disparaître.

## Tâche 2 : les accords

- **Ce qui remplace un texte de la personne sans version gardée** (`ecrasement`, une phrase par outil, le nom de l'objet
  montré) : le corps d'une fiche de connaissance, la consigne ou les champs d'une action, « Quand ne pas l'appeler » d'un outil
  MCP, l'import d'un serveur MCP, qui retire à un agent un outil changé ou disparu, et les listes ou le corps d'un appel de
  connecteur (ajouté à la relecture : une clé saisie à la main s'y lit masquée, et une liste rendue sans elle l'efface).
- **Allumer le bouton d'un lien de chaîne ou la bulle d'un widget** (`allumage`, chacun sa phrase : aucun message n'est
  facturé, un abonné ou un visiteur reçoit une réponse) ; les éteindre est direct.
- `send_test_event` (la réponse de l'application), `preview_mcp_import` et `import_mcp_tools` (les noms d'outils d'un serveur
  tiers) entrent dans `ECRITURES_QUI_RENDENT_DU_TIERS`.
- Tout le reste est direct. Les membres d'un groupe aussi : l'appel ne porte que des identifiants, un accord n'y apprendrait
  rien, et la ligne entourée dit combien ils sont. L'essai d'une boîte aussi : l'e-mail qui part a un texte fixe.

## Tâche 3 : la méthode et le panneau

Les libellés du panneau, dans les sept langues, et une consigne de la variante console de la méthode. La variante de Claude
Code ne change pas.

## Tests

Les cibles, les accords, le nom montré, les écrans des outils, les exclusions, la liste figée des outils, les libellés, un e2e des
repères et des saisies retenues. Gardes vues rouges par mutation ; avant le push : typecheck, lint, auto-attaque, la suite
racine, la suite et l'e2e de `web/`.

## Déploiement

Sans migration : l'API et la console. L'écran part au push, avant l'API : il porte des repères et des phrases que l'API
d'avant n'emploie pas. Le plugin ne change pas.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ces réglages touchent des agents en
ligne, que l'import d'un serveur MCP peut leur retirer un outil, et que leurs gardes (l'accord) ne se voient pas au compilateur.

**Essai réel qui clôt :** Julien, dans la console de la SANDBOX : « limite mon agent à dix réponses », « crée un groupe
Sinistres », « renomme l'espace, puis remets son nom », « envoie un essai à mon webhook sortant », « supprime le groupe
Sinistres » ; à chaque fois le bon écran s'ouvre, et la ligne, ou le bouton à cliquer, est entourée.
