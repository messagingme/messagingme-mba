# Le tunnel du numéro, lot 1 : le tunnel lui-même : plan

> **Pour qui exécute :** sous-skill requise : superpowers:executing-plans (méthode de Julien : un implémenteur, une
> relecture indépendante en fin de lot). Les étapes se cochent (`- [ ]`).

**But :** Free arrive à la connexion de son numéro sans parler de paiement. Les questions disent ce qu'elles veulent
dire, et leurs réponses ont l'air de boutons. Les deux choix qui engagent se lisent en cartes à puces. Le tunnel survit à
un changement de page. La vitrine, Claude, le CSM et l'aide disent la même chose.

**Architecture :** les textes changent à leur source unique (`web/lib/questions-numero.ts` pour la console,
`scripts/vitrine/tunnel-textes.ts` pour la vitrine, tenus égaux par les tests de parité), et l'arbre change dans son
réducteur (`web/lib/parcours-numero.ts`). Les composants du tunnel (`QuiRegleMeta`, `ParcoursNumero`, la page) suivent.
La mémoire de l'onglet garde la liste des réponses, rejouée dans le réducteur au retour.

**Technique :** Next.js (console, `web/`), TypeScript, Vitest (racine et `web/lib`), Playwright (e2e, en CI ou à la
main), générateurs de la vitrine (`tsx scripts/vitrine/*`), plugin Claude Code (`plugin/`).

**Conception :** `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md` (§ 7 pour ce lot), validée par
Julien le 2026-12-17.

## Méthode de livraison

**En direct**, sans agent implémenteur, avec **une relecture indépendante en fin de lot**. La raison : c'est de
l'interface et du texte. Le changement est réversible (Vercel republie le commit d'avant), et le bon rendu se juge à
l'œil, pas par un critère que la machine vérifie. feature-loop ne convient pas à l'UI (règle du projet), et rien ne
justifie un workflow. Les risques réels sont la parité (vitrine, Claude, CSM, aide) et les e2e qui cherchent des
textes : les tests de parité et un passage local des e2e de la page les couvrent.

**Essai réel qui clôt le lot :** Julien, sur un espace de test en production, parcourt « Connecter WhatsApp » :
- en Free : « Changer de formule » rouvre les cartes, pas d'étape du paiement, « Utilisez-vous l'application WhatsApp
  Business ? », les cartes à puces, un aller-retour sur la page Support qui retrouve ses réponses, puis, numéro connecté,
  le rappel de la carte ;
- en Pro : l'étape du paiement, le bouton à gauche, les liens à droite ;
- sur la vitrine, `/demarrer` en Free, qui passe directement au compte Meta Business.

## Contraintes globales

- Aucun cadratin ni demi-cadratin, dans le code, les textes et les commits.
- Vouvoiement partout dans la console (`tests/web-vouvoiement.test.ts`). Français et anglais pour chaque texte.
- « formule Free », « formule Pro », jamais « la Free » ni « le Pro ». « ligne de crédit », jamais « Crédit WhatsApp ».
- Jamais « coexistence » dans le TEXTE d'une question ; permis dans une phrase d'explication (pied de carte).
- Jamais « Meta refuse un numéro neuf », « attendez quelques jours », « quitter l'application ».
- Les `data-testid` que le CSM et les e2e lisent gardent leur valeur : `carte-meta-choisir`, `carte-meta`,
  `carte-meta-liens`, `rangee-meta`, `rangee-ligne`, `carte-credit-wa*`, `qui-regle-meta`, `tunnel-numero-meta`,
  `tunnel-formule`, `question-<clé>`, `question-<clé>-<réponse>`, `deploiement-<clé>`.
- Une seule modale (`Modale`), trois rayons, la famille d'icônes de la console (`tests/web-formes.test.ts`,
  `tests/web-icones.test.ts`).
- Un texte de la console changé se cherche dans `web/e2e` et `tests/` avant le push (`git grep -n "<ancien>"`).
- Les pages de la vitrine se génèrent dans la copie, à jour d'origin ; jamais retouchées à la main.
- Le plugin monte sa version et se publie après le déploiement de l'API ; `aide:charger` après ce déploiement.

## Points à tenir (non couverts autrement)

1. **Une mémoire d'onglet d'avant le déploiement** (un onglet ouvert pendant la mise en ligne, avec une réponse à la
   question retirée) : le tunnel ignore ce qu'il ne connaît pas et repart de ce qui reste valide, sans planter. Tâche 7.
2. **Une mémoire d'onglet indisponible** (navigation privée stricte, `setItem` qui lève) : le tunnel marche, sans
   mémoire. Tâche 7.
3. **Le CSM qui accompagne la page** : sur les questions à cartes, il doit lire les puces des cartes, pas seulement
   « Oui » et « Non ». Tâche 3.
4. **Le titre long du bouton de la carte** (« Je mettrai un moyen de paiement (Visa / Mastercard) sur mon compte Meta
   Business ») au téléphone : il passe à la ligne dans le bouton, rien ne déborde. Tâche 5.
5. **Une offre illisible** (lecture de l'état de la ligne en panne) : l'étape du paiement reste ; on ne saute l'étape
   que sur un état `free` LU. Tâche 4.

---

### Tâche 0 : la copie à part

**Fichiers :** aucun du dépôt.

- [ ] **Étape 1 : poser la copie sur origin.** `git fetch -q origin`, noter `BASE=$(git rev-parse origin/main)`, puis
  `git -c core.autocrlf=false worktree add --detach <scratchpad>/mba-tunnel $BASE`. Jamais `git config` dans la copie.
- [ ] **Étape 2 : les dépendances.** Comparer `package-lock.json` et `web/package-lock.json` du dossier partagé à ceux de
  `$BASE` (`git diff --stat HEAD $BASE -- package-lock.json web/package-lock.json`). Égaux : jonctions PowerShell
  (`New-Item -ItemType Junction`) vers `node_modules` et `web/node_modules` du dossier partagé, vérifiées par `ls -la`
  (un `l`). Différents : `npm ci` à la racine et dans `web/` de la copie.
- [ ] **Étape 3 : la base de référence.** Dans la copie : `npm run typecheck`, `npx vitest run` (racine, sortie dans un
  fichier du scratchpad, code lu par `RC=$?`), `cd web && npx tsc --noEmit -p . && npx vitest run`. Noter les rouges
  d'origine : ils ne seront pas les miens.
- [ ] **Étape 4 : la conception et ce plan dans la copie.** Copier les deux `.md` du dossier partagé dans la copie, puis
  `npx vitest run tests/plan-methode.test.ts` (vert). Les publier seuls, en plomberie (deux fichiers neufs, aucun CI), et
  les retirer du dossier partagé une fois sur origin.

### Tâche 1 : l'arbre sans « numéro dans l'application »

> Élargie pendant le lot (décision 12 de la conception, Julien, 2026-12-17) : « Oui » au compte Meta Business mène aussi à
> la question de l'application, l'étape `issue_api`, l'issue `api` de la vitrine et `choix-fourni` disparaissent, et une
> réponse au compte changée garde la suite. Les e2e passent par `allerAuNumeroFourni`.

**Fichiers :**
- Modifier : `web/lib/parcours-numero.ts`, `web/lib/parcours-numero.test.ts`
- Modifier : `web/lib/partage/tunnel-csm.ts`, `web/lib/tunnel-annonce.ts`, `web/lib/questions-numero.ts`
- Modifier : `web/components/ParcoursNumero.tsx`
- Modifier : `scripts/vitrine/tunnel-textes.ts` (français et anglais)
- Tests : `tests/questions-numero-vitrine.test.ts`, `tests/vitrine-tunnel.test.ts`, `tests/csm-tunnel.test.ts`,
  `web/e2e/connecter-whatsapp.spec.ts`, `web/e2e/csm-tunnel.spec.ts`

**Interfaces :**
- Produit : `VarianteDeploiementNumero = 'sans' | 'second'` ; `EtatQuestionsNumero` sans l'étape `numero_application` ni
  le champ `numeroApplication` ; `ReponseQuestionNumero` sans `numero_application` ; `ReponsesQuestionsNumero` sans
  `numeroApplication`. `{ question: 'application', reponse: 'oui' }` mène à `{ etape: 'meme_numero', compte, application:
  'oui', memeNumero: null }`.
- Produit : `QUESTIONS_DU_TUNNEL` sans `numero-application`, `ETAPES_DU_TUNNEL` sans `numero_application`.

- [ ] **Étape 1 : les tests d'abord.** Dans `web/lib/parcours-numero.test.ts` :
  `oui à l’application mène à « Voulez-vous utiliser ce numéro-là ? »` (compte `non`, application `oui` : `etape ===
  'meme_numero'`) et `non à ce numéro-là mène au déploiement en second compte` (`etape === 'deploiement'`, `variante ===
  'second'`) ; retirer les cas `numero_application`. Dans `tests/vitrine-tunnel.test.ts` : les identifiants des questions
  sans `numero-application` ni `deploiement-application`, `application` vers `['meme-numero', 'deploiement']`, la boucle
  du déploiement sur `['deploiement', 'deploiement-second']`. Dans `tests/questions-numero-vitrine.test.ts` : retirer le
  bloc de `numero-application`, `application` vers `['meme-numero', 'deploiement']`.
- [ ] **Étape 2 : les voir échouer.** `npx vitest run tests/vitrine-tunnel.test.ts tests/questions-numero-vitrine.test.ts`
  et `cd web && npx vitest run lib/parcours-numero.test.ts` : rouges sur l'ancien arbre.
- [ ] **Étape 3 : le réducteur, puis tout ce qui ne compile plus.** `web/lib/parcours-numero.ts` selon les interfaces ;
  `QUESTION_NUMERO_APPLICATION` retiré ; le `case 'numero_application'` de `etapeAffichee` retiré ; dans
  `ParcoursNumero`, la réponse Oui à l'application affiche directement `QUESTION_MEME_NUMERO`, `suiteDeploiement('vide')`
  et `numeroAppli` disparaissent. Vitrine : la question `numero-application` et `deploiement-application` retirées en
  français et en anglais, `application` répond `Oui → meme-numero`, `Non → deploiement`.
- [ ] **Étape 4 : les e2e de la page.** Chaque passage par `question-numero-application-*` dans
  `web/e2e/connecter-whatsapp.spec.ts` passe directement à `question-meme-numero`, la liste d'ordre des questions (la paire
  `question-application-oui` vers `question-numero-application`) comprise ; même chose dans `web/e2e/csm-tunnel.spec.ts`.
- [ ] **Étape 5 : régénérer et vérifier.** `npm run vitrine:cas` puis `npm run vitrine:aide` dans la copie (le guide du
  numéro compte une question de moins de lui-même). Puis `npm run typecheck`, `npx vitest run tests/vitrine-tunnel.test.ts
  tests/questions-numero-vitrine.test.ts tests/vitrine-guide-numero.test.ts tests/csm-tunnel.test.ts`, `cd web && npx tsc
  --noEmit -p . && npx vitest run` : tout vert.
- [ ] **Étape 6 : commit local dans la copie** (`git commit` des seuls fichiers de la tâche, liste relue).

### Tâche 2 : les nouveaux mots

**Fichiers :**
- Modifier : `web/lib/questions-numero.ts`, `scripts/vitrine/tunnel-textes.ts`
- Tests : `web/e2e/connecter-whatsapp.spec.ts`, `web/e2e/qui-regle-meta.spec.ts` (et tout fichier que le grep trouve)

**Interfaces :**
- Produit : `QUESTION_APPLICATION.texte` et `QUESTION_PAIEMENT.carte.titre` aux textes ci-dessous.

- [ ] **Étape 1 : les tests de parité d'abord.** Les tests de parité comparent déjà console et vitrine : changer d'abord
  la console, les voir rougir (`npx vitest run tests/questions-numero-vitrine.test.ts`), puis la vitrine.
- [ ] **Étape 2 : les textes.** Console et vitrine, mot pour mot :
  - `QUESTION_APPLICATION.texte` : « Utilisez-vous l’application WhatsApp Business ? » / « Do you use the WhatsApp
    Business app? » ;
  - `QUESTION_PAIEMENT.carte.titre` et le libellé de la réponse de la vitrine : « Je mettrai un moyen de paiement (Visa /
    Mastercard) sur mon compte Meta Business » / « I will add a payment method (Visa / Mastercard) to my Meta Business
    account » ; son titre court de la vitrine : « Je mettrai un moyen de paiement » / « I will add a payment method ».
- [ ] **Étape 3 : chasser les anciens mots.** `git grep -n "Avez-vous déjà l’application WhatsApp Business"`,
  `git grep -n "Je mets un moyen de paiement"` (et leurs versions anglaises) sur `web/ tests/ scripts/ src/ plugin/
  docs/aide/fiches/` : chaque occurrence suit, sauf les commentaires d'histoire. Les fiches et le plugin sont repris à la
  tâche 8, mais leur liste s'écrit ici.
- [ ] **Étape 4 : régénérer et vérifier.** `npm run vitrine:cas`, `npm run vitrine:aide`, puis les tests de parité et
  `cd web && npx tsc --noEmit -p .` : verts.
- [ ] **Étape 5 : commit local.**

### Tâche 3 : les cartes à puces

**Fichiers :**
- Modifier : `web/lib/questions-numero.ts` (cartes), `web/components/ParcoursNumero.tsx` (`QuestionDeploiement`, la
  question de ce numéro-là), `web/lib/tunnel-annonce.ts`
- Créer : `web/components/CarteDeChoix.tsx`
- Modifier : `scripts/vitrine/tunnel-textes.ts` (voies de `meme-numero` et du déploiement, français et anglais)
- Tests : `tests/questions-numero-vitrine.test.ts`, `tests/vitrine-tunnel.test.ts`, `tests/csm-tunnel.test.ts`,
  `web/e2e/connecter-whatsapp.spec.ts`

**Interfaces :**
- Produit, dans `web/lib/questions-numero.ts` :
  `export interface CarteChoix { titre: Texte; plus: readonly Texte[]; moins: readonly Texte[]; pied?: Texte; libelle: Texte }`,
  `CARTES_MEME_NUMERO: { oui: CarteChoix; non: CarteChoix }`, `QUESTION_DEPLOIEMENT.application` et `.api` en
  `CarteChoix` (plus de `ligne`, `bulle`, ni `detail`), `DEPLOIEMENT_SECOND: CarteChoix`.
- Produit : `CarteDeChoix({ carte, choisie, choisir, testid, testidReponse, enSavoirPlus? })`, la carte et son bouton
  dessous ; puces vertes (`Icone nom="valide"`), puces grises (`Icone nom="refuse"`), pied en petit.

- [ ] **Étape 1 : les tests d'abord.** Parité : chaque `CarteChoix` égale la voie de la vitrine de même rang (`titre`,
  `plus`, `moins`, `note` pour `pied`). CSM, dans `tests/csm-tunnel.test.ts` : `l’étape « meme_numero » transmet les puces
  de ses deux cartes` (sa `precision` contient « Vos clients voient votre numéro, pas le nom de votre entreprise. ») et de
  même pour `deploiement` (« Le nom de votre entreprise s’affiche à la place du numéro. »), chaque corps passant par
  `corpsDuTunnel` sous 1 500 caractères.
- [ ] **Étape 2 : les voir échouer.**
- [ ] **Étape 3 : les textes, validés par Julien le 2026-12-17** (anglais : traduction proposée, relue avec le lot) :

  | Carte | titre | plus | moins | pied | réponse |
  |---|---|---|---|---|---|
  | `CARTES_MEME_NUMERO.oui` | Oui, ce numéro-là / Yes, that number | Vous continuez à parler à vos clients depuis l’application WhatsApp Business. / You keep talking to your customers from the WhatsApp Business app. ; Vous automatisez aussi vos messages (envois et réponses) avec Messaging Me. / You also automate your messages (sending and replies) with Messaging Me. | Vos clients voient votre numéro, pas le nom de votre entreprise. / Your customers see your number, not your business name. | Messaging Me relie votre numéro de l’application à l’API officielle de WhatsApp, par la coexistence de Meta. / Messaging Me connects your app number to the official WhatsApp API, through Meta’s coexistence. | Oui / Yes |
  | `CARTES_MEME_NUMERO.non` | Non, un autre numéro / No, another number | | | Vous choisirez ensuite : un 2e compte dans l’application, ou l’API officielle. / You will then choose: a 2nd account in the app, or the official API. | Non / No |
  | `QUESTION_DEPLOIEMENT.application` | Avec l’application WhatsApp Business / With the WhatsApp Business app | Vous utilisez l’application au quotidien pour répondre et envoyer vos messages. / You use the app every day to reply and send your messages. ; Vous automatisez aussi vos envois et vos réponses avec Messaging Me. / You also automate your sending and replies with Messaging Me. | Vos clients voient votre numéro, pas le nom de votre entreprise. / Your customers see your number, not your business name. | | Avec l’application / With the app |
  | `DEPLOIEMENT_SECOND` | Un 2e compte dans l’application WhatsApp Business / A 2nd account in the WhatsApp Business app | ceux de l'application | celui de l'application | Une application WhatsApp Business porte deux comptes au plus. / A WhatsApp Business app holds two accounts at most. | Avec l’application / With the app |
  | `QUESTION_DEPLOIEMENT.api` | Directement par l’API officielle / Directly through the official API | Toutes vos réponses et vos envois se font dans Messaging Me. / All your replies and sends happen in Messaging Me. ; Le nom de votre entreprise s’affiche à la place du numéro. / Your business name shows instead of the number. | Pas d’application pour répondre depuis votre téléphone. / No app to reply from your phone. | | Par l’API / Through the API |

- [ ] **Étape 4 : les composants.** `CarteDeChoix` ; `QuestionDeploiement` l'emploie (la `Bulle` « Ce que ça change »
  disparaît de la question) ; la question de ce numéro-là devient deux `CarteDeChoix` sous son titre, le conteneur gardant
  `TESTID_TUNNEL.question('meme-numero')` et chaque bouton `TESTID_TUNNEL.reponse('meme-numero', 'oui' | 'non')`. Les
  cartes de l'application portent « En savoir plus » vers `AIDE_GARDER_APPLICATION` (nouvel onglet). La vitrine : `voies`
  sur `meme-numero`, `plus`, `moins` et `note` sur les voies du déploiement, le lien « Ce que ça change » remplacé par
  « En savoir plus » sans bulle sur la voie de l'application.
- [ ] **Étape 5 : le CSM lit les cartes.** `etapeAffichee` met, pour `meme_numero` et `deploiement`, la précision de la
  question suivie du titre et des puces de chaque carte (dans la langue de la personne), sans dépasser 1 500 caractères.
- [ ] **Étape 6 : e2e.** Les assertions « Ce que ça change » et `deploiement-*-detail` de
  `web/e2e/connecter-whatsapp.spec.ts` deviennent : chaque carte montre son titre et ses puces au mot près, le bouton dessous
  répond, la carte non choisie passe en retrait.
- [ ] **Étape 7 : régénérer, vérifier, commit local.** `npm run vitrine:cas`, `npm run vitrine:aide`, tests de parité,
  CSM, `web` : verts.

### Tâche 4 : Free sans l'étape du paiement, « Changer de formule », la carte à la fin

**Fichiers :**
- Modifier : `web/components/QuiRegleMeta.tsx`, `web/app/connecter-whatsapp/page.tsx`, `web/components/FilLigne.tsx`
  (`EtapeTunnel` gagne une action facultative)
- Créer : `web/components/RappelCarteMeta.tsx`
- Modifier : `scripts/vitrine/tunnel-textes.ts` (Free vers `compte`, français et anglais)
- Tests : `tests/vitrine-tunnel.test.ts`, `tests/questions-numero-vitrine.test.ts`, `web/e2e/choix-offre.spec.ts`,
  `web/e2e/qui-regle-meta.spec.ts`, `web/e2e/connecter-whatsapp.spec.ts`

**Interfaces :**
- Produit : `QuiRegleMeta` gagne `surChangerFormule?: () => void` ; avec lui, l'étape faite de la formule porte le bouton
  discret « Changer de formule » / « Change plan » (`data-testid="changer-formule"`).
- Produit : `RappelCarteMeta({ avecApplication })` (`data-testid="rappel-carte-meta"`) : titre, aux mots de Julien (revu le
  2026-12-17 pendant le lot), « Ce qu’il vous reste à faire pour envoyer des messages via l’API : mettre un moyen de
  paiement » ; pour un numéro qui garde l'application, « Les messages que vous envoyez depuis l’application WhatsApp
  Business restent gratuits. » ; phrase « Meta facture vos modèles sur une carte Visa ou Mastercard posée sur votre
  compte Meta Business. Sans elle, vos modèles ne partent pas ; vos réponses dans les 24 h, si. » / « Meta bills your
  templates to a Visa or Mastercard card added to your Meta Business account. Without it, your templates don’t go out;
  your replies within 24 hours do. » ; la liste `ETAPES_CARTE_META` ; le lien « Le guide en images » / « The illustrated
  guide » vers `AIDE_PAYER_META` (nouvel onglet). Le lien « Pourquoi un moyen de paiement ? » viendra au lot 2.

- [ ] **Étape 1 : les tests d'abord.** Vitrine : `free>compte` dans `tests/vitrine-tunnel.test.ts` et
  `['compte', 'pilote']` dans `tests/questions-numero-vitrine.test.ts`. e2e, `web/e2e/choix-offre.spec.ts` :
  `Free choisie : l’étape 2 est le numéro, sans question du paiement` (`qui-regle-meta` absent, `tunnel-numero-meta` en
  étape 2) ; `« Changer de formule » rouvre les quatre cartes` (clic sur `changer-formule`, `choix-offre` visible) ;
  `une offre illisible garde l’étape du paiement` (la route de l'état de la ligne en 500 : `qui-regle-meta` présent).
  `web/e2e/connecter-whatsapp.spec.ts` : `numéro connecté en Free : le rappel de la carte, sans les rangées du paiement`
  et `numéro connecté en Pro avec sa carte : le rappel au-dessus des rangées`.
- [ ] **Étape 2 : les voir échouer.**
- [ ] **Étape 3 : Free sans l'étape.** Dans `QuiRegleMeta`, `sansPaiement = lieu === 'connecter' && etat === 'free'` (un
  état LU, jamais deviné) : la voie de la carte est prise d'office, l'étape du paiement n'est ni montrée ni annoncée au CSM,
  l'étape du numéro suit la formule. Vitrine : la réponse Free de `offre` va vers `compte`.
- [ ] **Étape 4 : « Changer de formule ».** La page passe `surChangerFormule` quand la formule dite est Free (pas un retour
  de Stripe payé, pas une formule Pro gardée) : il efface `mba.formule` de l'onglet et affiche `ChoixOffre`, dans le
  tunnel de `/demarrer` comme hors de lui.
- [ ] **Étape 5 : la carte à la fin.** Numéro connecté et ligne non payée (`lignePayee` faux, état lu) : en Free,
  `RappelCarteMeta` remplace les deux rangées du paiement ; sinon, il s'ajoute au-dessus d'elles.
- [ ] **Étape 6 : vérifier, commit local.** Tests de parité, `web`, e2e de la tâche (tâche 9 pour le lancement local).

### Tâche 5 : l'étape du paiement, le bouton à gauche

**Fichiers :**
- Modifier : `web/components/QuiRegleMeta.tsx`
- Tests : `web/e2e/qui-regle-meta.spec.ts`, `web/e2e/csm-tunnel.spec.ts`

**Interfaces :**
- Produit : `CARTE_APRES_CONNEXION = { fr: 'Vous le poserez après la connexion, avant vos premiers modèles.', en: 'You
  will add it after the connection, before your first templates.' }`, à la place de `CARTE_PLUS_TARD`.

- [ ] **Étape 1 : les tests d'abord.** `web/e2e/qui-regle-meta.spec.ts` : `la rangée de la carte : le bouton à gauche,
  la phrase et les deux liens à droite` (dans `rangee-meta`, `carte-meta-choisir` précède `carte-meta` dans le DOM ;
  `carte-meta` contient `CARTE_APRES_CONNEXION` et `carte-meta-liens` ses deux liens) ; `au téléphone, le titre du bouton
  passe à la ligne sans déborder` (viewport 375 : la largeur de défilement du bouton ne dépasse pas sa largeur).
  Les assertions existantes sur les états de la ligne restent vertes sans changer de sens.
- [ ] **Étape 2 : les voir échouer.**
- [ ] **Étape 3 : la rangée.** Chaque rangée : à gauche, le bouton de la voie (titre complet, `whitespace-normal
  text-left`), à droite le bloc d'informations, sur une colonne au téléphone (le bouton d'abord). Rangée de la carte : le
  bloc `carte-meta` dit `CARTE_APRES_CONNEXION`, l'avertissement de la ligne quand il s'applique, et les deux liens
  (vers les fiches, comme aujourd'hui ; les fenêtres viennent au lot 2). Rangée de la ligne : le geste de l'état à gauche
  (le bouton grisé « Ligne de crédit », « Prendre l’option », « Reprendre l’option », ou rien de cliquable), à droite son
  texte, sa ligne d'état et ses avertissements, comme aujourd'hui. La carte qui répétait le titre disparaît.
- [ ] **Étape 4 : vérifier, commit local.** L'annonce du CSM (`etapeDuPaiement`) lit toujours `carte-meta` et
  `rangee-ligne` : son test reste vert.

### Tâche 6 : des réponses qui ont l'air de boutons, et le compte Meta Business à côté

**Fichiers :**
- Modifier : `web/components/Bouton.tsx` (variante `choix`), `web/components/ParcoursNumero.tsx` (`Question`,
  `CarteDeChoix` si besoin)
- Tests : `web/e2e/connecter-whatsapp.spec.ts`

**Interfaces :**
- Produit : `VarianteBouton` gagne `'choix'` : bord de 2 px `brand-600`, fond blanc, texte `brand-700` en gras, survol
  `brand-50`. Une réponse pas encore choisie est `choix` ; choisie, `principal` ; les autres, `choix` en retrait.
- Produit : `Question` gagne `aCote?: ReactNode`, posé dans la rangée des réponses ; la question du compte y met le lien
  « Qu’est-ce qu’un compte Meta Business ? » vers `AIDE_COMPTE_META_BUSINESS` (`data-testid="compte-meta-quoi"`, nouvel
  onglet ; une fenêtre au lot 2).

- [ ] **Étape 1 : les tests d'abord.** `les réponses d’une question non répondue ont un bord de couleur`
  (`question-compte-oui` : `border-top-width` 2 px, couleur de la marque, lue par `getComputedStyle`) ; `le lien du
  compte Meta Business est à côté des réponses` (`compte-meta-quoi` dans `question-compte`, `href` de la fiche).
- [ ] **Étape 2 : les voir échouer.**
- [ ] **Étape 3 : la variante et la question.**
- [ ] **Étape 4 : vérifier, commit local.**

### Tâche 7 : le tunnel gardé dans l'onglet

**Fichiers :**
- Modifier : `web/lib/parcours-numero.ts`, `web/lib/parcours-numero.test.ts`
- Créer : `web/lib/tunnel-garde.ts`, `web/lib/tunnel-garde.test.ts`
- Modifier : `web/components/ParcoursNumero.tsx`, `web/components/QuiRegleMeta.tsx`, `web/app/connecter-whatsapp/page.tsx`
- Tests : `web/e2e/connecter-whatsapp.spec.ts`

**Interfaces :**
- Produit, dans `web/lib/parcours-numero.ts` : `reponsesDeLEtat(e: EtatQuestionsNumero): ReponseQuestionNumero[]` (les
  réponses qui mènent à cet état, dans l'ordre de l'arbre) et `rejouer(r: readonly unknown[]): EtatQuestionsNumero`
  (chaque entrée reconnue passe par le réducteur depuis `QUESTIONS_NUMERO_INITIALES`, toute autre est ignorée).
- Produit, dans `web/lib/tunnel-garde.ts` : `interface TunnelGarde { carte: boolean | null; ligne: 'mien' | 'notre' |
  null; reponses: ReponseQuestionNumero[]; choix: ModeNumero | null }`, `lireTunnel(tenantId): TunnelGarde | null`,
  `garderTunnel(tenantId, patch: Partial<TunnelGarde>): void` (lit, fusionne, écrit), `oublierTunnel(tenantId): void`.
  Clé `mba.tunnel-numero.<tenantId>`, dans `sessionStorage`, avec `v: 1`. Une valeur illisible vaut `null` ; une
  exception du stockage s'avale.

- [ ] **Étape 1 : les tests d'abord.** `parcours-numero.test.ts` : `rejouer(reponsesDeLEtat(e))` redonne `e` pour chaque
  état atteignable (énumérés en parcourant l'arbre) ; `rejouer` ignore `{ question: 'numero_application', reponse: 'oui' }`
  et une entrée qui n'est pas un objet, et garde ce qui suit si c'est valide. `tunnel-garde.test.ts` : aller-retour
  écrire puis lire ; une valeur de version inconnue ou un JSON cassé rendent `null` ; un `sessionStorage` qui lève à
  `setItem` et à `getItem` ne fait rien lever ; `garderTunnel` fusionne sans perdre les autres champs.
- [ ] **Étape 2 : les voir échouer.**
- [ ] **Étape 3 : les fonctions.**
- [ ] **Étape 4 : le branchement.** `ParcoursNumero`, seulement quand `choixInitial === null` (la console) : état initial
  `rejouer(garde.reponses)` et choix `garde.choix` ; chaque réponse et chaque choix écrits par `garderTunnel`.
  `QuiRegleMeta` : la voie de la carte (`carte`) et la réponse de la ligne (`ligne`) de même. La page : `oublierTunnel`
  dès que le numéro est connecté. Ce que le serveur reprend (numéro attribué, retour de Stripe) garde la priorité.
- [ ] **Étape 5 : e2e.** `les réponses survivent à un aller-retour sur la page Support` : compte `non`, application `oui`,
  aller sur `/support`, revenir : `question-meme-numero` visible, `question-application-oui` en `aria-pressed="true"`.
  `un nouvel onglet repart de zéro` : nouvelle page du même contexte, `question-compte` sans réponse choisie.
- [ ] **Étape 6 : vérifier, commit local.**

### Tâche 8 : Claude et l'aide disent pareil

**Fichiers :**
- Modifier : `plugin/skills/mise-en-service/SKILL.md`, `plugin/README.md`, `scripts/plugin/faq.ts` (s'il cite les mots
  changés), `plugin/.claude-plugin/plugin.json` (version : celle d'origin plus un, lue au moment du commit)
- Modifier : les fiches trouvées à la tâche 2, en français et en anglais (`docs/aide/fiches/` et `docs/aide/fiches/en/`),
  au moins `garder-mon-application-whatsapp-business`, `numero-fourni-par-messaging-me`, `connecter-mon-numero-whatsapp`
- Modifier : `web/e2e/captures/connecter-mon-numero-whatsapp.capture.ts` et `parcours-console.capture.ts` (les
  `data-testid` et les clics), les captures régénérées
- Modifier : `features.md` (la section du tunnel) et les empreintes des fiches qui la citent, `documentation.md`
- Tests : `tests/questions-numero-vitrine.test.ts` (l'ordre des questions du README et de la skill), `tests/plugin.test.ts`,
  `tests/plugin-faq.test.ts`, `tests/aide-proposer.test.ts`, `tests/vitrine-aide.test.ts`

- [ ] **Étape 1 : la skill et le README.** L'ordre de la skill et du README : en Free, plus de question du paiement ;
  « Do you use the WhatsApp Business app? » ; plus de « Do you already have a number working in that app? » ; sous « Do
  you want to use that number? » et « How do you want to use WhatsApp? », les faits des cartes (la phrase du nom compris).
  Le test d'ordre (`tests/questions-numero-vitrine.test.ts`) suit. `npm run plugin:generer`.
- [ ] **Étape 2 : les fiches.** Chaque phrase qui cite une question changée ou retirée suit, en français et en anglais ;
  la fiche « Changer le nom et la photo » relue contre la décision 8 de la conception (rien n'y doit contredire les cartes).
- [ ] **Étape 3 : les captures.** Les deux scénarios de capture suivent le nouvel arbre et la nouvelle étape du paiement ;
  `cd web && npx playwright test -c playwright.captures.config.ts connecter-mon-numero-whatsapp parcours-console`, puis
  `node scripts/aide/captures-webp.mjs` ; chaque image changée reçoit son nouveau `?v=` par le générateur.
- [ ] **Étape 4 : la doc.** `features.md` dit le tunnel tel qu'il est (Free sans l'étape du paiement, six questions au
  plus, cartes à puces, réponses gardées dans l'onglet) ; les empreintes des fiches qui citent la section, recalculées par
  `tests/aide-proposer.test.ts` ; `documentation.md`, le paragraphe du tunnel.
- [ ] **Étape 5 : régénérer et vérifier.** `npm run vitrine:aide`, `npm run vitrine:anglais`, puis
  `npx vitest run tests/plugin.test.ts tests/plugin-faq.test.ts tests/aide-proposer.test.ts tests/vitrine-aide.test.ts
  tests/vitrine-anglais.test.ts tests/questions-numero-vitrine.test.ts` : verts.
- [ ] **Étape 6 : commit local.**

### Tâche 9 : vérifier, relire, publier

- [ ] **Étape 1 : tout, dans la copie.** `npm run typecheck`, `npm run lint`, `npx vitest run` (racine, sortie en
  fichier, `RC=$?`), `npx tsx scripts/auto-attaque.mts`, `cd web && npx tsc --noEmit -p . && npm run lint && npx vitest
  run`. Rouges comparés à ceux de la tâche 0 : aucun neuf.
- [ ] **Étape 2 : les e2e de la page, en local.** Annoncer aux sessions voisines (une suite e2e), construire et démarrer
  le serveur soi-même (`cd web && NEXT_TELEMETRY_DISABLED=1 BACKEND_URL=http://127.0.0.1:9 NODE_ENV=production sh -c 'npm
  run build && npm run start'`, port 3000 libre vérifié d'abord), puis `npx playwright test connecter-whatsapp
  qui-regle-meta choix-offre csm-tunnel demarrer accueil-connexion-sans-numero` ; le verdict se lit dans la sortie.
  Arrêter le serveur par son PID.
- [ ] **Étape 3 : les écrans, à l'œil.** Captures Playwright des étapes en Free et en Pro (ordinateur et téléphone),
  montrées à Julien avant le push.
- [ ] **Étape 4 : la relecture.** Un relecteur indépendant lit le diff du lot contre sa base (consigne : `git grep` ou
  chemins restreints, jamais de recherche récursive sur la copie). Rouges corrigés (leur test vérifié dans les deux sens) ;
  jaunes à `todo.md`.
- [ ] **Étape 5 : publier.** Rebaser la copie sur origin si elle a bougé (patch en trois voies, pages générées
  régénérées sur l'arbre fusionné), relire le `diff --stat` contre origin (uniquement le lot), annoncer, attendre qu'aucune
  CI de pair ne tourne, pousser par plomberie, lire la CI job par job (`gh run view --json jobs`). `wip.md` et le journal
  dans le même push.
- [ ] **Étape 6 : la suite en production.** Vercel publie la console et la vitrine au push. Déploiement de l'API (pour le
  CSM et les fiches) quand Julien peut l'approuver, `aide:charger` ensuite sur l'image déployée, puis le plugin
  (`gh workflow run plugin.yml --ref main`). Dire à Julien ce qui n'est pas encore en ligne.
- [ ] **Étape 7 : l'essai réel** (Méthode de livraison), par Julien.
