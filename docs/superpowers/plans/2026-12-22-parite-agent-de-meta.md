# Parité des deux CSM, lot 9 : l'agent de Meta, réglé par le CSM de la console

## Le constat

Après le lot 8, le CSM de la console sait allumer l'agent de Meta, pas le régler : dix-neuf écritures de cette famille
restent dans `ECRITURES_A_CARTOGRAPHIER` (`src/csm/console/cibles.ts`) et se font faire à la personne, alors que Claude Code
les fait lui-même. Julien a choisi cette famille le 2026-12-22.

Tout se voit sur une seule page, `/mba/parametres`, dont l'onglet vit dans l'adresse (`?tab=`) et se relit quand elle change.
Ces réglages agissent aussitôt dans les réponses d'un agent allumé, et Meta ne garde aucune version de ce qu'on remplace.

## Les écritures du lot (dix-neuf)

- **Ce qu'il sait** : `update_meta_agent_business_info`, `add_meta_agent_faq`, `update_meta_agent_faq`,
  `import_meta_agent_faq`, `add_meta_agent_website`, `add_meta_agent_file`.
- **Ce qu'il fait** : `add_meta_agent_skill`, `update_meta_agent_skill`, `create_meta_agent_interactive_message`,
  `update_meta_agent_interactive_message`, `add_meta_agent_tool`, `add_meta_agent_mcp_tool`, `update_meta_agent_tool`,
  `reactivate_meta_agent_tool`, `publish_meta_agent_tools`.
- **Ses réglages et son essai** : `update_meta_agent_settings`, `set_meta_agent_hand_off_mode`, `set_meta_agent_budget`,
  `test_meta_agent`.

## Tâche 1 : les cartographier

Chaque écriture ouvre son onglet et entoure le plus précis de ce qu'elle a changé, dans une liste ou une section, jamais une
fiche ouverte :

| Écriture | Onglet | Entouré |
|---|---|---|
| informations | `business` | le champ, si un seul change ; sinon la section (l'activité, ou le contact) |
| une question, une consigne, un message, un site, un document | le sien | sa ligne, par son identifiant ; sans identifiant lisible, la liste |
| import de FAQ | `faq` | la liste |
| un outil créé, donné, modifié, réactivé | `outils` | sa ligne, par son nom ; sinon l'onglet |
| l'envoi des outils | la page du oui (règle commune) | son bouton |
| réglages | `apercu` | les phrases interdites, le message de passage ou les relances, selon l'argument |
| passage à l'équipe | `activation` | le choix posé |
| plafond | `activation` | le cadre du plafond |
| essai | `test` | la conversation d'essai rendue, sinon l'historique |

Les suppressions restent des gestes de la personne : le refus de `delete_meta_agent_*` (six outils) ouvre l'onglet et entoure
le bouton de la ligne visée, sous son libellé exact (`BOUTONS_DES_EXCLUSIONS`), par un seul type d'objet pour les six.

Les formulaires de cette page déclarent leurs changements non enregistrés (`NON_ENREGISTRE`) là où un champ touché ne suffit
pas à les voir : un champ vidé, un choix, une liste.

## Tâche 2 : les accords

- **Ce qui remplace un contenu sans version gardée attend l'accord** (`ecrasement`), avec sa phrase et le nom actuel de
  l'objet quand il en a un : les informations, une question, une consigne, un message interactif (son titre ou ses
  instructions ; l'activer ou l'arrêter, non), un outil (ses textes ou sa cible ; un simple renommage, non), les phrases
  interdites et le message de passage, et l'import de FAQ, qui réécrit les réponses changées.
- **Le plafond attend toujours l'accord** : Meta remplace d'un coup tous ceux du Business Manager, que d'autres espaces
  peuvent partager, et le retirer laisse la dépense sans borne.
- **Ce qui sort vers une adresse de la conversation attend l'accord**, l'adresse sous les yeux : `add_meta_agent_file` (notre
  serveur la télécharge), `add_meta_agent_website` (Meta l'explore), et l'import de FAQ quand il reçoit une `url`.
- 🔴 **Un trou d'aujourd'hui à fermer** : `preview_meta_agent_faq_import` avec une `url` est une lecture, donc permise sans
  accord en console et dans un suivi, alors qu'elle fait lire à notre serveur une adresse venue de la conversation. Un test
  dérivé des schémas exige que tout outil du catalogue qui prend une adresse soit dit sortant, ou exempté avec sa raison.
- La FAQ, les documents et les sites, que l'équipe du client a mis là elle-même, entrent dans `LECTURES_SANS_TIERS` : sans
  cela, les lire fait demander un accord à l'ajout suivant, pour des « messages de contacts » qu'ils ne rendent pas. Les
  outils d'un serveur MCP tiers et les essais n'y entrent pas.
- L'essai, l'ajout, le passage à l'équipe et l'envoi des outils (sa page du oui suffit) n'attendent pas d'accord de plus.

## Tâche 3 : la méthode et le panneau

Les libellés du panneau, et dans la variante console de la méthode : l'agent de Meta se règle par le CSM, s'essaie avant
d'être allumé, et ses outils n'arrivent chez Meta qu'au clic que l'envoi prépare. La variante de Claude Code ne change pas.

## Tests

Les cibles et leurs repères, les accords, la sortie par adresse, les noms actuels, la liste figée des outils, les libellés, un
e2e des repères neufs. Gardes vues rouges par mutation ; avant le push : typecheck, lint, auto-attaque, la suite racine, la
suite et l'e2e de `web/`.

## Déploiement

Sans migration : l'API et la console. L'écran part au push, avant l'API : il ne fait que porter des repères et des libellés de
plus, que l'API d'avant n'emploie pas. Le plugin ne change pas.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ces réglages changent ce que l'agent
de Meta répond aux vrais clients dès qu'il est allumé, que le plafond porte sur une dépense réelle, et que leurs gardes
(l'accord, la page du oui) ne se voient pas au compilateur.

**Essai réel qui clôt :** Julien, dans la console de la SANDBOX, l'agent de Meta éteint : « ajoute une question sur nos
horaires à la FAQ de l'agent de Meta », « corrige sa réponse », « ajoute une consigne pour les remboursements », « essaie-le »,
« supprime cette question » ; à chaque fois, le bon onglet s'ouvre et l'objet, ou le bouton à cliquer, y est entouré.
