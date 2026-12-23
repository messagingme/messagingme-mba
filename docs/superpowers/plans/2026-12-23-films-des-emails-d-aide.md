# Un film par blocage dans les e-mails d'aide à la connexion

**But** (demande de Julien, 2026-12-23) : l'e-mail d'aide montre en vidéo le geste qui a bloqué, avec ce qu'on a déjà
filmé, et dit ce qu'il faut encore filmer.

## Méthode de livraison

**En direct**, sans agent, avec une relecture indépendante en fin de lot : les e-mails partent vraiment, mais rien ne change
sur le choix du destinataire, le moment ni le dédoublonnage. Aucune migration, retour arrière par l'image précédente. Les
films se jugent à l'œil, donc par planches puis par Julien.

**Essai réel qui clôt** : depuis `/ops`, s'envoyer les quatre e-mails d'aide, les ouvrir dans Gmail sur ordinateur et sur
téléphone, lancer chaque vidéo ; puis, sur un espace d'essai, quitter la fenêtre de Meta sur un téléphone et vérifier que
l'e-mail reçu une demi-heure après porte le film du téléphone.

## Ce que disent les échecs (trente jours de production)

| Blocage | Poids | E-mail | Film |
|---|---|---|---|
| Lien perdu avec Meta | la première cause, plus de la moitié en moins de deux minutes | `aide_connexion_perdue` | parcours complet |
| Fenêtre quittée ou sans réponse | la deuxième | `aide_connexion` | parcours complet |
| Choix du compte Meta | quelques espaces | `aide_connexion_compte` | choisir ou créer son compte |
| Écran du code | quelques espaces | `aide_connexion_code` | valider le code |
| Liaison coupée par Meta | rare | `coexistence_coupee` | parcours complet |
| Jamais commencé | | `relance_numero` | parcours complet, adressé à qui garde son application |
| Espace neuf | | `bienvenue` | le film de bienvenue, déjà en ligne |

Un appareil sur trois environ est un téléphone : pour lui, le film vertical déjà publié
(`connecter-telephone`) remplace celui de l'ordinateur, et l'autre reste proposé dessous.

## Tâches

1. **Les films** (`~/messagingme-videos/videos/aide-emails-connexion/monter.cjs`), français et anglais, dans `site/films/` :
   `connexion-parcours`, `connexion-code`, `connexion-compte`, chacun avec son affiche JPG (Gmail
   retire les autres formats). La fenêtre de Meta est découpée de son écran. Aucun nom de client, aucun numéro de client.
2. **Le catalogue** : `src/emails-produit/films.ts` (adresse, affiche, durée) et `film` sur `ModeleEmail`, à côté de `aide` :
   vient du code, jamais de `/ops`.
3. **Le rendu** : l'affiche cliquable entre le corps et le bouton, puis le lien en clair (les images sont souvent bloquées).
   Les cinq autres langues reçoivent le film anglais, et l'e-mail le dit.
4. **L'appareil et le chemin** : lus au journal, sur la dernière ouverture de la fenêtre, à l'émission ; figés avec les valeurs
   sous `_appareil` et `_voie`. Les films montrent l'application gardée (30 espaces sur 32) : aucun autre chemin ne les reçoit.
5. **Les textes** : le dernier bouton se nomme (« Terminer », « Ignorer et terminer la configuration », « Continue to feature
   setup » : trois versions vues). Sa couleur change de l'une à l'autre : « le bouton bleu » désigne parfois l'ajout d'une
   carte.

## Tests

- Chaque film cité existe dans le dépôt, avec son affiche JPG, dans les deux langues, et sa durée écrite est la vraie.
- Chaque e-mail d'aide à la connexion porte un film ; aucun texte ne dit plus « bouton bleu ».
- Téléphone : le film vertical ; ordinateur ou inconnu : l'autre. Rendu en sept langues, texte en clair compris.
- Numéro fourni ou relié par l'API : aucun film de l'application gardée, sur aucun appareil.
- En base (CI) : l'appareil et le chemin de la dernière ouverture, de SON espace seulement.

## À filmer (ce que la matière actuelle ne montre pas)

1. Le dernier écran de Meta sur ordinateur, dans sa version d'aujourd'hui : ses boutons, leur libellé, leur couleur.
2. Le parcours complet sur un iPhone (Safari et le menu iPhone de WhatsApp Business) : tout est filmé sur Android.
3. L'interface de Meta en anglais sur ordinateur : la version anglaise des films montre des écrans français.
4. La fenêtre de Meta qui ne s'ouvre pas : bloqueur de publicité, fenêtres surgissantes refusées.
5. « Pas de message de Facebook Business ? » : la suite après « Business apps and services », jusqu'au code.
6. Poser sa carte chez Meta, pour les e-mails qui parlent du paiement.
7. Le numéro fourni, en court (une minute) : le film existant dure trois minutes et passe par Claude Code. Sans lui, qui échoue
   sur ce chemin reçoit un e-mail sans film.

## Ordre de sortie

Les films d'abord (`site/`, publié au push), vérifiés en ligne ; puis l'API et le worker : un e-mail ne doit jamais partir
avec une vidéo absente.
