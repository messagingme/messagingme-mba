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

## L'agent de Meta en cinq livraisons

- **7.1 « Le connaître et l'essayer »** : son état, sa fiche d'activité, sa FAQ, ses consignes et le bac à sable
  (17 routes).
- **7.2 « Le reste de sa connaissance »** : les messages interactifs, les sites et les documents (10 routes).
- **7.3 « Le régler, l'allumer, le plafonner »** : les réglages, l'allumage et le plafond (directs, sans le oui d'un
  admin : la décision est écrite dans sa section), le tableau des 30 jours (6 routes).
- **7.4 « Ses outils »** : l'onglet Outils (8 routes), quand l'agent passe la main à l'équipe et l'interrupteur de
  `PUT /settings` (deux routes restées au lot 7 dans la table du lot 1), l'assistant de configuration exclu (4 routes :
  Claude en tient lieu, comme pour l'agent IA au lot 1).
- **7.5 « Les publier, et l'envoyer depuis un scénario »** : la publication au oui (2 routes) et le bloc « Envoyer au
  MBA » dans la recette des scénarios. La 7.4 annoncée portait les deux : quatorze routes, un nouveau geste au oui et
  une forme de plus dans la recette ne tenaient pas dans une seule relecture.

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

## Livraison 7.4 : ses outils

### Les outils (fonction d'offre `agent_meta`)

| Outil | Routes servies | Nature |
|---|---|---|
| `list_meta_agent_tools` | `GET /mba-outils` | lecture |
| `list_meta_agent_tool_blocks` | `GET /mba-outils/blocs` | lecture |
| `list_meta_agent_mcp_tools` | `GET /mba-outils/mcp` | lecture |
| `add_meta_agent_mcp_tool` | `POST /mba-outils/mcp/:outilId` | écriture |
| `add_meta_agent_tool` | `POST /mba-outils` | écriture |
| `update_meta_agent_tool` | `PATCH /mba-outils/:outilId` | écriture |
| `delete_meta_agent_tool` | `DELETE /mba-outils/:outilId` | écriture |
| `reactivate_meta_agent_tool` | `PUT /mba-outils/:outilId/actif` | écriture |
| `set_meta_agent_hand_off_mode` | `PATCH /settings/mba-handoff` (table du lot 1) | écriture |

L'assistant de configuration (`GET`, `DELETE` et `POST /mba/assistant`, `POST /mba/assistant/appliquer`) est exclu :
chacune de ses opérations a son outil depuis les 7.1 à 7.3, et Claude en tient lieu, comme pour l'assistant de l'agent
IA au lot 1. La table `tests/parite/offres-superieures.ts` gagne pour cela une troisième forme, `exclue`, motivée, que
son test lit.

### Les règles, en plus de celles des 7.1 à 7.3

1. **Les gestes de l'onglet sortent de leurs routes** (`src/http/mba-outils.ts`) en fonctions qui rendent une `Issue`
   (`src/lib/issue.ts`) : la validation (les schémas, `versCibleMaison`, `cibleInvalide`), l'aiguillage par origine
   de la modification, la branche connecteur de la création, le filtre des outils MCP. La route traduit l'issue en HTTP,
   l'outil en refus, avec les phrases de l'écran. Le câblage, écrit en ligne dans `buildServer`, devient une constante
   nommée, donnée aux routes et à `DepsMcp` ; les cinq montages de test reçoivent son faux inerte.
2. **Un outil créé ou modifié n'agit chez Meta qu'après la publication** (le bouton de la console, ou la 7.5), sauf la
   cible d'un outil maison déjà publié, que le relais relit à chaque appel. Un outil bloc ou scénario envoie au client
   quand l'agent l'appelle, et un message parti ne se rappelle pas. Les descriptions le disent.
3. **Le mode de passage à l'équipe** (toujours, jamais, aux heures d'ouverture) passe par `reglerModeHandoff`, le geste
   de l'onglet Activation : en base d'abord, puis chez Meta. `get_meta_agent` le rend désormais. ⚠️ La 7.3 renvoyait ce
   réglage à l'onglet « Aperçu » : c'est l'onglet Activation, et l'outil des réglages renvoie maintenant à
   `set_meta_agent_hand_off_mode`.
4. **`PUT /settings`** (le drapeau seul, que la console n'appelle plus) sort en exclusion motivée : `set_meta_agent_active`
   écrit le même drapeau, après Meta, et la déclarer servie demanderait un schéma à une route qu'aucun écran n'emploie.
   La route du mode de passage, elle, lit désormais son corps par un schéma exporté (`corpsModePassage`), que son outil
   partage pour ses valeurs et que la parité des champs compare.
5. **Directs, sans le oui**, comme les outils de l'agent IA au lot 1 : ces gestes ne touchent que notre catalogue, et ce
   qui part chez Meta passe par la publication, au oui en 7.5. 🔴 Sauf ce qui agirait aussitôt sur un outil déjà envoyé
   (relecture) : le relais relit la cible à chaque appel, donc depuis Claude, un outil bloc ou scénario ne change pas de
   cible, aucun outil ne le devient, et il ne se rallume pas ; Claude en crée un autre, qui attend l'envoi. Reste pour la
   7.5 : la console envoie au prochain enregistrement les outils créés par Claude sans les nommer (elle ne nomme que les
   effacements imprévus) ; le oui de la 7.5 ne sera pas la seule porte tant qu'elle ne les nomme pas.
6. **Le suivi du bloc « Envoyer au MBA »** passe de `MBA_OUTILS`, dont toutes les routes sont servies, à
   `MBA_PUBLICATION`, jusqu'à la 7.5 ; sans quoi le lot pourrait se dire fini sans lui.

### Tests

`tests/mcp-outils-agent-meta-outils.test.ts`, sur un faux catalogue : chaque cible (tag, champ, bloc, scénario, connecteur),
leurs refus aux mots de l'écran (champ absent du mini-CRM, scénario vide ou non publié, bloc qui ne s'envoie pas seul,
requête disparue, nom déjà pris, source inactive), l'aiguillage de la modification (un outil MCP se règle ailleurs, un
connecteur ne change pas d'appel, un outil maison ne devient pas un connecteur), le retrait, la réactivation, l'outil
MCP proposé ; le mode de passage. `tests/http-mba-outils.test.ts` reste vert sur les routes, qui passent par les mêmes
gestes. La parité des huit routes, des deux routes du lot 1 et de l'exclusion de l'assistant.

### Méthode et essai réel

La même que les 7.1 à 7.3 (implémenteur, une relecture indépendante, mutations) : un outil bloc ou scénario, une fois
publié, envoie au client. Essai réel 347 sur la SANDBOX : les outils listés comme l'onglet, un outil tag créé, modifié
puis supprimé, les outils MCP proposables lus, le mode de passage lu, changé puis remis.

## Livraison 7.5 : les publier, et l'envoyer depuis un scénario

### Les outils (fonction d'offre `agent_meta`)

| Outil | Routes servies | Nature |
|---|---|---|
| `get_meta_agent_publication` | `GET /mba-publication` | lecture |
| `publish_meta_agent_tools` | `POST /mba-publication` | au oui d'un admin |

### La publication, au oui d'un admin

`get_meta_agent_publication` lit l'aperçu (`publicationMba.apercevoir`, ce que la publication ferait chez Meta), chaque
geste nommé, et dit pour chaque outil s'il envoie au client. `publish_meta_agent_tools` prépare un oui ; la publication part
au clic de l'admin, par `publicationMba.publier`, le geste de la console. Au oui, à la différence de l'allumage et du
plafond (7.3), parce qu'elle ne se rattrape pas et touche les clients : elle supprime chez Meta tout connecteur qui n'est
pas le nôtre (ceux qui portaient le secret du client), pose une clé qui agit au nom de n'importe quel contact, et rend
appelables dans les vraies conversations des outils qui envoient au client.

1. **Un nouvel envoi au oui, `publication_mba`**, sur le modèle de `publication_formulaire`, seul dans sa mise en ligne,
   aucune migration (les actions sont un jsonb). Le relevé garde le plan (les gestes de l'aperçu) et les outils qui
   envoient au client ; un plan vide est refusé (rien à envoyer). Le récapitulatif nomme chaque geste, chaque connecteur
   supprimé, la clé posée et les outils qui envoient au client.
2. **Ce qui part est ce qui a été montré.** Le clic relève à nouveau (l'empreinte porte le plan) ; puis `publier`, sous son
   verrou, recalcule le plan et refuse, sans rien écrire, tout geste qui n'était pas dans celui montré. Un plan plus court
   passe : une reprise après une coupure n'a plus à refaire ce qui a réussi.
3. **Le bail du oui (120 s) se prolonge à chaque geste** (`prolonger`, nouvelle méthode du dépôt des mises en ligne, passée
   à l'exécution) : une publication lente ne laisse pas une reprise démarrer une seconde exécution. Perdu, la publication
   s'arrête avant le geste suivant.
4. **360dialog** : l'aperçu et la préparation refusent avec la phrase des autres outils de l'agent (`refusSi360dialog`).
5. **Les descriptions des outils de la 7.4** renvoient à `publish_meta_agent_tools` pour l'envoi.

### La console nomme ce qu'elle envoie sans qu'on le lui ait demandé (décision du 2026-12-05)

La question laissée par la 7.4 : un enregistrement dans l'onglet Outils envoie TOUT ce qui attend, dont les outils créés
par Claude, sans les nommer ; sa confirmation ne nommait que les effacements imprévus. Tranché : elle nomme aussi les
créations et modifications d'outils que le geste n'a pas demandées (`gestesImprevus`, `web/lib/mba-outils.ts`), et chaque
geste de l'onglet dit les noms qu'il attend (l'outil enregistré, ajouté, rallumé ou envoyé). Raison : sans quoi un outil de
Claude qui envoie au client entrait en service au premier enregistrement d'un autre, sans que personne l'ait vu ; le oui
n'aurait plus été la seule porte. Le connecteur `EngageMe` reste attendu, comme aujourd'hui.

### Ce que la relecture a ajouté (aucun rouge)

- **Une panne laisse le oui reprenable** : les refus de la façade portent leur cause, et une panne en route (une
  publication déjà en cours, un verrou ou un bail perdu, Meta injoignable : `CAUSES_DE_PANNE`) lève au lieu de clore le
  oui en échec ; le bail du oui suit celui du verrou de la publication (dix minutes), pour qu'un geste lent ne laisse pas
  une reprise buter sur le verrou de sa propre exécution.
- **La console renvoie le plan qu'elle a fait confirmer** (`attendu`, corps de `POST /mba-publication`) : un outil arrivé
  entre la confirmation et l'envoi fait refuser au lieu de partir sans avoir été nommé. Les options de la façade sont
  requises, chaque porte dit les siennes.
- **Claude lit la forme `vers_mba`** dans la description de `create_scenario`, et un test exige que chaque forme que la
  recette lit y soit dite.
- **Ce qui est gardé est dit tel quel** : un outil de plus ou de moins, ou devenu irréversible, fait refuser le clic ; le
  texte d'un outil ne fait pas partie de la page et part tel qu'il est au clic.

### Le bloc « Envoyer au MBA » dans la recette

La recette des scénarios apprend la forme `{ "vers_mba": {} }`, terminale comme `humain` et sans réglage (le bloc n'en a
pas) : `recette.ts` (le type, la lecture, le schéma annoncé), `recette-graphe.ts` (la compilation, la relecture, qui refuse
un tel bloc suivi d'une suite), sans toucher aux empreintes des recettes existantes. Aucune garde d'offre, comme la palette
de la console : éteint, le bloc passe la conversation à l'équipe. `tests/parite-editeur.test.ts` le retire de
`TYPES_HORS_RECETTE`, la description de `get_scenario` cesse de le nommer, et la table des offres supérieures n'a plus de
`quoi` pour l'agent de Meta.

### Tests

`tests/mise-en-ligne-agent-meta.test.ts` : l'aperçu lu et nommé, le oui préparé (relevé, récapitulatif, bouton),
le plan vide refusé, le clic qui exécute par la façade, le plan changé refusé au clic, un geste non montré refusé sous le
verrou, le plan plus court accepté, le bail prolongé à chaque geste et la publication arrêtée quand il est perdu, la
fonction d'offre relue à l'exécution, 360dialog. `tests/mba-publication-orchestration` (ou son équivalent) pour `attendu`
et le crochet avant chaque geste. L'intégration du dépôt pour `prolonger`. `web/lib/mba-outils.test.ts` pour
`gestesImprevus`. Les recettes : un aller-retour `vers_mba` (compilé, relu à l'identique), refusé avec une suite ou une
clé de trop. La parité : les deux routes servies, plus aucun `quoi` pour l'agent de Meta.

### Méthode et essai réel

Implémenteur, une relecture indépendante, mutations : la publication touche les clients et ne se rattrape pas. Essai réel
348 sur la SANDBOX : l'aperçu lu, une publication préparée, cliquée par Julien, ses gestes relus chez Meta ; un scénario
au seul bloc « Envoyer au MBA » écrit par Claude, relu dans la console.
