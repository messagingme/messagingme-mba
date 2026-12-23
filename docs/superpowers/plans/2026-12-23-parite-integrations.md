# Parité des deux CSM, lot 10 : HubSpot, Shopify et WooCommerce, réglés par le CSM de la console

## Le constat

Après le lot 9, neuf écritures de ces trois outils restent dans `ECRITURES_A_CARTOGRAPHIER` (`src/csm/console/cibles.ts`) :
le CSM de la console les fait faire à la personne, alors que Claude Code les fait lui-même. Le branchement et le
débranchement, eux, restent des gestes de la personne dans les deux.

## Les écritures du lot (neuf)

`create_hubspot_line`, `set_hubspot_line`, `set_hubspot_features`, `set_hubspot_fields`, `set_hubspot_inbox`,
`set_hubspot_sync`, `set_shopify_message`, `set_woocommerce_automation`, `withdraw_shopify_consent`.

## Tâche 1 : les cartographier

| Écriture | Écran | Entouré |
|---|---|---|
| une automation HubSpot créée ou réglée | Scénario > Automation > HubSpot | sa ligne |
| les fonctions HubSpot | Tools > Intégrations, le volet HubSpot | la fonction, si une seule change ; sinon leur liste |
| les champs importés | le même volet | les champs choisis |
| la boîte de l'Inbox HubSpot | le même volet | son bloc |
| la pause ou la reprise de la synchro | l'Accueil | la ligne de synchro du numéro réglé, jamais celle d'un autre |
| un message Shopify | Scénario > Automation > Shopify | sa ligne |
| un message WooCommerce | Scénario > Automation > WooCommerce | sa ligne ; l'attestation seule, sa case |
| l'attestation Shopify retirée | Scénario > Automation > Shopify | sa case |

L'écran que rend l'outil MCP doit être celui où le réglage se voit, sinon la page ouverte ne se relit pas :
`set_hubspot_sync` (l'Accueil) et `set_woocommerce_automation` (son écran d'automations) rendent aujourd'hui l'écran des
intégrations. Le lien est corrigé pour Claude Code aussi.

Les exclusions reçoivent leur bouton : supprimer une automation HubSpot, débrancher Shopify, WooCommerce, Klaviyo ou HubSpot
(l'interrupteur de l'Accueil, qui propose « Déconnexion complète »).

Trois écrans déclarent une saisie que la règle des champs touchés ne voit pas (`NON_ENREGISTRE`) : les champs HubSpot cochés
et pas enregistrés, l'étape de choix des fonctions avant « Valider », et le formulaire « Ajouter » d'une automation HubSpot.

## Tâche 2 : les accords

- 🔴 **Allumer un message qui part à de vrais clients attend un clic** (raison neuve, `allumage`), comme allumer une automation
  passe par la page du oui : `set_shopify_message` (allumé par défaut), `set_woocommerce_automation` et `set_hubspot_line`.
  L'éteindre est direct, comme pour une automation.
- **Ce clic vaut l'attestation du marchand** quand l'appel la porte (`customers_consent_attested`) : l'accord la montre, comme
  celui d'un rattrapage des commandes. Aucune question de plus (décision de Julien : l'attestation du marchand suffit).
- **Ce qui remplace ou retire sans retour simple** (`ecrasement`, une phrase par outil) : le premier message d'une automation
  éteinte, la liste entière des champs HubSpot, « Créer des tâches » (il vaut pour tout le portail, donc pour d'autres
  espaces), et l'attestation retirée, qui éteint les messages.
- L'accord nomme l'automation visée : l'appel n'en porte qu'un identifiant ou une clé.
- Tout le reste est direct : créer une automation HubSpot (éteinte), une fonction, la boîte de l'Inbox, la synchro.
- `list_hubspot_lines` entre dans `LECTURES_SANS_TIERS` : la lire faisait demander un accord à l'écriture suivante.

## Tâche 3 : la méthode et le panneau

Les libellés du panneau, dans les sept langues, et une consigne de la variante console de la méthode. La variante de Claude
Code ne change pas.

## Tests

Les cibles, les accords et leur attestation, le nom montré, les écrans des outils, les exclusions, la liste figée des outils,
les libellés, un e2e des repères et des saisies retenues. Gardes vues rouges par mutation ; avant le push : typecheck, lint,
auto-attaque, la suite racine, la suite et l'e2e de `web/`.

## Déploiement

Sans migration : l'API et la console. L'écran part au push, avant l'API : il porte des repères et des phrases que l'API
d'avant n'emploie pas. Le plugin ne change pas.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ces réglages font partir des messages
facturés à de vrais clients, que l'attestation engage le marchand, et que leurs gardes (l'accord) ne se voient pas au
compilateur.

**Essai réel qui clôt :** Julien, dans la console de la SANDBOX, sans toucher au portail HubSpot commercial : « allume la
confirmation de commande Shopify », « éteins-la », « crée une automation HubSpot lancée par un workflow », « supprime-la »,
« débranche ma boutique Shopify » ; à chaque fois le bon écran s'ouvre, l'accord dit ce qui part, et la ligne, ou le bouton à
cliquer, est entourée.
