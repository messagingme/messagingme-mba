# Team performance, statut « En attente », critère de statut : cadrage

Demandé par Julien le 2026-12-31, cadré en trois rondes de questions le même jour, puis relu par un lecteur
neuf dont les trois questions sont tranchées plus bas.

## Ce que Julien veut

1. Dans Performance Lab > Quantitatif, une section **Team performance** qui mesure le traitement des
   conversations **affectées**, sur une période, au total ou par personne :
   - le nombre de conversations affectées ;
   - le temps de prise en charge : en combien de temps la personne affectée a donné sa première réponse ;
   - le temps moyen de clôture : quand la personne passe la conversation en « Traité ».
2. Un statut de conversation de plus, **« En attente »**.
3. Le **statut de la conversation** comme critère du bloc Condition d'un scénario.

Pourquoi : un responsable veut savoir comment chaque personne traite ce qu'on lui confie, et une personne
qui attend le client doit pouvoir le dire sans que la conversation reste dans « À traiter » ni pèse sur
son temps de clôture.

## Décisions

Tranché par Julien :

| Question | Décision |
|---|---|
| Le client réécrit dans une conversation « En attente » | Le statut saute, la conversation revient dans « À traiter », chez la personne affectée. Tant qu'elle est « En attente », l'équipe garde le fil : aucun robot ne le reprend au délai de reprise. |
| Le temps « En attente » dans le temps de clôture | Une option sur l'écran : déduit ou compris, au choix de celui qui lit. |
| Usage du critère de statut | Relancer ce qui traîne : le statut du moment suffit, pas besoin du statut « d'avant le message ». |
| Emplacement | Un nouveau sous-onglet de Quantitatif. « Performance » ne change pas. |
| Relance par scénario d'une conversation « En attente » | **Pas dans ce lot.** Elle demande un déclencheur « conversation mise en attente » et une exception à la règle « un scénario n'écrit jamais dans un fil que l'équipe tient ». Au backlog (`todo.md`). |

Proposé par Claude, à corriger à la relecture :

| Sujet | Proposition |
|---|---|
| Ce qu'on chronomètre | Une **prise en charge** : le temps pendant lequel une **demande** de Performance (un robot a passé la main à l'équipe, ou le client a rouvert une conversation que l'équipe tient) est entre les mains d'une personne. Le chrono ne court donc jamais pendant qu'un robot répond. |
| Ce qu'on ne chronomètre pas | Une conversation que la personne lance elle-même (elle écrit la première) : personne ne l'attendait. Elle compte dans « Affectées », pas dans les temps. Même règle que Performance. |
| Départ du chrono | Le moment où le client attend, à partir de celui où la personne reçoit la conversation : cet instant même si le client attend déjà, sinon son prochain message (règle du 2026-09-29). Réaffectée après la réponse d'un collègue, la conversation ne fait donc courir le chrono de la nouvelle personne qu'au prochain message du client. |
| Réponse | Le premier message de **la personne affectée elle-même**. La réponse d'un collègue ne compte pas pour elle. |
| Clôture | Le premier « Traité » ou archivage pendant que la conversation est à la personne, quel que soit l'auteur du clic. Une clôture sans aucune réponse de la personne est comptée à part et n'entre pas dans le temps de clôture (règle de Performance). |
| Fin sans clôture | Réaffectée à quelqu'un d'autre, libérée, passée à un groupe, rendue à un robot. Comptée, jamais dans le temps de clôture. |
| Chiffres | Moyenne (demandée) et médiane côte à côte. Durées en heures d'ouverture de l'espace, en temps brut s'il n'en a pas, comme Performance. |
| Statuts testables | À traiter, En attente, Traité, Urgent, Signalé, Archivé. « est » et « n'est pas ». |
| Poser « En attente » | Prend le fil pour l'équipe si elle ne l'a pas, par le geste que « À traiter » fait déjà. Sinon la promesse « retour à la personne » ne tiendrait pas sur un fil qu'un robot tient. |
| Quitter l'équipe | « En attente » n'existe que sur un fil que l'équipe tient. Tout ce qui lui retire le fil exprès (scénario lancé depuis l'Inbox, campagne à scénario, « Rendre la main ») lève le statut. |
| Urgence | « En attente » ne lève pas l'urgence : la conversation revient urgente quand le client répond. |
| Qui voit l'écran | Comme Performance : les administrateurs. |

## Ce qui existe (lu le 2026-12-31 sur `origin/main`)

- Quantitatif > Performance (`src/stats/performance.ts`, `performance.pg.ts`) mesure des **demandes**. Une
  demande s'ouvre sur `escaladee` ou `passee_par_mba` (la conversation arrive à l'équipe) et se ferme sur
  `traitee`, `archivee`, `rendue_mba` ou `rendue_scenario`. La réponse va à qui a répondu le premier, la
  résolution à qui a clos. L'affectation n'y joue aucun rôle. Tout se calcule à la lecture.
- Le journal `conversation_evenements` date chaque affectation à une personne (`assignee`, toutes origines :
  à la main, prise, groupe, bloc « Assigner », roulement de campagne), `desassignee`, `affectee_groupe`.
- 🔴 Le journal ne date PAS la prise du fil par l'équipe depuis un scénario (un collaborateur qui écrit).
  « Qui tenait le fil à cet instant » ne se relit donc pas : seules les demandes le savent, par construction.
- 🔴 `rouverte` s'écrit à tout message qui efface « Traité » ou l'archivage, quel que soit le détenteur du
  fil. Quand l'équipe tient encore le fil, la remise écrit en plus `escaladee`. `rouverte` seul veut donc
  dire qu'un robot répond : ce n'est pas une ouverture.
- « Traité » est une colonne datée (`conversations.traitee_le`). Un message du contact l'efface dans
  l'écriture qui enregistre ce message. « À traiter » se déduit d'un prédicat écrit une fois
  (`ATTEND_UN_MESSAGE_SQL`, `A_TRAITER_SQL`) et lu par l'Inbox, la cloche, l'API publique (`needsReply`, par
  une copie littérale tenue par un test), la page HubSpot et le Live Chat.
- Le délai de reprise a une seule règle, `repriseDue` (`src/inbox/delai-reprise.ts`), lue par le balayage et
  par la remise « personne ne suit ». Un lancement exprès (`reprendrePourLApp`, `src/inbox/fil.ts`) prend le
  fil même à l'équipe.
- Le bloc Condition (`src/workflow/conditions.ts`) charge un champ système seulement si un bloc le teste
  (`besoinsDesClauses`). Sans contexte, une condition est fausse.

## Approches

**Team performance.**
- **Retenue : les demandes de Performance, découpées par personne affectée**, calculées à la lecture. Mêmes
  ouvertures et mêmes fins, attribution différente. Rien à stocker, l'historique existe depuis que
  Performance mesure, et les durées suivent les horaires de l'espace. Les chiffres de Performance ne bougent pas.
- Écartée : ouvrir un chrono à toute affectation. Le journal ne sait pas qui tenait le fil : une affectation
  faite pendant qu'un agent IA répond mettrait le travail du robot dans le temps de la personne, et la
  prise en charge resterait ouverte sans fin possible.
- Écartée : dater le détenteur du fil dans le journal pour le savoir. Une colonne et une écriture de plus
  sur chaque affectation, et aucun historique, pour un cas que les demandes couvrent déjà.
- Écartée : une table d'affectations tenue à l'écriture. Ses durées deviendraient fausses au premier
  changement d'horaires.

**« En attente ».**
- **Retenue : une colonne datée `conversations.en_attente_le`** et deux événements au journal, sur le modèle
  de « Traité ».
- Écartée : un statut unique à valeurs exclusives. Il faudrait réécrire le chemin de chaque message reçu et
  tous les lecteurs de `traitee_le`.

**Critère de statut.** Une seule voie : un `kind` de clause de plus, chargé à la demande.

## Design

### 1. « En attente »

- Colonne `conversations.en_attente_le`, nulle par défaut. Événements `mise_en_attente` et `attente_levee`,
  écrits dans la requête du changement, seulement s'il a lieu.
- **Poser** (Inbox : conversation ouverte et sélection en lot ; MCP : `update_conversation`) : la
  conversation sort de « À traiter » (les deux branches du prédicat, donc aussi la cloche, `needsReply`, la
  page HubSpot et le Live Chat), entre dans un dossier « En attente » avec son compteur, porte une pastille.
  Le geste prend le fil pour l'équipe si elle ne l'a pas ; si la prise échoue, rien n'est posé.
- **Exclusif de « Traité »** : poser l'un retire l'autre. Archiver lève « En attente ». Chaque couple dans
  une seule requête, avec les événements inverses.
- **Un vrai message du contact** (pas une réaction) lève le statut dans l'écriture du message, sur tous les
  chemins de réouverture (WhatsApp et RCS, e-mail reçu). Cause : « message du contact ».
- **Le fil**, et l'invariant : une conversation « En attente » est toujours un fil que l'équipe tient.
  - Tant qu'elle l'est, `repriseDue` rend faux : ni le balayage ni la remise ne la rendent à un robot.
  - Le message du client qui lève l'attente reste à l'équipe **quel que soit le temps écoulé**, et pose
    l'escalade (le client attend un humain) jusqu'à la première réponse. 🔴 L'écriture du message efface le
    statut AVANT que la remise ne lise le fil : c'est cette écriture qui dit à la remise que le message a
    levé une attente, comme elle dit déjà `rouverte`.
  - Retirée à la main, le délai de reprise repart de ce geste.
  - Toute bascule du fil hors de l'équipe (lancement exprès d'un scénario, campagne à scénario, envoi par
    `/v1/sends`, « Rendre la main ») lève le statut dans la requête de la bascule, avec `attente_levee` et
    la cause de la bascule. Sans cela la conversation resterait « En attente » chez un robot, et la réponse
    du client partirait au robot.
- Performance (l'écran existant) : « En attente » n'ouvre ni ne ferme aucune demande. Seul effet : un client
  qui réécrit sur une conversation « En attente » ouvre une demande s'il n'y en a pas, comme après « Traité ».

### 2. Critère « Statut de la conversation »

- Clause `{ kind: 'statut_conversation', op: 'is' | 'is_not', value }`, `value` parmi `a_traiter`,
  `en_attente`, `traitee`, `urgente`, `signalee`, `archivee`.
- Les statuts ne s'excluent pas tous : « est » veut dire « porte ce statut », avec les définitions de
  l'Inbox (les mêmes fragments SQL, jamais une seconde écriture de « À traiter »).
- Lu au moment où le bloc s'exécute, par une lecture faite seulement si un bloc ou le filtre d'une
  automation le teste. Un contact sans conversation ne porte aucun statut : « est » faux, « n'est pas » vrai.
- Partout où une clause est décrite ou validée : moteur, recette des scénarios de Claude (dans les deux
  sens), liste blanche de ce que Claude relit d'un graphe, éditeur, documentation de l'API.
- ⚠️ À dire dans l'aide : dans un scénario qu'un message du client démarre, « Traité » et « En attente »
  sont déjà effacés par ce message.
- 🔴 **Corrigé le 2026-12-31, après relecture.** Ce cadrage disait que les parcours d'une boutique ou de HubSpot
  lisent « En attente » : c'est faux. Un scénario ordinaire (automation) n'agit pas sur une conversation que l'équipe
  tient, et ces parcours s'arrêtent aussi dans ce cas, avant toute condition. « En attente » et « À traiter » ne se
  lisent donc utilement qu'au démarrage d'un scénario lancé exprès (campagne à scénario, Inbox, lien), sur le statut que
  la conversation avait juste avant le lancement. Usage type : « cette campagne n'écrit pas aux conversations en attente ou à
  traiter ». « Traité », « Urgent », « Signalé » et « Archivé » se lisent dans tout scénario. Et une campagne à
  scénario reprend le fil de toute conversation qu'elle touche : une conversation « En attente » que la condition écarte
  perd quand même son statut.

### 3. Team performance

**Une prise en charge**, pour une personne P : la portion d'une demande pendant laquelle la conversation
est affectée à P.
- Elle s'ouvre quand une demande ouverte est affectée à P (**affectée**), ou quand une demande s'ouvre sur
  une conversation déjà affectée à P (**revenue**). Une demande, et donc une prise en charge, ne s'ouvre
  que sur `escaladee` ou `passee_par_mba`, jamais sur `rouverte` seul.
- Son **début** : la règle du début d'une demande, appliquée à l'instant où P reçoit la conversation.
  Cet instant si le dernier message significatif est entrant, sinon le premier message entrant qui suit,
  avant la fin. Sans lui, aucune prise en charge.
- Sa **réponse** : le premier message sortant de P (réponse de l'équipe, auteur P) après son début.
- Sa **clôture** : la demande finit par `traitee` ou `archivee` pendant qu'elle est à P.
- Sa **fin sans clôture** : réaffectée, libérée, passée à un groupe, ou demande rendue à un robot.
- Ses **attentes** : les intervalles entre `mise_en_attente` et `attente_levee`.

**Chiffres**, pour l'équipe et par personne :
- **affectées** : les affectations reçues dans la période, lues sur leur date, que le client attende ou
  non. Un compte à part, qui ne se recoupe pas avec la suite ;
- **prises en charge** commencées dans la période (lues sur leur début), dont revenues. Elles se partagent
  entre closes, closes sans réponse, finies sans clôture et encore en cours ;
- prise en charge : moyenne et médiane, du début à la réponse ;
- clôture : moyenne et médiane, du début à la clôture, **deux fois** : attente comprise et attente déduite.
  La réponse porte les deux, l'option de l'écran choisit, sans second appel ;
- en ce moment, toutes dates : prises en charge en cours, conversations en attente.

Mesuré depuis la même date que Performance. Les attentes n'existent qu'à partir de ce lot.

**L'écran** : sous-onglet « Team performance », `/dashboard/equipe`, même fonction d'offre et mêmes rôles
que Performance. Un chiffre inconnu s'écrit « non disponible », jamais 0.

```
Team performance                              [ 30 derniers jours ]
Personne : [ Toute l'équipe ]        [x] Déduire le temps « En attente »

 Affectées      Prise en charge        Clôture
   128          moyenne  14 min        moyenne  3 h 10
                médiane   6 min        médiane  1 h 40

 Prises en charge 131, dont 31 revenues :
 closes 96 · closes sans réponse 8 · sans clôture 12 · en cours 15
 En ce moment, toutes dates : 18 en cours · 3 en attente

 Personne  Affectées  Prises en charge  Prise en charge  Closes  Clôture  En cours  En attente
 Marie         52            55              9 min         44     2 h 20      3         1
 Paul          45            47             21 min         38     4 h 05      5         2
```

Choisir une personne ramène les chiffres du haut à sa ligne. Sous les chiffres, une phrase dit comment on
compte, comme sur Performance.

**Lecture par Claude** : un outil MCP de lecture qui rend les mêmes chiffres, les deux temps de clôture
compris. Son nom ne peut pas être `get_team_performance`, déjà pris par l'écran Performance.

## Hors périmètre

- Le déclencheur « conversation mise en attente » et la relance par scénario (backlog).
- Chronométrer une conversation que la personne lance elle-même.
- Une courbe par jour, un export, un objectif de délai par personne.
- Toucher aux chiffres ou aux définitions de l'écran Performance.
- L'Inbox HubSpot et les relances HubSpot : « En attente » n'y change rien.

## Ce qui serait un échec

- Une conversation « En attente » rendue à un robot, ou dont la réponse du client part à un robot.
- Un message du client qui reste dans « En attente », hors de « À traiter ».
- Un temps de prise en charge qui compte le travail d'un robot, ou une attente où personne n'attendait
  (modèle de campagne, nuit).
- Un chiffre de Performance qui bouge sans raison dite ici.
- Un écran de la console qui casse entre le push et le déploiement de l'API.

## Contraintes de livraison

- Le chemin de chaque message reçu nomme la colonne neuve : **migrations poussées seules et appliquées
  avant que le code n'arrive sur `main`**. Le CHECK des types d'événement s'élargit en `NOT VALID`, validé
  par une migration à part (modèle 0335 et 0336). Numéros lus par `npm run migrations` sur une copie à jour.
- L'API se déploie avant la console : l'Inbox tolère une API sans le champ et sans le compteur, l'écran
  Team performance dit « pas encore disponible » sur un 404.
- Une fonction livrée embarque sa documentation, ses fiches d'aide (publiques, en français et en anglais,
  avec captures), les pages du site, le bot d'aide rechargé et les outils de Claude.
- L'essai réel qui clôt le lot : sur l'espace d'essai, faire passer une conversation d'un robot à l'équipe,
  l'affecter, répondre, la mettre en attente, faire réécrire le client depuis le numéro d'essai, clore ;
  lire Team performance avec et sans l'attente ; publier un scénario dont une condition teste le statut.

## Laissé au constructeur

- Le découpage SQL contre TypeScript de la lecture des prises en charge, et ce qu'elle partage avec la
  lecture des demandes.
- Si la réunion des fils du Live Chat reporte « En attente » (elle ne reporte pas « Traité »).
- Les libellés exacts, en français et en anglais (« Pending » est déjà traduit dans les autres langues).
- Le nom de l'outil MCP.
