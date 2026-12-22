# Import de l'historique WhatsApp, lot 1 : la réception

> **Pour l'exécutant :** superpowers:executing-plans, tâche par tâche. Les étapes se cochent (`- [ ]`).

**But :** quand un espace d'essai relie son numéro en gardant son application, ses conversations récentes arrivent en base,
sans qu'aucun ancien message ne déclenche quoi que ce soit.

**Architecture :** le receveur sort du payload tout ce qui vient de l'historique et le range dans un tampon en base, jamais
dans une file. Une minuterie du worker principal demande l'import à Meta, puis dépouille le tampon et écrit fiches,
conversations et messages repris, dans une table que seul ce module lit.

**Technique :** TypeScript, Fastify, Postgres, pg-boss (minuteries seulement), vitest.

**Spec :** `docs/superpowers/specs/2026-12-22-import-historique-whatsapp-design.md`, validée le 2026-12-22.

## Méthode de livraison

**Implémenteur par lot + revue humaine du DIFF** : j'écris le lot en direct dans cette session, puis UNE relecture
indépendante du diff entier avant le déploiement. Pourquoi : le lot touche le receveur de TOUS les messages de Meta et une
migration, et le code autour porte des invariants invisibles (non lu, fenêtre de 24 h, limite de contacts). Essai réel qui
clôt le lot : un numéro WhatsApp Business avec un vrai passé, relié sur un espace d'essai en Solo, son import lu en base.

## Contraintes globales

- Meta : une seule demande par étape, dans les 24 heures. **Aucun rejeu automatique d'une demande dont on ignore l'issue.**
- Offre relue au moment de la demande : tout sauf la Free. Fermé à tous, sauf aux espaces de `HISTORIQUE_WHATSAPP_ESPACES`.
- Périmètre : dernier message plus récent que la conservation de l'offre ; les plus récentes d'abord ; au plus **80 % de la
  limite de contacts**, fiches actives comprises ; une fiche déjà connue ne prend pas de place.
- Aucun événement, aucune annonce, aucun envoi, aucun travail en file. Consentement `unknown`, STOP gardé.
- Texte seul ; un média devient `[photo]`, `[message vocal]`, ... Rien du contenu dans les journaux.
- Dépôt public : aucun nom ni identifiant de client, l'espace d'essai compris.

## Ce que la lecture a appris (Meta et code, 2026-12-22)

- 🔴 Les médias de l'historique arrivent dans `value.messages[]` avec `field: "history"`. `extractInbound`
  (`src/webhooks/inbound.ts`) ne filtre pas ce champ : sans garde, une vieille photo serait un message neuf, avec réponse de
  l'agent. **La garde (tâche 2) est en production AVANT que l'app soit abonnée à ces champs.**
- Un webhook peut peser 3 Mo ; notre serveur refuse au-delà de 1 Mo. Meta réessaie pendant 7 jours.
- `smb_app_state_sync` continue d'arriver après l'import, à chaque contact modifié sur le téléphone : hors import, jeté.
- Le refus de partage est dans `value.history[0].errors[].code` (`2593109`). La réponse à la demande ne dit pas si le
  client a partagé. Aucun code n'est documenté pour une seconde demande ou une demande tardive.
- Le jeton, l'offre et la conservation se relisent par l'existant : `resolveForTenant`, `offreDe`,
  `PgInboxStore.conservationJours`, `PgContactStore.placesContacts`.

## Points de vigilance (chacun a son test)

1. Un payload qui mêle un vrai message et de l'historique : le vrai message est traité normalement (tâche 2).
2. Un client qui écrit pendant l'import : son fil garde sa date, son non lu, sa fenêtre de 24 heures (tâche 4).
3. Un worker redémarré au milieu de l'écriture : la reprise finit, sans doublon ni fiche en trop (tâche 4).
4. Une personne sans numéro visible (nom d'utilisateur WhatsApp) : fil compté et laissé de côté, sans échec (tâche 3).
5. Un numéro déconnecté pendant l'import : demande et tampon disparaissent avec lui (tâche 1).

## Fichiers

| Fichier | Rôle |
|---|---|
| `db/migrations/<libre>_historique_whatsapp.sql` | Les trois tables et la marque de naissance |
| `src/historique-whatsapp/lecture.ts` | Lecture pure : séparer, dépouiller, choisir |
| `src/historique-whatsapp/store.pg.ts` | Demande, tampon, écriture finale |
| `src/historique-whatsapp/passe.ts` | Un passage de la minuterie |
| `src/webhooks/receiver.ts`, `receiver-360dialog.ts` | La séparation, la taille du corps |
| `src/meta/embedded-signup.ts` | L'appel `smb_app_data` |
| `src/account/connexion-numero.ts` | Noter la demande à la connexion |
| `src/inbox/store.pg.ts` | « Effacer le contenu » couvre les messages repris |
| `src/index.ts`, `src/server.ts`, `src/worker.ts`, `src/worker/roles.ts`, `src/config.ts` | Câblage |

---

### Tâche 1 : la migration (commit C0, seule)

L'ancien code survit à la migration : tables neuves, contrainte élargie. Le code neuf ne survit PAS sans elle : la connexion
d'un numéro et le receveur la nomment. Donc poussée seule, déployée en `migration=avant`, relue en base, puis le code.

**Produit :**
- `whatsapp_historiques` : `phone_number_id text` clé primaire, référence `phone_numbers(id)` en cascade ; `tenant_id`
  référence `tenants` en cascade ; `connecte_le` ; `etat` dans `attente`, `demandee`, `ecriture`, `finie`, `refusee`,
  `expiree`, `echouee` ; `demandee_le`, `dernier_morceau_le`, `progression smallint`, `bail_jusqu_a`, `finie_le`,
  `code_erreur`, `bilan jsonb`.
- `whatsapp_historique_recus` : `id bigserial`, `phone_number_id` référence `whatsapp_historiques` en cascade, `champ`,
  `valeur jsonb`, `recu_le`.
- `messages_repris` : `id uuid`, `conversation_id` référence `conversations` en cascade, `direction` (`in`, `out`), `type`,
  `body`, `meta_message_id` non nul, `envoye_le` ; unique `(conversation_id, meta_message_id)` ; index
  `(conversation_id, envoye_le)`.
- `contacts_nee_de_check` accepte aussi `whatsapp_historique`, reposée `not valid` comme en 0348.

- [ ] Lire le numéro libre (`npm run migrations`), écrire le fichier : `lock_timeout` de 5 s, les deux sens et le retour
  arrière en tête.
- [ ] Jouer toutes les migrations sur le banc PGlite. Vérifier : effacer un `phone_numbers` vide la demande et le tampon ;
  effacer une conversation vide ses messages repris.
- [ ] `npx vitest run tests/migration-directives.test.ts` vert, commit, CI, déploiement `migration=avant`, relecture en base.

### Tâche 2 : le receveur met l'historique à part

**Produit**, dans `lecture.ts` : `type ChampHistorique = 'history' | 'smb_app_state_sync'` ;
`separerHistorique(payload: unknown): { reste: unknown | null; morceaux: Array<{ phoneNumberId: string; champ: ChampHistorique; valeur: unknown }> }`
(`reste` à `null` s'il ne reste aucun `change` ; le même objet si rien n'est à séparer).
Dans `store.pg.ts` : `ranger(morceau): Promise<boolean>`, une seule instruction, qui n'insère que si la demande du numéro est
à `demandee`. `ReceiverOptions` gagne `rangerHistorique`, **requise**.

- [ ] Écrire les tests, `tests/historique-whatsapp-lecture.test.ts` et `tests/receiver.test.ts` :
  - un média sous `field: 'history'` : rien en file, un morceau rangé ;
  - un payload mêlé : seul le vrai message part en file, sans aucune trace de l'historique ;
  - un payload ordinaire : le même objet en file, `rangerHistorique` jamais appelé ;
  - `rangerHistorique` qui échoue : 500, et rien en file (Meta réessaiera) ;
  - un corps signé de 2,9 Mo : 200 ; 2,9 Mo sur une autre route : toujours 413 ;
  - 360dialog : l'historique est écarté, jamais mis en file.
- [ ] Les voir échouer, puis écrire. `bodyLimit: 4_000_000` sur `POST /webhooks/meta` seulement.
- [ ] Les voir passer, avec `tests/handler.test.ts` et `npm run auto-attaque`. Commit.

### Tâche 3 : dépouiller et choisir (code pur)

**Produit**, dans `lecture.ts` :
- `lireMorceau(valeur: unknown): { fils: FilLu[]; progression: number | null; refus: number | null; sansNumero: number }`
- `interface FilLu { waId: string; messages: MessageLu[] }`
- `interface MessageLu { id: string; direction: 'in' | 'out'; type: string; corps: string; envoyeLe: Date }`
- `lireNoms(valeur: unknown): Map<string, string>` (action `add` seulement)
- `interface ResumeFil { waId: string; dernierLe: Date; apercu: string; dernierRecu: string | null }`
- `choisirFils(fils: ResumeFil[], o: { depuis: Date | null; places: number | null; connus: ReadonlySet<string> }): ResumeFil[]`
- `placesPourImport(limite: number | null, comptees: number): number | null` = `max(0, floor(limite * 0.8) - comptees)`

- [ ] Écrire les tests :
  - `from` égal au numéro affiché de l'entreprise, ponctuation ôtée : `out` ; sinon `in` ;
  - sans identifiant ou sans date lisible : message ignoré ; `media_placeholder` : `[média]`, remplacé par le type réel si
    son webhook arrive ;
  - fil sans `id` ni `context.wa_id` : `sansNumero` augmente de 1 ;
  - erreur `2593109` : `refus` vaut `2593109` ;
  - `placesPourImport(250, 10)` vaut 190, `(250, 230)` vaut 0, `(null, 9)` vaut `null` ;
  - 1 000 fils et 200 places : les 200 plus récents ; un numéro de `connus` passe même à 0 place ;
  - un fil plus vieux que `depuis` n'est jamais choisi, même connu.
- [ ] Les voir échouer, écrire, les voir passer. Commit.

### Tâche 4 : écrire les conversations

**Consomme** la tâche 3, `upsertManyByPhone(lot, client)`, `placesContacts`, `conservationJours`, `estDemandeArret`,
`ecritureDuConsentement`. **Produit** `finaliser(phoneNumberId: string): Promise<BilanHistorique>`, avec
`{ conversations, messages, horsPeriode, horsPlace, sansNumero }`, des nombres.

L'ordre compte, car un verrou long sur `conversations` retarderait les vrais messages :
1. première lecture du tampon, une ligne à la fois : seuls les résumés de fils restent en mémoire ;
2. une transaction COURTE : fiches (`neeDe: 'whatsapp_historique'`, `unknown`), STOP des fiches qu'on vient de créer si
   leur dernier message reçu en est un, conversations en `on conflict do nothing` (vraie date, aperçu, sens nul) ;
3. seconde lecture : messages par paquets de 500, `on conflict do nothing`, sans ceux déjà dans `conversation_messages` ;
4. une transaction : état `finie`, bilan, tampon vidé.

- [ ] Écrire `tests/integration/historique-whatsapp.integration.test.ts` :
  - morceaux dans le désordre et livrés deux fois : même résultat, chaque message une fois ;
  - 1 000 fils en Solo : 200 fiches actives, puis un inconnu qui écrit entre ;
  - fil importé : `countUnread` à 0, absent de « À traiter », fenêtre de 24 heures fermée, `conversation_messages` vide ;
  - fil déjà vivant : date, aperçu et sens inchangés, messages repris ajoutés ;
  - panne simulée après l'étape 2, puis relance : même état final ;
  - STOP en dernier message : fiche neuve `opted_out`, sans annonce ; une fiche déjà connue garde son statut ;
  - deux espaces : aucun message ne passe de l'un à l'autre ;
  - `effacerMessages` efface aussi les messages repris, et son compte les inclut.
- [ ] Les voir échouer sur le banc PGlite, écrire, les voir passer.
- [ ] `tests/historique-whatsapp-inventaire.test.ts` : `messages_repris` n'est nommée que par `store.pg.ts` du module et
  `src/inbox/store.pg.ts` ; aucun fichier du module n'enfile de travail ni n'émet d'événement. Commit.

### Tâche 5 : demander à Meta

**Produit :**
- `MetaEmbeddedSignupClient.demanderSynchronisation(phoneNumberId, jeton, type: 'smb_app_state_sync' | 'history'): Promise<void>` ;
- `DepsConnexionNumero.noterHistorique(tenantId: string, phoneNumberId: string): Promise<void>`, requise ;
- `passerHistoriques(d: DepsPasseHistorique): Promise<{ demandees: number; finies: number; closes: number }>`.

Règles d'un passage :
- `attente` depuis plus de 23 heures : `expiree`. Sinon, offre autre que Free : réclamée par un seul `update` vers
  `demandee`, contacts demandés, puis historique.
- Meta refuse les contacts : journalisé, l'historique est demandé quand même (il manquera des noms).
- Meta refuse l'historique par une erreur lisible : `echouee`, code gardé. Réseau coupé ou 5xx : l'état reste `demandee`,
  **aucun second appel**.
- Refus du client reçu : `refusee`, tampon vidé.
- Écriture quand la progression a atteint 100 et que 10 minutes passent sans morceau, ou après 6 heures sans morceau ;
  bail de 15 minutes, repris s'il expire.
- Rien reçu 48 heures après la demande : `echouee`, tampon vidé.
- `finie`, `refusee` et `echouee` : une alerte à l'exploitation, avec l'espace et des nombres, jamais de contenu.

- [ ] Écrire les tests, `tests/historique-whatsapp-passe.test.ts` (un par règle, horloge injectée) et
  `tests/connexion-numero.test.ts` : noté seulement quand `evenement` est `EVENEMENT_COEXISTENCE` et que le numéro est relié
  en coexistence ; une panne de `noterHistorique` ne défait pas la connexion ; un numéro hors liste n'écrit rien ; une
  demande `finie` n'est jamais rouverte par « Renouveler la connexion ».
- [ ] Les voir échouer, écrire, les voir passer. Commit.

### Tâche 6 : câbler, relire, livrer

- [ ] `HISTORIQUE_WHATSAPP_ESPACES` (config, défaut vide, identifiants séparés par des virgules, refus au démarrage si
  illisible). Minuterie `historique-whatsapp`, toutes les minutes, rôle `principal`, absente si `DRY_RUN`.
- [ ] Annoncer aux sessions voisines les fichiers de câblage, puis commiter en plomberie.
- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run auto-attaque`, banc PGlite.
- [ ] Vérifier dans les deux sens la garde du receveur et la borne des 80 % : retirer, voir le rouge, remettre.
- [ ] Une relecture indépendante du diff ; seul un rouge est corrigé avant le départ.
- [ ] Doc : `documentation.md`, le journal, `todo.md` (le jaune des webhooks muets tombe, l'historique n'étant plus stocké).
- [ ] CI lue job par job, déploiement `migration=aucune`, approuvé par Julien. Relire en base un vrai message entrant après.

### Tâche 7 : l'essai réel

- [ ] Julien abonne l'app de Meta à `history` et `smb_app_state_sync`, **après** le déploiement de la tâche 6.
- [ ] Un espace d'essai en Solo est ajouté à la liste ; un numéro avec un vrai passé y est relié, partage accepté.
- [ ] Lire en base : états, bilan, dates, tampon vide, taille du plus gros morceau, zéro envoi, zéro débit.
- [ ] Un ancien contact réécrit : l'agent répond sans rien connaître de l'ancien échange.

## Ce que ce lot ne fait pas

Aucun écran, aucune question au client, aucun effacement au retour en Free, aucun texte public : ce sont les lots 2 et 3.
La liste d'espaces reste donc limitée à des espaces d'essai jusqu'au lot 2, qui apporte le consentement et la fin d'essai.
