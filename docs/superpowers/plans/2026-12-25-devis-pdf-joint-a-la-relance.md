# Le devis en PDF joint à la relance

## Le besoin

La recette « Relancer un devis » du CSM envoie un texte et, au mieux, un lien. Or beaucoup de clients envoient leurs devis en PDF. Le PDF
propre à chaque contact existe déjà, mais il n'arrive que de deux façons : recopié de HubSpot, ou donné par une adresse publique. Un devis
déposé dans la médiathèque n'a pas d'adresse publique : il ne pouvait partir ni par un envoi préparé, ni par un scénario.

## Ce que le lot fait

1. **Un PDF de la médiathèque de l'espace se lit par son code**, sans HTTP, partout où un PDF se donne par son adresse : `document_url` de
   `send_template_to_contact`, `recipients[0].document` de l'API, et l'en-tête d'exemple de `create_template` (une vidéo aussi).
2. **Le champ de fiche d'un modèle à en-tête Document accepte une adresse** `https` (la médiathèque, ou une adresse publique durable), en plus
   du code que HubSpot y pose. Le PDF est recopié pour ce contact au moment de l'envoi, 5 Mo au plus, par la recopie de l'API. Refus nommé
   au Journal des erreurs, jamais le fichier d'exemple à la place.
3. **`create_template` prend `document_from_field`**, le choix que l'écran Modèles offre déjà : la clé d'un champ de type lien.
4. **La recette** : la question « avec le PDF du devis ? », et la façon de le joindre aux niveaux 1 (envoi préparé) et 2 (le champ
   `pdf_du_devis` noté avec la date). Pas au niveau 3 : un webhook n'efface jamais un champ, un devis arrivé sans son PDF ferait repartir
   celui du précédent (rouge de la relecture) ; la relance y garde le lien du devis.

Partent avec lui les deux correctifs du CSM qui attendaient : la question posée en notant la fiche ne se répète plus, et « remplir l'encadré
d'abord, cliquer son bouton en dernier ».

Hors du lot : `POST /v1/templates` ne prend pas encore ce champ ; le premier bloc d'une automation HubSpot, Shopify ou WooCommerce refuse
toujours un modèle dont le PDF vient de la fiche (`todo.md`).

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : l'envoi d'un scénario est un chemin que la production emprunte. Aucune migration.

L'essai réel qui clôt le lot : dans la SANDBOX, déposer un PDF par le bouton du panneau, demander au CSM la relance d'un devis avec ce PDF,
et recevoir sur le téléphone de Julien le modèle avec SON devis, pas le PDF d'exemple.

## Tests

- `tests/entete-par-url.test.ts`, `tests/documents-recopie.test.ts` : la médiathèque de l'espace d'abord, un fichier d'un autre espace refusé,
  le nom gardé, la borne de 5 Mo.
- `tests/workflow-envois-bloc.test.ts` : une adresse sur la fiche est recopiée puis envoyée ; refusée, rien ne part ; un code `doc_…` comme avant.
- `tests/mcp-serveur.test.ts` : `document_from_field` enregistré, et ses refus. `tests/csm-catalogue.test.ts` : la recette.

## Déploiement

`migration=aucune` (`avant` si 0389 n'est pas encore appliquée). L'API d'abord, puis le plugin, dont la recette nomme `document_from_field`.
