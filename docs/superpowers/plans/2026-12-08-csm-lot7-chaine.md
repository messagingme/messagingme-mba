# CSM virtuel, lot 7 : la chaîne WhatsApp en outils (livraison 7.11), et Salesforce et Batch exclus

Suite du lot 7, après HubSpot (livraisons 7.8 à 7.10, `docs/superpowers/plans/2026-12-08-csm-lot7-hubspot.md`). Douze
routes de la chaîne WhatsApp (menu Chaîne, pilotée par Channels Me, fonction d'offre `chaines`) n'ont pas d'outil
(`tests/parite/offres-superieures.ts`, `CHANNELS_ME`). Une livraison, **7.11**, et deux familles qui sortent du lot 7 sans
outil : Salesforce (5 routes) et Batch (3 routes).

## Décisions de Julien (2026-12-08)

1. **Salesforce et Batch n'ont pas d'outils** : ils restent dans la console seule. Leurs huit routes sortent du lot 7 par
   une exclusion écrite (`exclue(...)`), et leurs noms restent hors de la doc publique (`OUTILS_TIERS`).
2. **Un post publié par Claude part AU OUI** : Claude prépare le post (texte, image, bouton), un administrateur clique
   « Publier » sur la page du oui ; rien ne part sans ce clic. Le post part à TOUS les abonnés, sans retour possible.
3. **Le bouton « Discuter » d'un lien** (son automation compagnon, qui lance un scénario quand un abonné appuie) s'allume
   et s'éteint EN DIRECT, comme les automations HubSpot.

Réglés par précédent, sans arbitrage :
- les identifiants de Channels Me passent par l'outil, comme la clé de Klaviyo et celle du RCS (`connect_rcs_channel`) :
  essayés, puis gardés chiffrés, jamais rendus ; un secret collé dans la conversation se signale une fois, sans plus ;
- débrancher la chaîne part en direct, comme l'interrupteur de l'Accueil (les boutons déjà parus gardent leur effet) ;
- la demande d'activation part en direct, sous le MÊME plafond que la route (trois par minute et par personne).

## Livraison 7.11 : neuf outils et un geste de la page du oui

| Outil | Route servie | Nature |
|---|---|---|
| `get_channel_state` | `GET /channels-me/connection` | lecture : la connexion (jamais ses secrets), l'organisation et les chaînes lues en direct, `distant` |
| `connect_channel` | `PUT /channels-me/connection`, `POST /channels-me/connection/test` | écriture : les identifiants essayés chez Channels Me (deux lectures), puis enregistrés et marqués vérifiés ; refusés, rien n'est enregistré |
| `disconnect_channel` | `DELETE /channels-me/connection` | écriture destructive : les identifiants oubliés, rien d'autre |
| `list_channel_links` | `GET /channels-me/links`, `GET /channels-me/links/conversations` | lecture : les liens (phrase, scénario, lien `wa.me` prêt, bouton allumé ou non) et combien de personnes ont envoyé leur message |
| `create_channel_link` | `POST /channels-me/links` | écriture : un lien et son automation compagnon, éteinte jusqu'au premier post |
| `set_channel_link` | `POST /channels-me/links/:id/enable`, `/disable` | écriture : le bouton allumé ou éteint, en direct |
| `list_channel_posts` | `GET /channels-me/posts` | lecture : les posts parus et leur statut lu en direct |
| `prepare_channel_post` | `POST /channels-me/posts` | écriture au oui : le post préparé, publié au clic (geste `publication_chaine`) |
| `request_channel_activation` | `POST /channels-me/activation-request` | écriture : la demande d'activation de la chaîne, à l'équipe |

Tous de fonction `chaines`, au nom d'une personne (`exigePersonne`), comme les écritures de l'écran, réservées aux
administrateurs (`forbidNonAdmin`) ; les lectures aussi, comme les autres intégrations.

### Les mêmes fonctions que la console

Les handlers se vident dans des fonctions communes (`src/http/channels-me.ts`), appelées par la route et par l'outil :
la lecture de la connexion, l'enregistrement et l'essai des identifiants, la liste des liens (avec leur `wa.me` prêt), la
création d'un lien et le basculement de son bouton, la liste des posts avec leur statut. La création d'un lien et la
publication gardent leurs gardes, dans `src/channels-me/publication.ts` (phrase exploitable, ni mot d'arrêt ni mot de test,
ni conflit ni phrase déjà vue ; connexion, lien, scénario publié, numéro). Le limiteur de la demande d'activation sort
de la route et devient une dépendance, le MÊME objet pour la route et pour l'outil. Le câblage sort les dépendances en
constante (`depsChannelsMe`), le même objet pour la route, l'outil et la page du oui.

### Le geste « Publier sur la chaîne » (page du oui)

Sur le modèle de `suppression_widget` (`src/mise-en-ligne/envois.ts`) : une demande `publication_chaine` (le texte, l'image
en `https`, le lien du bouton), relevée à la préparation PUIS au clic (la connexion, le lien et son scénario publié, le
numéro) ; le récapitulatif montre le post tel qu'il partira (le texte, le lien `wa.me` ajouté par le bouton, l'image, la
phrase et le scénario du bouton) et dit qu'il part à tous les abonnés sans retour possible. Au clic, la MÊME
`publier` que la route. Le texte final se compose par UNE fonction (`texteDuPost`, sortie de `publier`), pour que le
récapitulatif montre exactement ce qui part.

🔴 **Jamais deux fois.** Channels Me n'a pas de clé d'idempotence, et une exécution coupée APRÈS la publication et AVANT
que son résultat soit noté se reprend (`executer`, `src/mise-en-ligne/mise-en-ligne.ts`). L'exécution lit donc d'abord les
messages de la chaîne : un message au MÊME texte final, paru depuis le clic, veut dire « déjà publié », et rien ne repart.
Une lecture qui échoue est une panne : rien ne part, la mise en ligne reste acceptée, un administrateur la reprend. Une
publication à la réponse perdue (`delivrance_ambigue`) est un refus qui dit de regarder la chaîne avant de recommencer.

### Salesforce et Batch

Dans `tests/parite/offres-superieures.ts`, `SALESFORCE` et `BATCH` deviennent des exclusions qui citent la décision. Rien
d'autre ne change : leurs écrans, leurs routes et le test `OUTILS_TIERS` restent.

### Tests

- `tests/mcp-chaine.test.ts` : la connexion lue sans ses secrets (et lisible même quand Channels Me ne répond pas) ; des
  identifiants essayés puis gardés, refusés sans rien écrire ; débrancher ; un lien créé éteint, chaque garde de phrase
  dite ; le bouton allumé puis éteint, un lien d'un autre espace inconnu ; les posts et leur statut ; la demande
  d'activation sous le plafond partagé.
- `tests/mise-en-ligne-chaine.test.ts` : le geste relevé (connexion, lien, scénario publié, numéro), le récapitulatif qui
  montre le texte final, le clic qui publie par la MÊME fonction, une reprise qui trouve le post déjà paru et ne republie
  pas, une lecture des messages en panne qui ne publie rien, la réponse perdue dite, un post changé depuis le clic refusé.
- Les routes gardent leurs tests (`tests/channels-me*.test.ts`), réécrits sur les fonctions communes.

### Méthode de livraison

**Implémenteur par livraison** (moi), une relecture indépendante et des mutations : un post part à toute une chaîne sans
retour possible, et le geste de la page du oui est un chemin que la production emprunte. L'essai réel, sur la SANDBOX : la
connexion lue ; un lien créé éteint vers un scénario de test, son bouton allumé puis éteint ; un post préparé, montré à
Julien, publié par SON clic sur la chaîne de test, puis relu dans la liste des posts (s'il n'y a pas de chaîne de test
reliée, l'essai s'arrête à la préparation, et Julien dit s'il en relie une).
