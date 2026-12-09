# CSM virtuel, lot 7 : les statistiques de l'Entreprise et « Mes tableaux » en outils (livraison 7.12)

Suite du lot 7, après la chaîne WhatsApp (livraison 7.11, `docs/superpowers/plans/2026-12-08-csm-lot7-chaine.md`). Huit
routes de la fonction d'offre `performance_lab` (l'Entreprise) n'ont pas d'outil (`tests/parite/offres-superieures.ts`,
`STATS` et `RAPPORTS`) : cinq lectures des statistiques (l'analyse des conversations, les mesures d'un scénario) et les
trois routes des tableaux enregistrés d'Analytics > Mes tableaux. Aucune décision de Julien n'est nécessaire : ce sont des
lectures et des sélections d'écran, servies comme la console les sert.

## Ce qui sert déjà

`get_conversation_insights` (fonction `analyse`, décision du 2026-10-13) lit DÉJÀ la synthèse (`getSummary`) et les
journées (`joursAnalyse`) : les routes `GET /stats/conversations` et `GET /stats/conversations/jours` lui reviennent. Le
damier « satisfaction x urgence » (`GET /stats/conversations/nuage`, `getNuageQualitatif`) rejoint sa réponse : 121 cases
au plus, la même page de l'écran.

## Livraison 7.12 : six outils et le damier

| Outil | Route servie | Nature |
|---|---|---|
| `get_conversation_insights` (complété) | `GET /stats/conversations`, `/jours`, `/nuage` | lecture : la synthèse, les journées, et le damier en plus |
| `list_analyzed_conversations` | `GET /stats/conversations/list` | lecture : les conversations analysées de la période, une par une, filtrables (sentiment, intention, action suggérée, sujet), 50 au plus |
| `get_scenario_stats` | `GET /stats/workflow/:workflowId` | lecture : les compteurs d'un scénario, bloc par bloc (envoyés, échecs, délivrés, lus, réponses, clics), chacun avec sa clé |
| `list_scenario_reports` | `GET /workflow-reports` | lecture : les tableaux enregistrés (scénario, nom, mesures retenues) |
| `create_scenario_report` | `POST /workflow-reports` (sans `id`) | écriture : un tableau neuf |
| `update_scenario_report` | `POST /workflow-reports` (avec `id`) | écriture : renommer, ou remplacer le scénario et ses mesures |
| `delete_scenario_report` | `DELETE /workflow-reports/:id` | écriture : le tableau retiré, aucun chiffre perdu (un tableau n'en garde pas) |

Fonction `performance_lab`, comme leurs routes ; les écritures au nom d'une personne (`exigePersonne`), comme les
segments enregistrés, et l'écran `/dashboard/tableaux`.

### Les mêmes lectures que la console

- `list_analyzed_conversations` appelle `listAnalyzed` sur le MÊME magasin que la route, avec ses filtres validés sur les
  MÊMES énumérations (`SENTIMENTS`, `INTENTS`, `ACTIONS` du schéma de l'analyse) et le sujet borné à 120 caractères.
  Toute borne appliquée est annoncée dans le schéma.
- `get_scenario_stats` appelle `getWorkflowNodeCounts` du câblage de la route (`chiffres.route`), et lit le scénario par
  `getById` de l'éditeur, tous rayons, comme l'écran Mes tableaux (`listWorkflows(..., 'tous')`) : un identifiant inconnu
  est un refus, pas une liste vide. Chaque compteur porte sa clé (`bloc|nature[|choix]`), celle que l'écran enregistre.

### Les tableaux enregistrés

Un tableau garde une SÉLECTION (le scénario, le nom, les mesures), jamais des chiffres. La console ne fait pas autorité sur
le libellé enregistré : elle le re-dérive de la clé à l'affichage. Les outils prennent donc des CLÉS de mesure, vérifiées
avant l'écriture : la forme `bloc|nature[|choix]`, une nature connue (`sent`, `failed`, `delivered`, `read`, `reply_text`,
`reply_button`, `url_click`), un choix exigé par un clic et refusé ailleurs (sauf la pièce reçue et le STOP d'une
réponse), et un bloc qui ENVOIE (template, message rapide, question, formulaire, RCS, e-mail) du graphe publié du
scénario. La liste des blocs qui envoient est tenue égale à celle de la console (`estMesurable`) par un test. Le magasin
et ses refus restent ceux de la route (nom unique, identifiant inconnu).

## Tests

- `tests/mcp-performance-lab.test.ts` : la liste analysée filtrée et bornée, un filtre hors énumération refusé ; les
  compteurs d'un scénario avec leurs clés, un scénario inconnu refusé ; un tableau créé, renommé, remplacé et supprimé par
  le MÊME magasin ; chaque refus de clé (forme, nature, choix, bloc absent, bloc qui n'envoie rien, scénario non publié) ;
  le nom déjà pris dit ; la parité des blocs qui envoient avec la console.
- `tests/mcp-chiffres.test.ts` (ou son voisin) : le damier dans `get_conversation_insights`.
- Les registres habituels (catalogue, familles, descriptions courtes, annotations, offres supérieures, inventaire des
  rayons, plugin, doc publique).

## Méthode de livraison

**En direct**, puis une relecture indépendante en fin de lot et des mutations, parce que rien ici n'emprunte un chemin
d'envoi ni de paiement : des lectures, et des tableaux qui ne gardent qu'une sélection d'écran, réversibles d'un clic. Le
seul invariant est l'isolation entre espaces, tenue par le magasin et vérifiée par les tests. L'essai réel, sur la
SANDBOX : le damier et une liste analysée lus ; les compteurs d'un scénario qui a tourné ; un tableau créé depuis ces
clés, vu dans Analytics > Mes tableaux, renommé, puis supprimé.
