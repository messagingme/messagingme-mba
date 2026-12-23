# Le CSM montre comment joindre un fichier et répondre dans l'Inbox

## Le constat

Demande de Julien du 2026-12-09 : à « comment envoyer mon devis en PDF à ce contact ? », le CSM de la console doit donner le
chemin et mener au bon endroit. Essayé en production le 2026-12-23 : il explique bien le trombone (il lit la fiche d'aide), mais
ouvre une Inbox sans conversation et affiche « Ce que je voulais vous montrer n'est pas affiché sur cet écran ».

Deux causes : `send_message` et `reply_in_open_window`, qu'il n'appelle jamais, n'ont pas leur bouton dans
`BOUTONS_DES_EXCLUSIONS` ; et un lien `/inbox?c=` suivi alors que l'Inbox est déjà ouverte ne change pas de conversation.

## Ce que le lot fait

| Demande | Écran | Entouré |
|---|---|---|
| envoyer un fichier (`send_message`, image, vidéo ou PDF) | l'Inbox, cette conversation | le trombone « Joindre un fichier » |
| répondre (`reply_in_open_window`, ou `send_message` sans fichier) | l'Inbox, cette conversation | la barre de réponse |

- 🔴 Rien ne part : les deux outils restent interdits au CSM, seul le clic de la personne envoie.
- La méthode de la console dit de lire d'abord la conversation et sa fenêtre de 24 h, et de demander de quel contact il s'agit
  quand rien ne le dit. Fenêtre fermée : un modèle, préparé par le CSM.
- L'Inbox suit un lien `?c=` à chaque fois, et retire ce paramètre dès que la personne choisit une autre conversation : le même
  lien, suivi de nouveau, y ramène.
- La fenêtre « Joindre un fichier » dit qu'un fichier pris sur l'ordinateur reste dans la médiathèque.

Hors du lot : l'envoi préparé par le CSM puis envoyé au clic (à cadrer avec Julien).

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante : quelques fichiers, réversible, et aucun chemin d'envoi n'est touché.

L'essai réel qui clôt le lot : dans la SANDBOX, « Comment j'envoie mon devis en PDF à <un contact> ? » ouvre sa conversation et
entoure le trombone.

## Tests

- `tests/csm-cibles.test.ts` : les deux exclusions, leur lien, le fichier et le texte distingués, l'écran seul sans identifiant.
- `tests/csm-chercher-outils.test.ts` : l'appel ne part pas, l'écran et le repère sont rendus.
- `web/e2e/csm-inbox.spec.ts` : le trombone de LA conversation entouré ; d'une conversation à l'autre sans quitter l'Inbox ; le
  même lien suivi deux fois ; une réponse arrivée après un choix à la main ; un lien introuvable ; la fenêtre fermée ; le retour
  du téléphone.

## Déploiement

La console d'abord ou l'API d'abord, sans ordre imposé : l'ancienne console ne connaît pas le nouveau lien et l'affiche en texte,
l'ancienne API ne l'écrit jamais. `migration=aucune`.
