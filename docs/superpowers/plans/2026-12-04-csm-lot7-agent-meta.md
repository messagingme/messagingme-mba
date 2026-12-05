# CSM virtuel, lot 7 : les offres Business et Entreprise en outils, d'abord l'agent de Meta

Le lot 7 du programme « Agent d'accompagnement » (https://claude.ai/artifact/Q26dfeJZWWojMoubm4kHrg) : rendre pilotables
par outils MCP les fonctions réservées au Business et à l'Entreprise. Il ne dépend que du lot 1, fermé le 2026-12-03. Sa
liste de travail est `tests/parite/offres-superieures.ts` : 127 routes, chacune avec ce qu'un outil devra en exposer.
Fini quand : chaque route de cette table a un outil ou une exclusion motivée, tenu par la CI (les mêmes tests de parité
que le lot 1).

## L'ordre (décision de Julien du 2026-12-04)

1. **L'agent de Meta** (47 routes) : le cœur du produit, et celui de Groupama se règle encore par script.
2. Le RCS, HubSpot, Salesforce et Batch, Channels Me, les statistiques et les rapports.
3. Les publicités en dernier : une autre session travaille sur les audiences publicitaires.

## L'agent de Meta en quatre livraisons

- **7.1 « Le connaître et l'essayer »** : son état, sa fiche d'activité, sa FAQ, ses consignes et le bac à sable
  (17 routes).
- **7.2 « Le reste de sa connaissance »** : les messages interactifs, les sites et les documents (10 routes).
- **7.3 « Le régler, l'allumer, le plafonner »** : les réglages, l'allumage et le plafond (directs, sans le oui d'un
  admin : la décision est écrite dans sa section), le tableau des 30 jours (6 routes).
- **7.4 « Ses outils et leur publication »** : l'onglet Outils (8 routes), la publication au oui (2 routes),
  l'assistant de configuration exclu (4 routes : Claude en tient lieu, comme pour l'agent IA au lot 1), et le bloc
  « Envoyer au MBA » dans la recette des scénarios ; et quand l'agent passe la main à l'équipe (`PATCH
  /settings/mba-handoff`, avec l'interrupteur de `PUT /settings`, restés au lot 7 dans la table du lot 1).

## Livraison 7.1 : le connaître et l'essayer

### Les quinze outils (fonction d'offre `agent_meta`)

| Outil | Routes servies | Nature |
|---|---|---|
| `get_meta_agent` | `GET .../status`, `.../completion`, `.../messages` | lecture |
| `get_meta_agent_business_info` | `GET .../business-info` | lecture |
| `update_meta_agent_business_info` | `PATCH .../business-info` | écriture |
| `list_meta_agent_faq` | `GET .../faq` | lecture |
| `add_meta_agent_faq`, `update_meta_agent_faq`, `delete_meta_agent_faq` | `POST`, `PUT`, `DELETE .../faq` | écriture |
| `preview_meta_agent_faq_import` | `POST .../faq/preview` | lecture (rien n'est écrit chez Meta) |
| `import_meta_agent_faq` | `POST .../faq/import` | écriture |
| `list_meta_agent_skills` | `GET .../skills` | lecture |
| `add_meta_agent_skill`, `update_meta_agent_skill`, `delete_meta_agent_skill` | `POST`, `PUT`, `DELETE .../skills` | écriture |
| `test_meta_agent` | `POST .../test` | essai archivé (Meta ne facture pas le bac à sable) |
| `list_meta_agent_tests` | `GET .../test/essais` | lecture |

### Les règles

1. **Le numéro se résout côté serveur** (`getTenantPhoneNumberId`), comme l'interrupteur de l'Accueil : aucun outil ne
   prend de numéro, donc aucun ne peut viser celui d'un autre espace. Sans numéro relié : un refus qui le dit.
2. **Les mêmes objets et les mêmes gestes que la console.** Le câblage de l'écran (`MbaRouteDeps`) sort en une constante
   de `src/index.ts`, passée entière aux routes et au serveur MCP. Les gestes que les routes faisaient en ligne sont
   exportés de `src/http/mba.ts` et appelés des deux côtés : l'écriture de la connaissance et sa règle d'historique, la
   lecture d'une entrée de FAQ et d'une consigne, l'extraction d'un import, l'essai et son archive.
3. **Les écritures se font au nom d'une personne** (`exigePersonne`), directement, comme les formulaires de la console.
   Chaque suppression laisse sa ligne dans l'historique des réglages (chez Meta, une suppression est définitive), et le
   serveur MCP journalise en plus chaque écriture dans l'audit de l'espace. Une modification de la connaissance vaut
   tout de suite pour un agent allumé, comme dans la console : chaque description le dit.
4. **Un refus de Meta** (4xx non réessayable) devient un refus lisible, jamais une panne ; un refus local de la
   connaissance garde sa phrase.
5. **Les lectures sont ouvertes à toute connexion** (`mcp:read`), comme `list_knowledge` ; les écritures et l'essai
   exigent une personne.
6. **L'écran de chaque écriture** est l'onglet de `/mba/parametres` qui la montre (`faq`, `competences`, `business`,
   `test`).

### La parité

`tests/parite/offres-superieures.ts` prend la forme de la table du lot 1 : une route servie y déclare ses outils, une
route exclue sa raison, une route pas encore faite garde ce qu'un outil devra en exposer. Le test vérifie en plus que
chaque outil nommé existe et porte une fonction d'offre fermée au Pro, comme la route ; la fonction exacte de chaque outil
(`agent_meta`) est tenue par `FONCTION_DES_OUTILS` (`tests/mcp-serveur.test.ts`).

### Tests

- `tests/mcp-outils-agent-meta.test.ts` : chaque outil sur un faux client de Meta (les appels faits, le numéro de
  l'espace, le refus sans numéro ou sur un numéro relié par 360dialog), l'historique d'une suppression et sa signature
  `mcp` dans le vrai câblage, la traduction des refus de Meta, l'import borné par appel, les listes bornées.
- Les gardes du catalogue : fonctions et bornes (`tests/mcp-serveur.test.ts`), écrans, parité, tarifs, doc générée.
- Les routes de la console restent celles d'avant : `tests/mba*.test.ts` passent sans retouche, les gestes ont été
  déplacés, pas réécrits.

### Méthode de livraison

Implémenteur par livraison (moi), une relecture indépendante en fin de livraison et des mutations scriptées, parce que
la production emprunte ce chemin (l'agent de Meta d'un espace qui répond à ses clients), qu'une suppression chez Meta
est définitive, et que le code touché porte des invariants invisibles : l'isolation par numéro, l'historique des
suppressions, le remplacement complet de la fiche d'activité chez Meta. Les critères se vérifient par des tests sur un
faux client de Meta ; ce qui ne se voit qu'en vrai, c'est Meta lui-même.

L'essai réel qui clôt la livraison 7.1, après le déploiement, sur l'agent de Meta de la SANDBOX depuis Claude Code :
lire son état, ajouter une entrée de FAQ, poser la question au bac à sable et lire la réponse, ajouter puis supprimer
une consigne, supprimer l'entrée de FAQ, puis retrouver les deux suppressions dans l'historique de `/mba/parametres`
(essai 341 de `docs/prive/ESSAIS-REELS.md`).

### Déploiement

Aucune migration. L'API par `deploy-scaleway.yml` (`migration=aucune`), puis le plugin (`plugin.yml`, version montée).

## Livraison 7.2 : le reste de sa connaissance

### Les dix outils (fonction d'offre `agent_meta`)

| Outil | Routes servies | Nature |
|---|---|---|
| `list_meta_agent_interactive_messages` | `GET .../messages-interactifs` | lecture |
| `create_meta_agent_interactive_message` | `POST .../messages-interactifs` | écriture |
| `update_meta_agent_interactive_message` | `PUT .../messages-interactifs/:messageId` | écriture |
| `delete_meta_agent_interactive_message` | `DELETE .../messages-interactifs/:messageId` | écriture |
| `list_meta_agent_websites` | `GET .../websites` | lecture |
| `add_meta_agent_website`, `delete_meta_agent_website` | `POST`, `DELETE .../websites` | écriture |
| `list_meta_agent_files` | `GET .../files` | lecture |
| `add_meta_agent_file`, `delete_meta_agent_file` | `POST`, `DELETE .../files` | écriture |

### Les règles, en plus de celles de la 7.1

1. **Un message interactif se valide comme dans la console** (`validerCreation`, `validerModification`) : le titre en
   slug, la consigne bornée en octets (un caractère accentué en compte deux), le formulaire requis pour le seul type
   `flow` et vérifié en base comme un formulaire PUBLIÉ de l'espace ; ni le type ni le formulaire ne se changent après
   coup (Meta l'ignorerait en silence). Sa suppression se journalise comme dans la console.
2. **Un document se dépose depuis une adresse publique HTTPS**, jamais en contenu dans l'appel : le serveur le télécharge
   par le chemin de `add_media` (aucune redirection suivie, aucune adresse interne, une place de téléchargement à la
   fois par copie), au plafond de la console (20 Mo). Son type se lit sur l'extension du nom, comme la console l'exige
   (pdf, doc, docx, png, jpg, csv, xlsx). Un dépôt accepté ne dit pas que Meta l'a indexé : l'outil le dit.
3. **Un site s'ajoute par son adresse complète**, comme dans la console ; Meta le lit ensuite (`crawl_status`).

### Tests

`tests/mcp-outils-agent-meta.test.ts`, sur le même faux client de Meta : les trois familles, les refus de la console
(formulaire d'un autre espace ou non publié, type changé, adresse refusée, extension inconnue, fichier trop lourd),
l'historique de chaque suppression, et la parité des dix routes.

### Méthode et essai réel

La même que la 7.1 (implémenteur, une relecture indépendante, mutations), pour les mêmes raisons. Essai réel 342 sur
l'agent de Meta de la SANDBOX : un site ajouté puis retiré, un document déposé depuis une adresse publique puis retiré,
un message interactif à boutons créé, essayé au bac à sable, éteint puis supprimé, et les trois suppressions dans
l'onglet Historique.

## Livraison 7.3 : le régler, l'allumer, le plafonner

### Les cinq outils (fonction d'offre `agent_meta`)

| Outil | Routes servies | Nature |
|---|---|---|
| `update_meta_agent_settings` | `PATCH /mba/:phoneNumberId/settings` | écriture |
| `set_meta_agent_active` | `PUT /mba-activation`, `PUT /mba/:phoneNumberId/rollout` | écriture |
| `get_meta_agent_budget` | `GET /mba-budget` | lecture |
| `set_meta_agent_budget` | `PUT /mba-budget` | écriture |
| `get_meta_agent_stats` | `GET /mba-insights` | lecture |

### Décision : l'allumage et le plafond partent directement, sans le oui d'un admin

Le plan les annonçait « au oui » (le clic de mise en ligne du lot 1, B2 et B8). Tranché sans, parce que le oui ne
garderait rien que `set_default_responder` laisse ouvert : allumer l'agent quand l'équipe répond (le mode par défaut)
en fait le répondeur de l'espace, qui répond alors à tous les clients (`setMbaEnabled`), exactement ce que fait
`set_default_responder` en mode `mba`, parti sans oui depuis le lot 1 ; avec un autre répondeur, il reste en veille
et ne prend que ce qu'un scénario lui confie. L'outil le dit avant (sa description) et rend après le répondeur relu,
comme la console relit sa carte. Le plafond se pose, se change et se retire à volonté, et Meta ne facture que les
tours que l'agent joue ; les deux effets qu'on ne verrait pas demandent un drapeau explicite : effacer un plafond posé
ailleurs (Meta remplace tous ceux du Business Manager d'un coup, `replace_other_caps`), et remplacer le plafond en
jetons, le seul qui borne la dépense, par un plafond en réponses, qui ne borne que chaque conversation
(`replace_spending_cap`). Écrit d'abord sur une prémisse fausse (« l'interrupteur, petite porte »), corrigé à la
relecture.

### Les règles, en plus de celles des 7.1 et 7.2

1. **Les gestes de la console, exportés par la route** : `appliquerReglagesMba` (les réglages et le message de passage,
   gardé en base une fois accepté par Meta), `appliquerActivation(activationPour(...))` (Meta d'abord, notre drapeau
   ensuite, l'audience alignée après), `entrepriseDeLEspace` et `versPlafonds` (le plafond sur le Business Manager du
   compte WhatsApp), `lireTableauMba` (les 30 jours, chaque lecture en panne à `null`, jamais à zéro).
2. **L'audience de l'agent ne se règle pas** : elle suit le répondeur de l'espace ; l'outil des réglages le dit si on la
   lui demande.
3. **Le plafond rendu est relu chez Meta** après l'écriture, et un refus 403 (plafond pas ouvert à ce Business Manager)
   reçoit la phrase de la console.
4. **Un état de Meta illisible ou un refus de Meta ne changent rien chez nous**, avec les deux phrases de l'interrupteur
   de la console ; un numéro relié par 360dialog reçoit la phrase des autres outils.
5. **L'interrupteur change aussi le répondeur**, par la règle de `setMbaEnabled` : allumer en mode Équipe (ou sans
   cible) passe en mode `mba`, éteindre en mode `mba` rend la main à l'équipe. L'outil le dit et rend le répondeur
   relu (`responder`, aux noms de `set_default_responder`).
6. **Les deux unités du plafond ne bornent pas la même chose** (Meta) : en jetons, la dépense de tout le Business
   Manager, partagée par tous ses numéros, ceux d'autres espaces compris ; en réponses, chaque conversation, ce qui
   n'est pas un plafond de dépense. Les descriptions et la vue (`applies_to`, `spending_cap`) le disent, comme la
   console.
7. **Le passage à l'équipe ne s'écrit pas chez Meta par l'outil** : il suit le mode de l'espace (toujours, jamais,
   heures d'ouverture), que le balayage réapplique ; seul son message se règle ici. Le mode va à la 7.4.

### Tests

`tests/mcp-outils-agent-meta.test.ts`, sur le même faux client de Meta : seuls les champs donnés changent et l'audience
reste, le message de passage gardé en base seulement après Meta, l'allumage (la liste, le rollout, la consigne STOP, le
drapeau après Meta) et le répondeur qui en résulte depuis l'équipe, un agent IA et l'agent de Meta (le banc applique la
règle de `setMbaEnabled`), les trois issues (appliqué, sans numéro, pas ouvert), l'état illisible, le refus et
360dialog sans drapeau écrit, le plafond relu, son retrait, ses deux gardes (`replace_other_caps`,
`replace_spending_cap`), le refus 403, les mots des descriptions, le tableau avec une lecture en panne ; les deux
refus de la route de l'interrupteur (`tests/http-mba.test.ts`) ; et la parité des six routes.

### Méthode et essai réel

La même que la 7.1 (implémenteur, une relecture indépendante, mutations), pour les mêmes raisons : l'interrupteur et le
plafond touchent ce que Meta facture au client. Essai réel 346 sur la SANDBOX : les réglages lus, changés puis remis, le
plafond lu, posé, relu puis remis tel qu'il était, l'agent éteint puis rallumé dans l'état où on l'a trouvé, et le
tableau des 30 jours comparé à l'onglet Performance de la console.
