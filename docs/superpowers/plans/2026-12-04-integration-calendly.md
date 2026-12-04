# Intégration Calendly : plan

Spec approuvée par Julien le 2026-12-04 : `docs/superpowers/specs/2026-12-04-integration-calendly-design.md`. Le plan
s'y adosse et ne répète pas ce qu'elle décide (intention, approches, traitement en cinq temps, limites assumées). Les
ancrages ci-dessous ont été relus sur origin le 2026-12-04.

## Le but

Un admin colle un jeton Calendly dans Tools > Intégrations ; chaque réservation faite depuis un bouton de Messaging Me
se range sur la bonne fiche (RDV pris, date, conseiller, de quoi déplacer et annuler), l'annulation et le report
suivent, trois déclencheurs lancent des scénarios, et le rattrapage relit l'historique.

## Contraintes de tout le lot

- Offre : `toutes('console')`, aucune fonction d'offre neuve (décision de Julien du 2026-12-04, comme Klaviyo).
- Jeton et clé de signature chiffrés par `encryptSecret` (`src/crypto/secretbox.ts`), jamais rendus par une route.
- `tenant_id` dans chaque requête ; une réservation ne cherche sa fiche que parmi les espaces branchés au compte.
- Hôte fixe `api.calendly.com` : `fetch` avec `withRetry` (`src/meta/http.ts`), pas la garde d'adresse publique.
- Adresse du webhook dérivée de `PUBLIC_API_URL`, jamais du domaine de la console. Notre route ne répond JAMAIS 410.
- Les champs de la fiche, à clés fixes : `calendly_rdv_pris` (texte, « Oui » ou « Non »), `calendly_date_rdv`
  (`datetime`), `calendly_date_rdv_lisible` (texte, fuseau de l'espace, « lundi 7 décembre à 14 h »),
  `calendly_conseiller` (texte), `calendly_type_rdv` (texte), `calendly_invite` (texte : l'identifiant de l'invité,
  pour les boutons de modèle `https://calendly.com/reschedulings/{calendly_invite}` et
  `https://calendly.com/cancellations/{calendly_invite}` ; une valeur avec « / » serait encodée dans le chemin).
- Textes de la console au vouvoiement (`tests/web-vouvoiement.test.ts`), sans tiret cadratin.

## À surveiller en relecture

Les cinq cas que la spec implique et qu'un client rencontrera ; chacun a son test dans la tâche qui porte le code.
1. Un report livré à l'envers (la création avant l'annulation `rescheduled`) : un seul « RDV déplacé », jamais Non (tâche 4).
2. Un `utm_content` qui désigne une fiche d'un espace NON branché à ce compte : ignoré, rien d'écrit (tâche 4).
3. Le même invité livré par deux comptes (jeton d'un commercial et jeton de son organisation) : un traitement (tâche 4).
4. Une signature à 181 s refusée, à 179 s acceptée ; un octet changé dans le corps : refusée (tâche 2).
5. Un lien `calendly.com` qui porte déjà ses paramètres : la marque s'ajoute sans réécrire un octet du reste ; déjà
   marqué : inchangé ; espace sans compte branché : inchangé (tâche 5).

## Tâches

### 1. La migration, seule et avant le code

Numéro lu par `npm run migrations` au moment de l'écrire (des pairs en prennent). Trois tables, `on delete cascade` sur
l'espace :
- `calendly_comptes` : un compte Calendly (URI du propriétaire du jeton, URI de l'organisation, portée, URI et état de
  l'abonnement, clé de signature chiffrée, dernière réception, rattrapage demandé depuis une date) ;
- `calendly_branchements` : (`tenant_id`, `compte_id`) en clé primaire, le jeton chiffré, qui l'a branché, quand, l'état
  du jeton (valide, refusé) ;
- `calendly_rdv` : un invité par ligne (`invitee_uri` unique) : `tenant_id`, `contact_id`, `compte_id`, début, conseiller,
  type, identifiant de l'invité, actif, remplacé par, reçu le. L'idempotence tient à l'état : rejouer un événement
  réécrit la même ligne et ne change pas la fiche.

`calendly_rdv` désigne une fiche : elle entre dans `purgeMany` (`src/crm/contact-store.pg.ts`) et dans
`tests/integration/purge-rgpd.integration.test.ts`, d'où la migration poussée SEULE et appliquée avant que ce code
n'arrive sur `main` (règle du `CLAUDE.md`). Le même fichier relâche `agent_tool_calls_source_check` pour la source
`calendly` (son nom relu en base avant ; parité `tests/sources-appel-parite.test.ts`). Elle peut partir avec celle de
Google Sheets (plan voisin) : une seule application.

### 2. Le client Calendly et la signature

**Fichiers :** créer `src/calendly/api.ts`, `src/calendly/signature.ts` ; tests `tests/calendly-api.test.ts`,
`tests/calendly-signature.test.ts`.

**Produit :**
- `verifierSignatureCalendly(entete: string | undefined, corps: Buffer, cle: string, maintenant: number):
  'ok' | 'absente' | 'fausse' | 'perimee'` : HMAC-SHA256 de `"<t>." + corps` en hexadécimal, comparé par
  `timingSafeEqual`, 180 s de fraîcheur.
- `lireCompte(jeton)`, `creerAbonnement(jeton, { url, organisation, portee, utilisateur?, cleSignature })`,
  `lireAbonnement`, `supprimerAbonnement`, `pageRendezVous(http, jeton, { portee, organisationUri, utilisateurUri, depuis,
  page })`, `pageInvites(http, jeton, rendezVousUri, page)`. Un refus rend un `RefusCalendly` nommé (cause `jeton`,
  `droits`, `conflit` ou `panne`), jamais une exception.

**Tests :** un vecteur de signature calculé à part ; le corps modifié d'un octet ; 179 s et 181 s ; un en-tête mal
formé ; le corps de création porte `signing_key` ; la pagination suit `next_page_token` ; 401 et 403 typés.
Les deux points que la spec marquait « à relire » sont tranchés dans la spec (« Ce que dit Calendly ») ; le second
(`tracking` dans la liste des invités) se confirme par l'essai réel, qui remonte une réservation par le rattrapage.

### 3. Brancher un compte

**Fichiers :** créer `src/calendly/store.pg.ts`, `src/calendly/branchement.ts`, `src/http/integration-calendly.ts` ; modifier `src/server.ts`
(entrée du registre et `ServerDeps`), `src/index.ts` (câblage, fichier PARTAGÉ : s'annoncer aux sessions voisines) ;
tests `tests/http-integration-calendly.test.ts`, entrée dans la table `ATTENDU` de `tests/offres-fonctions.test.ts`.

**Produit :** sur le modèle de Batch (`src/http/integration-batch.ts`), sous la garde admin, Zod `.strict()`, journal
`integration.modifiee` (`quoi` : `compte_branche`, `historique_relu`) / `integration.debranchee` :
- `GET /tenants/:tenantId/integrations/calendly` : les comptes branchés (portée, état de l'abonnement, dernière
  réception, RDV rangés et ignorés sur sept jours), jamais un jeton ;
- `POST /tenants/:tenantId/integrations/calendly` (`{ jeton }`) : lit le compte, rejoint le compte connu (même
  propriétaire et même portée) ou le crée avec son abonnement (`PUBLIC_API_URL/calendly/webhooks/<compte>`, clé de
  signature tirée au hasard), déclare les champs par `ensureFieldByKey` (`src/crm/fields.ts`), demande un rattrapage de
  trente jours ;
- `POST /tenants/:tenantId/integrations/calendly/:compteId/rattrapage` (`{ depuis }`) ;
- `DELETE /tenants/:tenantId/integrations/calendly/:compteId` : retire le branchement ; l'abonnement n'est supprimé
  chez Calendly qu'au dernier espace.

**Tests :** un non-admin refusé ; le jeton jamais dans une réponse ; un second espace avec le même jeton rejoint le
même abonnement (un seul appel de création au faux Calendly) ; débrancher le premier espace ne supprime rien, le
dernier supprime l'abonnement ; `tests/scope-tenant.test.ts` et `tests/parite-adresses.test.ts` verts.

### 4. Recevoir et ranger

**Fichiers :** créer `src/http/calendly-webhooks.ts`, `src/calendly/traitement.ts` ; modifier `src/server.ts`,
`tests/parite/hors-espace.ts` (la route et sa raison), `scripts/auto-attaque.mts` (`FAUSSES_AUTORITES`) ; tests
`tests/calendly-traitement.test.ts`, `tests/http-calendly-webhooks.test.ts`,
`tests/integration/calendly.integration.test.ts`.

**Produit :**
- `POST /calendly/webhooks/:compteId`, classe `signature-service` : corps brut (`req.rawBody`), signature, puis
  traitement dans la requête. 401 pour une signature absente, fausse ou périmée, ou un compte sans clé ou sans
  branchement ; 410 seulement pour un compte disparu ; 5xx sur une panne ; 200 sinon.
- `schemaLivraisonCalendly` puis `schemaInviteCalendly` (Zod, `safeParse`) : l'événement, puis l'invité (`uri`, `tracking.utm_content`, `rescheduled`,
  `old_invitee`, `new_invitee`, `scheduled_event.start_time`, l'hôte, le type).
- `traiterInvite(deps, compteId, evenement: 'cree' | 'annule', invite: InviteCalendly, origine: 'webhook' | 'rattrapage',
  maintenant: Date): Promise<IssueTraitement>` : les cinq temps de la spec, l'espace vérifié pour la fonction `console`, les champs
  écrits sous le verrou de la fiche (`avecFiche`), le déclencheur par `enfilerEvenementAutomation` DANS la même
  transaction, au plus un par invité.
- Deux fonctions pures, testées seules : `etatDeLaFiche(rdv: RdvStocke[], maintenant: Date): EtatFiche` (le
  prochain RDV actif, à défaut le plus récent ; un remplacé dont le nouveau n'est pas arrivé compte encore) et
  `declencheurDe(avant: EtatFiche, apres: EtatFiche, rdvApres: RdvStocke[]): 'calendly_rdv_pris' | 'calendly_rdv_annule' |
  'calendly_rdv_deplace' | null`.

**Tests :** les cas 1 à 3 de « À surveiller » ; une création, une annulation, un report dans les deux ordres ; deux
RDV dont l'un s'annule (la fiche reste Oui, aucun déclencheur) ; un invité sans `utm_content` ignoré et compté ; une
fiche supprimée ignorée ; un espace hors console ignoré ; 410 seulement pour un compte disparu. En intégration
(Postgres de la CI, banc PGlite avant le push) : le rangement et le recalcul en base, et la purge d'une fiche qui
efface ses RDV.

### 5. Marquer les liens

**Fichiers :** créer `src/calendly/marque.ts` ; modifier `src/workflow/envois-bloc.ts` (avant `sendCtaUrl`, seul appelant
relevé), `src/http/links.ts` (à côté de `avecUtm`, après la résolution du contact) ; tests `tests/calendly-marque.test.ts`,
`tests/calendly-marque-chemins.test.ts`.

**Produit :** `marquerLienCalendly(url: string, contactId: string): string`, pure : un hôte `calendly.com` (ou un
sous-domaine) reçoit `utm_content=<contactId>`, plus nos UTM (`src/links/utm.ts`) s'il n'en porte aucun, AJOUTÉS au
texte de la requête comme le fait `avecUtm` ; un lien qui porte déjà ce `utm_content` est rendu tel quel. Il ne
s'applique que dans un espace qui a au moins un branchement (lecture mise en cache courte, `tenant_id` dans la clé).

**Tests :** le cas 5 de « À surveiller » ; un hôte qui n'est pas Calendly inchangé. L'inventaire
(`tests/calendly-marque-chemins.test.ts`, sur le modèle de `tests/lib-adresse-privee.test.ts`) exige que tout appelant
de `sendCtaUrl` et la redirection de `/r/` passent par `marquerLienCalendly`, et échoue sur un appelant de plus.

### 6. Les déclencheurs

**Fichiers :** modifier `web/lib/partage/automations.ts` (`AUTOMATION_TRIGGER_KINDS`, `FENETRE_AU_DEPART` : départ à
froid), `src/automation/match.ts` (l'union `AutomationEvent`, `matchesTrigger`), `src/http/automations.ts`
(`validateTriggerConfig`, `TYPES_CREABLES_ICI` : refusé tant que l'espace n'a aucun branchement),
`web/app/automations/page.tsx` (les trois choix, montrés dès qu'un compte est branché),
`src/mcp/outils-automations.ts` (`create_automation`).

**Produit :** les types `calendly_rdv_pris`, `calendly_rdv_annule`, `calendly_rdv_deplace`, sans configuration.

**Tests :** `tests/fenetre-au-depart.test.ts`, `tests/automation-match.test.ts`, `tests/http-automations.test.ts`,
`tests/mcp-automations.test.ts`, `tests/ops-duplication-declencheurs.test.ts`, `tests/mise-en-ligne-automations.test.ts`
mis à jour ; une création refusée sans branchement.

### 7. Rattrapage et surveillance

**Fichiers :** créer `src/calendly/surveillance.ts` ; modifier `src/worker.ts` (une tâche programmée, comme
`reveil-parcours` : fichier de câblage PARTAGÉ, s'annoncer) ; tests `tests/calendly-surveillance.test.ts`.

**Produit :** `surveillerComptes(deps, maintenant): Promise<BilanSurveillance>`, toutes les 15 minutes : pour chaque
compte, l'état de l'abonnement (`disabled` : supprimé, recréé avec une clé neuve, rattrapage depuis la dernière
réception) ; un jeton refusé : branchement marqué refusé, une ligne `agent_tool_calls` de source `calendly` (journal des
erreurs système) ; un rattrapage demandé : `pageRendezVous` puis `pageInvites` (par passes de `PAGES_PAR_PASSE` pages,
la demande lue et soldée seulement au bout), chaque invité dans `traiterInvite`
avec l'origine `rattrapage`, où un déclencheur ne part que pour un RDV encore à venir.

**Tests :** un abonnement désactivé recréé et rattrapé ; un 401 journalisé une fois ; un rattrapage rejoué deux fois
donne la même fiche ; un RDV passé rangé sans déclencheur, un RDV à venir avec.

### 8. La console

**Fichiers :** créer `web/components/IntegrationCalendly.tsx` ; modifier `web/app/integrations/page.tsx` (un
`VoletIntegration` gardé par `useFermeture`), `web/lib/api/integrations.ts` ; le logo officiel de Calendly (son kit de
marque, accord de Julien) dans `web/public/logos/`.

**Produit :** coller un jeton, voir ce qu'il couvre, la liste des comptes et leur état, « Relire l'historique depuis
le… », « Débrancher ». Tests de la console existants verts (`tests/web-formes.test.ts`, `tests/web-icones.test.ts`,
`tests/web-vouvoiement.test.ts`), et la suite racine entière, qui lit `web/`.

### 9. Ce qu'une fonction livrée embarque

Section de `features.md` (puis `tests/aide-proposer.test.ts`), fiche d'aide publique « Brancher Calendly » et sa
version anglaise (`npm run vitrine:aide`, `aide:charger` après le push), le manuel (`documentation.md`), la page
Intégrations de la vitrine, et la ligne `calendly` de `src/csm/outils-du-client.ts` avec le niveau « Suivi » du besoin
agenda (`src/csm/besoins/agenda.ts`), qui mènent désormais à l'intégration (`tests/csm-catalogue.test.ts`). Claude :
les trois déclencheurs dans `create_automation` (tâche 6) et un état de l'intégration, avec ce que les gardes du
catalogue MCP exigent d'un outil neuf.

Fait le 2026-12-04 : `get_calendly_state` (`src/mcp/outils-calendly.ts`, l'état de la carte et les clés des champs ;
« relire l'historique » reste dans la carte), le niveau « Suivi » qui mène à l'intégration, les tarifs et le plugin
(0.3.108). Restent la page Intégrations de la vitrine et les captures de la fiche, qui attendent le logo.

## Jaunes de la relecture du serveur (2026-12-04), à faire avec le lot de la console

Relecture indépendante unique du serveur (tâches 1 à 7) : 0 rouge, 15 jaunes. Règle du dépôt : ils partent avec le
prochain lot de fonctionnalité, celui de la carte (tâche 8). 🔴 Les cinq premiers sont à régler AVANT d'ouvrir la carte
aux clients ; le premier se tranche par l'essai réel (un report fait depuis l'e-mail de Calendly, pas depuis notre bouton).

**Les cinq premiers sont faits (2026-12-04 au soir)**, chacun avec un test vu rouge sans son correctif ; ils partent avec
la carte. Reste ouvert sur le premier : la borne de durée d'un remplacé, sans effet tant que rien ne recalcule une fiche
hors d'une livraison de son contact (le remplaçant arrive désormais par son ancien invité).

1. ✅ **Le report sans marque** (`traitement.ts`, `fiche.ts`) : si Calendly ne recopie pas `utm_content` sur l'invité d'un
   report, le nouvel invité est ignoré et l'ancien compte pour toujours. Reprendre la fiche de l'ancien invité par
   `old_invitee` (parmi les espaces du compte), et borner la durée où un remplacé compte.
2. ✅ **Le déclencheur perdu** (`traitement.ts` ; fait : l'événement s'écrit DANS la transaction de la fiche, option `db` de pg-boss, `dansLaTransaction`) : la fiche est validée avant l'enfilement de l'événement ; un enfilement
   raté rend 500, Calendly rejoue, l'état ne change plus et le déclencheur ne repart jamais. Enfiler avant la validation,
   ou poser une marque « déclencheur dû » que la surveillance rejoue.
3. ✅ **Le rattrapage perdu** (`surveillance.ts`) : `prendreRattrapage` efface la demande avant le travail ; une erreur de
   `traiterInvite` la perd. La reposer sur tout échec, et faire lever la passe à la fin si un compte a échoué (alerte).
4. ✅ **Le rattrapage tronqué** (`surveillance.ts`, `api.ts`) : 200 pages au plus, puis « terminé » sans le dire. Au plafond,
   reposer la demande depuis le dernier rendez-vous lu et journaliser ; borner la fenêtre lue à chaque passe.
5. ✅ **Un RDV qui survit à la purge** (`store.pg.ts`, `avecFiche`) : revérifier la fiche vivante juste après le verrou
   (`deleted_at is null`, `for share`) et ne rien écrire si elle a disparu.
6. ✅ **Le 410** (fait : 410 seulement pour une ligne de compte disparue, 401 sinon) (`calendly-webhooks.ts`) : rendu aussi pour un compte sans clé ou sans branchement, donc pendant le
   branchement (l'abonnement est créé avant que sa clé soit rangée). Ne rendre 410 que si la ligne du compte a disparu,
   401 sinon ; écrire la décision dans la spec (qui dit « jamais 410 »).
7. ✅ **Le refus d'une automation Calendly sans branchement** (`src/http/automations.ts`) n'existe pas, et `create_automation`
   ne nomme pas les trois types ; aucun cas Calendly dans les tests des automations, de `event-job` ni du `runner`.
8. ✅ **Les chiffres de la carte** (fait : `recu_le` n'est plus rajeuni ; les ignorés du webhook comptés par compte, migration 0345, `migration=avant`) (`store.pg.ts`) : les RDV ignorés ne sont comptés nulle part, et « rangés sur sept jours »
   se compte sur `recu_le`, remis à `now()` à chaque relivraison et rattrapage. Un compteur d'ignorés par compte et par
   jour, une date de premier rangement qui ne bouge plus.
9. ✅ **L'état `desactive` jamais écrit** (fait, signalé une fois à son passage) : l'écrire quand la recréation échoue, `actif` après une recréation réussie ;
   `poserEtatAbonnement` n'a aucun appelant.
10. ✅ **La recréation qui change de portée** (fait ; la `PUBLIC_API_URL` du worker se relit à la sonde d'après le déploiement) (`surveillance.ts`) : refuser quand la portée ou la cible du jeton relu diffère
    du compte ; refuser une `PUBLIC_API_URL` vide côté worker (et la vérifier dans le `.env.prod` de mm-workers).
11. ✅ **Deux chemins `cta_url` non marqués** (fait : `marquerCorpsDeMessage` dans `envoyerMessage`, l'inventaire de tous les fichiers qui nomment `cta_url`) : `POST /v1/messages` et l'envoi du MCP (`corpsPourMeta`). Les marquer par
    `parWaId`, étendre l'inventaire à toute construction de `cta_url` ; corriger le commentaire « seul chemin » de
    `envois-bloc.ts`. Les boutons de l'agent de Meta partent de chez Meta : le dire dans la fiche d'aide.
12. ✅ **Les tests du marquage** ne lisent que le texte : des faux qui modifient l'adresse, une assertion sur ce que reçoit
    `sendCtaUrl` et sur l'en-tête `location` ; une fiche supprimée dans le test d'intégration (titre « jamais supprimée »).
13. ✅ **Le silence du marqueur** : ses deux `catch` rendent le lien non marqué sans trace ; les journaliser.
14. ✅ **Ce plan et la spec** décrivent des noms qui ne sont pas ceux du code (`JetonCalendlyRefuse`, `listerRendezVous`,
    `comptes.pg.ts`, `schemaWebhookCalendly`, les signatures de `traiterInvite` et `declencheurDe`, `integration.branchee`)
    et gardent leurs deux « à relire » : les remettre à l'état du code, avec la source de `min_start_time` et du tri.
15. ✅ **Le commentaire de `api.ts`** (« bien au-delà de trente jours ») oublie les 365 jours de « Relire l'historique ».

## Tests

Unitaires et intégration ci-dessus ; chaque garde neuve vérifiée dans les deux sens (le code fautif remis, l'échec et
son symptôme vus, puis restauré). Avant chaque push : `npm run typecheck`, `npm run lint`, `npm run auto-attaque`, la
suite racine, le banc PGlite pour l'intégration ; après, le verdict de la CI job par job.

## Déploiement

1. La migration seule (avec celle de Google Sheets si elle est prête) : `migration=avant` (des tables neuves et un CHECK
   relâché, l'ancien code survit), puis relecture en base point par point.
2. Le serveur (tâches 2 à 7) : CI lue, relecture du lot, déploiement `migration=aucune` sur l'approbation de Julien.
3. La console et la doc (tâches 8 et 9) APRÈS le déploiement du serveur : la carte appelle des routes neuves, et Vercel
   publie au push.

Aucune variable neuve : les jetons sont collés par le client. Retour arrière : une image antérieure laisse les tables
(inertes) ; les abonnements Calendly reçoivent alors des 404, Calendly les désactive au bout de 24 h, et un nouveau
branchement les recrée.

## Méthode de livraison

Implémenteur par lot (moi) et une relecture indépendante du diff complet avant le déploiement du serveur, parce que la
production emprunte ces chemins : un webhook qui écrit sur les fiches de plusieurs espaces (une erreur de rapprochement
fuirait d'un client à l'autre), et le marquage, posé sur le chemin d'envoi des boutons de tous les scénarios. Le code
porte aussi des invariants invisibles au compilateur (l'ordre des livraisons d'un report, deux RDV actifs, la purge).
Ni feature-loop, car le critère qui compte se juge sur un vrai compte Calendly, ni workflow.

L'essai réel qui clôt le lot est celui de la spec : un compte Calendly gratuit branché dans un espace de test, le bouton
envoyé au +33633921577, une réservation, un déplacement, deux RDV dont l'un s'annule, une annulation, un appel forgé
refusé, une réservation faite avant le branchement depuis un lien marqué à la main et remontée par le rattrapage, et le
même jeton dans un second espace sans second abonnement.
