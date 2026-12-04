# Historique des essais de l'agent de Meta (onglet « Tester »)

## Pourquoi

Julien, 2026-12-04 : l'onglet « Tester » de l'agent de Meta ne garde rien, et revenir sur l'onglet le trouve vide.
L'écran tient la conversation dans la page seulement (`web/components/MbaTestPanel.tsx`, état React) et la route
`POST .../mba/:pn/test` (`src/http/mba.ts`) ne fait que relayer `agent_test` chez Meta. L'agent IA, lui, garde ses
essais (`agent_test_runs`, `src/agent/test-runs.ts`) : régler un agent, c'est comparer la même question avant et après
un changement de consigne. Même besoin ici, et les essais doivent se retrouver d'un navigateur à l'autre (Julien,
Edgar).

## Objectifs

- Garder sur le serveur les essais de l'agent de Meta d'un espace, par numéro, et les montrer au retour sur l'onglet.
- Les règles de l'agent IA : les 20 derniers (`ESSAIS_AFFICHES`), 14 jours (`RETENTION_ESSAIS_JOURS`).

## Non-objectifs

- Reprendre une ancienne conversation chez Meta : son `conversation_id` n'a aucune durée de vie documentée.
- Un outil MCP de lecture (l'agent IA en a un, `list_agent_tests`) ; l'export.

## Approches

- **Sur le serveur, comme l'agent IA** : choisie par Julien. Les essais se retrouvent de partout, par toute
  l'équipe ; il faut une table, deux routes, l'écran et la purge.
- **Dans le navigateur seulement** : écartée. Plus rapide (l'écran seul), mais chaque navigateur a ses essais, un
  collègue ne voit pas ceux des autres, et vider le cache les efface.

## Conception

- **Table `mba_test_runs`**, numéro lu par `npm run migrations` sur une copie à jour d'origin : `id`, `tenant_id`
  (cascade depuis `tenants`), `phone_number_id`, `conversation_id` (celui de Meta, qui regroupe les tours d'une
  conversation), `message` (ce que l'administrateur a tapé), `reponse` (`agent_response`, nul permis), `raison`
  (`handoff_reason` ou `no_response_reason`, nul permis), `created_at` ; un index
  `(tenant_id, phone_number_id, created_at desc)`.
- **Store sur le modèle de `TestRunStore`** : `ecrire`, `lister(tenant, numéro, 20)`, `purger(14)`.
- **`POST .../mba/:pn/test`** écrit le tour APRÈS la réponse de Meta, en l'attendant (l'écran relit l'historique
  juste après) ; un échec d'écriture est journalisé et ne fait jamais échouer la réponse, comme `src/agent/essai.ts`.
- **`GET .../mba/:pn/test/essais`** rend les 20 derniers tours.
- **La purge** : la même étape du worker que les essais de l'agent IA (`src/worker.ts`), 14 jours.
- **L'écran** charge les essais à l'ouverture et les montre groupés par conversation, de la plus récente à la plus
  ancienne ; « Nouvelle conversation » n'efface plus rien ; un nouveau message ouvre une nouvelle conversation.

## Contraintes

- **La purge NOMME la table** : la migration part AVANT le code (`migration=avant`), sinon l'étape de purge échoue
  en `42P01`.
- **L'écran part chez Vercel au push, avant l'API** : un 404 de la route de lecture se tait (aucun historique montré).
- La route de lecture est sous `:tenantId` : `tests/scope-tenant.test.ts` la couvre.

## Essai qui clôt

Dans l'onglet « Tester » de Groupama : trois questions, quitter l'onglet, revenir, elles sont là ; puis le même
onglet depuis un autre navigateur.

## Laissé au constructeur

Le libellé de l'historique à l'écran et sa mise en forme, dans les formes de la console (`tests/web-formes.test.ts`).
