# Intégration WooCommerce : conception (2026-12-04)

Décisions de Julien du 2026-12-04 : compléter l'offre (aucun client n'attend) ; une v1 limitée aux commandes, sans
extension à installer chez le marchand ; le branchement par Claude Code (toutes les offres) et par la console (Pro et
au-delà) ; la construction B (tables à part, commandes dans les tables communes) ; « Commande expédiée » déclenchée par
le passage à « Terminée » ; l'essai réel sur une boutique d'essai à créer. Après la relecture d'un constructeur : contre
le hameçonnage, l'espace nommé sur l'écran de WordPress et un e-mail à la boutique après le branchement (la Free garde
le branchement par Claude Code) ; les achats WooCommerce sur la fiche et dans l'agent IA, au lot 3.

## Intention

Un marchand WooCommerce veut ce qu'un marchand Shopify a déjà : ses clients reçoivent leur confirmation de commande et
leur avis d'expédition sur WhatsApp, ses commandes passées remplissent ses fiches, et il cible ses campagnes par ce que
ses clients ont acheté. Il branche sa boutique en un clic, depuis Claude Code ou la console, sans rien installer dans son
WordPress. Pour nous, c'est une intégration de plus au catalogue (vitrine, aide, Claude), au format de Shopify, et le
chemin que PrestaShop suivra plus tard.

## Objectifs

- Brancher une boutique WooCommerce en un clic : l'adresse de la boutique, « Approuver » dans WordPress, et c'est
  branché, depuis Claude Code (toutes les offres, Free comprise) ou depuis Tools > Intégrations (Pro et au-delà).
- Deux automations, « Commande payée » et « Commande expédiée », au format des automations Shopify : une ligne, un
  interrupteur, un scénario dont le premier message est un template approuvé, des messages standard créés au branchement,
  éteintes tant que le marchand ne les allume pas.
- L'attestation du consentement des clients, la phrase de Shopify, historisée, exigée pour allumer.
- Le rattrapage des commandes passées, qui crée les fiches des acheteurs comme celui de Shopify.
- Les critères de commande (nombre, montant, dernière commande, produits achetés) et le chiffre attribué pour une
  boutique WooCommerce, sans réécrire leurs lecteurs.

## Non-objectifs

- Le panier abandonné et le bouton « Reprendre mon panier » : ils exigent une extension WordPress à nous (le panier vit
  dans la session du visiteur, l'API REST ne le voit pas). C'est la v2.
- Toute extension WordPress, et sa publication sur wordpress.org.
- PrestaShop (même chemin plus tard, avec un module).
- L'import des clients abonnés : WooCommerce n'a aucun champ d'abonnement natif. Le rattrapage le remplace.
- Les catégories de produits et les étiquettes de clients dans les segments (l'équivalent des collections et des
  étiquettes Shopify).
- Les demandes RGPD transmises par la plateforme : WooCommerce n'en transmet aucune. Le marchand efface la fiche dans
  Contacts, comme pour une boutique Shopify branchée depuis la console.
- La preuve par UTM du chiffre attribué, sauf si la mesure le permet (« Ce qui reste au constructeur »).
- Plusieurs boutiques par espace, WordPress multisite, la place de marché de WooCommerce.

## Anti-objectifs (raté même si ça marche)

- 🔴 Une confirmation envoyée deux fois : WooCommerce peut livrer plusieurs `order.updated` pour une même commande, et la
  relecture de sûreté repasse sur des commandes déjà vues.
- 🔴 Des messages partis en rafale et en retard : une relecture qui rattrape deux jours de panne enverrait des
  confirmations de commandes livrées depuis.
- 🔴 Une boutique rattachée à l'espace d'un autre, de deux façons : des clés postées à notre adresse de retour par
  n'importe qui, ou un lien d'autorisation fabriqué par un espace pour la boutique d'un tiers et envoyé à son
  administrateur, qui clique « Approuver » (hameçonnage : il ne peut pas être empêché, il doit être VISIBLE).
- 🔴 Le code Shopify qui lit une boutique WooCommerce et appelle Shopify avec ses clés (la raison du choix B).
- 🔴 Un appel vers la boutique qui échappe à la garde des adresses saisies par un client.
- Un webhook désactivé par WooCommerce (5 échecs de suite) que personne ne voit : les confirmations s'arrêtent en silence.
- Un client STOP qui reçoit un message ; une fiche créée au-delà de la limite de contacts de l'offre.

## Contraintes

- **Autorisation** : `https://<boutique>/wc-auth/v1/authorize` avec `app_name`, `scope=read_write` (écrire est
  nécessaire pour créer les webhooks, et l'écran de WordPress le dit au marchand), `user_id` (notre jeton opaque),
  `return_url` et `callback_url` (HTTPS). WooCommerce poste à `callback_url` un JSON avec `consumer_key`,
  `consumer_secret`, `key_permissions` et `user_id`, mais PAS l'adresse de la boutique. Le marchand doit être connecté
  en administrateur de son WordPress.
- **Appels à la boutique** : API REST `wc/v3`, en HTTPS seulement, authentification basique avec les clés. Certains
  hébergeurs retirent l'en-tête `Authorization` ; WooCommerce accepte alors les clés en paramètres de requête (en HTTPS).
  L'adresse est saisie par le client : vérifiée par `urlRecuperable` à la saisie, chaque appel passe par `fetchPublic`
  et chaque corps par `lireCorpsBorne` (règles du `CLAUDE.md`).
- **Webhooks** : créés par nous (`POST /wp-json/wc/v3/webhooks` : `topic`, `delivery_url`, `secret`). Signature :
  HMAC-SHA256 du corps brut, en base64, dans `X-WC-Webhook-Signature`. À la création, WooCommerce envoie un ping (corps
  de formulaire `webhook_id=<n>`) qui doit recevoir 200, sinon la création échoue. Livraison différée (planificateur de
  WordPress, donc au rythme des visites sur une petite boutique), désactivation après 5 échecs consécutifs, aucun renvoi
  possible.
- **Statuts** : payée = `date_paid` posé (WooCommerce le pose au passage à « En cours » ou « Terminée » ; un virement
  reste « En attente » sans le poser). Expédiée = passage à `completed` (« Terminée »). Un produit numérique passe
  directement en « Terminée » : les deux automations partiraient ensemble. Le marchand qui vend du numérique laisse
  « Commande expédiée » éteinte, et la console le dit sous son interrupteur.
- **Identité d'une commande** : `id` pour l'identité, `number` pour l'affichage (une extension de numérotation peut les
  faire diverger).
- **Téléphone** : `billing.phone` (et `shipping.phone`, WooCommerce 5.6 et au-delà) en texte libre, normalisé par
  `libphonenumber-js` avec le pays de facturation ; un fixe est sauté comme chez Shopify. Le téléphone de facturation
  peut être facultatif ou masqué dans les réglages de la boutique : même avertissement que Shopify (téléphone obligatoire
  au paiement). Le prénom (`billing.first_name`) absent suit la règle de Shopify (« Bonjour à vous »).
- **Consentement** : la règle de l'attestation du marchand (2026-11-20, élargie aux offres le 2026-11-24), aucune garde
  par client au-delà, un STOP infranchissable.
- **Offres** : comme Shopify, le branchement et les automations par Claude Code pour toutes les offres, la console en Pro
  et au-delà. Le rattrapage sur 60 jours, 24 mois en Pro : WooCommerce n'a pas de limite, la grille reste celle de
  Shopify.
- **Migrations** : les tables neuves sont nommées par la purge RGPD et par la suppression d'espace, et le rayon
  `woocommerce` élargit les CHECK `workflows_rayon_chk` et `automations_rayon_chk` : migration SEULE, appliquée avant le
  code. Toute file pg-boss neuve entre dans `BASE_QUEUES`.
- **Les contrats existants à étendre** : le préfixe des lignes de Campagnes par lequel l'attribution reconnaît une
  automation (`PREFIXE_LIGNE_SHOPIFY`, `src/shopify/attribution.ts`) ; les endroits qui demandent « l'espace a-t-il une
  boutique ? » (la barre, `navSansShopify` ; les critères de commande dans Contacts, les campagnes et `find_contacts` ;
  Quantitatif) ; `commandes_depuis` de la boutique, lu par les segments ; la source d'une fiche consentante
  (`shopify:<boutique>`, ici `woocommerce:<boutique>`).
- **Ce qu'une fonction embarque** : sa section de `features.md`, sa fiche d'aide, le manuel, la page de la vitrine
  (française, l'anglaise générée), la skill `woocommerce` du plugin, et pour chaque outil MCP neuf la doc générée et ses
  montages. Barre touchée : `npm run aide:carte`.
- 🔴 **Aucun logo de WooCommerce, nulle part** (console, vitrine, aide, films) : les règles de marque d'Automattic
  (woocommerce.com/style-guide, lues le 2026-12-05) interdisent ses logos sans licence. Le nom s'écrit en texte seul, pour
  dire la compatibilité (« Messaging Me pour WooCommerce »), jamais dans le nom d'un produit ou d'une fonction, jamais
  d'une façon qui suggère un partenariat. La console porte un signe de sa famille d'icônes. Une licence se demande à
  trademarks@automattic.com.
- Face au marchand, l'éditeur est Messaging Me.

## Approches

**A. Dans les tables Shopify** (une colonne « plateforme »). Rien à étendre en aval, mais environ 36 fichiers de
`src/shopify` lisent ces tables en supposant Shopify : chacun devrait écarter une boutique WooCommerce, sinon le code
Shopify appelle Shopify avec des clés WooCommerce. Invisible au compilateur, sur un chemin en production. Écartée.

**B. Tables à part, commandes communes (retenue par Julien).** WooCommerce a ses tables pour la boutique, ses
automations et son attestation, sur le modèle de HubSpot et Klaviyo, qui importent l'envoi public, le premier bloc et le
graphe des lignes de `src/shopify`. Ses commandes entrent dans `shopify_commandes` et `shopify_commande_lignes`, ses
ventes dans `ventes_attribuees` : leurs colonnes n'ont rien de propre à Shopify, et les segments comme le chiffre attribué
les lisent déjà. Le chemin Shopify en production n'est pas touché.

**C. Tout généraliser en « boutique ».** La forme la plus propre et prête pour PrestaShop, mais une réécriture du
connecteur Shopify et de ses tests pour une v1 sans client. Écartée.

## Conception

### Lot 1 : le branchement

- **`woocommerce_boutiques`**, une par espace : adresse canonique (https, sans barre finale), clés et secret des webhooks
  chiffrés par `ENCRYPTION_KEY`, identifiant opaque de réception, nom, devise, état (`connectee`, `coupee`),
  `commandes_depuis`. **Une plateforme par espace** (choix de Claude) : tant qu'une boutique Shopify existe dans
  l'espace, même coupée, le branchement WooCommerce est refusé avec une phrase qui le dit, et inversement. Aucun espace
  n'a deux plateformes, donc chaque lecteur de « la boutique de l'espace » (date « suivi depuis », devise des segments,
  chiffre attribué, démarrage, UTM des liens tracés) lit l'une ou l'autre sans arbitrer.
- **`woocommerce_attestations`**, historique en ajout seul, la copie de `shopify_attestations`. La phrase est celle de
  Shopify, panier compris (la v2 l'ajoutera sans faire réattester), tirée d'un texte partagé console et serveur.
- **Le parcours** : le marchand donne l'adresse. Nous la vérifions (`urlRecuperable`, HTTPS, l'index `/wp-json/` annonce
  l'espace `wc/v3`), créons un jeton à usage unique lié à l'espace ET à cette adresse, valable 30 minutes, et rendons le
  lien d'autorisation. Le retour (`POST /woocommerce/autorisation`, sur l'adresse de l'API, jamais celle de la console)
  ne garde les clés qu'après avoir trouvé le jeton vivant ET prouvé les clés contre l'adresse du jeton (une lecture
  `orders?per_page=1`). Puis nous créons les webhooks `order.created` et `order.updated` vers
  `POST /woocommerce/webhooks/<identifiant opaque>`. `return_url` mène à la carte de la console (porte console) ou à une
  page « Boutique branchée, revenez à Claude Code » (porte Claude Code).
- **Contre le hameçonnage** (décision de Julien) : `app_name` nomme l'espace (« Messaging Me, espace <nom> »), donc
  l'écran « Approuver » de WordPress dit à QUI la boutique se donne. Juste après le branchement, un e-mail part à
  l'adresse e-mail de la boutique (lue dans ses réglages par l'API) : la boutique est branchée à tel espace, et si ce
  n'est pas vous, voici le geste pour révoquer la clé (WooCommerce > Réglages > Avancé > API REST). Les clés sont gardées
  même si la création des webhooks échoue : la relecture de sûreté les recrée.
- **La réception** : l'identifiant du chemin trouve la boutique et son secret AVANT toute lecture du corps (cache court,
  absence comprise), le HMAC du corps brut est vérifié, le ping de création reçoit 200, une boutique coupée reçoit 200 et
  rien n'est fait. Aucun plafond de débit avant la vérification (même règle que Shopify).
- **Débrancher** : nous supprimons nos webhooks chez la boutique (au mieux) et la marquons coupée ; fiches et commandes
  restent. Des clés qui rendent 401 ou 403 font marquer la boutique coupée par la relecture de sûreté (lot 2), et les
  admins sont prévenus par e-mail.
- **Les portes** : la carte Tools > Intégrations > WooCommerce (Pro) ; les outils de Claude `connect_woocommerce` (rend
  le lien, prend `customers_consent_attested` comme Shopify), `get_woocommerce_state` et `disconnect_woocommerce` ; la
  skill `woocommerce` du plugin.

### Lot 2 : les deux automations

- **`woocommerce_lignes`** (espace, événement `commande_payee` ou `commande_expediee`, scénario, interrupteur), rayon de
  scénario `woocommerce`, sur le modèle de `src/hubspot/lignes-gestion.ts`. Page Scénario > Automation > WooCommerce
  (Pro) ; outil `set_woocommerce_message` pour le premier message (toutes les offres).
- **Les messages standard**, créés au branchement, Utility, en français, le prénom en tête : commande payée (numéro,
  montant) et commande expédiée (numéro, et le lien de suivi seulement si l'extension officielle de suivi le donne ; sans
  elle, une phrase sans lien). Variables du builder `{{woocommerce.<donnée>}}`.
- **L'événement** : `order.created` et `order.updated` portent la commande entière. Payée : `date_paid` non nul, jamais
  traitée ; expédiée : statut `completed`, jamais traitée. Réservation par clé métier
  (`woocommerce:<boutique>:commande_payee:<id>`) dans `woocommerce_evenements`, avec bail, comme `shopify_evenements`.
  L'envoi passe par l'envoi public (`src/shopify/envoi.ts`), une ligne de Campagnes « WooCommerce · commande payée ·
  #<number> ».
- **Les commandes communes** : la commande entre dans `shopify_commandes` et `shopify_commande_lignes`, identifiant
  préfixé `wc:` (une ancienne commande Shopify du même espace ne peut pas la heurter), et la vente dans
  `ventes_attribuees` par l'attribution existante (concordance dans le temps ; « WooCommerce · » reconnu comme
  « Shopify · »).
- **La relecture de sûreté**, toutes les 15 minutes par boutique branchée : elle réactive nos webhooks désactivés (et le
  journalise), recrée ceux qui manquent, relit les commandes modifiées depuis sa dernière marque et traite ce que les
  webhooks ont manqué, par la même réservation. Une commande payée ou terminée depuis plus de 6 heures est enregistrée
  sans message (choix de Claude : passé ce délai, une confirmation surprend plus qu'elle n'aide). La règle vaut aussi pour
  un webhook livré en retard.

### Lot 3 : le rattrapage, les segments, le chiffre attribué

- **Le rattrapage des commandes passées** (aperçu, puis lancement en arrière-plan) sur le modèle de `src/shopify/reprise.ts` :
  60 jours, 24 mois en Pro ; les fiches des acheteurs créées consentantes sur la foi de l'attestation, étiquetées
  « WooCommerce », dans les places de l'offre ; un contact supprimé jamais recréé ; aucun message envoyé. Outils
  `preview_woocommerce_order_history`, `import_woocommerce_order_history`, `get_woocommerce_order_history`.
- **Les critères de commande** (nombre, montant, dernière commande, produits achetés) apparaissent pour une boutique
  WooCommerce dans Contacts, les campagnes et `find_contacts`. Les critères propres à Shopify (collections, étiquettes,
  segments Shopify) restent cachés.
- **Le chiffre attribué** se lit dans Performance Lab > Quantitatif et par `get_revenue_stats`, sous le nom de la
  plateforme.
- **Les achats du client** (décision de Julien) : tout ce qui lit les achats d'une fiche (`PgVentesStore.achatsDuContact`)
  lit aussi ceux d'une boutique WooCommerce : l'onglet des achats de la fiche, l'Inbox, l'outil de Claude qui lit un
  client, et le contexte de l'agent IA (`src/agent/resolvers/mba.ts`, `achatsPourLeModele`), pour qu'il réponde à « où en
  est ma commande ? ». Aujourd'hui, chacun dit « aucune boutique » sans boutique Shopify.

## Ce qui reste au constructeur

- La preuve par UTM : WooCommerce note la source d'une commande depuis sa version 8.5 ; mesurer sur la boutique d'essai
  si l'API REST la rend dans `meta_data`. Si oui, l'ajouter au lot 3 ; sinon, la concordance seule.
- Le paramètre de relecture des commandes modifiées (`modified_after` selon la version), mesuré sur la boutique d'essai.
- La lecture du lien de suivi de l'extension officielle (son API ou ses métadonnées).
- La forme exacte des outils de Claude et les noms des tables, tant que le choix B est tenu.
- Le découpage des lots en plans et l'ordre des déploiements (migration seule avant le code, API avant la console).

## Essais réels qui ferment chaque lot

Une boutique WooCommerce d'essai en ligne, en HTTPS (Julien crée le compte chez l'hébergeur, Claude monte la boutique),
paiement à la livraison activé, téléphone de facturation obligatoire.

- **Lot 1** : branchement depuis Claude Code, débranchement, puis branchement depuis la console ; les deux webhooks
  existent chez la boutique ; un retour d'autorisation forgé (jeton inconnu, ou clés d'une autre boutique) est refusé ;
  l'écran « Approuver » nomme l'espace, et l'e-mail de branchement arrive à l'adresse de la boutique.
- **Lot 2** : une commande au +33633921577 passée en « En cours » reçoit sa confirmation une seule fois ; passée en
  « Terminée », son avis d'expédition ; un webhook désactivé à la main est réactivé par la relecture, et une commande
  passée pendant la panne (moins de 6 heures) reçoit son message.
- **Lot 3** : le rattrapage crée la fiche de l'acheteur d'une commande ancienne, un segment « a commandé au moins une
  fois » la compte ; une campagne envoyée au +33633921577 puis une commande payée dans les 5 jours apparaît dans
  Quantitatif, attribuée à cette campagne ; la fiche montre la commande, et l'agent IA, à « où en est ma commande ? »
  envoyé du +33633921577, en donne le numéro et le statut.
