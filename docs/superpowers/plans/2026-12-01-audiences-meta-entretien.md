# Lot 2 : l'entretien d'une audience Meta (une audience figée meurt)

Le lot 1 pousse un segment une fois. Sans entretien, l'audience vieillit de deux façons, et la seconde est un
problème de conformité, pas de fraîcheur :

- les contacts qui ENTRENT dans le segment après la poussée n'y sont jamais ;
- 🔴 **un contact qui répond STOP après la poussée reste ciblé par la publicité du client.** Le lot 1 garantit qu'un
  désabonné n'ENTRE pas dans une audience ; il ne le fait pas SORTIR de celle où il était déjà.

## Mesuré avant d'écrire (2026-12-01, base de production, lecture seule)

| Mesure | Résultat | Ce qu'elle décide |
|---|---|---|
| Le plus gros espace | **10 019** contacts poussables | 🔴 Juste AU-DESSUS des 10 000 par requête de Meta : un remplacement ne tient PAS en un appel. Une conception « un seul lot » aurait cassé chez le premier vrai client, à 19 contacts près |
| Deuxième plus gros | 4 092 | |
| Les sortants par espace (STOP, bloqués, supprimés avec numéro) | **13 au maximum**, 8 à 13 pour les gros espaces | Le retrait tient toujours en UN appel, donc retirer TOUS les sortants connus à chaque passage ne coûte rien et rattrape les anciens |

## La décision : deux gestes additifs, pas un remplacement

Meta offre `POST /{id}/usersreplace`, qui remplacerait le contenu entier. **On ne l'utilise pas**, et la raison est
dans ce que sa documentation NE dit pas : avec plus de 10 000 membres la session s'étale sur plusieurs lots, et aucune
page ne dit si l'ancien contenu reste en place entre le premier lot et le `last_batch_flag`, ni ce qu'il advient d'une
session jamais terminée (worker tué au milieu). Pour une audience qu'une publicité cible en ce moment, cette fenêtre
est un risque non mesurable depuis chez nous.

L'entretien est donc fait de deux appels indépendants, chacun atomique, chacun idempotent :

1. **Retirer** (`DELETE /{id}/users`) les sortants connus de l'espace : `opt_out_at`, `blocked_at` ou `deleted_at`
   non nuls, numéro encore présent. Tous, pas seulement les nouveaux : c'est idempotent, ça coûte un appel, et ça
   rattrape ce qu'un passage manqué aurait laissé. **C'est le geste de conformité, donc il passe en PREMIER.**
2. **Rajouter** tout le segment, en réutilisant le travail du lot 1 : l'audience est rouverte (curseur remis à zéro,
   statut `en_cours`) et son job enfilé. `POST /users` est additif et Meta dédoublonne, donc repousser un contact déjà
   présent est sans effet.

🔴 **La limite de ce choix, écrite ici pour qu'elle ne surprenne personne** : un contact qui quitte le segment par un
critère que rien ne date (une étiquette retirée, un changement de pays) n'est PAS retiré de l'audience, faute de savoir
qui est dedans. Le STOP, le blocage et la suppression, eux, sortent, parce qu'ils sont datés sur la fiche. Pour une
remise à plat complète, le geste reste de supprimer l'audience et de la recréer, ce que le lot 1 permet déjà.

⚠️ Meta annonce jusqu'à 24 heures pour appliquer un changement de membres : l'entretien tourne une fois par jour, pas
plus souvent, et une audience vue il y a moins de 20 heures est sautée.

## Méthode de livraison

**Implémenteur par lot, avec revue humaine du diff**, parce que ce chemin décide qui une publicité de client peut
atteindre : un désabonné qu'on oublie de retirer est une sollicitation interdite, et aucun test ne juge si la liste des
sortants est la bonne. Les critères ne sont donc pas entièrement testables mécaniquement, il faut un œil sur la requête
qui désigne les sortants, d'où ce choix plutôt que feature-loop.

L'**essai réel qui clôt le lot** : sur un vrai espace, créer une audience, faire répondre STOP à un contact qui y est
(ou poser le refus à la main sur sa fiche), lancer l'entretien, et vérifier chez Meta que l'appel de retrait rend
`num_received: 1` puis que le passage d'ajout ne le fait pas revenir. Tant que ce geste n'a pas été fait sur de vraies
données, le lot est vert, pas éprouvé.

## Ce que le lot touche

- `MetaPubsCreationClient.retirerEmpreintes` : `DELETE /{id}/users`, qui LIT `num_received` comme l'ajout.
- `PgAudiencesPubStore` : `sortantsDuSegment` (les numéros à retirer), `aEntretenir` (les audiences dues), `rouvrir`.
- `src/pubs/audience-entretien.ts` : le balayage, isolé du câblage pour être exercé sans Meta ni base.
- Le worker : une minuterie quotidienne, à côté des autres balayages.
- **Aucune migration** : `maj_le` et `statut` suffisent, et retirer tous les sortants évite d'avoir à dater le dernier
  passage.
