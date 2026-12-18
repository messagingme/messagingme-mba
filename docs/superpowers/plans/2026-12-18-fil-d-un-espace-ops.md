# Le fil d'un espace dans /ops (2026-12-18)

**Demande de Julien** : voir, pour un espace, dans l'ordre, ce qu'il a fait ET les e-mails qu'on lui a envoyés, avec leur
état (livré, ouvert, cliqué), sans lancer de sonde. Né de l'incident skhk0c : on disait « il n'a pas ouvert le mail »
alors que le suivi des ouvertures n'est pas allumé chez Resend (0 ouverture et 0 clic sur 355 e-mails, 2026-12-15).

## Méthode de livraison

**En direct**, sans agent, avec une relecture en fin de lot : une lecture seule sous la garde nominative de `/ops`,
dans un module existant (`ops-activation`), sans écriture ni chemin que la production emprunte pour un client. Les
critères se vérifient par des tests ; l'œil se pose à l'essai réel.

## Tâches

1. **Lecture** : `PgActivationStore.fil(code)` (`src/ops/activation.pg.ts`), transaction en lecture seule,
   délai de 20 s posé en `set local`. L'espace par `public_code` (ou son identifiant), puis, fusionnés et triés par date :
   la création de l'espace, les 300 dernières lignes de `audit_log` (action, cible, canal, détail, qui est non
   identifiant par construction), et les 100 derniers `emails_produit_envois` (une ligne à l'envoi avec son état, plus
   une ligne à l'ouverture, au clic, au rebond et à la plainte). Jamais l'adresse d'un membre.
2. **Route** : `GET /ops/activation/:code/fil` dans `src/http/ops-activation.ts` (même garde, même module,
   donc aucun câblage nouveau). 400 sur un code mal formé, 404 sur un espace inconnu, 503 sur une base qui traîne.
3. **Écran** : dans l'onglet Activation, un champ « Code d'espace » et un clic sur le code d'une ligne ouvrent le fil.
   Une mention dit qu'une ouverture est un indice (Apple Mail la compte à la réception, d'autres messageries bloquent
   l'image) et qu'un clic est la preuve ; et que le suivi ne compte que depuis son allumage chez Resend.
4. **Resend** (geste de Julien) : allumer le suivi des ouvertures et des clics sur le domaine d'envoi, et vérifier que
   le webhook `/webhooks/resend` reçoit `email.opened` et `email.clicked` (`EVENEMENTS_RESEND` les note déjà).

## Tests

- La route : garde posée, 400, 404, 503, et la vue rendue telle que la lecture la donne.
- La fusion : ordre par date, une ligne d'ouverture et de clic seulement si la date existe, aucune adresse dans la vue.

## Déploiement

API d'abord (`migration=aucune`), puis la console part au push : un écran qui appelle la route avant l'API affiche
« pas encore disponible » (le 404 est déjà traité par l'onglet).

## Essai réel qui clôt la feature

Julien ouvre `/ops`, onglet Activation, tape `skhk0c` : le fil montre les deux fenêtres Meta perdues, l'e-mail de
bienvenue et celui d'aide à la connexion à leur heure. Puis, le suivi allumé, un e-mail d'essai ouvert et cliqué par
Julien apparaît avec son ouverture et son clic.
