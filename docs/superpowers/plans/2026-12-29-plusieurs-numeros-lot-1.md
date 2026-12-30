# Plusieurs numéros, lot 1 : le compte en base et le gel (plan)

> **Pour l'exécutant :** superpowers:executing-plans, tâche par tâche. Les étapes se cochent (`- [ ]`). Plan court et sans
> code : les tâches, les interfaces, les tests attendus, l'ordre de déploiement.

**But :** poser en base ce qu'est un compte (un espace principal et les espaces qu'on lui ajoute), faire hériter la
formule, tenir l'équipe du compte dans ses espaces, et rendre vrai ce que vaut un numéro gelé. Aucune route ne crée
encore de compte : rien ne change pour un client.

**Architecture :** `tenants.compte_id` désigne l'espace principal d'un espace ajouté. `offre_de_l_espace` rend l'offre
du principal. Un dossier `src/comptes/` porte la seule définition du compte (SQL et TypeScript), son équipe et son gel.
Le gel ne s'écrit nulle part : il se calcule du rang de l'espace dans son compte et de la limite `numeros` de la formule.

**Pile :** TypeScript, Fastify, Postgres, vitest (unitaires, et intégration en CI).

**Spec :** [2026-12-29-plusieurs-numeros-design.md](../specs/2026-12-29-plusieurs-numeros-design.md).

## Les six lots, et ce que celui-ci laisse au suivant

1. **Le compte en base et le gel** (ce plan). 2. Les limites du compte, et le geste de `/ops`. 3. L'IA. 4. L'application.
5. La console et les textes. 6. Ce qui est livré avec, puis l'essai réel.

Le geste de `/ops` part avec le lot 2 : aucun compte à plusieurs numéros ne doit exister en production avant que ses
limites soient celles du compte. Le lot 2 porte aussi, avant ce premier compte : l'achat tenté depuis un espace ajouté,
l'essai et le crédit offert une seule fois par compte, les règles de membres (place et gel) d'un accès tenu par le compte.
La console d'un numéro gelé ne se ferme qu'au lot 5 : d'ici là, seuls ses envois, l'API et l'IA sont fermés.

## Méthode de livraison

**Implémenteur unique (Claude, en direct), tâche par tâche, une relecture indépendante à la fin du lot, puis Julien relit
le diff de la migration et de la garde d'envoi**, parce que le lot touche ce que la production emprunte à chaque requête
(le calcul de l'offre de chaque espace, la fabrique par où part tout message, la réception des entrants), une migration,
et des invariants invisibles : la fonction SQL appelée depuis une trentaine de fichiers, l'ordre des gardes d'un numéro,
la séparation entre espaces. Ce n'est ni un écran (pas de feature-loop) ni un balayage mécanique (pas de workflow).

**Essai réel qui clôt le lot**, en production, puisque rien n'est visible : l'offre de chaque espace relue par une sonde
en lecture seule AVANT la migration et APRÈS le déploiement, identique ligne à ligne ; puis un message envoyé et un
message reçu sur l'espace de test, par le vrai code. L'essai à plusieurs numéros clôt le lot 3.

## Contraintes globales

- Numéros couverts : Free 1, Solo 2, Pro 4, Business 10, Entreprise sans limite sauf réglage (`entreprise_numeros`).
- Gelé = espace ajouté dont le rang (0 pour le principal, puis l'ordre d'ajout) atteint la limite `numeros`. Jamais le
  principal, jamais en Business ni en Entreprise, jamais quand l'offre est illisible.
- Un espace seul ne change en rien, et ne paie aucune requête de plus sur un chemin chaud.
- Un refus de limite passe par `phraseLimite` : il ne nomme que la formule qui la lève et son adresse.
- Le numéro de la migration se lit (`npm run migrations`) au moment de l'écrire. Elle part SEULE, avant tout code, en
  `migration=avant`, avec `set local lock_timeout = '5s'`.
- `src/index.ts`, `src/worker.ts` et `src/socle.ts` sont des câblages partagés : annonce aux sessions voisines, commit
  en plomberie.
- Les tests d'intégration ne tournent jamais en local : banc PGlite avant le push, job `integration` lu après.
- Avant chaque push : `npm run typecheck`, `npm run lint`, `npm test`, `npm run auto-attaque`.
- Ni cadratin ni demi-cadratin. Devant un client : « Free », « formule Pro », « votre IA ». Aucun client nommé.

## Points à surveiller en relecture

1. **Un espace seul** : son offre et ses droits sont identiques avant et après, dans chaque formule (abonnement Solo,
   abonnement Pro, essai, Business, Entreprise, client d'agence). Test d'intégration par cas, tâche 1.
2. **Un seul étage, sans boucle** : un espace ajouté dont le principal est lui-même ajouté (donnée fautive posée par le
   test) rend l'offre de son parent direct et la fonction ne boucle pas. Tâche 1.
3. **Le principal supprimé** : ses espaces ajoutés redeviennent des espaces seuls en Free, sans erreur. Tâche 1.
4. **L'offre illisible** : le cache rend alors « tout ouvert » ; rien ne doit être gelé pendant une panne. Tâche 4.
5. **L'ordre des gardes d'un numéro** : délié, puis suspendu, puis gelé. Au dégel, la pause `numero_gele` se lève sans regarder
   les autres blocages (décision prise à l'exécution) : si le numéro est aussi délié ou suspendu, le run suivant bute sur sa
   garde avant tout destinataire et repose la pause qui dit vrai. Tâche 5.
6. **Ce que reçoit un numéro gelé** : un contact connu est enregistré, un inconnu n'entre pas et ne déclenche pas
   l'alerte « espace plein », le STOP d'un inconnu est enregistré quand même. Tâche 7.
7. **Deux espaces ajoutés au même instant** : le rang se départage par l'identifiant, toujours dans le même ordre. Tâche 4.

## Fichiers

Créés : `db/migrations/<numéro>_comptes.sql`, `src/comptes/sql.ts`, `src/comptes/store.pg.ts`,
`src/comptes/equipe.pg.ts`, `src/comptes/gel.ts`, et leurs tests (`tests/comptes-gel.test.ts`,
`tests/integration/comptes-offre.integration.test.ts`, `comptes-equipe`, `comptes-rang`).
Modifiés : `src/offres/offres.ts`, `offre.pg.ts`, `cache.ts`, `refus.ts`, `membres.ts` ; `src/user/store.pg.ts` ;
`src/meta/numero-delie.ts`, `factory.ts` ; `src/campaign/pause.ts`, `engine.ts` ; `src/account/numero-delie.pg.ts` ;
`src/auth/api-key.ts` ; `src/webhooks/espace-plein.ts`, `src/crm/contact-store.pg.ts` ; les câblages.

---

### Tâche 1 : la migration, poussée seule

**Contenu décidé.**
- `tenants.compte_id uuid references tenants(id) on delete set null`, contrainte `tenants_compte_pas_soi_chk`
  (`compte_id <> id`) ; `tenants.compte_ajoute_le timestamptz` ; index partiel `tenants_compte_idx` sur
  `(compte_id, compte_ajoute_le, id) where compte_id is not null`.
- `tenants.entreprise_numeros integer`, positif ou nul (`null` = sans limite).
- `users.membre_du_compte boolean not null default false` : l'accès qu'un membre du compte tient dans un espace ajouté.
- `campaigns_pause_reason_check` gagne `numero_gele` (la contrainte se relit en base avant d'être remplacée).
- `compte_de_l_espace(espace uuid) returns uuid`, stable : le principal d'un espace ajouté, sinon l'espace lui-même.
- `offre_propre_de_l_espace(espace uuid) returns text` : le corps actuel de `offre_de_l_espace`, recopié tel quel de
  sa dernière définition. `offre_de_l_espace(espace)` devient l'offre propre de `compte_de_l_espace(espace)`, en un
  seul saut, sans récursion. Même signature : l'ancien code survit, la migration part donc avant.

- [ ] Écrire `tests/integration/comptes-offre.integration.test.ts` : points 1 à 3 de la relecture ; un espace ajouté
      rend l'offre de son principal dans chaque formule ; un espace inconnu rend `base` ; `compte_de_l_espace`.
- [ ] Le jouer au banc PGlite : il échoue sur la colonne absente.
- [ ] Écrire la migration ; le banc passe, `tests/migration-directives.test.ts` aussi.
- [ ] Pousser la migration et son test seuls ; lire le job `integration`.
- [ ] Relever par une sonde l'offre de chaque espace de production (l'avant de l'essai réel).
- [ ] Déployer en `migration=avant` (approbation de Julien) ; relire en base : colonnes, défauts, `confdeltype` de la
      clé, prédicat de l'index, les trois fonctions (`pg_get_functiondef`), la contrainte des pauses ; rejouer la sonde.

### Tâche 2 : la grille et l'offre héritée

**Produit.**
- `Limites.numeros: number | null` (1, 2, 4, 10, `null`) ; `SurchargeEntreprise.numeros?: number | null`, appliquée par
  `droitsDe` en Entreprise.
- `NomLimite` gagne `'numeros'` ; son libellé : « 1 numéro WhatsApp », « 2 numéros WhatsApp ».
- `OffreEspace.compte: { principalId: string; ajoute: boolean } | null` (`null` : offre illisible).
- `PgOffresStore.offreDe` lit sur le principal tout ce qui fait l'offre (formule, utilisateurs et contacts achetés,
  réglages de Business et d'Entreprise, conservation, date de création) ; les lectures d'agence ne bougent pas.
- Le cache garde sa clé par espace : l'offre d'un espace ajouté suit celle du principal en 30 secondes au plus.

- [ ] Tests unitaires (`tests/offres.test.ts`) : les cinq valeurs ; `droitsDe('entreprise', { numeros: 6 })` rend 6 ;
      `phraseLimite('numeros', 1)` nomme le Solo et l'adresse de l'offre, `(…, 2)` le Pro, `(…, 4)` le Business.
- [ ] Test d'intégration : l'espace ajouté d'un Pro à deux utilisateurs et un pack de contacts en plus a ses limites
      (5 utilisateurs, 2 000 contacts) et `compte = { principalId, ajoute: true }` ; un espace seul a
      `{ principalId: lui-même, ajoute: false }` ; le client d'une agence ne change pas.
- [ ] Les voir échouer, écrire, les voir passer ; suivre les miroirs de la grille que tiennent les tests de parité.

### Tâche 3 : l'équipe du compte

**Produit** (`src/comptes/sql.ts`, `src/comptes/equipe.pg.ts`).
- `COMPTE_DE_SQL(espace: string): string` et `ESPACES_DU_COMPTE_SQL(principal: string): string` : les deux seuls
  fragments qui disent le compte, importés partout (lot 2 compris).
- `alignerEquipeDuCompte(client: Pick<PoolClient, 'query'>, principalId: string): Promise<void>` et
  `alignerSiCompte(client, tenantId: string): Promise<void>`, sur le modèle de `alignerMembres` : la ligne du principal
  verrouillée d'abord ; chaque membre actif et accepté du principal a son accès dans chaque espace ajouté, même
  identité, même rôle, `membre_du_compte` vrai ; on ajoute, on réactive, on désactive, on ne supprime jamais ; un compte
  que la personne avait déjà dans l'espace ajouté reste le sien, intact.
- Appelée là où `alignerSiAgence` l'est (`src/user/store.pg.ts`), et au changement de rôle.
- `OCCUPE_UNE_PLACE_SQL` exclut `membre_du_compte`.

- [ ] Test d'intégration `comptes-equipe` : membre ajouté, désactivé, réactivé, rôle changé, compte propre intact,
      second appel sans effet, l'accès tenu par le compte ne prend aucune place dans `usage().membres`.
- [ ] Le voir échouer au banc, écrire, le voir passer.

### Tâche 4 : « ce numéro est-il gelé ? »

**Produit** (`src/comptes/store.pg.ts`, `src/comptes/gel.ts`).
- `PgComptesStore.rang(tenantId: string): Promise<number>` : 0 pour un principal, un espace seul ou inconnu ; sinon
  sa place parmi les espaces ajoutés, par `(compte_ajoute_le, id)`, à partir de 1.
- `interface GelNumeros { horsOffre(tenantId: string): Promise<{ limite: 'numeros'; max: number; offre: Offre } | null> }`
  et `creerGelNumeros(d: { offres: SourceOffres; rang(tenantId: string): Promise<number> }): GelNumeros`. Le rang n'est
  lu que si `offre.compte?.ajoute` est vrai.

- [ ] `tests/comptes-gel.test.ts`, table de vérité : espace seul, jamais gelé et `rang` jamais appelé ; rang 1 en Solo,
      libre ; rang 2 en Solo, gelé (`max` 2) ; rang 1 en Free, gelé (`max` 1) ; Business et Entreprise, jamais ;
      limite `null`, jamais ; `compte` nul (offre illisible), jamais.
- [ ] Test d'intégration `comptes-rang` : l'ordre, et le point 7 de la relecture.
- [ ] Les voir échouer, écrire, les voir passer.

### Tâche 5 : rien ne part d'un numéro gelé

**Produit.**
- `MotifBlocage` gagne `'numero_gele'` ; `NumeroGeleError extends NumeroBloqueError` ; `MESSAGE_NUMERO_GELE`
  (validé par Julien le 2026-12-30, comme le message de la pause : « Ce numéro n'est plus couvert par votre formule : rien ne part de ce numéro
  tant qu'elle ne le couvre pas. »).
- `MetaClientFactoryOpts.numerosGeles: { estGele(phoneNumberId: string): Promise<boolean> }`, **requise** comme ses
  voisines, lue dans `verifierNumero` après le délié et le suspendu. Elle se fabrique par
  `creerNumerosGeles(d: { espaceDuNumero(phoneNumberId: string): Promise<string | null>; gel: GelNumeros })` : elle
  trouve l'espace du numéro puis pose la question à `GelNumeros`, pour qu'il n'y ait qu'une règle du gel. Cache court,
  comme « délié ».
- Une campagne arrêtée par ce refus passe en pause `numero_gele`, sans reprise datée ; un balayage la lève au dégel, à
  côté de celui des suspensions (`src/account/numero-delie.pg.ts`).

- [ ] `tests/meta-factory.test.ts` : gelé, rien n'est construit et `NumeroGeleError` ; l'ordre des trois gardes ; la
      fixture `jamaisGele` pour les autres cas.
- [ ] `tests/numero-suspendu.test.ts` : l'inventaire des chemins qui attrapent `NumeroBloqueError` passe avec le
      troisième motif (aucun ne teste une classe fille).
- [ ] Test d'intégration : la pause se lève au dégel, et pas si le numéro est aussi délié ou suspendu.
- [ ] Les voir échouer, écrire, câbler (`src/index.ts`, `src/worker.ts`, `src/socle.ts`), les voir passer.

### Tâche 6 : l'API et l'IA refusent un numéro gelé

**Produit.** `makeRequireApiKey` reçoit le `GelNumeros` : la clé ou le jeton d'un espace gelé reçoit le refus d'offre
(402, `corpsRefusLimite` d'une `LimiteOffreError(tenantId, 'numeros', max, { offre })`), sous la forme exacte du refus
d'un membre hors offre. Payer et déconnecter passent par le principal jusqu'aux lots 3 et 5.

- [ ] `tests/api-key-middleware.test.ts` : clé et jeton d'un espace gelé, 402 avec `limite: 'numeros'` ; espace libre,
      inchangé ; même traitement que le refus d'un membre pour un client d'OpenAI.
- [ ] Le voir échouer, écrire, câbler, le voir passer ; `npm run auto-attaque`.

### Tâche 7 : ce que reçoit un numéro gelé

**Produit.**
- `EspacesPleins.refuses` rend `{ waIds; limite; cause: 'plein' | 'gele' } | null`. Gelé : tout `wa_id` sans fiche
  active est refusé, « le plus ancien laisse sa place » ne joue pas, et `prevenir` n'est appelé que pour `'plein'`.
- La distribution des événements traite un espace gelé comme un espace suspendu (`espaceVerrouille` des câblages) :
  aucune ligne d'envoi n'est écrite, donc rien à rejouer au dégel.

- [ ] `tests/espace-plein.test.ts` : le point 6 de la relecture, cas par cas.
- [ ] `tests/evenements-distribution.test.ts` : espace gelé, aucune ligne, aucun job.
- [ ] Les voir échouer, écrire, câbler, les voir passer.

### Tâche 8 : la doc, la relecture, le déploiement

- [ ] `documentation.md` : « Le compte » (une seule définition, la formule héritée, le gel calculé, l'accès tenu par le
      compte) et `src/comptes/sql.ts` parmi les modules partagés. Rien dans `features.md` : rien n'est visible.
- [ ] Une relecture indépendante du lot entier ; un rouge = ce qui casse la production ; les jaunes dans `todo.md`.
- [ ] Lire la CI job par job ; `gh workflow run deploy-scaleway.yml --ref main -f migration=avant` (la 0397, le CHECK du motif
      de pause `numero_gele`, part avec le code de la tâche 5 : le test du dépôt impose leur parité à chaque commit) ;
      approbation de Julien ; sonde après déploiement, et relecture du CHECK en base.
- [ ] L'essai réel ; le récit de la migration et du lot au journal, dans le commit qui déploie ; `wip.md` à jour.
