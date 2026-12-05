# Intégration WooCommerce, lot 1 : le branchement (plan)

Spec approuvée par Julien le 2026-12-05 : `docs/superpowers/specs/2026-12-04-integration-woocommerce-design.md`. Le plan
s'y adosse et ne répète pas ce qu'elle décide (intention, approche B, parcours, hameçonnage). Les ancrages ci-dessous ont
été relus sur origin le 2026-12-05 ; le modèle de forme est le plan Calendly du 2026-12-04.

## Le but

Un admin (console, Pro) ou Claude Code (toutes les offres) donne l'adresse d'une boutique WooCommerce ; le marchand
clique « Approuver » dans son WordPress ; la boutique est branchée à l'espace, nos deux webhooks de commande existent
chez elle, un e-mail de sécurité est parti à l'adresse de la boutique, et l'attestation du consentement peut être
donnée. Aucun message WhatsApp ne part encore : les automations sont le lot 2.

## Contraintes de tout le lot

- Offre : aucune fonction d'offre (comme Shopify : `fonction: null` pour les outils de Claude, la carte en Pro par la
  console elle-même). Pas de `toutes(...)` sur l'entrée du registre.
- Clés et secret des webhooks chiffrés par `encryptSecret` (`src/crypto/secretbox.ts`), jamais rendus par une route ni
  par un outil. Le jeton d'autorisation n'est gardé que par son empreinte SHA-256.
- L'adresse de la boutique est saisie par un client : `urlRecuperable` (`src/lib/page-distante.ts`) à la saisie, chaque
  appel par `fetchPublic` (`src/lib/connexion-publique.ts`), chaque corps par `lireCorpsBorne` (`src/lib/corps-borne.ts`),
  1 Mo au plus. Le nouveau chemin entre dans l'inventaire de `tests/lib-adresse-privee.test.ts`.
- `callback_url`, `delivery_url` et la page de retour de Claude Code se dérivent de `PUBLIC_API_URL`, jamais du domaine de
  la console ; le retour de la console, de `APP_URL`.
- Une boutique, un espace (comme `boutique_ailleurs` chez Shopify) ; une plateforme par espace (spec, lot 1).
- `app_name` : « Messaging Me, espace « <nom> » », le nom tronqué à 60 caractères.
- Rien n'est annoncé avant le lot 2 : ni vitrine, ni fiche d'aide, ni section de `features.md`, ni skill du plugin (une
  publication du plugin par un pair emporterait la tête de `main`). Un espace branché entre les deux lots ne reçoit rien.
- Textes de la console au vouvoiement (`tests/web-vouvoiement.test.ts`), sans tiret cadratin.

## À surveiller en relecture

Les cinq cas que la spec implique et qu'un vrai marchand rencontrera ; chacun a son test dans la tâche qui porte le code.
1. Le ping de création d'un webhook : corps de formulaire `webhook_id=<n>`, sans signature. Il doit recevoir 200 (ni 415
   faute d'analyseur de formulaire, ni 401), sinon WooCommerce refuse de créer le webhook (tâche 5).
2. Le même retour d'autorisation posté deux fois, ou deux fois en même temps : une seule finalisation (tâches 3 et 4).
3. Des clés valides d'une boutique B postées avec le jeton demandé pour la boutique A : jamais gardées, aucune boutique
   branchée (tâche 4).
4. Une adresse saisie avec un sous-dossier (WordPress installé sous `/boutique`), des majuscules, une barre finale,
   `http://`, une adresse IP interne, ou une boutique qui redirige vers une adresse interne : rendue canonique ou refusée,
   jamais un appel vers l'intérieur (tâche 2).
5. Un hébergeur qui retire l'en-tête `Authorization` : la lecture réussit par les clés en paramètres de requête, en HTTPS
   seulement (tâche 2).

## Tâches

### 1. La migration, seule et avant le code

Numéro lu par `npm run migrations` au moment de l'écrire (des pairs en prennent). Trois tables, `on delete cascade` sur
l'espace :
- `woocommerce_boutiques` : `tenant_id` en clé primaire ; `adresse` unique (https, canonique, `char_length` borné) ;
  `cles_chiffrees` (nul une fois coupée) ; `secret_webhooks_chiffre` ; `reception` unique (identifiant opaque du chemin des
  webhooks, tiré au hasard) ; `webhooks` (les identifiants créés chez la boutique) ; `nom`, `devise`, `email` (celui des
  réglages de la boutique) ; `etat` (`connectee`, `coupee`) avec `motif_coupure` et `coupee_le` ; `origine` (`console`,
  `claude_code`) ; `branchee_par`, `branchee_le` ; `commandes_depuis` ; `avis_envoye_le`.
- `woocommerce_autorisations` : `empreinte` (SHA-256 du jeton) en clé primaire, `tenant_id`, `adresse`, `origine`, `par`,
  `cree_le`, `expire_le` (30 minutes), `recue_le` (le retour de WooCommerce), `cles_chiffrees` (en attente de la
  finalisation, effacées ensuite), `finie_le`, `echec` (la raison lisible).
- `woocommerce_attestations` : la copie de `shopify_attestations` (migration 0305), avec son index `(tenant_id, le desc,
  id desc)`.

Aucune ne désigne une fiche : la purge RGPD ne les nomme pas. `migration=avant` (des tables neuves : l'ancien code survit).

### 2. L'adresse, la signature et le client WooCommerce

**Fichiers :** créer `src/woocommerce/adresse.ts`, `src/woocommerce/signature.ts`, `src/woocommerce/api.ts` ; tests
`tests/woocommerce-adresse.test.ts`, `tests/woocommerce-signature.test.ts`, `tests/woocommerce-api.test.ts` ; ajouter le
chemin à l'inventaire de `tests/lib-adresse-privee.test.ts`.

**Produit :**
- `adresseBoutique(brut: unknown): string | null` : HTTPS seulement, hôte en minuscules, sous-dossier gardé, barre finale,
  requête et fragment retirés, `urlRecuperable` exigé.
- `verifierSignatureWoo(corps: Buffer, entete: string | undefined, secret: string): boolean` : HMAC-SHA256 du corps brut en
  base64, comparé par `timingSafeEqual` (longueurs égales d'abord).
- `lienAutorisation(p: { adresse: string; nomApp: string; jeton: string; retour: string; rappel: string }): string` :
  `<adresse>/wc-auth/v1/authorize` avec `scope=read_write`.
- Sur un `http: typeof fetch` injecté (`fetchPublic` au câblage), sans jamais lever : `sonderBoutique(http, adresse)`
  (l'index `/wp-json/` annonce `wc/v3`, rend le nom du site), `lireReglages(http, adresse, cles)` (devise :
  `settings/general`, `woocommerce_currency` ; e-mail : `settings/email`, `woocommerce_email_from_address`),
  `creerWebhook(http, adresse, cles, { nom, topic, url, secret })` (rend l'identifiant), `listerNosWebhooks(http, adresse,
  cles, url)`, `supprimerWebhook(http, adresse, cles, id)`. Authentification basique ; sur un 401 qui dit l'en-tête absent,
  un second essai avec `consumer_key` et `consumer_secret` en paramètres. Un refus rend `RefusWoo` (cause `cles`, `droits`,
  `absente`, `interdite`, `panne`), et `estRefusAdresseInterne` donne `interdite`.

**Tests :** les cas 4 et 5 de « À surveiller » ; un vecteur de signature calculé à part ; un octet changé refusé ; un
en-tête absent ou d'une autre longueur refusé sans lever ; un corps de 2 Mo rendu `panne`, jamais lu en entier ; 401,
403 et 404 typés ; une boutique dont l'index ne porte pas `wc/v3` rendue `absente`.

### 3. Le magasin

**Fichiers :** créer `src/woocommerce/store.pg.ts` ; tests `tests/integration/woocommerce.integration.test.ts`.

**Produit :** `PgWooStore` : `lire(tenantId)`, `acces(tenantId)` (adresse et clés déchiffrées, interne au serveur),
`parReception(reception)` (boutique et secret pour la route des webhooks), `ouvrirAutorisation(...)`,
`recevoirAutorisation(empreinte, clesChiffrees): 'recue' | 'inconnue' | 'expiree' | 'deja'` (une seule mise à jour
conditionnelle `where recue_le is null and expire_le > now()`, donc une seule gagnante), `autorisation(tenantId)`,
`finirAutorisation(...)`, `connecter(tenantId, b): 'connectee' | 'boutique_ailleurs' | 'autre_plateforme'` (dans une
transaction : la boutique Shopify de l'espace relue sous verrou, l'unicité de l'adresse), `couper(tenantId, motif)` (efface
les clés), `attestation(tenantId)`, `attester(...)`.

**Tests (intégration, Postgres de la CI, banc PGlite avant le push) :** le cas 2 de « À surveiller » (deux
`recevoirAutorisation` concurrents : une `recue`, une `deja`) ; un jeton expiré ; une adresse déjà branchée ailleurs ;
une boutique Shopify présente, même coupée : `autre_plateforme` ; `tenant_id` dans chaque requête ; la suppression de
l'espace emporte les trois tables.

### 4. La gestion : demander, recevoir, finaliser, couper, attester

**Fichiers :** créer `src/woocommerce/gestion.ts`, `src/woocommerce/finalisation.ts` ; modifier
`src/shopify/gestion.ts` (`connecterShopify` refuse 409 quand l'espace a une boutique WooCommerce : une dépendance
`autrePlateforme(tenantId)` de plus dans `DepsGestionShopify`, requise) ; tests `tests/woocommerce-gestion.test.ts`,
`tests/woocommerce-finalisation.test.ts`, le cas ajouté à `tests/shopify-gestion.test.ts`.

**Produit :**
- `demanderBranchement(deps, tenantId, saisie: { adresse: unknown }, par: string | null, origine: 'console' |
  'claude_code'): Promise<Issue<{ lien: string; expireLe: string }>>` : adresse canonique (400), boutique Shopify (409),
  adresse branchée ailleurs (409), `sonderBoutique` (422 : « WooCommerce n'est pas joignable à cette adresse »), jeton de
  32 octets, `lienAutorisation` avec `app_name`, `user_id` = le jeton, `return_url` selon l'origine.
- `recevoirRetour(deps, corps: unknown): Promise<200 | 400 | 401>` : Zod `safeParse` du JSON de WooCommerce (`key_id`,
  `user_id`, `consumer_key`, `consumer_secret`, `key_permissions`) ; `key_permissions` autre que `read_write` : 400 ;
  `recevoirAutorisation` : seule `recue` rend 200 et enfile la finalisation, le reste 401. Rien d'autre dans la requête :
  WooCommerce attend notre réponse avant de rendre la main au marchand, et un refus lui fait révoquer la clé (à confirmer
  par l'essai réel).
- `finaliserBranchement(deps, empreinte): Promise<IssueFinalisation>` (le travail de la file `woocommerce-branchement`,
  dans `BASE_QUEUES`) : les clés éprouvées par `lireReglages` contre l'adresse DU JETON (le cas 3 : un échec efface les
  clés en attente et note l'échec), `connecter`, puis les webhooks `order.created` et `order.updated` vers
  `<PUBLIC_API_URL>/woocommerce/webhooks/<reception>` (ceux qui existent déjà vers cette adresse ne sont pas recréés : un
  rejeu ne double rien), puis l'e-mail de sécurité, puis `finirAutorisation`. Un échec des webhooks laisse la boutique
  branchée et le dit dans l'état (la relecture du lot 2 les recrée).
- L'e-mail de sécurité : un envoi direct par le client Resend (`src/support/resend.ts`), hors catalogue des e-mails
  produit (l'adresse de la boutique n'est pas une identité), une fois par branchement (`avis_envoye_le`), en français
  ou en anglais selon la langue de l'espace : la boutique, l'espace, la date, et le geste pour révoquer (WooCommerce >
  Réglages > Avancé > API REST, la clé nommée comme l'espace). Resend absent : journalisé, rien n'échoue.
- `etatWoo(deps, tenantId): Promise<EtatWoo>` (boutique, webhooks présents ou à refaire, autorisation en cours ou son
  échec, attestation), `couperWoo(deps, tenantId)` (nos webhooks supprimés au mieux, clés effacées, coupée ; fiches et
  commandes restent), `attesterWoo(deps, tenantId, coche, par, origine, langue)` (exige une boutique, historisé, la phrase
  de `TEXTE_ATTESTATION_SHOPIFY` avec la boutique nommée « WooCommerce »).

**Tests :** le cas 3 ; un rejeu de la finalisation ne crée aucun webhook de plus ; une finalisation sur un espace qui a
entre-temps branché Shopify s'arrête sans rien garder ; l'e-mail part une fois, jamais au rejeu ; `connecterShopify` refusé
quand une boutique WooCommerce existe, et accepté sans elle (le test vérifié dans les deux sens).

### 5. Les routes

**Fichiers :** créer `src/http/woocommerce.ts`, `src/http/woocommerce-publiques.ts` ; modifier `src/server.ts` (trois
entrées du registre, `ServerDeps`), `src/index.ts` et `src/worker.ts` (câblage, fichiers PARTAGÉS : s'annoncer aux
sessions voisines), `src/queue/names.ts`, `tests/parite/hors-espace.ts` (les trois routes publiques et leur raison),
`scripts/auto-attaque.mts` (`FAUSSES_AUTORITES` et les dépendances inertes) ; tests `tests/http-woocommerce.test.ts`,
`tests/http-woocommerce-publiques.test.ts`.

**Produit :**
- Sous la garde admin, Zod `.strict()`, journal `integration.modifiee` / `integration.debranchee` :
  `GET /tenants/:tenantId/integrations/woocommerce` (l'état, jamais une clé),
  `POST /tenants/:tenantId/integrations/woocommerce` (`{ adresse }` : le lien), `DELETE .../woocommerce`,
  `POST .../woocommerce/attestation` (`{ coche, langue? }`).
- `POST /woocommerce/autorisation` : le retour de WooCommerce, l'autorité est le jeton à usage unique (la classe d'accès
  qui le dit, et sa fausse autorité déclarée).
- `POST /woocommerce/webhooks/:reception`, classe `signature-service` : la boutique et son secret trouvés par
  `parReception` AVANT de lire le corps (cache d'une minute, absence comprise) ; un corps de formulaire `webhook_id=<n>`
  sans signature reçoit 200 (le cas 1 : un analyseur de contenu pour ce type sur cette route) ; sinon le HMAC du corps brut
  est vérifié (401 s'il est faux) ; une boutique coupée reçoit 200. Au lot 1, un événement signé est accusé (200) et
  ignoré : le lot 2 le traite.
- `GET /woocommerce/retour` : la page de retour de Claude Code, servie par l'API, statique selon `success` (« Votre
  boutique est branchée, revenez à Claude Code » ou « Le branchement n'a pas abouti »), sans rien relire avec `user_id`.

**Tests :** le cas 1 ; une signature fausse 401 ; un chemin inconnu 401 sans lecture du corps ; un non-admin refusé ;
une clé jamais dans une réponse ; `tests/scope-tenant.test.ts`, `tests/queue-names.test.ts` et `npm run auto-attaque`
verts.

### 6. Les outils de Claude (REPORTÉE au lot 2, 2026-12-05)

Reportée pendant l'exécution : un outil ajouté au catalogue entre dans des pages PUBLIQUES (les tarifs de la vitrine
comptent les outils de chaque offre, la doc des développeurs les liste), ce que « rien n'est annoncé avant le lot 2 »
interdit. Les outils partent avec l'annonce du lot 2 ; l'essai réel du lot 1 se fait par la console. Ce qui suit reste le
contenu prévu.

**Fichiers :** créer `src/mcp/outils-woocommerce.ts` ; modifier les montages et le catalogue que les gardes du MCP
exigent d'un outil neuf (fiches, `FONCTION_DES_OUTILS`, doc générée, tarifs, dictionnaire), `tests/routes-inertes.ts` ;
tests `tests/mcp-woocommerce.test.ts`.

**Produit :** sur le modèle de `OUTILS_SHOPIFY`, `fonction: null`, en anglais :
- `connect_woocommerce` (`store_url`, `customers_consent_attested?`) : rend `authorization_url`, `expires_at` et la
  consigne (ouvrir le lien connecté en administrateur de WordPress, cliquer « Approuver », puis `get_woocommerce_state`) ;
  compte dans les opérations lourdes ; l'attestation n'est enregistrée que sur `true`, jamais à la place du marchand.
- `get_woocommerce_state` : la boutique, ses webhooks, une autorisation en cours ou son échec, l'attestation.
- `disconnect_woocommerce`.

**Tests :** les gardes du catalogue vertes ; un `store_url` en `http://` refusé avec la phrase de la gestion ; l'état ne
porte aucune clé.

### 7. La carte de la console

**Fichiers :** créer `web/components/ReglageWoocommerce.tsx`, `web/lib/api-woocommerce.ts` ; modifier
`web/app/integrations/page.tsx` (un `VoletIntegration cle="woocommerce"`, après Shopify). AUCUN logo : les règles de
marque d'Automattic l'interdisent sans licence (lues le 2026-12-05) ; le volet accepte un signe de la famille d'icônes
(`icone="boutique"`, Phosphor `Storefront`) à la place.

**Produit :** sans boutique : l'adresse, la case de l'attestation (requise pour « Brancher », comme Shopify), puis le lien
d'autorisation ouvert dans l'onglet ; au retour (`#integration-woocommerce`), l'état relu toutes les 3 secondes tant
qu'une autorisation est en cours, puis la boutique, ses webhooks, et « Débrancher » (avec confirmation). La carte lit
l'état défensivement (publiée après l'API).

**Tests :** `tests/web-formes.test.ts`, `tests/web-icones.test.ts`, `tests/web-vouvoiement.test.ts`, et la suite racine
entière, qui lit `web/`.

## Tests

Unitaires et intégration ci-dessus ; chaque garde neuve vérifiée dans les deux sens (le code fautif remis, l'échec et son
symptôme vus, puis restauré). Avant chaque push : `npm run typecheck`, `npm run lint`, `npm run auto-attaque`, la suite
racine, le banc PGlite pour l'intégration ; après, le verdict de la CI job par job.

## Déploiement

1. La migration seule : `migration=avant`, puis relecture en base point par point (colonnes, contraintes sous leur nom,
   index uniques).
2. Le serveur et les outils (tâches 2 à 6) : CI lue, relecture du lot, déploiement `migration=aucune` sur l'approbation
   de Julien, sonde de la route des webhooks (un ping de formulaire rend 200, une signature fausse 401).
3. La carte (tâche 7) APRÈS ce déploiement : elle appelle des routes neuves, et Vercel publie au push.

Aucune variable neuve. Retour arrière : une image antérieure laisse les tables inertes ; les webhooks d'une boutique
branchée reçoivent des 404 et WooCommerce les désactive au cinquième échec, ce que la relecture du lot 2 réparera.

## Méthode de livraison

Implémenteur par lot (moi) et une relecture indépendante du diff complet avant le déploiement du serveur, parce que le lot
ouvre deux routes publiques (un retour qui confie les clés d'une boutique à un espace, une réception signée), garde des
secrets de tiers, et touche `connecterShopify`, un chemin que la production emprunte. Ses invariants ne se voient pas au
compilateur : le jeton à usage unique, la preuve des clés contre l'adresse du jeton, une plateforme par espace. Ni
feature-loop, car ce qui compte se juge sur une vraie boutique, ni workflow.

L'essai réel qui clôt le lot se fait sur la boutique d'essai en ligne (Julien crée le compte chez l'hébergeur, Claude
monte la boutique) : branchement depuis la console (les outils de Claude sont au lot 2), l'écran « Approuver » qui
nomme l'espace, l'e-mail reçu à l'adresse de la boutique, les deux webhooks visibles dans WooCommerce > Réglages > Avancé
> Webhooks et « Actifs » après leur ping ; débranchement (nos webhooks partis ; la clé REST reste, aucune API ne la
supprime, et la carte dit laquelle révoquer) ; un retour forgé (jeton inconnu, puis clés d'une autre boutique avec un vrai
jeton) refusé, et la clé révoquée côté WooCommerce si la boutique le fait ; la taille de l'index `/wp-json/` de la boutique
mesurée, entier et réduit par `_fields`.

## Écarts au plan, décidés pendant l'exécution (2026-12-05)

- La tâche 6 (les outils de Claude) part au lot 2, avec l'annonce publique (voir la tâche).
- « Une plateforme par espace » côté Shopify : relue dans la transaction de `PgShopifyStore.connecter` (un résultat
  `autre_plateforme`), plutôt qu'une dépendance `autrePlateforme` de plus dans `DepsGestionShopify` ; les deux magasins
  prennent le verrou de la ligne de l'espace (`for no key update`).
- Trois fichiers de routes au lieu de deux : la réception des webhooks (`signature-service`) et le retour avec sa page
  (`anonyme`) n'ont pas la même classe d'accès au registre.
- Les jaunes de la relecture indépendante qui touchaient l'essai réel ou la sécurité sont corrigés dans le lot (le
  journal les nomme), le reste est au backlog (`todo.md`).
