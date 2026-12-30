# Plusieurs numéros, lot 2 : les limites du compte et le geste de `/ops` (plan)

> **Pour l'exécutant :** superpowers:executing-plans, tâche par tâche. Les étapes se cochent (`- [ ]`). Plan court et sans
> code : les tâches, les interfaces, les tests attendus, l'ordre de déploiement.

**But :** compter chaque limite de la formule au compte (ses numéros servis, ensemble), fermer ce qu'un premier compte à
plusieurs numéros rendrait faux, puis donner à l'exploitation le geste qui réunit deux espaces. À la fin du lot, un compte
à deux numéros peut exister en production, créé par nous depuis `/ops`.

**Architecture :** une seule définition de « ce que compte un espace », en SQL (`src/comptes/sql.ts`) : les numéros
servis de son compte, et lui-même s'il est gelé. Chaque stock additionne sur cet ensemble, chaque flux prend le
principal pour clé de son compteur. Aucune migration : la grille reste dans `DROITS`, et le fragment SQL s'en dérive. Le
geste de `/ops` suit le modèle des agences (note obligatoire, trace signée, lecture avant confirmation).

**Pile :** TypeScript, Fastify, Postgres, vitest (unitaires, et intégration en CI), Next pour l'écran de `/ops`.

**Spec :** [2026-12-29-plusieurs-numeros-design.md](../specs/2026-12-29-plusieurs-numeros-design.md), sections « Les
limites sont celles du compte » et « Réunir des comptes déjà séparés ». Le lot 1 :
[plan](2026-12-29-plusieurs-numeros-lot-1.md) ; ce qu'il a laissé : `todo.md`, « Plusieurs numéros sous une formule ».

## Trois livraisons, chacune relue et déployée

- **A. Les limites au compte.** Rien de visible, et rien d'atteignable : aucun compte n'existe. Elle doit laisser
  chaque espace d'aujourd'hui avec exactement les mêmes chiffres.
- **B. Les gardes du premier compte.** Ce qui serait faux dès qu'un espace est ajouté : le code public du numéro gelé,
  les accès tenus par le compte, l'essai, le crédit offert, les achats, la conservation.
- **C. Le geste de `/ops`.** L'API d'abord, puis l'écran, montré à Julien en image avant d'être construit.

## Méthode de livraison

**Implémenteur unique (Claude, en direct), tâche par tâche ; une relecture indépendante à la fin de chaque livraison ;
Julien relit le diff de la définition SQL du compte, du mur des contacts et du geste de `/ops`**, parce que le lot touche
ce que la production emprunte à chaque message et à chaque appel (le mur des contacts, les compteurs de modèles et
d'appels, le rang des membres lu à chaque requête d'une console), que ses invariants sont invisibles du compilateur (une
clé de compteur, un ordre d'ancienneté, un fragment SQL partagé par une quinzaine de requêtes), et que le geste de
`/ops` écrit ce qu'aucun test n'a encore vu en production. Ni feature-loop (un écran d'exploitation et des chemins
chauds), ni workflow.

**Essai réel qui clôt le lot.** Après A : une sonde en lecture seule rejoue, pour chaque espace de production, chaque
comptage par le vrai code et le compare à l'ancien comptage par espace, identique ligne à ligne. Après C : Julien réunit
deux espaces de test depuis `/ops` (il lit l'aperçu, confirme), puis on vérifie sur ce compte qu'une seule personne
ouvre les deux numéros, que les contacts des deux se comptent ensemble, qu'un message part et arrive sur chacun, et que
« détacher » rend deux espaces seuls.

## Contraintes globales

- Un espace seul garde les mêmes chiffres, les mêmes refus et les mêmes clés de compteur qu'aujourd'hui (le principal
  d'un espace seul est lui-même). Sur un chemin chaud, il ne paie aucune requête de plus : au plus une lecture de sa
  ligne `tenants` et un passage à vide dans l'index partiel `tenants_compte_idx`, dans la requête qui existe déjà.
- Jamais deux définitions : tout comptage importe les fragments de `src/comptes/sql.ts` ; la règle du gel en SQL et
  celle de `creerGelNumeros` sont tenues égales par un test d'intégration.
- Un numéro actif n'est jamais bloqué par ce que compte un numéro gelé. Rien n'est effacé d'un numéro gelé.
- Un compteur de flux ne change de clé que pour un espace ajouté. L'offre illisible : la clé reste celle de l'espace.
- Un refus de limite passe par `phraseLimite` ; un texte neuf devant un client se montre à Julien dans le diff.
- `src/index.ts`, `src/worker.ts`, `src/socle.ts`, `src/server.ts` : câblages partagés, annonce aux sessions voisines,
  commit en plomberie, vérification de la CI des pairs dans le script qui pousse.
- La console part après l'API qu'elle appelle. Un code d'erreur public de plus touche le contrat du SDK
  (`npm run sdk:contrat`) et la doc générée (`npm run doc:md` dans `web/`), avec les dépendances du verrou.
- Avant chaque push : `npm run typecheck`, `npm run lint`, la suite entière, `npm run auto-attaque`, le banc PGlite.
- Ni cadratin ni demi-cadratin. Devant un client : « Free », « formule Pro », « votre IA ». Aucun client nommé.

## Choix de Claude, à relire par Julien (aucun ne bloque le départ)

1. **Ce que compte un espace** : les numéros servis de son compte, et lui-même s'il est gelé. Un numéro gelé ne prend
   donc la place de personne, et ne peut rien créer tant qu'il dépasse.
2. **Les flux** : un seul compteur par compte, sur la clé du principal. Le jour du rattachement, ce que l'espace
   rattaché avait déjà consommé dans la période n'est pas reporté sur le compte.
3. **Les réglages de débit posés dans `/ops`** (plafonds et quotas d'API d'un espace) : ceux du principal valent pour
   le compte.
4. **Les personnes** : celles du principal d'abord, puis celles des espaces ajoutés dans l'ordre du rattachement ; une
   personne au-delà de la formule est gelée dans tous les numéros du compte ; on n'invite plus depuis un espace ajouté.
5. **Les achats depuis un espace ajouté** : la formule, le numéro fourni et la ligne de crédit se refusent, avec la
   phrase « Cela se règle depuis le compte : ouvrez l'espace de votre premier numéro. » ; le crédit de l'IA et le
   crédit des messages restent permis, ils sont au numéro.
6. **Détacher** rend un espace seul, en Free, et y désactive les accès que le compte tenait. Supprimer un principal
   fait de même pour ses espaces ajoutés.
7. **Rattacher au-delà de la formule** est permis : le numéro en trop est gelé, et l'aperçu le dit avant la confirmation.

## Points à surveiller en relecture

1. **Les chiffres d'un espace seul** : chaque comptage rend, pour un espace sans compte, exactement ce qu'il rendait.
   Test d'intégration par limite (tâche A8), et la sonde de production.
2. **Le compte plein par un autre numéro** : le numéro A remplit les contacts du compte, un inconnu écrit au numéro B.
   Il n'entre pas, son STOP est retenu, et l'alerte part une fois pour le compte. Tâche A3.
3. **Le numéro gelé hors des comptes** : ses fiches, ses automations et ses adresses ne comptent pas pour les numéros
   servis ; lui-même se compte avec eux et ne crée rien. Tâches A1 et A2.
4. **La même personne dans deux numéros** : un accès propre dans le principal et un autre dans l'espace ajouté comptent
   une place ; gelée, elle l'est partout, accès tenu par le compte compris. Tâche A4.
5. **Le rattachement pendant qu'une équipe change** : la personne retirée du principal à cet instant n'a aucun accès
   actif dans l'espace ajouté une fois les deux transactions finies. Test à deux connexions, en CI. Tâche C1.
6. **Le geste refusé** : abonnement vivant, essai en cours, agence ou client d'agence, espace déjà dans un compte, un
   principal qui serait lui-même ajouté. Chaque refus a son cas. Tâche C2.

## Fichiers

Créés : `src/comptes/compte.ts`, `src/comptes/gestion.pg.ts`, `src/http/ops-comptes.ts`,
`web/components/OpsComptes.tsx`, et leurs tests (`tests/comptes-sql.test.ts`, `tests/comptes-limites-inventaire.test.ts`,
`tests/ops-comptes.test.ts`, `tests/integration/comptes-limites.integration.test.ts`, `comptes-membres`,
`comptes-gestion`, `web/e2e/ops-comptes.spec.ts`).
Modifiés : `src/comptes/sql.ts`, `store.pg.ts`, `equipe.pg.ts` ; `src/offres/cache.ts`, `offre.pg.ts`, `membres.ts`,
`automations.ts`, `compteurs.ts`, `vue.ts`, `essai.pg.ts`, `devise.pg.ts` ; `src/crm/contact-store.pg.ts` ;
`src/user/store.pg.ts` ; `src/auth/plafond-espace.ts`, `plafond-espace.pg.ts`, `plafond-jour.ts`, `api-key-store.pg.ts`,
`token-store.pg.ts`, `mfa-store.pg.ts` ; `src/api/quotas.ts`, `usage-guard.compteur.ts`, `erreurs.ts`,
`envoi-public.ts`, `openapi/registre.ts` ; `src/evenements/store.pg.ts`, `abonnements-ia.pg.ts` ; `src/widgets/`,
`src/workflow/reports.pg.ts`, `src/automation/store.pg.ts`, `src/rcs/media-store.pg.ts` ; `src/inbox/retention.ts` ;
`src/agent/credits.pg.ts` ; `src/agences/achats.ts`, `store.pg.ts` ; `src/ops/suppression-espace.pg.ts` ; les trois
traductions du motif de blocage ; `src/csm/suivi/controle.ts`, `src/numero/liberation.pg.ts` ; les câblages ;
`web/lib/api-exemples.ts`, `erreurs-gestes.ts`, `partage/actions-journal.ts`, `api/` ; `web/app/ops/page.tsx` ; le
contrat du SDK et la doc générée ; `scripts/auto-attaque.mts`, `tests/parite/hors-espace.ts`.

---

## Livraison A : les limites au compte

### Tâche A1 : la seule définition, et le cache

**Produit.**
- `src/comptes/sql.ts` : `NUMEROS_DE_L_OFFRE_SQL(offre)` (un `case` DÉRIVÉ de `DROITS`, `null` en Business et en
  Entreprise) ; `ESPACES_SERVIS_SQL(espace)` (le principal, puis les espaces ajoutés par `(compte_ajoute_le, id)` dans
  la limite de numéros de l'offre du principal, lue une fois par un sous-select scalaire) ;
  `ESPACES_COMPTES_SQL(espace)` (les servis, et `espace` lui-même) ; `ESPACES_DU_COMPTE_SQL(espace)` (tous, gelés compris).
- `src/comptes/compte.ts` : `compteDe(o: OffreEspace, tenantId: string): string` (le principal, sinon l'espace).
- `PgComptesStore.espacesDuCompte(tenantId): Promise<string[]>`.
- `OffresEnCache.invalider(tenant)` oublie aussi les entrées du même principal.

- [ ] `tests/integration/comptes-limites.integration.test.ts`, premier bloc : pour un compte à quatre espaces en Free,
      Solo, Pro, Business, `ESPACES_SERVIS_SQL` rend les mêmes espaces que `creerGelNumeros` laisse servis ; un espace
      seul se rend lui-même ; un espace gelé se compte avec les servis.
- [ ] `tests/comptes-sql.test.ts` : le `case` porte chaque offre de `DROITS` ; `tests/offres-cache.test.ts` : un
      paiement sur le principal vide l'offre de ses espaces ajoutés.
- [ ] Les voir échouer, écrire, les voir passer.

### Tâche A2 : les stocks simples

**Produit.** Chaque comptage remplace `tenant_id = $1` par l'ensemble de `ESPACES_COMPTES_SQL($1)` : widgets (un vrai
`count`), tableaux, automations (`verifierPlaceAutomation` et `plusAnciennes`, les plus anciennes du compte), adresses de
webhook (`compterActives` et `RANG_SQL`), abonnements d'IA, clés d'API, médiathèque (`sum(taille)`, trois lectures).
Les verrous consultatifs (`api_keys:`, `rcs_media:`) prennent le principal pour clé.

- [ ] Bloc « stocks » du test d'intégration : un cas par limite, sur un compte à deux numéros servis et un gelé
      (points 1 et 3 de la relecture), et l'ancienneté des automations et des adresses lue sur le compte.
- [ ] Les voir échouer, écrire, les voir passer ; les tests unitaires de chaque magasin restent verts.

### Tâche A3 : le mur des contacts

**Produit.** `verifierPlaceContacts`, `placesContacts`, `inconnusSansPlace` et `faireDeLaPlace` comptent les fiches du
compte ; les packs et les réglages (`packs_contacts`, packs du Business, `business_contacts`, `entreprise_contacts`) se
lisent sur le principal ; « le plus ancien laisse sa place » et le verrou restent au numéro qui reçoit, et quand ce
numéro n'a pas assez de fiches à céder, l'inconnu est refusé au lieu de lever. L'alerte « espace plein » part pour le
principal, une fois par jour pour le compte.

- [ ] Bloc « contacts » du test d'intégration : point 2 de la relecture ; les packs du principal lèvent le mur d'un
      espace ajouté ; l'option « le plus ancien » d'un numéro ne purge que ses fiches.
- [ ] `tests/contacts-limite-free.test.ts` et `tests/espace-plein.test.ts` restent verts sans retouche de leurs cas.

### Tâche A4 : les personnes

**Produit.** `verifierPlaceMembre` et `rangMembre` comptent les PERSONNES du compte (même identité, ou même adresse
sans identité), chacune une fois, dans l'ordre : le rang de l'espace dans le compte, puis l'ancienneté de l'accès. Un
accès tenu par le compte a le rang de sa personne. `limiteDepassee` ne change pas.

- [ ] `tests/integration/comptes-membres.integration.test.ts` : point 4 de la relecture ; le principal d'abord ; un
      espace seul rend le rang d'aujourd'hui (les cas de `agences-membres` et `membres-limite` restent verts).
- [ ] Les voir échouer, écrire, les voir passer.

### Tâche A5 : les flux

**Produit.** Les fabriques de clé prennent `compteDe(offre, espace)` : `offre.modeles`, `offre.suppressions`,
`quota.{modeles,reponses,fiches}`, `api.minute`, `api.heure`, `api.jour`, `api.protocole.*`. `limitesApiDesOffres` rend
le principal avec les limites ; les réglages de `/ops` (`api_plafond_*`, `api_quota_*`) se lisent sur le principal.

- [ ] `tests/offres-compteurs.test.ts`, `tests/plafond-espace-api.test.ts`, `tests/plafond-jour.test.ts`,
      `tests/api-quotas.test.ts` : deux espaces d'un même compte partagent chaque compteur ; un espace seul garde sa clé,
      au caractère près ; l'offre illisible garde la clé de l'espace.
- [ ] Les voir échouer, écrire, les voir passer ; `tests/ops-appels.test.ts` reste vert.

### Tâche A6 : ce qui s'affiche et ce qui se décide sur l'usage

**Produit.** `PgOffresStore.usage` rend l'usage du compte (vue de l'offre, `get_plan`, retrait de sièges et de packs).
Le balayage des e-mails de limite écrit au principal, une fois par compte.

- [ ] Bloc « usage » du test d'intégration ; `tests/offres-vue.test.ts` et les tests des e-mails de limite restent verts.

### Tâche A7 : l'inventaire

**Produit.** `tests/comptes-limites-inventaire.test.ts`, sur le modèle de `tests/evenements-ia-inventaire.test.ts` :
chaque clé de `Limites` est classée (stock, flux, réglage) ; chaque gabarit SQL qui compte un stock nomme
`ESPACES_COMPTES_SQL` ; chaque fabrique de clé de flux passe par `compteDe` ; un cas négatif prouve qu'un comptage par
espace rougirait. Une limite ajoutée à la grille sans classement rend le test rouge.

- [ ] L'écrire, le voir rouge sur un comptage remis par espace, vert sinon.

### Tâche A8 : contrôles, relecture, déploiement de A

- [ ] La file de contrôles sur l'arbre fusionné ; le banc ; une relecture indépendante de la livraison A.
- [ ] Push en plomberie, CI lue job par job, `deploy-scaleway.yml -f migration=aucune`, approbation de Julien.
- [ ] La sonde de production : chaque comptage par le vrai code contre l'ancien comptage par espace, pour tous les espaces.

---

## Livraison B : les gardes du premier compte

### Tâche B1 : le code public du numéro gelé

**Produit.** `number_frozen` (409) dans `STATUT_PAR_CODE` et le registre OpenAPI ; `CODE_DU_BLOCAGE: Record<MotifBlocage,
CodeApi>` à côté de `MESSAGE_DU_BLOCAGE`, lu par les trois traductions ; `lancerEnvoiPublic` pré-refuse le gel comme le
délié et le suspendu (`numerosGeles`, requis). Le contrat du SDK régénéré. La console (exemples, gestes, pages
développeurs, doc générée) part dans un second push, après le déploiement de l'API.

- [ ] `tests/v1-messages.test.ts`, `tests/v1-sends.test.ts`, `tests/v1-erreurs-code.test.ts`, `tests/api-erreurs.test.ts` :
      les cas du gel, sur le modèle de ceux de la suspension.
- [ ] Les voir échouer, écrire, câbler, `npm run sdk:contrat`, les voir passer avec `tests/sdk-contrat.test.ts`.

### Tâche B2 : les accès tenus par le compte

**Produit.** Les gardes de `membre_agence` doublées pour `membre_du_compte` : nom, rôle, désactiver, supprimer, lien
d'invitation, second facteur (`ailleurs` n'en fait plus « d'autres espaces »), le oui préparé par l'IA. Inviter depuis
un espace ajouté est refusé. Le refus HTTP dit : « Ce compte se gère depuis l'espace de votre premier numéro. »

- [ ] `tests/http-users.test.ts`, `tests/http-users-mfa.test.ts`, `tests/mcp-equipe.test.ts`, et un bloc de
      `comptes-membres` au banc, sur le modèle des cas des agences.

### Tâche B3 : une fois par compte

**Produit.** L'essai ne démarre pas dans un espace ajouté, et « a déjà eu un abonnement » se lit sur le compte ; le
crédit offert ne s'ouvre pas pour un espace ajouté (`SANS_AGENCE_SQL` étendu) ; les achats de formule, de numéro fourni
et de ligne de crédit se refusent depuis un espace ajouté (une étape de route et les outils qui vendent), le crédit de
l'IA et celui des messages restent permis ; `numeroInclus` ne vaut que pour le principal.

- [ ] `tests/agences-achats.test.ts` étendu (ou son jumeau `tests/comptes-achats.test.ts`), `tests/essai-*.test.ts`,
      le banc pour l'essai et le crédit offert.

### Tâche B4 : la conservation, et les restes

**Produit.** `src/inbox/retention.ts` lit la date de descente sur le principal ; `REFUS_NORMAUX` porte le message du
numéro gelé ; la liste de motifs de `liberation.pg.ts` aussi ; le chat du site d'un espace gelé ne répond pas à un
visiteur inconnu ; `alignerSiCompte` verrouille la ligne de l'espace avant de regarder.

- [ ] Banc : un espace ajouté ancien garde ses 30 jours de grâce quand son principal redescend.
- [ ] `tests/csm-suivi.test.ts` ; un cas de `tests/chat-site-*.test.ts`.

### Tâche B5 : contrôles, relecture, déploiement de B

- [ ] File de contrôles, banc, relecture indépendante ; push de l'API, CI, déploiement `migration=aucune` ; puis le
      push de la console (`npm run doc:md`), sa CI.

---

## Livraison C : le geste de `/ops`

### Tâche C1 : rattacher et détacher, en base

**Produit.** `src/comptes/gestion.pg.ts` : `apercu(principalId, espaceId)` (les refus, et ce que le compte dépasserait :
numéros gelés, personnes, contacts), `rattacher(principalId, espaceId, par)` et `detacher(espaceId, par)`, chacun dans
une transaction qui verrouille les deux lignes `tenants` dans l'ordre de leurs identifiants, aligne l'équipe et rend un
verdict typé. Refus : abonnement vivant (`ABONNE`, exporté), essai en cours, agence ou client d'agence (`EN_AGENCE`),
espace déjà ajouté ou déjà principal, principal lui-même ajouté. Détacher désactive les accès tenus ; la suppression
d'un principal aussi. `PgAgencesStore.regler` et `devenirAgence` refusent un espace d'un compte.

- [ ] `tests/integration/comptes-gestion.integration.test.ts` : point 6, cas par cas ; point 5 à deux connexions ;
      détacher, puis rattacher de nouveau ; un principal supprimé.
- [ ] Les voir échouer, écrire, les voir passer (le cas à deux connexions se lit sur le job `integration`).

### Tâche C2 : les routes

**Produit.** `src/http/ops-comptes.ts`, classe `session-ops` : `GET /ops/comptes/:tenantId` (le compte d'un espace),
`GET /ops/comptes/:tenantId/rattachement?espace=` (l'aperçu), `PUT /ops/comptes/:tenantId/espaces/:espaceId` et
`DELETE` (note obligatoire, `auteurOps`, `tracer('ops.compte_rattache' | 'ops.compte_detache')`, offre invalidée pour
le compte). Les deux actions au catalogue du journal.

- [ ] `tests/ops-comptes.test.ts` sur le modèle de `tests/ops-agences.test.ts` ; `tests/parite/hors-espace.ts`,
      `scripts/auto-attaque.mts`, `tests/scope-tenant.test.ts`, `tests/journal-libelles.test.ts`.

### Tâche C3 : l'écran, après son image

- [ ] Montrer à Julien l'écran en image (un onglet « Comptes » de `/ops` : choisir le compte, choisir l'espace, lire
      l'aperçu, écrire la note, confirmer ; la liste des numéros d'un compte et « Détacher »). Attendre son accord.
- [ ] `web/components/OpsComptes.tsx`, l'onglet, `web/lib/api/`, `web/e2e/ops-comptes.spec.ts` ; l'écran tolère une
      API qui n'a pas encore la route.

### Tâche C4 : contrôles, relecture, déploiement, essai réel

- [ ] File de contrôles, banc, relecture indépendante ; l'API d'abord (CI, déploiement), puis l'écran.
- [ ] `documentation.md` (« Le compte » : les limites, le geste), `DEPLOY.md` si un geste d'exploitation le demande,
      le journal, `wip.md`, `todo.md` vidé de ce que le lot ferme.
- [ ] L'essai réel décrit plus haut, avec Julien ; son résultat dans `docs/prive/ESSAIS-REELS.md`.
