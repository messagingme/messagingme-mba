# Le Solo, lot 1 : le serveur (plan)

> **Pour l'exécutant :** superpowers:executing-plans, tâche par tâche. Les étapes se cochent (`- [ ]`). Plan court et sans
> code : les tâches, les interfaces, les tests attendus, l'ordre de déploiement.

**But :** une cinquième offre, `solo`, payée par Stripe, que Claude sait vendre, faire monter au Pro et faire descendre du
Pro ; les refus qui la proposent ; la conservation, les membres et le numéro fourni qui la connaissent. Rien ne la montre
tant que ses deux prix Stripe ne sont pas posés. La console (lot 2) et la vente publique (lot 3) viennent après.

**Architecture :** la grille gagne `DROITS.solo` dans `src/offres/offres.ts`. `abonnements_offre` apprend QUELLE formule est
payée (colonne `formule`, lue sur le prix Stripe à chaque événement) et `offre_de_l_espace` rend `solo` pour un abonnement
vivant à cette formule. Un Solo et un Pro sont le même abonnement Stripe à deux prix différents : monter ou descendre
change le prix, jamais l'abonnement.

**Pile :** TypeScript, Fastify, Postgres, Stripe, vitest (unitaires et intégration en CI).

**Spec :** [2026-12-16-offre-solo-design.md](../specs/2026-12-16-offre-solo-design.md).

## Découpage en 1a et 1b (2026-12-16, à l'exécution)

Le relevé du code a montré que monter et descendre entre Solo et Pro font tous deux basculer le numéro fourni (arrêter
l'abonnement payé à part, ou le recréer), la partie la plus délicate du lot. Le lot se livre donc en deux, sans fenêtre
visible puisque rien ne vend le Solo avant le lot 3 :

- **1a (livré d'abord)** : A1 (migration 0360, `formule`), A2 (grille, ordre des offres, prix), A4 (conservation), A5
  (payer le Solo depuis la Free, sa fin, le webhook qui n'arrête ni ne recrée jamais le numéro d'un Solo), A8 (refus), la
  vue de l'offre (le Solo dans la grille et son prix, seulement en vente). Le Solo reste invisible : prix vides, aucun
  outil ni écran ne le propose.
- **1b** : A6 (montée), A7 (descente, numéro fourni compris), A9 (`subscribe_pro` avec `formule`, `get_plan`, doc du
  MCP), A10 (routes de la console), et les textes propres au Solo : alertes de limites (muettes pour lui en 1a) et e-mail
  de paiement refusé (muet hors Pro). Un Solo qui demande le Pro, ou l'inverse, reçoit en 1a un 409 `changement_de_formule`.
- **Décision du 2026-12-16, à l'exécution du 1b** : la descente ne passe PAS par un calendrier d'abonnement Stripe (il
  entre en conflit avec la résiliation en fin de période du portail, ruling du lot 6 B1) ; Julien a choisi « résilier, puis
  Solo automatique » : la descente pose la résiliation du Pro et la marque `descente_solo` (0361), et le webhook de la fin
  du Pro crée le Solo sur sa carte (`src/stripe/descente-solo.ts`), après le numéro fourni repassé en numéro seul. Effet :
  l'historique garde sa grâce de 30 jours. Les e-mails propres au Solo (paiement refusé, alertes de limites, six modèles en
  deux langues) passent au lot 2, avant toute vente.

## Méthode de livraison

**Implémenteur unique (Claude, en direct), une relecture indépendante à la fin du lot, puis Julien relit le diff des
chemins de paiement (A5 à A7)**, parce que le lot touche ce que la production emprunte à chaque requête (le calcul de
l'offre, donc les droits de chaque espace), un montant facturé, une migration, et des invariants invisibles (la branche
`else` de la conservation qui donnerait au Solo la durée du Business, le prix qui décide de la formule). Les critères ne
sont pas tous testables par un test : un prorata Stripe se lit sur une vraie facture. Ce n'est ni un écran (pas de
feature-loop) ni un balayage mécanique (pas de workflow).

**Essai réel qui clôt le lot**, en production, sur un espace de test en Free, une fois les deux prix Solo posés par
Julien : par Claude, `subscribe_pro` avec `formule: solo` ouvre un paiement à 15 € HT, payé avec une vraie carte ;
`get_plan` dit Solo, 250 contacts, sans badge ; la console s'ouvre (même avant le lot 2, les écrans du Pro répondent) ;
`subscribe_pro` avec `formule: pro` fait monter au Pro, et la facture de prorata se relit chez Stripe ; puis la descente
en Solo se programme et se relit sur l'abonnement (calendrier à deux phases) ; enfin l'abonnement est résilié et remboursé.

## Contraintes globales

- Valeurs du Solo : 15 € HT par mois, 150 € HT par an, sans essai ; fonctions `FONCTIONS_PRO` ; limites de `base` sauf
  `contacts: 250`, `commissionPct: 50`, `badge: false`, `stockageOctets: 25 * MO`.
- Ni siège, ni pack de contacts, ni option « Ligne de crédit » en Solo (décision du 2026-12-16 : la Ligne de crédit reste
  au Pro et au Business ; les cinq conditions `pro ou business` de `src/credit-whatsapp/` et `src/http/credit-whatsapp.ts`
  ne changent pas).
- « Le plus ancien laisse sa place » et l'effacement des inactifs restent au Business et à l'Entreprise.
- Le numéro d'une migration se lit (`npm run migrations`) au moment de l'écrire, dans une copie à jour d'origin.
- Ni cadratin ni demi-cadratin ; « Free », « formule Pro », « formule Solo » sans article.
- `src/index.ts` et `src/server.ts` sont des fichiers de câblage partagés : annonce aux sessions voisines, commit en
  plomberie.

## Points à surveiller en relecture

1. **La conservation du Solo** : `dureeConservationSql` range toute offre inconnue dans la branche `else` du Business
   (90 jours). Le Solo doit avoir sa branche, sa durée (30) et sa descente. Test qui échoue sans la branche.
2. **La formule lue sur le prix** : un prix inconnu ne change rien et se journalise ; un abonnement dont le prix passe du
   Solo au Pro (portail compris) devient Pro au webhook suivant. Tests avec les quatre prix et un cinquième inconnu.
3. **Un second abonnement** : un Solo qui demande le Pro ne reçoit jamais un second paiement Checkout, il change de prix.
   L'index unique `abonnements_offre_un_vivant_par_espace` reste la garde de dernier recours.
4. **Les « pro » qui voulaient dire « formule payée »** : chaque `offre === 'pro'` du serveur est classé (payée, donc
   Solo compris ; ou propre au Pro). La liste relevée le 2026-12-16 est en A3 ; la relecture cherche celui qui manque.
5. **Le numéro fourni d'un Pro qui descend en Solo** : sa fin se déclenche à la bascule, sinon nous le payons.

---

### Tâche A1 : la migration

**Fichiers :** `db/migrations/<numéro lu>_offre_solo.sql` (créé), `tests/integration/offres.integration.test.ts`.

- [ ] `abonnements_offre.formule text not null default 'pro'`, CHECK nommé `abonnements_offre_formule_chk`
  (`formule in ('pro', 'solo')`), `set local lock_timeout = '5s'`.
- [ ] `offre_de_l_espace` réécrite : `entreprise`, `business`, puis l'abonnement vivant (`solo` si sa formule l'est,
  `pro` sinon), puis `base`.
- [ ] Relever en base les colonnes qui stockent un nom d'offre sous un CHECK (aucune trouvée dans `db/migrations` le
  2026-12-16 : le dire dans le commit, ou élargir ici).
- [ ] Test d'intégration : un abonnement vivant `solo` rend `solo`, un `pro` rend `pro`, un fini rend `base` ; un
  Business l'emporte sur un Solo vivant.
- [ ] Déploiement `migration=avant` : l'ancien code ignore la colonne et n'écrit jamais `formule`, le défaut le couvre.

### Tâche A2 : la grille

**Fichiers :** `src/offres/offres.ts`, `src/offres/offre.pg.ts`, `src/offres/offre-des-outils.ts`, `src/offres/vue.ts`,
`src/offres/refus.ts` (noms et ordre), `src/ops/activation.pg.ts`, `src/csm/consigne.ts`, `tests/offres.test.ts`.

- [ ] `Offre` gagne `'solo'` ; `estOffre`, `DROITS.solo`, `PRIX_SOLO_HT_CENTIMES = { mois: 1500, an: 15000 }`.
- [ ] Chaque liste ordonnée des offres place `solo` entre `base` et `pro` (`ORDRE` de `offre-des-outils.ts` et de
  `refus.ts`, `OFFRES` de `offre.pg.ts` et `activation.pg.ts`, `vue.ts`), avec son nom (« Solo », en français et en
  anglais). `OFFRES_NUMERO_INCLUS`, `OFFRES_RCS` et `OFFRES_CONTACTS_INACTIFS` se dérivent seules : test qu'elles
  excluent le Solo.
- [ ] `tests/offres.test.ts` tient `DROITS.solo` égal à la grille de la spec, case par case.
- [ ] `/ops` ne pose pas le Solo (hors périmètre) : il l'affiche seulement.

### Tâche A3 : les « pro » qui veulent dire « formule payée »

**Fichiers relevés le 2026-12-16 :** `src/offres/formule-payee.ts` (statut, retard, fin prévue : Solo compris),
`src/offres/membres.ts` et `src/user/store.pg.ts` (tout membre administrateur : Solo compris, sans effet à un seul
utilisateur mais sans rôle d'agent qui traîne), `src/offres/offres.ts` `droitsDe` (sièges et packs : Pro seulement,
inchangé), `src/offres/numero-inclus.ts` (essai : Pro seulement), `src/emails-produit/alertes.ts` (famille des alertes de
contacts du Solo : celle de la Free, avec la phrase qui propose le Pro), `src/index.ts` lignes 1458 et 1520,
`src/mise-en-ligne/envois.ts` (`promotion_admin`), `src/auth/inscription-lien.ts` (inchangé au lot 1 : le lien
d'inscription « Pro » reste Pro).

- [ ] Classer chacun, en changer ce qui doit l'être, un test par changement qui échoue sans lui.
- [ ] `git grep "'pro'" -- src` relu en entier une dernière fois : tout résultat restant est propre au Pro, ou à classer.

### Tâche A4 : la conservation

**Fichiers :** `src/inbox/retention.ts`, `src/inbox/store.pg.ts`, `src/stats/store.pg.ts` (paramètres),
`tests/inbox-retention.test.ts` (ou le test existant de `dureeConservationSql`).

- [ ] `dureeConservationSql` : une branche `solo` (sa durée passée depuis la grille), `CONSERVATION_DE_GRILLE` le compte.
- [ ] `descenteDepuisSql('solo')` : la sortie de l'Entreprise ou du Business, **jamais la fin d'un Pro** (décision : un
  Pro qui descend en Solo est purgé au-delà de 30 jours à la purge suivante, sans grâce).
- [ ] Tests : un Solo garde 30 jours ; un Pro descendu en Solo hier perd ses conversations de 45 jours ; un Solo qui
  repasse en Free garde la grâce de 30 jours (comportement de la Free, inchangé).

### Tâche A5 : payer le Solo

**Fichiers :** `src/config.ts`, `src/stripe/pro.ts` (l'ouverture d'une formule), `src/stripe/traitement-abonnements.ts`,
`src/stripe/abonnements.pg.ts`, `src/stripe/client.ts`, `src/index.ts` (dépendances), `.env.example`.

- [ ] `STRIPE_PRIX_SOLO_MOIS` et `STRIPE_PRIX_SOLO_AN`, ensemble ou aucun (garde de la configuration, comme le Pro).
- [ ] `ouvrirPro` devient l'ouverture d'une formule (`'pro' | 'solo'`) : prix relu chez Stripe et recoupé avec
  `PRIX_SOLO_HT_CENTIMES`, sans essai pour le Solo, mêmes refus que le Pro (Entreprise, Business, filière `application`).
  Solo pas en vente (prix vides) : le même 503 que le Pro.
- [ ] Le webhook lit la formule ET la périodicité sur le prix de l'abonnement, contre les quatre prix configurés, à
  chaque événement ; prix inconnu : journalisé, rien d'écrit. `metadata.produit` reste `'pro'` (le marqueur de
  l'abonnement d'offre, pas de la formule).
- [ ] Achat d'un siège ou d'un pack refusé à un Solo (409, la phrase propose le Pro).
- [ ] Tests unitaires : Checkout du Solo au bon prix et sans essai ; prix Stripe qui ne recoupe pas la grille : rien de
  créé ; webhook aux quatre prix et à un inconnu.

### Tâche A6 : monter du Solo au Pro, tout de suite

**Fichiers :** `src/stripe/client.ts`, `src/stripe/gestion-pro.ts`, `src/stripe/pro.ts`.

- [ ] `changerLigneAbonnement` apprend à changer le PRIX d'une ligne existante (`items[0][id]` et `items[0][price]`),
  facturé sur-le-champ (`always_invoice`, `pending_if_incomplete`) : appliqué seulement si la facture est payée, sinon
  l'adresse de la facture est rendue.
- [ ] L'ouverture de la formule Pro sur un Solo vivant change le prix (même périodicité) au lieu d'ouvrir un Checkout,
  sans essai ; la formule devient `pro` au webhook. Une descente programmée (A7) est annulée d'abord.
- [ ] Tests : Solo mensuel vers Pro mensuel, Solo annuel vers Pro annuel, facture en attente rendue telle quelle,
  idempotence d'un double appel.

### Tâche A7 : descendre du Pro au Solo, à l'échéance

**Fichiers :** `src/stripe/client.ts` (calendrier d'abonnement), `src/stripe/gestion-pro.ts`,
`src/stripe/traitement-abonnements.ts`, `src/numero/liberation.pg.ts`.

- [ ] Programmer la descente : un calendrier Stripe à deux phases (Pro jusqu'à `periode_fin`, puis Solo à la même
  périodicité, sièges et packs à zéro, sans prorata), refusé pendant un essai du Pro ou une résiliation programmée ;
  annulable jusqu'à l'échéance. La vue de l'offre dit la descente programmée et sa date.
- [ ] À la bascule, le webhook relit le prix (formule `solo`) et les lignes (sièges et packs à zéro).
- [ ] Le numéro fourni : relever ce qui déclenche aujourd'hui sa fin quand un Pro finit, et le déclencher aussi à
  cette bascule (le Solo ne le couvre pas). Test : un Pro avec numéro fourni qui descend en Solo lance la fin du numéro.
- [ ] Membres et contacts au-delà des limites : rien à écrire, les règles de descente lisent l'offre. Tests : un Pro à
  trois membres descendu en Solo garde l'administrateur le plus ancien ; 400 contacts refusent la création.

### Tâche A8 : les refus

**Fichiers :** `src/offres/refus.ts`, `tests/offres-refus.test.ts` (ou le test existant des phrases).

- [ ] Une fonction de la console fermée en Free propose le Solo, avec son prix, quand il est en vente ; le Pro sinon.
- [ ] `offreQuiLeve` parcourt l'ordre des offres Solo compris : contacts de la Free et médiathèque proposent le Solo ;
  utilisateurs, modèles du mois, widgets, automations proposent le Pro.
- [ ] Un Solo qui bute sur une limite se voit proposer le Pro, jamais un siège ni un pack.
- [ ] Tests : chaque phrase, avec et sans le Solo en vente.

### Tâche A9 : Claude

**Fichiers :** `src/mcp/outils-offre.ts`, `src/mcp/vente.ts`, la doc générée du MCP, `tests/mcp-*.test.ts` concernés.

- [ ] `subscribe_pro` reçoit `formule` (`pro` par défaut, ou `solo`) : depuis la Free, un paiement ; depuis un Solo vers
  `pro`, la montée (A6) ; depuis un Pro vers `solo`, la descente programmée (A7). Description en anglais, comme les
  autres outils.
- [ ] `get_plan` : la grille avec le Solo, la descente programmée, les prix du Solo quand il est en vente.
- [ ] `npm run doc:md` et `npm run vitrine:cas` (description d'outil changée, mémoire `catalogue-mcp-doc-md`). Pas de
  publication du plugin dans ce lot : la FAQ part au lot 3.

### Tâche A10 : les routes que la console appellera

**Fichiers :** le module de routes de l'offre (relevé à l'exécution), `scripts/auto-attaque.mts` si besoin.

- [ ] Ouvrir le Solo, monter au Pro, programmer et annuler la descente : sur les routes existantes de l'offre, par un
  champ `formule`, plutôt que par des adresses neuves. Garde d'administrateur et plafond des opérations coûteuses comme
  le Pro.
- [ ] `npm run auto-attaque` vert en local.

## Avant le push, puis le déploiement

- [ ] `npm run typecheck`, `npm test`, `npm run lint`, `npm run auto-attaque` ; les tests d'intégration au banc PGlite.
- [ ] Relecture indépendante du lot ; rouges corrigés, chaque correctif avec son test vérifié dans les deux sens.
- [ ] Julien relit le diff de A5 à A7.
- [ ] Push, verdict de la CI lu job par job (`gh run view <id> --json jobs`).
- [ ] `gh workflow run deploy-scaleway.yml --ref main -f migration=avant`, quand Julien peut approuver ; relecture en
  base de la colonne, du CHECK sous son nom et de `offre_de_l_espace` ; sonde en lecture seule : aucun espace n'a changé
  d'offre (même répartition qu'avant).
- [ ] Julien crée les deux prix Solo chez Stripe (production) et pose les deux variables dans le conteneur ET le
  `.env.prod` de la machine (un PATCH du conteneur remplace toutes ses variables).
- [ ] L'essai réel ci-dessus, noté dans `docs/prive/ESSAIS-REELS.md`.
