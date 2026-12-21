# Le PDF d'en-tête choisi dans le bloc « Envoi template » (2026-12-21)

**Demande de Julien.** Dans un scénario HubSpot (changement d'étape d'une affaire), il veut envoyer un template à
en-tête Document avec un PDF toujours le même, et ne peut le régler nulle part dans le scénario. Aujourd'hui le bloc
envoie le fichier d'exemple déposé à la création du template, sans le montrer ni permettre d'en choisir un autre. Or
Meta ne se sert de ce fichier que pour valider le template : à l'envoi, le document est un paramètre.

## Ce que le lot fait

- Le bloc porte `documentUrl`, une adresse de la médiathèque (le même dépôt que le fichier d'un message rapide).
- À l'envoi (`visuelsPourEnvoi`, les deux branches de `sendTemplate`, campagne à scénario comprise), l'ordre est :
  1. un template relié à un champ de la fiche envoie le PDF de chaque contact, comme avant (le bloc n'y change rien) ;
  2. un template marqué « un document par destinataire » par l'API reste refusé, comme avant ;
  3. sinon, le PDF du bloc part s'il y en a un. Non préparé, ou pas un PDF : refus nommé, 🔴 jamais le fichier
     d'exemple à la place (le client en a choisi un autre) ;
  4. sinon, le fichier du template, comme avant.
- Un template sans en-tête Document ignore `documentUrl`.
- Console : sous les variables du bloc, une section « Document envoyé » (le PDF du template par défaut, ou un PDF
  choisi), absente pour un template relié à la fiche ou marqué par l'API, qui le disent. Changer de template vide le
  choix. Sur la carte du bloc, la bande grise dit « PDF du template » ou « PDF du bloc ».
- La recette de Claude dit `scenario_not_describable` pour un tel bloc (sinon `update_scenario` effacerait le PDF en
  silence) ; la vue de `get_scenario` montre `document`. La duplication d'espace compte ce PDF parmi les fichiers
  restés chez l'espace source.
- Doc : `documentation.md`, `features.md`, la fiche publique `bloc-envoi-template` (et ses pages en, pt).

## Ce que le lot ne fait pas

- Claude ne sait pas encore choisir ce PDF par la recette : au backlog.
- Rien pour l'Inbox, la carte HubSpot ni l'étape Contenu d'une campagne directe, qui envoient le fichier du template.

## Méthode de livraison

Implémenteur par lot (en direct, par moi) puis une relecture indépendante du diff, parce que le chemin d'envoi des
scénarios est emprunté par la production et porte un invariant invisible au compilateur (le fichier d'exemple d'un
template marqué ne part jamais). Le serveur part en premier et se déploie ; la console ne part qu'ensuite, car
`parseGraph` garde `documentUrl` : une console en avance ferait enregistrer un PDF que l'ancien moteur ignorerait, et
le fichier du template partirait à sa place.

Essai réel qui clôt : Julien choisit un PDF dans le bloc du scénario HubSpot de `test_msh`, fait passer une affaire de
test à l'étape, et reçoit sur son téléphone ce PDF-là, pas celui du template.
