# Le tunnel du numéro, suivi du lot 1 : moins de texte, l'historique qui reste : plan

> **Pour qui exécute :** sous-skill requise : superpowers:executing-plans (un implémenteur, une relecture indépendante en
> fin de lot).

**But :** quatre retours de Julien sur le lot 1 en production (2026-12-17), devant l'écran.
1. Le chemin de l'API pose la même question que celui de l'application, « Souhaitez-vous qu'on vous fournisse un
   numéro ? », et les deux ont des réponses qui disent ce qu'elles font : « Oui, Messaging Me fournit un numéro » et
   « Non merci, je fournis moi-même un numéro ».
2. « Mettez un numéro à vous dans l'application » devient un avertissement d'une ligne : « Avant d'appuyer sur « Ouvrir
   la fenêtre de Meta », assurez-vous que votre numéro est enregistré sur votre application WhatsApp Business. »
3. Le bloc qui garde l'application ne garde que deux lignes (« Pas encore de compte Meta Business ? La fenêtre de Meta
   permettra de le créer en chemin. », seulement sans compte ; « Saisissez votre numéro dans « Saisir un nouveau numéro
   de téléphone », puis suivez les écrans. ») et un bouton plus gros ; le conseil de l'ordinateur et le bouton sous
   l'erreur 3441072 (lot D d'une autre session) restent.
4. L'historique reste : les questions répondues restent à l'écran quand une issue est choisie, la suite s'affiche
   dessous ; la dernière réponse mène droit à sa suite, sans carte intermédiaire qui redemande ce qui vient d'être dit
   (« Votre numéro API / J'ai déjà un numéro », « Fournissez-moi un numéro » après « Oui, Messaging Me fournit un
   numéro »).

**Architecture :** la réponse finale choisit l'issue dans le gestionnaire du clic (le réducteur est pur : l'état suivant
se calcule avant de répondre), le parcours affiche l'arbre puis l'issue, et une réponse changée en amont efface l'issue.
La question du numéro de l'API change de sens (« oui » = un numéro fourni), comme celle de l'application ; la mémoire de
l'onglet passe en version 2 pour ne pas rejouer une réponse de l'ancien sens. Textes à leur source (console, vitrine,
skill, fiches), parité tenue par les tests.

**Conception :** `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md` ; ces retours la complètent (le
journal les date).

## Méthode de livraison

**En direct**, avec **une relecture indépendante en fin de lot**, parce que c'est l'interface du tunnel : réversible,
jugée à l'œil, couverte par les e2e de la page. Le chemin de production qu'elle touche (l'ouverture de la fenêtre de Meta,
le paiement du numéro fourni) ne change pas de code : seuls l'ordre d'affichage et les textes changent ; les e2e de la
page et de `/brancher` le tiennent. Aucune route ni migration.

**Essai réel :** Julien parcourt l'API avec son numéro (la fenêtre de Meta directement sous la question, l'historique au-dessus),
l'API avec un numéro fourni (le paiement directement), l'application avec son numéro (l'avertissement d'une ligne), et
garde son application (deux lignes, le gros bouton).

## Tâches

1. **Textes et arbre** (`web/lib/questions-numero.ts`, `scripts/vitrine/tunnel-textes.ts` en trois langues, la skill et
   le README du plugin, les fiches FR et EN) : la question de l'API, les réponses des deux questions, l'avertissement, les
   deux lignes de la coexistence. Tests de parité d'abord.
2. **Le parcours** (`web/components/ParcoursNumero.tsx`, `web/lib/tunnel-garde.ts`, le CSM `tunnel-csm.ts` et
   `tunnel-annonce.ts`) : l'arbre toujours affiché dans la console, l'issue dessous, choisie par la dernière réponse, plus
   de « Retour » ; e2e d'abord (l'historique visible avec l'issue, la fenêtre de Meta sous la question, plus de carte
   intermédiaire, le bloc de coexistence à deux lignes).
3. **Vérifier, relire, publier** : typage, lint, tests racine ciblés, console, e2e de la page et de `/brancher` sur un
   build de production, captures de l'aide refaites, vitrine en trois langues, relecture, push, CI, déploiement de l'API
   (le CSM), `aide:charger` par le déploiement, plugin.
