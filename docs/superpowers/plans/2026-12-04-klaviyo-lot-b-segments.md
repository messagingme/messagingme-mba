# Klaviyo, lot B : les segments Klaviyo deviennent des audiences (plan d'implémentation)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un marchand colle sa clé Klaviyo dans Tools > Intégrations, choisit les segments à suivre ; leurs profils deviennent des fiches (accord sous son attestation), relues chaque nuit, et un critère « Segments Klaviyo » cible ces segments dans le mini-CRM, les campagnes et Claude.

**Architecture:** recopie des segments Shopify (lot 6c, migration 0327, `src/shopify/etiquettes*.ts`, `FiltresSegmentsShopify.tsx`) sur une source neuve, l'API Klaviyo, lue avec une clé privée chiffrée comme celle de Batch (`integration_batch`). Les fiches se créent par `upsertManyByPhone`, le chemin de l'import Shopify (accord sous attestation, STOP gardé, limite de contacts de l'offre, aucun événement d'automation). Le critère entre à côté de `CLES_SEGMENT.segmentShopify`.

**Tech Stack:** Fastify, pg-boss, Postgres, Next.js, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-integration-klaviyo-design.md`, § « Lot B ». Étude : `docs/prive/2026-12-04-etude-klaviyo.md`.

## Méthode de livraison

**Implémenteur par lot + revue humaine du DIFF**, parce que le lot emprunte des chemins de production : il crée des fiches et écrit leur accord, il fabrique des audiences de campagnes (donc des envois), et sa migration est nommée par la purge RGPD ; il porte des invariants invisibles (isolation par espace sur chaque requête, membres remplacés seulement en fin de lecture complète, critère refusé plutôt que « personne »). Une relecture indépendante en fin de chaque livraison serveur.

**Essai réel qui clôt le lot** : un compte Klaviyo (gratuit, ouvert par Julien, ou celui du premier marchand) avec un segment qui contient un profil au +33633921577. Brancher la clé dans la SANDBOX, suivre le segment, « Synchroniser maintenant » : la fiche du +33633921577 existe avec l'accord source `klaviyo` ; une campagne ciblée sur ce segment compte 1 destinataire ; le profil retiré du segment dans Klaviyo sort de l'audience à la synchronisation suivante ; une clé révoquée chez Klaviyo fait dire « clé refusée » à la carte.

**Où l'exécuter** : une copie à part du code (`git worktree add --detach`), publiée sur `origin/main` ; le dossier partagé porte le travail d'autres sessions.

## Livraisons, dans l'ordre (chacune pousse seule)

1. **B0, la migration seule** : poussée, puis déployée en `migration=avant` (approbation de Julien), avant tout code qui la lit ; la purge la nomme.
2. **B1, le serveur** : client Klaviyo, store, synchronisation, routes ; déployé (approbation de Julien).
3. **B1-console, le volet Tools > Intégrations > Klaviyo** : poussé APRÈS le déploiement de B1 (un écran qui appelle une route neuve casse dès le push).
4. **B2, le critère** : `segmentKlaviyo` côté serveur, Claude (`klaviyo_segments`, outil d'état), filtres du mini-CRM et des campagnes, fonctionnel, aide ; déployé puis la console poussée.

## Global Constraints

- API Klaviyo : `https://a.klaviyo.com/api`, en-têtes `Authorization: Klaviyo-API-Key <clé>`, `revision: 2026-10-15` (une constante, nulle part ailleurs), `accept: application/vnd.api+json`. Hôte fixe : `fetch` avec `withRetry` (`src/meta/http.ts`), pas la garde d'adresse publique.
- Mesuré le 2026-12-04 : clé invalide ou absente = **401** (`authentication_failed`, `not_authenticated`). 401 et 403 valent « clé refusée » : la synchronisation s'arrête, la carte le dit, rien n'est effacé.
- Segments : `GET /segments/` (10 par page, curseur par `links.next`). Profils d'un segment : `GET /segments/{id}/profiles/?page[size]=100&fields[profile]=phone_number,first_name,last_name` (curseur par `links.next`). 429 : attendre `Retry-After`.
- Droits demandés au marchand pour sa clé : `segments:read`, `profiles:read`. Aucune écriture chez Klaviyo au lot B.
- Au plus **20** segments suivis par espace (`SEGMENTS_KLAVIYO_MAX`, comme Shopify).
- Fiches : `upsertManyByPhone` avec l'accord source `klaviyo` sous l'attestation EN VIGUEUR de l'espace ; sans attestation, la lecture des segments se refuse (`attestation_absente`). Un STOP reste STOP. Un profil sans mobile utilisable, ou refusé par la limite de contacts de l'offre, est COMPTÉ, jamais gardé.
- Isolation : `tenant_id = $1` sur chaque requête de chaque table neuve (rôle propriétaire, pas de RLS).
- Clé chiffrée par `ENCRYPTION_KEY` (le chiffrement de `integration_batch`), jamais réaffichée, jamais journalisée ; branchement et débranchement au journal des actions.
- Offre : la console (Pro et au-delà) ; routes réservées aux admins (`acces: 'tenant'`, garde admin).
- Aucune file ne déduplique : l'unicité de la lecture d'un espace se pose à l'exécution (bail sur la ligne d'intégration, comme `src/campaign/run-lock.ts`), jamais à l'enfilement.
- Le numéro de la migration se lit par `npm run migrations`, il ne s'écrit nulle part avant.

## Review Focus

1. **Un segment de 50 000 profils** : une passe de synchronisation a un budget de temps (`PASSAGE_KLAVIYO_MS`, celui de Shopify) ; au-delà, le curseur est gardé et la passe se ré-enfile ; les membres d'avant restent jusqu'à la fin de la lecture complète. Test : trois pages lues en deux passes donnent les mêmes membres qu'en une.
2. **La clé révoquée en pleine lecture** : 401 à la page 3 : segment marqué `partiel`, membres d'avant gardés, intégration en état « clé refusée », aucune suppression. Test sur le faux transport.
3. **Le même mobile sur deux profils** : une seule fiche, deux liens profil ; le segment compte deux membres Klaviyo et une fiche. Test du store.
4. **Un segment supprimé chez Klaviyo** : `absent_le` posé à la relecture de la liste, ses membres partent, le critère qui le vise est refusé en le nommant. Test du critère (le critère arrive à B2 : B1 prouve la disparition et ses membres).
5. **La limite de contacts atteinte** (Pro, 1 000 fiches) : les profils en trop sont comptés (« N profils non importés : limite de votre offre »), aucune fiche créée au-delà, et les fiches existantes restent membres. Test de la synchronisation.

---

### Tâche 1 (B0) : la migration

**Files:** Create `db/migrations/<numéro libre>_klaviyo_segments.sql` ; Test `tests/integration/klaviyo-segments.integration.test.ts`.

- `integration_klaviyo` (une ligne par espace) : `tenant_id` clé primaire (cascade), `cle_chiffree text not null`, `compte text` (le nom du compte, affiché), `etat text not null check (etat in ('branchee','cle_refusee'))`, `attestation_le timestamptz`, `attestation_par uuid`, `branchee_le timestamptz not null default now()`, `synchro_le timestamptz`, `bail_jusqu_au timestamptz`, `bail_jeton uuid`, `relance boolean not null default false`.
- `klaviyo_segments` : celle de `shopify_segments` sans `requete` ni `requete_asynchrone`, `segment_id text check (segment_id ~ '^[A-Za-z0-9]{1,64}$')`, plus `profils_sans_mobile integer` et `profils_hors_limite integer` (les comptés de la dernière lecture complète).
- `klaviyo_segment_membres` : celle de `shopify_segment_membres` (cascade avec la fiche et le segment, index sur `contact_id`).
- `klaviyo_profils` : `tenant_id`, `profile_id text check (~ '^[A-Za-z0-9]{1,64}$')`, `contact_id` (cascade), `vu_le` ; clé `(tenant_id, profile_id)`, index sur `contact_id`. Sert au lot C.
- `set local lock_timeout = '5s'` (clés étrangères vers `tenants` et `contacts`, tables chaudes).
- [ ] Écrire la migration et son test d'intégration (création, cascades, contraintes sous leur nom).
- [ ] Banc PGlite (mémoire `pglite-preuve-integration`) puis la CI ; pousser SEULE ; déployer `migration=avant` ; relire en base point par point (colonnes, contraintes par `pg_get_constraintdef`, `confdeltype`).

### Tâche 2 (B1) : le client Klaviyo

**Files:** Create `src/klaviyo/client.ts` ; Test `tests/klaviyo-client.test.ts`.

**Interfaces (Produces):** `REVISION_KLAVIYO = '2026-10-15'` ; `type RefusKlaviyo = { ok: false; cause: 'cle' | 'droits' | 'panne'; statut: number }` ; `listerSegments(http, cle): Promise<{ ok: true; segments: Array<{ id: string; nom: string }> } | RefusKlaviyo>` (toutes les pages) ; `pageProfils(http, cle, segmentId, curseur: string | null): Promise<{ ok: true; profils: Array<{ id: string; telephone: string | null; prenom: string | null; nom: string | null }>; suivant: string | null } | RefusKlaviyo>` ; `testerCle(http, cle)` (une page de segments).

- [ ] Tests sur faux transport (`HttpTransport` de `src/meta/http.ts`, comme `tests/signaux-batch.test.ts`) : 401 → `cle`, 403 → `droits`, 5xx et réseau → `panne`, 429 suivi d'un succès (Retry-After lu), curseur suivi jusqu'à `links.next` nul, en-têtes exacts (dont `revision`), réponse mal formée refusée par Zod (`safeParse`), jamais un `as`.
- [ ] Le client ; tests verts ; commit.

### Tâche 3 (B1) : le store

**Files:** Create `src/klaviyo/klaviyo.pg.ts` ; Modify `src/crm/contact-store.pg.ts` (`purgeMany`) ; Test `tests/integration/klaviyo-store.integration.test.ts`.

**Interfaces:** `brancher(tenantId, cleChiffree, compte, attestationPar)`, `debrancher(tenantId)` (la clé, les segments et leurs membres, les liens profils), `lire(tenantId)`, `noterListe(tenantId, segments)` (`vu_le`, `absent_le` des disparus), `suivre(tenantId, ids)` (refus au-delà de 20 ou d'un id inconnu), `debutLecture` / `ecrirePage(tenantId, segmentId, liens: Array<{ profileId, contactId }>, curseur)` / `finLecture(tenantId, segmentId, comptes)` (remplace les membres plus anciens que `lecture_debut`, pose `lu_le`, `membres`, `fiches`) / `marquerPartiel`, `prendreBail` / `rendreBail` (jeton de garde, relance), `etatCle(tenantId, etat)`.
- [ ] Tests d'intégration : isolation entre deux espaces sur chaque méthode, remplacement en fin de lecture seulement, segment décoché qui perd ses membres, segment disparu, bail repris après échéance sans effacer celui d'un autre, `purgeMany` qui efface membres et liens d'une fiche purgée.
- [ ] Le store, `purgeMany` complété ; banc PGlite ; commit.

### Tâche 4 (B1) : la synchronisation

**Files:** Create `src/klaviyo/synchro.ts` ; Modify `src/queue/names.ts` (`klaviyo-segments` dans `BASE_QUEUES`), `src/worker.ts` (câblage, en plomberie : fichier partagé), `src/worker/roles.ts` ; Test `tests/klaviyo-synchro.test.ts`, `tests/queue-names.test.ts`.

- Une passe : bail pris (sinon `relance` et sortie) ; liste des segments relue ; pour chaque segment suivi, pages de profils jusqu'au budget `PASSAGE_KLAVIYO_MS` ; chaque page : `upsertManyByPhone` des mobiles utilisables (accord `klaviyo` sous attestation), liens profils, membres ; fin de lecture complète ; ré-enfilement si le budget est épuisé ou si `relance` est posé ; nuit : `relancerKlaviyoDues` (comme `relancerEtiquettesDues`).
- [ ] Tests : les cinq cas du Review Focus, l'attestation absente (rien lu, cause dite), un profil sans téléphone compté, le câblage du worker tenu (`satisfies` sur l'objet intérieur, règle du `CLAUDE.md`).
- [ ] Le code ; commit.

### Tâche 5 (B1) : les routes

**Files:** Create `src/http/klaviyo.ts` ; Modify `src/server.ts` (registre `modulesDeRoutes`, `acces: 'tenant'`), `src/index.ts` (câblage, en plomberie) ; Test `tests/http-klaviyo.test.ts`.

- `GET /tenants/:tenantId/integrations/klaviyo` (état, compte, attestation, segments avec suivi, `lu_le`, `partiel`, `absent_le`, comptes), `PUT .../cle` (`{ cle, attestation: true }` : testée chez Klaviyo AVANT d'être gardée ; 401/403 rendent un refus lisible), `DELETE` (débrancher), `PUT .../segments` (`{ suivis: string[] }`), `POST .../synchroniser`. Admin seulement ; plafond des routes coûteuses sur `synchroniser`.
- [ ] Tests : refus d'un non-admin, d'un autre espace (`tests/scope-tenant.test.ts` le couvre par le registre), de 21 segments, d'une clé que Klaviyo refuse ; journal des actions sans la clé ; `npx tsx scripts/auto-attaque.mts` vert.
- [ ] Le code ; relecture indépendante de B1 ; déploiement (approbation de Julien) ; sonde du vrai code en lecture seule.

### Tâche 6 (B1-console) : le volet Tools > Intégrations > Klaviyo

**Files:** Modify `web/components/IntegrationKlaviyo.tsx` ; Create `web/lib/api-klaviyo.ts`, `web/components/KlaviyoSegments.tsx` (calqué sur `ShopifySegments.tsx`) ; Test `web/e2e/integrations-klaviyo.spec.ts`.

- Non branché : le champ de la clé (« Créer une clé privée dans Klaviyo : Settings > API keys, droits Segments et Profiles en lecture »), la case d'attestation, « Brancher ». Branché : le compte, la liste des segments à cocher (20 au plus), « Enregistrer les segments suivis », « Synchroniser maintenant », la date de lecture par segment, les comptés (sans mobile, hors limite), « Débrancher » (confirmation par `e2e/aide/confirmation.ts`). Clé refusée : la phrase et le champ pour une nouvelle clé. Le lien vers l'envoi depuis un flow reste.
- [ ] E2E (serveur simulé) ; poussé APRÈS le déploiement de B1 ; CI de la console lue job par job.

### Tâche 7 (B2) : le critère, Claude, les filtres, l'aide

**Files:** Modify `src/crm/segments.ts`, `src/crm/contact-filters.ts` (`CLES_SEGMENT.segmentKlaviyo`, refus nommé comme `lireSegmentsShopify`), `web/lib/partage/segments.ts` et `web/lib/segments.ts` (parité), `src/mcp/cible.ts` (`klaviyo_segments`, ses trois tables de parité, mémoire `csm-virtuel-lot1`), les outils de Claude qui servent les cinq routes de B1 et remplacent leurs exclusions dans `tests/parite/adresses.ts` (l'état `get_klaviyo_state` : branchement, segments, ids ; le branchement avec l'attestation, origine `claude_code` ; le débranchement ; les segments suivis ; la synchronisation ; recette de `catalogue-mcp-doc-md`) ; Create `web/components/FiltresSegmentsKlaviyo.tsx`, l'onglet Klaviyo de l'audience ; `features.md`, `documentation.md`, la fiche d'aide « Envoyer un WhatsApp depuis un flow Klaviyo » complétée ou une fiche « Cibler un segment Klaviyo » ; Test `tests/crm-segments-klaviyo.test.ts`, `web/e2e/filtres-klaviyo.spec.ts`.

**Découpage (décidé le 2026-12-04, comme B1) : deux livraisons.**
- **B2, le serveur et Claude** : le critère `segment_segment_klaviyo` (`CLES_SEGMENT.segmentKlaviyo`, `SegmentsKlaviyoVises`, la
  borne de 20 et le motif d'identifiant dans `web/lib/partage/segments.ts`, dont `src/klaviyo/bornes.ts` les tient), sa garde
  (`src/klaviyo/garde.ts`), sa clause (`klaviyo_segment_membres`), la liste du volet des filtres
  (`GET .../contacts/segments/segments-klaviyo`, à côté de celle de Shopify), `segmentsKlaviyo` dans `SuiviSegmentsVue`,
  `klaviyo_segments` dans la cible de Claude, et QUATRE outils : `get_klaviyo_state`, `connect_klaviyo` (la clé et
  l'attestation, origine `claude_code`), `disconnect_klaviyo`, `sync_klaviyo_segments` (avec `segments`, le choix des segments
  suivis, comme `sync_shopify_customer_tags`). Ils remplacent les cinq exclusions de `tests/parite/adresses.ts`. Leur recette
  (mémoire `catalogue-mcp-doc-md`) : `doc:md`, la vitrine qui compte les outils (`vitrine:cas`, les tarifs et leur dictionnaire
  anglais), `FONCTION_DES_OUTILS`, les familles d'outils du plugin. Puis `features.md`, l'aide, la documentation.
- **B2-console** : le volet Klaviyo des filtres (mini-CRM et audience des campagnes), poussé APRÈS le déploiement de B2.
  Écrit `web/components/FiltresKlaviyo.tsx` (et non `FiltresSegmentsKlaviyo.tsx`) : un volet à lui dans le panneau partagé,
  à côté du volet Shopify. **Pas d'onglet « Klaviyo » dans l'audience** (décidé le 2026-12-04) : la liste de contacts de
  l'audience montre déjà ce volet, et un onglet ajouterait une source de brouillon sur le chemin de l'envoi.

- [x] Le critère : « dans tous » et « dans l'un d'eux », refusé pour un segment pas lu, plus suivi ou disparu (jamais « personne »), « Copier en étiquette Messaging Me » ; parité console et Claude prouvée dans les deux sens.
- [ ] Relecture indépendante de B2 ; déploiement ; console poussée après ; `aide:charger` ; essai réel de la section « Méthode de livraison ».

## Hors lot

- La remontée des signaux dans Klaviyo : le lot C (il lira `klaviyo_profils`).
- Les profils sans mobile : comptés, jamais importés par e-mail.
- Une lecture incrémentale par `joined_group_at` : la relecture complète de la nuit suffit tant qu'aucun segment ne dépasse le budget d'une passe.
