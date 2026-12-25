# Les demandes tordues posées au CSM, et la question qui attend un fichier

## Le constat

Seize demandes mal dites ont été posées au CSM en production, sur un espace d'essai, sans rien écrire. Treize sont bien traitées,
dont une date à vérifier contre les jours fériés : il écrit de lui-même la fonction et l'essaie. Trois défauts :

- **Des appels perdus.** Une lecture hors de sa liste, appelée par son nom, était refusée. Vingt-quatre séances sur soixante-dix-sept
  y ont perdu un ou deux pas, et il devinait mal le paramètre de `get_scenario`.
- **« La photo de leur facture ».** Il ne connaissait pas la question « Attendre un fichier », que la recette ne savait pas dire, et
  laissait croire qu'un agent IA lirait peut-être l'image. Un agent n'en reçoit que la légende.
- **« Mon agent répond n'importe quoi ».** Il l'essayait sur une question inventée, sans demander d'exemple.

## Ce que le lot fait

- Une lecture du catalogue part telle quelle ; une écriture hors de la liste passe toujours par `lire_outil` puis `appeler_outil`. Les
  quatre lectures d'un objet les plus appelées remplacent dans la liste quatre listes presque jamais appelées.
- La recette d'un scénario (`create_scenario`, `update_scenario`, `POST|PUT /v1/scenarios`) prend `fichiers_attendus` et `fichier_recu`,
  relus par `get_scenario` et joués par `simulate_scenario`.
- La méthode dit la fonction JS, la réponse redemandée qui se contrôle de nouveau, ce qu'un agent voit d'un fichier, et l'exemple réel
  d'abord.

Hors du lot : le moteur, qui jouait déjà ce bloc, et l'éditeur, inchangés.

## Suite : l'essai des flèches rejoué le même jour

Cinq gestes demandés au CSM dans la console. Supprimer un scénario, couper un accès, supprimer deux contacts : le bon bouton entouré.
« Je veux brancher Klaviyo » : la bonne carte ouverte, mais la flèche sur l'entrée « Intégrations » du menu, où l'on était déjà. Il avait
lu la consigne qui l'interdit. Donc, en direct aussi, sans migration :

- ouvrir une carte de Tools > Intégrations entoure cette carte ; pas encore branchée, l'encadré à remplir ;
- la recherche d'outils donne le nom des paramètres d'une lecture (il devinait `q` pour `query`).

L'essai réel qui clôt cette suite : redemander « je veux brancher Klaviyo » dans la SANDBOX, une fois l'API déployée.

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : le graphe écrit est celui que la production joue. Aucune migration.

L'essai réel qui clôt le lot : reposer au CSM en production la date fériée, la photo de facture et l'agent qui répond mal, puis, dans
la SANDBOX, envoyer une photo à un scénario écrit par Claude et voir « Fichier reçu » joué.

## Tests

- `tests/csm-appeler-outil.test.ts`, `tests/csm-console.test.ts` : la lecture qui part, l'écriture qui se refuse, la liste figée.
- `tests/workflow-recette-pilote.test.ts` : lecture, refus à leur chemin, bloc posé, aller-retour. `tests/workflow-simulation.test.ts` :
  quatre réponses, chacune comparée au vrai moteur. `tests/parite-editeur.test.ts` : l'entrée retirée de ce qui reste à l'éditeur.

## Déploiement

`migration=aucune` pour ce lot. L'API d'abord, puis le plugin, dont la méthode nomme les deux clés neuves.
