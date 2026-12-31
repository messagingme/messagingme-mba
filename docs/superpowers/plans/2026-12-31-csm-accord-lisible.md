# Le CSM virtuel dit ce qu'il va faire, et montre ce qu'il a fait

Cinq défauts vus à l'essai réel de la relance de devis avec son PDF (27 décembre 2026), causes relues sur les séances gardées en production.

## Ce qui change

1. **L'accord se lit.** Quand le CSM demande l'accord avant un réglage, le panneau dit le nom de l'objet, le scénario, le déclencheur, le champ et
   sa valeur, l'agent IA, dans la langue de l'écran. Ces lignes se tirent des ARGUMENTS de l'appel, jamais des mots du modèle. Le serveur y ajoute
   les noms que l'appel ne porte que par identifiant (`noms`), lus dans l'espace, jamais celui d'un contact. « Le détail » garde l'appel entier.
   La règle « toute écriture après une lecture de tiers attend l'accord » ne bouge pas.
2. **La fiche créée s'ouvre.** `create_contact` met aussi à jour un contact déjà là, que la liste (les plus récents) ne montre pas : l'écran ouvre la
   fiche par son identifiant, comme pour `update_contact`.
3. **« Bonjour Claire Martin »** : la variable `name` est le nom entier de la fiche, le CSM l'annonce ainsi ; le prénom seul demande le champ `prenom`
   rempli partout.
4. **L'essai sur un téléphone** : le CSM prévient que la relance ne part pas vers un téléphone qui a écrit au numéro pendant le délai, et comment dater
   l'essai.
5. **Changer de niveau en route se dit**, en une phrase, avec ce que la personne y gagne et y perd.

## Interfaces

- `ExecuteurOutilsCsm.nomsCites(tenantId, args)` : `{ [identifiant]: nom }`, chaque lecture à part, une panne n'efface que le sien.
- La vue de la séance : `accord.noms`, facultatif pour le panneau (la console se publie avant l'API).
- `web/lib/declencheur-en-mots.ts` : la phrase d'un déclencheur, sortie de l'écran Automation, qui l'emploie toujours.
- `web/lib/accord-csm.ts` : les lignes d'un accord, une fonction pure.

## Tests

Les lignes par outil (automation, champ, valeur, agent, modèle), un argument illisible ou coupé (aucune ligne, le détail reste), un nom absent ; les noms
lus dans l'espace de la séance seulement, une panne isolée, jamais un contact ; la cible de `create_contact` ; les textes de la méthode et de la
recette ; l'accord d'une automation à l'écran (e2e). Chaque garde vérifiée dans les deux sens.

## Méthode de livraison

Implémenteur seul, puis UNE relecture indépendante du diff : l'accord est la garde qui protège l'espace d'un texte de tiers, et ce qu'il montre décide
du clic. Réversible, sans migration. La console se publie au push et tolère l'API d'avant ; l'API ensuite, puis le plugin (la recette et la méthode y
sont). Essai réel qui clôt le lot : l'essai de la relance de devis rejoué dans la SANDBOX, à partir du 1er janvier (budget de la clé d'IA remis à zéro).
