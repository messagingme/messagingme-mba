# Historique des essais de l'agent de Meta : plan

**But.** L'onglet « Tester » de l'agent de Meta garde ses essais sur le serveur et les remontre au retour, d'un
navigateur à l'autre. **Spec** : `docs/superpowers/specs/2026-12-04-historique-essais-agent-meta-design.md`.

**Modèle à imiter** : les essais de l'agent IA (`src/agent/test-runs.ts`, `test-runs.pg.ts`, migration 0119, la route
`GET .../agents/:id/tests`, l'écriture sous `try` de `src/agent/essai.ts`, l'étape `essais` du balayage de rétention).
Mêmes constantes, importées et non recopiées : `ESSAIS_AFFICHES` (20) et `RETENTION_ESSAIS_JOURS` (14).

## Méthode de livraison

**En direct, puis une relecture indépendante en fin de lot**, parce que le lot est petit, réversible (une table neuve,
deux routes, un écran) et vérifiable par des tests, et que le seul chemin de production qu'il touche, la réponse du bac
à sable, ne peut pas échouer à cause de lui (l'écriture est sous `try`). La relecture regarde surtout l'isolation
(numéro ET espace sur la lecture) et ce qui lit l'ancien comportement de l'écran. L'essai réel qui clôt la feature est
décrit en fin de plan : les tests d'écran vérifient ce que leur auteur a pensé à vérifier, pas l'usage.

## Tâches

1. **Migration `0340_mba_test_runs.sql`** (numéro lu dans le dossier d'origin, 0339 étant le dernier) : table
   `mba_test_runs` (`id`, `tenant_id` en cascade depuis `tenants`, `phone_number_id`, `conversation_id` nul permis,
   `message`, `reponse`, `raison_passage`, `raison_sans_reponse`, `created_at`), index
   `(tenant_id, phone_number_id, created_at desc)`, `lock_timeout` de 5 s (la clé étrangère verrouille `tenants`).
   **Écart à la spec, mon choix** : deux colonnes de raison au lieu d'une, parce que l'écran rejoue « Passage à un
   humain » et « Pas de réponse » comme deux notes distinctes.
2. **Store** `src/mba/essais.ts` (types `EssaiMba`, `EssaiMbaAEcrire`, `EssaisMbaStore { ecrire(tenant, numéro,
   essai), lister(tenant, numéro, limite), purger(jours) }`) et `src/mba/essais.pg.ts` (`PgEssaisMbaStore`, filtre
   `tenant_id = $1 and phone_number_id = $2` sur la lecture, limite bornée comme `PgTestRunStore`).
   Test : `tests/integration/essais-mba.integration.test.ts` (ordre, limite, isolation par espace ET par numéro,
   purge), joué localement sur le banc PGlite, en CI sur le Postgres jetable.
3. **Routes** (`src/http/mba.ts`) : dépendance REQUISE `essais: Pick<EssaisMbaStore, 'ecrire' | 'lister'>`.
   `POST .../test` écrit le tour APRÈS la réponse de Meta, attendu, sous `try` journalisé (`mba: ESSAI NON
   ARCHIVÉ`) ; la conversation retenue est celle rendue par Meta, sinon celle envoyée ; seuls des textes sont
   gardés. `GET .../test/essais` : contrôle du numéro (`numeroVerifie`, extrait de `contexte` sans le client Meta),
   puis les 20 derniers tours. Tests dans `tests/http-mba.test.ts` : écriture après réponse et ses champs, échec
   d'écriture sans effet sur la réponse, panne de Meta sans écriture, lecture du bon espace et du bon numéro, numéro
   d'un autre espace en 404 sans lecture. `tests/scope-tenant.test.ts` couvre la nouvelle route sans changement.
4. **Câblage** : `src/socle.ts` construit `essaisMbaStore` ; `src/index.ts` le passe à `mba.essais` ;
   `src/worker.ts` ajoute l'étape `essais-mba` au balayage de rétention, juste après `essais` (une étape à elle :
   son échec n'arrête pas les autres). `tests/routes-inertes.ts` : `mbaInerte` reçoit un store inerte.
5. **Écran** : `web/lib/api-mba.ts` (`listerEssaisMba`, et `conversationsMba(essais, sauf)` qui groupe par
   conversation, la plus récente d'abord, tours dans l'ordre, sans la conversation affichée) testé dans
   `web/lib/api-mba.test.ts`. `web/components/MbaTestPanel.tsx` charge l'historique à l'ouverture, le recharge à
   « Nouvelle conversation », le montre sous la conversation (« Vos essais précédents », « Gardés 14 jours »), et un
   échec de lecture (404 tant que l'API n'est pas déployée) ne montre rien. E2e `web/e2e/mba-test-sandbox.spec.ts` :
   l'historique au retour, et son rechargement après « Nouvelle conversation » (le faux serveur apprend
   `/test/essais` AVANT `/test`, qui l'attraperait).
6. **Docs** : `features.md` (l'onglet Tester garde ses essais ; `tests/aide-proposer.test.ts` avant le push),
   `documentation.md` (la ligne Meta Business Agent : `mba_test_runs` et sa purge), le journal à la livraison.

## Contrôles avant le push

`npm run typecheck`, `npm test`, `npm run lint`, `npx tsx scripts/auto-attaque.mts`, l'intégration sur le banc ; dans
`web/` : typecheck, `npm run lint`, `npm test`, l'e2e du bac à sable sur un serveur démarré à la main.

## Déploiement

Un seul commit (l'écran tolère l'absence de la route). `gh workflow run deploy-scaleway.yml --ref main -f
migration=avant` (la purge et l'écriture nomment la table : la migration passe avant le code), l'approbation de Julien,
puis relecture en base (colonnes, index, `confdeltype` de la clé), sonde du vrai code en lecture seule, et `aide:charger`
sur l'image déployée (la fiche publique du répondeur de Meta a changé).

## Essai réel qui clôt

Dans l'onglet « Tester » de Groupama : trois questions, quitter l'onglet, revenir, elles sont là ; puis le même
onglet depuis un autre navigateur. Inscrit dans `docs/prive/ESSAIS-REELS.md`.
