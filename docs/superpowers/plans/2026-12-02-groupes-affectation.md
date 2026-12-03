# Groupes et règles d'affectation de l'Inbox : plan d'implémentation

> **Pour l'exécutant :** suivre ce plan lot par lot, tâche par tâche (`superpowers:executing-plans`). Cases `- [ ]`
> pour le suivi.

**But :** des groupes de membres qui reçoivent et distribuent les conversations, des règles de réaffectation et de
visibilité réglées par l'admin, un bloc « Assigner à un groupe/agent », et une Inbox qui dit à qui est chaque
conversation.

**Architecture :** une cible exclusive sur la conversation (`assigned_to` OU `assigned_group`, contrainte en base). Une
règle unique dans `src/inbox/assignment.ts` (fonctions pures, plus leur jumelle SQL pour la visibilité), appliquée par
le serveur à chaque écriture et à chaque lecture. Une seule écriture « envoyer au groupe » dans `PgInboxStore`, sous
verrou de la ligne du groupe, que le scénario, la route d'affectation et l'outil MCP appellent.

**Pile :** TypeScript, Fastify, pg, Zod, Next 15, vitest, Playwright.

**Spec :** [docs/superpowers/specs/2026-12-02-groupes-affectation-design.md](../specs/2026-12-02-groupes-affectation-design.md)

## Méthode de livraison

**Implémenteur par lot (moi, en direct dans une copie à part d'origin), puis UNE relecture indépendante du diff
entier en fin de lot, puis déploiement.** La raison : les quatre questions répondent presque toutes oui. La production
emprunte ces chemins (chaque message entrant passé à l'équipe, chaque réponse de l'Inbox, chaque lecture de
conversation). La migration touche `conversations`, la table la plus chaude. Le code porte des invariants invisibles
(l'exclusivité personne ou groupe, la jumelle SQL de la visibilité, le verrou du tour de rôle). Feature-loop est donc
écarté, et la relecture humaine du diff s'impose. Pas de workflow multi-agents : le volume est celui d'une personne.

**L'essai réel de chaque lot :**
- lot 1 : dans la console de production, sur la SANDBOX, ouvrir une conversation du dossier « Non affecté »,
  l'affecter : le badge prend le prénom aussitôt ; « Désaffecter » le remet à « Non affectée » ;
- lots 2 et 3 : dans un espace Business de test, deux groupes, l'un « chacun son tour » avec deux agents ; un scénario
  qui assigne au groupe, déclenché trois fois depuis le +33633921577 : les conversations alternent entre les deux ;
- lot 4 : connecté en agent réglé sur « les siennes », la colonne de gauche ne montre que son nom, et l'adresse
  d'une conversation d'un collègue rend « conversation inconnue ».

## Contraintes globales

- Rôle lu = rôle EFFECTIF (`roleEffectif`, `roleAdminEffectifSql`) : en Pro, tout le monde est admin.
- Jamais `assigned_to` et `assigned_group` posés ensemble : poser l'un vide l'autre, dans la même instruction SQL.
- Fonction d'offre `groupes` : Business et Entreprise. Badge, menu « Désaffecter » et correctif : toute offre avec
  l'Inbox.
- Valeurs par défaut des règles = comportement d'aujourd'hui : `agents_peuvent_reaffecter` faux,
  `managers_hors_groupes` vrai, `visibilite_agents` `entreprise`, `visibilite_managers` `entreprise`, les deux cases
  « non affectées » vraies.
- Règles de groupe : `aucune`, `hasard`, `tour_de_role`. Poids entier de 0 à 100, défaut 100, affiché et lu pour les
  seuls agents, en `hasard` seulement.
- Libellés : bloc `['Assigner à un groupe/agent', 'Assign to a group/agent']` ; badge `['Non affectée', 'Unassigned']`,
  sinon le nom du membre (`name`, sinon la partie locale de l'e-mail), ou `Groupe <nom>` ; menu
  `['Désaffecter', 'Unassign']` en premier.
- Console : vouvoiement, pas de tiret cadratin ni demi-cadratin, `t(fr, en)` partout.
- Copie à part d'origin (`scratchpad/mm-groupes`, base notée dans `mm-groupes.base`) ; commit en plomberie sur une
  base figée, patch en trois voies pour tout fichier qu'origin a bougé depuis la base ; zéro suppression inattendue
  (`--numstat` contre origin) avant chaque push.
- Annonce aux sessions voisines (ListAgents puis SendMessage) avant d'éditer `src/index.ts`, `src/server.ts`,
  `src/worker.ts`, et à chaque push, avec le numéro de migration pris.
- Avant chaque push : `npm test`, `npm run typecheck`, `npm run lint`, `npx tsx scripts/auto-attaque.mts` à la racine ;
  dans `web/` : `npx tsc --noEmit`, `npx vitest run` (suite entière), `npm run lint`, et les e2e des écrans touchés
  (serveur Next démarré à la main, CLAUDE.md du dépôt). Un écran qui appelle une route neuve tolère son absence (404).

## Points de vigilance de la relecture

1. Deux conversations envoyées en même temps à un groupe « chacun son tour » de deux agents : elles vont à deux agents
   différents. Test d'intégration concurrent en tâche 3.4.
2. Un agent passé manager, désactivé, ou jamais connecté ne reçoit plus rien par distribution, et un groupe sans
   agent éligible (ou tout à poids 0 en hasard) garde la conversation au niveau du groupe. Tests en 3.3 et 3.4.
3. Un groupe supprimé : ses conversations reviennent au pot commun, et un scénario qui le vise envoie au pot commun en
   le disant dans l'éditeur. Tests en 2.3, 3.4 et 3.7.
4. Un écrivain d'affectation oublié (campagne, prise, scénario, HubSpot) qui pose une personne sans vider le groupe :
   la contrainte le refuserait en production. Test d'inventaire en 3.4.
5. Un agent qui appelle directement une route de conversation (lien, API) sur une conversation qu'il ne voit pas :
   404 sur CHAQUE route, lecture comme écriture. Test dynamique en 4.3.

---

## Lot 1 : badge et correctif (console seule)

### Tâche 1.1 : l'état d'affectation de la conversation ouverte

**Fichiers :** créer `web/lib/inbox-affectation.ts`, `web/lib/inbox-affectation.test.ts`.

**Interfaces produites :**
- `libelleAffectation(c: Pick<Conversation, 'assignedTo' | 'assignedToName'>, t: Traduire): string` : « Non
  affectée » si `assignedTo` vaut `null` ou est absent ; le nom ; « Membre retiré » si l'identifiant n'a pas de nom.
- `apresAffectation(c: Conversation, r: { assignee: string | null; nom: string | null }): Conversation` : pose
  `assignedTo`, `assignedToName`, et `assignedToMe: false` (la liste rechargée dira la vérité).

- [ ] Tests : les trois libellés ; `apresAffectation` avec `null` vide les deux champs ; avec un membre, les pose.
- [ ] Les faire échouer (`cd web && npx vitest run lib/inbox-affectation.test.ts`), écrire le module, les voir passer.

### Tâche 1.2 : badge, menu d'action et mise à jour immédiate

**Fichiers :** créer `web/components/InboxAffectation.tsx` ; modifier `web/app/inbox/page.tsx` (retirer
`AffectationControl`, l'en-tête du fil, le `Thread`) ; modifier `web/e2e/inbox-affectation.spec.ts`.

**Interfaces :**
- `BadgeAffectation({ conversation })`, `data-testid="assignment-badge"`, rendu pour TOUS les rôles, à côté du badge
  de statut.
- `MenuAffectation({ session, conversation, onAffecte })`, `data-testid="assignment-select"` : un menu d'action
  (valeur toujours vide), « Affecter… » en tête, puis « Désaffecter » si la conversation est affectée, puis les
  membres de `listMembresAffectables` sauf l'affectataire actuel. Après succès : `onAffecte({ assignee, nom })`.
- `BoutonPrendre` (« Je m'en occupe ») inchangé dans son comportement.
- `Thread` reçoit `onAffecte`, que la page traduit en `setSelected((p) => p ? apresAffectation(p, r) : p)` puis
  recharge la liste.

- [ ] e2e d'abord : 🔴 « affecter depuis Non affecté : le badge prend le nom aussitôt » (le faux rend une liste VIDE
  pour `affectee=aucune` après le PATCH, comme le vrai serveur) ; « le menu commence par Désaffecter quand la
  conversation est affectée » ; « Désaffecter envoie `assignee: null` et le badge dit Non affectée » ; mettre à jour
  les tests existants (le menu ne porte plus de valeur, le badge porte le nom, y compris pour un membre révoqué).
- [ ] Implémenter, lancer la suite e2e `inbox-affectation` et `inbox-dossiers`.
- [ ] Preuve dans les deux sens : retirer la ligne `setSelected(... apresAffectation ...)`, voir le test 🔴 rougir sur
  « Non affectée », restaurer (comparaison au fichier sauvegardé, `md5sum`).

### Tâche 1.3 : doc et livraison du lot 1

- [ ] `features.md` (section de l'affectation dans l'Inbox) et la fiche `docs/aide/fiches/repondre-dans-l-inbox.md`,
  son empreinte recalculée (`tests/aide-proposer.test.ts` vert) ; si elle est publique : `npm run vitrine:aide`, version
  anglaise, `aide:charger` après le push.
- [ ] Journal technique (l'entrée du lot), relecture indépendante du diff, push, puis essai réel du lot 1.

## Lot 2 : les groupes

### Tâche 2.1 : migration

**Fichiers :** `db/migrations/<n>_groupes.sql` (numéro lu sur origin frais, annoncé), et si besoin une seconde,
`-- migrate: no-transaction`, pour l'index partiel en `CONCURRENTLY`. Skill `migrations-postgres` avant d'écrire.

- [ ] `groupes` (id, tenant_id en cascade, `nom` 1 à 60 caractères après `btrim`, `regle` en CHECK nommé
  `groupes_regle_check`, dates) ; unique `(tenant_id, lower(nom))`.
- [ ] `groupe_membres` (groupe_id et user_id en cascade, tenant_id, `poids` smallint 0 à 100 défaut 100 en CHECK nommé,
  `derniere_reception_le`, `entre_le`) ; clé `(groupe_id, user_id)` ; index `(user_id)`.
- [ ] `conversations.assigned_group` nullable ; clé étrangère `on delete set null` et CHECK
  `conversations_cible_unique_check` (`assigned_to is null or assigned_group is null`) posés `not valid` puis validés ;
  index partiel `(tenant_id, assigned_group) where assigned_group is not null`.
- [ ] `conversation_evenements.groupe_id` (clé étrangère `on delete set null`) et le type `affectee_groupe` dans
  `conversation_evenements_type_check` (le motif de 0232 : lire le nom de la contrainte en base d'abord).
- [ ] `tenant_settings` : les six colonnes des contraintes globales, CHECK nommés sur les deux textes.
- [ ] `tests/integration/groupes.integration.test.ts` : la contrainte refuse personne + groupe ; supprimer un groupe
  vide `assigned_group` ; supprimer un membre de l'espace le retire de ses groupes ; poids 101 refusé.
- [ ] Inventaires de tables (purge, export, RGPD) : la suite dit s'il faut y nommer les deux tables.

### Tâche 2.2 : la fonction d'offre `groupes`

**Fichiers :** `src/offres/offres.ts` (`FONCTIONS`, `FONCTIONS_BUSINESS`) et chaque table indexée par `Fonction` que le
compilateur signale (libellés de refus, écran Offre).

- [ ] Test : Business et Entreprise l'ont, Pro et Base non.

### Tâche 2.3 : le magasin des groupes

**Fichier :** créer `src/inbox/groupes.pg.ts` (`PgGroupesStore`, méthodes appelées sur l'objet).

**Interfaces produites :**
- `type RegleGroupe = 'aucune' | 'hasard' | 'tour_de_role'`.
- `interface Groupe { id: string; nom: string; regle: RegleGroupe; conversations: number; membres: MembreDeGroupe[] }`,
  `interface MembreDeGroupe { userId: string; nom: string; role: string; poids: number }`.
- `lister(tenantId): Promise<Groupe[]>` ; `creer(tenantId, nom): Promise<Groupe | 'nom_pris'>` ;
  `modifier(tenantId, groupeId, patch: { nom?: string; regle?: RegleGroupe }): Promise<Groupe | 'nom_pris' | null>` ;
  `supprimer(tenantId, groupeId): Promise<{ rendues: number } | null>` ;
  `poserMembre(tenantId, groupeId, userId, poids?: number): Promise<boolean>` (ajoute ou change le poids ; faux si le
  groupe ou le membre n'est pas de l'espace) ; `retirerMembre(tenantId, groupeId, userId): Promise<boolean>`.

- [ ] `tests/integration/groupes-store.integration.test.ts` : isolation (un groupe de A invisible et intouchable depuis
  B) ; un membre d'un autre espace refusé ; nom pris sans tenir compte de la casse ; `supprimer` rend le nombre de
  conversations revenues au pot commun.

### Tâche 2.4 : les routes des groupes

**Fichiers :** créer `src/http/groupes.ts` (`registerGroupes(app, deps, gardeAdmin)`) ; `src/server.ts` (entrée
`entree('groupes', 'tenant', deps.groupes, ..., toutes('groupes'))`, annoncée) ; `src/index.ts` (câblage, annoncé) ;
`tests/parite/offres-superieures.ts` (une entrée par route, `quoi` nommant les outils de 2.6).

**Routes** (admin, fonction `groupes`, corps lus par des schémas Zod exportés `corpsGroupe`, `corpsMembreGroupe`) :
`GET /tenants/:tenantId/groupes`, `POST .../groupes`, `PATCH .../groupes/:groupeId`, `DELETE .../groupes/:groupeId`,
`PUT .../groupes/:groupeId/membres/:userId` (corps `{ poids? }`), `DELETE .../groupes/:groupeId/membres/:userId`.
Chaque écriture passe au journal d'audit, signée de son auteur, et au lecteur du journal
(`web/lib/partage/actions-journal.ts`).

- [ ] `tests/http-groupes.test.ts` : manager et agent 403 ; nom vide ou de 61 caractères 400 ; poids hors bornes 400 ;
  groupe inconnu 404 ; nom pris 409 ; audit écrit. `tests/scope-tenant.test.ts` et l'auto-attaque couvrent le module
  sans rien ajouter.

### Tâche 2.5 : la carte Groupes de Compte & équipe

**Fichiers :** créer `web/lib/api/groupes.ts`, `web/components/GroupesCard.tsx` ; modifier `web/app/admin/page.tsx` ;
créer `web/e2e/groupes.spec.ts`.

- [ ] La carte de la spec § 7.6 ; fermée en Pro avec le lien vers l'offre (le composant de cadenas existant) ;
  masquée si la route rend 404 (API pas encore déployée).
- [ ] e2e (faux serveur) : créer ; basculer un membre ; en « Au hasard », un poids en face des seuls agents ;
  supprimer, la confirmation dit le nombre de conversations rendues.

### Tâche 2.6 : les outils MCP des groupes

**Fichiers :** créer `src/mcp/outils-groupes.ts` ; catalogue (`web/lib/partage/catalogue-mcp.ts`,
`web/lib/mcp-outils.ts`, `web/lib/partage/familles-outils.ts`) ; `FONCTION_DES_OUTILS` de `tests/mcp-serveur.test.ts` ;
faux inerte dans `tests/routes-inertes.ts` si une dépendance requise entre dans `DepsMcp`.

**Outils** (fonction `groupes`) : `list_groups` (lecture) ; `create_group` (`name`, `rule?`) ; `update_group`
(`group_id`, `name?`, `rule?`, `members?` = la liste COMPLÈTE `[{ member_id, weight? }]`, qui remplace) ;
`delete_group` (destructif). Mêmes fonctions de service que les routes.

- [ ] `tests/mcp-outils-groupes.test.ts` : créer, remplacer les membres, supprimer ; refus en Pro avec le lien de
  l'offre.
- [ ] Régénérer : `cd web && npm run doc:md`, `npm run vitrine:cas`, `npm run plugin:generer` ; compteurs d'outils de
  `site/tarifs/index.html` et de `scripts/vitrine/anglais/tarifs.json`.

### Tâche 2.7 : doc et livraison du lot 2

- [ ] Fiche nouvelle, non publique, `docs/aide/fiches/repartir-les-conversations-en-groupes.md`, `features.md` et empreintes, `documentation.md`
  (tables, invariant d'exclusivité), journal technique.
- [ ] Relecture indépendante ; push ; déploiement `migration=avant` ; relecture en base point par point (CLAUDE.md du
  dépôt) ; plugin publié, version montée ; `aide:charger`.

## Lot 3 : affectation à un groupe, réaffectation

### Tâche 3.1 : les règles pures

**Fichier :** `src/inbox/assignment.ts` (réécrit) ; `tests/inbox-assignment.test.ts`.

**Interfaces produites :**
- `type VisibiliteAgents = 'siennes' | 'groupes' | 'collegues' | 'entreprise'`, `type VisibiliteManagers = 'groupes' |
  'entreprise'`, `interface ReglesAffectation` (les six réglages), `REGLES_PAR_DEFAUT`.
- `interface PorteeActeur { acteur: ActeurConversation; mesGroupes: ReadonlySet<string>; mesCollegues:
  ReadonlySet<string>; regles: ReglesAffectation }` ; `interface CibleConversation { assignedTo: string | null;
  assignedGroup: string | null }` ; `type CibleAffectation = { membre: string } | { groupe: string } | null`.
- `voit(p, c): boolean`, `peutEcrire(p, c): boolean`, `peutPrendre(p, c, agentsPeuventPrendre): boolean`,
  `peutReaffecter(p, c): boolean`, `cibleAutorisee(p, cible: CibleAffectation): boolean`, exactement la spec § 7.2.

- [ ] Tests en table : chaque rôle × chaque visibilité × chaque forme de cible ; « aucun groupe » ouvre toutes les
  cibles ; un agent ne réaffecte que les siennes ; désaffecter suit réaffecter ; admin sans limite. Les appelants de
  l'ancienne signature (`src/http/inbox.ts`, `src/http/hubspot-conversation.ts`, leurs tests) suivent dans 3.5 et 3.11.

### Tâche 3.2 : la portée de l'acteur

**Fichier :** `src/inbox/store.pg.ts` : `porteeDe(tenantId, acteur): Promise<PorteeActeur>` (une requête : réglages,
mes groupes, mes collègues ; un admin effectif ne lit rien). Mise en cache 5 s par (espace, membre) dans le module de
routes (`cacheCourt`), invalidée par préfixe à chaque écriture de groupe ou de règle de cette copie.

- [ ] Test d'intégration : collègues = membres de tous mes groupes, moi compris ; réglages absents = défauts.

### Tâche 3.3 : le choix du destinataire

**Fichier :** créer `src/inbox/distribution.ts`, `tests/inbox-distribution.test.ts`.

**Interface :** `choisirDestinataire(regle: RegleGroupe, candidats: Candidat[], aleatoire: () => number): string |
null`, `interface Candidat { userId: string; poids: number; derniereReceptionLe: Date | null; entreLe: Date }`.

- [ ] Tests : `aucune` rend `null` ; `hasard` suit les poids cumulés (aléa 0 et 0,999), ignore les poids 0, rend `null`
  si tous valent 0 ; `tour_de_role` prend d'abord qui n'a jamais reçu, puis la réception la plus ancienne, puis
  `entreLe`, puis `userId`.

### Tâche 3.4 : envoyer au groupe, et l'exclusivité partout

**Fichier :** `src/inbox/store.pg.ts`.

**Interface produite :** `envoyerAuGroupe(tenantId, ref: { conversationId: string } | { waId: string }, groupeId,
par: AuteurDuChangement): Promise<{ groupe: { id: string; nom: string }; personne: { id: string; nom: string } | null }
| 'groupe_inconnu' | null>` (`null` = conversation inconnue). Transaction sur un client : `select ... from groupes ...
for update`, candidats (rôle effectif `agent`, actifs, déjà connectés, membres), choix par 3.3, écriture exclusive,
`derniere_reception_le`, événement (`affectee_groupe`, ou `assignee` avec la cause du groupe et de sa règle).

- [ ] Écrivains existants rendus exclusifs : `setAssigneeByWaId`, `assignerSiLibre`, `setAssignee`, `prendreSiLibre`
  (prise d'une conversation de mon groupe permise), `campagneAssignanteDuContact` (`and cv.assigned_group is null`).
- [ ] `tests/affectation-exclusive.test.ts` : chaque `set assigned_to` de `src/` vide aussi `assigned_group`.
- [ ] Intégration : tour de rôle sur trois envois (A, B, A) ; deux envois CONCURRENTS sur deux agents vont à deux
  agents ; hasard avec un aléa fixé ; sans candidat, la conversation reste au groupe ; groupe supprimé =
  `'groupe_inconnu'` ; un manager ou un agent désactivé ne reçoit pas ; l'événement est écrit une fois.

### Tâche 3.5 : les routes de l'Inbox

**Fichiers :** `src/http/inbox.ts` ; `src/http/groupes.ts` (règles de réaffectation) ; parité.

- [ ] `PATCH .../assignee` : corps `corpsAffectation` = `{ assignee: string | null }` OU `{ groupe: string }` ; garde
  `peutReaffecter` puis `cibleAutorisee` ; rend l'état final (`assignee`, `assigneeNom`, `groupe`).
- [ ] `GET .../conversations/membres-affectables` rend `{ membres, groupes }` filtrés par `cibleAutorisee`, ouverte à
  l'agent qui peut réaffecter.
- [ ] La liste ajoute à chaque conversation `assignedGroup`, `assignedGroupName`, `peutAffecter` ; accepte
  `?groupe=<id>` ; `refusAffectation` et la prise passent par les nouvelles règles.
- [ ] `GET` et `PATCH /tenants/:tenantId/regles-affectation` (écriture partielle : seules les règles données changent) (admin, fonction `groupes`) pour les deux règles de
  réaffectation, au journal des actions (`settings.regles_affectation` ; l'historique des réglages ne couvre que l'agent
  de Meta et les agents IA).
- [ ] `tests/http-inbox.test.ts` : agent sans droit 403 ; agent permis, sa conversation, cible collègue 200, cible hors
  de ses groupes 403 ; manager borné 403 hors de ses groupes ; admin partout ; cible groupe = `envoyerAuGroupe`.

### Tâche 3.6 : le scénario

**Fichiers :** `src/workflow/engine.ts` (`rest: { status: 'inbox'; cible: CibleAffectation }`, lu depuis `assigneA`
ou `groupeA`), `src/workflow/executor.ts` (`escalateToHuman(tenant, waId, cible, escalade, workflowId, prevenir)`,
trois appels), `src/workflow/wiring.ts`, `src/workflow/vue-du-graphe.ts`, `src/workflow/recette-graphe.ts`,
`src/ops/duplication/graphe.ts` (débrancher `groupeA`, `groupeNom`).

- [ ] Tests : le moteur rend la cible groupe ; le câblage appelle `envoyerAuGroupe` (`tests/controle-du-fil-cablage.test.ts`) ;
  la duplication débranche le groupe ; la recette dit toujours le bloc « laissé à l'éditeur ».

### Tâche 3.7 : le bloc dans l'éditeur

**Fichiers :** `web/components/WorkflowConfigPanel.tsx` (pot commun, groupes fermés en Pro, membres ; `groupeA`,
`groupeNom` exclusifs avec `assigneA`) ; `web/lib/nodeMeta.ts` et les libellés du moteur ; `web/lib/mesures-scenario.test.ts`
et tout e2e ou capture qui cite l'ancien titre (`git grep "Assigner à un agent"`).

- [ ] Un groupe supprimé est signalé comme un membre retiré (« ira au pot commun »).

### Tâche 3.8 : l'Inbox avec les groupes

**Fichiers :** `web/components/InboxAffectation.tsx`, `web/components/InboxDossiers.tsx`, `web/lib/api/inbox.ts`
(`Conversation.assignedGroup`, `assignedGroupName`, `peutAffecter` ; `CompteursInbox.parGroupe`) ;
`src/inbox/store.pg.ts` (`compterConversations` ajoute `parGroupe`).

- [ ] Le menu : « Désaffecter », puis les groupes, puis les personnes ; le badge « Groupe <nom> » ; une ligne par
  groupe sous « Non affectées », après un séparateur. e2e.

### Tâche 3.9 : la section « Affectation et visibilité » (deux règles)

**Fichiers :** `web/app/parametres/page.tsx`, client d'API ; e2e. Fermée en Pro ; la section « prendre » dit « ou de
leur groupe ».

### Tâche 3.10 : Claude

- [ ] `assign_conversation` (`group_id`, exclusif avec `member_id`, rend l'état final) ; `list_conversations` (filtre
  `group_id`, champs `assigned_group`, `assigned_group_id`) ; `get_conversation` ; `get_inbox_settings` et
  `update_inbox_settings` (`agents_can_reassign`, `managers_outside_groups`, refusés en Pro). Tests, régénérations de
  2.6.

### Tâche 3.11 : la carte HubSpot

- [ ] `src/http/hubspot-conversation.ts` lit la portée et `peutEcrire` ; test du refus sur une conversation d'un groupe
  dont l'auteur n'est pas membre.

### Tâche 3.12 : doc et livraison du lot 3

- [ ] Fiches `bloc-assigner` (publique : `vitrine:aide`, anglais, captures), `repondre-dans-l-inbox`, `groupes` ;
  `features.md` et empreintes ; `documentation.md` (règles § 7.2) ; journal.
- [ ] Relecture indépendante ; push ; déploiement `migration=aucune` ; plugin ; essai réel des lots 2 et 3.

## Lot 4 : visibilité

### Tâche 4.1 : la jumelle SQL

**Fichier :** `src/inbox/assignment.ts` : `visibiliteSql(params: { role: string; userId: string; mode: string;
nonAffectees: string }): string` (alias `c`, sous-requêtes sur `groupe_membres`).

- [ ] `tests/integration/inbox-visibilite.integration.test.ts` : sur une table de cas, la requête et `voit` rendent le
  même verdict, conversation par conversation.

### Tâche 4.2 : le magasin lit pour un acteur

**Fichier :** `src/inbox/store.pg.ts` : `listConversations`, `compterConversations`, `countUnread`, `countATraiter`,
`detailConversation`, `getConversationContext` prennent la portée ; `parMembre` et `parGroupe` ne rendent que les lignes
que la visibilité ouvre (spec § 7.5).

### Tâche 4.3 : chaque route d'une conversation passe par la visibilité

**Fichiers :** `src/inbox/ouverture.ts` (`OuvertureConversationInbox(tenantId, conversationId, portee)`) ;
`src/http/inbox.ts` (toutes les routes `:conversationId`, rangements compris ; clés de cache des compteurs par
membre, invalidées par préfixe).

- [ ] `tests/inbox-visibilite-routes.test.ts` : monte le module, liste ses routes `:conversationId` depuis Fastify, et
  exige 404 sur chacune pour un agent en « les siennes » face à la conversation d'un collègue ; une route ajoutée plus
  tard y entre seule.

### Tâche 4.4 : régler la visibilité

- [ ] `PATCH /regles-affectation` accepte les quatre réglages de visibilité ; la section de Paramètres montre les deux
  groupes de choix et leurs cases ; `get_inbox_settings` et `update_inbox_settings` les portent. Tests, e2e,
  régénérations.

### Tâche 4.5 : la colonne de gauche pour tous les rôles

- [ ] `InboxDossiers` montre la section à tous ; un agent en « les siennes » ne voit que son nom (et « Non affectées »
  si sa case est cochée) ; en « collègues », son nom, ses collègues et ses groupes. e2e.
- [ ] « Je m'en occupe » depuis « Non affectées », que l'agent verra désormais : la route de la prise rend le nom, et
  la conversation ouverte le prend aussitôt (`apresAffectation`), sinon elle garde « Non affectée » en quittant la liste
  (relecture du lot 1, constat 2).

### Tâche 4.6 : doc et livraison du lot 4

- [ ] Fiches et `features.md`, `documentation.md` (l'invariant : une conversation invisible est une conversation
  inconnue), journal ; relecture indépendante ; push ; déploiement ; essai réel du lot 4.
