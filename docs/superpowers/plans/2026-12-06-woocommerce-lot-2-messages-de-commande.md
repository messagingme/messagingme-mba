# Intégration WooCommerce, lot 2 : les messages de commande (plan)

Spec : `docs/superpowers/specs/2026-12-04-integration-woocommerce-design.md` (lot 2), à laquelle s'ajoute ce que le lot 1 a
reporté (les outils de Claude, la skill du plugin, l'annonce publique). Le plan ne répète pas la spec. Les ancrages ont été
relus sur origin le 2026-12-06 (cartographie de la chaîne Shopify et de sa reprise par HubSpot) ; le lot 1 est en
production et la boutique d'essai `https://woo-test.messagingme.app` est branchée à la SANDBOX.

## Le but

Une boutique WooCommerce branchée allume « Commande payée » et « Commande expédiée » : le client reçoit le premier message
du scénario de chaque automation sur WhatsApp, au format des automations Shopify, la commande rejoint sa fiche, la vente
est attribuée. Une relecture toutes les 15 minutes rattrape ce que les webhooks ont manqué. Puis Claude sait tout faire,
et l'intégration est annoncée (vitrine, aide, plugin).

## Décisions prises en écrivant le plan (Claude)

- **Un rayon de scénario propre, `woocommerce`**, à côté de `shopify` et `hubspot`, et un type de lancement
  `evenement_woocommerce`. Réutiliser le rayon `shopify` coûterait moins de fichiers, mais ferait passer des événements
  WooCommerce dans des chemins Shopify en production (le parcours « encore voulu », les lignes, les libellés) : le risque
  que la construction B a écarté. Les tests de parité qui énumèrent rayons et types disent chaque endroit à toucher.
- **Pas de lien de suivi au lot 2.** L'extension officielle de suivi est payante, la boutique d'essai ne l'a pas, et rien
  ne se mesure : le message d'expédition sort sans lien, la donnée n'existe pas. Au backlog, à reprendre avec un client
  qui l'a.
- **Une commande payée avant le branchement ne déclenche rien** (elle relève du rattrapage, lot 3).
- **Deux temps relus séparément** : le serveur (2a), relu puis déployé avant toute console ; la console, Claude et
  l'annonce (2b), relus ensemble avant l'annonce.

## Contraintes de tout le lot

- L'envoi passe par l'envoi public (`EnvoyerPublic`), jamais par le moteur de scénario ; le premier message par
  `premierBloc` (`src/shopify/premier-bloc.ts`) ; STOP, limite de contacts, filière par QR code (refusée), 131026 :
  comme Shopify. Allumer exige l'attestation (lot 1). Fiches nées d'un envoi : `nee_de = 'woocommerce'`, consentantes
  sur la foi de l'attestation, source `woocommerce:<adresse>`.
- Contrat de nom : chaque premier message fait une ligne de Campagnes « WooCommerce · commande payée · #<number> » ;
  le préfixe `WooCommerce · ` entre là où `Shopify · ` est reconnu (`perimetre-leviers.ts`, `attribution.ts`), sinon
  ces lignes compteraient comme des campagnes dans le coût du ROI.
- `tenant_id` dans chaque requête ; les appels à la boutique par `src/woocommerce/api.ts` (`fetchPublic`) ; un magasin
  injecté passe entier ; toute file neuve dans `BASE_QUEUES` et `FILES_PAR_ROLE`, toute minuterie dans `TACHES_PAR_ROLE`.
- Migration 0348 SEULE, appliquée avant le code (`migration=avant`) : le code neuf écrit le rayon et l'origine `nee_de`
  neufs, et lit les tables neuves ; l'ancien code ne les nomme pas.
- Aucun logo de WooCommerce (spec) ; textes de la console au vouvoiement.

## À surveiller en relecture

1. La même commande livrée trois fois (`order.created`, deux `order.updated`, puis la relecture) : un seul message par
   automation (tâche 4).
2. Un produit numérique : payé et terminé au même instant, chacune des deux automations part une fois, chacune selon son
   interrupteur (tâche 4).
3. Un téléphone de facturation en format national (« 06 33 92 15 77 », pays FR), un fixe, aucun téléphone : E.164, le
   numéro suivant de la commande (livraison), ou l'issue `sans_telephone` sans rien envoyer (tâche 2).
4. Deux jours de panne : la relecture réactive le webhook, enregistre les commandes payées il y a plus de 6 heures SANS
   message, et envoie celles de moins de 6 heures ; une commande payée avant le branchement : rien (tâches 4 et 6).
5. Des clés révoquées chez le marchand : la relecture coupe la boutique, prévient les admins une fois, et ne relit plus
   (tâche 6).

## Tâches, temps 2a : le serveur

### 1. La migration 0348, seule et avant le code

`woocommerce_lignes` (clé `(tenant_id, evenement)`, `evenement` in `commande_payee` / `commande_expediee`,
`workflow_id` en cascade, `actif`, `modifie_par`, `modifie_le`, index sur `workflow_id`) ; `woocommerce_evenements` (la
copie de `shopify_evenements` : clé métier, bail, issue) ; sur `woocommerce_boutiques`, `relue_jusqua` (la marque de la
relecture) et `dernier_evenement_le`. Les CHECK `workflows_rayon_chk`, `automations_rayon_chk` et `contacts_nee_de_check`
reçoivent `woocommerce`, reposés `NOT VALID` (relâcher ne rend fausse aucune ligne, et valider parcourrait `contacts` sous
verrou), `lock_timeout` de 5 s. `woocommerce_evenements` désigne des commandes, pas des fiches : la purge ne la nomme pas.
Tests : `tests/migration-0348.test.ts` (texte), `tests/integration/migration-0348.integration.test.ts` (chaque contrainte
éprouvée), `tests/migration-0293.test.ts` et `tests/migration-0309.test.ts` alignés.

### 2. La commande WooCommerce, lue

**Fichiers :** créer `src/woocommerce/commande.ts`, `web/lib/partage/woocommerce-messages.ts` ; test
`tests/woocommerce-commande.test.ts`.

**Produit :** `lireCommandeWoo(corps: unknown): CommandeWoo | null` (Zod `safeParse` : `id`, `number`, `status`,
`date_paid_gmt`, `total`, `currency`, `customer_id`, `billing` et `shipping` avec prénom, téléphone, pays, `line_items`) ;
`numerosDeLaCommande(c): string[]` (E.164 par `libphonenumber-js` avec le pays, mobiles d'abord, facturation puis
livraison) ; `automationsDues(c): AutomationWoo[]` (payée : `date_paid_gmt` posé ; expédiée : statut `completed`) ;
`valeursDeLaCommande(c, boutique): Partial<Record<DonneeWoo, string>>`. Le partagé console et serveur :
`AUTOMATIONS_WOO`, `DONNEES_WOO` (`prenom`, `numero`, `montant`, `boutique`), `LIBELLES`, `EXEMPLES`, `TEXTES_PROPOSES_WOO`.
**Tests :** le cas 3 ; une commande `on-hold` (virement) n'est pas payée ; un corps illisible rend `null`.

### 3. Le magasin

**Fichiers :** modifier `src/woocommerce/store.pg.ts` ; tests dans `tests/integration/woocommerce.integration.test.ts`.

**Produit :** `lignes(t)`, `ligne(t, evt)`, `poserLigne`, `allumerLigne`, `eteindreLigne` ; `reserverEvenement(t, cle)`,
`libererEvenement`, `noterIssue` ; `boutiquesBranchees()` (lecture transverse de la relecture, nommée dans l'en-tête) ;
`noterRelecture(t, jusqua)`, `noterDernierEvenement(t)` ; `lierCommandeWoo(t, commande, contactId)` qui écrit
`shopify_commandes` et `shopify_commande_lignes` avec l'identifiant `wc:<id>`.
**Tests :** une réservation ne gagne qu'une fois ; l'écriture des commandes est idempotente.

### 4. Les lignes, les messages standard, le traitement

**Fichiers :** créer `src/woocommerce/lignes-gestion.ts` (sur le modèle de `src/hubspot/lignes-gestion.ts`),
`src/woocommerce/traitement.ts` ; modifier `src/woocommerce/finalisation.ts` (les messages standard proposés après le
branchement), `src/http/woocommerce.ts` (`PUT /tenants/:tenantId/integrations/woocommerce/lignes/:evenement {actif}`,
l'état rend les lignes), `src/http/woocommerce-webhooks.ts` (le traitement dans la requête, 503 sur une panne) ; tests
`tests/woocommerce-lignes.test.ts`, `tests/woocommerce-traitement.test.ts`.

**Produit :** `assurerLigneWoo`, `reglerLigneWoo` (premier allumage refusé sans attestation ni sur la filière QR code),
`proposerMessagesStandardWoo` (Utility, français, prénom en tête, soumis à Meta, lignes éteintes), `etatDesLignesWoo` ;
`traiterCommandeWoo(deps, b, commande, origine: 'webhook' | 'relecture', maintenant): Promise<IssueCommandeWoo[]>` :
pour chaque automation due, boutique branchée, ligne allumée, payée après le branchement, moins de 6 heures, puis la
réservation (`woocommerce:<adresse>:<evenement>:<id>`), `premierBloc(..., 'woocommerce')`, l'envoi public (`neeDe`
`woocommerce`, pont `evenement_woocommerce`), `lierCommandeWoo`, l'attribution (`choisirSource` existant, sans panier
ni UTM).
**Tests :** les cas 1, 2 et 4 ; une ligne éteinte, une boutique coupée : rien ; une panne de l'envoi libère la
réservation.

### 5. Le rayon et le pont des parcours

**Fichiers :** `src/workflow/rayon.ts`, `src/workflow/lancements.ts` (le type `evenement_woocommerce` et sa politique),
`src/campaign/parcours-evenement.ts`, `src/workflow/wiring.ts` (un parcours WooCommerce « encore voulu » tant que sa ligne
est allumée), `src/woocommerce/parcours-voulu.ts`, `src/workflow/evenement.ts` (`CLE_DU_TEXTE`),
`src/crm/contact-store.pg.ts` (`NeeDe`), `src/shopify/perimetre-leviers.ts`, `src/shopify/attribution.ts` et
`ventes.pg.ts` (source de la ligne par `woocommerce_lignes`). Les tests de parité de la cartographie
(`workflow-lancements`, `campaign-engine`, `inventaire-rayon-scenarios`, `fenetre-parite`, `shopify-perimetre-leviers`,
`workflow-parcours-evenement`, `migration-0299`) reçoivent la plateforme. Chaque garde neuve vue rouge sans son code.

### 6. La relecture de sûreté

**Fichiers :** créer `src/woocommerce/relecture.ts` ; modifier `src/worker.ts` et `src/worker/roles.ts` (minuterie
`woocommerce-relecture`, 15 minutes, rôle `principal`, une copie à la fois, sur le modèle de `calendly-surveillance`),
`src/woocommerce/api.ts` (`commandesModifiees(adresse, cles, depuis)`, `modified_after`, pages de 50, tri croissant),
`src/emails-produit/catalogue.ts` (le modèle `woocommerce_cles_refusees` aux admins) ; test
`tests/woocommerce-relecture.test.ts`.

**Produit :** `relireBoutiques(deps, maintenant): Promise<BilanRelecture>` : par boutique branchée, nos webhooks repris
(réactivés, recréés), les commandes modifiées depuis `relue_jusqua` traitées en origine `relecture`, la marque avancée
au dernier lu ; un 401 ou 403 coupe la boutique (motif « clés révoquées »), une fois, avec l'e-mail ; une panne laisse la
marque.
**Tests :** le cas 4 et le cas 5 ; deux passes successives ne doublent rien.

## Tâches, temps 2b : la console, Claude, l'annonce

### 7. La console

Page Scénario > Automation > WooCommerce (`web/app/automations/woocommerce/page.tsx`, `AutomationsWoocommerce.tsx` sur le
modèle d'`AutomationsShopify`, sans panier, sans agent, sans pause), l'entrée de la barre tant qu'une boutique est
branchée (`web/lib/nav.ts`, puis `npm run aide:carte`), le builder pour le rayon `woocommerce` (variables
`{{woocommerce.<donnée>}}` dans `SelecteurVariable`, `ChampCorpsVariables`, les données chargées dans `WorkflowBuilder`),
les libellés de `campagne-scenario`, de la liste des scénarios et de l'Inbox ; la carte mène à la page. Tests : la suite
de `web/`, `web/lib/nav.test.ts`, la suite racine entière.

### 8. Claude

`src/mcp/outils-woocommerce.ts` : `connect_woocommerce`, `get_woocommerce_state`, `set_woocommerce_message`,
`disconnect_woocommerce` (`fonction: null`, toutes les offres), et tout ce que les gardes du catalogue exigent
(`catalogue-mcp.ts`, `mcp-outils.ts`, `familles-outils.ts`, `tests/mcp-serveur.test.ts`, `tests/mcp-doc-parite.test.ts`,
`tests/routes-inertes.ts`, `npm run doc:md`, les compteurs des tarifs) ; `tests/parite/adresses.ts` passe les routes de
`exclue` à leurs outils. La skill `plugin/skills/woocommerce/SKILL.md` (écrite à la main, entrée dans `tests/plugin.test.ts`),
le README du plugin, la montée de `plugin.json`.

### 9. L'annonce

La section de `features.md` (puis `tests/aide-proposer.test.ts`), la fiche d'aide publique « Brancher ma boutique
WooCommerce » et sa version anglaise (captures prises sur `woo-test`), la page Intégrations de la vitrine (le nom en
texte, aucun logo), la ligne `woocommerce` du catalogue du CSM (`src/csm/outils-du-client.ts`), le manuel.

## Tests

Unitaires et intégration ci-dessus, banc PGlite pour l'intégration ; chaque garde neuve vérifiée dans les deux sens par
un script de mutations. Avant chaque push : `npm run typecheck`, `npm run lint`, `npm run auto-attaque`, la suite racine ;
pour 2b, la suite de `web/` et `npm run doc:md`. Après : le verdict de la CI job par job.

## Déploiement

1. 0348 seule, `migration=avant`, relue en base point par point.
2. Le serveur 2a : relecture indépendante, CI, déploiement `migration=aucune` sur l'approbation de Julien ; sonde de la
   minuterie et de la route des webhooks.
3. 2b : relecture, CI ; les outils de Claude partent avec un déploiement de l'API, la console et la vitrine après lui,
   puis `aide:charger` et la publication du plugin depuis la tête de `main`.

## Méthode de livraison

Implémenteur par lot (moi) et une relecture indépendante du diff avant chaque déploiement, parce que le temps 2a ENVOIE des
messages WhatsApp à de vrais clients, écrit dans des tables lues par les segments et le chiffre attribué, et touche des
chemins partagés avec Shopify (le rayon, le pont des parcours, le périmètre du ROI) dont les invariants ne se voient pas
au compilateur. Ni feature-loop, car l'essentiel se juge sur un vrai envoi, ni workflow.

L'essai réel qui clôt le lot se fait sur la boutique d'essai `woo-test.messagingme.app`, branchée à la SANDBOX : les deux
messages standard approuvés par Meta, l'attestation cochée, les deux automations allumées ; une commande au
+33633921577 passée en « En cours » reçoit sa confirmation une seule fois, malgré un webhook rejoué ; passée en
« Terminée », son avis d'expédition ; un webhook désactivé à la main est réactivé par la relecture, et une commande passée
pendant la panne reçoit son message ; une commande payée il y a plus de 6 heures est enregistrée sans message ; la
commande rejoint la fiche du contact ; puis le branchement depuis Claude Code par `connect_woocommerce`, et la fiche
d'aide relue contre l'écran réel.

## Écarts au plan (temps 2a, écrits à la livraison)

- **La relecture tourne dans l'API, pas dans le worker** : elle traite les commandes, donc envoie, et l'envoi public ne
  vit que dans l'API (comme la relance des paniers Shopify). Un tour de la minuterie de l'API sur quinze, une copie à la
  fois par un verrou consultatif (`avecVerrouRelecture`), et non une minuterie `TACHES_PAR_ROLE` du worker.
- **Les messages standard se proposent à l'attestation cochée**, et au premier allumage, pas à la finalisation : celle-ci
  tourne dans le worker, qui n'a pas la porte du builder ; l'attestation est le premier geste de l'API après le
  branchement, et elle précède tout allumage.
- **La réception répond toujours 200** une fois la signature vérifiée, jamais 503 : WooCommerce ne réessaie pas une
  livraison refusée (il la compte, puis désactive le webhook au cinquième refus). La relecture est le seul rejeu.
- **`lierCommandeWoo` n'existe pas** : le traitement appelle `PgShopifyStore.lierCommande` (tables communes) avec
  l'identifiant `wc:<id>`, sans client.
- **Trois données, aux noms de Shopify** (`first_name`, `order_number`, `order_total`), pas `prenom`, `numero`, `montant`,
  `boutique` : l'envoi, les variables du destinataire et le sélecteur de la console les lisent déjà.
- **Le préfixe `WooCommerce · ` entre dans `campagneLevier` en littéral**, pas en cinquième marqueur lié : un marqueur
  aurait décalé les paramètres des deux requêtes qui l'interpolent.
- **Deux e-mails au catalogue** : `woocommerce_limite_contacts` (la limite de contacts, comme Shopify) et
  `woocommerce_cles_refusees`.
- **Le premier 131026 ne supprime pas une fiche née de WooCommerce** : le ménage de Shopify ne vise que `nee_de = 'shopify'`
  (décision de Julien du 2026-11-23, prise pour Shopify), étendu seulement sur sa décision.
