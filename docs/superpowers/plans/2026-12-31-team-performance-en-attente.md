# Team performance, « En attente », critère de statut : plan de livraison

> **Pour un agent qui exécute ce plan :** sous-compétence requise, `superpowers:subagent-driven-development`
> (un implémenteur par lot, puis un relecteur neuf). Les étapes sont des cases à cocher (`- [ ]`).

**But :** un statut de conversation « En attente », le statut comme critère du bloc Condition, et un
sous-onglet Quantitatif > Team performance qui mesure les conversations affectées, par personne.

**Architecture :** « En attente » est une colonne datée de `conversations`, écrite avec son événement dans la
requête du changement, et un invariant : elle n'existe que sur un fil que l'équipe tient. Le critère est un
champ système de plus du bloc Condition, lu à la demande. Team performance découpe par personne affectée les
demandes que Performance mesure déjà, à la lecture, sans rien stocker.

**Pile :** TypeScript, Fastify, pg, Next.js, vitest, Playwright.

**Cadrage :** `docs/superpowers/specs/2026-12-31-team-performance-en-attente-design.md`. Il se lit avant toute
tâche : ce plan n'en répète pas les règles, il dit où elles s'écrivent.

## Méthode de livraison

**Implémenteur par lot, puis une relecture indépendante du diff en fin de lot.** Le lot A (migrations) se
fait en direct. Pourquoi : la production emprunte ces chemins (l'écriture de chaque message reçu, la remise
« personne ne suit », le balayage du délai de reprise, un chiffre affiché à un responsable), et le code
touché porte des invariants qu'aucun test unitaire ne voit (un prédicat recopié mot pour mot pour l'API
publique, un CHECK miroir d'une liste, l'événement dans la requête du changement). Pas de feature-loop : les
critères du fil ne se vérifient pas tous par un test. Pas de workflow.

Deux agents vivants au plus. Un rouge de relecture se corrige avec son test vérifié dans les deux sens, sans
seconde relecture ; les jaunes vont au backlog.

**L'essai réel qui clôt la feature**, sur l'espace d'essai, avec le numéro d'essai de Julien :
1. un robot passe une conversation à l'équipe, on l'affecte à un membre, il répond, il la met « En attente » ;
2. on attend plus que le délai de reprise : elle est toujours à l'équipe, dans le dossier « En attente » ;
3. le client réécrit : elle revient dans « À traiter », chez la même personne, aucun robot ne répond ;
4. « Traité », puis lecture de Team performance avec et sans l'attente déduite, et par l'outil MCP ;
5. un scénario publié dont une condition teste « statut est Traité » prend la bonne sortie.
L'essai s'inscrit dans `docs/prive/ESSAIS-REELS.md`.

## Contraintes globales

- Travailler dans une copie à jour d'`origin/main` : le dossier partagé a plus de 600 commits de retard.
  Commits en plomberie sur `origin/main`, liste de fichiers construite depuis ce qu'on a touché.
- Le numéro d'une migration se lit par `npm run migrations` au moment de l'écrire, il ne s'écrit pas ici.
- `tenant_id = $1` sur chaque requête ; les conversations de test exclues des statistiques.
- Un événement du journal s'écrit dans la requête du changement, et seulement s'il a lieu.
- Libellés : « En attente » / "Pending" (déjà traduit), « Ne plus mettre en attente » / "No longer pending".
  Vouvoiement. Aucun tiret cadratin. Aucun nom de client (dépôt public).
- Un chiffre inconnu s'écrit « non disponible », jamais 0.
- Avant chaque push : `npm run typecheck`, `npm run lint`, `npm test` (suite racine entière, même pour un
  lot limité à `web/`), `npx tsx scripts/auto-attaque.mts`. Les tests d'intégration se jouent au banc PGlite,
  jamais par `npm run test:integration` en local. Après le push, la CI se lit job par job.
- La console ne part qu'après le déploiement de l'API dont elle dépend, et tolère son absence.

## Points de relecture

Les cinq cas que le cadrage implique et qu'un test oublie facilement. Chacun a son test dans la tâche citée.

1. Le client réécrit sur une conversation « En attente » alors que le délai de reprise est écoulé depuis
   des jours : elle reste à l'équipe (tâche 3).
2. Une réaction (un pouce) sur une conversation « En attente » ne lève pas le statut (tâche 2).
3. Un scénario prend le fil pendant qu'on pose « En attente » : jamais « En attente » chez un robot (tâche 2).
4. Réaffectée après la réponse d'un collègue : le chrono de la nouvelle personne part au prochain message
   du client, pas à la réaffectation (tâches 9 et 10).
5. Console et API de versions différentes, dans les deux sens : ni l'Inbox ni l'écran ne cassent (tâches 5
   et 12).

## Ordre et déploiements

| Étape | Contenu | Déploiement |
|---|---|---|
| Lot A | migrations, types du journal | poussé SEUL, `migration=avant`, relu en base |
| Lots B, D, E (serveur) | tâches 2 à 4, 6 et 7, 9 à 11 | un push, un déploiement, sans migration ; puis le plugin, version montée (`plugin.yml`) |
| Lots C, D, E (console) | tâches 5, 8, 12 | push après ce déploiement (Vercel) |
| Lot F | documentation, aide, site | push, puis `aide:charger` en production |

B et E peuvent avancer en parallèle dans deux copies ; D vient après B (il lit `en_attente_le`). Les pages
générées (`doc:md`, `plugin:generer`, `offres:outils`, `aide:carte`, `sdk:contrat`) se régénèrent une fois,
sur l'arbre réuni, avant le push.

---

## Lot A : migrations

### Tâche 1 : la colonne, les deux types du journal

**Fichiers**
- Créer : trois migrations dans `db/migrations/` (colonne ; CHECK élargi ; validation), sur le modèle de
  `0335_groupes_evenements.sql` et `0336_groupes_valider.sql`, et `tests/migration-<n>.test.ts` pour le CHECK.
- Modifier : `web/lib/partage/evenements-conversation.ts` (`TYPES_EVENEMENT`), `web/lib/inbox-detail.ts` (les
  deux phrases de la frise) et son test, les filtres de `tests/migration-{0192,0194,0209,0216,0217,0232,0335}.test.ts`.

**Interfaces produites**
- `conversations.en_attente_le timestamptz`, nulle, sans défaut, sans index.
- `TYPES_EVENEMENT` finit par `'mise_en_attente', 'attente_levee'` ; contrainte `conversation_evenements_type_check`.

- [ ] Écrire le test de la migration : les types du CHECK égalent `TYPES_EVENEMENT`, les deux neufs en dernier. Le voir rouge.
- [ ] Écrire les trois migrations (`lock_timeout` de 5 s ; CHECK en `NOT VALID` ; jamais `conversations` et
      `conversation_evenements` verrouillées dans la même transaction). Compléter la liste et la frise.
- [ ] Suite racine verte, dont `tests/migration-directives.test.ts` et les sept tests de migration retouchés.
- [ ] Pousser seul. Déployer en `migration=avant` sur ce commit ; Julien approuve.
- [ ] Relire en base : type et nullabilité de la colonne, `pg_get_constraintdef` de la contrainte, `convalidated`.

---

## Lot B : « En attente », serveur

### Tâche 2 : écrire et lire le statut

**Fichiers**
- Modifier : `src/inbox/store.pg.ts`, `src/email/fils.pg.ts`, `src/api/conversations-v1.pg.ts`.
- Tests : `tests/integration/inbox-en-attente.integration.test.ts` (créer, sur le modèle d'`inbox-traite`),
  `tests/inbox-evenements.test.ts`, `tests/v1-conversations.test.ts`, `tests/detenteur-du-fil.test.ts`,
  `tests/integration/inbox-compteurs`, `tests/routes-inertes.ts` (doublures).

**Interfaces produites**
- `mettreEnAttente(tenantId: string, conversationId: string, enAttente: boolean, par: AuteurDuChangement): Promise<'fait' | 'inconnue' | 'pas_a_l_equipe'>`.
  Poser exige `control_owner = 'app_human'` dans le `where`. Poser retire « Traité » (`non_traitee`). Retirer
  relance `control_changed_at`. L'urgence, l'escalade et `email_a_traiter_le` ne bougent pas.
- `marquerTraitee(…, true)` et `archiverConversation(…, true)` lèvent « En attente » (`attente_levee`, même auteur).
- `recordInbound(…): Promise<{ rouverte: boolean; attenteLevee: boolean }>` : levée sous le même drapeau que
  « Traité » (pas pour une réaction), cause `CAUSE_MESSAGE_DU_CONTACT`. Même chose pour un e-mail reçu.
- `setControlOwner` : une bascule qui a lieu et fait quitter `app_human` lève « En attente » dans sa requête,
  avec l'auteur ou la cause de la bascule.
- `ATTEND_UN_MESSAGE_SQL` et les deux branches d'`A_TRAITER_SQL` portent `c.en_attente_le is null` ;
  `A_TRAITER_V1_SQL` suit dans le même commit.
- `ListConversationsOptions.enAttente?: boolean`, `ConversationSummary.enAttente: boolean`, compteur `enAttente: number`.
- `reunirLesFils` (Live Chat) ne reporte pas « En attente », comme il ne reporte pas « Traité ».

- [ ] Tests d'intégration, rouges d'abord : poser sur un fil de l'équipe (statut, `mise_en_attente`, sortie
      d'« À traiter », entrée au compteur) ; poser sur un fil d'un robot rend `pas_a_l_equipe` et n'écrit rien ;
      exclusivité avec « Traité » dans les deux sens ; archiver lève ; un message entrant lève et rend
      `attenteLevee: true` ; une réaction ne lève rien ; `setControlOwner` vers `app_workflow` lève ; une
      conversation d'un autre espace rend `inconnue` ; reposer un statut déjà posé n'écrit aucun événement.
- [ ] Implémenter. `tests/inbox-evenements.test.ts` lit le texte de `basculerRangement` : l'adapter sans
      affaiblir ce qu'il garde.
- [ ] Vérifier dans les deux sens le test du point 3 : retirer la garde `control_owner`, le voir rouge, restaurer.
- [ ] Banc PGlite vert sur ces fichiers, suite racine verte.

### Tâche 3 : le fil garde la conversation

**Fichiers**
- Modifier : `src/inbox/delai-reprise.ts`, `src/inbox/store.pg.ts` (`etatDuFil`, `listHeldControl`),
  `src/inbox/control-sweep.ts`, `src/inbox/fil.ts`, et chaque appelant qui transmet `rouverte`
  (`src/webhooks/remise-mba-entrant.ts`, `src/worker.ts`).
- Créer : `src/inbox/en-attente.ts`.
- Tests : `tests/delai-reprise.test.ts` ou son équivalent, le test du balayage, le test de la remise,
  `tests/controle-du-fil-cablage.test.ts`.

**Interfaces**
- Consomme : `mettreEnAttente`, `recordInbound` (tâche 2).
- Produit :
  - `repriseDue(fil: { owner; depuisMs; escaladee; enAttente: boolean }, delaiMs)` : faux si `app_human` et `enAttente`.
  - `etatDuFil` et les lignes de `listHeldControl` rendent `enAttente`.
  - `EntreeDuContact.attenteLevee?: boolean`. Dans `remettreSiPersonneNeSuit`, un fil de l'équipe dont le
    message vient de lever une attente reste à l'équipe AVANT la garde du délai, et ouvre une demande
    (`ouvrirUneDemande`, cause `CAUSE_FIN_D_ATTENTE = 'message du client sur une conversation en attente'`).
  - `poserEnAttente(deps, tenantId, conversationId, par): Promise<'fait' | 'inconnue' | 'prise_refusee'>` dans
    `src/inbox/en-attente.ts` : prend le fil par `reprendreLaMain` s'il n'est pas à l'équipe, puis `mettreEnAttente`.
    Le seul point d'entrée de la route et de l'outil MCP.

- [ ] Tests rouges d'abord : `repriseDue` faux pour un fil en attente quel que soit `depuisMs` ; le balayage
      saute un fil en attente ; la remise, avec `attenteLevee: true` et un délai écoulé depuis trois jours,
      ne confie rien à un robot et ouvre une demande (point 1) ; `poserEnAttente` sur un fil de robot prend
      puis pose, et ne pose rien si la prise est refusée.
- [ ] Implémenter. Une fixture qui construit un fil sans `enAttente` doit cesser de compiler, pas passer.
- [ ] Vérifier le point 1 dans les deux sens : retirer la branche de la remise, voir le test rouge, restaurer.
- [ ] Suite racine verte.

### Tâche 4 : routes et outils de Claude

**Fichiers**
- Modifier : `src/http/inbox.ts`, `src/mcp/outils-inbox.ts`, `src/mcp/outils.ts`, `web/lib/mcp-outils.ts`.
- Tests : `tests/http-inbox.test.ts`, `tests/mcp-inbox.test.ts`, `tests/mcp-lectures-filtres.test.ts`,
  `tests/parite/{adresses,champs,lectures}.ts`, `tests/routes-inertes.ts`.

**Interfaces produites**
- `POST /tenants/:tenantId/conversations/:conversationId/mettre-en-attente` : 200 `{ enAttente: true }`, 404,
  409 quand la prise est refusée. `POST …/ne-plus-attendre` : 200 `{ enAttente: false }`, 404. Tous rôles,
  `invaliderCompteurs`.
- `GET …/conversations?enAttente=1`.
- `update_conversation` : argument `pending: boolean`, refusé avec `done: true` ou `archived: true`.
  `list_conversations` : filtre `pending`.

- [ ] Tests rouges d'abord : les deux routes (200, 404, 409, compteurs invalidés), le filtre, les deux outils, les refus.
- [ ] Implémenter, puis les tables de parité.
- [ ] `npx tsx scripts/auto-attaque.mts` vert. Suite racine verte.

**Fin du lot B :** une relecture indépendante du diff des tâches 2 à 4.

---

## Lot C : « En attente », console

### Tâche 5 : l'Inbox

**Fichiers**
- Modifier : `web/lib/inbox-rangement.ts`, `web/lib/api/inbox.ts`, `web/components/InboxDossiers.tsx`,
  `web/app/inbox/page.tsx`, `web/components/MbaActivationPanel.tsx` (la phrase du délai de reprise).
- Tests : `tests/web-inbox-rangement.test.ts`, `web/e2e/inbox-ranger.spec.ts`,
  `web/e2e/inbox-pastilles-statut.spec.ts`, `web/e2e/inbox-dossiers.spec.ts`, et les mocks de compteurs des
  autres specs.

**Interfaces**
- Consomme : les routes et le compteur de la tâche 4.
- Produit : `ActionRangement` gagne `'attente' | 'ne-plus-attendre'`, `DossierLike` gagne `'enAttente'`,
  `PastilleStatut` gagne `'enAttente'`, `StatutsConversation.enAttente?: boolean`.

- [ ] Tests rouges d'abord : `apresRangement` (poser retire « Traité » et « À traiter », « Traité » et
      « Archivé » lèvent l'attente) ; `destinationsEnLot` par dossier ; la pastille ; depuis « Archivé », seul
      « Désarchiver ».
- [ ] Implémenter : menu « Ranger dans… » de la conversation ouverte et de la sélection, dossier « En
      attente » entre « À traiter » et « Traité », pastille aux trois rendus, message du 409.
- [ ] Point 5 : une API sans compteur `enAttente` cache le dossier, une conversation sans le champ n'a pas
      de pastille. Un e2e le joue.
- [ ] e2e de l'Inbox verts, serveur démarré à la main (`CLAUDE.md`). Suite racine verte.

**Fin du lot C :** relu avec le lot B si les deux sont prêts ensemble, sinon une relecture du diff.

---

## Lot D : critère « Statut de la conversation »

### Tâche 6 : le moteur

**Fichiers**
- Créer : `web/lib/partage/statuts-conversation.ts`.
- Modifier : `src/workflow/conditions.ts`, `src/workflow/wiring.ts`, `src/inbox/store.pg.ts`.
- Tests : `tests/conditions.test.ts`, `tests/condition-contexte-systeme.test.ts`,
  `tests/condition-familles.test.ts`, `tests/automation-runner.test.ts`, `tests/workflow-executor.test.ts`,
  `tests/integration/condition-champs-systeme.integration.test.ts`.

**Interfaces produites**
- `STATUTS_CONVERSATION = ['a_traiter', 'en_attente', 'traitee', 'urgente', 'signalee', 'archivee'] as const`, type `StatutConversation`.
- `Clause` gagne `{ kind: 'statut_conversation'; op: 'is' | 'is_not'; value: StatutConversation }`.
- `EvalContext.statutsConversation?: readonly StatutConversation[] | null` ; `BesoinsContexte.statutsConversation: boolean`.
- `statutsDeLaConversation(tenantId: string, waId: string): Promise<StatutConversation[] | null>` (`null` : pas
  de conversation), bâtie sur les fragments SQL de la liste de l'Inbox, jamais sur une seconde écriture.

- [ ] Tests rouges d'abord : « est » et « n'est pas » pour chaque statut ; deux statuts portés à la fois ;
      pas de conversation (« est » faux, « n'est pas » vrai) ; valeur inconnue fausse ; le besoin n'est levé
      que si une clause le teste (les égalités exactes des trois tests de besoins) ; à l'intégration, les
      statuts d'une conversation en attente, traitée, urgente, archivée.
- [ ] Implémenter, lecture en `.catch(() => null)` comme ses voisines.
- [ ] Suite racine verte.

### Tâche 7 : la recette, Claude, la documentation

**Fichiers**
- Modifier : `src/workflow/recette.ts`, `src/workflow/recette-graphe.ts`, `src/workflow/vue-du-graphe.ts`
  (`CLES_DE_CONDITION`), `src/mcp/outils-scenarios.ts`, `web/app/developers/api/scenarios/page.tsx`.
- Générer : `npm run sdk:contrat`, `cd web && npm run doc:md`. Ne pas toucher `tests/sdk-publie/schema.d.ts`.
- Tests : `tests/workflow-recette-7g9.test.ts`, `tests/mcp-scenario-lecture.test.ts`,
  `tests/mcp-outils-scenarios.test.ts`, `tests/openapi.test.ts`, `tests/sdk-contrat.test.ts`.

**Interfaces**
- Consomme : `STATUTS_CONVERSATION`, la clause (tâche 6).
- Produit : `CHAMP_STATUT = 'systeme:statut_conversation'`, `OPERATEURS_STATUT = ['is', 'is_not'] as const` ;
  la recette `{ champ: 'systeme:statut_conversation', operateur, valeur }` dans les deux sens.

- [ ] Tests rouges d'abord : recette vers clause, clause vers recette, refus d'une valeur hors liste avec un
      message qui énumère, la clé rendue à Claude par la vue du graphe.
- [ ] Implémenter, générer, suite racine verte.

### Tâche 8 : l'éditeur

**Fichiers**
- Modifier : `web/components/ConditionBuilder.tsx`.
- Tests : `web/e2e/workflow-condition.spec.ts`, et un test de parité neuf entre les `kind` du moteur et
  ceux de l'éditeur (`tests/web-condition-kinds-parite.test.ts`), qui n'existe pas aujourd'hui.

- [ ] Test de parité rouge, e2e rouge : choisir « Statut de la conversation » sous « Système », « est »,
      « En attente », enregistrer, rouvrir.
- [ ] Implémenter : champ système, deux opérateurs, liste des six statuts aux libellés de l'Inbox, et la
      phrase d'aide du cadrage sous le champ.
- [ ] e2e et suite racine verts.

**Fin du lot D :** une relecture indépendante du diff des tâches 6 à 8.

---

## Lot E : Team performance

### Tâche 9 : le calcul

**Fichiers**
- Créer : `src/stats/equipe.ts`, `tests/stats-equipe.test.ts`.

**Interfaces produites**
- `PriseEnChargeBrute { conversationId: string; personne: Qui; origine: 'affectee' | 'revenue'; debutLe: Date;
  dansLaPeriode: boolean; reponduLe: Date | null;
  fin: { le: Date; genre: 'traitee' | 'archivee' | 'reaffectee' | 'liberee' | 'groupe' | 'rendue' } | null;
  attentes: Array<{ du: Date; au: Date | null }> }`.
- `LectureEquipe { mesureDepuis: Date | null; prises: PriseEnChargeBrute[]; affectations: Array<{ personne: Qui; n: number }>;
  enAttente: Array<{ personne: Qui; n: number }> }`.
- `Mesure { moyenne: number | null; mediane: number | null; n: number }`.
- `ChiffresEquipe { affectees; prises; revenues; closes; closesSansReponse; sansCloture; enCoursDeLaPeriode;
  enCours; enAttente: number; reponse; clotureBrute; clotureHorsAttente: Mesure }` ; `LigneEquipe = ChiffresEquipe & { qui: Qui }`.
- `PerformanceEquipe { mesureDepuis: string | null; mode: 'ouvre' | 'brut'; fuseau: string; total: ChiffresEquipe; parPersonne: LigneEquipe[] }`.
- `calculerEquipe(lecture: LectureEquipe, ctx: { fuseau: string; horaires: BusinessHours | null; maintenant: Date }): PerformanceEquipe`.
- `lireEquipe(deps: { prises(tenantId, range): Promise<LectureEquipe>; reglages: DepsPerformance['reglages'] }, tenantId, range): Promise<PerformanceEquipe>`.
- Réutilise `Qui`, `centile`, `mesureurDeTempsOuvre`. `personne` n'est jamais `automatique`.

- [ ] Tests rouges d'abord, en mode brut, valeurs en millisecondes :
      début 10:00, réponse 10:05, « Traité » 10:30 : `reponse.moyenne` 300000, `clotureBrute.moyenne` 1800000 ;
      avec une attente de 10:10 à 10:20 : `clotureHorsAttente.moyenne` 1200000, `clotureBrute` inchangé ;
      close sans réponse : `closesSansReponse` 1, hors des deux clôtures ;
      fin `reaffectee`, `liberee`, `groupe`, `rendue` : `sansCloture`, hors des clôtures ;
      hors période et ouverte : seulement dans `enCours` ; ouverte dont l'attente court : pas dans `enCours` ;
      moyenne de 60000 et 180000 : 120000 ; aucune mesure : `null` ;
      le total se calcule sur toutes les prises (A : 60000 ; B : 60000 et 240000 ; total 120000), pas sur les moyennes ;
      en mode ouvré, une nuit entre le début et la réponse ne compte pas ;
      point 4 : la lecture rend `debutLe` au prochain message du client, le calcul le respecte.
- [ ] Implémenter. Suite racine verte.

### Tâche 10 : la lecture

**Fichiers**
- Créer : `src/stats/equipe.pg.ts`, `tests/integration/equipe.integration.test.ts`.
- Modifier : `src/stats/performance.pg.ts` pour EXPORTER `ENTRANT_SQL` et `MESSAGE_SIGNIFICATIF_SQL`, sans
  changer un caractère de la requête des demandes.

**Interfaces**
- Consomme : `LectureEquipe` (tâche 9), `TYPES_OUVERTURE`, `TYPES_FIN`, `MIGRATION_DES_DEMANDES`, `REPONSE_DE_L_EQUIPE_SQL`.
- Produit : `PgEquipeStore.lire(tenantId: string, range: DateRange): Promise<LectureEquipe>`.

La règle que la requête porte : une prise en charge est le recouvrement d'une demande (ouverture, fin) et
d'un intervalle d'affectation à une personne (de son `assignee` à l'événement d'affectation suivant). Son
début applique à son point de départ la règle du début d'une demande : ce point si le dernier message
significatif est entrant, sinon le premier message entrant avant sa fin ; sans lui, pas de prise. Sa
réponse : le premier message de l'équipe dont l'auteur est la personne. La lecture rend les prises commencées
dans la période et toutes celles encore ouvertes.

- [ ] Tests d'intégration rouges d'abord : demande ouverte puis affectée (`affectee`, début à l'affectation) ;
      conversation déjà affectée dont une demande s'ouvre (`revenue`) ; `rouverte` seul : aucune prise ;
      affectation sans demande : comptée dans `affectations`, aucune prise ; point 4 ; la réponse d'un
      collègue ne compte pas ; chaque genre de fin ; attentes rendues dans l'ordre ; collaborateur supprimé
      rendu `ancien` ; rien d'un autre espace ; conversation de test exclue.
- [ ] Implémenter. Banc PGlite vert.
- [ ] `tests/integration/performance.integration.test.ts` inchangé et vert : Performance n'a pas bougé.

### Tâche 11 : la route et l'outil de Claude

**Fichiers**
- Modifier : `src/http/stats.ts`, `src/index.ts` (un seul objet de dépendances, partagé avec MCP),
  `src/mcp/outils-chiffres.ts`, `web/lib/partage/catalogue-mcp.ts`, `web/lib/partage/familles-outils.ts`,
  `web/lib/mcp-outils.ts`, `src/csm/console/fil.ts` (`LECTURES_SANS_TIERS`).
- Générer : `npm run offres:outils`, `npm run plugin:generer`, `cd web && npm run doc:md`.
- Tests : `tests/http-stats-settings.test.ts`, `tests/offres-fonctions.test.ts` (`PARTAGE_DES_STATISTIQUES`),
  `tests/mcp-chiffres-console.test.ts`, `tests/mcp-serveur.test.ts`, `tests/parite/{adresses,lectures}.ts`,
  `tests/routes-inertes.ts`.

**Interfaces produites**
- `GET /tenants/:tenantId/stats/equipe?from&to` : 200 `PerformanceEquipe`, 400 sur une période invalide.
  `StatsRouteDeps.getEquipe(tenantId, range)`.
- Outil MCP de lecture `get_assignment_performance` (`fonction: 'statistiques'`, `du`, `au`), qui rend les
  mêmes chiffres en `snake_case`, les deux temps de clôture compris, et un `a_savoir` qui dit comment on compte.

- [ ] Tests rouges d'abord : la route, la sortie de l'outil, les tables de parité.
- [ ] Implémenter, générer, suite racine et auto-attaque vertes.

### Tâche 12 : l'écran

**Fichiers**
- Créer : `web/app/dashboard/equipe/page.tsx`, `web/lib/equipe.ts`, `tests/web-equipe-parite.test.ts`,
  `web/e2e/quanti-equipe.spec.ts`.
- Modifier : `web/lib/api/stats.ts` (`getEquipe`), `web/lib/nav.ts` (clé `quanti-equipe`, après
  `quanti-performance`, `fonction: 'statistiques'`), `web/components/AppShell.tsx` (union `Tab`),
  `web/lib/nav.test.ts`. Générer `npm run aide:carte`.

**Interfaces**
- Consomme : la route de la tâche 11.
- Produit : `lireEquipe(brut: unknown): PerformanceEquipe | null`, sur le modèle de `web/lib/performance.ts`.

- [ ] Tests rouges d'abord : parité du type serveur et de la validation console ; e2e : les chiffres, le
      choix d'une personne qui ramène les cartes à sa ligne, la case « Déduire le temps En attente » qui
      change la clôture sans nouvel appel, « non disponible » sur un `null`, « pas encore disponible » sur
      un 404 (point 5), la phrase du mode et du « mesuré depuis ».
- [ ] Implémenter l'écran du cadrage, avec les composants de la page Performance. Pas de courbe.
- [ ] e2e, `nav.test`, `aide-carte` et suite racine verts.

**Fin du lot E :** une relecture indépendante du diff des tâches 9 à 12.

---

## Lot F : documentation, aide, site

### Tâche 13 : ce qu'une fonction livrée embarque

- [ ] `features.md` (Inbox, Automatisations, Analytics), puis les empreintes des fiches qui citent ces
      sections, dans le même commit ; `tests/aide-proposer.test.ts` vert avant le push.
- [ ] Fiches : `repondre-dans-l-inbox.md` (statut « En attente »), `bloc-condition.md` (le critère et ses
      deux limites), `lire-mes-resultats.md` et `me-reperer-dans-la-console.md` (le sous-onglet), et une fiche
      publique neuve pour Team performance, en français et en anglais, avec ses captures (`aide:captures`).
- [ ] `npm run vitrine:aide`, versions `en/` retraduites, dictionnaires des autres langues de la vitrine.
- [ ] `documentation.md` (états et rangements, délai de reprise, invariant « En attente = fil de l'équipe »,
      la section des statistiques), `docs/JOURNAL-TECHNIQUE.md` (les migrations, la livraison).
- [ ] `todo.md` : le déclencheur « conversation mise en attente » et la relance par scénario, avec la raison
      du report.
- [ ] `npm run console:langues -- --manquants` pour chaque langue, puis verser les traductions neuves.
- [ ] Après le déploiement : `aide:charger` en production, puis l'essai réel, inscrit dans `docs/prive/ESSAIS-REELS.md`.
