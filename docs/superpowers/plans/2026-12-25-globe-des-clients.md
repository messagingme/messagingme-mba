# Le globe des clients

**But** : une page de la vitrine où la Terre tourne en direct et où chaque pays d'un client est allumé, d'après l'indicatif de son numéro WhatsApp.

**Décisions de Julien (2026-12-25)** : un globe 3D ; le pays allumé, jamais un nombre par pays ni notre taille ; tout numéro relié compte, Free
comprise ; un lien en pied de page, sans toucher au menu ni à l'accueil. 🔴 Le rendu lui est montré avant la mise en ligne.

## Les approches

| | Pour | Contre |
|---|---|---|
| **WebGL écrit à la main** (retenue) | fluide au téléphone, aucune dépendance, une quinzaine de kilo-octets | un navigateur sans WebGL ne voit que la liste des indicatifs |
| Une librairie 3D | moins de code | des centaines de kilo-octets sur une vitrine sans build |
| Une vidéo ou une image | rien à calculer | pas en direct |

## Tâche 1 : la route des pays

`GET /vitrine/pays` (`src/http/pays-vitrine.ts`), classe `anonyme`, lue par `src/account/pays-des-clients.pg.ts`.

- Elle rend `{ pays: [{ iso, indicatif }], dernier }`, triés par indicatif : ni nombre, ni date, ni numéro, ni espace. `dernier` est le pays
  du dernier numéro relié.
- Comptent : les numéros reliés d'un espace dont un membre actif n'est pas des nôtres. Écartés : un numéro délié, un numéro que nous
  fournissons (son indicatif est le nôtre, pas celui du client), un numéro sans pays reconnu.
- Lue en base au plus une fois par minute et par copie, quoi que mette l'appelant dans l'adresse. Un échec ne se garde pas.
- `access-control-allow-origin: *` sur cette route seule, comme `GET /openapi.json` : aucune donnée personnelle, ni cookie ni jeton.

**Tests** : la réponse ne porte que ces deux clés ; le doublon d'un pays ; le cache ; l'échec non gardé ; en intégration, chaque exclusion.

## Tâche 2 : la page

`site/nos-clients-dans-le-monde/`, `site/globe/globe.js`, `site/globe/donnees.js`, `site/globe/globe.css`, et ses jumelles anglaise et portugaise.

- Les terres en points, le côté éclairé là où il fait jour ; chaque pays allumé l'est sur toute sa surface, avec son nom au bout d'une tige, qui
  passe l'horizon quand la Terre tourne (des noms et non des indicatifs, et la surface entière : retours de Julien le soir même).
- On la tourne à la main, dans tous les sens, et elle reste où on la laisse. Un pays ou une région de la liste, survolé, touché ou atteint au
  clavier, y amène la Terre.
- La page relit la route chaque minute tant qu'elle est visible : un pays jamais vu s'annonce et fait une onde ; un dernier arrivé qui change ne change que sa ligne (il recule aussi quand un numéro se délie).
- Un bouton arrête la rotation ; `prefers-reduced-motion` l'arrête d'office. Rien ne se dessine quand le globe est hors de l'écran.
- API muette : le titre reste vrai, la Terre tourne sans lumières, la liste est vide et ne se montre pas.

**Tests** : la table des pays couvre chaque pays que la bibliothèque de numéros peut rendre ; le soleil à deux dates connues ; un corps abîmé ne
casse rien ; l'adresse appelée est celle que l'API monte. Puis des captures, au bureau et au téléphone.

## Tâche 3 : le lien et le référencement

Le lien dans les trois pieds de page, les pages régénérées, le plan du site, `llms.txt`.

## Ordre de livraison

L'API d'abord (aucune migration), la page ensuite : l'inverse montrerait un globe éteint. La page ne part qu'après l'accord de Julien sur le rendu.

## Méthode de livraison

**En direct**, avec une relecture indépendante en fin de lot : une route en lecture seule et une page neuve, réversibles, qu'aucun chemin d'envoi
n'emprunte. Le rendu se juge à l'œil, pas par une boucle.

**L'essai réel qui clôt le lot** : Julien ouvre la page en ligne, sur son ordinateur et sur son téléphone, et y lit de vrais pays.
