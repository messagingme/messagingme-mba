# Le tunnel du numéro, accompagné : conception

Date : 2026-12-17. Demandé par Julien après un passage réel sur « Connecter WhatsApp » en formule Free (captures du jour :
l'étape 2 en Free, la fenêtre de Meta « Seamlessly connect your account », l'écran du numéro vide puis rempli en GB +44
et « Phone call », l'accueil de Meta Business Suite). Cadré par deux rondes de questions le même jour (§ 2).

## 1. Pourquoi

Le tunnel de connexion du numéro est la porte d'entrée du produit, et Julien l'a trouvé confus en le parcourant :
- en Free, on lui parle d'une carte chez Meta avant même qu'il ait un numéro, alors que Free n'a de toute façon que cette
  voie (la ligne de crédit y est grisée) : la question n'apprend rien et peut faire fuir ;
- le choix de la formule est définitif à l'écran : impossible de revenir sur « Formule Free choisie » pour prendre Pro ;
- à l'étape du paiement, la carte, ses deux liens et le bouton qui répète son titre ne disent pas sur quoi cliquer ;
- les réponses des questions ont l'air de texte, pas de boutons ;
- « Avez-vous déjà l'application WhatsApp Business ? » se confond avec WhatsApp, l'application ordinaire ;
- les deux choix qui comptent (l'application ou l'API, ce numéro-là ou un autre) ne disent pas ce qu'on gagne et ce
  qu'on perd ;
- une fois la fenêtre de Meta ouverte, la personne est seule devant des écrans qu'elle ne connaît pas ;
- pour demander de l'aide, il faut quitter la page, et le tunnel repart de zéro au retour.

Le but : qu'une personne seule, sans nous, aille du choix de la formule au numéro connecté, en comprenant chaque choix
d'un coup d'œil, et qu'elle puisse nous écrire sans rien perdre quand elle bloque.

## 2. Ce que Julien a décidé (2026-12-17)

1. **Partout** : les nouveaux textes et le nouvel arbre valent aussi pour la vitrine (`/demarrer`, le guide du numéro,
   français et anglais), Claude (plugin, consignes) et l'aide. Un seul discours, les captures de l'aide refaites.
2. **La question redondante disparaît** : avec « Utilisez-vous l'application WhatsApp Business ? », la question
   « Avez-vous déjà un numéro qui fonctionne sur cette application ? » ne sert plus (qui l'utilise y a un numéro).
3. **Le mode opératoire vit dans un panneau sur le côté**, visible à côté de la fenêtre de Meta, qui s'ouvre au milieu
   de l'écran (maquette choisie : le panneau à gauche, la fenêtre de Meta au centre).
4. **La fenêtre « Écrivez-nous » ne sert que pendant la connexion du numéro** : sur « Connecter WhatsApp », et le lien
   Support de la bulle d'aide l'ouvre sur cette page au lieu de la quitter. Le reste de la console garde la page Support.
5. **La capture d'un compte Meta Business vient de Julien** (reçue le 2026-12-17 : l'accueil de Meta Business Suite du
   portefeuille « Messaging Me », et le sélecteur de portefeuilles).
6. **« Réponse sous 4 h ouvrées »**, pour toutes les formules.
7. **Les prix de Meta en chiffres** dans « Pourquoi un moyen de paiement ? », tirés de la grille que la vitrine copie
   chaque trimestre (`npm run vitrine:grille`), avec sa date.
8. **Le nom affiché est vérifié par Julien** (sur un téléphone, contact non enregistré) : avec l'application, ou en la
   gardant, les clients voient le numéro, pas le nom de l'entreprise ; par l'API, le nom de l'entreprise s'affiche à la
   place du numéro. Les cartes et la fenêtre du nom le disent tel quel. La fiche « Changer le nom et la photo » se relit
   avec le lot 1 pour ne pas dire autre chose.
9. **Les textes des cartes à puces sont validés** tels qu'au § 7.5, ligne « Vos clients voient votre numéro… » de la
   carte de l'application comprise.
10. **Les captures de la fenêtre du partenaire (ligne de crédit) viennent de Julien**, avant le lot 3, pour « J'utilise un
    numéro existant » et « J'ai besoin d'un numéro ».
11. **Le chantier se construit dans une copie à part du code** (sans branche, commits sur `main`), accordée par Julien.
12. **« Oui » au compte Meta Business mène aussi à la question de l'application** (Julien, 2026-12-17, pendant le lot 1 :
    « certains ont un compte Meta et veulent quand même faire de la coexistence », plusieurs fois vécu, la page ne leur
    montrait que l'API). Les trois réponses au compte mènent à « Utilisez-vous l'application WhatsApp Business ? » ; le
    raccourci vers l'API (« Fournissez-moi un numéro », « J'ai déjà un numéro ») disparaît, le numéro API se rejoint par
    « Par l'API » puis la question du numéro. La réponse au compte ne fait plus que préparer : ses notes, et au lot 3 la
    consigne de l'écran du portefeuille (« choisissez le vôtre » ou « créez-le ») ; changée, elle garde la suite.

Faits vérifiés pendant le cadrage :
- la franchise de Meta est de **1 000 messages de service livrés par mois et par numéro** (cerveau, « Pricing WhatsApp
  & Meta Business Agent », relu sur la page de Meta le 2026-10-29) : « 1 000 réponses gratuites par mois » est juste ;
- Meta ne prévient la page qu'à la fermeture de sa fenêtre (`FINISH`, `CANCEL` avec `current_step`, erreur) : aucune
  annonce écran par écran. Le mode opératoire ne peut pas suivre tout seul ;
- le kit de Meta ouvre sa fenêtre au centre de l'écran : un mode opératoire au centre de la page serait dessous ;
- les captures de la fenêtre de Meta existent, en français, tirées des rushes de Julien (`site/img/aide/
  numero-fourni-par-messaging-me/`, `garder-mon-application-whatsapp-business/`) ; leurs variantes `-en` sont les mêmes
  écrans en français. Les seules captures anglaises sont celles du 2026-12-17 (connexion, numéro) ;
- le serveur ne peut pas lire si une carte est posée chez Meta (`primary_funding_id` est réservé aux BSP, code 10) : le
  rappel de fin ne peut pas se cocher tout seul ;
- la fenêtre de Meta est une FENÊTRE DU NAVIGATEUR, ouverte par `FB.login`, pas un calque de la page : un clic dans la
  console ramène la console devant, et la fenêtre de Meta passe derrière (relecture de la conception, à mesurer le premier
  jour du lot 3). Tout ce que la page montre pendant qu'elle est ouverte doit donc se lire sans un clic (§ 9.2).

## 3. Buts, non-buts, anti-buts

**Buts**
- Chaque choix du tunnel se comprend d'un coup d'œil, avec un visuel quand un mot ne suffit pas.
- Free va de la formule au numéro sans parler de paiement ; la carte se dit une fois le numéro connecté.
- Pendant la fenêtre de Meta, la personne voit à côté ce qu'elle doit faire, écran par écran, selon son cas.
- Bloquée, elle nous écrit sans quitter la page, capture comprise, et nous recevons de quoi comprendre sans lui
  redemander (ses réponses, l'état de l'espace, l'historique de sa connexion, l'erreur de Meta).
- Le tunnel ne se perd plus quand on change de page dans le même onglet.

**Non-buts**
- Suivre automatiquement l'écran de Meta (impossible, § 2).
- Toucher à la fenêtre de Meta elle-même, ou au parcours de la ligne de crédit au-delà de la couleur de son bouton et de
  son mode opératoire.
- La fenêtre « Écrivez-nous » ailleurs que sur « Connecter WhatsApp », et sur `/brancher` (le lien de Claude Code :
  Claude a déjà son outil Support, `contact_support`).
- Garder les captures envoyées au support ailleurs que dans l'e-mail.
- Afficher des prix hors France.

**Anti-buts** (ce qui ferait échouer le chantier même s'il marche)
- Un panneau ou une fenêtre qui cache la fenêtre de Meta, le code de vérification, ou le bouton à cliquer.
- Une réponse choisie d'avance à un nouveau départ : seules les réponses de la personne, dans le même onglet, reviennent
  (règle du 2026-11-17, « aucune réponse pré-choisie »).
- Un nom de client (Groupama, MUTAC, CMAM…), un vrai numéro ou un pseudo dans une capture affichée.
- Une promesse de délai sans « ouvrées ».
- « Meta refuse un numéro neuf », « attendez quelques jours » ou « quitter l'application », sous quelque forme que ce
  soit (décisions du 2026-11-10, 11 et 13).
- « coexistence » dans le TEXTE D'UNE QUESTION (règle du 2026-10-30) : le mot reste permis dans une phrase d'explication,
  comme Julien l'a écrit.
- Le CSM de la console qui entoure un bouton absent, ou la vitrine qui dit autre chose que la console.

## 4. Contraintes

- La console part en production à chaque `git push` (Vercel) ; l'API attend son déploiement et l'approbation de Julien.
  Un écran qui appelle une route neuve casse dès le push : la route du lot 4 se déploie avant son écran.
- `tests/questions-numero-vitrine.test.ts`, `tests/vitrine-tunnel.test.ts` et `tests/vitrine-guide-numero.test.ts`
  tiennent la console égale à la vitrine (`scripts/vitrine/tunnel-textes.ts`), au plugin (`scripts/plugin/faq.ts`) et
  aux liens de Claude (`AIDE_NUMERO`, `src/mcp/mise-en-service.ts`).
- `web/lib/partage/tunnel-csm.ts` est une liste FERMÉE de zones du CSM, validée aussi par le serveur (`src/http/csm.ts`) ;
  `web/lib/tunnel-annonce.ts` annonce chaque question au panneau du CSM (`tests/csm-tunnel.test.ts`).
- La console n'a qu'une modale (`web/components/Modale.tsx`, `tests/web-formes.test.ts`), une famille d'icônes
  (`tests/web-icones.test.ts`), le vouvoiement (`tests/web-vouvoiement.test.ts`), le français et l'anglais partout.
- Les e2e Playwright cherchent des textes exacts (`web/e2e/connecter-whatsapp.spec.ts`, `qui-regle-meta.spec.ts`,
  `choix-offre.spec.ts`, `csm-tunnel.spec.ts`) et ne tournent qu'en CI.
- Une fonction livrée embarque sa doc (`documentation.md`, `features.md` et les empreintes de ses fiches), ses fiches
  d'aide (publiques : `vitrine:aide`, anglais, `aide:charger` après le déploiement), ses captures (`aide:captures`), le
  plugin (version montée, publication après l'API) et le CSM.
- Pas de cadratin ni de demi-cadratin dans les textes.
- Le dossier partagé a des commits de retard sur origin et porte le travail non commité d'autres sessions
  (`src/server.ts`, `src/config.ts`, `src/mcp/*`) : le chantier se construit dans une copie à part du code (accordée par
  Julien le 2026-12-17), publiée par plomberie.

## 5. Approches

**Les visuels.**
- (retenue) De vraies captures (celles de l'aide, celles de Julien), affichées par la console, qui dessine elle-même
  ronds et flèches par-dessus (positions en pourcentage de l'image) ; l'iPhone et la liste de conversations WhatsApp
  dessinés en code, au style de l'iPhone de la vitrine (châssis en titane, îlot). Une image sert aux deux langues, un
  repère se déplace sans refaire l'image.
- (écartée) Des images aux ronds incrustés : une par langue et par cas, à refaire au moindre déplacement.
- (écartée) Les vidéos de l'aide : trop lourdes pour se lire d'un coup d'œil, et sans le cas de la personne.

**Le mode opératoire.**
- (retenue) Une source unique par cas (`web/lib/partage/mode-operatoire.ts` : écrans, consignes, capture, repères), lue
  par un panneau de la console ; Claude et l'aide pourront la lire ensuite.
- (écartée) Afficher la page d'aide du cas dans le panneau : ses écrans ne suivent pas les réponses de la personne.

**Le support.**
- (retenue) Une route neuve à côté de l'actuelle, `POST /tenants/:tenantId/support/connexion`, qui reçoit message,
  captures (trois au plus) et contexte du navigateur ; le serveur y joint l'état de l'espace et l'historique de connexion,
  et envoie le tout à la boîte du support, captures en pièces jointes.
- (écartée) Élargir `POST /tenants/:tenantId/support` : son corps est partagé avec l'outil `contact_support` de Claude
  (`corpsSupport`, parité des champs), et sa limite de taille devrait grandir pour toutes ses demandes.
- (écartée) Une adresse e-mail en lien `mailto:` : ni capture, ni journal, ni compte authentifié.

**L'arbre.** Une seule voie : les textes changent à leur source (`web/lib/questions-numero.ts`,
`scripts/vitrine/tunnel-textes.ts`, le réducteur `web/lib/parcours-numero.ts`), puis vitrine, plugin, CSM et aide sont
régénérés ; les tests de parité disent ce qui n'a pas suivi.

## 6. Repères dans le code d'aujourd'hui

- Page : `web/app/connecter-whatsapp/page.tsx` (la formule `ChoixOffre`, puis `QuiRegleMeta`, qui monte
  `ParcoursNumero`). `/brancher` monte `ParcoursNumero` avec un choix déjà fait.
- `web/components/QuiRegleMeta.tsx` : l'étape du paiement (`QUESTION_PAIEMENT`), l'état de la ligne de crédit, le fil de
  la ligne (`FilLigne`), « Connecter mon numéro » de la ligne.
- `web/components/ParcoursNumero.tsx` : les questions (`Question`, `QuestionDeploiement`, `Bulle`), les issues, le
  bouton de la fenêtre de Meta (`ouvrir-fenetre-meta`, `ouvrir-fenetre-coexistence`), le code du numéro fourni.
- `web/lib/parcours-numero.ts` : le réducteur de l'arbre ; `web/lib/questions-numero.ts` : tous les textes.
- `web/lib/connexion-numero.ts` : la connexion (`busy`, `error`, `erreurMeta`, `validation`, `contactPerdu`,
  `peutEtreBloquee`) et le journal du parcours (`signalerEtape`).
- `web/components/BoutonAide.tsx` : la bulle d'aide, son lien « la page Support » (`aide-recours`).
- `src/http/support.ts` et son câblage `depsSupport` (`src/index.ts`) ; `contexteDeLEspace` dans
  `src/mcp/outils-prerequis.ts` (ce que joint `contact_support`) ; le journal du parcours
  (`web/lib/partage/parcours-connexion.ts`, l'onglet Connexions de `/ops`).
- `ETAPES_CARTE_META` (`web/lib/partage/etapes-meta.ts`) : poser sa carte chez Meta, en cinq étapes, lues par l'Accueil.
- `site/outils/grille-whatsapp.json` : la grille de Meta datée (`scripts/vitrine/grille-whatsapp.ts`).

## 7. Lot 1 : le tunnel

### 7.1 La formule

Sur « Formule Free choisie » (l'étape 1 faite), un bouton discret **« Changer de formule »** rouvre les quatre cartes
(`ChoixOffre`) à sa place : la formule gardée dans l'onglet (`mba.formule`) s'efface. Rien pour une formule payée (Pro
souscrit, essai commencé) : on n'y revient pas d'ici. Vaut aussi pour un espace Free arrivé sur la page hors du tunnel de
`/demarrer` (son étape 1 dit déjà « Formule Free choisie »).

### 7.2 Free : pas d'étape du paiement, la carte à la fin

- Console : quand l'état de la ligne est `free`, `QuiRegleMeta` ne pose pas « Quelle solution pour payer vos messages
  Meta ? » ; l'étape suivante, « Connecter votre numéro chez Meta », vient directement après la formule (numérotée 2).
- Vitrine : la réponse Free de « Quelle formule voulez-vous ? » mène à « Avez-vous un compte Meta Business ? »
  (`compte`), plus à `paiement`.
- **À la fin** : sur l'écran « Votre numéro WhatsApp est connecté », pour tout numéro que la ligne de crédit ne paie pas
  (Free, ou Pro avec sa carte), un bloc titré, aux mots de Julien (2026-12-17, sur l'écran de production), **« Ce qu'il
  vous reste à faire pour envoyer des messages via l'API : mettre un moyen de paiement »** : une phrase (sans carte, vos
  modèles ne partent pas ; vos réponses dans les 24 h, si), pour un numéro qui garde l'application « Les messages que vous
  envoyez depuis l'application WhatsApp Business restent gratuits. » (la coexistence se lit au compte), les étapes
  `ETAPES_CARTE_META`, le lien « Pourquoi un moyen de paiement ? » (la fenêtre du lot 2) et le guide en images
  (`/aide/payer-meta-poser-votre-carte/`). En Free, il remplace les deux rangées du paiement, donc plus rien de la ligne de
  crédit ; ailleurs, il s'ajoute au-dessus d'elles.

### 7.3 L'étape du paiement (Pro, Business, Entreprise)

Chaque voie sur une rangée : **le bouton à gauche, ce qu'il faut savoir à droite** (maquette ci-dessous). Le bouton porte
le titre de la voie ; à côté, une phrase et les liens qui ouvrent les fenêtres du lot 2. La carte qui répétait le titre
disparaît.

```
Étape 2  Quelle solution pour payer vos messages Meta ?
         Eh oui, Meta facture chaque modèle que vous envoyez

 [ Je mettrai un moyen de paiement (Visa / Mastercard)   Vous le poserez après la connexion, avant vos
   sur mon compte Meta Business ]                        premiers modèles.
                                                         (?) Pourquoi un moyen de paiement ?
                                                         (?) Qu'est-ce qu'un compte Meta Business ?

 [ Ligne de crédit ]                                     Vous prépayez vos messages chez Messaging Me, sans
                                                         carte chez Meta : 30 € par numéro et par mois.
                                                         (l'état de la ligne et son geste, comme aujourd'hui)
```

- Le titre de la voie de la carte devient **« Je mettrai un moyen de paiement (Visa / Mastercard) sur mon compte Meta
  Business »** (futur : la carte se pose après la connexion), partout où il est cité (`QUESTION_LIGNE_NUMERO.application`
  le cite déjà par sa source).
- Les états de la ligne de crédit (grisée, sur demande, « Prendre l'option », en attente, active, arrêtée) et leurs
  textes validés ne changent pas ; seule leur place change.
- Après le choix, la voie choisie reste en évidence et l'autre passe en retrait, comme aujourd'hui.

### 7.4 Les questions

- **Des boutons qui se voient** : une réponse pas encore choisie a l'air d'un bouton (bord de la couleur de la marque,
  texte en gras, survol rempli, largeur minimale) ; la réponse choisie est pleine ; les autres passent en retrait mais
  restent cliquables. Vaut pour toutes les questions de l'arbre.
- **« Avez-vous un compte Meta Business ? »** : à côté des boutons, le lien « Qu'est-ce qu'un compte Meta Business ? »,
  qui ouvre sa fenêtre (lot 2). Le reste ne change pas (notes de Non et de « Je ne sais pas »).
- **« Utilisez-vous l'application WhatsApp Business ? »** remplace « Avez-vous déjà l'application WhatsApp Business ? ».
  La bulle de « WhatsApp Business » reste (logo, App Store, Google Play), et l'iPhone du lot 2 s'affiche à côté de la
  question (dessous au téléphone).
- **« Oui » au compte Meta Business ne mène plus à l'API** (décision 12) : les trois réponses mènent à la question de
  l'application ; l'étape `issue_api`, l'issue `api` de la vitrine et le bouton `choix-fourni` disparaissent.
- **L'arbre sans « Avez-vous déjà un numéro qui fonctionne sur cette application ? »** :
  - Oui : « Voulez-vous utiliser ce numéro-là ? » ;
  - Non : « Comment voulez-vous utiliser WhatsApp ? » (variante `sans`, l'application à installer si on la choisit).
  La variante `vide` (l'application sans numéro dedans) disparaît avec elle, dans le réducteur, la vitrine
  (`deploiement-application`), le CSM et Claude. Le guide de la vitrine « en 7 questions » en compte une de moins.

### 7.5 Les cartes à puces

Les deux choix qui engagent deviennent deux cartes, chacune avec sa réponse dessous (le bouton garde son libellé court).
Puces vertes pour ce qu'on gagne, grises barrées pour ce qu'on n'a pas. Textes d'après les mots de Julien, validés par lui
le 2026-12-17 :

**« Voulez-vous utiliser ce numéro-là ? »**
- *Oui, ce numéro-là* :
  - Vous continuez à parler à vos clients depuis l'application WhatsApp Business.
  - Vous automatisez aussi vos messages (envois et réponses) avec Messaging Me.
  - (non) Vos clients voient votre numéro, pas le nom de votre entreprise.
  - En pied : « Messaging Me relie votre numéro de l'application à l'API officielle de WhatsApp, par la coexistence de
    Meta. »
- *Non, un autre numéro* : « Vous choisirez ensuite : un 2e compte dans l'application, ou l'API officielle. »

**« Comment voulez-vous utiliser WhatsApp ? »**
- *Avec l'application WhatsApp Business* (ou *Un 2e compte dans l'application WhatsApp Business*, variante `second`) :
  - Vous utilisez l'application au quotidien pour répondre et envoyer vos messages.
  - Vous automatisez aussi vos envois et vos réponses avec Messaging Me.
  - (non) Vos clients voient votre numéro, pas le nom de votre entreprise. (Ajoutée par symétrie avec la carte « ce
    numéro-là », gardée par Julien.)
  - Variante `second` : « Une application WhatsApp Business porte deux comptes au plus. »
- *Directement par l'API officielle* :
  - Toutes vos réponses et vos envois se font dans Messaging Me.
  - Le nom de votre entreprise s'affiche à la place du numéro. Lien « Voir » : la fenêtre du nom (lot 2).
  - (non) Pas d'application pour répondre depuis votre téléphone.

La bulle « Ce que ça change » disparaît : ses faits (listes de diffusion et message d'absence perdus, ouvrir l'application
toutes les deux semaines, la carte chez Meta) restent dans la fiche « Garder mon application WhatsApp Business », vers
laquelle chaque carte de l'application garde un lien « En savoir plus ». `NOTE_CARTE_APPLICATION` reste sous les issues qui
gardent l'application, comme aujourd'hui.

### 7.6 Le tunnel gardé

Les réponses de la personne (la voie du paiement, les réponses de l'arbre, le choix ouvert : numéro fourni, son numéro,
garder l'application) s'écrivent dans la mémoire de l'onglet (`sessionStorage`, une clé par espace), sous forme de la
LISTE des réponses données, rejouée dans le réducteur au retour : un état impossible ne peut pas revenir, même si l'arbre a
changé entre-temps. Aller sur Support, sur l'aide ou sur une autre page puis revenir reprend là où on était. Un nouvel
onglet repart de zéro (règle du 2026-11-17). La clé s'efface une fois le numéro connecté. Ce qui se reprend déjà par le
serveur (numéro attribué, paiement en cours) garde la priorité.

### 7.7 Partout

Le lot touche, dans le même commit (les tests de parité l'exigent) :
- console : `questions-numero.ts`, `parcours-numero.ts` et son test, `ParcoursNumero`, `QuiRegleMeta`, la page ;
- vitrine : `scripts/vitrine/tunnel-textes.ts` (français et anglais), les pages générées (`/demarrer`, le guide du numéro,
  et les pages qui portent le tunnel, Shopify et SaaS), le portugais n'ayant pas de tunnel. La vitrine prend les TEXTES,
  l'ARBRE et les CARTES À PUCES (ses `voies` ont déjà des `plus` et des `moins`), et ses bulles sont réécrites aux mêmes
  faits ; les VISUELS (boutons restylés, iPhone, fenêtres du lot 2, lien « Voir ») restent à la console dans ce chantier,
  leur version HTML statique étant un lot à part si Julien la veut (choix de conception, relecture du 2026-12-17) ;
- Claude : la skill `mise-en-service`, le README et la FAQ du plugin (`scripts/plugin/faq.ts`, `npm run plugin:generer`),
  `AIDE_NUMERO` si un lien change ; version du plugin montée, publication après l'API ;
- CSM : `tunnel-csm.ts` (plus de `numero-application`), `tunnel-annonce.ts`, ses textes, et la validation du serveur
  (`src/http/csm.ts`) : l'API se déploie avec ou avant l'écran ;
- aide : les fiches qui citent les questions (garder l'application, numéro fourni, connecter mon numéro, le guide), leurs
  captures de la console refaites (`aide:captures`), `vitrine:aide`, anglais, `aide:charger` après le déploiement ;
- doc : `features.md` (et les empreintes des fiches), `documentation.md`, le journal ;
- e2e : chaque texte changé cherché dans `web/e2e` et `tests/`, corrigé dans le même commit.

## 8. Lot 2 : les fenêtres d'explication

Chacune est une `Modale`, ouverte d'un lien « (?) … » ; texte court, visuel dominant, un lien vers la fiche d'aide qui
détaille. Toutes en français et en anglais.

### 8.1 « Pourquoi un moyen de paiement ? »

```
 Pourquoi un moyen de paiement ?
 Meta facture les messages que votre entreprise envoie, sur la carte de votre compte Meta Business.

 VOUS ÉCRIVEZ EN PREMIER : un modèle, validé par Meta
 [ Marketing        ]  [ Utilitaire          ]  [ Authentification ]
 [ promo, relance   ]  [ confirmation, rappel]  [ code de connexion]
 [ 0,0712 €         ]  [ 0,0248 €            ]  [ 0,0248 €         ]

 VOTRE CLIENT VOUS ÉCRIT : vous répondez dans les 24 h
 [ 1 000 réponses gratuites par mois et par numéro, puis 0,0248 € la réponse ]

 Sans carte, vos modèles ne partent pas ; vos réponses dans les 24 h, si.
 Tarifs de Meta en France au <date de la grille>.        Poser votre carte, pas à pas  ->
```

- Les prix : la grille de la vitrine (`site/outils/grille-whatsapp.json`, marché de la France), lue par la console depuis
  une copie que `npm run vitrine:grille` écrit en même temps, tenue égale par un test (la console ne lit pas `site/` à la
  construction). Les chiffres ci-dessus sont ceux du 2026-10-01, à titre d'exemple.
- Le service se paie au-delà de la franchise, au prix de la grille ; un message de l'agent de Meta n'a pas de franchise
  (dit seulement s'il le faut, sans chiffre de plus).
- Hors Free, une ligne de plus : « Ou la ligne de crédit : vous prépayez chez Messaging Me, sans carte chez Meta. »
- Lien : `/aide/payer-meta-poser-votre-carte/` (anglais : `/en/help/…`, la source `AIDE_PAYER_META`).

### 8.2 « Qu'est-ce qu'un compte Meta Business ? »

- La capture de Julien (l'accueil de Meta Business Suite du portefeuille « Messaging Me »), **recadrée sur le haut** :
  le menu de gauche, la couverture, le nom. Sans la liste « To-do » (un pseudo et un commentaire de tiers), sans sa photo.
  Un rond sur « Messaging Me / Portfolio » (le portefeuille, c'est le compte), une flèche sur le menu.
- Trois lignes : le compte de votre entreprise chez Meta, sur business.facebook.com (l'ancien Business Manager) ; il réunit
  votre page Facebook, votre Instagram, vos publicités et votre compte WhatsApp ; pas de compte ? la fenêtre de Meta vous
  le fait créer en chemin.
- Lien : `/aide/ce-qu-il-faut-chez-meta/` (source `AIDE_COMPTE_META_BUSINESS`).
- La seconde capture (le sélecteur de portefeuilles) n'est pas publiée : elle nomme des clients.

### 8.3 Le nom de l'entreprise

Ouverte du lien « Voir » de la carte de l'API : deux téléphones côte à côte, la liste des conversations de WhatsApp vue par
un client. À gauche « Avec l'application » : la conversation s'appelle `+33 6 39 98 12 34` ; à droite « Par l'API » :
« Boulangerie Martin » (numéro de fiction ARCEP, nom inventé). Sous les deux : « Le nom affiché se choisit chez Meta, qui
le relit. »

### 8.4 L'iPhone de WhatsApp Business

Un iPhone dessiné (châssis en titane, îlot, heure 9:41, fond d'écran), une grille d'icônes neutres, et deux icônes
nommées : **WhatsApp**, barrée d'une croix rouge, et **WA Business** (le nom sous l'icône sur iPhone), entourée d'un
anneau qui pulse. Légende dessous : « L'icône avec un B : WhatsApp Business » / « Pas WhatsApp, l'application ordinaire ».
Sans animation pour qui la refuse (`prefers-reduced-motion`). Le logo de WhatsApp Business est celui de la console
(`/logos/whatsapp-business.png`) ; celui de WhatsApp est à ajouter (SVG officiel).

## 9. Lot 3 : la fenêtre de Meta accompagnée

### 9.1 Le bouton

Les boutons qui ouvrent la fenêtre de Meta (`ouvrir-fenetre-meta`, `ouvrir-fenetre-coexistence`, « Connecter mon
numéro » de la ligne de crédit), sur la console comme sur `/brancher` :
- à faire : bleu, « Ouvrir la fenêtre de Meta » (inchangé) ;
- fenêtre ouverte, puis validation : **orange**, « Fenêtre de Meta ouverte » puis le texte de validation actuel ;
- après une erreur, une annulation ou un contact perdu : **rouge**, « Rouvrir la fenêtre de Meta », le message d'erreur
  et l'aide de Meta dessous comme aujourd'hui ;
- connecté : la page passe à « Votre numéro WhatsApp est connecté », comme aujourd'hui.
Deux variantes de plus au bouton de la console (attente, erreur), aux couleurs `alerte` et `danger` du thème.

### 9.2 Le panneau du mode opératoire

- Il s'ouvre au clic sur le bouton, en même temps que la fenêtre de Meta ; il reste tant qu'elle est ouverte, et après une
  erreur (pour réessayer guidé) ; il se ferme à la connexion, ou par « Masquer ». Un lien « Revoir les étapes de Meta »
  le rouvre.
- Ordinateur (à partir de 1 024 px) : fixé à gauche de l'écran, sur toute la hauteur, environ 360 px de large, par-dessus
  la barre de navigation le temps de la connexion. Téléphone : la fenêtre de Meta prend tout l'écran, le panneau se range
  sous le bouton, dans la page.
- En tête : « Dans la fenêtre de Meta » et le cas (votre numéro fourni, votre numéro, votre application gardée…).
- 🔴 **AUCUN CLIC NÉCESSAIRE TANT QUE LA FENÊTRE DE META EST OUVERTE** (§ 2, relecture du 2026-12-17) : un clic dans la
  console la ferait passer derrière. Tous les écrans du cas sont dépliés, l'un sous l'autre, et se lisent à la molette (le
  défilement ne ramène pas la page devant, sur Windows comme sur macOS) ; chaque capture est lisible à la taille du
  panneau, sans agrandissement ; pas d'étape « J'y suis ». L'agrandissement d'une capture n'existe que fenêtre fermée.
- Chaque écran : numéro, titre, la consigne en une ou deux lignes (le geste en gras, les libellés de Meta entre
  guillemets, en français et en anglais), la capture avec ses repères (ronds, flèches).
- **Le code en direct** : sur le cas du numéro fourni, l'écran « Le code » montre le code dès qu'il arrive (le même que
  l'encadré « Le code s'affichera ici », que la fenêtre de Meta cache), avec le point qui pulse en attendant, sans un clic.
- Une ligne en haut : « La fenêtre de Meta a disparu ? Elle est passée derrière : retrouvez-la dans la barre des tâches
  (ou Alt+Tab, Cmd+Tab sur Mac). »
- En pied : « Bloqué ? Écrivez-nous (réponse sous 4 h ouvrées) », qui ouvre la fenêtre du lot 4. Le cliquer est un choix
  d'arrêter : la fenêtre de Meta passe alors derrière, ce que le lien dit.
- Premier jour du lot 3 : mesurer, sur Chrome et Edge sous Windows, que le clic sur la page fait bien passer la fenêtre
  de Meta derrière et que la molette ne le fait pas ; si la mesure contredit, revenir à Julien avant de construire.
- Source : `web/lib/partage/mode-operatoire.ts`, un tableau par cas : écrans `{ cle, titre, consigne, capture { fr, en? },
  reperes[] }`, un repère étant un cercle `{ x, y, l, h }` ou une flèche `{ x1, y1, x2, y2 }` en pourcentage de l'image.
  Les captures dans `web/public/mode-operatoire/` (WebP).

### 9.3 Les écrans par cas

D'après les fiches d'aide, qui les ont tirés des rushes de Julien :

| Cas | Écrans |
|---|---|
| Numéro fourni, par la fenêtre de Meta (`fourni`) | Se connecter (« Continuer ») ; Votre numéro (« Créez-en un » / « Enter a new phone number », GB +44, les chiffres après +44, **« Appel téléphonique » / « Phone call »**, Suivant) ; Le code (en direct) ; Portefeuille business et compte WhatsApp (choisir, ou « Créez un portefeuille business ») ; Votre entreprise (s'il est nouveau) ; Autoriser Messaging Me ; Terminer |
| Son numéro, par l'API (`apporte`) | Les mêmes, avec son numéro et son pays, « Message texte » ou « Appel », le code reçu sur son téléphone |
| Garder l'application (`coexistence`) | Se connecter ; Votre numéro (celui de l'application) ; Vérifier votre profil ; Portefeuille ; Votre entreprise ; Relier l'application (sur le téléphone : Paramètres, Compte, Plateforme Business, puis scanner le code QR) ; Confirmer le compte ; Accepter le partage ; Terminer |
| Numéro fourni dans l'application (`fourni_application`) | Avant la fenêtre : l'ajouter dans l'application (le code s'affiche sur la page) ; puis les écrans de `coexistence` |
| Ligne de crédit (`parLaLigne`, son numéro ou le nôtre) | La fenêtre du partenaire, qui diffère de celle du film : ses écrans d'après les captures de Julien (avant le lot 3) |

Captures disponibles : numéro (fourni), portefeuille, terminer (fourni) ; les neuf de la coexistence ; connexion et numéro
en anglais (Julien, 2026-12-17). À tirer des rushes (`~/messagingme-videos/videos/aide-numero-fourni-meta/`,
`aide-garder-application/`) : la connexion en français, l'écran du code, le formulaire de l'entreprise (vus dans les
planches `code-tuiles.png` et `bm-tuiles.png`), l'autorisation. La fenêtre du partenaire (ligne de crédit) : les captures
de Julien, attendues avant le lot 3, pour ses deux réponses. En anglais, faute de capture anglaise, la capture française
avec la consigne anglaise et les libellés anglais de Meta.

## 10. Lot 4 : l'aide pendant la connexion

### 10.1 La fenêtre « Écrivez-nous »

- Ouverte par : un lien « Besoin d'aide ? Écrivez-nous » sous la zone de la fenêtre de Meta et en pied du panneau du lot 3 ;
  sur `/connecter-whatsapp`, le lien « la page Support » de la bulle d'aide (`aide-recours`) l'ouvre au lieu de quitter la
  page (un événement de fenêtre que la page écoute ; sans écouteur, le lien mène à `/support` comme aujourd'hui).
- Contenu : « Écrivez-nous », **« Réponse sous 4 h ouvrées »**, à l'adresse du compte ; un champ « Où bloquez-vous ? » ;
  les captures : coller (Ctrl+V), glisser, ou « Ajouter une capture », trois au plus, vignettes avec retrait ; un dépliant
  « Ce que nous joignons » qui liste ce qui part avec le message ; « Envoyer ». Envoyé : « Message envoyé. Nous vous
  répondons sous 4 h ouvrées, à <adresse>. »
- Les images se réduisent dans le navigateur (1 600 px au plus, JPEG ou WebP) avant l'envoi.

### 10.2 Ce qui part avec le message

- Du navigateur (déclaré, donc donné tel quel à l'équipe) : les réponses du tunnel, le cas ouvert, la formule, le dernier
  état de la connexion (erreur, code de Meta, écran où Meta a fermé, contact perdu), la langue, le navigateur
  (`userAgent`), la taille de l'écran, la page.
- Du serveur (lu par lui, jamais pris du corps) : l'état de l'espace (la lecture de `get_setup_state`, comme
  `contact_support`), et l'historique de connexion de l'espace (les étapes du journal du parcours, celles de l'onglet
  Connexions de `/ops`, sur 30 jours).
- L'envoi entre lui-même au journal du parcours (`numero.support_ecrit`), pour que la frise de `/ops` le montre.

### 10.3 La route

`POST /tenants/:tenantId/support/connexion`, classe `tenant` (garde et `etapeEspace` posées au montage, comme la route du
support) :
- corps lu par Zod (`safeParse`) : `message` (1 à 5 000 caractères), `captures` (0 à 3 : `nom`, `type` parmi png, jpeg,
  webp, `donnees` en base64, 2 Mo au plus une fois décodée), `contexte` (un objet borné, chaque champ un texte court) ;
- chaque image vérifiée par sa signature (les premiers octets), pas par le type déclaré ;
- limite de corps propre à la route (de l'ordre de 9 Mo), plafond de cinq demandes par minute et par personne ;
- sujet « [Support MBA] [Connexion du numéro] <nom de l'espace> », « [Prioritaire, Business] » comme la route du support ;
  réponse à l'adresse du compte lue en base ;
- e-mail par Resend à `SUPPORT_TO`, captures en pièces jointes (le client Resend du dépôt gagne les pièces jointes) ;
- refus et pannes : 422 avec un message affichable, comme la route du support, journalisés avant d'être masqués.

### 10.4 L'ordre de déploiement

La route d'abord (déploiement de l'API, approuvé par Julien), puis l'écran : une API d'avant ignorerait les captures sans
rien dire. L'écran tolère une route absente (404) en proposant la page Support.

## 11. Méthode et essai réel

- Construction en direct, lot par lot, chacun relu par un relecteur indépendant en fin de lot (rouge = ce qui casse la
  production) ; pas de boucle automatique, l'interface se juge à l'œil. Le lot 4 touche un chemin de production (un envoi
  d'e-mail, une route qui reçoit des fichiers) : son diff se relit avec le même soin qu'un webhook.
- Essai réel qui clôt le chantier, sur un espace de test en production : Julien parcourt le tunnel en Free (sans étape du
  paiement, « Changer de formule », la carte à la fin) et en Pro (l'étape du paiement et ses deux fenêtres), répond
  « Utilisez-vous l'application… ? » (iPhone), ouvre la fenêtre de Meta (bouton orange, panneau à côté, le code dans le
  panneau sur le numéro fourni), la ferme (bouton rouge), puis écrit au support avec une capture collée : l'e-mail arrive à
  la boîte du support avec la capture, ses réponses et l'historique de sa connexion. Plus `/demarrer` en Free sur la
  vitrine.

## 12. Choix de conception à vérifier par Julien en lisant

- Le panneau sans clic tant que la fenêtre de Meta est ouverte (§ 9.2), et la ligne qui dit où la retrouver.
- Les visuels restent à la console ; la vitrine prend textes, arbre, cartes à puces et bulles réécrites (§ 7.7).
- Le tunnel gardé dans l'onglet seulement (`sessionStorage`), un nouvel onglet repartant de zéro (§ 7.6).
- « Changer de formule » seulement depuis Free ; une formule payée ne se défait pas d'ici (§ 7.1).
- Le rappel de la carte aussi pour un Pro connecté avec sa carte, au-dessus de ses rangées (§ 7.2).
- La bulle « Ce que ça change » remplacée par les cartes, ses faits renvoyés à la fiche par « En savoir plus » (§ 7.5).
- Le support : une route neuve plutôt que la route actuelle élargie ; l'envoi inscrit au journal du parcours (§ 10).
- Les prix de la grille lus par la console depuis une copie écrite par `vitrine:grille`, tenue égale par un test (§ 8.1).

## 13. Laissé au constructeur

- Le découpage interne des composants (fenêtres, iPhone, panneau, cartes à puces), les noms des fichiers neufs.
- Les classes exactes des boutons visibles et des états orange et rouge, dans le respect de `Bouton` et des tests de forme.
- La copie de la grille pour la console (forme du fichier, son test d'égalité).
- Les positions des repères sur chaque capture, et le recadrage de la capture de Julien.
- La forme du contexte envoyé au support, dans les bornes du § 10.3.
- L'ordre des commits dans un lot, et la place de chaque texte dans `documentation.md` et `features.md`.
