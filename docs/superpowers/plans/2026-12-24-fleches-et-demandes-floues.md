# CSM de la console : la flèche sur chaque bouton, et les demandes floues

## Le constat

Cinq demandes posées au vrai CSM dans la SANDBOX (2026-12-24) et l'inventaire du code :

- trente-quatre outils sont refusés au CSM (ils suppriment, connectent, ou touchent un accès ou un secret) sans que la
  console sache entourer leur bouton : il ouvre l'écran, et avoue ne pas connaître le nom du bouton ;
- `update_webhook_endpoint` est refusé en entier pour son seul secret, alors qu'aucun écran ne change les événements d'une
  adresse : la personne était envoyée faire un geste qui n'existe pas ;
- « les gens répondent pas, faut les relancer mais pas trop » a été ramené à « des devis ou des paniers ? », le premier
  besoin qui y ressemblait. Une campagne restée sans réponse n'y était pas.

## Tâche 1 : le bouton de chaque exclusion

| Exclusions | Où | Entouré |
|---|---|---|
| supprimer un scénario | sa ligne, son menu ⋯ ouvert | « Supprimer » (le ⋯ si le menu est refermé) |
| supprimer une automation, un webhook entrant, un formulaire, un modèle d'e-mail, un message RCS, un champ, un fichier, un brouillon de publicité, un template, un membre | sa liste | « Supprimer », sur sa ligne |
| supprimer un tableau enregistré | le tableau ouvert | « Supprimer » |
| supprimer une fiche de connaissance | la fiche ouverte | sa croix |
| supprimer des contacts | la liste, ces contacts cochés et nommés | « Action » |
| effacer les messages d'une conversation | la conversation | « Effacer le contenu » |
| révoquer une clé d'API, une application | sa ligne | « Révoquer » |
| renommer un membre, son rôle, son accès | sa ligne | le champ, le menu, « Révoquer » ou « Réactiver » |
| le secret ou le dernier contenu d'un webhook entrant | son détail ouvert | le bouton |
| le secret d'un webhook sortant, une boîte d'envoi | sa ligne | « Renouveler le secret », « Modifier » |
| brancher Shopify, WooCommerce, Klaviyo, HubSpot, le RCS, la chaîne ; couper le RCS | leur carte | l'encadré ou le bouton |

Deux n'en ont pas, avec leur raison (`EXCLUSIONS_SANS_BOUTON`) : le branchement du numéro et son attente, que la page
« Connecter WhatsApp » mène question par question. Un test refuse désormais toute exclusion sans bouton ni raison.

`update_webhook_endpoint` passe dans la main du CSM ; seul `rotate_secret: true` reste une exclusion, comme l'arrêt d'une
campagne.

Rien ne se supprime de plus qu'avant : l'adresse ouvre, coche ou déplie, la confirmation de l'écran reste.

## Tâche 2 : une demande floue

Une règle dans « Découvrir » de la méthode, pour les deux CSM : une demande que plusieurs besoins couvriraient ne s'enferme
pas dans le premier qui lui ressemble ; le CSM redit ce qu'il a compris et pose une question ouverte sur la situation. Ce
qu'elle a déjà dit ne se redemande pas. Et le besoin « campagne » reconnaît une relance de ceux qui n'ont pas répondu.

## Tests

Les cibles et les liens de chaque exclusion, l'exhaustivité, le secret d'un webhook sortant refusé et ses autres réglages
permis, un e2e par écran qui s'ouvre autrement (menu ⋯, détail d'un webhook, fiche de connaissance, contacts cochés). Les
gardes vues rouges par mutation.

## Déploiement

Sans migration. L'écran part au push, avant l'API : il porte des repères que l'API d'avant n'emploie pas. La méthode est
commune : le plugin monte de version, publié après l'API.

## Méthode de livraison

**En direct, avec une relecture indépendante du diff**, parce que ce sont des repères et des textes, réversibles, mais que
le refus d'un secret et la sélection de contacts à supprimer portent des invariants qu'un test d'écran ne voit pas.

**Essai réel qui clôt :** dans la SANDBOX, « supprime le scénario… », « retire un membre », « connecte HubSpot » : la flèche
arrive sur le bouton. Puis des demandes tordues, posées au vrai CSM.
