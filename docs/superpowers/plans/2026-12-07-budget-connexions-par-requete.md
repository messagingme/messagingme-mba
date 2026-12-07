# Plan : un budget de connexions par requête, et le temps de chaque outil MCP

Brief d'origine : `messagingme-incidents`, `briefs/2026-12-07-mcp-pool-api.md` (incidents 3, 4, 5, 11 à 14 : le pool de
12 d'une copie de l'API plein, la console qui attend, `POST /mcp` en tête des requêtes lentes).

## Ce que la mesure a changé au brief

- **Ni le processeur ni la base** (Cockpit, 2026-12-07) : la copie entre 4 et 17 % de sa limite pendant l'incident 13, et
  entre 4 et 32 % pendant l'incident 14 ; la base à 10 % avec environ 35 connexions stables.
- **Aucune connexion gardée sans servir** sur un chemin chaud : les 19 `pool.connect()` et les 101 transactions passés au
  crible ; seuls des gestes rares tiennent une connexion pendant un appel extérieur, une à la fois.
- **Des rafales** : 170 à 340 prises par minute, attentes de 72 à 99 ms, une seule à 1,4 s, pour une requête SQL de
  0,5 ms. Un seul appel (`get_setup_state` : 12 lectures et quelques-unes par agent) prend tout le pool d'un coup.
- **Décision de Julien (2026-12-07)** : pas de plafond du MCP par copie (le brief, § 4.2), qui ferait payer le MCP. À la
  place, un budget par requête qui vaut pour toutes les routes et tous les outils, et la mesure par outil.

## Tâches

1. `src/db/budget-requete.ts` : `Places` (file bornée en attente), `limiterParRequete(pool)` (enveloppe `pool.query`,
   forme à promesse seule), `poserBudgetDeConnexions(app, max)` (crochet `onRequest`, contexte asynchrone).
2. `src/db/pool.ts` : la limite posée au point de création du pool applicatif (pas celui de la réception de Meta).
3. `src/config.ts` : `DB_CONNEXIONS_PAR_REQUETE`, défaut 4, 0 désactive.
4. `src/server.ts` : le budget posé juste après le contexte de requête, avant toute garde.
5. `src/ops/latence-http.ts` (`preciserRoute`, `routeMesuree`), `src/server.ts` (les deux mesures lisent le motif précisé),
   `src/http/mcp.ts` (`/mcp tools/call:<outil>` pour un nom du catalogue seulement).
6. Tests : `tests/budget-connexions.test.ts`, `tests/latence-http.test.ts`, `tests/deploy-scaleway.test.ts` (pool d'au
   moins trois budgets). Chaque cas vérifié dans les deux sens par mutation scriptée.
7. Doc : `documentation.md` (pool, latence HTTP), journal.

Hors lot : le seuil d'autoscaling (35 vers 25) et `account-status` servi depuis la base (brief, § 5).

## Méthode de livraison

**Implémenteur** (moi) puis une relecture indépendante du diff, parce que le budget s'applique à chaque requête SQL de
l'API en production et porte un invariant invisible : une requête ne doit jamais pouvoir se bloquer elle-même (une
transaction qui lance un `pool.query` pendant que ses places attendent son verrou). D'où le client de transaction jamais
compté et l'attente bornée.

**Essai réel qui clôt le lot** : après le déploiement, une session Claude Code fait une mise en service (`get_setup_state`
et les outils qui suivent) pendant qu'on navigue dans l'Inbox ; dans l'onglet Capacité de `/ops`, les lignes
`POST /mcp tools/call:*` apparaissent, et la part d'attentes du pool de la copie reste sous 5 %. Sur une semaine : plus
d'alerte `veille:pool:api-*` hors déploiement.

## Déploiement

API seule, `migration=aucune`, après les déploiements déjà en file. Aucun écran ne change.

## Suite : le budget partagé par espace pour le MCP (incident 18)

Le budget par requête, en production, n'a pas suffi (incident 18, 21:37 UTC) : la borne de 500 ms laissait partir en
rafale la file d'un `list_agents`, et Claude lance plusieurs outils à la fois. Correctif dans le même esprit, sans plafond
du nombre d'appels : `rattacherAuBudgetDeLEspace` dans la route MCP (un budget par espace et par copie), borne à 10 s.
Même méthode (implémenteur, tests vérifiés par mutation, un test sur la vraie route MCP), même essai réel (n° 359).
