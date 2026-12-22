# Pages devis dans `/ops` : le plan de construction

**But** : l'équipe remplit un formulaire dans `/ops`, et une page de proposition interactive naît sur
`app.messagingme.fr/devis/<nom>`, avec son devis Pennylane.

**Conception** : `docs/prive/2026-12-10-pages-devis-design.md` (non versionnée, approuvée le 2026-12-22). Elle se lit avec ce
plan, qui n'en répète pas les règles.

**Architecture** : un calcul partagé (`web/lib/partage/`) lu par l'API, la console et la page ; les pages en base, écrites par
`/ops` ; une page statique unique sur la vitrine, qui appelle l'API directement ; Pennylane appelé par l'API seule.

## Contraintes de tous les lots

- **Dépôt public** : aucun nom de prospect ni prix réel, ni dans le code, ni dans un test, ni dans un message de commit. Les
  tests emploient « Exemple & Fils » et des montants inventés.
- **Aucun montant ne vient d'une requête** : l'API recalcule. Prix en micro-euros entiers, la convention du dépôt ; chaque
  ligne du devis arrondie au centime.
- **Corps validés** par Zod en `safeParse`, clés inconnues refusées. Écritures en `session-ops`, signées par `auteurOps`.
- **L'API se déploie avant l'écran** qui appelle ses routes. Le numéro de migration se lit au moment de l'écrire.

## Ce qui a le plus de chances de mordre

Chaque ligne a son test, dans le lot indiqué.
1. **Quinze personnes d'une même réunion** ouvrent la page derrière la même adresse : toutes entrent (lot 2).
2. **Une entreprise qui s'écrit avec `&`, `<`, une apostrophe ou un accent** : l'adresse, le mot de passe et l'affichage
   tiennent (lots 2 et 4).
3. **Deux « Générer » en même temps**, ou une réponse de Pennylane perdue en route : un seul devis (lot 5).
4. **Un cas d'usage retiré dans `/ops`** alors que le prospect l'avait réglé : le reste de ses réglages est gardé (lots 1 et 5).
5. **Un volume mis à zéro** : un total juste, et un devis qui se crée (lots 1 et 5).

## Lot 1 : le calcul partagé

**Fichiers** : `web/lib/partage/proposition.ts`, `tests/proposition-calcul.test.ts`.

**Interface**, sans aucune dépendance :
- `ReglagesPage` (ce que règle `/ops`), `HypothesesPage` (ce que bouge le prospect), `ResultatPage` (les lignes du devis, les
  sous-totaux, le total, le détail). Chaque option et chaque cas d'usage porte un `id` stable : c'est lui qui relie un réglage
  du prospect à son objet. Un réglage pas encore rempli vaut `null`, jamais zéro.
- `calculer(reglages, touche)` : `touche` est ce que le prospect a touché, tel que tapé, jamais les hypothèses complètes
  qu'un calcul a rendues. `hypothesesDeDepart(reglages)`, `accorderHypotheses(reglages, inconnu)` (garde, borne, retire,
  complète), `ecartsAuDepart(reglages, hypotheses)` (ce qu'on range du prospect), `manquesAvantMiseEnLigne(reglages)`,
  `avecEntreprise(texte, nom)`, `moisPlus(mois, n)`, `BORNES`.
- Le volume d'un cas se range toujours par an. « Par an ou par mois » n'est qu'un affichage.

- [x] Tests d'abord : 3 mois font 13 semaines ; utilisateurs et heures de CSM partent des nombres inclus ; la dernière
      conversation incluse ne coûte rien, la suivante ouvre une tranche ; les jetons suivent les tranches ; les messages
      gratuits ne passent jamais sous zéro ; l'affichage par mois ou par an ne change pas le total ; tout à zéro donne un total
      sans erreur ; échéances à 2, 3, 4, 6 et 9 mois ; la somme des lignes fait le total ; un cas retiré disparaît, un nouveau
      prend sa valeur de départ, une valeur hors bornes y est ramenée.
- [x] Le calcul, jusqu'aux tests verts.
- [x] **Le témoin, hors du dépôt** : un script, rangé avec la seconde page faite à la main, compare ce calcul au sien, sur ses
      réglages et sur 1 000 jeux d'hypothèses tirés au hasard. Même total au centime, même devis ligne à ligne.

## Lot 2 : la base, les routes de `/ops`, l'ouverture d'une page

**Fichiers** : la migration (`propositions`, `proposition_documents`) ; `src/propositions/` : `reglages.ts` (Zod), `store.pg.ts`,
`mot-de-passe.ts`, `service.ts` ; `src/http/ops-propositions.ts` ; `src/http/propositions.ts` ; retouches de
`src/auth/token.ts`, `src/server.ts` (registre et CORS) et `src/index.ts` (annoncées aux autres sessions).

**Routes de `/ops`** (`session-ops`) : lister, créer (`depuis` : l'identifiant d'une page, ou rien), lire, enregistrer (avec la
`version` lue), mettre en ligne, archiver, montrer et changer le mot de passe.

**Routes de la page** (classe `anonyme`, ses gardes dans le module, comme `/auth`) :
- `POST /propositions/:nom/ouvrir` `{ motDePasse }` rend un jeton de 12 h et la page. Tout refus rend le même 401.
- `GET /propositions/:nom`, avec le jeton, rend la page. C'est elle que la page relit chaque minute.

**Décidé ici** :
- **Le jeton** (`signAccesPage`, `verifyAccesPage`, `kind: 'proposition'`) porte la page et une empreinte du mot de passe :
  changer le mot de passe ou archiver la page le coupe à l'appel suivant.
- **Les essais** : `PlafondPartage`, 30 par quart d'heure, clé `reseauDuClient` et nom tapé, `refuser` si la base ne répond pas.
  Seule l'ouverture compte, jamais la relecture.
- **CORS** : le `delegator` de `@fastify/cors`. Sous `/propositions/`, seule l'origine de la vitrine passe ; partout ailleurs,
  rien ne change. Pas de seconde inscription du module, qui répondrait deux fois au même préalable.
- **« De zéro »** part des prix de `grille-meta-france.ts`, de 92 % de délivrance, des textes habituels des cartes et d'un projet
  de 6 mois dont 3 de mise en place. Tout le reste est à remplir.
- **L'adresse** : lettres sans accent, chiffres et tirets, 2 à 40, proposée depuis l'entreprise.
- **Les identifiants Pennylane** se gardent en texte : ils dépassent l'entier de Postgres.

- [x] Tests de l'ouverture : adresse inconnue, brouillon, page archivée et mot de passe faux rendent la même réponse, au même
      coût ; casse, tirets et accents ignorés ; quinze ouvertures passent, la trente et unième non ; un jeton d'une page n'en
      ouvre pas une autre, ni `/ops`, ni un espace.
- [x] Tests de la validation : deux `id` identiques, une valeur de départ hors de `BORNES` ou aux décimales de trop, un prix
      négatif, un nombre inclus à virgule, une mise en place aussi longue que le projet, un mois de départ mal écrit ou une clé
      inconnue sont refusés.
- [x] Tests de `/ops` : une copie n'emporte ni entreprise, ni logo, ni mot de passe, ni devis, ni réglages du prospect ; une
      `version` dépassée rend 409 ; une page incomplète ne se met pas en ligne, une page en ligne ne s'enregistre pas
      incomplète, et la réponse dit ce qui manque.
- [x] Tests du CORS dans les deux sens, liste d'origines vide comprise.
- [x] Intégration : deux créations simultanées de la même adresse, une seule passe.
- [x] Inventaires : `tests/parite/hors-espace.ts` (`exploitation`, `adresse-publique`), `FAUSSES_AUTORITES`.

## Lot 3 : l'onglet « Pages devis »

**Fichiers** : `web/components/OpsPropositions.tsx` (la liste), `web/components/proposition/` (le formulaire, un éditeur de
cartes, un éditeur de cas d'usage), `web/lib/api/propositions.ts`, l'onglet `propositions` dans `web/app/ops/page.tsx`,
`web/e2e/ops-propositions.spec.ts`.

- [x] L'e2e raconte l'usage : partir d'une page, changer l'entreprise et un prix, voir le total bouger, enregistrer, lire ce qui
      manque, mettre en ligne, voir le mot de passe, archiver.
- [x] Les montants se tapent en euros et partent en micro-euros. Un cas ou une option ajoutés prennent un `id` tiré au hasard :
      un `id` qui a déjà servi leur donnerait l'ancien réglage du prospect.
- [x] Un 409 garde la saisie à l'écran et propose de recharger.
- [x] Le formulaire se lit au téléphone ; ses composants viennent de la console (`Bouton`, `inputCls`, la modale commune).

## Lot 4 : la page du client

**Fichiers** : `site/devis/index.html`, `page.js`, `calcul.js` (généré), `scripts/vitrine/devis.ts` et `npm run vitrine:devis`
(TypeScript vers JavaScript, par le compilateur déjà présent), la réécriture `/devis/:nom/` dans `site/vercel.json`, `devis/`
dans `privees.ts`, `tests/vitrine-devis.test.ts`. Le rendu se reprend des pages faites à la main.

- [x] Tests : `calcul.js` égale sa génération ; la page est `noindex` et citée nulle part ; aucune donnée de l'API n'entre dans
      la page autrement que comme du texte.
- [x] La page garde et envoie seulement ce que le prospect a touché, tel que tapé. Tests : « 12 » se tape « 1 » puis « 12 » sans
      effacer la mise en place ; des inclus baissés dans `/ops` ne facturent rien à qui n'a rien touché.
- [x] La porte ne montre que le logo de Messaging Me, et la même phrase à chaque refus.
- [x] `tests/vitrine-privees.test.ts` : l'exigence de chiffrement ne vaut plus que pour les pages faites à la main.
- [x] Un jeton expiré redemande le mot de passe sans perdre les réglages en cours. Un prix changé dans `/ops` s'applique à la
      relecture suivante. `/devis/` seul mène à l'accueil.
- [x] Au navigateur, sur une API simulée, à 375 et 1 400 pixels, avec « Exemple & Fils <test> ».

## Lot 5 : le devis Pennylane

**Fichiers** : `src/propositions/annuaire.ts` (`lireEntreprise(siren)`), `pennylane.ts` (client, devis, PDF), `devis.ts`
(`lignesDuDevis(reglages, hypotheses, entreprise)`) ; `genererDevis` et `mettreDevisAJour` dans `service.ts` ; les routes
`POST /propositions/:nom/devis` `{ codeEquipe, hypotheses }`, `GET /propositions/:nom/devis.pdf` et le « réessayer » de `/ops` ;
le bloc du devis dans `site/devis/page.js` et dans la liste de `/ops` ; `PENNYLANE_TOKEN` et `PROPOSITIONS_CODE_EQUIPE` dans
`src/config.ts`, vides par défaut.

- [x] **Mesurer l'API**, avec un devis d'essai à notre SIREN : les statuts, l'expiration à 30 jours, la recherche
      d'un client par SIREN et d'un devis par référence, une quantité à zéro, la réponse sur un devis supprimé, le sens d'un
      demi-centime. Le résultat va dans la note « Pennylane » du cerveau, et corrige ce lot si besoin. (Il l'a corrigé : une quantité à
      zéro y fait refuser tout le devis.)
- [x] **Un seul devis** : `PgVerrousCourts`, une minute par page, aucun verrou de base tenu pendant un appel. Tests : deux
      demandes simultanées ; une création réussie dont la réponse se perd, retrouvée ensuite par sa référence.
- [x] **Devis mort** : refusé, expiré ou supprimé, un nouveau naît et la page garde la trace de l'ancien. Accepté
      ou facturé : 409 sur la page, et `/ops` prévient avant d'enregistrer.
- [x] **Prix changé dans `/ops`** : le devis suit, avec les réglages du prospect, que seul « Générer » écrit. Pennylane en
      panne : la page est enregistrée, le PDF n'est plus servi, « Réessayer » le remet à jour.
- [x] **Sur la page** : « Aucun devis pour l'instant », puis numéro, montant, date et PDF. Un devis régénéré ailleurs propose
      « Reprendre ses hypothèses » sans rien changer. Le code de l'équipe a son plafond, vingt essais par quart d'heure.
- [x] Un client Pennylane qui a déjà ce SIREN est réutilisé.
- [x] Les lignes et leur ordre, les trois lignes de messages toujours là, un volume à zéro, un SIREN introuvable (rien n'est
      créé), un corps qui porte un montant (refusé), les secrets absents (« pas configurée »), le jeton jamais journalisé.

## Lot 6 : le logo et les documents RSSI

**Fichiers** : `src/propositions/logo.ts` (`chercherLogo(site)`), les routes et l'écran des documents, le bouton de la page.

- [x] Le logo : par `ouvrirDistant` (`fetchPublic`) et une lecture bornée, inscrit dans l'inventaire de `tests/lib-adresse-privee.test.ts`. Une page
      d'erreur rendue en 200 donne « aucun logo trouvé ». Le type se lit dans les octets, 300 Ko au plus, et un SVG ne
      s'affiche que dans une balise image.
- [x] Les documents : dépôt de plusieurs PDF d'un coup, titre tiré du nom, 10 Mo au plus. Sans jeton, ou case décochée, rien
      n'est servi.

## Documentation

`documentation.md` (modules partagés, plafonds, accès), `features.md` (§ Exploitation `/ops`), `DEPLOY.md` (les deux secrets),
le journal, et la section de `todo.md` retirée. Pas de fiche d'aide : c'est un outil interne.

## Déploiement

Prévu en deux livraisons (lots 1 à 4, puis 5 et 6), fait en une : les deux derniers lots étaient prêts avant que la première
soit en ligne, et une seule évite de montrer aux pages une API qui ne connaît pas encore le devis. Migration `avant`, puis
l'API. La console et la vitrine partent au push : d'ici là, l'onglet dit que les pages ne sont pas encore disponibles.

Les gestes de Julien : approuver le déploiement, poser deux variables secrètes (`DEPLOY.md`), déposer les PDF.

Avant chaque push : typage, lint, auto-attaque, la suite entière, et celle de `web/`. Retour arrière : rien d'existant ne lit
ces tables, on retire l'onglet et la réécriture. Les deux pages faites à la main ne bougent pas dans ce plan.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante à la fin de chaque lot**, parce que ce travail ouvre des routes
publiques sur l'API de production, affiche des prix et écrit dans la comptabilité, avec des règles qu'aucun compilateur ne voit : le même
total sur la page et sur le devis, un seul devis par page, la même réponse à toute adresse refusée. L'implémenteur est la
session qui a fait les deux premières pages ; le relecteur est un agent neuf, un à la fois.

**L'essai réel qui clôt** : une page d'essai à notre SIREN, créée par Julien ou Geoffrey, ouverte avec son mot de passe, un
réglage bougé, le devis généré, un prix changé dans `/ops`, le devis vérifié, le PDF et un document téléchargés, la page
archivée. Le devis d'essai s'efface à la main dans Pennylane.
