# CSM virtuel, lot 7 : HubSpot en outils (livraisons 7.8 et 7.9)

Suite du lot 7 (`docs/superpowers/plans/2026-12-04-csm-lot7-agent-meta.md`) : l'ordre validé par Julien met HubSpot
après le RCS, fini le 2026-12-08 (7.6 et 7.7). Dix-sept routes de la console n'ont pas d'outil : sept ouvertes au Pro
(`tests/parite/adresses.ts`, `lot7('HubSpot')`) et dix réservées à l'Entreprise (fonction d'offre `crm`,
`tests/parite/offres-superieures.ts`, `HUBSPOT`). Deux livraisons :

- **7.8 « Relier, régler, couper »** : la connexion, les fonctions, l'Inbox, la synchro du numéro, la déconnexion.
- **7.9 « Les automations, les champs et les listes »** : les lignes et leur premier message, les étapes de vente, les
  champs importés, l'import d'une liste.

## Décisions de Julien (2026-12-08)

1. Une ligne HubSpot (étape de vente, rendez-vous, workflow) s'allume EN DIRECT depuis Claude, comme Shopify et
   WooCommerce, sans page du oui.
2. Les interrupteurs du choix des fonctions s'allument EN DIRECT, ceux qui ouvrent un envoi ou un accès compris (action
   de workflow, automations, réponse depuis la carte, modèles), et l'Inbox aussi.
3. « Créer des tâches », qui vaut pour TOUT le portail (donc pour les autres espaces qui le partagent), se règle depuis
   Claude : la description de l'outil le dit, et Claude demande avant de le changer.

Réglés par précédent, sans arbitrage :
- la déconnexion, la pause et la reprise de la synchro partent en direct, comme le bouton de l'Accueil,
  `disconnect_klaviyo` et `disconnect_rcs_channel` ;
- l'import d'une liste se fait comme dans la console (fiches consentantes, source `hubspot_list`, décision du
  2026-08-15), avec l'annonce et le `delete_oldest` de `import_contacts` quand il purgerait les plus anciens ;
- le premier message d'une ligne se règle par un outil, comme `set_shopify_message` pour Shopify.

## Livraison 7.8 : six outils

| Outil | Route servie | Nature | Fonction |
|---|---|---|---|
| `get_hubspot_state` | `GET /hubspot/inbox` | lecture : portail, fonctions, synchro du numéro, Inbox | `console` |
| `connect_hubspot` | `POST /hubspot/install-link` | écriture : un lien d'installation ou de ré-autorisation | `crm` |
| `set_hubspot_features` | `PUT /hubspot/choix` | écriture | `console` |
| `set_hubspot_inbox` | `PUT /hubspot/inbox` | écriture | `console` |
| `set_hubspot_sync` | `PATCH /phone-numbers/:phoneNumberId/hubspot` (pause, reprise) | écriture | `console` |
| `disconnect_hubspot` | `POST /hubspot/deconnexion`, et le même PATCH en `action: disconnect` | écriture destructive | `console` |

Tous au nom d'une personne (`exigePersonne`), comme Shopify, WooCommerce, Klaviyo et le RCS. Restent sans outil :
`PATCH /settings/hubspot-actif` (plomberie d'écran : l'affichage du bloc HubSpot de l'Accueil) et
`PATCH /settings/hubspot-lists` (la route d'avant le lot 1bis, qu'aucun écran n'appelle plus : les listes se règlent
par le choix des fonctions, qui juge l'offre).

### Les mêmes fonctions que la console

La logique écrite dans les handlers sort en fonctions partagées, appelées par la route ET par l'outil, sans rien changer
de ce que la route répond (codes, phrases, journal) :
- le choix des fonctions (`src/http/hubspot-choix.ts`) ; `choixEnVigueur` rend aussi `passage` et `injoignable`, pour
  qu'un champ omis par l'outil garde sa valeur ;
- l'Inbox, sa lecture et son branchement (`src/http/hubspot-inbox.ts`) ;
- la déconnexion du portail et la bascule de la synchro (`src/http/account.ts`) ; le PATCH lit son corps par un schéma
  exporté, pour la parité des champs, avec les mêmes refus ;
- le lien d'installation, sa liste blanche et son journal (`src/http/hubspot-install.ts`).

Le câblage (`src/index.ts`, fichier PARTAGÉ : annonce aux sessions voisines, commit en plomberie) sort en constantes les
dépendances de ces routes, données aux routes et au serveur MCP. Sans connecteur configuré, les outils refusent avec la
raison, comme les routes qui ne sont alors pas montées.

### Tests

- `tests/mcp-hubspot.test.ts` : chaque outil sur des faux dont les méthodes lisent `this` ; un champ omis garde sa
  valeur ; l'offre n'est jugée qu'à l'allumage ; `create_tasks` ne part que s'il est donné, et son échec se dit ; un
  connecteur en réveil rend un refus à retenter ; une déconnexion refusée par le connecteur ne coupe rien en base ; la
  reprise enfile le rattrapage ; un espace sans connecteur configuré est refusé avec sa raison.
- Les routes gardent leurs tests (`tests/hubspot-*.test.ts`, `tests/account*.test.ts`) : mêmes codes, mêmes phrases.
- Les gardes du dépôt : catalogue, familles du plugin, `FONCTION_DES_OUTILS`, annotations, parité des adresses, des offres
  supérieures et des champs, doc générée, tarifs de la vitrine.

### Méthode de livraison

**Implémenteur par livraison** (moi), une relecture indépendante et des mutations : les outils règlent des fonctions qui
écrivent aux clients et ouvrent un portail tiers, et la livraison retouche des routes de production et le câblage
partagé. L'essai réel qui la clôt, sur la SANDBOX depuis Claude Code : `get_hubspot_state` dit ce que montre Tools >
Intégrations > HubSpot ; `set_hubspot_features` bascule une fonction sans effet sur les clients, puis la remet ;
`set_hubspot_sync` met en pause puis reprend ; `connect_hubspot` rend un lien, jamais cliqué. `disconnect_hubspot` ne se
joue qu'avec l'accord de Julien : il révoque le jeton si l'espace est le dernier relié au portail.

## Livraison 7.9 : les automations, les champs et les listes (Entreprise, `crm`)

| Outil | Route servie | Nature |
|---|---|---|
| `list_hubspot_lines` | `GET /hubspot/lignes`, `GET /hubspot/deal-stages` | lecture |
| `create_hubspot_line` | `POST /hubspot/lignes` | écriture : la ligne naît éteinte, son scénario publié |
| `set_hubspot_line` | `PUT /hubspot/lignes/:id`, et le premier message de la ligne | écriture |
| `delete_hubspot_line` | `DELETE /hubspot/lignes/:id` | écriture destructive |
| `get_hubspot_fields` | `GET /hubspot/champs` | lecture |
| `set_hubspot_fields` | `PUT /hubspot/champs` | écriture |
| `list_hubspot_lists` | `GET /hubspot/lists` | lecture |
| `import_hubspot_list` | `POST /hubspot/import` | écriture |

Le premier message d'une ligne réutilise la mécanique de Shopify (`brancherLePremierBloc`, le bloc verrouillé), adaptée
au rayon `hubspot` ; le détail, ses tests et son essai réel s'écrivent à l'ouverture de la livraison, sur la même méthode.
