# Claude et le CSM choisissent le PDF d'un template dans un scénario

## Le constat

Depuis le 2026-12-21, un bloc « Envoi template » peut envoyer un autre PDF que le fichier d'exemple du template (« Document
envoyé »). La recette ne le dit pas : `get_scenario` rend le scénario en lecture seule, et ni Claude ni le CSM ne peuvent le poser.

## Ce que le lot fait

- L'étape template prend `document: { url }` : écrite dans `documentUrl`, relue, comptée parmi les dix fichiers de la recette.
- Refusé à l'écriture : un template sans en-tête document, un template dont le PDF vient de la fiche ou de l'appel, un fichier dont
  le contenu n'est pas un PDF, une adresse qui n'est pas en https ou ne finit pas par `.pdf` (l'envoi la lirait comme une image).
- La simulation dit quel PDF partirait.

Hors du lot : les deux jaunes d'écran du même bloc (`todo.md`), et l'envoi lui-même, inchangé.

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : l'envoi n'est pas touché, mais le graphe écrit est celui que la
production joue. Aucune migration.

L'essai réel qui clôt le lot : dans la SANDBOX, demander à Claude un scénario dont le premier message est un template à en-tête
document avec un autre PDF, le recevoir sur un téléphone, et voir ce PDF dans le bloc de l'éditeur.

## Tests

- `tests/workflow-scenarios-api.test.ts` : le PDF écrit et relu, les quatre templates qui le refusent, un fichier qui n'est pas un PDF.
- `tests/workflow-recette-graphe.test.ts` : l'aller-retour, l'adresse en http qui ne se décrit pas.
- `tests/workflow-fichier-du-bloc.test.ts` : le type rendu. `tests/workflow-simulation.test.ts` : le PDF dit.

## Déploiement

`migration=aucune`. L'ordre avec la console est libre : elle lit et écrit déjà `documentUrl`.
