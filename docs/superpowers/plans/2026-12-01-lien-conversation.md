# Le lien de la conversation sur la fiche contact : plan d'implémentation

> **Pour l'exécutant :** suivre ce plan tâche par tâche (`superpowers:executing-plans`). Cases `- [ ]` pour le suivi.

**But :** chaque lecture de fiche contact porte un champ de base `lien_conversation`, l'adresse qui ouvre l'Inbox sur le
fil du contact dans le bon espace, et l'Inbox sait basculer d'espace pour l'ouvrir.

**Architecture :** rien n'est stocké. Une fonction unique fabrique l'adresse ; une méthode de store unique, en lot,
retrouve le fil de chaque contact par le prédicat déjà partagé `CONVERSATION_DU_CONTACT_SQL`. Chaque lecture de fiche
l'appelle. L'Inbox lit `?e=` et appelle le changement d'espace existant.

**Pile :** TypeScript, Fastify, pg, Next 15, vitest, Playwright.

**Spec :** [docs/superpowers/specs/2026-12-01-lien-conversation-design.md](../specs/2026-12-01-lien-conversation-design.md)

## Méthode de livraison

**En direct par moi, puis UNE relecture indépendante du diff entier en fin de lot.** Le lot touche des chemins que la
production emprunte (réponse de l'API publique, charge des webhooks, variables d'envoi), donc une relecture humaine du
diff ; mais il est réversible (aucune migration, aucune écriture) et ses critères sont vérifiables par des tests, donc
pas de feature-loop ni d'implémenteur séparé.

**Essai réel qui clôt le lot :** sur la SANDBOX, un modèle envoyé à +33633921577, le lien lu par `get_contact` au MCP,
puis ouvert depuis une session connectée à un AUTRE espace : la console bascule et ouvre le fil.

## Contraintes globales

- Adresse : `${APP_URL sans / final}/inbox?c=<conversationId encodé>&e=<tenantId encodé>`. Chemin relatif (console,
  écran MCP) : `/inbox?c=<id>&e=<tenant>`.
- Clé `lien_conversation`, libellé `['Lien de la conversation', 'Conversation link']`.
- Le champ vaut `null` (absent de la table des variables) tant qu'aucun fil n'existe. Jamais une chaîne vide.
- Isolation : chaque requête filtre `tenant_id = $1` ; le prédicat de rattachement se cite, il ne se réécrit pas.
- Lecture seule : aucune écriture de valeur sous cette clé n'est acceptée, et aucun champ perso ne peut la prendre.
- Pas de tiret cadratin dans le texte, vouvoiement dans la console.
- Avant le premier commit : repartir d'origin (une session pair a poussé sur `src/index.ts`), commit en plomberie si un
  fichier de câblage partagé est touché (CLAUDE.md du dépôt).

## Points de vigilance de la relecture

1. Un contact dont le fil a `contact_id` nul (fil créé avant la fiche) : le lien doit sortir quand même, via le `wa_id`
   (c'est la raison de réutiliser `CONVERSATION_DU_CONTACT_SQL`). Test en tâche 2.
2. Un contact rattaché à deux fils (numéro et BSUID sur deux lignes) : on rend le plus récent (`last_message_at desc`).
   Test en tâche 2.
3. Un champ perso déjà nommé `lien_conversation` dans un espace : dans `contactVars`, il ne doit PAS écraser la valeur
   calculée (le calcul passe après les champs libres). Test en tâche 3, sonde de production en tâche 0.
4. Un lien `?e=` vers un espace dont la personne n'est pas membre, ou depuis une session d'observation : message
   explicite, jamais une Inbox vide muette ni une boucle de rechargement. Test en tâche 5.
5. Un ancien lien sans `e` (déjà envoyé dans des e-mails et des tâches HubSpot) : il ouvre comme avant. Test en tâche 5.

---

### Tâche 0 : sonde de production, le slug est-il libre ?

- [ ] Sur `mba-worker` (recette : mémoire « Sonde de la prod chez Scaleway »), en lecture seule, compter
  `select count(*) from user_fields where key = 'lien_conversation'` et
  `select count(*) from contacts where fields ? 'lien_conversation'`.
- [ ] Attendu : 0 et 0. Sinon, s'arrêter et le dire à Julien avec les espaces concernés.

### Tâche 1 : la fonction d'adresse, et les quatre fabricants passent par elle

**Fichiers :**
- Créer : `src/lib/lien-conversation.ts`
- Modifier : `src/socle.ts:354`, `src/mcp/ecran.ts:74`, `src/crm/contact-history.pg.ts:496`,
  `src/stats/conversation-stats.pg.ts:428`, `src/http/hubspot-conversation.ts:436` (vérifier qu'il passe par
  `lienConversation` de `socle.ts`), `src/emails-produit/catalogue.ts:1091` (exemple)
- Tester : `tests/lien-conversation.test.ts`

**Interfaces produites :**
- `cheminConversation(tenantId: string, conversationId: string): string` : `/inbox?c=…&e=…`
- `lienConversation(base: string, tenantId: string, conversationId: string): string` : base nettoyée de ses `/` finaux,
  plus le chemin
- `ECRANS.conversation(conversationId: unknown, tenantId: unknown): string` (l'espace devient requis ; ses appelants,
  qui ont tous le `tenantId` de l'outil, le passent)
- Dans `socle.ts`, `lienConversation` garde le nom et devient `(tenantId, id) => lienConversation(console_, tenantId, id)`.
  Ses appelants (e-mail de passage, `push-handoff`, analyse poussée) gagnent le `tenantId`.

- [ ] Test qui échoue : `cheminConversation('t 1', 'c/1')` vaut `/inbox?c=c%2F1&e=t%201` ;
  `lienConversation('https://console.messagingme.app//', 't', 'c')` vaut
  `https://console.messagingme.app/inbox?c=c&e=t` ; un test d'inventaire relit `src/` et refuse toute autre
  occurrence du littéral `/inbox?c=` hors de `src/lib/lien-conversation.ts`.
- [ ] `npx vitest run tests/lien-conversation.test.ts` : rouge (module absent).
- [ ] Écrire le module, brancher les six fichiers.
- [ ] `npx vitest run tests/lien-conversation.test.ts tests/mcp-ecran.test.ts` et `npm run typecheck` : verts.
- [ ] Rayon de souffle : `git grep -n "inboxHref\|lienConversation\|ECRANS.conversation"` ; mettre à jour les tests qui
  attendaient l'ancienne forme exacte (`grep -rn "inbox?c=" tests/ web/e2e/`).

### Tâche 2 : le fil de chaque contact, en une requête

**Fichiers :**
- Modifier : `src/crm/contact-store.pg.ts` (nouvelle méthode à côté de `analysesEtResumes`)
- Tester : `tests/integration/fil-du-contact.integration.test.ts` (Postgres de la CI, banc PGlite en local)

**Interface produite :**
- `filsDesContacts(tenantId: string, contactIds: readonly string[]): Promise<Map<string, string>>` : contact →
  identifiant du fil. Une seule requête : CTE des identités des contacts (même forme que `CONTACT_IDENTITES_SQL`, mais
  pour `id = any($2::uuid[])`), `left join lateral` sur `conversations c` où `c.tenant_id = $1 and
  ${CONVERSATION_DU_CONTACT_SQL}`, `order by c.last_message_at desc limit 1`. Liste vide : aucune requête.

- [ ] Tests (intégration) : fil rattaché par `contact_id` → trouvé ; fil à `contact_id` nul, `wa_id` = chiffres du
  numéro → trouvé ; fil d'un AUTRE espace au même `wa_id` → absent de la carte ; deux fils (numéro et BSUID) → le plus
  récent ; contact sans fil → absent.
- [ ] Rouge, puis implémenter, puis vert sur le banc PGlite (`brain/LEARNINGS.md`, 2026-11-17).
- [ ] Mutation : retirer `c.tenant_id = $1`, constater le cas « autre espace » rouge, restaurer (script, md5 avant et
  après, annonce aux sessions voisines : c'est un filtre d'isolation).

### Tâche 3 : le champ de base, et les variables de scénario

**Fichiers :**
- Modifier : `web/lib/partage/champs.ts` (`SYSTEM_FIELD_KEYS`, `SYSTEM_FIELD_LABELS`), `src/crm/render.ts`
  (`contactVars`), `src/crm/contact-store.pg.ts` (`getResolvableByPhone`), le type `ResolvableContact`
- Tester : `tests/crm-render.test.ts` (ou le fichier existant de `contactVars`), `tests/fields.test.ts`

**Interfaces :**
- `getResolvableByPhone` rend en plus `conversation_id: string | null`, lu dans la même requête par
  `(select id from conversations where tenant_id = $1 and wa_id = $2)` : le `wa_id` de l'envoi EST la clé du fil.
- `contactVars(contact, opts?: { lienConversation?: (conversationId: string) => string })` : pose
  `lien_conversation` APRÈS la boucle des champs libres, seulement si `conversation_id` et `opts.lienConversation`
  sont là. Le câblage (`src/workflow/wiring.ts:173`, e-mail de scénario `wiring.ts:381`, `src/index.ts:839`,
  `src/workflow/engine.ts:276`, `src/workflow/envois-bloc.ts`) passe `(id) => lienConversation(console_, tenantId, id)`.

- [ ] Tests : `contactVars` avec un champ libre `lien_conversation: 'pirate'` et un `conversation_id` rend l'adresse
  calculée ; sans fil, la clé est absente ; `POST /tenants/:t/fields` avec le libellé « Lien de la conversation » ou la
  clé `lien_conversation` est refusé ; `set_contact_field` et `PATCH /v1/contacts/:id` sur cette clé sont refusés
  (garde déjà assurée par « clé inconnue » : le test la fige).
- [ ] Rayon de souffle : `git grep -n "SYSTEM_FIELD_KEYS\|SystemFieldKey"` dans `src/` et `web/` ; chaque consommateur
  (sélecteur de variables du constructeur, conditions, duplication d'espace `src/ops/duplication/*`, MCP `cible.ts`)
  relu : le champ doit apparaître comme variable, jamais comme champ inscriptible ni comme critère de condition.
- [ ] Vérifier que le sélecteur des sources d'un modèle Meta (`src/crm/template.ts:61`, `isValidSource`) ne l'accepte pas.
- [ ] `npm test` et `npm run typecheck` verts.

### Tâche 4 : MCP, API publique, webhooks, export

**Fichiers :**
- Modifier : `src/mcp/outils.ts` (`contactPublic`, `get_contact`, `search_contacts`), `src/mcp/outils-campagnes.ts`
  (`find_contacts`), `src/api/contacts-v1.ts` (`formaterFicheApi`, `lireFiche`), `src/evenements/types.ts`
  (`ContactPublic`, `contactPublic`), `src/evenements/besoin-reponse.ts:75` (passe par `contactPublic`),
  `src/signaux/completer.ts` (lit le fil), `web/lib/partage/export-contacts.ts` (`COLONNES_BASE_EXPORT`),
  `src/crm/export-contacts.ts` (`valeurExportee`), la route d'export `src/http/contacts.ts:492`, la doc de l'API
  publique et le dictionnaire anglais de la console
- Tester : `tests/lien-conversation-inventaire.test.ts`, plus les tests existants de chaque chemin

**Interfaces :**
- Chaque sortie gagne `conversation_url: string | null` (MCP, API v1, webhooks ; anglais comme le reste de ces charges)
  et la colonne d'export `lien_conversation`. Toutes s'appuient sur `filsDesContacts` (tâche 2) et
  `lienConversation` (tâche 1), une requête par page, jamais une par fiche.
- `ContactPublic` gagne `conversation_url: string | null` ; le type `SignalComplet['contact']` gagne `conversationId:
  string | null`, rempli dans `completerSignal`.

- [ ] Test d'inventaire (forme de `tests/optout-chemins.test.ts`) : les six projections nommées ci-dessus contiennent
  `conversation_url` (ou la colonne d'export), et `besoin-reponse.ts` ne construit plus la fiche à la main.
- [ ] Tests par chemin : `get_contact` d'un contact avec fil rend `conversation_url` se terminant par
  `/inbox?c=<fil>&e=<espace>` ; sans fil, `null` ; `find_contacts` sur 20 contacts n'appelle `filsDesContacts` qu'une
  fois ; `GET /v1/contacts/:id` le rend ; un événement `message.received` le porte ; l'export coché le rend.
- [ ] `tests/parite/*` : aucune route nouvelle, donc rien à déclarer ; le vérifier par `npx vitest run tests/parite`.
- [ ] `npm test`, `npm run typecheck`, `npm run lint`, `npx tsx scripts/auto-attaque.mts` verts.

### Tâche 5 : la console, la fiche et l'Inbox qui bascule d'espace

**Fichiers :**
- Modifier : `web/components/ContactDetail.tsx` (ligne « Lien de la conversation » + Copier, à côté d'« Identifiant
  API », lignes 674-720), `web/app/inbox/page.tsx` (lecture de `?e=`), le type du contact côté console (le champ lu
  vient de l'API de la fiche de la console : y ajouter `conversationUrl` dans la route de la fiche)
- Tester : `web/e2e/inbox-lien-espace.spec.ts`

**Comportement de l'Inbox :** `e` absent ou égal à `session.tenantId` → comme aujourd'hui. `e` différent →
`changerEspace(e)` une fois (garde `useRef`, jamais deux), `saveSession`, puis `window.location.replace` vers la même
adresse ; refus (404, 403) → bandeau « Cette conversation appartient à un espace auquel vous n'avez pas accès. » et
l'Inbox de l'espace courant.

- [ ] e2e : lien avec `e` = espace courant ouvre le fil ; `e` = autre espace accessible bascule puis ouvre ; `e` refusé
  affiche le bandeau sans recharger en boucle ; lien sans `e` ouvre comme avant.
- [ ] Build et e2e selon CLAUDE.md (serveur démarré soi-même, verdict lu dans la sortie).
- [ ] `npm run lint` dans `web/`, puis la suite racine entière (des tests de la racine lisent `web/`).

### Tâche 6 : doc, relecture, livraison

- [ ] `documentation.md` (la fiche contact et ses champs de base), `features.md` (et `tests/aide-proposer.test.ts`
  avant de pousser), catalogue MCP si la description de `get_contact` change.
- [ ] UNE relecture indépendante du diff entier (rayon de souffle compris), 🔴 corrigés, 🟡 au backlog.
- [ ] Commit sur `main` (plomberie si `src/index.ts` ou `src/worker.ts` est touché), push, CI lue job par job.
- [ ] Déploiement de l'API (`migration=aucune`) avant que la console ne lise le nouveau champ : la console part au
  push, donc la fiche tolère l'absence du champ (ligne masquée si `conversationUrl` est absent).
- [ ] Plugin : publier si la description d'un outil MCP a changé (version montée).
- [ ] Essai réel sur la SANDBOX : modèle envoyé à +33633921577, `get_contact` par le MCP, lien ouvert depuis une
  session connectée à un autre espace ; noté dans `docs/prive/ESSAIS-REELS.md`.
