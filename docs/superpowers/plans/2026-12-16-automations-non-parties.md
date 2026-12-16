# Plan : les automations non parties, consignées (2026-12-16)

## Ce que le lot fait

Quand une automation se déclenche mais que son scénario ne démarre pas, la raison n'est écrite qu'au journal du
conteneur (`src/automation/runner.ts`, « scénario non démarré pour … ») : ni la console ni le suivi après séance ne la
voient. Le lot l'écrit au journal des échecs de scénario (`workflow_advance_failures`), donc :
- l'écran des erreurs de la console la montre (origine « échec de scénario », le scénario nommé, le texte de la raison) ;
- le contrôle du suivi après séance (lot 6, livraison 6.1) la compte pour le scénario de l'automation mise en ligne, ce
  qui couvre « automations non parties », rangé parmi les défauts par la décision 6 de Julien du lot 6.

Choisi par Julien le 2026-12-16 (« Automations non parties », AskUserQuestion), pendant que le lot 6 attend la parité des
deux CSM.

## Ce qui s'écrit, et ce qui ne s'écrit pas

S'écrit tout refus de démarrage rendu en texte par le lanceur (`startWorkflow` rend une chaîne : rien n'est parti), sauf
la liste fermée des refus normaux, chacun avec sa raison, importés de leur source :
- le STOP (`MOTIF_DESABONNE`, `MOTIF_DESABONNE_RCS`) et l'accord marketing absent (`MOTIF_SANS_ACCORD_MARKETING`) ;
- le fil tenu par un opérateur ou par l'agent de Meta (les deux textes de `runFrom`, exportés pour l'occasion, à
  l'identique) ;
- un parcours d'événement en cours (`REFUS_EVENEMENT_EN_COURS`), un parcours déjà né (`REFUS_DEJA_NE`) et le gel de
  l'offre (`REFUS_SCENARIOS_HORS_OFFRE`) ;
- un contact que le RCS ne joint pas (`REFUS_RCS_INJOIGNABLE`) ;
- un réglage de l'espace qu'un bloc compose derrière le nom de son modèle, reconnu DANS le texte : la limite d'offre et
  l'espace sans numéro (les mêmes que le contrôle du suivi après séance) ;
- un tour perdu pendant les effets (une course entre deux traitements, au journal du conteneur).

Restent écrits, donc : le bloc de départ supprimé, le scénario vide, l'ouverture par un message libre hors de la fenêtre
de 24 h, le contact qu'on n'a pas pu retirer de la liste de l'agent de Meta, et le refus d'un bloc quand rien n'est parti
(un modèle introuvable ou en pause, une variable manquante). Le texte : `automation « <nom> » : <raison>`.

Une même raison dans un même scénario ne s'écrit qu'une fois par heure, le premier contact touché nommé : un rappel daté
balayé pour deux mille contacts, ou une automation sur « message reçu » refusée à chaque message, ne remplit pas le
journal du client (l'écran en montre deux cents lignes). Le tir s'efface d'abord, le journal s'écrit ensuite. Les exceptions (un crédit refusé, un numéro
délié, une panne) restent hors du lot : elles ont leur traitement et leur journal.

## Tâches et interfaces

1. `src/workflow/executor.ts` : exporter les deux textes du fil tenu (`REFUS_FIL_TENU_OPERATEUR`,
   `REFUS_FIL_TENU_AUTOMATIQUE`), à l'identique.
2. `src/automation/refus-de-depart.ts` (neuf) : `REFUS_DE_DEPART_NORMAUX` (la liste fermée), `estUnRefusNormalDeDepart`,
   `texteDuRefusDeDepart`.
3. `src/automation/runner.ts` : une dépendance REQUISE `journaliserRefusDeDepart` (un câblage qui l'oublie ne compile
   pas), appelée au mieux sur un refus en texte qui n'est pas normal ; son échec ne change rien au reste (l'effacement du
   tir, les automations suivantes).
4. `src/ops/erreurs-livraison.pg.ts` : `enregistrerRefusDeDepart`, l'insertion qui saute une ligne identique de la
   dernière heure (même espace, contact, scénario et texte).
5. `src/worker.ts` : le câblage dans `automationRunnerDeps`, que le chemin du widget reprend tel quel.

## Méthode de livraison

En direct, puis une relecture indépendante du diff, car le lot touche un chemin que la production emprunte à chaque
message (le lanceur d'automations) et un écran que le client lit (le journal des erreurs) ; les critères se testent
(fonctions pures, lanceur avec un faux journal, insertion sur le banc PGlite, mutations), et l'essai réel clôt le lot.

## Tests

- La liste fermée : chaque refus normal reconnu à son texte de source ; un refus de défaut, non.
- Le lanceur : le journal reçoit un refus de défaut avec l'espace, le contact, le scénario et le texte ; jamais un refus
  normal, ni un départ réussi, ni une exception ; un journal qui échoue n'empêche ni l'effacement du tir ni l'automation
  suivante.
- L'insertion (banc PGlite) : une ligne, puis rien pour la même raison dans l'heure, une ligne pour un autre contact ou
  une autre raison ; filtrée par espace.
- Chaque garde vue rouge sans elle.

## Déploiement

Aucune migration. Le worker porte le changement (`deploy-scaleway.yml`, `migration=aucune`). Rien dans la console : l'écran
des erreurs lit déjà la table. La fiche d'aide relue se recharge par le workflow (son étape après l'API) : en lire le
verdict dans le journal du run.

## Essai réel qui clôt le lot

Sur la SANDBOX : une automation « étiquette posée » dont le scénario ouvre par un message rapide. L'étiquette, que la fiche
n'a pas encore, se pose DEPUIS LA FICHE de la console (par Claude, `tag_conversation` pose sans publier et `tag_contacts`
est l'action en masse : ni l'un ni l'autre ne déclenche), sur une fiche dont la fenêtre de 24 h est fermée et dont le fil
n'est tenu ni par l'équipe ni par l'agent de Meta (sinon le refus est normal et rien ne s'écrit). L'écran des erreurs de
la console montre « automation « … » : le scénario ouvre par un message rapide, une question ou un formulaire,
impossible hors de la fenêtre de 24 h ». Remettre : l'automation éteinte, l'étiquette retirée.
