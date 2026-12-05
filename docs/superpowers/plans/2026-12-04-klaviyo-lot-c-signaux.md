# Klaviyo, lot C : les signaux WhatsApp remontent dans Klaviyo (plan d'implémentation)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** un marchand qui a branché Klaviyo (lot B) coche « Envoyer les événements WhatsApp à Klaviyo » ; chaque signal du dictionnaire (réponse, message lu, lien cliqué, désabonnement, conversation analysée, risque...) arrive en événement `em_*` sur le profil Klaviyo de la fiche, quand ce profil est connu, sans jamais en créer un.

**Architecture:** le second adaptateur du dictionnaire des signaux, recopié de Batch (`src/signaux/batch.ts`, `src/signaux/travail-batch.ts`) : une destination de plus pour l'émetteur (`src/socle.ts`), une file `signaux-klaviyo`, un travail qui complète, traduit et pousse. Le réglage vit sur la ligne `integration_klaviyo` du lot B (migration 0344, des colonnes). La règle d'identité devient un paramètre de `completerSignal` (spec : « propre à chaque adaptateur ») ; les champs d'un événement, promis identiques pour tous les outils, sortent de `batch.ts` vers un module commun.

**Tech Stack:** Fastify, pg-boss, Postgres, Next.js, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-integration-klaviyo-design.md`, § « Lot C ». Documentation Klaviyo lue le 2026-12-04 (révision `2026-10-15`) : Create Event, Update Profile, Events API overview, Profiles API overview.

## Décisions prises en écrivant ce plan (2026-12-04)

1. **Les événements seuls ; l'état de la fiche en propriétés du profil attend une mesure.** La spec prévoyait `em_last_intent`, `em_risk_level`... en propriétés du profil Klaviyo. Or la documentation ne dit pas si `attributes.properties` d'un `PATCH /api/profiles/{id}` (ou du profil d'un Create Event) REMPLACE les propriétés du profil ou les COMPLÈTE : seule existe la règle « un champ absent reste inchangé », au niveau des champs, et `meta.patch_properties.unset` pour retirer une clé. Remplacer effacerait les propriétés du marchand : 🔴 anti-objectif ajouté à la spec. Les propriétés reviennent après une mesure sur un compte Klaviyo (backlog). Les événements portent déjà ce que la vitrine promet (`/solutions/klaviyo/` : message lu, lien cliqué, réponse, conversation analysée « avec l'intention et la satisfaction »).
2. **Le profil se désigne par son seul `id`.** Create Event accepte `profile.data.id` comme identifiant (« at least one profile identifier (e.g., id, email, or phone_number) ») ; aucun e-mail, téléphone, `external_id` ni `anonymous_id` ne part, donc rien dont Klaviyo puisse faire un profil. Un `id` effacé depuis chez Klaviyo rend 202 et l'événement se perd (cause documentée d'un 202 sans effet) : ce n'est pas une erreur pour nous.
3. **Les profils connus seulement**, comme la spec : ceux de `klaviyo_profils`, lus par les segments suivis du lot B. Le signal d'un contact sans profil connu est COMPTÉ ; la carte le montre et dit comment élargir (suivre un segment qui contient ces contacts). Chercher le profil par téléphone (une lecture, qui ne crée rien) est écarté en v1 : une lecture par fiche inconnue et un cache de « pas trouvé » à tenir.
4. **Un événement de plus de 24 heures part en `backfill: true`** : Klaviyo l'enregistre sans déclencher de flow (une réponse vieille d'un jour, poussée après une panne, ne lance pas un flow ce matin). Klaviyo accepte tout passé après 1990 : aucun événement n'est écarté pour son âge, contrairement à Batch.
5. **Un appel par événement**, l'un après l'autre, sans l'API en masse (`event-bulk-create-jobs` : asynchrone, 10 appels par seconde, un `unique_id` répété refuse toute la requête). Klaviyo tolère 350 par seconde en rafale et 3 500 par minute ; un job en fait au plus 200 (`SIGNAUX_PAR_JOB`), soit une trentaine de secondes. La priorité de la file (`PRIORITE_SIGNAL`) garde réponses, clics et analyses devant les accusés d'une campagne.
6. **Claude : rien au lot C.** Batch n'a pas d'outil ; l'interrupteur vit sur la carte. Un outil viendra si un marchand le demande.
7. **La suspension est celle de la remontée seule** : un 401 ou un 403 sur un événement (clé révoquée, ou clé sans le droit `events:write`) arrête les événements jusqu'à une clé neuve, et laisse les segments du lot B tels quels (la même clé peut encore les lire). Une clé neuve (`brancher`) lève les deux refus.

## Méthode de livraison

**Implémenteur par lot + revue humaine du DIFF**, parce que le lot pousse des données de contacts vers un outil tiers depuis le worker (chemin de production : chaque accusé de chaque campagne d'un espace qui l'active), et porte des invariants invisibles : jamais de profil créé chez Klaviyo (aucun identifiant autre que l'`id` dans le corps), `tenant_id = $1` sur chaque lecture, suspension sur 401 et 403 sans toucher aux segments du lot B, le résumé (des propos du client) seulement si l'espace l'a coché. Une relecture indépendante en fin de chaque livraison.

**Essai réel qui clôt le lot** (liste unique : `docs/prive/ESSAIS-REELS.md`) : un compte Klaviyo, Klaviyo branché dans la SANDBOX avec un segment suivi qui contient un profil au +33633921577 ; cocher « Envoyer les événements WhatsApp à Klaviyo » ; répondre « Bonjour » depuis le +33633921577 : l'événement `em_replied` apparaît dans l'activité de son profil dans la minute, et le nombre de profils du compte n'a pas bougé ; une clé sans le droit Events fait dire « droits manquants » à la carte. **Substitut tant que Julien n'a pas de compte Klaviyo** : le travail joué de bout en bout contre un faux Klaviyo local (adresse, en-têtes, révision, corps lus tels qu'ils partent), et, après le déploiement, une sonde en lecture seule de la production : la colonne `signaux` vaut `false` partout et la file `signaux-klaviyo` est vide.

**Où l'exécuter** : une copie à part du code (`git worktree add --detach`), publiée sur `origin/main` en plomberie (patch appliqué sur `origin`, jamais l'arbre partagé).

## Livraisons, dans l'ordre (chacune pousse seule)

1. **C0, la migration 0344 seule** : poussée, puis appliquée en production (`migration=avant`, approbation de Julien) AVANT que le code de C1 n'arrive sur `main`. ⚠️ Ce plan disait d'abord « pas de C0 », sur un seul sens de la question (l'ancien code survit à 0344, c'est vrai). La relecture de C1 a posé l'autre : le code de C1 ne survit PAS sans elle. `PgKlaviyoStore.etat` et `brancher` nomment ses colonnes (la carte du lot B, le branchement, les outils de Claude et la relecture de nuit tomberaient en 42703), et l'émetteur des signaux, sur le chemin chaud, les lit à chaque signal. Une session voisine qui déploierait un commit postérieur à C1 en `migration=aucune` casserait le lot B en ligne : c'est la règle du `CLAUDE.md`, une migration qu'un chemin chaud nomme part SEULE.
2. **C1, le serveur** : champs communs, identité par adaptateur, adaptateur, travail, destination, route et vue ; poussé quand 0344 est appliquée en production, puis déployé (approbation de Julien).
3. **C1-console, la carte** : la section « Événements WhatsApp » de Tools > Intégrations > Klaviyo, la fiche d'aide publique, `features.md`. Inerte tant que l'API déployée n'annonce pas `signaux` dans sa vue (la console ne montre la section que sur cette annonce, comme le volet Klaviyo des filtres), donc sans fenêtre où l'écran appelle une route absente. Poussée AVEC C1 (2026-12-04, 0344 relue en production) : un seul déploiement, celui de la tête, sert le serveur et charge lui-même la nouvelle fiche d'aide.

## Global Constraints

- Événement : `POST https://a.klaviyo.com/api/events` (`API_KLAVIYO` du lot B), en-têtes `entetesKlaviyo(cle)` (`Authorization: Klaviyo-API-Key`, `revision` épinglée dans `src/klaviyo/client.ts`, nulle part ailleurs) plus `content-type: application/vnd.api+json` (`FetchTransport` laisse l'appelant le poser).
- Corps : `data.type = 'event'` ; `attributes.metric.data = { type: 'metric', attributes: { name: <nom du dictionnaire> } }` ; `attributes.profile.data = { type: 'profile', id: <profile_id>, attributes: {} }` (le schéma exige `attributes`, vide) ; `attributes.properties` = les champs du dictionnaire et `em_event_id` ; `attributes.time` = la date du signal ; `attributes.unique_id` = `em_event_id` (Klaviyo ne garde que le premier pour un même profil, une même métrique et un même `unique_id`) ; `backfill: true` au-delà de 24 heures.
- Réponse : 202 sans corps = accepté. 401 = clé refusée, 403 = droits manquants : la remontée de l'espace se suspend (cause gardée), le job s'arrête. 429, 5xx, réseau : `withRetry` (`Retry-After` respecté), puis la file rejoue le job ; les mêmes `unique_id` repartent. Tout autre 4xx : terminal pour cet événement, journalisé, le suivant part.
- Droit demandé à la clé pour la remontée : Events en accès complet (`events:write`), en plus de Segments et Profiles en lecture (lot B).
- Les textes : bornés à 300 (`TEXTE_SIGNAL_MAX`, la règle du dictionnaire), vides et absents écartés, une adresse jamais coupée ; le résumé en morceaux (`summary_1` à `summary_3`) et seulement si l'espace l'a coché.
- Le journal des erreurs ne nomme pas l'outil (`NOM_APPEL_SIGNAUX`, le libellé commun) ; une ligne par job et par statut refusé (le nombre d'événements dans ses arguments), jamais une par événement : `agent_tool_calls` n'est pas purgée.
- Isolation : `tenant_id = $1` sur chaque requête neuve ; une seule lecture transverse, nommée : les espaces actifs pour le cache de l'émetteur (comme `PgIntegrationBatchStore.espacesActifs`).
- Le cache des espaces actifs : l'API l'invalide à chaque geste (interrupteur, clé, débranchement) ; le worker rattrape en une minute (`DUREE_CACHE_ESPACES_ACTIFS_MS`).
- Offre : celle de la carte Klaviyo (la console, Pro et au-delà) ; route réservée aux admins, comme les autres routes de la carte.
- File : `signaux-klaviyo` dans `BASE_QUEUES`, relevée toutes les 30 s et sans notification (comme `signaux-batch`), rôle `principal`, `concurrency: 2, groupConcurrency: 1`.

## Review Focus

1. 🔴 **Jamais de profil créé** : le profil du corps est exactement `{ type, id, attributes: {} }`. Test : le corps de chaque type de signal, sérialisé, ne porte ni `email`, ni `phone_number`, ni `external_id`, ni `anonymous_id`, ni propriété de profil.
2. 🔴 **Le résumé** ne part que coché, en morceaux recollables.
3. **L'identité propre à chaque adaptateur** : `completerSignal` exige sa règle ; Batch garde la sienne (une fiche sans `externalId` n'est pas relue pour le contexte d'un accusé, comme avant), les webhooks sortants la leur (toujours), Klaviyo la sienne (profil connu, lu une fois par fiche et par job).
4. **401 et 403** : suspension de la remontée seule, cause montrée, segments du lot B intacts ; une clé neuve la lève ; un espace suspendu sort des espaces actifs.
5. **Un job rejoué après un 5xx** : les mêmes `unique_id` ; les comptes (« envoyés », « sans profil ») écrits une fois, après le dernier événement, seulement par un passage qui ne lève pas.
6. **Les champs d'un événement** sont ceux de Batch, au même nom et à la même valeur, pour chaque type de signal : un test de parité les compare.

---

## C1, le serveur

### Tâche 1 : la migration 0344

**Files:** Create `db/migrations/0344_klaviyo_signaux.sql` ; Test `tests/integration/klaviyo-store.integration.test.ts` (étendu).

- Sur `integration_klaviyo`, `add column if not exists` : `signaux boolean not null default false` (l'interrupteur) ; `signaux_resume boolean not null default false` ; `signaux_refus text` (`check in ('cle','droits')`) et `signaux_refus_le timestamptz`, posés ensemble ou pas du tout (un `check` le dit) ; `signaux_envoyes bigint not null default 0` et `signaux_envoyes_le timestamptz` ; `signaux_sans_profil bigint not null default 0` et `signaux_sans_profil_le timestamptz` (`check >= 0`).
- `set local lock_timeout = '5s'`. Après `migrate` : colonnes, défauts et contraintes relus en base sous leur nom.

### Tâche 2 : les champs d'un événement, communs aux adaptateurs

**Files:** Create `src/signaux/champs.ts` ; Modify `src/signaux/batch.ts` ; Test `tests/signaux-batch.test.ts` (inchangé, doit rester vert), `tests/signaux-champs.test.ts`.

- Sortent de `batch.ts` : les champs de chaque événement (`satisfies` sur les noms du dictionnaire), le nettoyage (vide et absent écartés, textes bornés, adresse jamais coupée) et le résumé en morceaux, en une fonction `champsDuSignal(signal, { resume })` qui rend aussi `em_event_id`. Batch s'en sert sans changer de sortie.

### Tâche 3 : l'identité propre à chaque adaptateur

**Files:** Modify `src/signaux/completer.ts`, `src/worker.ts` (deux appels) ; Test `tests/signaux-completer.test.ts`.

- `completerSignal(lectures, tenantId, signal, poussable)` : `poussable(fiche)` (synchrone ou non) dit si la fiche sera poussée, donc si le contexte d'un message et le lien d'un clic se relisent. Paramètre REQUIS : un adaptateur qui l'oublierait ne compile pas. `contexteComplet` disparaît (les webhooks sortants passent « toujours »), Batch passe `identifiantPoussable`.
- Tests : les cas existants avec la règle de Batch ; une règle qui dit non ne lit ni contexte ni lien, une règle qui dit oui les lit.

### Tâche 4 : l'adaptateur Klaviyo

**Files:** Create `src/signaux/klaviyo.ts` ; Test `tests/signaux-klaviyo.test.ts`.

- `FILE_SIGNAUX_KLAVIYO`, `KLAVIYO_FENETRE_FLOWS_MS` (24 h).
- `versKlaviyo(complets, profils, { resume, flowsDepuis })`, pure : un corps par signal dont la fiche a un profil connu, dédoublonné par `em_event_id` dans le job, `backfill` avant `flowsDepuis` ; rend aussi `sansProfil`.
- `pousserEvenementKlaviyo(transport, cle, corps, retry)` : 2xx = accepté ; sinon une erreur qui porte le statut, `rejouable` (429, 5xx), la cause (`cle`, `droits`, `refus`) et un message qui ne nomme pas l'outil.
- Tests : le corps de chaque type (forme exacte, profil réduit à l'`id`) ; `time`, `unique_id`, `backfill` ; résumé coché ou non ; parité des propriétés avec Batch ; statuts 202, 400, 401, 403, 429 puis 202, 500 épuisé.

### Tâche 5 : le magasin

**Files:** Modify `src/klaviyo/klaviyo.pg.ts` ; Test `tests/integration/klaviyo-store.integration.test.ts`, `tests/signaux-isolation.test.ts`.

- `reglageSignaux(tenant)` (clé chiffrée, interrupteur, résumé, refus) ; `reglerSignaux(tenant, { actifs, resume })` (`false` sans branchement) ; `suspendreSignaux(tenant, cause, cleChiffree)` (seulement pour CETTE clé, comme `refuserCle`) ; `noterSignaux(tenant, { envoyes, sansProfil })` ; `profilsDesFiches(tenant, contactIds)` (le profil vu en dernier pour chaque fiche) ; `espacesSignaux()`, la lecture transverse nommée ; `brancher` lève aussi `signaux_refus` ; `etat` rend les colonnes neuves.
- Tests : isolation entre deux espaces sur chaque méthode ; une clé remplacée entre la lecture et le refus n'est pas suspendue ; un espace suspendu ou décoché sort de `espacesSignaux`.

### Tâche 6 : le travail de la file

**Files:** Create `src/signaux/travail-klaviyo.ts` ; Test `tests/signaux-travail-klaviyo.test.ts`.

- Sur le modèle de `travail-batch.ts` : job lu par `safeParse` (hors contrat : il lève, la DLQ le garde) ; réglage relu (absent, décoché ou suspendu : rien) ; chaque signal complété avec la règle « profil connu » (une lecture par fiche et par job) ; `versKlaviyo` ; les événements poussés l'un après l'autre ; 401 et 403 : suspension, cache invalidé, arrêt ; autre 4xx : compté pour la ligne de journal du job, le suivant part ; rejouable épuisé : journal puis il lève ; à la fin, `noterSignaux`.
- Tests : chaque branche ci-dessus, et un job rejoué qui ne recompte rien.

### Tâche 7 : la destination, la file, le worker

**Files:** Modify `src/socle.ts`, `src/queue/names.ts`, `src/worker/roles.ts`, `src/worker.ts`, `src/index.ts` ; Test `tests/signaux-cablage.test.ts`, `tests/queue-names.test.ts`.

- `socle.ts` : une destination de plus, ses espaces actifs à travers un cache court rendu à l'API pour qu'elle l'invalide.
- `worker.ts` : `queue.work(FILE_SIGNAUX_KLAVIYO, ...)`, la clé déchiffrée à chaque job, le magasin passé ENTIER (ses méthodes lisent `this`).
- Tests : la file est consommée ; l'API invalide le cache à l'interrupteur, au branchement et au débranchement.

### Tâche 8 : le geste du marchand

**Files:** Modify `src/klaviyo/synchro.ts`, `src/http/klaviyo.ts` ; Test les tests de la route et de la vue du lot B (étendus).

- `reglerSignauxKlaviyo(deps, tenant, { actifs, resume })` ; la vue gagne `signaux : { actifs, resume, refus: { cause, message } | null, envoyes, envoyesLe, sansProfil, sansProfilLe }`, `null` sans branchement.
- `PUT /tenants/:tenantId/integrations/klaviyo/signaux`, corps `{ actifs, resume }` en `.strict()`, au journal des actions (`integration.modifiee`, `quoi: 'evenements'`) ; refus en 400 ou 409, jamais en 401 ni en 5xx (règle de la carte).
- `npx tsx scripts/auto-attaque.mts` en local : aucune classe neuve, la route entre dans le module `klaviyo` déjà gardé.

### Tâche 9 : les documents de C1

`documentation.md` (les signaux : deux adaptateurs, l'identité par adaptateur, le module des champs), `docs/JOURNAL-TECHNIQUE.md`, `wip.md`, `todo.md` (les propriétés du profil, en attente de mesure), la spec (décision 1, l'anti-objectif ajouté). Vérifier : `npx tsc --noEmit -p .`, `npm run lint`, `npm test`, l'auto-attaque, l'intégration sur le banc PGlite.

## C1-console, la carte

### Tâche 10 : la section « Événements WhatsApp »

**Files:** Modify `web/lib/api-klaviyo.ts`, `web/components/IntegrationKlaviyo.tsx` ; Test `web/lib/api-klaviyo.test.ts`, `web/e2e/integration-klaviyo-signaux.spec.ts`.

- Le lecteur lit `signaux` champ par champ ; absent : `null`, et la section ne s'affiche pas.
- La section, sous les segments, quand Klaviyo est branché : l'interrupteur « Envoyer les événements WhatsApp à Klaviyo » ; l'option « Joindre le résumé de la conversation » (décochée, avec ce qu'elle envoie : des propos du client) ; « N événements envoyés, le dernier le ... » ; « N signaux sans profil Klaviyo » et comment élargir ; le refus (clé refusée, ou droit Events manquant) et le geste qui le lève ; les noms des événements, avec le lien vers leur dictionnaire.
- e2e (API simulée) : cachée sans l'annonce ; le corps envoyé par l'interrupteur et par l'option ; le refus ; les comptes ; écran de 13 pouces sans débordement.

### Tâche 11 : la fiche d'aide, features

- `docs/aide/fiches/envoyer-les-evenements-whatsapp-a-klaviyo.md` (publique, offre Pro, sans capture), sa version anglaise, le registre de `tests/aide-fiches-format.test.ts`, `npm run vitrine:aide`, le compte des pages de `tests/vitrine-aide.test.ts`, description de 160 caractères au plus ; la phrase du droit Events dans les consignes de clé de la carte.
- `features.md` (la section Klaviyo), l'empreinte de la fiche relue (`tests/aide-proposer.test.ts`).
- 🔴 **Les promesses devenues fausses** (relevées en écrivant C1) : « Nothing is ever written in Klaviyo » dans la
  description de `connect_klaviyo` (`src/mcp/outils-klaviyo.ts`) et « Rien ne s'écrit chez Klaviyo » dans la fiche
  « Cibler un segment Klaviyo » (et sa version anglaise, et leurs pages générées) : la lecture des segments n'écrit rien,
  la remontée écrit des événements. Les reformuler dans cette livraison, celle qui rend l'interrupteur atteignable.
  ⚠️ La description de l'outil change le plugin (`npm run plugin:generer`, `doc:md`, `vitrine:cas`, montée de version) :
  seulement après la publication du plugin de B2, sinon son suivi refuse de publier (`plugin/` aurait bougé).
- Après le push : `aide:charger` en production (montage de `docs/aide` du commit, DEPLOY.md).

## Déploiement

- C0 : CI verte job par job, puis `gh workflow run deploy-scaleway.yml --ref main -f migration=avant -f commit=<sha de C0>` quand la file des déploiements n'a aucun run en attente qu'il remplacerait, approbation de Julien. Après : colonnes, défauts et contraintes relus en base sur la machine (`npm run migrations`, puis les colonnes sous leur nom). Les sessions voisines sont prévenues : tout déploiement d'un commit à partir de C0 peut prendre `migration=avant` sans risque pour l'ancien code.
- C1 : poussé une fois 0344 relue en base ; CI verte job par job, puis le déploiement épinglé (`migration=aucune`), approbation de Julien. Après : la route répond 401 sans session (elle existe), sonde de la file vide. Aucun plugin à publier (aucun outil de Claude).
- C1-console : poussée après le push de C1, CI de la console verte ; la section apparaît avec le déploiement de C1.
