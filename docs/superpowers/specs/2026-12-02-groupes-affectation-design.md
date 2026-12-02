# Groupes et règles d'affectation de l'Inbox (conception)

Demande de Julien du 2026-12-02. Relevé de l'existant fait sur `origin/main` à `2795a0bf9`.

## 1. Intention

Une équipe de plus de quelques personnes ne se pilote pas avec « une personne ou le pot commun ». Julien veut une
couche **Groupe** entre l'espace et ses membres : un scénario envoie une conversation à un groupe, le groupe la
distribue selon sa règle, et chaque rôle ne voit et ne réaffecte que ce que l'admin a décidé. Au passage, l'Inbox
doit dire clairement à qui est une conversation (le badge « non affectée » qui ne bouge pas est un bug).

## 2. Ce que fait le produit aujourd'hui

- Trois rôles enregistrés : `admin`, `manager`, `agent`. **En Pro, tout membre est administrateur**
  (`roleEffectif`, décision du 2026-10-27) : les rôles ne jouent qu'en Business et Entreprise.
- Une conversation est affectée à une personne (`conversations.assigned_to`) ou à personne (le pot commun).
- Seuls admin et manager affectent (`peutAffecter`, `src/inbox/assignment.ts`). Un agent peut « prendre » une
  conversation du pot commun si l'espace l'autorise (`tenant_settings.agents_peuvent_prendre`, réglable par un
  manager dans Paramètres > Général).
- Écrire : pot commun = tout le monde ; affectée = la personne, plus admin et manager (`peutEcrire`).
- **Lire : la liste de l'Inbox et les messages ne filtrent pas par rôle.** Un agent voit toutes les conversations de
  l'espace ; seuls le panneau Détail et le compteur des non-lus appliquent `visibiliteSql` (pot commun + les siennes).
- Le bloc de scénario `inbox` (« Assigner à un agent ») affecte à un membre (`data.assigneA`) ou au pot commun.
- Les campagnes savent déjà répartir les réponses (une personne, ou tour de rôle sur tout l'espace,
  `src/inbox/assignation-campagne.ts`).
- Le bug du badge : la conversation ouverte est une copie, resynchronisée depuis la liste rechargée
  (`setSelected(... liste.find(...) ?? prev)`). Quand l'affectation la fait sortir du dossier affiché (« Non
  affecté »), la copie reste et le menu affiche toujours « Non affectée ».
- L'historique dit déjà qui a répondu : chaque message sortant de l'Inbox porte le nom de son auteur.
- Les outils MCP agissent toujours en administrateur (jeton OAuth valable pour un admin effectif seulement, ou clé
  d'API) : les règles de visibilité ne les concernent pas.

## 3. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Des groupes, créés, supprimés et composés par les seuls admins, dans Compte & équipe.
- Chaque groupe a une règle : pas d'affectation, au hasard pondéré, chacun son tour.
- Le bloc « Assigner à un groupe/agent » envoie à une personne ou à un groupe.
- Deux règles de réaffectation et deux règles de visibilité, réglées par l'admin dans Paramètres > Général.
- Dans l'Inbox : un badge d'affectation, un menu qui commence par « Désaffecter », une colonne de gauche « Non
  affectées / groupes / personnes » filtrée par la visibilité, et le bug du badge corrigé.
- Tout ce qui précède pilotable depuis Claude (outils MCP), dans la même livraison.

**Non-objectifs**
- Disponibilité des agents (en ligne, absent), plafond de conversations par agent, horaires par groupe.
- Une file « Prendre la suivante » (écartée par Julien au profit de « chacun son tour »).
- La répartition des campagnes vers un groupe (elles gardent « une personne » ou « tour de rôle »).
- HubSpot : une conversation laissée au niveau d'un groupe y apparaît sans propriétaire.

**Anti-objectifs** (ce qui ferait échouer la livraison même si elle « marche »)
- Une visibilité tenue par l'écran seulement : l'API doit refuser ce qu'un rôle ne voit pas, sur CHAQUE lecture.
- Un espace existant qui change de comportement au déploiement sans que l'admin ait rien réglé.
- Une conversation à la fois à une personne et à un groupe.
- Deux distributions simultanées qui tombent sur le même agent au tour de rôle.

## 4. Décisions de Julien (2026-12-02)

1. **FIFO = chacun son tour** : la conversation part aussitôt à l'agent du groupe qui attend sa prochaine conversation
   depuis le plus longtemps ; il repasse en fin de file.
2. **Seuls les agents reçoivent automatiquement** (au hasard ou chacun son tour). Managers et admins d'un groupe le
   supervisent et répartissent à la main ; le poids ne s'affiche qu'en face des agents.
3. **Quatre choix de visibilité pour les agents** (plus la case « non affectées ») : « toutes les conversations de
   ses groupes, affectées ou non » est le même choix que « les siennes + celles de ses groupes + celles de ses
   collègues de groupe ».
4. **Outils MCP dans la même livraison.**
5. **Groupes et règles en Business et Entreprise.** En Pro, la carte Groupes, la section des règles et le choix
   « groupe » du bloc s'affichent fermés, avec le lien vers l'offre. Le correctif du badge et le menu
   « Désaffecter » vont à toutes les offres qui ont l'Inbox.

## 5. Choix de Claude, annoncés à Julien et non contestés

- Une conversation va à une personne, OU à un groupe, OU à personne.
- Affecter un groupe, à la main comme depuis un scénario ou depuis Claude, applique la règle du groupe.
- Qui peut réaffecter une conversation peut aussi la désaffecter.
- Un agent ne réaffecte que les conversations qui lui sont affectées.
- Un agent ou un manager qui n'est dans aucun groupe, quand la règle l'y autorise, affecte à tout le monde.
- Une conversation laissée au niveau d'un groupe se répond et se « prend » par les membres de ce groupe (comme le pot
  commun aujourd'hui pour tout le monde).
- Supprimer un groupe renvoie ses conversations dans les non affectées. Retirer un membre d'un groupe ne lui retire
  pas les conversations qu'il a déjà.
- Les nouvelles règles sont réservées aux admins (un manager pourrait sinon lever ses propres limites). Le réglage
  existant « les agents peuvent prendre » reste à la main des managers.
- Par défaut, rien ne change : agents et managers voient toute l'entreprise et les non affectées, un agent ne
  réaffecte pas, un manager affecte à tout le monde.
- Copie à part du code, publiée directement sur `main`.

## 6. Approches considérées

**Où vit le groupe d'une conversation.**
- (retenue) Une cible exclusive : `assigned_to` OU `assigned_group`, jamais les deux, tenu par une contrainte en base.
  C'est la phrase de Julien, et la décision 3 retire le seul cas qui aurait demandé plus.
- (écartée) La conversation garde son groupe en plus de la personne : plus expressif, mais contredit « jamais à la
  fois » et ne servait qu'à distinguer un cinquième choix de visibilité.

**Où se tient la visibilité.**
- (retenue) Une règle unique côté serveur : une fonction pure et sa jumelle SQL dans `src/inbox/assignment.ts`
  (le motif existant de `peutEcrire` / `visibiliteSql`), posée au point d'ouverture d'une conversation
  (`creerOuvertureConversationInbox`) et dans les requêtes de liste et de compteurs.
- (écartée) Filtrer à l'écran : l'API rendrait tout à qui sait l'appeler.

**Quand se joue la distribution.**
- (retenue) Au moment où la conversation est envoyée au groupe, dans une transaction qui verrouille la ligne du groupe.
- (écartée) Une file servie par un job ou par les agents : c'est la « file d'attente » que Julien n'a pas choisie.

## 7. Conception

### 7.1 Données

- `groupes` : identifiant, espace, nom (unique dans l'espace, sans tenir compte de la casse), règle
  (`aucune` | `hasard` | `tour_de_role`, défaut `aucune`), dates.
- `groupe_membres` : groupe, membre, espace, poids (0 à 100, défaut 100), date de la dernière conversation reçue par
  distribution (sert au tour de rôle), date d'entrée. Clé (groupe, membre) ; un index par membre (les règles lisent
  « mes groupes » à chaque requête de l'Inbox). Un membre supprimé de l'espace sort de ses groupes.
- `conversations.assigned_group` : nullable, clé étrangère vers `groupes` en `on delete set null` (supprimer un groupe
  rend ses conversations au pot commun). Contrainte nommée : pas à la fois `assigned_to` et `assigned_group`. Index
  partiel sur (espace, groupe) quand le groupe est posé.
- `conversation_evenements` : un type de plus, la conversation envoyée à un groupe (cible = le groupe, nouvelle colonne
  en `on delete set null`, l'écran dit alors « groupe supprimé »). Une distribution écrit l'événement `assignee`
  habituel, avec pour cause le groupe et sa règle.
- `tenant_settings` : `agents_peuvent_reaffecter` (défaut non), `managers_hors_groupes` (défaut oui),
  `visibilite_agents` (`siennes` | `groupes` | `collegues` | `entreprise`, défaut `entreprise`),
  `visibilite_agents_non_affectees` (défaut oui), `visibilite_managers` (`groupes` | `entreprise`, défaut
  `entreprise`), `visibilite_managers_non_affectees` (défaut oui).
- ⚠️ `conversations` est la table la plus chaude : colonne nullable sans défaut, clé étrangère et contrainte posées
  `not valid` puis validées à part, `lock_timeout` court (skill `migrations-postgres`). La migration part AVANT le code
  qui écrit la colonne.

### 7.2 Les règles (une fonction pure, sa jumelle SQL)

Notations : « mes groupes » = les groupes dont l'acteur est membre ; « mes collègues » = les membres de mes groupes
(moi compris) ; la cible d'une conversation = sa personne, sinon son groupe, sinon rien. Le rôle est le rôle EFFECTIF.

**Voir** (`voit`) : un admin voit tout. Sinon :
- non affectée (ni personne ni groupe) : selon la case « non affectées » du rôle ;
- manager `entreprise` : tout ce qui est affecté ;
- manager `groupes` : les siennes, celles de ses groupes, celles de ses collègues ;
- agent `siennes` : les siennes ;
- agent `groupes` : les siennes et celles de ses groupes ;
- agent `collegues` : les siennes, celles de ses groupes, celles de ses collègues ;
- agent `entreprise` : tout ce qui est affecté.

**Écrire** (`peutEcrire`) : il faut voir. Puis admin et manager : oui. Agent : les siennes, les non affectées, celles
d'un de ses groupes.

**Prendre** (« Je m'en occupe ») : il faut voir ; la conversation n'est à personne, ou à un de mes groupes. Admin et
manager : oui. Agent : si l'espace l'autorise (`agents_peuvent_prendre`, inchangé).

**Affecter, réaffecter, désaffecter** une conversation vers une cible (personne active, groupe, ou personne) :
- admin : toujours, vers toute cible ;
- manager : il faut voir la conversation ; cibles = toutes si `managers_hors_groupes` ou s'il n'est dans aucun groupe,
  sinon ses collègues et ses groupes ;
- agent : seulement si `agents_peuvent_reaffecter` et si la conversation lui est affectée ; cibles = toutes s'il
  n'est dans aucun groupe, sinon ses collègues et ses groupes ;
- désaffecter suit le même droit que réaffecter.

La jumelle SQL de `voit` sert la liste, les compteurs et l'ouverture d'une conversation ; un test d'intégration
vérifie qu'elle rend le même verdict que la fonction pure sur une table de cas (le motif existant).

### 7.3 Envoyer une conversation à un groupe

Un seul chemin du magasin, appelé par le scénario, par la route d'affectation et par l'outil MCP. Dans une
transaction, sur un seul client :
1. verrouiller la ligne du groupe (sérialise les distributions d'un même groupe) ;
2. candidats = membres du groupe dont le rôle effectif est `agent`, actifs, déjà connectés une fois (le critère des
   campagnes : leur confier une conversation, sinon, c'est la ranger là où personne ne la lira) ;
3. règle `aucune`, ou aucun candidat : la conversation va au groupe (`assigned_group`, personne vidée) ;
4. `hasard` : tirage pondéré parmi les candidats de poids non nul (fonction pure, aléa injecté pour les tests) ;
   `tour_de_role` : le candidat dont la dernière conversation reçue est la plus ancienne (jamais reçue d'abord, puis
   date d'entrée, puis identifiant) ;
5. la personne tirée reçoit la conversation (`assigned_to`, groupe vidé), sa date de dernière réception avance ;
6. l'événement s'écrit dans la même requête que le changement.

Un groupe introuvable (supprimé depuis) : la conversation va au pot commun, comme un membre retiré aujourd'hui. Un
espace redescendu en Pro garde ses groupes : plus personne n'y est agent, donc rien n'est distribué et la conversation
reste au niveau du groupe.

**Toutes les écritures existantes de l'affectation respectent l'exclusivité** : poser une personne vide le groupe ;
« libre » (prise par un agent, roulement de campagne `assignerSiLibre` et `campagneAssignanteDuContact`) veut dire ni
personne ni groupe, sauf la prise par un membre du groupe.

### 7.4 Le bloc « Assigner à un groupe/agent »

- Libellé renommé partout (console, `nodeMeta`, libellés du moteur, fiche d'aide publique).
- Le panneau propose : « pot commun », les groupes (fermés en Pro, avec le lien vers l'offre), les membres. Le graphe
  garde l'identifiant ET le nom (`groupeA`, `groupeNom`, à côté de `assigneA`, `assigneNom`), exclusifs : un groupe
  supprimé est signalé comme un membre retiré.
- Le moteur rend la cible (personne ou groupe) ; le câblage du passage à l'équipe (`escalateToHuman`) l'applique par
  le chemin du § 7.3.
- Les lectures du graphe suivent : vue (`vue-du-graphe`), recette (« laissé à l'éditeur », entrée `affectation`
  existante), duplication vers un autre espace (le groupe se débranche comme le membre).

### 7.5 Inbox

- **Badge dans l'en-tête**, à côté de « Traité » : le prénom de la personne, le nom du groupe, ou « Non affectée ».
- **Menu d'affectation** pour qui a le droit (§ 7.2), calculé par le serveur pour chaque conversation : un menu
  d'action (comme « Ranger dans… »), « Désaffecter » en premier, puis les groupes, puis les personnes que l'acteur peut
  viser. L'état ne se lit plus dans la valeur du menu mais dans le badge.
- **Correctif** : après une affectation, la conversation ouverte prend aussitôt son nouvel état, sans attendre la
  liste (le motif de `apresRangement`).
- **Colonne de gauche, section Affectation**, ouverte à tous les rôles : « Non affectées », un séparateur, une ligne
  par groupe, une ligne par personne. Chaque ligne n'apparaît que si sa visibilité l'ouvre à l'acteur (un agent en
  `siennes` ne voit que son nom, plus « Non affectées » si la case est cochée).
- Les compteurs (menu, « À traiter », non-lus) sont calculés pour l'acteur ; leur cache passe d'une clé par espace à
  une clé par acteur.
- **Toute route qui prend une conversation** (fil, média, transcription, traduction, lecture, rangements, réponse,
  modèle, scénario, affectation, détail) passe par le contrôle de visibilité : invisible = 404, comme une conversation
  d'un autre espace. Un test monte chaque route d'Inbox et l'appelle sur une conversation invisible (le motif de
  `tests/scope-tenant.test.ts`). La carte HubSpot applique la même règle d'écriture.

### 7.6 Compte & équipe : la carte Groupes (admin, Business et Entreprise)

- La liste des groupes : nom, règle, nombre de membres ; « Créer un groupe » (un nom) ; supprimer, avec confirmation
  qui dit combien de conversations reviennent au pot commun.
- Un groupe ouvert : son nom, sa règle (« Pas d'affectation : le manager répartit », « Au hasard, selon le poids »,
  « Chacun son tour »), et chaque membre actif de l'espace avec un interrupteur présent/absent. En « au hasard », un
  poids (0 à 100) en face de chaque agent présent.
- Fermée en Pro, avec le lien vers l'offre.

### 7.7 Paramètres > Général : section « Affectation et visibilité » (admin, Business et Entreprise)

- Un agent peut réaffecter une conversation qui lui est affectée : oui / non.
- Un manager peut affecter en dehors de ses groupes : oui / non.
- Ce que voit un agent : les siennes / + celles de ses groupes / + celles de ses collègues de groupe / toute
  l'entreprise ; case « et les conversations non affectées ».
- Ce que voit un manager : celles de ses groupes, affectées ou non / toute l'entreprise ; case « et les conversations
  non affectées ».
- Un changement s'inscrit à l'historique des réglages, signé de son auteur.

### 7.8 Offres

Une fonction nouvelle, `groupes`, ouverte en Business et Entreprise : routes des groupes et des nouvelles règles en
402 avec le lien de l'offre en Pro, écrans fermés de la même façon. L'écran Offre et la vitrine la nomment si une
table de libellés l'exige.

### 7.9 Claude (outils MCP)

- Lire, créer, modifier (nom, règle, membres et poids), supprimer un groupe, avec la fonction `groupes`.
- `assign_conversation` accepte un groupe (exclusif avec le membre) et rend l'état final (la personne tirée, ou le
  groupe).
- `list_conversations` filtre par groupe et rend le groupe d'une conversation ; `get_conversation` aussi.
- `get_inbox_settings` / `update_inbox_settings` portent les nouvelles règles (refusées en Pro avec le lien de l'offre).
- Chaque nouvelle route reçoit sa décision dans les tables de parité, et chaque outil sa fiche, sa doc et sa page du
  catalogue (la recette « un outil ajouté » des outils précédents).

### 7.10 Aide et documentation

- Fiches : `bloc-assigner` (publique : vitrine régénérée, version anglaise, `aide:charger` après le déploiement),
  `repondre-dans-l-inbox`, et une fiche nouvelle sur les groupes et les règles, avec captures.
- `features.md` (et l'empreinte des fiches qui citent ses sections), `documentation.md` (les règles du § 7.2 et
  l'invariant d'exclusivité), journal technique.

## 8. Rayon de souffle (ce qui supposait l'ancien comportement)

- Tout `update conversations set assigned_to` : la contrainte d'exclusivité casserait un écrivain oublié. Inventaire
  tenu par un test (grep des écritures, chacune vide le groupe ou ne peut pas en rencontrer).
- `visibiliteSql` et ses trois appelants, les compteurs mis en cache par espace, `membres-affectables` (réservée
  aujourd'hui à l'encadrement), `peutAffecter` côté écran (`session.role` à deux endroits de la page).
- Le titre « Assigner à un agent » : `web/lib/mesures-scenario.test.ts`, e2e qui le cherchent, fiche publique.
- `escalateToHuman` et ses trois appels dans l'exécuteur, les fixtures qui le simulent.
- La file `webhook` sérialise par contact, pas par groupe : la sérialisation d'un groupe vient du verrou du § 7.3.

## 9. Découpage en lots

1. **Badge et correctif** (toutes offres avec Inbox) : le badge, le menu d'action « Désaffecter » puis les personnes,
   la conversation ouverte à jour après une affectation.
2. **Groupes** : données, routes admin, carte Compte & équipe, fonction `groupes`, outils MCP des groupes.
3. **Affectation à un groupe et réaffectation** : distribution, bloc renommé, menu avec les groupes, règles de
   réaffectation, lignes des groupes dans la colonne de gauche, `assign_conversation` et `list_conversations`.
4. **Visibilité** : les règles de visibilité, le filtre serveur sur chaque lecture, la colonne de gauche et les
   compteurs par acteur, les réglages dans Claude.

Chaque lot porte ses tests, sa doc et ses fiches d'aide, une relecture indépendante en fin de lot, puis déploiement.

## 10. Essai réel qui clôt la feature

Dans un espace Business de test : deux groupes, l'un « chacun son tour » avec deux agents, l'autre « pas
d'affectation » ; un scénario qui assigne au premier, déclenché trois fois depuis le +33633921577 : les conversations
alternent entre les deux agents. Puis, connecté en agent réglé sur « les siennes », la colonne de gauche ne montre que
son nom et l'API refuse une conversation d'un collègue.

## 11. Laissé au constructeur

Les noms exacts des routes, des colonnes et des outils ; les textes de l'écran ; la forme du tirage pondéré ; le
découpage des commits à l'intérieur d'un lot ; le numéro des migrations (`npm run migrations`).
