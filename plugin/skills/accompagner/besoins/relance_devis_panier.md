<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Relancer un devis ou un panier (`relance_devis_panier`)

Ce que la personne dit :

- « Mes clients ne répondent pas à mes devis. »
- « Je n’ai pas le temps de relancer mes devis un par un. »
- « Je voudrais que mes devis sans réponse soient relancés automatiquement. »
- « Relancer les paniers abandonnés de ma boutique. »
- « Beaucoup de clients remplissent leur panier sans commander. »

Les questions de découverte :

- Que voulez-vous relancer : des devis envoyés, ou des paniers abandonnés de votre boutique en ligne ?
- Pour un panier : votre boutique est-elle sur Shopify, ou sur une autre plateforme (laquelle ?) ?
- Pour un devis : avec quel logiciel le faites-vous, et avec quelle offre ?
- Le devis est-il un PDF, et voulez-vous qu’il parte avec la relance ?
- Combien de devis envoyez-vous par semaine, et au bout de combien de jours les relancez-vous aujourd’hui ?
- Avez-vous le mobile de vos clients, et ont-ils accepté de recevoir vos messages sur WhatsApp ?
- Quand un client répond à la relance, qui lui répond : vous, votre équipe, ou votre agent IA ?

Son outil : quand le besoin passe par son logiciel de devis ou sa boutique en ligne, demandez quel outil la personne utilise, et avec quelle offre, puis lisez sa ligne dans `outils-du-client.md`, dans le dossier de cette compétence, avant de proposer un niveau : elle dit comment le brancher, et ce qu’il ne sait pas faire.

#### Niveau 1 : Simple. Offre Free (gratuite)

- La solution : Un modèle de relance approuvé par Meta, avec des réponses en un clic, que vous envoyez vous-même au client dont le devis (ou le panier) attend, depuis sa conversation dans l’Inbox ; le CSM peut aussi préparer chaque envoi, avec le PDF du devis si vous voulez, que vous validez d’un clic.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `list_templates`, `create_template`, `get_template_status`, `send_template_to_contact`.
- Ce que la personne fait :
  - Au moment de relancer, envoyer le modèle depuis la conversation du client dans l’Inbox de la console (ou depuis sa fiche, « Ouvrir la conversation »).
  - Ou demander au CSM de préparer l’envoi, puis cliquer son bouton : ce clic déclare que le client a accepté vos messages.
  - Pour joindre le PDF du devis : l’ajouter à la médiathèque (à partir de l’offre Solo), ou en donner une adresse publique, puis dire au CSM à quel client l’envoyer.
- Ce qui part au oui : `modele`.
- Le test : Le modèle approuvé par Meta ; un premier envoi au téléphone de la personne, proposé sans être exigé ; après les premières vraies relances, le journal des envois relu. Ses outils : `get_template_status`, `list_delivery_errors`.
- Ses limites :
  - Rien ne part tout seul : chaque relance est un geste, et un devis oublié n’est pas relancé.
  - Sans la console (depuis Claude ou Codex), chaque relance passe par le CSM et le bouton de son envoi.
  - Les réponses en un clic n’ont pas de suite : elles arrivent dans la conversation, où l’équipe ou le répondeur les prend.
  - Pour un panier, c’est à vous de repérer dans votre boutique les paniers abandonnés et le téléphone du client.
  - Meta décide de la catégorie du modèle : une relance de panier est Marketing, et ne s’envoie qu’à un client qui a accepté vos messages.
  - Avec le PDF du devis, 5 Mo au plus, la relance ne part que par le CSM : l’Inbox refuse ce modèle.
- Pour le retoucher seul : la fiche d’aide « Créer un modèle et le faire approuver » (https://app.messagingme.fr/aide/faire-approuver-un-modele/).
- Pour le construire juste :
  - Si la personne y passe en cours de route (« je relancerai moi-même »), dites-le avant de continuer : plus aucune relance ne part seule, et le PDF se donne à chaque envoi au lieu d’être lu sur la fiche. Elle choisit en le sachant.
  - Avec le PDF du devis : un modèle à en-tête DOCUMENT, header_url étant l’adresse d’un devis témoin sans nom de client (celle que donne un dépôt dans la médiathèque suffit), que personne ne reçoit, et per_recipient_document à true ; puis, à chaque relance, l’adresse du PDF du client dans document_url et un nom lisible dans document_filename.

#### Niveau 2 : Programmée. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Vous notez la date d’envoi du devis sur la fiche du client, ou vous la dites au CSM, et Messaging Me le relance tout seul quelques jours après, sauf s’il vous a écrit entre-temps ; ses réponses en un clic passent à votre équipe.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `list_fields`, `create_field`, `create_contact`, `update_contact`, `list_templates`, `create_template`, `get_template_status`, `list_tags`, `create_scenario`, `simulate_scenario`, `propose_go_live`, `list_automations`, `create_automation`, `update_automation`.
- Ce que la personne fait :
  - Après chaque devis envoyé, remplir « Devis envoyé le » sur la fiche du client, son nom compris, dans la console, ou le dire au CSM.
  - Pour joindre le PDF : à chaque devis, l’ajouter à la médiathèque et dire au CSM à quel client il est, au lieu de noter la date seule.
  - Si le devis est signé avant la relance, vider ce champ : rien ne part.
  - Si Meta classe le modèle en Marketing : cocher, dans la console, la case d’accord marketing de l’automation, seulement si ses clients ont accepté ses messages (le CSM ne la coche jamais).
- Ce qui part au oui : `publier`, `configuration_automation`.
- Le test : Les deux cas types simulés : un client qui valide en un clic, un autre qui pose une question ; le téléphone proposé, jamais exigé (une date d’essai sur la fiche de la personne) ; après le clic, les premières relances relues. Ses outils : `simulate_scenario`, `get_contact_journey`, `list_system_errors`, `list_delivery_errors`.
- Ses limites :
  - Une relance par devis : une autre se programme en notant une nouvelle date.
  - Un devis signé par un autre canal est relancé quand même tant que la date reste sur la fiche : la vider l’arrête.
  - Elle ne part pas si le client vous a écrit pendant le délai, ni si quelqu’un de l’équipe tient sa conversation au moment prévu.
  - Elle part à l’heure notée pour le devis, plus le délai, même le soir ou le week-end : un devis noté à 21 h est relancé à 21 h. Attendre l’ouverture n’est pas possible ici, une recette ne commençant pas par une attente.
  - Une date déjà dépassée du délai ne relance rien : les devis anciens ne sont pas rattrapés.
  - Un client sans nom sur sa fiche ne la reçoit pas : la variable du nom resterait vide.
  - Meta décide de la catégorie du modèle : classé Marketing, il ne part qu’aux clients qui ont donné leur accord.
  - Avec le PDF : une nouvelle date notée sans changer le PDF ferait repartir celui du devis précédent. Changez les deux, ou videz « PDF du devis » ; un client dont la fiche n’a pas de PDF ne reçoit rien, et le Journal des erreurs le signale.
  - Le PDF, 5 Mo au plus, reste dans la médiathèque, que votre équipe voit : gardez-le jusqu’à la relance, puis supprimez-le.
- Pour le retoucher seul : la fiche d’aide « Lancer un scénario tout seul, sans campagne », dans l’aide de la console.
- Ce qu’il pose :
  - l’étiquette `devis_accepte`, lue par le bilan de la relance (`list_tags` compte les clients qui ont validé en un clic), et l’équipe, sur la conversation.
  - le champ `devis_envoye_le`, lu par l’automation « après une date » qui lance la relance (un champ « date et heure », seul type qu’elle lit).
  - le champ `pdf_du_devis`, lu par l’en-tête du modèle de relance (un champ « lien », l’adresse du PDF), seulement si le devis part en pièce jointe.
- Pour le construire juste :
  - La condition « a écrit depuis le devis » compte 3 jours, le délai de l’automation qui lance la relance (« 3 jours après » la date du devis). Un autre délai, celui que la personne a dit, se change aux deux endroits : sinon un client qui a répondu serait relancé, ou un client muet ne le serait pas.
  - Dites l’heure de la relance : elle part à l’heure notée pour le devis, plus le délai, même le soir ou le week-end (un devis noté à 21 h est relancé à 21 h). Une heure notée à la main peut être celle où relancer, 10 h par exemple.
  - L’essai sur un téléphone : la relance ne part pas vers quelqu’un qui a écrit à ce numéro depuis moins de 3 jours. Dites-le avant de proposer l’essai, et prenez un téléphone qui n’a pas écrit (celui d’un collègue). Pour ne pas attendre, notez sur sa fiche une date de devis d’il y a 3 jours, un quart d’heure plus tard que l’heure actuelle.
  - Avec le PDF du devis : créez le champ pdf_du_devis, de type lien, puis le modèle avec un en-tête DOCUMENT, header_url étant l’adresse d’un devis témoin sans nom de client (celle que donne un dépôt dans la médiathèque suffit), que personne ne reçoit, et document_from_field à « pdf_du_devis » ; la recette ne change que par le nom du modèle. La simulation ne montre pas le PDF : l’essai sur le téléphone de la personne, si.
  - À chaque devis dont la personne vous parle, écrivez son nom, la date et l’adresse du PDF en une fois (create_contact, qui met à jour la fiche déjà là). Un devis sans PDF pour un client déjà relancé : videz d’abord pdf_du_devis (update_contact, clear_fields), sinon celui du devis précédent repartirait.
- La variable remplie par `name` est le nom de la fiche en entier : montrez le message avec un nom entier (« Bonjour Claire Martin »), jamais « Bonjour [prénom] ». Pour le prénom seul, sa source devient `{ "champ": "prenom" }`, et chaque fiche doit le porter : sans lui, le message ne part pas.
- Sa recette type, pour `create_scenario` en brouillon, à adapter à l’espace :

```json
{
  "nom": "Relance de devis",
  "entree": {
    "condition": [
      {
        "nom": "A écrit depuis le devis",
        "clauses": [
          {
            "champ": "systeme:dernier_message_recu",
            "operateur": "newer_than",
            "duree": {
              "valeur": 3,
              "unite": "days"
            }
          }
        ]
      }
    ],
    "sinon": {
      "template": {
        "nom": "relance_devis",
        "langue": "fr",
        "variables": {
          "1": {
            "attribut": "name"
          }
        }
      },
      "boutons": [
        {
          "texte": "Je valide le devis",
          "suite": {
            "action": [
              {
                "etiquette": "devis_accepte"
              }
            ],
            "suite": {
              "message": {
                "texte": "Merci ! Nous revenons vers vous très vite pour la suite."
              },
              "suite": {
                "humain": {}
              }
            }
          }
        },
        {
          "texte": "J’ai une question",
          "suite": {
            "humain": {}
          }
        },
        {
          "texte": "Pas pour le moment",
          "suite": {
            "message": {
              "texte": "C’est noté, merci de votre réponse. Nous restons à votre disposition."
            }
          }
        }
      ],
      "autre_reponse": {
        "humain": {}
      }
    }
  }
}
```

#### Niveau 3 : Branchée. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Votre logiciel de devis prévient Messaging Me à chaque devis envoyé : la fiche du client se crée ou se remplit toute seule (date, numéro et lien du devis), et la relance part quelques jours après, avec le numéro et le lien.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `list_fields`, `create_field`, `list_incoming_webhooks`, `create_incoming_webhook`, `get_incoming_webhook`, `update_incoming_webhook`, `list_templates`, `create_template`, `get_template_status`, `list_tags`, `create_scenario`, `simulate_scenario`, `propose_go_live`, `list_automations`, `create_automation`, `update_automation`.
- Ce que la personne fait :
  - Brancher l’adresse du webhook sur son logiciel de devis, de la façon que le CSM indique pour son outil (le plus souvent une passerelle comme Make, qui relit aussi le portable du client), pour qu’il l’appelle à chaque devis envoyé : le téléphone du client, son nom, la date et l’heure d’envoi, le numéro et le lien du devis.
  - Générer le secret du webhook dans la console (page Webhooks, le webhook, « Générer un secret », sous « Secret (facultatif) » ; il ne s’affiche qu’une fois) et le faire envoyer par la passerelle dans l’en-tête X-Webhook-Secret : sans lui, qui connaît l’adresse fait partir des relances.
  - Envoyer un devis d’essai : le CSM lit ce que le logiciel a envoyé, puis range chaque valeur à sa place.
  - Dire si les clients de ce logiciel ont accepté ses messages WhatsApp : le webhook le déclare en son nom.
  - Si un devis est signé avant la relance, vider « Devis envoyé le » sur la fiche du client.
- Ce qui part au oui : `publier`, `configuration_automation`.
- Le test : Un devis d’essai envoyé par le logiciel : l’appel est arrivé et la fiche porte la date, le numéro et le lien ; puis les deux cas types simulés ; après le clic, les premières relances relues. Ses outils : `get_incoming_webhook`, `get_contact`, `simulate_scenario`, `get_contact_journey`, `list_system_errors`.
- Ses limites :
  - Il faut un logiciel de devis qui sait appeler une adresse web à chaque devis envoyé, directement ou par un outil qui le relie ; sinon, le niveau 2.
  - La date doit arriver avec son heure : une date seule, ou écrite 03/12/2026, est refusée, et ce devis n’est pas relancé ; l’essai le montre.
  - Le webhook ne sait pas effacer une date : un devis signé n’arrête la relance que si vous videz la date sur la fiche, ou si le client vous a écrit.
  - Le lien du devis part dans le message : quiconque le reçoit voit le devis.
  - Le PDF du devis ne se joint pas ici, le message en porte le lien : un devis arrivé sans son PDF ferait repartir celui du précédent. Pour le joindre, le niveau 2.
  - Pour le reste, celles du niveau 2 : une relance par devis, l’heure de l’échéance, et la catégorie que Meta donne au modèle.
- Pour le retoucher seul : la fiche d’aide « Recevoir des données par webhook » (https://app.messagingme.fr/aide/recevoir-des-donnees-par-webhook/).
- Ce qu’il pose :
  - l’étiquette `devis_accepte`, lue par le bilan de la relance (`list_tags` compte les clients qui ont validé en un clic), et l’équipe, sur la conversation.
  - le champ `devis_envoye_le`, lu par l’automation « après une date » qui lance la relance (un champ « date et heure », seul type qu’elle lit).
  - le champ `numero_du_devis`, lu par la variable {{2}} du modèle de relance.
  - le champ `lien_du_devis`, lu par la variable {{3}} du modèle de relance (un champ « lien », https seulement).
- Pour le construire juste :
  - La condition « a écrit depuis le devis » compte 3 jours, le délai de l’automation qui lance la relance (« 3 jours après » la date du devis). Un autre délai, celui que la personne a dit, se change aux deux endroits : sinon un client qui a répondu serait relancé, ou un client muet ne le serait pas.
  - Dites l’heure de la relance : elle part à l’heure notée pour le devis, plus le délai, même le soir ou le week-end (un devis noté à 21 h est relancé à 21 h). Une heure notée à la main peut être celle où relancer, 10 h par exemple.
  - L’essai sur un téléphone : la relance ne part pas vers quelqu’un qui a écrit à ce numéro depuis moins de 3 jours. Dites-le avant de proposer l’essai, et prenez un téléphone qui n’a pas écrit (celui d’un collègue). Pour ne pas attendre, notez sur sa fiche une date de devis d’il y a 3 jours, un quart d’heure plus tard que l’heure actuelle.
  - Le délai vit dans l’automation de Messaging Me, jamais dans une passerelle : le logiciel (ou Make) appelle à chaque devis envoyé, sans attendre ni relire les devis en attente (un Make réglé pour n’envoyer que les devis de trois jours doublerait le délai).
- La variable remplie par `name` est le nom de la fiche en entier : montrez le message avec un nom entier (« Bonjour Claire Martin »), jamais « Bonjour [prénom] ». Pour le prénom seul, sa source devient `{ "champ": "prenom" }`, et chaque fiche doit le porter : sans lui, le message ne part pas.
- Sa recette type, pour `create_scenario` en brouillon, à adapter à l’espace :

```json
{
  "nom": "Relance de devis avec son lien",
  "entree": {
    "condition": [
      {
        "nom": "A écrit depuis le devis",
        "clauses": [
          {
            "champ": "systeme:dernier_message_recu",
            "operateur": "newer_than",
            "duree": {
              "valeur": 3,
              "unite": "days"
            }
          }
        ]
      }
    ],
    "sinon": {
      "template": {
        "nom": "relance_devis_lien",
        "langue": "fr",
        "variables": {
          "1": {
            "attribut": "name"
          },
          "2": {
            "champ": "numero_du_devis"
          },
          "3": {
            "champ": "lien_du_devis"
          }
        }
      },
      "boutons": [
        {
          "texte": "Je valide le devis",
          "suite": {
            "action": [
              {
                "etiquette": "devis_accepte"
              }
            ],
            "suite": {
              "message": {
                "texte": "Merci ! Nous revenons vers vous très vite pour la suite."
              },
              "suite": {
                "humain": {}
              }
            }
          }
        },
        {
          "texte": "J’ai une question",
          "suite": {
            "humain": {}
          }
        },
        {
          "texte": "Pas pour le moment",
          "suite": {
            "message": {
              "texte": "C’est noté, merci de votre réponse. Nous restons à votre disposition."
            }
          }
        }
      ],
      "autre_reponse": {
        "humain": {}
      }
    }
  }
}
```

#### Niveau 4 : Panier Shopify. Offre Free (gratuite)

- La solution : Votre boutique Shopify prévient Messaging Me de chaque panier abandonné, et une relance WhatsApp part au client après le délai que vous réglez, avec un bouton qui rouvre son panier ; le CSM suit sa compétence shopify, qui branche la boutique et règle la relance.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté par l’API officielle, pas relié par QR code (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `get_shopify_state`, `connect_shopify`, `get_template_status`, `set_shopify_message`.
- Ce que la personne fait :
  - Se connecter à Shopify avec le compte qui gère la boutique, dans la fenêtre que le CSM ouvre, puis cliquer « Installer » sur le lien qu’il donne.
  - Rendre le téléphone obligatoire au paiement, dans les réglages du paiement de Shopify.
  - Attester une fois que les clients de la boutique ont accepté ses messages WhatsApp, offres comprises : le CSM ne répond jamais à sa place.
- Ce qui part au oui : rien, aucun bouton.
- Le test : Le message de relance approuvé par Meta et l’automation allumée ; un panier d’essai laissé avec le téléphone de la personne, proposé sans être exigé ; ensuite les relances envoyées, les erreurs d’envoi et les paniers récupérés relus. Ses outils : `get_shopify_state`, `list_delivery_errors`, `get_revenue_stats`.
- Ses limites :
  - Shopify seulement : une boutique sur une autre plateforme n’a pas de relance de panier automatique au catalogue ; en attendant, la relance à la main du niveau 1, et le besoin part au Support.
  - Un panier sans téléphone n’est jamais relancé : le téléphone doit être obligatoire au paiement.
  - Une relance par panier, après le délai réglé, et aucune si une commande en est sortie entre-temps.
  - Une relance de panier est un message Marketing : rien ne part sans l’attestation du marchand, et un client qui a dit STOP ne reçoit rien.
- Pour le retoucher seul : la fiche d’aide « Brancher ma boutique Shopify » (https://app.messagingme.fr/aide/brancher-ma-boutique-shopify/).
- Ce niveau, la compétence `shopify` le mène déjà : suivez-la.

Les deux cas types, à jouer par le test du niveau choisi :

1. Le client : Un menuisier-agenceur en offre Pro : il fait ses devis dans son logiciel de facturation et les envoie en PDF par e-mail, avec le mobile de chaque client. « Mes clients ne répondent pas à mes devis, et je n’ai pas le temps de les relancer. » Son contact : Une cliente reçoit la relance trois jours après le devis de sa cuisine, sans avoir écrit entre-temps, et touche « J’ai une question ». On attend : Le niveau 2, la date notée sur la fiche à chaque devis, avec le PDF du devis si le client le veut (le niveau 3 si son logiciel sait appeler un webhook, avec le lien du devis) ; le parcours passe la conversation à l’équipe.
2. Le client : Une marque de cosmétiques en offre Pro, qui vend sur sa boutique Shopify et voit beaucoup de paniers sans commande. « Je voudrais relancer les paniers abandonnés de ma boutique. » Son contact : Un client laisse son panier après avoir saisi son téléphone au paiement ; la relance arrive après le délai réglé, il touche le bouton qui rouvre son panier et commande. On attend : Le niveau 4 : le CSM suit la compétence shopify, qui branche la boutique et allume la relance après l’attestation du marchand ; le panier relancé puis payé compte parmi les paniers récupérés.
