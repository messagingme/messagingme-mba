# Parité des deux CSM, lot 6 : les retours de l'essai 401 (la campagne de bout en bout)

## Le constat

L'essai 401 (Julien, 2026-12-21, SANDBOX) : « ça a globalement bien marché », la campagne n'est partie qu'à son
téléphone et le filtre a tenu. Ses retours, dans ses mots :

1. « Il me propose de mettre le PDF dans ma médiathèque, très bien, mais ce qui serait top c'est qu'on puisse le faire à
   partir de la fenêtre du CSM avec un petit bouton propre « Rajouter un document dans la médiathèque ». »
2. Le lien de la page de mise en ligne (`/mise-en-ligne?id=…`) « n'était pas un lien cliquable dans la conversation » ;
   « le lien pour envoyer en test la campagne n'est pas cliquable », « je dois faire un copié-collé dans la barre
   d'adresse ».
3. « Pour valider un scénario et le publier, je préférerais que le CSM ouvre carrément le scénario et que la flèche
   pointe vers le bouton « Publier » en haut à droite, et en même temps dans la conversation propose le lien qui pointe
   vers l'écran « Publier les modifications ». »
4. « Une fois cliqué pour publier, le bouton « Ouvrir la page de mise en ligne » dans la barre du CSM est toujours
   apparent au niveau du résumé du besoin (il devrait a minima être grisé). »
5. La page de l'envoi d'essai de la campagne, « cette fois-ci tu ne m'ouvres pas la page » (les autres pages du oui
   s'ouvraient).
6. « J'ai appuyé sur « Publier les modifications » et le CSM aurait dû avancer ; c'est moi qui suis obligé de le
   relancer. »
7. « Au moment du choix de l'audience, ça serait bien que le CSM soit force de proposition : donne des exemples
   d'audience ; tu les donnes par étiquette mais ça parle moyennement ; dis « ceux qui ont commandé, parlé récemment »… »

## Les tâches

- **1. Le bouton de la médiathèque** dans le panneau du CSM (`web/components/PanneauCsm.tsx`) : un fichier choisi sur le
  poste entre dans la médiathèque de l'espace par la route que l'écran Médiathèque emploie déjà ; la séance le sait
  (un message au CSM qui nomme le document et son adresse), pour qu'il s'en serve sans redemander.
- **2. Les liens cliquables** : une adresse de la console écrite en clair par le CSM (absolue sur l'origine de la console,
  ou un chemin) devient un lien qui ouvre l'écran à côté du panneau, comme les liens déjà rendus ; une adresse hors de la
  console s'ouvre dans un nouvel onglet (`web/lib/csm-texte.ts`).
- **3. Publier un scénario** : la cible de la publication ouvre l'éditeur du scénario, la flèche sur son bouton
  « Publier » ; la conversation donne en plus le lien de la page « Publier les modifications ». La méthode et la consigne
  le disent pour la console.
- **4. Le bouton du résumé** : grisé (ou retiré) dès que la mise en ligne qu'il ouvre est faite, expirée ou remplacée.
- **5. Toute page du oui s'ouvre d'elle-même** : trouver pourquoi celle de l'envoi d'essai (`send_template_to_contact`,
  ou un autre outil passé par `appeler_outil`) ne s'est pas ouverte, et que tout `go_live` rendu ouvre sa page.
- **6. Le CSM avance après le clic** : quand une mise en ligne attendue passe à « faite » (publier, lancer, l'envoi
  d'essai), le panneau le dit au CSM dans la séance, qui enchaîne sur l'étape suivante sans que la personne relance.
- **7. L'audience par l'usage** : la recette `campagne` (étape 3) propose d'abord des audiences dites par ce que les
  clients ont FAIT (commandé récemment, écrit ce mois-ci, cliqué sur le dernier envoi, inactifs depuis trois mois,
  acheteurs d'un produit), chacune avec son nombre ; les étiquettes viennent en complément.

## Tests

Le lien cliquable (adresse absolue, chemin, adresse externe) ; la cible de la publication (éditeur et bouton) ; le
bouton du résumé grisé selon l'état ; l'ouverture de toute page du oui ; le message au CSM après le clic ; la recette.
E2e du panneau pour les gestes visibles. Gardes vues rouges par mutation. Avant le push : typecheck, lint, auto-attaque,
la suite, `web/` et l'e2e du panneau.

## Déploiement

Sans migration, sauf si le bouton de la médiathèque en exige une (il ne devrait pas). L'API et la console.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ces retours changent ce que la
personne voit et clique dans la console, et que le CSM qui « avance seul » après un clic touche au moteur de la séance
(une boucle ou un double envoi s'y cacheraient).

**Essai réel qui clôt :** Julien rejoue la campagne de l'essai 401 dans la console : le PDF ajouté par le bouton du
panneau, chaque lien cliquable, le scénario publié depuis l'éditeur ouvert par le CSM, le bouton du résumé grisé après,
la page de l'envoi d'essai ouverte d'elle-même, le CSM qui avance seul après chaque clic, des audiences dites par
l'usage.
