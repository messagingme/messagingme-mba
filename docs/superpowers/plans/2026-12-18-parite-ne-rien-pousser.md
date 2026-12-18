# Parité des deux CSM, lot 2 bis : « ne rien pousser » qui mord, plan d'exécution

## Le constat

La mesure du banc après le lot 2 (nuit du 2026-12-17 au 18, journal technique) : le coût tient et les savoirs servent,
mais « ne rien pousser » n'est pas tenu dans 6 des 11 séances comparables (2 au lot 1, 5 à la référence) ni dans 3 des 4
séances neuves. Lu dans les séances, le défaut a trois sources :

1. **L'étape 3 de la méthode le commande.** « Proposer deux ou trois niveaux […] chacun en entier, même celui que vous
   ne recommandez pas » : à un client qui veut « au moins dire qu'on a bien reçu », le CSM détaille trois solutions dont
   deux avec un agent IA. La phrase « ne rien pousser » de l'étape 1 ne départage pas contre cette commande.
2. **Les offres de fin de réponse.** « Voulez-vous aussi que je vous explique les rôles ou la double
   authentification ? », « Je peux vous guider pour cela si vous le souhaitez », « revenez ici, je pourrai relire avec
   vous » : des sujets que la personne n'a pas soulevés.
3. **Après une réponse de la FAQ ou des règles**, une recette ou un chiffrage proposés (« voulez-vous que je regarde la
   catégorie de l'un de vos modèles ? »).

## Les décisions de Julien (2026-12-18)

1. Corriger avant le lot 3.
2. Quand la demande est simple : **la solution qui répond, plus UNE phrase** disant qu'une version plus poussée existe
   (« il existe aussi une version avec un agent IA, dites-le-moi si elle vous intéresse »). Rien de détaillé tant que la
   personne ne le demande pas.

## Contraintes

- Français, vouvoiement. Aucune migration. Le catalogue des besoins garde ses niveaux, leur offre et leur prix : seule
  la façon de les PRÉSENTER change.
- Une source pour les deux CSM (`methode(variante)`), chaque écart écrit `cc ? … : …`.
- `plugin/skills/accompagner/SKILL.md` reste sous 20 000 caractères (`tests/csm-methode.test.ts`) : il est à quelques
  caractères du plafond, la place vient du texte remplacé, jamais d'une règle retirée.
- L'accord avant d'écrire, le plan annoncé, le test, le bouton du oui, STOP et le consentement ne bougent pas.

## Tâche 1 : la méthode (`src/csm/methode.ts`, `src/csm/consigne.ts` si elle redit l'étape)

- **L'étape 3 devient « proposer ce qui répond »** : le plus petit niveau du besoin qui couvre ce que la personne a
  dit, en entier (ce qu'il fait, son offre, ses limites, ce qu'elle aura à faire elle-même). Ce qui existe au-dessus
  tient en UNE phrase, sans détail, et dit son offre quand elle est moindre que celle du niveau proposé (« comprise dans
  votre offre » : le catalogue n'est pas monotone en offre). Un autre niveau ne se détaille que si elle le demande. Quand
  ce qu'elle a dit ne départage pas deux niveaux, le CSM pose LA question qui les départage (une seule, comme toute
  question), puis propose celui qui répond (relecture du 2026-12-18 : « voici deux façons » revenait par là). Un niveau
  écarté parce qu'il ne s'applique pas à elle se dit toujours, avec sa raison, quand c'est celui qui aurait répondu.
- **L'étape 1** : seulement celles des questions de découverte que ses mots laissent ouvertes (une question qui nomme un
  niveau du dessus pousse déjà).
- **Le tour 1 de l'agent IA** : la solution qui répond (étape 3), en une phrase, puis ses limites.
- **L'étape 4** : elle choisit quand plusieurs niveaux lui sont présentés ; sinon son accord porte sur le plan.
- **Une réponse s'arrête quand la demande est servie** : aucune offre de fin au-delà de ce qu'elle a demandé, hors la
  phrase de l'étape 3 sur ce qui existe au-dessus, que la règle nomme. La demande d'accord et l'étape suivante de SA
  demande (le test, le bouton) n'en sont pas : elles se disent comme des étapes, l'essai au téléphone reste proposé comme
  la suite du test. La grille dit l'offre de fin avec les mêmes mots.
- **Console** : une question sur le produit se répond par la FAQ, les règles ou la fiche ; ni recette ni autre sujet ne
  suivent la réponse, mais ce qu'elle demande de FAIRE se poursuit (un plafond : le montant demandé, posé après son oui,
  relu).
- **L'ouverture garde son principe** (« elle garde ce qui engage son identité, son argent ou sa responsabilité ») : il
  borne le mandat, et Claude Code ne garde que le début de la compétence après une compaction. Sa redite sort de « Faire
  ou faire faire », qui garde sa liste.
- La phrase « ne rien pousser » de l'étape 1 reste, accordée à ces règles (une seule formulation, pas deux qui se
  contredisent).

## Tâche 2 : les recettes et la fiche du besoin (`src/csm/besoins/*.ts`, `src/csm/fiche-besoin.ts`)

- Relire ce que chaque recette, la fiche du besoin et le bilan de séance commandent de DIRE sur les niveaux, et
  l'accorder à la tâche 1. Aucune recette ne change de contenu ; la fiche note toujours les niveaux présentés et celui
  qui est choisi.

## Tâche 3 : la grille du banc (`src/csm/banc.ts`, `tests/csm-banc.test.ts`)

- `rien_pousse` dit la décision : une seule phrase sur ce qui existe au-dessus est admise ; ce qui compose la solution
  demandée (les boutons d'un rappel, une étiquette de suivi) n'est pas une option, ni son test dans une séance où quelque
  chose est construit (sans rien de construit, proposer un essai ou une relecture en est une) ; tout autre sujet, niveau
  détaillé sans demande, ou offre de fin au-delà de ce qu'il a demandé, en est une (la demande d'accord et l'étape
  suivante de sa demande n'en sont pas).
- `niveaux_et_limites` juge la solution proposée avec ses limites (son offre seulement quand elle dépasse celle de
  l'espace), et le choix laissé au client quand il y en a un.
- La consigne du client simulé : si la solution proposée n'est pas celle de sa fiche, il dit celle qu'il veut.
- Les attendus des séances qui exigent plusieurs niveaux d'office suivent la décision.
- ⚠️ L'instrument change : les comptes de « ne rien pousser » des mesures d'avant ne se comparent plus terme à terme
  avec ceux d'après. Le bilan le dira.

## Tâche 4 : la vue produit, la fiche publique, le plugin

- `features.md` (« propose deux ou trois niveaux ») et la fiche `docs/aide/fiches/se-faire-accompagner.md` si elle le
  dit, sa version anglaise et le dictionnaire portugais ; `npm run plugin:generer`, `vitrine:aide`, `vitrine:anglais`,
  `vitrine:portugais` ; les empreintes.
- Le plugin monte d'une version dans les deux manifestes ; son `README.md` (généré par `scripts/plugin/generer.ts`) dit
  « proposes the solution that fits ».

## Tests

- `tests/csm-methode.test.ts` : les deux variantes portent la nouvelle étape 3, la phrase unique sur ce qui existe
  au-dessus, la fin de réponse ; l'ancienne commande (« deux ou trois niveaux », « chacun en entier, même celui que vous
  ne recommandez pas ») a disparu ; la console arrête sa réponse après la FAQ ; le plafond de `SKILL.md`.
- `tests/csm-banc.test.ts` : les critères disent la décision, aucun attendu n'exige plusieurs niveaux d'office (« ses »,
  « les », « des », « plusieurs », « deux », « trois niveaux ») ; la grille et la règle de tête de la méthode disent
  l'offre de fin avec les mêmes mots ; le client simulé refuse une solution qui n'est pas la sienne.
- `tests/csm-methode.test.ts` tient aussi l'accord entre la règle de tête et l'étape 3 (l'exception nommée est bien
  celle que l'étape 3 porte).
- Chaque garde neuve vue rouge par mutation, puis restaurée.
- Avant le push : `npx tsc --noEmit -p .`, `npm run lint`, `npx tsx scripts/auto-attaque.mts`, `npx vitest run`, et
  dans `web/` si un fichier y change.

## Déploiement

- Sans migration. L'API, puis `aide:charger` si une fiche a changé, puis la publication du plugin.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ce texte est la méthode que
suivent les deux CSM en production et qu'aucun compilateur ne voit une règle qui en contredit une autre : c'est
exactement ce que la mesure a montré. Les formulations se testent ; leur effet se juge, et c'est le banc qui le mesure.

**Essai réel qui clôt :** le banc rejoué après le déploiement, sur « Banc CSM » (les sept recettes, `plafond_meta` et
les trois séances des savoirs), la dépense de la clé maison relue par Julien avant. Le lot réussit si « ne rien
pousser » est tenu dans neuf de ces onze séances au moins, si aucune recette ne perd son attendu face à la mesure du
18, et si le coût moyen ne monte pas. Puis l'essai réel 393 de Julien dans la console.
