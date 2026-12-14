# CSM de la console : les corrections de l'essai 372 (ce que l'écran affiche, mot pour mot)

Essai 372 joué par Julien le 2026-12-14 sur un espace Entreprise sans numéro (« Test CSM Vrtuel »), page « Connecter
WhatsApp » accompagnée par le CSM. Cinq écarts, une même cause : le CSM ne sait pas ce que l'écran affiche.

1. Il a décrit un bouton « payer le numéro fourni » et une vidéo absents de l'écran : la page lui annonce les boutons que
   la carte du chemin choisi PEUT afficher (`BOUTONS_DU_CHOIX`), pas ceux qu'elle affiche (en Entreprise, « Obtenir mon
   numéro » seul, la vidéo jamais par la ligne de crédit).
2. Il a nommé « la fenêtre de Meta » un bouton qui ne s'appelle pas ainsi (Julien : « faut que les instructions soient
   rigoureusement identiques au format des boutons »). Il ne reçoit que des clés de zone, aucun libellé.
3. À « en fait j'ai déjà un numéro », il n'a pas pu montrer « J'utilise un numéro existant » : la question de la ligne de
   crédit (« Quel numéro voulez-vous connecter ? », `QuiRegleMeta`) n'est ni une zone, ni annoncée (« pas encore », 4.5).
4. Il a reposé « Avez-vous déjà un numéro, ou préférez-vous qu'on vous en fournisse un ? », réponse déjà donnée sur la page.
5. Ses phrases liées ressemblent à des liens d'action (Julien : « on dirait que c'est un lien cliquable »).

## Méthode de livraison

En direct, par moi, puis UNE relecture indépendante du diff : c'est la consigne du modèle et le panneau que voient les
clients (la production emprunte ce chemin), mais c'est réversible, sans migration, et vérifiable par des tests
unitaires et e2e. Deux livraisons, parce que la console part au push et l'API à son déploiement : la route apprend
d'abord à lire ce que la console enverra, puis la console l'envoie. L'essai réel 372, rejoué par Julien sur le même
espace, clôt la livraison.

## Tâches

- **A. L'API (livraison 1)** : la question de la ligne devient une étape (`ligne`) et des zones (ses deux réponses, le bloc
  qui les porte, « Connecter mon numéro ») ; l'étape transmise porte, facultatif, `ecran` : ce qui se clique à l'écran, de
  haut en bas, sa clé, son libellé exact et la réponse choisie. Le modèle le lit à la place des boutons possibles. La
  consigne : un bouton se nomme par son libellé exact, mot pour mot ; on ne lie que ce que l'écran affiche ; pour changer
  de réponse, l'autre réponse de la question, toujours affichée ; jamais une question que l'écran montre répondue.
- **B. La console (livraison 2, après le déploiement de A)** : l'étape s'annonce à chaque rendu avec ce que l'écran
  affiche, lu à l'écran (un bouton, un lien, visibles), et seulement quand cela change ; `QuiRegleMeta` annonce la
  question de la ligne ; le panneau transmet l'étape une fois l'écran stable (700 ms), et de nouveau quand ce qui se
  clique change. Les phrases liées : couleur de la marque et une petite flèche ↗, sans soulignement (décision de Julien).

## Tests

Unitaires : les zones de la ligne portées par la page, chaque étape annoncée passe la route, `ecran` borné et rendu au
modèle à la place des boutons, la consigne. E2e : la question de la ligne annoncée (plus celle du paiement) ; le numéro
fourni par la ligne en Entreprise ne transmet que « Obtenir mon numéro », avec son libellé, et la réponse choisie.

## Déploiement

A : push, CI lue job par job, `deploy-scaleway.yml` (`migration=aucune`), approbation de Julien. B : push après le `up`.
