# Parité des deux CSM, lot 8 : les scénarios, les formulaires et les publicités, faits par le CSM de la console

## Le constat

Après le lot 7, le CSM de la console fait encore faire à la personne les écritures de `ECRITURES_A_CARTOGRAPHIER`
(`src/csm/console/cibles.ts`), que Claude Code fait lui-même. Julien a choisi la famille suivante le 2026-12-22 : les
scénarios et les formulaires, avec ce qu'un scénario envoie et les publicités qui y mènent.

## Les écritures du lot (quatorze)

- **Scénarios** : `rename_scenario`, `create_scenario_report`, `update_scenario_report` (Analytics > Mes tableaux).
- **Formulaires WhatsApp** : `update_whatsapp_form` (un brouillon remplacé), `duplicate_whatsapp_form`,
  `refresh_whatsapp_forms` (relire chez Meta).
- **Ce qu'un scénario envoie** : `create_email_template`, `update_email_template`, `create_rcs_message`,
  `update_rcs_message`.
- **Publicités** : `create_ad_draft`, `update_ad_draft`, `pause_ad`, `set_ad_archived`.

Hors du lot : `set_template_per_recipient_document`, que l'écran Modèles ne montre pas encore.

## Tâche 1 : les cartographier

Chaque écriture mène à l'écran où se voit son effet, la ligne ou la carte de l'objet entourée (le scénario, le tableau,
le formulaire, le modèle d'e-mail, le message RCS, le brouillon de publicité, la publicité, dans la liste des archivées
si elle l'est). Relire les formulaires chez Meta ouvre leur liste. Un repère neuf dans `web/` s'ajoute avec son test et
son e2e. Une écriture qui rend un bouton du oui (`update_email_template` quand un scénario envoie le modèle) ouvre sa
page, par la règle commune.

🔴 Ce que le lot ne change pas :
- jamais l'éditeur d'un scénario ouvert d'office par une écriture (son enregistrement automatique écraserait la suivante) ;
- créer, publier ou reprendre une publicité dépense : cela reste un bouton de la console, que le CSM montre ;
- l'accord avant d'écrire après une lecture de tiers.

## Tâche 2 : les accords, la méthode et le panneau

Un remplacement entier (`update_whatsapp_form`, `update_rcs_message`, le corps d'un modèle d'e-mail changé tout de suite)
perd ce que la personne avait écrit, sans retour : il attend son accord, raison `ecrasement`. Les libellés du panneau
pour ces outils, et ce que la variante console de la méthode dit de ces gestes s'il le faut.

## Tests

Les cibles et leurs repères (`tests/csm-cibles.test.ts`), les accords, la liste figée des outils de la console, les
libellés, les e2e des repères neufs. Gardes vues rouges par mutation ; avant le push : typecheck, lint, auto-attaque, la
suite, `web/` et l'e2e du panneau.

## Déploiement

Sans migration : l'API et la console ; le plugin seulement si un de ses fichiers change.

## Méthode de livraison

**Implémenteur par lot, avec une relecture indépendante et la revue du diff**, parce que ces écritures touchent ce que
les clients de nos clients reçoivent (un formulaire, un e-mail, un message) et la dépense publicitaire, et que leurs
gardes (l'accord, le bouton du oui) ne se voient pas au compilateur.

**Essai réel qui clôt :** Julien, dans la console de la SANDBOX : « renomme mon scénario de test », « duplique ce
formulaire et ajoute une question », « crée un modèle d'e-mail de bienvenue », « prépare un brouillon de publicité » ; à
chaque fois, l'écran s'ouvre et l'objet y est entouré.
