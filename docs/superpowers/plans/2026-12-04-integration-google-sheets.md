# Intégration Google Sheets : plan

Spec approuvée par Julien le 2026-12-04 : `docs/superpowers/specs/2026-12-04-integration-google-sheets-design.md`. Le
plan s'y adosse et ne répète pas ce qu'elle décide (droit `drive.file`, action du bloc « Action », repérage, débit).
Les ancrages ci-dessous ont été relus sur origin le 2026-12-04.

## Le but

Un admin connecte son compte Google dans Tools > Intégrations et y choisit des Sheets de son Drive ; une action
« Écrire dans Google Sheets » d'un scénario ajoute ou met à jour la ligne d'un contact, colonnes trouvées par leurs
en-têtes, en file, sans jamais retenir le parcours.

## Contraintes de tout le lot

- Offre : `toutes('console')`, aucune fonction d'offre neuve (décision de Julien du 2026-12-04, comme Klaviyo).
- Droit Google `https://www.googleapis.com/auth/drive.file` seul. Tout s'écrit en `valueInputOption=RAW`.
- `GOOGLE_CLIENT_SECRET` : secret SERVEUR posé par Julien (conteneur et `.env.prod` de la machine des workers, qui
  rafraîchit les jetons). `GOOGLE_PICKER_API_KEY` et `GOOGLE_PROJECT_NUMBER` : publics, servis par la route de
  l'intégration, jamais en `NEXT_PUBLIC_*`. `GOOGLE_CLIENT_ID` existe déjà (`src/config.ts`). Sans secret, l'intégration
  est absente de l'instance et la carte le dit.
- Le jeton de rafraîchissement est chiffré par `encryptSecret`, jamais rendu ; le jeton d'accès du sélecteur ne part
  que vers le membre qui a connecté le compte.
- Débit : 60 écritures par minute et par compte Google, 300 pour le projet, comptées par `PgCompteurDebit`
  (`src/db/debit.pg.ts`). Un 429 ou un 5xx se rejoue pendant 24 h au plus après le premier essai.
- Journal : un échec définitif est une ligne `agent_tool_calls` de source `scenario` (le journal des erreurs système,
  `listerEchecsSysteme`), nommée « Google Sheets : <nom de la Sheet> ». Aucun CHECK à relâcher.
- Textes de la console au vouvoiement, sans tiret cadratin.

## À surveiller en relecture

1. Une valeur qui commence par `=`, `+`, `-` ou `@` (un nom, une réponse, le résumé) s'écrit en texte et ne devient
   jamais une formule (tâche 4).
2. Un téléphone écrit dans la Sheet sous une autre forme (« 06 12 34 56 78 », « +33 6 … », le nombre 33612345678, un
   06 dont la Sheet a mangé le zéro) retrouve sa ligne (tâche 4).
3. Deux écritures du même contact dans la même seconde, ou de deux espaces dans la même Sheet : jamais deux lignes pour
   la même clé (tâche 6).
4. Un en-tête relié renommé, un onglet renommé, une Sheet retirée chez Google : échec définitif nommé au journal, rien
   n'est écrit ailleurs dans la Sheet (tâche 6).
5. La politique de sécurité de la console (CSP, bloquante depuis le 2026-11-03) laisse passer le sélecteur de Google ;
   les e2e simulent Google, la vérification se fait dans un vrai navigateur (tâche 7).

## Tâches

### 1. La migration, avant le code

Numéro lu par `npm run migrations`. Deux tables, `on delete cascade` sur l'espace :
- `google_connexions` : `tenant_id` en clé primaire, l'adresse du compte Google, le membre qui l'a connecté, le jeton de
  rafraîchissement chiffré, l'état (valide, refusé), les dates ;
- `google_sheets` : (`tenant_id`, `spreadsheet_id`) en clé primaire, le nom, la date du choix.

Aucune donnée d'un contact : rien pour la purge. Le chemin chaud des scénarios lira ces tables, donc la migration part
SEULE et s'applique avant que ce code n'arrive sur `main` (un déploiement d'un pair embarquerait sinon le code sans ses
tables). Elle peut partir avec celle de Calendly (plan voisin).

### 2. La configuration et l'OAuth de Google

**Fichiers :** modifier `src/config.ts` ; créer `src/google/oauth.ts` ; tests `tests/google-oauth.test.ts`.

**Produit :**
- `echangerCode(code: string): Promise<{ jetonRafraichissement: string; email: string }>` : le flux « code » du client
  JavaScript de Google en fenêtre surgissante (`redirect_uri=postmessage`), l'adresse lue dans le jeton d'identité.
- `jetonAcces(connexion: ConnexionGoogle): Promise<string>` : rafraîchit, garde en mémoire jusqu'à cinq minutes avant
  l'expiration, une demande en vol par connexion. `invalid_grant` lève `ConnexionGoogleRefusee`.
- `revoquer(jetonRafraichissement)` au débranchement.

**Tests :** l'échange (corps envoyé, réponse lue), le cache (deux appels, un rafraîchissement), `invalid_grant` typé.

### 3. Brancher : les routes et le magasin

**Fichiers :** créer `src/google/connexions.pg.ts`, `src/http/integration-google-sheets.ts` ; modifier `src/server.ts`
(registre, `ServerDeps`), `src/index.ts` (câblage, fichier PARTAGÉ : s'annoncer) ; tests
`tests/http-integration-google-sheets.test.ts`, `ATTENDU` de `tests/offres-fonctions.test.ts`.

**Produit :** sous la garde admin, Zod `.strict()`, journal `integration.branchee` / `integration.debranchee` :
- `GET /tenants/:tenantId/integrations/google-sheets` : l'état, le compte, qui l'a connecté, les Sheets, et la
  configuration publique du sélecteur ;
- `POST …/connexion` (`{ code }`) : l'échange, la connexion rangée avec le membre de la session ;
- `DELETE …/connexion` : révocation, puis suppression de la connexion et des Sheets ;
- `GET …/jeton-selecteur` : un jeton d'accès, au SEUL membre qui a connecté le compte (403 pour tout autre) ;
- `POST …/sheets` (`{ spreadsheetId }`) : la Sheet relue avec la connexion avant d'être rangée (son nom) ;
  `DELETE …/sheets/:spreadsheetId` ;
- `GET …/sheets/:spreadsheetId/onglets` : les onglets et la première ligne de chacun (les en-têtes).

**Tests :** le jeton de rafraîchissement jamais dans une réponse ; `jeton-selecteur` refusé à un autre admin ; une Sheet
d'un autre espace introuvable ; `tests/scope-tenant.test.ts` et `tests/parite-adresses.test.ts` verts.

### 4. Le client Sheets et le repérage

**Fichiers :** créer `src/google/sheets.ts`, `src/google/reperage.ts` ; tests `tests/google-sheets-client.test.ts`,
`tests/google-reperage.test.ts`.

**Produit :**
- `lireOnglets`, `lireEntetes(jeton, id, onglet)`, `lireColonnes(jeton, id, onglet, colonnes)`,
  `ajouterLigne(jeton, id, onglet, cellules)`, `ecrireCellules(jeton, id, onglet, ligne, cellules)`, en `RAW`, sur
  `fetch` avec `withRetry` (`src/meta/http.ts`) ; un 429 ou un 5xx lève `GoogleOccupe`, un 403 ou un 404 lève
  `SheetInaccessible`.
- Pures : `positionsDesEntetes(entetes: string[], voulus: string[]): Map<string, number> | { manquant: string }` (texte
  exact, espaces de bord ignorés) et `trouverLigne(colTelephone: string[], colEspace: string[] | null, telephone:
  string, espace: string | null): { ligne: number; doublons: number } | null` (les deux côtés passés par
  `normalizePhone(…, 'FR')`, un nombre relu comme un texte).

**Tests :** les cas 1 et 2 de « À surveiller » ; un en-tête manquant nommé ; un doublon compté.

### 5. L'action dans le scénario

**Fichiers :** modifier `web/lib/partage/actions-bloc.ts` (l'`actionKind` `google_sheets` et ses données),
`src/workflow/engine.ts` (l'union, `actionsDeLaSousAction`, `applyToWork`), `src/workflow/executor.ts` (`apply`) et
`src/workflow/wiring.ts`, `src/workflow/simulation.ts` (`effetDe`), les lectures dérivées (`src/workflow/node-list.ts`,
`vue-du-graphe.ts`, `envois-du-parcours.ts`, `tags-du-graphe.ts`, `src/mise-en-ligne/ce-qui-part.ts`,
`src/ops/duplication/graphe.ts`), la recette (`src/workflow/recette.ts`, `recette-graphe.ts`,
`src/mcp/outils-scenarios.ts`).

**Produit :** les données de l'action : `spreadsheetId`, `onglet`, `mode` (`ajouter` | `mettre_a_jour_ou_ajouter` |
`mettre_a_jour`), `colonneTelephone` et `colonneEspace` (deux en-têtes, le second facultatif), `colonnes` (une
entrée par en-tête : un champ de la fiche, une valeur calculée parmi `telephone`, `date_ecriture`, `resume`,
`nom_espace`, ou un texte fixe). Au passage du parcours, `apply` fige les valeurs (le résumé de la dernière analyse,
les champs du moment) et enfile un travail ; le parcours continue. Refus à l'enregistrement et à l'exécution pour un
espace sans la console. Copier un scénario dans un autre espace y retire la Sheet (l'action arrive à régler).

**Tests :** `tests/workflow-engine.test.ts`, `tests/workflow-executor.test.ts` (le travail enfilé porte les valeurs
figées), `tests/workflow-simulation.test.ts` (la parité simulation et exécuteur), `tests/workflow-recette-graphe.test.ts`,
`tests/parite-editeur.test.ts`, `tests/ops-duplication-graphe.test.ts`, `tests/mise-en-ligne-ce-qui-part.test.ts`.

### 6. Le travail d'écriture

**Fichiers :** créer `src/google/travail-ecriture.ts` ; modifier `src/queue/names.ts` (`BASE_QUEUES`,
`QUEUE_POLLING_SECONDS`, `FILES_NOTIFIEES`), `src/worker/roles.ts` (`FILES_PAR_ROLE`), `src/worker.ts` (le
`queue.work`, fichier PARTAGÉ : s'annoncer) ; tests `tests/google-travail-ecriture.test.ts`,
`tests/integration/google-sheets.integration.test.ts`, `tests/queue-names.test.ts`.

**Produit :** `ecrireLigne(deps, travail: TravailSheets, maintenant: Date): Promise<'ecrit' | 'reporte' | 'echec'>` :
- verrou consultatif par Sheet, tous espaces confondus, toutes ses requêtes par le client qui tient le verrou ;
- débit : le compteur du compte Google et celui du projet ; plafond atteint, le travail se renvoie plus tard ;
- les en-têtes relus, la clé cherchée, puis l'ajout ou l'écriture des seules cellules reliées, selon le mode ;
- `GoogleOccupe` : renvoyé avec un délai croissant tant que le premier essai a moins de 24 h ; au-delà, ou sur un
  refus définitif (`SheetInaccessible`, en-tête ou onglet manquant, `ConnexionGoogleRefusee`, qui marque aussi la
  connexion refusée) : la ligne de journal.
Le travail porte des données personnelles : la file ne garde pas un travail fini (réglage de rétention lu dans
`src/queue/names.ts` et posé au plus court).

**Tests :** les cas 3 et 4 de « À surveiller » ; les trois modes ; un 429 renvoyé puis écrit ; un 429 au-delà de 24 h
journalisé ; une colonne remplie à la main intacte. En intégration : deux travaux concurrents sur la même clé donnent
une ligne (faux client Sheets, verrou réel en base).

### 7. La console

**Fichiers :** créer `web/components/IntegrationGoogleSheets.tsx` ; modifier `web/app/integrations/page.tsx` (un
`VoletIntegration` gardé par `useFermeture`), `web/lib/api/integrations.ts`, `web/components/WorkflowConfigPanel.tsx`
(l'action et son panneau : Sheet, onglet, mode, repérage, une ligne par en-tête), `WorkflowNode.tsx` (le résumé),
`WorkflowBuilder.tsx` (la valeur par défaut), `web/next.config.mjs` (la CSP : `https://apis.google.com` en
`script-src` pour le sélecteur, `https://docs.google.com` en `frame-src`, à confirmer dans un vrai navigateur) ; le logo
officiel de Google Sheets (son kit de marque, accord de Julien) dans `web/public/logos/`.

**Produit :** « Connecter Google » (client JavaScript de Google, déjà chargé pour la connexion), le compte et qui l'a
connecté, « Ajouter une Sheet » (le sélecteur, pour ce seul membre), la liste des Sheets ; dans l'éditeur, l'avis
qu'en campagne les lignes arrivent au rythme de 60 par minute. Les tests de la console verts, et la suite racine
entière.

### 8. Ce qu'une fonction livrée embarque

Section de `features.md` (puis `tests/aide-proposer.test.ts`), fiche d'aide publique « Écrire dans Google Sheets » et sa
version anglaise (`npm run vitrine:aide`, `aide:charger` après le push), qui dit qu'une ligne sortie vers Google n'est
plus effacée par la purge d'une fiche ; le manuel (`documentation.md`) ; la page Intégrations de la vitrine ; Claude :
l'action dans la recette des scénarios (tâche 5) et un état de l'intégration, avec ce que les gardes du catalogue MCP
exigent d'un outil neuf.

## Tests

Unitaires et intégration ci-dessus ; chaque garde neuve vérifiée dans les deux sens. Avant chaque push :
`npm run typecheck`, `npm run lint`, `npm run auto-attaque`, la suite racine, le banc PGlite ; après, la CI job par job.

## Déploiement

1. La migration seule (avec celle de Calendly si elle est prête), `migration=avant`, relue en base.
2. Julien déclare l'app Google, écrans fournis le moment venu : l'écran de consentement « Externe » PUBLIÉ, le droit
   `drive.file`, les API Sheets, Drive et Picker activées, une clé d'API restreinte au Picker et aux sites
   (`console.messagingme.app`, `https://docs.google.com/*`), l'origine JavaScript de la console. Il pose
   `GOOGLE_CLIENT_SECRET` (conteneur et `.env.prod`) ; les deux valeurs publiques s'ajoutent de la même façon, par la
   procédure de `DEPLOY.md`.
3. Le serveur (tâches 2 à 6) : CI, relecture du lot, déploiement `migration=aucune` sur l'approbation de Julien.
4. La console et la doc (tâches 7 et 8) après le déploiement du serveur : la carte appelle des routes neuves.

Retour arrière : une image antérieure laisse les tables inertes ; un scénario qui porte l'action ne la reconnaît plus
(action inconnue) : retirer l'action des scénarios avant, ou accepter que la branche s'arrête là.

## Méthode de livraison

Implémenteur par lot (moi) et une relecture indépendante du diff complet avant le déploiement du serveur, parce que
l'action vit dans le chemin chaud des scénarios (l'exécuteur, une file neuve), que le lot manie un secret serveur et des
jetons Google, et que des données personnelles en sortent vers un tiers. Il porte aussi deux invariants invisibles au
compilateur : la sérialisation par Sheet, tous espaces confondus, et l'écriture en texte brut. Ni feature-loop, car le
critère qui compte se juge sur une vraie Sheet, ni workflow.

L'essai réel qui clôt le lot est celui de la spec : Julien connecte son compte Google dans un espace de test et choisit
la Sheet de sortie ; un scénario lancé depuis le +33633921577 écrit sa ligne avec le résumé, la met à jour au second
passage, laisse intacte une colonne remplie à la main, écrit en texte un nom qui commence par « = » ; un second espace
sur la même Sheet ajoute sa propre ligne ; un autre admin ne peut pas ouvrir le sélecteur ; l'accès retiré chez Google
mène au journal des erreurs et à la carte.
