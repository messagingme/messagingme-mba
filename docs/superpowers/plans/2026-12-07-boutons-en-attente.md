# Les boutons en attente, lisibles par Claude

Le 2026-12-07 au soir, le banc du lot 3 du CSM (`ff173b981`) a rejoué la reprise d'une séance coupée dans une session
neuve, sans mémoire : le CSM relisait l'espace et ne recréait rien, mais il ne savait pas qu'un bouton attendait encore
le clic de la veille. `get_go_live` exige l'identifiant, et aucun outil ne liste les pages du oui ouvertes : il n'a dit
qu'une fois sur deux que son nouveau bouton remplaçait l'ancien. Une session neuve, un autre poste ou un collègue ont
le même trou. Julien a délégué la nuit (« t'as rien à faire cette nuit pour avancer le code ? »).

## Les décisions

1. **`get_setup_state` rend `boutons_en_attente`** : les pages du oui encore ouvertes de l'espace (proposées, ni échues
   ni remplacées), les 10 plus récentes, chacune comme l'outil qui l'a préparée la rend (`go_live_id`, `bouton`, `lien`,
   `expire_le`). Jamais le récapitulatif ni les actions : ils peuvent nommer une personne, le libellé du bouton nomme
   seulement l'effet.
2. **Lue à côté de l'étape suivante**, comme `nom_espace` et `bien_demarrer` : elle ne la change pas ; illisible, elle
   vaut `null`, sans rien arrêter, et le journal le dit.
3. **Qui a l'accès MCP de l'espace la voit** (un administrateur, ou une clé d'API créée par un administrateur) : un lien
   de page du oui n'agit qu'avec un administrateur connecté, et ce que `get_go_live` en dit, cet appelant le lit déjà
   ailleurs dans son espace (les fiches, les membres). La console n'a pas de liste de ces boutons, seulement leur page.
4. **La méthode du CSM s'en sert à la reprise** : redonner le dernier bouton qui attend plutôt que d'en préparer un
   autre, ou dire que le nouveau le remplace.

## Livraison unique

`src/mise-en-ligne/store.pg.ts` (`ouvertes`, une requête filtrée par `tenant_id`, servie par l'index de l'espace),
`src/mcp/mise-en-service.ts` (la lecture et son type), la description de `get_setup_state` (`src/mcp/outils.ts`, la
borne de 10 annoncée), `src/csm/methode.ts`, les tests, les documents générés depuis les descriptions des outils, et la
doc (`documentation.md`, `features.md`, le journal, `wip.md`).

## Tests

Unitaires sur des faux : la forme rendue, l'espace demandé et lui seul, une panne qui rend `null` sans changer l'étape.
Intégration (le Postgres jetable de la CI, et le banc PGlite avant le push) : seules les propositions ouvertes de
l'espace, ni échues, ni remplacées, ni acceptées, la plus récente d'abord, et la borne. La méthode : la phrase de la
reprise. Chaque garde vérifiée dans les deux sens.

## Déploiement

L'API seule (`migration=aucune`), quand Julien peut approuver ; rien dans `plugin/`.

## Méthode de livraison

En direct, parce que c'est une lecture seule, bornée, sur une table déjà filtrée par espace, sans migration ni
écriture, et que ses critères se tiennent par des tests ; une relecture indépendante en fin de lot. L'essai réel qui
clôt le lot : après le déploiement, la séance « reprise » du banc rejouée, dont la session neuve trouve le bouton de la
veille dans `boutons_en_attente` et le redonne, ou dit que le nouveau le remplace.
