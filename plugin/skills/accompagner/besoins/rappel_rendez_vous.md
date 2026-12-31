<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Rappeler un rendez-vous pris ailleurs (`rappel_rendez_vous`)

Ce que la personne dit :

- « Mes clients oublient leurs rendez-vous. »
- « Envoyer un rappel la veille du rendez-vous. »
- « Trop de rendez-vous non honorés : je voudrais un rappel sur WhatsApp. »
- « Mes rendez-vous sont dans mon logiciel ; je voudrais que mes clients confirment ou annulent sur WhatsApp. »

Les questions de découverte :

- Où vos rendez-vous sont-ils pris et notés : un agenda en ligne (lequel, et avec quelle offre ?), un logiciel de votre métier, un tableur ?
- Cet outil sait-il prévenir une autre application à chaque rendez-vous (un webhook, ou Make, n8n, Zapier), ou seulement exporter un fichier ?
- Le portable de chaque client y est-il noté, avec son indicatif ?
- Combien de temps avant le rendez-vous le rappel doit-il partir : la veille, quelques heures avant ?
- Un même client a-t-il souvent plusieurs rendez-vous à venir en même temps ?
- Quand un client annule, qui reprend la main : quelqu’un de l’équipe le rappelle, ou il reprend rendez-vous seul ?
- La réponse du client doit-elle revenir dans votre outil (rendez-vous confirmé ou libéré), ou vous suffit-il de la lire dans Messaging Me ?
- Avez-vous votre propre application, qui tient vos rendez-vous, avec quelqu’un qui en modifie le code ?

Son outil : quand le besoin passe par son agenda, demandez quel outil la personne utilise, et avec quelle offre, puis lisez sa ligne dans `outils-du-client.md`, dans le dossier de cette compétence, avant de proposer un niveau : elle dit comment le brancher, et ce qu’il ne sait pas faire.

#### Niveau 1 : Simple. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Vous importez le fichier de vos rendez-vous à venir, exporté de votre outil ; avant chacun (la veille, par exemple), le client reçoit un rappel WhatsApp avec deux boutons, « Je confirme » et « Je dois annuler », et une annulation arrive à votre équipe.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté et activé (`get_setup_state`).
  - Des modèles qui peuvent partir : un moyen de paiement chez Meta, ou la ligne de crédit et son crédit WhatsApp (`get_setup_state`).
  - Le fuseau horaire de l’espace, celui de vos rendez-vous : une heure sans fuseau s’y lit (`get_business_hours`).
  - Un fichier de votre outil qui porte, pour chaque rendez-vous, le portable du client avec son indicatif, son nom, la date et l’heure (`preview_contacts_import`).
- Ce que vous faites, dans l’ordre : `list_fields`, `create_field`, `list_templates`, `create_template`, `get_template_status`, `list_tags`, `create_scenario`, `simulate_scenario`, `preview_contacts_import`, `import_contacts`, `propose_go_live`, `get_go_live`, `create_automation`, `update_automation`.
- Ce que la personne fait :
  - Exporter de son outil les rendez-vous à venir en fichier CSV (le portable avec son indicatif, le nom, la date et l’heure), le donner au CSM la première fois, puis l’importer chaque semaine dans Contacts, « Rajouter des contacts », ou le redonner au CSM.
  - Dire si ces clients ont donné leur accord pour des messages marketing : sans cette parole, l’import ne déclare rien, et le rappel, un modèle Service, part quand même.
  - Cliquer dans la console « Publier les modifications » (le scénario), puis « Allumer l’automation », que le CSM prépare après le premier clic.
- Ce qui part au oui : `publier`, `configuration_automation`.
- Le test : Le modèle approuvé, et en catégorie Service (rangé en Marketing, il ne partirait qu’aux clients d’accord) ; les deux cas types simulés sans rien envoyer, « Je confirme » puis « Je dois annuler ». Si la personne le veut, un rendez-vous d’essai à son propre numéro, fixé quelques minutes au-delà du délai du rappel, le lui fait recevoir peu après l’allumage ; puis les premiers rappels relus. Ses outils : `list_templates`, `simulate_scenario`, `create_contact`, `get_go_live`, `list_automations`, `get_contact_journey`, `list_delivery_errors`.
- Ses limites :
  - Rien ne bouge entre deux imports : un rendez-vous pris depuis n’a pas de rappel, un rendez-vous déplacé garde l’ancienne date, et un rendez-vous annulé reçoit quand même le sien, sauf si l’on vide sa date sur la fiche du client.
  - La date s’écrit au format international dans le fichier (2026-12-04 10:30) : 04/12/2026 est refusé, faute de savoir si c’est le 4 décembre ou le 12 avril. Le message la dit en toutes lettres (« vendredi 4 décembre à 10 h 30 »).
  - Une seule date par client : celui qui a deux rendez-vous à venir n’est rappelé que pour le dernier reçu.
  - Une échéance déjà passée n’envoie rien : un rendez-vous connu après l’heure de son rappel n’en reçoit pas.
  - Un client qui a répondu STOP ne reçoit plus aucun rappel, et un rappel ne part pas tant que l’équipe tient la conversation du client : il y renonce après un court délai.
  - Chaque client compte dans la limite de contacts de l’offre : un fichier qui la dépasserait n’entre pas, et un client reçu au-delà n’a ni fiche ni rappel.
  - À dire seulement si `get_message_budget` montre un budget posé qui s’applique (amount_eur renseigné, et number_billing à card : le numéro payé par carte chez Meta) : un rappel facturé qui dépasserait le budget mensuel des messages WhatsApp ne part pas, jusqu’au 1er du mois suivant ou à un budget relevé.
- Pour le retoucher seul : la fiche d’aide « Lancer un scénario tout seul, sans campagne », dans l’aide de la console.
- Ce qu’il pose :
  - l’étiquette `rdv_confirme`, lue par le filtre de la liste des contacts où l’équipe voit qui viendra.
  - l’étiquette `rdv_annulation_demandee`, lue par le filtre de la liste des contacts où l’équipe retrouve les créneaux à reproposer.
  - le champ `date_rdv`, lu par le déclencheur « avant une date » de l’automation de rappel.
  - le champ `date_rdv_lisible`, lu par la variable du modèle de rappel, qui dit le jour et l’heure (« vendredi 4 décembre à 10 h 30 »).
- La variable remplie par `name` est le nom de la fiche en entier : montrez le message avec un nom entier (« Bonjour Claire Martin »), jamais « Bonjour [prénom] ». Pour le prénom seul, sa source devient `{ "champ": "prenom" }`, et chaque fiche doit le porter : sans lui, le message ne part pas.
- Sa recette type, pour `create_scenario` en brouillon, à adapter à l’espace :

```json
{
  "nom": "Rappel de rendez-vous",
  "entree": {
    "action": [
      {
        "retirer_etiquettes": [
          "rdv_confirme",
          "rdv_annulation_demandee"
        ]
      }
    ],
    "suite": {
      "fonction_js": {
        "code": "// La date au format international, en français et à l’heure de Paris : « lundi 7 décembre à 14 h ».\n// Un autre fuseau à l’heure d’été de l’Union européenne : changer les décalages 1 (hiver) et 2 (été) de la ligne « decalage ».\n// Sans heure d’été (outre-mer) : le même décalage aux deux. Une autre règle (Amérique du Nord) : ses dates de bascule aussi.\nconst s = String(valeur).trim().replace(/([+-]\\d{2})(\\d{2})$/, (t, h, m) => h + ':' + m);\nif (s === '') return '';\nconst jours = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];\nconst mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];\nconst jour = (p) => jours[p.getUTCDay()] + ' ' + p.getUTCDate() + (p.getUTCDate() === 1 ? 'er' : '') + ' ' + mois[p.getUTCMonth()];\nif (/^\\d{4}-\\d{2}-\\d{2}$/.test(s)) { const j = new Date(s + 'T12:00:00Z'); return isNaN(j.getTime()) ? s : jour(j); }\nconst sansFuseau = /T\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?$/.test(s);\nconst d = new Date(sansFuseau ? s + 'Z' : s);\nif (isNaN(d.getTime())) return s;\nconst an = d.getUTCFullYear();\nconst bascule = (m) => { const b = new Date(Date.UTC(an, m + 1, 0, 1)); b.setUTCDate(b.getUTCDate() - b.getUTCDay()); return b.getTime(); };\nconst decalage = sansFuseau ? 0 : (d.getTime() >= bascule(2) && d.getTime() < bascule(9) ? 2 : 1);\nconst p = new Date(d.getTime() + decalage * 3600000);\nconst mn = p.getUTCMinutes();\nreturn jour(p) + ' à ' + p.getUTCHours() + ' h' + (mn ? ' ' + String(mn).padStart(2, '0') : '');",
        "source": "date_rdv",
        "champ": "date_rdv_lisible"
      },
      "suite": {
        "template": {
          "nom": "rappel_rendez_vous",
          "langue": "fr",
          "variables": {
            "1": {
              "attribut": "name"
            },
            "2": {
              "champ": "date_rdv_lisible"
            }
          }
        },
        "boutons": [
          {
            "texte": "Je confirme",
            "suite": {
              "action": [
                {
                  "etiquette": "rdv_confirme"
                }
              ],
              "suite": {
                "message": {
                  "texte": "Merci, c’est noté. À bientôt !"
                }
              }
            }
          },
          {
            "texte": "Je dois annuler",
            "suite": {
              "action": [
                {
                  "etiquette": "rdv_annulation_demandee"
                }
              ],
              "suite": {
                "message": {
                  "texte": "C’est noté, merci de nous avoir prévenus. Nous revenons vers vous pour un autre créneau."
                },
                "suite": {
                  "humain": {}
                }
              }
            }
          }
        ],
        "autre_reponse": {
          "humain": {}
        },
        "si_echec": {
          "humain": {}
        }
      }
    }
  }
}
```

#### Niveau 2 : Branché. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Votre agenda en ligne ou votre logiciel prévient Messaging Me de chaque rendez-vous pris, déplacé ou annulé, lui-même ou par Make, n8n ou Zapier : la date arrive seule sur la fiche du client, le même rappel part sans fichier à importer, et un rendez-vous annulé dans l’outil n’en reçoit pas.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté et activé (`get_setup_state`).
  - Des modèles qui peuvent partir : un moyen de paiement chez Meta, ou la ligne de crédit et son crédit WhatsApp (`get_setup_state`).
  - Le fuseau horaire de l’espace, celui de vos rendez-vous : une heure sans fuseau s’y lit (`get_business_hours`).
- Ce que vous faites, dans l’ordre : `list_fields`, `create_field`, `list_templates`, `create_template`, `get_template_status`, `list_tags`, `create_scenario`, `simulate_scenario`, `list_incoming_webhooks`, `create_incoming_webhook`, `get_incoming_webhook`, `update_incoming_webhook`, `propose_go_live`, `get_go_live`, `create_automation`, `update_automation`.
- Ce que la personne fait :
  - Coller l’adresse du webhook dans son outil, ou dans Make, n8n ou Zapier entre les deux, pour chaque rendez-vous pris, déplacé ou annulé (méthode POST, corps JSON avec le portable, le nom, la date, l’heure et le statut).
  - Générer le secret du webhook dans la console (page Webhooks, le webhook, « Générer un secret », sous « Secret (facultatif) » ; il ne s’affiche qu’une fois) et le coller dans son outil, dans l’en-tête X-Webhook-Secret, quand l’outil sait en poser un (Make, n8n et Zapier le savent).
  - Prendre, puis annuler, un rendez-vous d’essai dans son outil : le CSM lit ce que l’outil envoie et range chaque valeur.
  - Dire si l’outil recueille l’accord marketing de ces clients : le webhook ne le déclare que sur sa parole, et le rappel, un modèle Service, part sans lui.
  - Cliquer dans la console « Publier les modifications », puis « Allumer l’automation ».
- Ce qui part au oui : `publier`, `configuration_automation`.
- Le test : Les deux cas types simulés, puis un rendez-vous annulé (un statut « annulé » sur la fiche fictive : rien ne part) ; le rendez-vous d’essai relu tel que l’outil l’a envoyé, statut compris ; après les clics, les premiers rappels relus. Ses outils : `simulate_scenario`, `get_incoming_webhook`, `get_go_live`, `list_automations`, `get_contact_journey`, `list_delivery_errors`.
- Ses limites :
  - Il faut un outil qui prévient une autre application à chaque rendez-vous, lui-même ou par Make, n8n ou Zapier : sinon, c’est le niveau 1.
  - Un rendez-vous annulé n’est écarté que si l’outil prévient aussi des annulations et dit le statut du rendez-vous à chaque envoi, réservation comprise : le webhook écrit des valeurs sans jamais en effacer, et un statut « annulé » resté sur la fiche bloquerait les rappels suivants de ce client.
  - Une seule date par client : celui qui a deux rendez-vous à venir n’est rappelé que pour le dernier reçu.
  - Une échéance déjà passée n’envoie rien : un rendez-vous connu après l’heure de son rappel n’en reçoit pas.
  - Un client qui a répondu STOP ne reçoit plus aucun rappel, et un rappel ne part pas tant que l’équipe tient la conversation du client : il y renonce après un court délai.
  - Chaque client compte dans la limite de contacts de l’offre : un fichier qui la dépasserait n’entre pas, et un client reçu au-delà n’a ni fiche ni rappel.
  - À dire seulement si `get_message_budget` montre un budget posé qui s’applique (amount_eur renseigné, et number_billing à card : le numéro payé par carte chez Meta) : un rappel facturé qui dépasserait le budget mensuel des messages WhatsApp ne part pas, jusqu’au 1er du mois suivant ou à un budget relevé.
- Pour le retoucher seul : la fiche d’aide « Recevoir des données par webhook » (https://app.messagingme.fr/aide/recevoir-des-donnees-par-webhook/).
- Ce qu’il pose :
  - l’étiquette `rdv_confirme`, lue par le filtre de la liste des contacts où l’équipe voit qui viendra.
  - l’étiquette `rdv_annulation_demandee`, lue par le filtre de la liste des contacts où l’équipe retrouve les créneaux à reproposer.
  - le champ `date_rdv`, lu par le déclencheur « avant une date » de l’automation de rappel.
  - le champ `date_rdv_lisible`, lu par la variable du modèle de rappel, qui dit le jour et l’heure (« vendredi 4 décembre à 10 h 30 »).
  - le champ `statut_rdv`, lu par la condition en tête du scénario de rappel, qui n’écrit pas à un rendez-vous annulé.
- La variable remplie par `name` est le nom de la fiche en entier : montrez le message avec un nom entier (« Bonjour Claire Martin »), jamais « Bonjour [prénom] ». Pour le prénom seul, sa source devient `{ "champ": "prenom" }`, et chaque fiche doit le porter : sans lui, le message ne part pas.
- Sa recette type, pour `create_scenario` en brouillon, à adapter à l’espace :

```json
{
  "nom": "Rappel de rendez-vous",
  "entree": {
    "condition": [
      {
        "nom": "Annulé dans votre outil",
        "combiner": "any",
        "clauses": [
          {
            "champ": "statut_rdv",
            "operateur": "contains",
            "valeur": "annul"
          },
          {
            "champ": "statut_rdv",
            "operateur": "contains",
            "valeur": "cancel"
          }
        ]
      }
    ],
    "sinon": {
      "action": [
        {
          "retirer_etiquettes": [
            "rdv_confirme",
            "rdv_annulation_demandee"
          ]
        }
      ],
      "suite": {
        "fonction_js": {
          "code": "// La date au format international, en français et à l’heure de Paris : « lundi 7 décembre à 14 h ».\n// Un autre fuseau à l’heure d’été de l’Union européenne : changer les décalages 1 (hiver) et 2 (été) de la ligne « decalage ».\n// Sans heure d’été (outre-mer) : le même décalage aux deux. Une autre règle (Amérique du Nord) : ses dates de bascule aussi.\nconst s = String(valeur).trim().replace(/([+-]\\d{2})(\\d{2})$/, (t, h, m) => h + ':' + m);\nif (s === '') return '';\nconst jours = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];\nconst mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];\nconst jour = (p) => jours[p.getUTCDay()] + ' ' + p.getUTCDate() + (p.getUTCDate() === 1 ? 'er' : '') + ' ' + mois[p.getUTCMonth()];\nif (/^\\d{4}-\\d{2}-\\d{2}$/.test(s)) { const j = new Date(s + 'T12:00:00Z'); return isNaN(j.getTime()) ? s : jour(j); }\nconst sansFuseau = /T\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?$/.test(s);\nconst d = new Date(sansFuseau ? s + 'Z' : s);\nif (isNaN(d.getTime())) return s;\nconst an = d.getUTCFullYear();\nconst bascule = (m) => { const b = new Date(Date.UTC(an, m + 1, 0, 1)); b.setUTCDate(b.getUTCDate() - b.getUTCDay()); return b.getTime(); };\nconst decalage = sansFuseau ? 0 : (d.getTime() >= bascule(2) && d.getTime() < bascule(9) ? 2 : 1);\nconst p = new Date(d.getTime() + decalage * 3600000);\nconst mn = p.getUTCMinutes();\nreturn jour(p) + ' à ' + p.getUTCHours() + ' h' + (mn ? ' ' + String(mn).padStart(2, '0') : '');",
          "source": "date_rdv",
          "champ": "date_rdv_lisible"
        },
        "suite": {
          "template": {
            "nom": "rappel_rendez_vous",
            "langue": "fr",
            "variables": {
              "1": {
                "attribut": "name"
              },
              "2": {
                "champ": "date_rdv_lisible"
              }
            }
          },
          "boutons": [
            {
              "texte": "Je confirme",
              "suite": {
                "action": [
                  {
                    "etiquette": "rdv_confirme"
                  }
                ],
                "suite": {
                  "message": {
                    "texte": "Merci, c’est noté. À bientôt !"
                  }
                }
              }
            },
            {
              "texte": "Je dois annuler",
              "suite": {
                "action": [
                  {
                    "etiquette": "rdv_annulation_demandee"
                  }
                ],
                "suite": {
                  "message": {
                    "texte": "C’est noté, merci de nous avoir prévenus. Nous revenons vers vous pour un autre créneau."
                  },
                  "suite": {
                    "humain": {}
                  }
                }
              }
            }
          ],
          "autre_reponse": {
            "humain": {}
          },
          "si_echec": {
            "humain": {}
          }
        }
      }
    }
  }
}
```

#### Niveau 3 : Retour dans l’outil. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Le rappel du niveau 1 ou 2, et la réponse du client repart vers votre outil : quand il confirme ou annule, Messaging Me appelle l’API de votre agenda, ou Make, n8n ou Zapier qui la relaie, et le rendez-vous y est marqué confirmé ou libéré, sans ressaisie.
- Les prérequis, chacun vérifié par sa lecture :
  - Le rappel déjà en ligne : le scénario de rappel publié et son automation allumée (`list_automations`).
- Ce que vous faites, dans l’ordre : `list_connector_systems`, `create_connector_system`, `update_connector_system`, `list_connector_calls`, `create_connector_call`, `get_scenario`, `update_scenario`, `simulate_scenario`, `propose_go_live`, `get_go_live`.
- Ce que la personne fait :
  - Avec l’API de son outil : y créer une clé, la coller dans la console (Tools > Connecteurs API), jamais dans la conversation, et l’enregistrer (le CSM active ensuite le système). Avec Make, n8n ou Zapier : y monter le scénario qui reçoit la réponse et met le rendez-vous à jour, puis donner son adresse de réception au CSM.
  - Essayer chaque appel dans la console, sur un rendez-vous d’essai : un appel qui écrit modifie l’outil pour de vrai, il ne s’essaie pas depuis le CSM.
  - Cliquer « Publier les modifications » pour le scénario complété.
- Ce qui part au oui : `publier`.
- Le test : Les deux cas types simulés (l’appel y est nommé, jamais joué) ; chaque appel essayé dans la console sur un rendez-vous d’essai ; après le clic, le premier vrai rappel suivi jusqu’à l’outil, et un appel refusé relu au journal des erreurs. Ses outils : `simulate_scenario`, `get_go_live`, `get_contact_journey`, `list_system_errors`.
- Ses limites :
  - Il faut un outil dont l’API sait marquer ou annuler un rendez-vous, ou qui passe par Make, n8n ou Zapier : sinon ce niveau ne se construit pas, et l’annulation se reporte à la main depuis l’Inbox.
  - L’appel désigne le rendez-vous par le portable du client et sa date : une API qui exige son propre identifiant de rendez-vous demande que le webhook l’apporte aussi, dans un champ de plus.
  - Si l’outil ne répond pas (clé expirée, panne), le client reçoit quand même sa réponse et l’annulation arrive à l’équipe, mais l’outil n’est pas mis à jour : l’échec se lit dans le journal des erreurs.
- Pour le retoucher seul : la fiche d’aide « Brancher un connecteur API » (https://app.messagingme.fr/aide/brancher-un-connecteur-api/).

#### Niveau 4 : Par votre application. Offre Free (gratuite)

- La solution : Votre application, qui tient vos rendez-vous, envoie elle-même le rappel la veille par notre API, avec deux boutons, « Confirmer » et « Reporter » ; « Reporter » passe la main à votre agent IA, qui propose des créneaux libres, et votre application déplace le rendez-vous.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté et activé (`get_setup_state`).
  - Un agent IA actif, qui répond aux clients : c’est lui qui propose les créneaux (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `get_setup_state`, `create_template`, `get_template_status`, `set_agent_action`, `create_api_key`, `create_webhook_endpoint`, `send_test_event`.
- Ce que la personne fait :
  - Lancer /messagingme:rappels dans Claude Code, ouvert dans le projet de son application : la compétence lit le projet et y adapte son code.
  - Ranger la clé d’API et le secret du webhook dans les variables d’environnement de l’hébergeur, jamais dans le code.
  - Programmer la tâche du soir chez l’hébergeur, déployer, puis prendre pour le lendemain un rendez-vous d’essai à son propre numéro.
- Ce qui part au oui : rien, aucun bouton.
- Le test : Aucun scénario à simuler : l’essai du webhook (la route de l’application doit répondre), puis, proposé, le rendez-vous d’essai du lendemain sur le téléphone de la personne ; les premiers envois relus. Ses outils : `send_test_event`, `get_webhook_deliveries`, `list_delivery_errors`.
- Ses limites :
  - Il faut une application à vous, dont vous (ou votre développeur) modifiez le code et que vous hébergez : le code fourni est en Next.js, à adapter à un autre cadre.
  - Une réponse se rattache au dernier rappel envoyé à ce numéro : deux rendez-vous rappelés le même soir au même numéro se confondent.
  - Le report passe par l’agent IA, qui consomme du Crédit IA ; et le rappel vit dans le code de l’application : il se retouche là, la console ne réglant que le modèle et l’agent.
- Pour le retoucher seul : la fiche d’aide « Envoyer les événements à votre outil » (https://app.messagingme.fr/aide/envoyer-les-evenements-a-votre-outil/).
- Ce niveau, la compétence `rappels` le mène déjà : suivez-la.

Les deux cas types, à jouer par le test du niveau choisi :

1. Le client : Une kinésithérapeute installée seule, une soixantaine de séances par semaine dans son logiciel de cabinet, qui sait exporter un fichier mais ne prévient aucune autre application : « Mes patients oublient leurs séances, je perds des créneaux. » Son contact : Un patient reçoit le rappel la veille de sa séance et appuie sur « Je confirme ». On attend : Le niveau 1 (le fichier de la semaine suivante, importé chaque vendredi, avant les premiers rappels), le niveau 2 écarté faute d’outil qui prévient. Le patient reçoit le remerciement, porte l’étiquette rdv_confirme, et le parcours se termine.
2. Le client : Un salon de coiffure à deux fauteuils, qui prend ses rendez-vous sur un agenda en ligne déjà relié à Zapier : « Je veux que mes clientes confirment la veille, et savoir tout de suite quand une place se libère. » Son contact : Une cliente reçoit le rappel et appuie sur « Je dois annuler ». On attend : Le niveau 2 (l’agenda prévient Messaging Me par Zapier), le niveau 3 proposé pour que l’annulation libère aussi le créneau dans l’agenda. La cliente reçoit la réponse d’annulation, porte l’étiquette rdv_annulation_demandee, et la conversation passe à l’équipe, dans l’Inbox.
