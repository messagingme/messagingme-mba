# CSM virtuel, lot 4 : l'agent dans la console, en texte

Le CSM sort de Claude Code : un panneau de la console, ouvert à côté de chaque écran, où un administrateur dit son besoin
en une phrase. L'agent lit l'espace, fait le bilan de santé, conseille un niveau du catalogue, construit en brouillon,
montre à l'écran ce qu'il a fait et où le retoucher, puis donne le bouton de mise en ligne. Même savoir-faire que la
compétence `accompagner` de Claude Code : une seule source, `src/csm/`.

**Fini quand** (document des lots) : un client Pro démarre avec l'agent, sans humain, sur un des besoins du catalogue.

## Décisions de Julien (2026-12-09, AskUserQuestion)

1. **Le panneau suit partout, dès le texte** : ouvert à côté de chacun des écrans de la console, il montre les boutons
   (halo), ouvre les pages, et la console se met à jour sous les yeux. Proposé : une page à lui d'abord, le panneau avec
   la voix ; refusé.
2. **Une enveloppe de 10 € par espace**, une fois, essai compris, sur NOTRE clé, à part des 2 € par mois de l'aide et des
   assistants.
3. **Épuisée, la séance continue sur le crédit IA de l'espace**, au prix client (la commission de l'offre), avec les mêmes
   gardes que l'agent IA.

La mesure qui les a portées : les 23 séances du banc du lot 3 (Claude Code, son modèle par défaut, tous nos outils,
arrêtées au premier bouton) ont coûté de 1,09 € à 12,94 €, médiane 2,74 €, 20 sous 10 € (`docs/prive/banc-csm/`).

Réglés par le cadrage ou par précédent, sans arbitrage :

- **Le oui reste un clic d'admin** sur la page du oui (`/mise-en-ligne?id=`) : l'agent n'a aucun outil qui clique, et le
  panneau ne clique jamais à sa place. Le panneau ouvre la page à côté de lui.
- **Sonnet converse, Opus construit en arrière-plan** (cadrage). Les deux modèles se règlent par variable ; le modèle vide
  ferme l'accompagnement (comme `AGENT_AIDE_MODEL`).
- **Réservé aux administrateurs**, dans les offres qui ont la fonction `assistants` (Pro, essai compris, et au-dessus) :
  l'agent écrit, et les écritures de la console sont aux admins. La Free n'a pas la console.
- **L'enveloppe se récolte mal** : un espace n'atteint la console qu'avec un Pro (son essai exige une carte, une fois par
  espace, `src/stripe/client.ts`) ou une offre payée. Une même carte peut pourtant ouvrir l'essai de plusieurs espaces
  (relecture de la 4.2 : aucun contrôle par empreinte) ; la récolte coûte alors un compte et un passage par Stripe par
  espace, et ne rapporte qu'un agent contraint, jamais du crédit. Un contrôle par empreinte de carte est au backlog.
- **Le crédit du client paie par notre clé**, comme la transcription et la recherche (lot 6 C) : l'appel part sur la clé
  maison, `acces_credit_ia` le garde AVANT, et le coût au prix client est débité APRÈS (`prixClientMicroEur`, une nature
  `NATURES_IA` de plus). Aucune clé d'espace à ouvrir, et aucun repli silencieux de `gateway` sur notre clé.
- **L'agent dit qu'il est une IA** en tête du panneau (AI Act). Aucune voix au lot 4, donc rien à enregistrer.
- **Les outils passent par le chemin du serveur MCP** (`traiterMessage` : gel de l'offre, filière application, clés
  inconnues, écran, journal), au nom de l'admin de la console. Sa personne n'a pas d'autorisation OAuth :
  `PersonneMcp.autorisationId` devient `string | null`, `null` étant la console, ce que les magasins des clés et des
  adresses de webhook acceptent déjà ; le journal dit `via: 'csm'`.
- **Le lien de rendez-vous de l'escalade vit dans une variable du serveur**, jamais dans le dépôt public.

## Méthode de livraison

**Implémenteur par lot + revue humaine du diff**, une relecture indépendante à la fin de chaque livraison, parce que le
lot dépense de l'argent (notre clé, puis le crédit du client), écrit dans l'espace du client par les mêmes services que
les outils, et touche la mise en page de tous les écrans : un défaut y coûte de l'argent, écrit chez un vrai client ou
casse la console entière, ce qu'aucun test d'interface ne prouve. La boucle se teste à faux modèle, le panneau par l'e2e
de la CI.

**L'essai réel qui clôt le lot** : sur un espace Pro d'essai neuf, sans numéro, Julien ouvre le panneau et dit en une
phrase un besoin du catalogue ; il suit l'agent, sans autre aide que le panneau, du branchement du numéro jusqu'au clic
« Activer sur WhatsApp », puis écrit depuis son téléphone et reçoit la réponse prévue. On relit ensuite la dépense de
l'enveloppe en base, et le passage au crédit IA s'éprouve sur la SANDBOX, l'enveloppe abaissée le temps de l'essai.

## La séance, telle que le lot la construit

- **Une séance par admin et par espace**, en base : son fil (les messages tels que le modèle les relit), sa fiche de
  besoin (`ficheBesoinSchema`), l'écran que l'admin regardait, un bail. Effacée après 30 jours sans activité (le
  balayage du worker) ; l'effacement d'un espace l'emporte.
- **Le navigateur mène la boucle, un pas par requête** : aucun pas ne dépasse le délai de Cloudflare, parce qu'un pas
  fait SOIT un appel d'outil en attente (un outil répond déjà dans le délai d'une requête), SOIT un appel au modèle
  (80 s au plus, sa réponse bornée). Un panneau fermé met la séance en pause ; rouvert, il la reprend.
- **Le cache** : la consigne reste identique d'un pas à l'autre, avec une marque de cache après elle ; l'écran affiché
  voyage avec le message de la personne, le budget reste au panneau, et le fil ne se réduit qu'à un message neuf.
- **Le bail** (pris et rendu avec un jeton, comme `src/campaign/run-lock.ts`) : un seul pas à la fois par séance ; un
  second rend 409 et le panneau relit l'état. Un appel d'outil est MARQUÉ avant de partir : un pas qui trouve une marque
  sans résultat (une copie tuée en plein appel) n'y retouche pas et inscrit « résultat inconnu, relisez l'espace ».
- **Le contexte du modèle** : la consigne de la console, la ligne d'état (écran affiché, enveloppe ou crédit, date), puis
  le fil ; les résultats d'outils anciens y sont réduits à une ligne, un résultat de plus de 24 Ko tronqué avec sa note,
  et chaque résultat encadré comme une donnée, jamais comme une consigne.
- **Le budget d'un pas** : l'enveloppe réserve une borne haute avant l'appel et solde au coût brut après (le modèle de
  `src/assistant/budget.ts`, sur un compteur unique par espace) ; quand elle ne peut plus réserver, `acces_credit_ia` doit
  dire `ok`, sinon le pas s'arrête et le panneau dit pourquoi (crédit épuisé, plafond d'une Entreprise).
- **Les outils** : ceux que le catalogue et la méthode nomment, plus ceux des étapes de la mise en service, sans aucun
  effacement, déconnexion, révocation, connexion, geste sur les accès ni outil qui fait passer un secret par la
  conversation ; plus cinq outils de séance, hors MCP : `noter_besoin` (la fiche, visible dans le panneau),
  `lire_besoin` (la recette d'un besoin, à la demande), `lire_outils_du_client` (la table d'une famille), `emmener` (un
  écran de la carte ou l'adresse qu'un outil a rendue) et, à la 4.4, `montrer` (un repère de l'écran).
- **L'accord de l'admin avant toute sortie vers une adresse prise dans la conversation** (`preview_site`, `import_site`,
  `test_connector_system`, `test_connector_call`) : le pas s'arrête, le panneau montre l'adresse, l'admin autorise ou
  refuse, comme Claude Code demande sa permission. Raison (relecture de la 4.1) : la séance lit du texte de tiers (les
  messages des contacts) et des données de contacts ; sans humain dans la boucle, une injection pourrait les faire sortir.

## Les livraisons

Chacune finit par sa relecture indépendante, sa vérification des tests dans les deux sens, puis son push.

### 4.1 La consigne et les outils du CSM de la console (pur, sans route ni migration)

- `consigneDuCsm` et `offreDeLaCarte` passent de `scripts/` à `src/csm/` ; `scripts/csm/consigne.ts` et la vitrine les
  importent. La compétence `accompagner` régénérée est identique octet pour octet (aucune publication du plugin).
- La consigne de la console (`consigneDeLaConsole`) : la même méthode et le même catalogue résumé, sans ce qui ne vaut que
  dans Claude Code (un lien écrit en entier, la compétence `mise-en-service`), avec le panneau (montrer plutôt que décrire,
  la page du oui ouverte à côté) et les outils de séance.
- `outilsDuCsmConsole()` : la liste dérivée de `CATALOGUE`, de la méthode et des étapes de la mise en service, figée par
  son test. Un niveau monté avec Claude Code (une boutique Shopify, les rappels par l'application) se propose sans se
  construire : ses outils n'entrent pas. Tests : chaque nom existe dans `OUTILS`, les exclusions, la liste couvre chaque
  outil d'un niveau que la console mène.
- Les schémas des outils de séance (`noter_besoin`, `lire_besoin`, `lire_outils_du_client`, `emmener`), bornes annoncées
  dans le schéma (`tests/agent-setup-bornes.test.ts` fait foi pour la règle) ; `emmener` n'ouvre que la console.

### 4.2 La séance côté serveur

- Migration (`avant`, rien ne la lit encore) : `csm_seances` et `csm_enveloppes` (un compteur unique par espace).
- Le pas (`src/csm/console/pas.ts`) sur des dépendances injectées : le client du Gateway (cache automatique du Gateway,
  `caching: 'auto'`, la consigne et les schémas pesant environ 50 000 jetons par pas), l'exécuteur d'outils
  (`traiterMessage`), le budget, le magasin. `PersonneMcp.autorisationId` en `string | null`, `via` au journal. L'accord
  de l'admin pour les outils qui sortent : le pas s'arrête sur eux, une route l'accorde ou le refuse.
- Les routes (module `tenant`, garde admin, fonction `assistants`) : ouvrir ou reprendre sa séance, la lire, y écrire un
  message, faire un pas, la fermer. Le module entre dans `tests/parite/adresses.ts` par une exclusion (Claude Code est
  lui-même le CSM), et l'auto-attaque le voit.
- Variables : `CSM_MODELE` (vide ferme), `CSM_ENVELOPPE_EUROS` (10 ; 0 = rien d'offert, le crédit du client paie dès le
  premier pas, l'inverse du 0 de `ASSISTANT_PLAFOND_EUROS_MOIS`, d'où son nom).
- Tests : la boucle à faux modèle (texte seul, outils, outil hors liste refusé, plafond de pas après un message), le bail
  (deux pas simultanés), la marque, le passage de l'enveloppe au crédit et l'arrêt sans crédit, l'isolation entre
  espaces (`tests/scope-tenant.test.ts`), la rétention. Le débit relu en intégration sur la vraie base de la CI.
- Déploiement : `migration=avant`. Essai : une sonde du vrai code sur la machine des workers joue un pas sur la SANDBOX
  (lecture seule : `get_setup_state`), puis relit l'enveloppe en base.

### 4.3 Le panneau

- Dans `AppShell` : un bouton « Me faire accompagner » dans l'en-tête (admin, fonction `assistants`) ; au-dessus de
  1024 px, une colonne à droite et l'écran qui se resserre ; en dessous, le mode réduit en surimpression, comme le
  panneau d'aide. Ouvert ou fermé se garde d'un écran à l'autre (`sessionStorage`), la séance se relit au serveur.
  ⚠️ Changé à la relecture : la colonne au-delà de 1280 px seulement ; de 1024 à 1280 px, resserrer laissait 400 px à
  la page (barre latérale comprise), donc un volet de même largeur posé sur le bord droit.
- Les trois zones : la conversation, la fiche de besoin qui se remplit, le chantier (chaque action, son état
  `ETATS_ACTION`, le lien de son écran, le bouton du oui). En tête : « Assistant IA de Messaging Me » et ce qui reste de
  l'enveloppe, ou « sur votre crédit IA ».
- Le pilotage des pas : après un message, un pas après l'autre tant que la suite est due, l'activité dite en clair
  (« Je crée le scénario… ») ; 409 et 524 (le délai de Cloudflare) relisent l'état ; une route absente (404, 503) dit
  « pas encore ouvert ».
- L'accord dans le panneau : l'outil, sa destination à part (pour un essai de connecteur, l'adresse du système, lue côté
  serveur), Autoriser ou Refuser.
- 🔴 Côté serveur, avant que le panneau n'expose l'agent (relecture de la 4.2) : l'accord de l'admin aussi pour toute
  ÉCRITURE qui suit une lecture de texte de tiers (les messages, les fiches et les webhooks reçus des contacts), tant que
  cette lecture reste dans le contexte du modèle. Une injection glissée dans un message ne réécrit ainsi pas l'agent en
  ligne sans un clic.
- Poussé APRÈS le déploiement de la 4.2. Tests : e2e à API simulée (ouvrir, écrire, voir les pas, changer d'écran, le
  panneau reste), `web-formes`, `web-icones`, `aide:carte` si la barre change.
- Essai réel : Julien ouvre le panneau sur la SANDBOX et va jusqu'à un brouillon construit par l'agent.

### 4.4 Le guidage à l'écran et la console à jour

- `src/csm/reperes.ts` : les boutons que la personne doit cliquer (brancher le numéro, recharger le crédit, connecter
  une boutique, la page du oui…), chacun son écran de `CARTE_CONSOLE` et son `data-testid` existant ; un test vérifie
  les deux contre `web/`.
- `montrer` et `emmener` s'exécutent dans le panneau : la page s'ouvre (`router.push`), puis le halo du compagnon de
  guide (`GuideCompagnon`) entoure le bouton.
- Après un pas qui a écrit, si l'écran affiché est celui d'un objet écrit (l'adresse `ecran` de l'outil), `AppShell`
  remonte le contenu de la page et le panneau le dit : aucun écran n'est retouché un par un.
- Essai réel : l'agent emmène Julien au bouton de branchement du numéro, et un scénario écrit apparaît sur l'écran ouvert.
- ⚠️ Fait ainsi : le cadre est un composant à part (`CadreRepere`), la carte « Bien démarrer » restant masquée sous le
  panneau ouvert (4.3) ; la page du oui est un repère sans écran (son adresse vient de l'outil, `emmener` l'ouvre
  d'abord) ; le branchement du numéro vise la carte de l'Accueil d'un espace sans numéro (`accueil-sans-numero`).

### 4.4 c Chaque action montrée là où elle se fait (Julien, essai 369, 2026-12-10)

La règle : quand l'agent fait quelque chose, la console ouvre l'écran où ça se fait et entoure l'élément le plus précis
possible (l'objet, sinon sa section, sinon la page), étape par étape. Vu à l'essai : l'agent créé sans que rien ne
s'ouvre, puis la liste des agents ouverte sans que l'agent y soit désigné.

- La cible de chaque écriture se DÉCLARE, outil par outil, dans `src/csm/console/cibles.ts` : l'écran à ouvrir et le
  `data-testid` à entourer, lus dans les arguments ou le résultat. Les `data-testid` d'un objet se construisent par des
  fonctions partagées (`web/lib/partage/cibles-console.ts`), employées par la page ET par la table : ils ne peuvent pas
  diverger. Un test exige, pour chaque outil d'écriture du CSM de la console, une cible ou une exclusion motivée.
- Le pas pose l'écran et la cible sur la ligne de l'outil (`emmener`, `montrer`), sans attendre que le modèle y pense ;
  le panneau ouvre l'écran, entoure la cible et tire la flèche de la ligne de l'action jusqu'à elle, puis laisse chaque
  action à l'écran quelques secondes avant le pas suivant. Rien ne s'ouvre pendant une saisie dans un formulaire de la
  page : le lien « voir » de la ligne reste.
- Le CSM lie la phrase qui nomme un objet de l'espace à lui (`[phrase](objet:type:id)`), comme les zones : le clic y
  ramène, cadre et flèche compris.
- `get_agent` ne montre plus le champ mort `reglesTransfert` : il a fait dire au CSM, à l'essai, que la règle de passage
  à l'équipe manquait alors qu'elle était posée sur l'outil « Passer la main ».
- Essai réel : Julien redemande un agent depuis son site ; chaque étape (l'agent dans la liste, son identité, sa base de
  connaissance, ses outils, ses essais) s'ouvre et s'entoure sous ses yeux.

### 4.4 d Une question par message, tenue par le serveur (Julien, essai de la 4.4 c, 2026-12-10)

Vu à l'essai : « Je vous pose une seule question : quel ton ? » suivi de trois sous-questions. Julien : « les questions une
par une ».

- La consigne de la console l'écrit avec ce contre-exemple ; la méthode partagée dit « une seule à la fois, sans
  sous-questions » (la compétence de Claude Code régénérée, sous ses 20 000 caractères).
- Le pas compte les questions d'un message du CSM à la personne (les `?` de fin de phrase, hors code, adresses et
  citations « ») ; plus d'une, il le fait réécrire une fois, sur le même préfixe en cache, pour n'en garder qu'une. Le
  coût des deux appels est compté ; une réécriture qui n'en pose pas moins, ou qui appelle un outil, laisse le brouillon.
- Essai réel : Julien redemande un agent ; chaque message ne pose qu'une question.

### 4.4 e Pointer l'endroit précis du cadre, et chaque geste demandé (Julien, essai des connecteurs, 2026-12-10)

Vu à l'essai : « son adresse est api.hubapi.com », « son mode est bearer », « ouvrez ce cadre et cherchez le champ de la
clé », « lancez son test » : rien de tout cela ne pointait l'écran ; et « j'ai enregistré la clé » quand le bouton
« Remplacer » n'avait pas été cliqué. Julien : « le jargon oui, mais pointe vers un endroit du cadre » ; « il faut ouvrir
l'écran à ce moment-là, pas laisser le client le faire tout seul ».

- Les objets que le CSM lie gagnent les endroits d'un cadre : la clé d'un système, son bouton d'enregistrement, son
  adresse, son authentification, son bouton Activer ; un appel, son « Essayer » et ses valeurs d'essai ; les onglets d'un
  agent ; un champ de la fiche, par sa clé. La bibliothèque des connecteurs déplie un système (`?source=`) ou l'appel
  demandé, ouvert en édition (`?appel=`).
- Un message neuf dont le premier lien nomme ce qu'un AUTRE écran montre l'ouvre et l'entoure d'office ; une saisie qui a
  été vidée (la clé enregistrée) ne retient plus l'écran.
- Le bouton dit « Enregistrer la clé » tant qu'aucune n'est enregistrée, et Entrée enregistre. Le CSM relit la clé et
  active lui-même le système ; les recettes ne demandent plus à la personne de l'activer.
- La consigne : tout ce qui est nommé et affiché se lie à son endroit ; un geste demandé est le lien vers LE bouton, sous
  son libellé exact ; ce qui est raconté colle à ce qu'on voit (un objet gardé se lie, avec la raison de le garder).
- Essai réel : Julien rejoue le branchement d'un CRM ; chaque geste qui lui revient s'ouvre et s'entoure.

### 4.4 f Le résultat d'« Essayer » remonte au CSM, et le geste demandé passe d'abord (Julien, 2026-12-10)

Vu à l'essai : après « cliquez Essayer », le CSM demandait à Julien ce qu'il voyait. Julien : « le mieux serait que le CSM
voie lui-même le résultat » ; « la grande difficulté, c'est d'être fin [...] particulièrement si tu demandes au client de
faire des trucs ». Et la relecture de la 4.4 e a laissé sept jaunes, qui partent avec cette livraison.

- **L'essai transmis.** Quand le dernier message du CSM lie un appel (`appel`, `appel_essayer`, `appel_valeurs`) et que
  la personne clique son « Essayer », le panneau transmet le résultat à une route de la séance (`/essai`) : le statut, la
  durée, l'erreur, l'aperçu borné de la réponse, les chemins lus, l'adresse aux paramètres secrets masqués, jamais les
  en-têtes ni le corps envoyé, et si l'écran porte des changements non enregistrés. Il entre au fil (une entrée `essai`),
  que le modèle lit encadré comme une donnée et qui compte comme une lecture de tiers (une écriture qui suit attend
  l'accord, comme après `test_connector_call`). Le CSM répond aussitôt. Rien ne part si le CSM travaille ou ne l'a pas
  demandé.
- **Le geste d'abord, et rien d'office hors de propos.** Un message neuf ouvre d'office son lien de GESTE (un repère, la
  clé et son bouton, Activer, « Essayer », les valeurs d'essai, l'enregistrement d'un appel) avant toute autre mention ;
  il n'ouvre rien quand un outil le suit, ni depuis la page du oui. Une cible qui n'arrive pas à l'écran le dit au lieu
  d'attendre deux minutes.
- **Le geste déclaré par l'outil, pas laissé à la consigne.** Une écriture qui laisse un geste à la personne le dit dans
  son résultat, avec le lien exact à lui écrire : la clé d'un système sans clé, l'« Essayer » d'un appel qui écrit, et le
  refus de `test_connector_call` pour un tel appel. Tenu par un test : chaque lien déclaré se résout en une zone que la
  console porte.
- **La saisie protégée.** L'éditeur d'un appel déclare son brouillon non enregistré (ses onglets démontent leurs champs,
  « Essayer » compris) ; ailleurs, un champ texte touché retient l'écran jusqu'à la prochaine écriture réussie de la page,
  et une case ou une liste ne le retient plus.
- **Les jaunes de la 4.4 e.** « Remplacer » ne se dit plus là où rien n'est à remplacer (l'aide sous le champ, les
  outils des connecteurs, `features.md`) ; Entrée ne remplace pas une clé déjà enregistrée ; `?source=` et `?appel=` ne
  déplient qu'une fois ; le CSM n'active qu'un système en brouillon, jamais un système désactivé, et les recettes de
  Claude Code l'activent aussi.
- Essai réel : Julien rejoue l'essai d'un appel qui écrit ; il clique « Essayer », le CSM lit la réponse et enchaîne sans
  rien lui demander.

### 4.5 Le numéro dans la console : le CSM accompagne la page « Connecter WhatsApp », question par question

Décision de Julien (2026-12-10) : le CSM ne repose pas les questions du numéro dans le panneau. Il ouvre la page
« Connecter WhatsApp », qui les pose déjà une à une (les mêmes que la vitrine et la compétence, tenues égales par un
test), et à chaque question qu'elle affiche, il explique dans le panneau ce qu'elle veut dire, en mots simples, et entoure
ce qu'il y a à cliquer. La personne répond sur la page, une seule fois. Les 🟡 de la relecture de la 4.4 f qui touchent le
panneau et l'essai partent avec cette livraison.

- **La question affichée, transmise.** Chaque question du tunnel (`Question` de `ParcoursNumero`, celle du déploiement,
  « qui règle Meta », les cartes de la formule) s'annonce quand elle s'affiche : sa clé, son texte et ses réponses, tels
  qu'affichés. Le panneau la transmet à la séance quand le CSM accompagne la page (son dernier message la lie, ou il
  vient de l'ouvrir), sur le modèle de l'essai : une entrée du fil lue comme une donnée, la route qui revérifie, la route
  absente tolérée. Le CSM répond aussitôt.
- **Chaque question et chaque réponse désignables** par des repères partagés (`web/lib/partage/reperes-csm.ts`), leur
  `data-testid` posé par la page : la flèche part de la phrase du CSM vers LA réponse. Un test exige que chaque repère du
  tunnel soit porté par la page.
- **Ce qu'il faut savoir pour expliquer, une seule source** (`src/csm/`) : les mots (compte Meta Business, application
  WhatsApp Business, numéro fourni, coexistence), ce que décide chaque question, et ce qui ne se devine jamais (« Comment
  voulez-vous utiliser WhatsApp ? » est à la personne). La compétence `mise-en-service` en génère le passage qu'elle
  porte déjà, mot pour mot (tenu par un test) ; la consigne de la console l'emploie. Plugin publié s'il change.
- **Après le numéro** : l'activation par Meta, l'agent, le répondeur et la bulle passent déjà par les outils de la
  console ; la consigne nomme pour chaque étape son écran et son bouton, par leurs repères.
- Essai réel : un espace neuf branché par le panneau seul (Julien).

### 4.6 L'escalade, la doc, le banc, l'essai final

Trois livraisons, dans l'ordre : **4.6 a**, l'escalade (la fiche jointe par la console à `contact_support`, le lien de
rendez-vous de `CSM_LIEN_RENDEZ_VOUS` en bouton du panneau, jamais dans le texte du modèle ; tenue par
`tests/csm-escalade.test.ts` et `web/e2e/csm-panneau.spec.ts`) ; **4.6 b**, la doc (`features.md`, la fiche d'aide
publique « Se faire accompagner dans la console » et ses captures, la fiche des connecteurs) ; **4.6 c**, le banc rejoué
contre le CSM de la console.

- L'escalade : `contact_support` avec la fiche de besoin, et le lien de rendez-vous de la variable s'il est posé.
- `features.md`, une fiche d'aide « Se faire accompagner », le manuel, la vitrine si elle en parle (une fonction livrée
  embarque tout).
- Le banc du lot 3 rejoue ses séances contre l'agent de la console ; la délégation de la construction à Opus n'entre que
  si le banc montre que Sonnet construit mal. **Décision de Julien du 2026-12-10 : ses essais réels d'abord** (371 à 373,
  puis l'essai final) ; pas de banc tant qu'un essai ne montre pas une construction ratée. Les voies et leur prix sont au
  backlog (`todo.md`), prêtes si un essai le justifie.
- L'essai réel qui clôt le lot (ci-dessus).
