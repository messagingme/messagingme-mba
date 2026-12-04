# Intégration Google Sheets : conception (2026-12-04)

Décisions de Julien du 2026-12-04, prises pour un client à 12 espaces sans CRM (en attendant son Salesforce) : une
intégration réutilisable plutôt qu'un script collé dans la Sheet ; le client connecte SON compte Google et choisit une
Sheet de son Drive ; une ligne par contact, repérée par le téléphone et mise à jour ; les colonnes suivies par leurs
en-têtes ; ouverte en Pro et au-delà. Le cadrage du client vit dans `docs/prive/` (non versionné).

## Intention

Un client dont les équipes travaillent dans une Google Sheet (pas dans la console, pas encore dans un CRM) veut y
trouver, au bon moment d'un parcours WhatsApp, les contacts à rappeler avec ce que Messaging Me sait d'eux : les champs
de la fiche, le résumé de la conversation, les réponses d'un formulaire. Exemples du premier client : l'onglet « Sans
RDV » reçoit une ligne quand un contact s'est tu 24 h sans réserver (sortie « Pas de réponse » du bloc agent), mise à
jour s'il réserve ensuite ; l'onglet « Enquête » reçoit les réponses d'un formulaire WhatsApp.

## Objectifs

- Connecter un compte Google à un espace, et y choisir une ou plusieurs Sheets de son Drive.
- Une action « Écrire dans Google Sheets » du bloc « Action » d'un scénario : une Sheet, un onglet, un mode, et pour
  chaque en-tête de colonne de l'onglet la valeur à y écrire.
- Trois modes : ajouter une ligne ; mettre à jour la ligne du contact ou l'ajouter ; mettre à jour seulement (rien si le
  contact n'a pas de ligne). La ligne du contact se repère par son téléphone, dans la colonne dont on choisit l'en-tête,
  et, quand la Sheet sert à plusieurs espaces, par une seconde colonne qui porte le nom de l'espace.
- Une même Sheet peut servir à plusieurs espaces : le premier client en a une pour ses douze espaces.
- Les valeurs : un champ de la fiche (champs de base, champs perso, champs d'intégration comme ceux de Calendly), ou une
  valeur calculée : téléphone au format international, date et heure de l'écriture (fuseau de l'espace), résumé de la
  dernière conversation analysée, nom de l'espace, texte fixe.

## Non-objectifs

- Lire une Sheet (importer des contacts depuis Google Sheets).
- Synchroniser en continu une liste de contacts vers une Sheet.
- Écrire en masse depuis le mini-CRM.
- Créer la Sheet, ses onglets ou ses en-têtes : le client les prépare, l'action les lit.

## Anti-objectifs (raté même si ça marche)

- 🔴 Un accès à tout le Drive du client. Le droit demandé à Google ne couvre que les fichiers que le client choisit dans
  le sélecteur (`drive.file`).
- 🔴 Une valeur venue d'un contact (son nom, une réponse, le résumé) exécutée comme une formule dans la Sheet : tout
  s'écrit en texte brut (`valueInputOption=RAW`), jamais interprété.
- 🔴 Une écriture dans la Sheet d'un autre espace : la connexion Google appartient à l'espace, une action ne voit que les
  Sheets de la connexion de son espace, et un scénario copié dans un autre espace (`src/ops/duplication/graphe.ts`) n'y
  emporte pas la Sheet : l'action y arrive à régler.
- Deux lignes pour un même contact parce que deux écritures se sont croisées : les écritures d'une même Sheet passent
  l'une après l'autre.
- Un échec silencieux : un jeton révoqué, une Sheet supprimée ou plus partagée, un onglet renommé, un en-tête disparu
  envoient l'écriture, après ses reprises, au journal des erreurs en le nommant, et la carte de l'intégration dit quoi
  refaire.

## Contraintes (faits relevés)

Relevés le 2026-12-04 sur developers.google.com (« Choose Google Drive API scopes », « Sheets API scopes », guides du
Picker, « Usage limits » de Sheets, « Using OAuth 2.0 »), sauf ce qui est marqué « à constater » :

- Google : OAuth 2.0, droit `https://www.googleapis.com/auth/drive.file`, classé « non sensible » (« Recommended
  Non-sensitive » dans le tableau de Sheets), qui permet de lire et d'écrire avec l'API Sheets les seuls fichiers
  choisis par l'utilisateur. Le droit `spreadsheets` complet est « sensible ». Pour les droits non sensibles, Google ne
  demande qu'une vérification de base de l'app ; ce que voit l'utilisateur d'une app publiée sans elle : à constater à
  la déclaration.
- Le sélecteur de Google (Picker) donne à l'app l'accès au fichier choisi. Il demande côté navigateur une clé d'API
  (`setDeveloperKey`, restreinte aux sites, avec `https://docs.google.com/*` autorisé sinon « API developer key is
  invalid »), le jeton OAuth de l'utilisateur (`setOAuthToken`, droit `drive.file`) et le numéro du projet Google
  (`setAppId`). Ces trois valeurs sont publiques ou propres à l'utilisateur, aucun secret dans le bundle.
- L'app OAuth se déclare dans Google Cloud (geste de Julien) et se PUBLIE en production : les jetons de rafraîchissement
  d'une app laissée « en test » expirent au bout de sept jours (sauf droits nom, e-mail et profil seuls). Un jeton se
  perd aussi après six mois sans usage, à la révocation, ou au-delà de 100 jetons par compte Google et par client OAuth.
  Le projet Google de la connexion à la console (Google Sign-In) peut porter l'app ; le constructeur tranche.
- API Sheets v4 : `spreadsheets.get` (onglets), `spreadsheets.values.get` (en-têtes, colonne de repérage),
  `values.append`, `values.update`. Hôte fixe `sheets.googleapis.com` : `fetch` avec `withRetry`.
- 🔴 **Le plafond qui mord en premier : 60 écritures par minute et par compte Google** (quota de l'API Sheets, le même
  pour les lectures, compté à part). Un client qui a branché un seul compte Google dans plusieurs espaces partage ces 60
  écritures entre eux. Pour toute l'instance : 300 écritures et 300 lectures par minute, sur NOTRE projet Google, tous
  clients ensemble. Une mise à jour coûte une lecture (la colonne de repérage) et une écriture. Au-delà, Google répond
  429 : les écritures attendent et reprennent, le scénario ne casse pas. Le quota du projet se relève sur demande dans
  Google Cloud.
- 🔴 **Aucun OAuth à jeton de rafraîchissement n'existe encore dans ce dépôt** (mesuré le 2026-12-04) : celui de HubSpot
  vit dans le connecteur externe `mm-hubspot`, et les connecteurs `oauth_password` et `oauth_client`
  (`src/agent/jeton-oauth.ts`) ne gardent rien. L'échange du code, la garde du jeton de rafraîchissement et le
  rafraîchissement sont donc à écrire. Le rangement suit Batch (`encryptSecret`, `src/crypto/secretbox.ts`, une ligne
  par espace) et la connexion des publicités Meta (`pub_connexion.jeton_chiffre`, `src/pubs/connexion.pg.ts`).
  Branchement et débranchement entrent au journal des actions.
- Le secret du client OAuth de Google est un secret SERVEUR, posé par Julien (conteneur et `.env.prod`). L'identifiant
  du client existe déjà pour la connexion à la console (`GOOGLE_CLIENT_ID`, servi par `GET /auth/config`) ; la clé
  d'API et le numéro de projet du sélecteur se servent de la même façon, jamais en `NEXT_PUBLIC_*` (figé au build).
- Une ligne écrite dans Google sort de Messaging Me : la purge RGPD d'une fiche ne l'efface pas. La fiche d'aide le dit,
  le client en est responsable. Rien de la ligne n'est gardé chez nous (le repérage relit la Sheet à chaque écriture),
  donc aucune table neuve n'est nommée par la purge.
- Le résumé n'existe qu'après l'analyse de la conversation, qui tourne quand elle est retombée inactive (15 à 20 minutes) :
  l'action écrit le dernier résumé disponible, ou laisse la cellule vide.
- Offre : Pro et au-delà, une fonction d'offre neuve dans `FONCTIONS` et `DROITS` (`src/offres/offres.ts`) et son miroir
  `FONCTIONS_OFFRE` (`web/lib/offre.ts`), tenue par `tests/offres-fonctions.test.ts`, `tests/offres-console-parite.test.ts`
  et `tests/parite/offres-superieures.ts`. La Free voit la carte et le lien vers le Pro ; l'action n'est pas proposée
  dans l'éditeur d'une offre qui ne l'ouvre pas, et le serveur la refuse à l'enregistrement comme à l'exécution.
- La fonction livrée embarque tout : sa section de `features.md`, sa fiche d'aide, le manuel, la page Intégrations de la
  vitrine, et les outils de Claude (l'action dans les outils de scénario, la simulation, un état de l'intégration).

## Approches

**L'accès à la Sheet.**
- **Retenue : OAuth « Connecter Google » et le sélecteur de Google** (décision de Julien : « je connecte mon compte Google
  et ça va chercher une Sheet qui est sur mon Drive »), avec le droit étroit `drive.file`.
- Écartée : un compte de service de Messaging Me avec qui le client partage sa Sheet. Aucune vérification ni OAuth, mais
  ce n'est pas le geste que Julien veut donner à ses clients.
- Écartée : un script Apps Script collé dans la Sheet et appelé par le bloc « Appel API ». Zéro code chez nous, mais à
  recoller chez chaque client, sans état visible dans la console.

**L'écriture dans un scénario.**
- **Retenue : une action de plus dans le bloc « Action »**, jouée par une file avec reprise. Le parcours n'attend pas
  Google : un quota dépassé (429) ou une panne passagère se rejouent sans retenir le contact, et un échec définitif va
  au journal des erreurs. Les points à toucher sont connus et tenus par des tests (voir « Conception »). Le bloc
  « Appel API » est déjà une action du moteur (`appelHttp`).
- Écartée : un bloc à part avec deux sorties, « Écrit » et « Échec ». Il obligerait à écrire pendant l'exécution du
  parcours, donc à le retenir le temps d'un quota épuisé, et un type de bloc neuf touche en plus `NODE_META`, les gardes
  `never` de `envois-du-parcours.ts` et de `src/ops/duplication/graphe.ts`, et `TYPES_HORS_RECETTE`. Le repli sur échec
  qu'il permettrait ne sert à aucun usage connu : l'écriture est la dernière étape d'une branche.

**Le repérage de la ligne d'un contact.**
- **Retenu : le téléphone**, dans la colonne dont l'action nomme l'en-tête, normalisé des deux côtés (une cellule
  « 06 12 34 56 78 » ou un nombre que la Sheet a converti retrouvent le contact `+33612345678`). Pour une Sheet partagée
  entre espaces, avec en plus la colonne du nom de l'espace : une personne connue de deux espaces (deux campus) a deux
  fiches, donc deux lignes, et les notes des commerciaux d'un campus ne se mêlent pas à celles de l'autre.
- Écarté : l'identifiant de la fiche dans une colonne technique : la Sheet est lue par des humains.
- Écarté : refuser une Sheet déjà choisie dans un autre espace : c'est précisément l'usage du premier client.

## Conception

### Brancher (Tools > Intégrations, volet « Google Sheets »)

- « Connecter Google » : l'OAuth part de l'API (adresse de retour dérivée de `PUBLIC_API_URL`), revient sur la carte, qui
  affiche le compte connecté.
- « Ajouter une Sheet » ouvre le sélecteur de Google ; chaque Sheet choisie est listée avec son nom et ses onglets lus.
  On peut en retirer une, ou débrancher le compte.
- 🔴 **Seul le membre de la console qui a connecté le compte Google ouvre le sélecteur.** Le sélecteur s'ouvre avec le
  jeton de ce compte et montre son Drive : le jeton ne part que dans SON navigateur, et aucun autre admin de l'espace ne
  parcourt le Drive d'un collègue. La connexion garde qui l'a faite ; les autres admins voient la liste des Sheets et
  peuvent en retirer une ou débrancher.
- Changer de compte Google demande de rechoisir chaque Sheet (`drive.file` attache l'accès au compte qui a choisi). Une
  Sheet rechoisie garde son identifiant chez Google : les actions qui la visent reprennent sans être retouchées.
- Un client à plusieurs espaces connecte son compte dans chacun (la connexion appartient à l'espace) et y choisit la même
  Sheet s'il le veut : c'est le prix de l'étanchéité entre espaces, et la fiche d'aide le dit.

### L'action « Écrire dans Google Sheets »

- Réglages, dans le panneau du bloc « Action » : la Sheet (parmi celles de l'espace), l'onglet (lu dans la Sheet), le
  mode, la colonne de repérage (pour les deux modes de mise à jour), puis une ligne par en-tête lu en première ligne de
  l'onglet, avec sa valeur dans une liste (champs de la fiche, valeurs calculées, texte fixe) ou « ne rien écrire ».
- Les valeurs se figent quand le parcours passe sur l'action (le résumé et les champs de CE moment), puis l'écriture
  part dans une file neuve, et le parcours continue sans attendre.
- À l'écriture, les colonnes se retrouvent par le TEXTE de leur en-tête, relu à chaque fois : le client peut déplacer ou
  ajouter des colonnes sans toucher au scénario. Un en-tête relié qui a disparu est un échec définitif, nommé au journal.
- Mise à jour : seules les cellules reliées s'écrivent, les autres gardent leur contenu (une colonne que les commerciaux
  remplissent à la main n'est jamais effacée). Plusieurs lignes de la même clé : la première est mise à jour, et le
  doublon est signalé au journal.
- Les écritures d'une même Sheet passent l'une après l'autre, TOUS ESPACES CONFONDUS (verrou d'exécution sur le modèle de
  `src/campaign/run-lock.ts`, toute requête sous le verrou par le client qui le tient, ou file sérialisée : le
  constructeur tranche).
- L'action joue sur tous les chemins qui font avancer un parcours (campagne à scénario, envoi par l'API, lancement
  depuis HubSpot) : écrire une ligne n'est ni un envoi ni une émission d'événement. Le débit suit le compte Google (60
  écritures par minute) et le plafond de notre projet (300), réparti entre les comptes pour qu'un client n'affame pas
  les autres. Un 429 ou un 5xx de Google se rejoue sans compter comme un échec, pendant 24 h au plus : une campagne de
  5 000 lignes met plus d'une heure à arriver, elle n'échoue pas. Seul un refus définitif (accès retiré, Sheet ou onglet
  introuvable, en-tête disparu) va tout de suite au journal. L'éditeur prévient qu'en campagne les lignes arrivent au
  rythme de 60 par minute.
- Simulation (`simulate_scenario` et l'éditeur) : l'action n'écrit rien, elle montre la ligne qu'elle écrirait
  (`effetDe` de `src/workflow/simulation.ts`, parité tenue par `tests/workflow-simulation.test.ts`).
- Les points à toucher pour une action neuve, relevés le 2026-12-04 : `web/lib/partage/actions-bloc.ts` ;
  `src/workflow/engine.ts` (l'union, `actionsDeLaSousAction`, `applyToWork`) ; `src/workflow/executor.ts` (`apply`) et
  `src/workflow/wiring.ts` ; `src/workflow/simulation.ts` ; la console (`WorkflowConfigPanel.tsx`, `WorkflowNode.tsx`,
  `WorkflowBuilder.tsx`) ; les lectures dérivées (`src/workflow/node-list.ts`, `vue-du-graphe.ts`,
  `envois-du-parcours.ts`, `tags-du-graphe.ts`, `src/mise-en-ligne/ce-qui-part.ts`, `src/ops/duplication/graphe.ts`) ;
  la recette de l'API et de Claude (`src/workflow/recette.ts`, `recette-graphe.ts`, `src/mcp/outils-scenarios.ts`), ou
  l'action déclarée dans `RESTE_A_L_EDITEUR` (`tests/parite/adresses.ts`).
- La file neuve entre dans `BASE_QUEUES`, `QUEUE_POLLING_SECONDS` et `FILES_NOTIFIEES` (`src/queue/names.ts`),
  `FILES_PAR_ROLE` (`src/worker/roles.ts`) et un `queue.work` de `src/worker.ts`, fichier de câblage partagé qui
  s'annonce aux sessions voisines avant d'être édité ; `tests/queue-names.test.ts` le vérifie.

## Ce qui reste au constructeur

- Les noms des tables, de la file, de la fonction d'offre et de l'action.
- Le projet Google qui porte l'app OAuth, et la forme de l'outil d'état de Claude.
- Le mécanisme qui sérialise les écritures d'une Sheet, tant que deux écritures ne peuvent pas créer deux lignes.
- La façon de répartir le plafond du projet Google entre les comptes, tant qu'aucun client ne bloque les autres.
- Le format d'écriture d'une date (texte dans le fuseau de l'espace) et du téléphone (international, texte).

## Essai réel qui clôt le lot

Julien connecte son compte Google dans un espace de test et choisit la Sheet de sortie. Un scénario lancé par un mot-clé
depuis le +33633921577 écrit sa ligne dans un onglet (mode « mettre à jour ou ajouter ») avec le résumé de la dernière
conversation ; relancé, il met à jour la MÊME ligne au lieu d'en ajouter une ; une colonne remplie à la main à côté reste
intacte ; un nom de contact qui commence par « = » s'écrit en texte. Un second espace de test, branché sur la même
Sheet, écrit pour le même téléphone : sa ligne s'ajoute à côté, sans toucher à celle du premier. Un autre admin de
l'espace ne peut pas ouvrir le sélecteur. Puis Julien retire l'accès à la Sheet dans Google : l'écriture suivante
échoue, arrive au journal des erreurs, et la carte le dit.
