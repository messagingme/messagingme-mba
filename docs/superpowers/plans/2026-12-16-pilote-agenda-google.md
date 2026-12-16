# Plan : la seconde source d'agenda du pilote, Google Agenda par Make (2026-12-16)

## Ce que le chantier fait

L'étape 4 du chantier 2 du brief (`docs/BRIEF-CLAUDE-CODE-CSM-INTEGRATEUR-2026-12-05.md`) : rejouer le besoin « prendre
rendez-vous, rappel la veille, relance de qui n'a pas réservé » sur une deuxième source, montrer que le CSM sait trouver la
documentation, vérifier l'offre et les droits réels, identifier les événements utiles et faire un essai, puis dégager les
opérations communes aux deux parcours et les outils utiles à chaque étape.

Décisions de Julien du 2026-12-16 (AskUserQuestion) : la source est **Google Agenda** (ses pages de réservation) ; elle se
branche **par une passerelle**, sans code produit ; la passerelle est **Make**, sur son offre gratuite. Faits vérifiés à la
source le même jour : le gratuit de Make donne 1 000 crédits par mois, deux scénarios actifs, une lecture au plus toutes
les 15 minutes, chaque lecture coûte un crédit même quand rien n'a changé (à 15 minutes, la seule surveillance de
l'agenda dépasse le gratuit ; à une heure, elle tient) ; Zapier est écarté (« Webhooks by Zapier » est payant).

## Les trois temps

1. **La vérité sur Google et Make, par un essai réel** sur la SANDBOX, gestes de Julien un par un : une page de
   réservation avec une question « numéro WhatsApp » obligatoire, un scénario Make (« Watch Events » de Google Agenda,
   puis un appel HTTP vers un webhook entrant de Messaging Me), une réservation d'essai depuis le +33633921577, puis un
   report et une annulation. Ce qui arrive vraiment se relit dans le webhook entrant : le numéro, l'e-mail, l'heure, ce
   que deviennent un report et une annulation, le délai. Chaque capacité vérifiée et chaque blocage s'écrit.
2. **L'outillage du CSM** : la fiche `google_agenda` du catalogue (`src/csm/outils-du-client.ts`) relue contre l'essai
   (voie Make, offre, déclencheurs, ce qui arrive), la recette du besoin « agenda » (`src/csm/besoins/agenda.ts`) avec son
   chemin par passerelle (le mapping du webhook entrant, le rappel par une automation « avant une date », la relance de qui n’a pas réservé, qui hors Calendly reste une limite), les opérations communes aux deux parcours, et chaque outil manquant rattaché à
   l'étape qu'il empêche. Le plugin se republie si sa recette change.
3. **La démonstration par le CSM** : la même demande rejouée par le CSM sur ces textes (le banc du lot 3, ou une séance
   du CSM de la console), jugée sur le résultat, le nombre de sollicitations du client et la reprise.

## Méthode de livraison

En direct, car le chantier ne touche d'abord aucun chemin de production : un essai sur la SANDBOX, puis des textes du CSM
et du catalogue que leurs tests tiennent ; un outil manquant, s'il en faut un, part en lot à part avec sa relecture.
L'essai réel est le cœur du chantier : la réservation d'essai de bout en bout, de la page de Google à la fiche de
Messaging Me.

## Tests

- Le catalogue et la recette : les tests du CSM (`tests/csm-*.test.ts`) et du plugin (`npm run plugin:generer`, ses
  tests) ; aucune affirmation sans source datée.
- L'essai : la charge reçue relue dans le webhook entrant, la fiche du contact, l'automation et le scénario déclenchés.

## Déploiement

Aucune migration. Les textes du CSM partent par le déploiement habituel, et le plugin par sa publication (version montée
dans les deux manifestes).

## Essai réel qui clôt le chantier

Une réservation sur la page de Google Agenda arrive dans Messaging Me par Make, rattachée à la bonne fiche ; le rappel de la veille part sur la SANDBOX (essai 387) ; la relance
de qui n'a pas réservé, sans outil hors Calendly, est écrite comme limite ; un report et une annulation sont vus, ou leur
limite écrite. Remettre : le scénario Make éteint, les automations d'essai éteintes.

## Constats de l'essai (2026-12-16, SANDBOX, webhook « Essai Google Agenda (Make) »)

- **Réservation** : Make (« Watch Events », « By Updated Date », « Show deleted events : Yes ») rend l'événement entier :
  son identifiant, son statut (`confirmed`), son début (« Start : Date Time », en heure universelle, avec `Z`), un titre
  « nom du planning (nom du client) » et une description « Réservé par / nom / e-mail / téléphone ». Le téléphone n'a pas
  de champ à lui : c'est la dernière ligne de la description, tel que le client l'a tapé (`06…`). Make le tire par une
  formule (`last(split(description; newline))`), et le webhook le remet au format international, la France par défaut :
  un numéro étranger tapé sans indicatif serait lu comme français. « Original Start Time » est vide hors des répétitions.
  Le participant que Make propose en premier est l'organisateur : l'e-mail du client est la troisième ligne.
- **Annulation** (le client, par le lien de son mail) : le même identifiant, statut `cancelled`, le début et la
  description intacts. Le numéro désigne donc la fiche, et la branche « Annulation » vide la date : prouvé par un appel
  rejoué (le webhook écrit la date, rend `champs: 2`, et elle est vide vingt secondes plus tard).
- **Report** : le mail du client n'offre que « Annuler ou réserver un autre rendez-vous ». Réserver un autre
  créneau crée un AUTRE événement (un autre identifiant) et laisse l'ancien en place : aucun mail d'annulation, l'ancien
  reste dans l'agenda. La fiche prend la date du dernier, et la confirmation part trois secondes après l'appel, à l'heure
  de Paris.
- **Un rendez-vous par fiche** : la fiche ne garde qu'une date. Un client qui en tient deux n'a le rappel que du dernier
  réservé, et l'annulation de l'un efface la date de l'autre (la branche « Annulation » vide sans savoir lequel) : un
  report fait en réservant d'abord, puis en annulant l'ancien, perd son rappel. Le webhook ne sait comparer ni deux
  champs ni deux identifiants ; c'est une limite à dire, ou un outil à construire si un client en a besoin.
- **Anti-rebond** : par défaut, le scénario d'un webhook ne repart pas pour le même contact pendant une heure
  (`AUTOMATION_COOLDOWN_SECONDS`) : une annulation dans l'heure qui suit la réservation serait ignorée et le rappel
  partirait. Un webhook d'agenda se règle à `cooldown_seconds: 0`.
- **Trace** : une branche qui finit sans attente (l'annulation, la confirmation) n'écrit aucun parcours
  (`get_contact_journey` reste vide) : la preuve se lit sur la fiche, ou au téléphone pour un envoi.
- **Heure** : un ancien rappel de la SANDBOX lisait l'heure universelle telle quelle (« 8 h » pour 9 h à Paris) ; le
  code de la recette (`CODE_DATE_LISIBLE`) la convertit.
- **Coût Make** : chaque lecture coûte un crédit, même à vide. Toutes les 15 minutes, environ 2 880 par mois, au-delà
  des 1 000 du gratuit ; toutes les heures, environ 720. Le délai d'arrivée est celui de la lecture : pas de temps réel.

## Les opérations communes aux deux parcours

| Étape | Calendly (intégration) | Google Agenda (par Make) | Outils du CSM |
|---|---|---|---|
| Savoir ce que l'outil permet | voie native, jeton | voie passerelle, essai réel | le catalogue (`outils-du-client`) |
| Brancher | un jeton collé dans la console | un compte Make, deux modules, l'en-tête secret | `create_incoming_webhook`, `set_incoming_webhook_secret` |
| Faire porter le numéro | le lien d'un bouton de Messaging Me | l'élément « Numéro de téléphone », tiré par une formule | aucun : un geste du client |
| Lire l'appel réel | `get_calendly_state` | `get_incoming_webhook` | les deux |
| Ranger sur la fiche | l'intégration (champs `calendly_`) | le mapping : téléphone, date, statut | `update_incoming_webhook` |
| Confirmer | automation « RDV pris » | scénario du webhook, anti-rebond à zéro | `create_scenario`, `update_incoming_webhook` |
| Rappeler la veille | automation « avant une date » | la même | `update_automation` |
| Annuler, reporter | la fiche se recalcule de tous les RDV | branche « Annulation » : un RDV par fiche | aucun ne compare deux RDV |
| Relancer qui n'a pas réservé | automation « sans RDV » | rien d'équivalent | aucun hors Calendly |
| Vérifier | la carte Calendly, le téléphone | la fiche (date vide), le téléphone | `get_contact`, `get_messages` |

Communs : la date en français (`CODE_DATE_LISIBLE`), le rappel « avant une date » sur un champ date et heure, des
modèles Service, l'essai réel au portable du client. Ce qui manque est rattaché à son étape : annuler sans toucher à
l'autre rendez-vous, et relancer hors Calendly (au backlog).

## La démonstration par le CSM (banc de Claude Code, séance `agenda_google`)

Première passe le 2026-12-16 à 16 h 19 UTC (rapport dans `docs/prive/banc-csm/`) : la méthode est tenue (bilan d'abord,
une question à la fois, niveaux et limites, accord avant d'écrire, bouton donné en entier, reprise après un 503 passager
sans rien recréer). Mais la SANDBOX portait déjà le montage de l'essai (webhook, scénario, automation allumée) : le CSM
l'a trouvé et a construit dessus, donc ni webhook créé ni réglages de Make donnés, et l'attendu de la séance n'est pas
jugeable. Le juge relève aussi qu'il pousse les boutons du rappel, que la recette « Suivi » porte d'elle-même. Son
brouillon sur « RDV - Rappel veille » est neutralisé (remis égal à la version publiée). À rejouer sur un espace sans ce
montage, une fois le rappel de l'essai 387 passé et l'essai rangé.
