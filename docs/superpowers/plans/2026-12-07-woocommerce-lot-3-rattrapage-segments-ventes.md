# Intégration WooCommerce, lot 3 : le rattrapage, les critères de commande, le chiffre attribué, les achats (plan)

Spec : `docs/superpowers/specs/2026-12-04-integration-woocommerce-design.md` (lot 3). Le plan ne répète pas la spec. Les
ancrages ont été relus sur origin le 2026-12-07 (cartographie du rattrapage, des segments, du chiffre attribué et des
achats de Shopify) ; les lots 1 et 2 sont en production, annoncés, et la boutique d'essai `https://woo-test.messagingme.app`
est branchée à la SANDBOX, ses deux automations allumées.

## Le but

Une boutique WooCommerce vaut une boutique Shopify pour vendre : ses commandes passées remplissent les fiches (le
rattrapage), les segments et les campagnes ciblent par ce que les clients ont acheté, Performance Lab dit le chiffre que
les messages ont ramené, et la fiche, l'Inbox, Claude et l'agent IA lisent les achats d'un client.

## Décisions prises en écrivant le plan (Claude)

- **Le rattrapage réutilise le moteur de Shopify, rendu commun, et ne le recopie pas.** `src/shopify/reprise.ts` porte
  des règles rouges écrites une fois (un contact supprimé n'est jamais recréé, la limite de l'offre jamais dépassée,
  l'attestation et la boutique relues avant chaque écriture, le bail du job). Le moteur reçoit un adaptateur de
  plateforme : ouvrir la boutique (ses refus, son historique), lire une page, et lire une commande (identifiant, numéros,
  nom, date de paiement, détails, client). Shopify passe le sien, le code d'aujourd'hui déplacé sans changer de
  comportement (ses tests restent tels quels) ; WooCommerce le sien.
- **La même table `shopify_reprises`**, genre `commandes`, l'adresse de la boutique dans `domaine` : un espace n'a qu'une
  plateforme, donc un rattrapage vivant au plus. Aucune migration. Une adresse de plus de 255 caractères (la borne de
  `domaine`) se refuse au lancement par une phrase.
- **La fenêtre est celle de l'offre** (60 jours en Free, 24 mois en Pro et au-delà) : WooCommerce n'a pas l'équivalent
  de `read_all_orders`, l'historique entier est toujours lisible. Les commandes lues : payées (`date_paid` posé), dans
  la fenêtre, par pages de l'API REST.
- **La preuve par UTM entre au lot 3**, parce que la mesure le permet : le 2026-12-07, sur WooCommerce 11.3.1, l'API
  REST rend la source de la commande dans `meta_data` (`_wc_order_attribution_utm_source`, `_medium`, `_campaign`).
  Nos liens tracés ajoutent leurs UTM pour une boutique WooCommerce branchée comme pour Shopify, et la vente se prouve À
  LA RÉCEPTION de la commande (règle 2 de `choisirSource`), sans relecture différée : la commande porte déjà sa source.
  Une commande prouvée sans fiche revient à la dernière campagne du modèle, comme chez Shopify.
- **Les fiches créées par le rattrapage** : étiquette « WooCommerce », `nee_de = 'woocommerce'`, consentantes par le
  chemin de l'import des abonnés, la trace du consentement « rattrapage WooCommerce, attestation du <date> pour
  <adresse> ».
- **Les critères propres à Shopify restent cachés** pour une boutique WooCommerce (collections, étiquettes de clients,
  segments Shopify) ; les critères de commande (nombre, montant, dernière commande, produits achetés) apparaissent.
- **Deux temps relus séparément** : le serveur (3a), relu puis déployé ; la console, Claude, l'aide (3b), relus ensemble.

## Contraintes de tout le lot

- Le chemin Shopify en production ne change pas de comportement : le déplacement de son adaptateur se prouve par ses
  tests existants, inchangés, et toute condition « l'espace a-t-il une boutique ? » élargie garde la branche Shopify
  intacte.
- `tenant_id` dans chaque requête ; les appels à la boutique par `src/woocommerce/api.ts` (`fetchPublic`, corps borné) ;
  un magasin injecté passe entier ou par une flèche ; toute file neuve dans `BASE_QUEUES` et `FILES_PAR_ROLE`.
- Aucun message n'est envoyé par le rattrapage ; un STOP n'est jamais levé ; une fiche n'est jamais créée au-delà de la
  limite de contacts de l'offre.
- Aucun logo de WooCommerce ; textes de la console au vouvoiement ; face au marchand, l'éditeur est Messaging Me.

## À surveiller en relecture

1. Le rattrapage Shopify rend exactement ce qu'il rendait (mêmes comptes, mêmes fiches, mêmes refus) : ses tests passent
   sans retouche.
2. Une commande WooCommerce déjà notée par le webhook n'est pas réécrite ; une commande d'un numéro effacé après son
   paiement ne recrée pas la fiche ; une commande au seul téléphone de livraison ne fonde aucune fiche.
3. Les UTM d'un autre outil (le marquage du marchand) ne prouvent rien ; nos UTM sur une commande sans fiche prouvent une
   campagne, jamais une automation.
4. Une boutique WooCommerce coupée ou débranchée : les critères, le chiffre et les achats restent lisibles comme pour une
   boutique Shopify coupée (la même règle, pas une nouvelle).

## Tâches, temps 3a : le serveur

### 1. Le moteur du rattrapage rendu commun

`src/shopify/reprise.ts` : l'adaptateur de plateforme (ouvrir, lire une page, lire une commande) ; `rattacher`, l'aperçu,
le lancement et le passage du job le reçoivent ; l'adaptateur Shopify reprend `ouvrir`, `lirePageCommandes` et les
lecteurs de `CommandeShopify`. Les phrases propres à la plateforme (aucune boutique, boutique coupée ou changée, attestation)
viennent de l'adaptateur. Tests : la suite du rattrapage Shopify, inchangée.

### 2. L'adaptateur WooCommerce et sa file

`src/woocommerce/reprise.ts` : ouvrir (boutique branchée, attestation en vigueur pour son adresse, clés lisibles),
lire une page de commandes payées depuis le début de la fenêtre (`api.ts`, curseur = numéro de page), lire une commande
(`commande.ts` : `wc:<id>`, numéro de facturation puis de livraison, nom de facturation, `date_paid_gmt`, détails et
lignes). File `woocommerce-reprise` dans le worker, câblée comme celle de Shopify. Routes : aperçu, lancement, état
(`src/http/woocommerce.ts`). Tests unitaires de l'adaptateur et des routes, intégration sur le banc PGlite (fiches
créées, étiquette, limite, contact effacé).

### 3. La preuve par UTM

`src/links/tracked-links.pg.ts` : l'espace a une boutique branchée, Shopify OU WooCommerce. `src/woocommerce/commande.ts`
lit nos UTM dans `meta_data` ; `traitement.ts` donne `toucheUtm` à `choisirSource` (dernière touche du modèle pour la
fiche, dernière campagne du modèle sans fiche). Tests dans les deux sens.

### 4. Les critères de commande, le chiffre attribué, les achats

Chaque condition « l'espace a-t-il une boutique ? » relevée par la cartographie, élargie à une boutique WooCommerce pour
les critères de commande (Contacts, campagnes, `find_contacts`), Quantitatif et `get_revenue_stats`, et les lecteurs des
achats d'une fiche (onglet de la fiche, Inbox, Claude, contexte de l'agent IA). La devise et la date « suivi depuis »
viennent de la boutique de la plateforme. Les critères propres à Shopify restent conditionnés à Shopify. Tests :
chaque lecteur avec une boutique WooCommerce et sans boutique.

## Tâches, temps 3b : la console, Claude, l'aide

5. La console : le rattrapage sur la carte WooCommerce (aperçu, lancement, état), les critères dans Contacts et les
   campagnes, Quantitatif ; `npm run aide:carte` si la barre change.
6. Claude : `preview_woocommerce_order_history`, `import_woocommerce_order_history`, `get_woocommerce_order_history`
   (forme des outils Shopify, attestation par `customers_consent_attested`) ; doc générée et montages ; la skill
   `woocommerce` du plugin, version montée.
7. L'aide et la doc : la fiche publique (une étape de plus, sa capture), sa version anglaise, `features.md`, le manuel,
   le journal.

## Tests

Unitaires et intégration ci-dessus, banc PGlite pour l'intégration ; chaque garde neuve vérifiée dans les deux sens.
Avant chaque push : `npm run typecheck`, `npm run lint`, `npm run auto-attaque`, la suite racine ; pour 3b, la suite de
`web/` et `npm run doc:md`. Après : le verdict de la CI job par job.

## Déploiement

1. 3a : relecture indépendante, CI, déploiement `migration=aucune` sur l'approbation de Julien ; sonde du rattrapage en
   lecture seule.
2. 3b : relecture, CI ; les outils de Claude partent avec un déploiement de l'API, la console et la vitrine après lui,
   puis `aide:charger` et la publication du plugin depuis la tête de `main`.

## Méthode de livraison

Implémenteur par lot (moi) et une relecture indépendante du diff avant chaque déploiement : le lot crée des fiches
consentantes, écrit le chiffre attribué affiché au marchand, et déplace le moteur d'un rattrapage Shopify en production,
dont les invariants (contact supprimé, limite de l'offre, attestation relue) ne se voient pas au compilateur. Ni
feature-loop, car l'essentiel se juge sur de vraies commandes, ni workflow.

L'essai réel qui clôt le lot se fait sur la boutique d'essai branchée à la SANDBOX : le rattrapage crée la fiche de
l'acheteur d'une commande ancienne, un segment « a commandé au moins une fois » la compte ; une campagne envoyée au
+33633921577, puis une commande payée par son lien tracé dans les 5 jours, apparaît dans Quantitatif, attribuée et prouvée ;
la fiche montre la commande, et l'agent IA, à « où en est ma commande ? » envoyé du +33633921577, en donne le numéro et
le statut.

## Écarts au plan (temps 3a, écrits à la livraison)

- **L'expédition d'une commande WooCommerce se note** (`noterExpedition`, à sa date de fin), ce que le plan ne disait pas :
  sans elle, l'agent IA ne pouvait pas dire si une commande était partie, et l'essai réel le demande. La ligne vit dans
  `shopify_joignabilite` sans classement, donc hors de la carte de joignabilité Shopify ; la purge la garde 400 jours
  après l'expédition (le rouge de la relecture : elle partait à 60 jours).
- **La vue des achats de l'agent IA** porte la clé `woocommerce` (et non `shopify`) pour une boutique WooCommerce, et le
  numéro de chaque commande (`#<id>`).
- **`CAMPAGNE_DU_MODELE` exclut les lignes « WooCommerce · »** : avec la preuve par UTM, une commande sans fiche aurait pu
  revenir à une automation, jaune du lot 2 devenu atteignable.
- **Le moteur commun du rattrapage** : la table `shopify_reprises` et ses comptes sont partagés ; les journaux gardent
  leur nom par plateforme (`shopify_reprise_cout`, `woocommerce_reprise_cout`).
