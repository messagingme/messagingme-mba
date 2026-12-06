# Gmail dans Tools > SMTP email : plan d'implémentation

> **Pour l'exécutant :** superpowers:executing-plans (Claude implémente lui-même, une relecture indépendante en fin de
> lot). Cases à cocher `- [ ]` pour le suivi.

**But :** un bouton « Connecter Gmail » dans Tools > SMTP email, qui range une boîte Gmail (OAuth, droit `gmail.send`)
dans `email_accounts`, et l'envoi du bloc « Envoi de mail » par l'API Gmail pour ces boîtes.

**Architecture :** une boîte Gmail est une ligne de `email_accounts` (`fournisseur = 'gmail'`, le jeton de
rafraîchissement chiffré dans `password_enc`). La connexion est une redirection pleine page vers Google
(`prompt=consent`), un état signé par le serveur, et un retour sur une page de la console qui passe le code à l'API.
`EmailAccountResolver` choisit l'envoyeur par fournisseur ; l'envoyeur Gmail compile le message avec nodemailer et le
poste à l'API Gmail avec un jeton d'accès de `JetonsGoogle`.

**Pile :** Fastify, Postgres (`pg`), nodemailer (compilation MIME seule), Zod, Next.js (console), vitest, Playwright.

**Conception :** `docs/superpowers/specs/2026-12-06-gmail-smtp-email-design.md` (à lire avec ce plan).

## Méthode de livraison

**Implémenteur par lot (Claude lui-même) puis une relecture indépendante du diff en fin de lot**, parce que le lot
touche le chemin d'envoi que la production emprunte (le résolveur des boîtes SMTP sert chaque bloc « Envoi de mail ») et
porte des invariants invisibles au compilateur : la copie cachée gardée dans le message brut, la clé composite du cache,
la révocation qui coupe tout le compte Google. Pas de feature-loop : le parcours OAuth ne se juge pas par un test seul.
La migration part seule et avant, parce que `getDecrypted` (chemin chaud du bloc) lira ses colonnes.

**L'essai réel qui clôt la fonction**, après le déploiement et les réglages Google, dans la SANDBOX : connecter un Gmail
(écran « non validée » attendu), « Tester » vers une autre adresse, un scénario dont le bloc « Envoi de mail » a deux
destinataires (la copie cachée reçue, absente des en-têtes de l'autre), « Reconnecter », supprimer la boîte et constater
l'accès retiré dans myaccount.google.com/permissions. Il entre dans `docs/prive/ESSAIS-REELS.md`.

**Où se travaille le lot :** une copie à part du code (`git worktree add --detach <scratchpad>/mm-gmail origin/main`,
`node_modules` par jonction), parce que le dossier partagé a 181 commits de retard et le travail non commité d'une autre
session dans `src/index.ts` et `src/worker.ts`. Publication en plomberie (`commit-tree -p origin/main`, `push <sha>:main`),
liste des fichiers construite depuis ce que le lot a touché, comptée non vide.

## Contraintes globales

- Droits demandés : `openid email https://www.googleapis.com/auth/gmail.send`, jamais `https://mail.google.com/`.
- `prompt=consent select_account`, `access_type=offline`, `response_type=code`.
- Point d'envoi : `POST https://gmail.googleapis.com/gmail/v1/users/me/messages/send`, corps `{ "raw": <base64url> }`.
- Boîte Gmail en base : `host = 'gmail.googleapis.com'`, `port = 443`, `secure = true`, `username = from_address =`
  l'adresse du compte (minuscules), `password_enc =` jeton de rafraîchissement chiffré (`encryptSecret`, `ENCRYPTION_KEY`).
- État signé : valable 10 minutes, clé dérivée de `AUTH_SECRET` pour ce seul usage (`gmail:etat:v1`), modèle de
  `src/emails-produit/desinscription.ts`.
- Page de retour de la console : `/settings/email/gmail`. Adresse de retour = origine vérifiée + ce chemin.
- Ouverture : tous les espaces qui ont la fonction `email`, dès le déploiement (décision de Julien). Disponible si
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` et le chiffrement sont prêts.
- Aucun logo Gmail. Vouvoiement, pas de tiret cadratin ni demi-cadratin, textes de console en `t(fr, en)`.
- Jamais le jeton ni le code dans une réponse, un journal ou une trace d'audit.

## Points de relecture (les cas que la conception implique)

1. Reconnexion avec un AUTRE compte Google que celui de la boîte : refus 409, boîte inchangée. Test en tâche 5.
2. Page de retour rejouée (rechargement, retour arrière) : le second échange échoue chez Google, aucune boîte en double.
   Test en tâche 5 (code refusé, rien créé) et garde d'un seul envoi en tâche 8.
3. Bloc à trois destinataires par Gmail : `Bcc` présent dans le message brut posté. Test en tâche 3.
4. Boîte supprimée alors que Google Sheets (ou une autre boîte) se sert du même compte : aucune révocation. Test en tâche 5.
5. Admin qui a changé d'espace entre le départ et le retour : refus 409, rien créé dans le mauvais espace. Test en tâche 5.

---

### Tâche 1 : la migration, poussée seule

**Fichiers :**
- Créer : `db/migrations/<n>_email_gmail.sql` (`<n>` lu par `npm run migrations` dans la copie à jour ; 0348 est prise)

- [ ] **Étape 1 : écrire la migration** : `set local lock_timeout = '5s';` puis
  `alter table email_accounts add column if not exists fournisseur text not null default 'smtp' constraint
  email_accounts_fournisseur_check check (fournisseur in ('smtp', 'gmail')), add column if not exists acces_retire_le
  timestamptz;`. En tête, le commentaire : pourquoi (conception), `migration=avant`, l'ancien code survit (il ignore les
  colonnes), le retour arrière d'image (une boîte Gmail traitée en SMTP échoue sans fuite).
- [ ] **Étape 2 : vérifier** : `npx vitest run tests/migration-directives.test.ts` vert ; `npm run typecheck` vert.
- [ ] **Étape 3 : publier seule** (plomberie, un seul fichier), CI lue job par job (`gh run view <id> --json jobs`), puis
  `gh workflow run deploy-scaleway.yml --ref main -f migration=avant` quand Julien peut approuver.
- [ ] **Étape 4 : relire en base** depuis la machine des workers, en lecture seule : les deux colonnes (type, nullabilité,
  défaut), la contrainte sous son nom (`pg_get_constraintdef`), toutes les lignes existantes à `smtp`. Récit au journal,
  § « Les migrations, une par une ».

### Tâche 2 : types et magasin des boîtes

**Fichiers :**
- Modifier : `src/email/types.ts`, `src/email/account-store.pg.ts`, `src/google/connexions.pg.ts`
- Tester : `tests/integration/email-account-store.integration.test.ts`, `tests/integration/google-connexions.integration.test.ts`

**Interfaces :**
- Produit : `type FournisseurBoite = 'smtp' | 'gmail'` ; `EmailAccount` gagne `fournisseur: FournisseurBoite` et
  `accesRetireLe: string | null`.
- Produit (`PgEmailAccountStore`) :
  - `creerGmail(tenantId: string, e: { label: string; email: string; jeton: string }): Promise<EmailAccount>` (chiffre le
    jeton, pose les valeurs des contraintes globales) ;
  - `renouvelerJetonGmail(tenantId: string, id: string, e: { email: string; jeton: string }): Promise<'ok' |
    'autre_adresse' | 'introuvable'>` (efface `acces_retire_le`, touche `updated_at`) ;
  - `marquerAccesRetire(tenantId: string, id: string): Promise<boolean>` (vrai seulement au premier marquage) ;
  - `boitesGmailDuCompte(email: string): Promise<number>` (boîtes Gmail vivantes, tous espaces, adresse en minuscules).
- Produit (`PgConnexionsGoogle`) : `connexionsDuCompte(email: string): Promise<number>` (tous espaces, le sien compris).

- [ ] **Étape 1 : tests d'intégration qui échouent** :
  - `creerGmail range une boîte gmail lisible par getDecrypted` : `fournisseur === 'gmail'`, `host === 'gmail.googleapis.com'`,
    `password` déchiffré égal au jeton, `password_enc` en base différent du jeton ;
  - `une boîte créée par create reste smtp` : `fournisseur === 'smtp'`, `accesRetireLe === null` ;
  - `renouvelerJetonGmail` : `'ok'` sur la même adresse (casse différente comprise) et `accesRetireLe` remis à null ;
    `'autre_adresse'` sur une autre adresse (jeton inchangé en base) ; `'introuvable'` sur une boîte SMTP ou d'un autre espace ;
  - `marquerAccesRetire` : `true` puis `false` au second appel ; `false` pour l'id d'un autre espace ;
  - `boitesGmailDuCompte` compte deux espaces, ignore une boîte supprimée et une boîte SMTP de la même adresse ;
  - `connexionsDuCompte` compte la connexion de l'espace lui-même.
- [ ] **Étape 2 : implémenter**, `COLS` complété des deux colonnes, chaque requête filtrée par `tenant_id` sauf les deux
  comptes par adresse (ils ne rendent qu'un nombre).
- [ ] **Étape 3 : vérifier** : `npm run typecheck` ; les intégrations tournent en CI (banc PGlite en local si besoin,
  recette du 2026-11-17).

### Tâche 3 : l'envoyeur Gmail et le résolveur

**Fichiers :**
- Créer : `src/email/gmail.ts`
- Modifier : `src/email/resolver.ts`
- Tester : `tests/email-gmail.test.ts` (nouveau), `tests/email-smtp.test.ts` (existant, porte les tests du résolveur)

**Interfaces :**
- Consomme : `JetonsGoogle`, `ConnexionGoogleRefusee` (`src/google/oauth.ts`), `HttpGoogle`, `GoogleRejouable`
  (`src/google/http.ts`), `withRetry` (`src/meta/http.ts`).
- Produit :
  - `class AccesGmailRetire extends Error { readonly premiere: boolean }`, message « Google a retiré l’accès à cette boîte :
    reconnectez-la dans Tools > SMTP email. » ;
  - `class PlafondGmailAtteint extends Error`, message « Plafond d’envoi quotidien de Gmail atteint : les envois
    reprendront demain. » ;
  - `interface DepsGmail { jetons: JetonsGoogle; http: HttpGoogle; retry?: RetryOpts; marquerAccesRetire(tenantId: string,
    id: string): Promise<boolean> }` ;
  - `compilerMessageBrut(account: DecryptedEmailAccount, msg: SmtpMessage): Promise<Buffer>` (nodemailer en compilation
    seule, `Bcc` GARDÉ) ;
  - `envoyeurGmail(deps: DepsGmail, account: DecryptedEmailAccount): PreparedEmailSender` ;
  - `EmailAccountResolverDeps` gagne `gmail: DepsGmail` (REQUIS, jamais optionnel).

- [ ] **Étape 1 : tests qui échouent** (`tests/email-gmail.test.ts`, faux `HttpGoogle` et faux `JetonsGoogle`) :
  - `le brut garde la copie cachée` : trois destinataires, le brut décodé porte `To:` du premier et `Bcc:` des deux autres ;
  - `le brut porte le nom d'expéditeur et la réponse à` ;
  - `poste raw en base64url sur gmail.googleapis.com avec le jeton d'accès` : URL exacte, `authorization: Bearer <jeton>`,
    `raw` sans `+`, `/` ni `=` ;
  - `un 401 oublie le jeton et rejoue une fois` : deux requêtes, `oublier` appelé, succès ; deux 401 de suite → `AccesGmailRetire` ;
  - `invalid_grant marque l'accès retiré une fois` : `jetonAcces` lève `ConnexionGoogleRefusee`, `marquerAccesRetire`
    appelé, `AccesGmailRetire` avec `premiere` égal à son retour ;
  - `un 403 de droit manquant marque l'accès retiré` ;
  - `le plafond quotidien lève PlafondGmailAtteint` (réponse de Gmail pour le plafond d'envoi, lue dans
    developers.google.com/workspace/gmail/api/guides/handle-errors) ;
  - `un 503 se rejoue puis lève une erreur nommée` (`retry` court en test) ;
  - `aucun message d'erreur ne contient le jeton`.
- [ ] **Étape 2 : tests du résolveur qui échouent** : `une boîte gmail n'ouvre aucun transport SMTP` (`buildTransport`
  jamais appelé) ; `une boîte smtp garde son transport` (non-régression) ; `AccesGmailRetire invalide l'entrée du cache`.
- [ ] **Étape 3 : implémenter**, puis `npx vitest run tests/email-gmail.test.ts tests/email-smtp.test.ts` vert.

### Tâche 4 : l'autorisation Google (adresse, état signé, échange)

**Fichiers :**
- Créer : `src/google/gmail-autorisation.ts`
- Modifier : `src/google/oauth.ts`
- Tester : `tests/google-gmail-autorisation.test.ts` (nouveau), `tests/google-oauth.test.ts` (non-régression Sheets)

**Interfaces :**
- Produit (`oauth.ts`) : `DROIT_GMAIL_SEND` ; `echangerCodeGmail(cfg: ConfigOauthGoogle, code: string, redirectUri:
  string): Promise<IssueEchangeGoogle>`, qui exige `DROIT_GMAIL_SEND` et rend `{ ok: false, cause: 'sans_jeton' }` sans jeton
  de rafraîchissement. `echangerCode` (Sheets) garde sa signature et son comportement ; les deux partagent un échange interne.
- Produit (`gmail-autorisation.ts`) :
  - `CHEMIN_RETOUR_GMAIL = '/settings/email/gmail'`, `DUREE_ETAT_GMAIL_MS = 600_000` ;
  - `interface EtatGmail { tenantId: string; userId: string; boiteId: string | null; expireA: number }` ;
  - `signerEtatGmail(e: EtatGmail, secret: string): string` (secret vide : lève) ;
  - `lireEtatGmail(etat: string, secret: string, maintenant: number): EtatGmail | null` (temps constant) ;
  - `adresseAutorisationGmail(o: { clientId: string; redirectUri: string; etat: string; loginHint?: string }): string`.

- [ ] **Étape 1 : tests qui échouent** :
  - `l'état signé se relit` ; `un état modifié d'un caractère est refusé` ; `un état expiré est refusé` ; `un état signé
    avec un autre secret est refusé` ; `un état de plus de 2 000 caractères est refusé sans calcul` ;
  - `l'adresse porte les droits, offline, consent et select_account` (paramètres lus par `URLSearchParams`, valeurs des
    contraintes globales, `login_hint` seulement s'il est donné) ;
  - `echangerCodeGmail refuse un échange sans gmail.send` (`cause: 'droit'`) ; `refuse sans jeton de rafraîchissement`
    (`'sans_jeton'`) ; `envoie la redirect_uri exacte` (le formulaire posté) ; `rend l'adresse du jeton d'identité vérifié`.
- [ ] **Étape 2 : implémenter**, puis les deux fichiers de test verts.

### Tâche 5 : les routes (connexion, reconnexion, édition, suppression, test) et le correctif de Sheets

**Fichiers :**
- Modifier : `src/http/email.ts`, `src/http/integration-google-sheets.ts`, `src/server.ts` (la ligne `entree('email', ...)`
  passe aussi `g.limiteCouteuse`)
- Tester : `tests/http-email-gmail.test.ts` (nouveau), `tests/http-integration-google-sheets.test.ts`, `tests/http-email.test.ts`

**Interfaces :**
- Consomme : tâches 2, 3, 4.
- Produit : `EmailRoutesDeps` gagne `gmail: DepsRoutesGmail` :
  `{ oauth: ConfigOauthGoogle; secretEtat: string; originesConsole: readonly string[]; disponible: boolean;
  revocation: RevocationGmail }`, avec `interface RevocationGmail { revoquer(jeton: string): Promise<boolean>;
  usages(email: string): Promise<number> }` (boîtes Gmail vivantes et connexions Sheets, tous espaces). `supprimerBoite` et `modifierBoite` reçoivent ce dont ils
  ont besoin (`getDecrypted` et `boitesGmailDuCompte` pour l'une, `getById` pour l'autre), sans dépendance optionnelle.
- Produit (routes, sous `g.admin`) :
  - `GET /tenants/:tenantId/email/accounts` rend en plus `gmailDisponible: boolean` ;
  - `POST /tenants/:tenantId/email/gmail/autorisation`, corps `{ origine: string, boiteId?: uuid }` → `{ adresse }`
    (503 indisponible, 400 origine hors liste, 404 boîte absente ou non Gmail) ;
  - `POST /tenants/:tenantId/email/gmail/connexion`, corps `{ code, etat, origine }` → la boîte publique.
- Produit (Sheets) : `IntegrationGoogleSheetsRouteDeps` gagne `boitesGmailDuCompte(email: string): Promise<number>`.

- [ ] **Étape 1 : tests qui échouent** (`tests/http-email-gmail.test.ts`, `app.inject`, faux Google) :
  - `autorisation rend une adresse Google dont l'état se relit pour cet espace et ce membre` ;
  - `connexion crée une boîte gmail, libellé = adresse` ; `un libellé pris reçoit un suffixe` ;
  - `connexion refuse un état d'un autre espace (409) et ne crée rien` (point de relecture 5) ;
  - `connexion refuse un état d'un autre membre (403)` ; `un état expiré (400)` ; `une origine hors liste (400)` ;
  - `un code déjà servi rend 400 et ne crée rien` (point 2) ;
  - `reconnexion avec la même adresse renouvelle le jeton, garde l'id et invalide le cache` ;
  - `reconnexion avec une autre adresse rend 409 « Connectez le compte <adresse> »` (point 1) ;
  - `PATCH d'une boîte gmail refuse host, port, secure, username, password et fromAddress (400)` ; `accepte label, fromName,
    replyTo` ;
  - `suppression d'une boîte gmail révoque quand elle était la seule à se servir du compte` ;
  - `ne révoque pas si une autre boîte gmail ou une connexion Sheets porte la même adresse` (point 4) ;
  - `une révocation échouée n'empêche pas la suppression` ;
  - `test d'une boîte gmail à l'accès retiré rend 422 avec le message de l'accès retiré` ;
  - `indisponible (client OAuth absent) : gmailDisponible faux, autorisation 503` ;
  - journal des actions : `email.boite_ajoutee` puis `email.boite_modifiee` portent `fournisseur: 'gmail'`, jamais le jeton
    ni l'adresse.
  - Sheets : `le débranchement ne révoque pas si une boîte gmail porte la même adresse`.
- [ ] **Étape 2 : implémenter.** Le message `sans_jeton` de Sheets ajoute que retirer l'accès chez Google coupe aussi les
  boîtes Gmail de ce compte.
- [ ] **Étape 3 : vérifier** : les fichiers de test verts, `npx vitest run tests/scope-tenant.test.ts
  tests/role-admin.test.ts`, `npx tsx scripts/auto-attaque.mts` (les deux routes neuves y entrent seules, classe `tenant`).

### Tâche 6 : le journal des erreurs depuis un scénario

**Fichiers :**
- Modifier : `src/workflow/wiring.ts` (`sendEmail`), `src/email/gmail.ts` (`noterEchecGmail`)
- Tester : `tests/workflow-email-exec.test.ts` (existant) et `tests/email-gmail.test.ts`

**Interfaces :**
- Produit : `noterEchecGmail(journal: Pick<JournalAppels, 'ouvrir' | 'clore'>, tenantId: string, libelle: string, statut:
  'refuse' | 'erreur_outil', erreur: string): Promise<void>`, même forme que `noterEchecSheets` (`origin: 'scenario'`,
  `source: 'scenario'`, `toolName: 'Envoi de mail : <libellé>'` borné à 200), muet en cas d'échec du journal.

- [ ] **Étape 1 : tests qui échouent** : `un accès retiré au premier marquage écrit une ligne` ; `pas de ligne quand premiere
  est faux` ; `le plafond n'écrit qu'une ligne par boîte et par jour` (horloge injectée, deux échecs le même jour, un le
  lendemain → deux lignes) ; `l'erreur remonte toujours à l'exécuteur` (le parcours compte l'échec comme aujourd'hui).
- [ ] **Étape 2 : implémenter** avec le `JournalAppels` déjà câblé pour Sheets ; la mémoire du plafond est un `Set` du
  processus, vidé au changement de jour.
- [ ] **Étape 3 : vérifier** : tests verts, `npx vitest run tests/campagne-cablage.test.ts tests/workflow-executor.test.ts`.

### Tâche 7 : le câblage (socle, API, outils de Claude)

**Fichiers :**
- Modifier : `src/socle.ts` (résolveur), `src/index.ts` (dépendances `email` des routes, du MCP, de Sheets),
  `src/mcp/outils-email.ts`
- Tester : `tests/mcp-email.test.ts`, `npm run doc:md`, `npm run vitrine:cas`

**Interfaces :**
- Consomme : tâches 2 à 6.
- `src/socle.ts` : `gmail: { jetons: creerJetonsGoogle({ clientId, clientSecret, http: fetchGoogle }), http: fetchGoogle,
  marquerAccesRetire: (t, id) => emailAccounts.marquerAccesRetire(t, id) }` (méthode appelée sur son objet, jamais détachée).
- `src/index.ts` : un seul objet `revocationGmail` (`revoquer` = `revoquerGoogle(oauthGoogle, jeton)`,
  `usages` = `boitesGmailDuCompte(email)` + `googleConnexions.connexionsDuCompte(email)`) passé aux routes ET aux outils de Claude ; `disponible` =
  `chiffrementPret && GOOGLE_CLIENT_ID !== '' && GOOGLE_CLIENT_SECRET !== ''` ; `originesConsole` = la liste déjà
  construite pour Sheets (à factoriser en une constante, pas recopiée).
- Outils : `list_email_accounts` rend `provider` et `access_withdrawn_at`, sa description dit qu'une boîte Gmail se connecte
  dans la console (« Connecter Gmail ») ; `update_email_account` refuse `from_address` sur une boîte Gmail (`invalid_args`,
  phrase qui le dit) ; `delete_email_account` passe par la même révocation que la route.

- [ ] **Étape 1 : tests des outils qui échouent** : `list_email_accounts rend provider` ; `update_email_account refuse
  from_address sur une boîte gmail`.
- [ ] **Étape 2 : implémenter**, puis `npm run doc:md` et `npm run vitrine:cas`, et `git diff --stat plugin/` relu (si la
  génération du plugin bouge, sa version monte et sa publication suit le déploiement).
- [ ] **Étape 3 : vérifier** : `npm run typecheck`, `npm run lint`, `npm test` entier (lire « Test Files », jamais le code
  de sortie d'un pipe), `npx tsx scripts/auto-attaque.mts`.

### Tâche 8 : la console

**Fichiers :**
- Modifier : `web/lib/api/integrations.ts`, `web/app/settings/email/page.tsx`
- Créer : `web/app/settings/email/gmail/page.tsx`
- Tester : `web/e2e/email-accounts.spec.ts`

**Interfaces :**
- Consomme : les routes de la tâche 5.
- Produit : `EmailAccount` (console) gagne `fournisseur` et `accesRetireLe` ; `listEmailAccounts` rend `gmailDisponible` ;
  `autoriserGmail(tenantId: string, corps: { origine: string; boiteId?: string }): Promise<{ adresse: string }>` ;
  `connecterGmail(tenantId: string, corps: { code: string; etat: string; origine: string }): Promise<EmailAccount>`.

- [ ] **Étape 1 : e2e qui échouent** (routes du backend simulées comme le reste du fichier) :
  - `« Connecter Gmail » s'affiche seulement si gmailDisponible` ;
  - `le clic part vers l'adresse rendue par l'autorisation` (navigation interceptée) ;
  - `la page de retour poste code, état et origine une seule fois, puis revient à la liste` ;
  - `la page de retour avec error=access_denied dit le refus (ou un compte Workspace que son administrateur bloque) et
    propose de revenir` ;
  - `une boîte gmail montre la pastille Gmail, « Reconnecter », et « Modifier » n'ouvre que trois champs` ;
  - `une boîte à l'accès retiré affiche « Accès retiré »`.
- [ ] **Étape 2 : implémenter** : deux boutons (« Connecter Gmail », « Connecter une boîte SMTP ») ; pastille et état ;
  « Reconnecter » ; page de retour sous `AppShell`, un `useRef` contre le double envoi, `router.replace` vers la liste.
  Trois rayons, deux largeurs, une famille d'icônes (`tests/web-formes.test.ts`, `tests/web-icones.test.ts`).
- [ ] **Étape 3 : vérifier** : dans `web/`, `npm run lint` et `npm run build` ; l'e2e par un serveur démarré soi-même
  (recette du CLAUDE.md du dépôt) ; à la racine, `npm test` entier (`tests/web-vouvoiement.test.ts` lit la console).

### Tâche 9 : la documentation et les textes pour Google

**Fichiers :**
- Modifier : `features.md` (section SMTP email), `docs/aide/fiches/envoyer-un-e-mail-depuis-un-scenario.md` (et sa
  version `en/` si la fiche est publique), `documentation.md` (le module email, l'OAuth Gmail), `todo.md` (les échecs SMTP
  au journal des erreurs, backlog)
- Créer : `docs/prive/google/gmail-verification.md` (non versionné) : la justification du droit, le déroulé de la vidéo,
  le paragraphe de la politique de confidentialité (« Limited Use »), la liste des gestes de Julien dans Google Cloud avec
  les libellés exacts de l'écran

- [ ] **Étape 1 : écrire**. La fiche montre le parcours (le bouton, l'écran de Google, l'écran « non validée » et le geste
  « Paramètres avancés » puis « Accéder à Messaging Me », la boîte dans la liste, « Tester »), le plafond quotidien de
  Gmail et le refus d'un Workspace verrouillé.
- [ ] **Étape 2 : vérifier** : `npx vitest run tests/aide-proposer.test.ts` (empreintes de `features.md` dans le même
  commit), `npm run vitrine:aide` si la fiche est publique, `tests/vitrine-anglais.test.ts`.

### Tâche 10 : relecture, publication, déploiement

- [ ] **Étape 1 : une relecture indépendante** du diff entier (`/revue`, un seul relecteur) ; 🔴 corrigés dans le lot,
  🟡 au backlog.
- [ ] **Étape 2 : recaler la copie sur origin**, rejouer typecheck, lint, `npm test` entier et l'auto-attaque, puis publier
  en plomberie (liste non vide, aucun intrus) et lire les deux CI job par job.
- [ ] **Étape 3 : déployer** (`migration=aucune`, la tâche 1 est appliquée), Julien approuve ; relire : les deux routes
  neuves rendent 401 sans session, les conteneurs tournent sur le commit ; `aide:charger` en production.
- [ ] **Étape 4 : passer à Julien** les gestes Google (`docs/prive/google/gmail-verification.md`) et la pose de
  `GOOGLE_CLIENT_SECRET` (le même geste que Sheets), puis l'essai réel de la section « Méthode de livraison ».
- [ ] **Étape 5 : journal** (`docs/JOURNAL-TECHNIQUE.md`), `wip.md` à jour, puis `/sync`.
