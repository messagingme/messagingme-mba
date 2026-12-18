# Parité des deux CSM, lot 4 : la campagne de bout en bout, plan d'exécution

## Le constat

Julien, le 2026-12-18 : « il faut absolument qu'il sache faire des campagnes avec tout ce que ça peut comporter : d'abord
créer un template, éventuellement le mettre dans un scénario (et donc demander ce que la personne veut dans son scénario),
puis créer la campagne, choisir l'audience (en proposant les différentes possibilités), puis lancer la campagne ». Puis,
le même jour : l'audience s'affine avec les critères de Shopify quand le client l'a branché (« ou pas ») ; et « une
sous-recette, comment créer des scénarios conversationnels un peu sophistiqués : le client appuie sur le bouton, ça
enregistre une étiquette, puis ça répond, et là il y a deux choix (des réponses rapides) dont l'un ouvre un appel d'API
pour aller chercher une info dans un système ; il faut écouter le client sur ce qu'il veut et la machine fait le
scénario en fonction, et éventuellement le rajoute à un template initial qui fera l'objet d'un envoi de campagne ».

- Les outils existent : `create_template` et `get_template_status`, les scénarios (`create_scenario`, `simulate_scenario`,
  `propose_go_live`), `find_contacts` et ses critères (étiquettes, segments enregistrés, champs, clics, réponses,
  inactivité, achats Shopify et WooCommerce, segments Klaviyo, pays), `prepare_campaign` (un modèle ou un scénario, une
  date, le rythme, les heures d'ouverture, qui répond), le bouton du oui, `get_campaign_stats`. La famille des campagnes
  est cartographiée dans la console depuis le 2026-12-17.
- Mais aucune des sept recettes n'est une campagne : hors de la boutique Shopify, le CSM l'improvise hors du catalogue,
  sans ce parcours. Et cinq écritures du chemin restent fermées au CSM de la console (il les fait faire) :
  `update_template`, `duplicate_scenario`, `add_media`, `cancel_scheduled_publication`, `set_contacts_consent`.

## Tâche 1 : la recette `campagne` (`src/csm/besoins/campagne.ts`, au catalogue)

Le parcours de Julien, dans son ordre, pour les deux CSM (la console et Claude Code) :

1. **Le message.** Ce qu'elle veut dire (l'objectif, l'offre, le lien), puis le modèle : un modèle approuvé qui convient
   se reprend, sinon le CSM le crée (`create_template`) avec sa catégorie, dit le prix de Meta lu dans l'outil et
   l'attente de l'approbation, et suit son état (`get_template_status`) ; refusé, il le corrige (`update_template`).
2. **La suite, s'il le faut.** Si le message a des boutons de réponse, le CSM demande ce qui doit se passer derrière
   chacun, une question à la fois, et construit le scénario (brouillon, simulation, page du oui) qui s'ouvre sur ce
   modèle ; la campagne lancera ce scénario.
3. **L'audience, proposée.** Le CSM lit ce que l'espace permet (étiquettes, segments enregistrés, champs, envois passés,
   et les outils branchés : `get_shopify_state`, `get_woocommerce_state`, `get_klaviyo_state`). Une boutique ou Klaviyo
   branchés AFFINENT les audiences de leurs critères (commandes, montant dépensé, a acheté ou non tel produit, jours
   depuis la dernière commande, collections, étiquettes et segments Shopify, segments Klaviyo) ; sans eux, les critères
   de Messaging Me. Il propose les deux ou trois audiences qui collent à l'objectif, CHACUNE AVEC SON
   NOMBRE (`find_contacts`), le consentement marketing appliqué pour un modèle marketing ; la personne choisit (c'est la
   question qui départage, pas une option poussée). Une audience qu'elle veut garder devient un segment enregistré.
4. **La campagne.** Préparée (`prepare_campaign`) avec le coût estimé (le prix de la catégorie fois le nombre), maintenant
   ou à une date, aux heures d'ouverture si elle le veut, et qui répond aux réponses (l'équipe, ou l'agent IA).
5. **Le lancement.** Le bouton « Envoyer à N contacts » (ou « Programmer ») entouré ; rien ne part sans son clic. Après,
   les premiers envois et les chiffres (`get_campaign`, `get_campaign_stats`).

Les niveaux : « Un message » (le modèle envoyé à l'audience, les réponses à l'équipe) ; « Avec une suite » (le modèle à
boutons et son scénario) ; les réponses confiées à l'agent IA quand l'espace en a un actif. Deux cas types, les
limites (une campagne part une fois ; le marketing ne part qu'aux consentants ; Meta peut reclasser un modèle ; le prix
est celui de Meta), les fiches `lancer-une-campagne` et `modele-ou-scenario`. Les constantes partagées avec la boutique
Shopify (`GESTE_CLIC_CAMPAGNE`, `LIMITE_CAMPAGNE_UNE_FOIS`, `LIMITE_OFFRE_MARKETING`) se réutilisent, jamais recopiées.

## Tâche 1 bis : la sous-recette, le parcours de conversation (`src/csm/besoins/parcours-conversation.ts`)

Un besoin à part entière, qui sert seul (« je veux que, quand le client appuie sur ce bouton, … ») ou dans la campagne
(son niveau « Avec une suite » y renvoie) :

- **Écouter, branche par branche.** Pour chaque bouton ou chaque réponse, ce qui doit se passer, une question à la fois,
  jusqu'au bout de chaque branche ; le CSM redit le parcours en clair (un schéma en liste) avant de construire.
- **Traduire chaque souhait en étape de la recette** (`create_scenario`) : une étiquette (`action`), un message, des
  réponses rapides (trois au plus) ou un menu, une question qui range la réponse dans un champ, une condition, un appel
  d'API (`appel_api`, sa réponse dans un champ JSON, puis `extraire` vers les champs que la suite lit), l'équipe ou
  l'agent IA. Les bornes de la recette se disent au moment où elles mordent (la fenêtre de 24 heures après une longue
  attente, trois réponses rapides, un modèle pour reprendre contact).
- **L'appel d'API d'abord** : le système et l'information à lire ; un appel déclaré se reprend (`list_connector_calls`),
  sinon le CSM déclare le système et l'appel (`create_connector_system`, `create_connector_call`), la personne colle sa
  clé elle-même, et l'appel se teste (`test_connector_call`) avant d'entrer dans le scénario.
- **Construire et prouver** : le brouillon, la simulation de deux chemins (`simulate_scenario`), le lien d'essai au
  téléphone proposé, puis la page du oui ; s'il doit partir en campagne, il s'ouvre sur le modèle approuvé, et la
  campagne de scénario le lance.

## Tâche 2 : les cinq écritures du chemin, cartographiées (`src/csm/console/cibles.ts`)

`update_template` (la ligne du modèle), `duplicate_scenario` (le scénario copié), `add_media` (la médiathèque),
`cancel_scheduled_publication` (le scénario), `set_contacts_consent` (sa page du oui). Chacune sort de
`ECRITURES_A_CARTOGRAPHIER` vers sa cible, ou vers `ECRITURES_SANS_CIBLE` avec sa raison ; une cible qui demande un
repère neuf dans la console l'ajoute avec son e2e.

## Tâche 3 : la vue produit, la compétence, le plugin

`features.md` (le CSM sait mener une campagne et construire un parcours de conversation), la fiche `se-faire-accompagner` si elle liste les besoins, la compétence
`accompagner` régénérée sous son plafond de 20 000 caractères (les lignes d'index des deux besoins neufs se paient ailleurs, sans
retirer de règle), le plugin monté d'une version, la vitrine régénérée.

## Tests

Les deux recettes passent les tests du catalogue (déclencheurs, questions, niveaux, outils connus, offre dérivée, fiches
existantes, cas types) ; le parcours dans l'ordre (le modèle avant la campagne, l'audience comptée et choisie, affinée par la boutique quand elle
est branchée, le bouton) ; la sous-recette (chaque étape de la recette de scénario nommée, l'appel d'API testé avant d'entrer
dans le scénario) ;
les cinq cibles ; le plafond de la compétence publiée. Gardes vues rouges par mutation ; avant le push : typecheck, lint,
auto-attaque, la suite, et `web/` si un repère y change.

## Déploiement

Sans migration : l'API, puis la publication du plugin, puis `aide:charger` si une fiche a changé.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ce parcours mène à des
envois réels et facturés à des clients, et que ses invariants ne se voient pas au compilateur : le modèle approuvé
avant la campagne, le consentement marketing, le nombre dit avant le clic, rien qui parte sans le bouton.

**Essai réel qui clôt :** Julien, dans la console d'un espace de test en Pro qui a des contacts : « je veux faire une
campagne pour annoncer notre nouvelle offre, et quand le client appuie sur « Ça m'intéresse », l'étiqueter et lui
proposer deux choix », jusqu'au bouton entouré, puis son clic, le message reçu sur son téléphone et le parcours suivi ;
la même demande à Claude Code. Pas de mesure au banc (décision de Julien).
