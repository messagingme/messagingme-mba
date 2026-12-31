<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

### Construire un parcours de conversation (`parcours_conversation`)

Ce que la personne dit :

- « Une suite à chaque bouton de mon message. »
- « Quand le client appuie sur « Ça m’intéresse », je veux l’étiqueter et lui proposer deux choix. »
- « Un des choix doit aller chercher une information dans notre logiciel. »
- « Je voudrais un scénario avec des réponses rapides. »
- « Ajouter une suite aux boutons du modèle de ma campagne. »

Les questions de découverte :

- Sur quel message s’ouvre le parcours : le modèle d’une campagne, ou un message que vos clients reçoivent déjà ?
- Quels boutons porte ce message, et que doit-il se passer quand le client touche chacun ?
- Une étape doit-elle aller chercher une information chez vous (une disponibilité, l’état d’un dossier) : dans quel système, et par quoi y retrouve-t-on le client ?
- Que faut-il retenir du client en chemin : une étiquette pour le retrouver, une réponse rangée sur sa fiche ?
- Qui prend la suite au bout de chaque branche : votre équipe, votre agent IA, ou un simple merci ?

#### Niveau 1 : Des boutons et leurs suites. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Derrière chaque bouton de votre message, ce que vous voulez : une étiquette posée, une réponse, de nouveaux choix en un clic, une question dont la réponse se range sur la fiche du client, puis votre équipe ou votre agent IA. Le parcours se construit en brouillon, s’essaie, puis se met en ligne à votre clic.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté par l’API officielle, pas relié par QR code (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `list_scenarios`, `get_scenario`, `list_templates`, `get_template_status`, `create_template`, `list_tags`, `list_fields`, `create_field`, `list_agents`, `duplicate_scenario`, `add_media`, `create_scenario`, `update_scenario`, `simulate_scenario`, `get_scenario_test_link`, `get_scenario_templates`, `cancel_scheduled_publication`, `propose_go_live`, `get_go_live`.
- Ce que la personne fait :
  - Dire, bouton par bouton, ce qui doit se passer, jusqu’au bout de chaque branche.
  - Valider le parcours redit en liste avant sa construction.
  - Essayer le parcours depuis son téléphone, si elle le veut, par le lien d’essai.
  - Cliquer « Publier les modifications » sur la page du oui : le parcours n’est en ligne qu’après ce clic.
- Ce qui part au oui : `publier`.
- Le test : Les deux cas types simulés, un client qui va au bout et un qui passe à l’équipe ; le lien d’essai au téléphone proposé, jamais exigé ; après la mise en ligne, les premiers vrais passages relus. Ses outils : `simulate_scenario`, `get_scenario_test_link`, `get_contact_journey`.
- Ses limites :
  - Le parcours ne part à personne de lui-même : une campagne, une automation ou le répondeur le lance, et il n’est en ligne qu’après votre clic.
  - Un message, une question ou des réponses rapides n’atteignent le client que dans les 24 heures qui suivent son dernier message : après une longue attente, seul un modèle le reprend.
  - Au plus 3 choix en un clic par message, de 20 caractères chacun ; au-delà, une liste de 10 lignes au plus.
  - Le modèle qui ouvre le parcours passe par l’approbation de Meta, et sa catégorie décide de son prix et de qui le reçoit.
- Pour le retoucher seul : la fiche d’aide « Créer un scénario » (https://app.messagingme.fr/aide/creer-un-scenario/).
- Ce qu’il pose :
  - l’étiquette `interet_offre`, lue par la cible d’une relance des intéressés (`find_contacts` par étiquette), et leur nombre (`list_tags`).
  - le champ `moment_rappel`, lu par l’équipe, sur la fiche du contact ouverte à côté de la conversation qu’elle reprend.
- Pour le construire juste :
  - Écoutez branche par branche : pour chaque bouton du modèle, puis pour chaque réponse qui suit, demandez ce qui doit se passer, une question à la fois, jusqu’au bout de la branche (un merci, l’équipe, l’agent IA). Puis redites le parcours entier en liste, une ligne par étape et un retrait par branche, et faites-le valider avant de construire.
  - Traduisez chaque souhait en une étape de la recette (`create_scenario`) : poser une étiquette ou remplir un champ, une `action` ; répondre, un `message` ; proposer des choix, ses `reponses` rapides (3 au plus, 20 caractères chacune) ou, au-delà, une `question` à menu (10 lignes au plus) ; demander une information, une `question` qui range la réponse dans un champ ; recevoir une photo ou un document, une `question` qui attend un fichier (fichiers_attendus, puis fichier_recu) ; vérifier ou calculer une valeur (un format, une date comparée aux jours fériés, un délai), une fonction JS (fonction_js), essayée d’abord (`test_js_function`), dont le résultat va dans un champ que lit la `condition` d’après ; aiguiller selon la fiche, une `condition` ; aller chercher une information dans son système, un appel d’API (appel_api) puis l’extraction de sa réponse (`extraire`) vers les champs que la suite lit ; passer la main, `humain` (l’équipe) ou `agent` (un agent IA actif, `list_agents`).
  - Une réponse redemandée se contrôle comme la première : « donnez-moi une autre date » repose la question, puis la fonction JS et la `condition`, à chaque essai que le parcours permet, et le dernier échec va à l’équipe.
  - Rien dans un parcours ne lit ce que montre un fichier, ni une étape, ni un agent IA. Pour le faire lire : la question range sa mention dans un champ, sans lequel rien ne part, puis sous fichier_recu un appel d’API (appel_api) qui prend ce champ en variable envoie à sa place un lien valable 15 minutes au service de lecture du client, et `extraire` range ce que ce service en rend (le montant, la date). Sans un tel service, l’équipe le lit. Dites-le avant de construire.
  - Dites chaque borne au moment où elle mord : un message, une question ou des réponses rapides n’atteignent le client que dans les 24 heures qui suivent son dernier message (après une attente de 24 heures ou plus, seul un modèle le reprend) ; un bouton de modèle tient en 25 caractères ; chaque bouton de réponse du modèle a sa suite, au besoin l’équipe.
  - Construisez en brouillon (`create_scenario` avec `brouillon`, exigé dès qu’il porte un appel d’API). Un scénario proche qui sert déjà (une campagne, le répondeur) se duplique (`duplicate_scenario`, la copie naît en brouillon) plutôt que de se retoucher. Un fichier que le parcours envoie (une brochure, une image) prend son adresse publique en https, ou celle que la médiathèque lui donne (`add_media`).
  - Prouvez-le : deux chemins simulés (`simulate_scenario`), un client qui va au bout et un qui passe à l’équipe, puis le lien d’essai au téléphone (`get_scenario_test_link`), proposé sans être exigé ; enfin la page du oui (`propose_go_live`), dont le bouton est « Publier les modifications ».
  - Pour une campagne, le parcours s’ouvre sur son modèle (rien avant lui, ni message ni attente), il est publié, puis la campagne de scénario le lance : le besoin `campagne`, `prepare_campaign` avec `scenario`. Un modèle encore en attente chez Meta s’écrit déjà dans le brouillon, mais le bouton attend son approbation (`get_template_status`). Seul un modèle écrit depuis un bloc de l’éditeur de la console laisse la publication se programmer jusqu’à son approbation (`get_scenario_templates` la montre) : si le brouillon doit changer entre-temps, annulez-la d’abord (`cancel_scheduled_publication`), sinon la version approuvée partirait à l’approbation du modèle.
- La variable remplie par `name` est le nom de la fiche en entier : montrez le message avec un nom entier (« Bonjour Claire Martin »), jamais « Bonjour [prénom] ». Pour le prénom seul, sa source devient `{ "champ": "prenom" }`, et chaque fiche doit le porter : sans lui, le message ne part pas.
- Sa recette type, pour `create_scenario` en brouillon, à adapter à l’espace :

```json
{
  "nom": "Annonce : intérêt et rappel",
  "entree": {
    "template": {
      "nom": "annonce_offre",
      "langue": "fr",
      "variables": {
        "1": {
          "attribut": "name"
        }
      }
    },
    "boutons": [
      {
        "texte": "Ça m’intéresse",
        "suite": {
          "action": [
            {
              "etiquette": "interet_offre"
            }
          ],
          "suite": {
            "message": {
              "texte": "Merci ! Que préférez-vous ?"
            },
            "reponses": [
              {
                "texte": "Être rappelé",
                "suite": {
                  "question": {
                    "texte": "À quel moment pouvons-nous vous rappeler ?",
                    "champ": "moment_rappel"
                  },
                  "suite": {
                    "message": {
                      "texte": "C’est noté, notre équipe vous rappelle à ce moment-là."
                    },
                    "suite": {
                      "humain": {}
                    }
                  }
                }
              },
              {
                "texte": "Poser une question",
                "suite": {
                  "humain": {}
                }
              }
            ],
            "autre_reponse": {
              "humain": {}
            }
          }
        }
      },
      {
        "texte": "Plus tard",
        "suite": {
          "message": {
            "texte": "C’est noté, merci de votre réponse."
          }
        }
      }
    ],
    "autre_reponse": {
      "humain": {}
    }
  }
}
```

#### Niveau 2 : Avec un appel d’API. Offre Solo (15 € HT par mois, essai de 7 jours sans carte)

- La solution : Un des choix va chercher une information dans votre système (une disponibilité, l’état d’un dossier, un stock) par notre connecteur d’API, la range sur la fiche du client et la lui répond ; si votre système ne répond pas, votre équipe prend la suite.
- Les prérequis, chacun vérifié par sa lecture :
  - Un numéro WhatsApp connecté par l’API officielle, pas relié par QR code (`get_setup_state`).
- Ce que vous faites, dans l’ordre : `list_connector_systems`, `create_connector_system`, `update_connector_system`, `test_connector_system`, `list_connector_calls`, `create_connector_call`, `test_connector_call`, `list_scenarios`, `list_templates`, `get_template_status`, `create_template`, `list_tags`, `list_fields`, `create_field`, `create_scenario`, `update_scenario`, `simulate_scenario`, `get_scenario_test_link`, `get_scenario_templates`, `propose_go_live`, `get_go_live`.
- Ce que la personne fait :
  - Dire de quel système vient l’information, laquelle, et par quoi il retrouve le client (son numéro, ou un identifiant rangé sur sa fiche).
  - Créer la clé d’API dans ce système, avec les seuls droits utiles, puis la coller dans la console (Tools > Connecteurs API), jamais dans la conversation, et l’enregistrer ; le CSM active ensuite le système.
  - Essayer elle-même dans la console un appel qui écrit chez elle : il écrit pour de vrai.
  - Cliquer « Publier les modifications » sur la page du oui.
- Ce qui part au oui : `publier`.
- Le test : L’appel essayé d’abord, avec une valeur d’essai : sa réponse dit le chemin de l’information à extraire. Puis les deux cas types simulés, la réponse attendue donnée au contact fictif dans le champ de l’appel (la simulation n’appelle rien) ; le lien d’essai d’un brouillon saute l’appel : le premier vrai passage, après la mise en ligne, se relit avec le journal des erreurs. Ses outils : `test_connector_call`, `simulate_scenario`, `get_contact_journey`, `list_system_errors`.
- Ses limites :
  - Le système se branche par notre connecteur (un jeton, un en-tête, OAuth) ; sinon, une passerelle Make ou n8n qui répond à sa place, montée par vous.
  - Un système qui ne répond pas, ou pas à temps, laisse le champ vide et le parcours continue : la branche « sinon » passe à votre équipe.
  - Seuls les champs extraits de la réponse partent dans le message au client : le reste de ce que votre système renvoie reste sur sa fiche.
  - Un appel qui écrit chez vous (POST, PUT, PATCH, DELETE) s’essaie dans la console, devant vous.
  - Le parcours ne part à personne de lui-même : une campagne, une automation ou le répondeur le lance, et il n’est en ligne qu’après votre clic.
  - Un message, une question ou des réponses rapides n’atteignent le client que dans les 24 heures qui suivent son dernier message : après une longue attente, seul un modèle le reprend.
  - Au plus 3 choix en un clic par message, de 20 caractères chacun ; au-delà, une liste de 10 lignes au plus.
  - Le modèle qui ouvre le parcours passe par l’approbation de Meta, et sa catégorie décide de son prix et de qui le reçoit.
- Pour le retoucher seul : la fiche d’aide « Le bloc Appel API » (https://app.messagingme.fr/aide/bloc-appel-api/).
- Ce qu’il pose :
  - l’étiquette `interet_offre`, lue par la cible d’une relance des intéressés (`find_contacts` par étiquette), et leur nombre (`list_tags`).
  - le champ `reponse_disponibilite`, lu par l’extraction du JSON qui en tire la date (un champ de type JSON, le seul que ce bloc lit).
  - le champ `prochaine_disponibilite`, lu par la condition « Une date trouvée », et le message qui la cite au client.
- Pour le construire juste :
  - Écoutez branche par branche : pour chaque bouton du modèle, puis pour chaque réponse qui suit, demandez ce qui doit se passer, une question à la fois, jusqu’au bout de la branche (un merci, l’équipe, l’agent IA). Puis redites le parcours entier en liste, une ligne par étape et un retrait par branche, et faites-le valider avant de construire.
  - Traduisez chaque souhait en une étape de la recette (`create_scenario`) : poser une étiquette ou remplir un champ, une `action` ; répondre, un `message` ; proposer des choix, ses `reponses` rapides (3 au plus, 20 caractères chacune) ou, au-delà, une `question` à menu (10 lignes au plus) ; demander une information, une `question` qui range la réponse dans un champ ; recevoir une photo ou un document, une `question` qui attend un fichier (fichiers_attendus, puis fichier_recu) ; vérifier ou calculer une valeur (un format, une date comparée aux jours fériés, un délai), une fonction JS (fonction_js), essayée d’abord (`test_js_function`), dont le résultat va dans un champ que lit la `condition` d’après ; aiguiller selon la fiche, une `condition` ; aller chercher une information dans son système, un appel d’API (appel_api) puis l’extraction de sa réponse (`extraire`) vers les champs que la suite lit ; passer la main, `humain` (l’équipe) ou `agent` (un agent IA actif, `list_agents`).
  - Une réponse redemandée se contrôle comme la première : « donnez-moi une autre date » repose la question, puis la fonction JS et la `condition`, à chaque essai que le parcours permet, et le dernier échec va à l’équipe.
  - Rien dans un parcours ne lit ce que montre un fichier, ni une étape, ni un agent IA. Pour le faire lire : la question range sa mention dans un champ, sans lequel rien ne part, puis sous fichier_recu un appel d’API (appel_api) qui prend ce champ en variable envoie à sa place un lien valable 15 minutes au service de lecture du client, et `extraire` range ce que ce service en rend (le montant, la date). Sans un tel service, l’équipe le lit. Dites-le avant de construire.
  - Dites chaque borne au moment où elle mord : un message, une question ou des réponses rapides n’atteignent le client que dans les 24 heures qui suivent son dernier message (après une attente de 24 heures ou plus, seul un modèle le reprend) ; un bouton de modèle tient en 25 caractères ; chaque bouton de réponse du modèle a sa suite, au besoin l’équipe.
  - L’appel d’API avant le scénario : le système et l’information à lire. Un appel déjà déclaré se reprend (`list_connector_calls`) ; sinon déclarez le système puis l’appel (`create_connector_system`, `create_connector_call`), la personne colle sa clé dans la console, et l’appel s’essaie (`test_connector_call` pour une lecture, par la personne dans la console pour une écriture) avant d’entrer dans la recette. Le client s’y retrouve par son numéro, pris sur sa fiche, jamais par ce qu’il écrit.
  - Sa réponse se range dans un champ de type JSON (`create_field`, type json) ; l’extraction en tire les champs que les messages citent (« {{prochaine_disponibilite}} ») et que les conditions lisent. L’identifiant de l’appel de la recette type est celui d’un exemple : remplacez-le par celui de l’appel déclaré et essayé.
  - Construisez en brouillon (`create_scenario` avec `brouillon`, exigé dès qu’il porte un appel d’API). Un scénario proche qui sert déjà (une campagne, le répondeur) se duplique (`duplicate_scenario`, la copie naît en brouillon) plutôt que de se retoucher. Un fichier que le parcours envoie (une brochure, une image) prend son adresse publique en https, ou celle que la médiathèque lui donne (`add_media`).
  - Prouvez-le : deux chemins simulés (`simulate_scenario`), un client qui va au bout et un qui passe à l’équipe, puis le lien d’essai au téléphone (`get_scenario_test_link`), proposé sans être exigé ; enfin la page du oui (`propose_go_live`), dont le bouton est « Publier les modifications ».
  - Pour une campagne, le parcours s’ouvre sur son modèle (rien avant lui, ni message ni attente), il est publié, puis la campagne de scénario le lance : le besoin `campagne`, `prepare_campaign` avec `scenario`. Un modèle encore en attente chez Meta s’écrit déjà dans le brouillon, mais le bouton attend son approbation (`get_template_status`). Seul un modèle écrit depuis un bloc de l’éditeur de la console laisse la publication se programmer jusqu’à son approbation (`get_scenario_templates` la montre) : si le brouillon doit changer entre-temps, annulez-la d’abord (`cancel_scheduled_publication`), sinon la version approuvée partirait à l’approbation du modèle.
- La variable remplie par `name` est le nom de la fiche en entier : montrez le message avec un nom entier (« Bonjour Claire Martin »), jamais « Bonjour [prénom] ». Pour le prénom seul, sa source devient `{ "champ": "prenom" }`, et chaque fiche doit le porter : sans lui, le message ne part pas.
- Sa recette type, pour `create_scenario` en brouillon, à adapter à l’espace :

```json
{
  "nom": "Annonce : intérêt et disponibilités",
  "entree": {
    "template": {
      "nom": "annonce_offre",
      "langue": "fr",
      "variables": {
        "1": {
          "attribut": "name"
        }
      }
    },
    "boutons": [
      {
        "texte": "Ça m’intéresse",
        "suite": {
          "action": [
            {
              "etiquette": "interet_offre"
            }
          ],
          "suite": {
            "message": {
              "texte": "Merci ! Que souhaitez-vous ?"
            },
            "reponses": [
              {
                "texte": "Voir les dispos",
                "suite": {
                  "appel_api": {
                    "appel_id": "00000000-0000-4000-8000-000000000000",
                    "champ": "reponse_disponibilite"
                  },
                  "suite": {
                    "extraire": {
                      "source": "reponse_disponibilite",
                      "lignes": [
                        {
                          "chemin": "prochaine_date",
                          "champ": "prochaine_disponibilite"
                        }
                      ]
                    },
                    "suite": {
                      "condition": [
                        {
                          "nom": "Une date trouvée",
                          "clauses": [
                            {
                              "champ": "prochaine_disponibilite",
                              "operateur": "not_empty"
                            }
                          ],
                          "suite": {
                            "message": {
                              "texte": "La prochaine disponibilité : {{prochaine_disponibilite}}. Notre équipe vous recontacte pour la réserver."
                            },
                            "suite": {
                              "humain": {}
                            }
                          }
                        }
                      ],
                      "sinon": {
                        "humain": {}
                      }
                    }
                  }
                }
              },
              {
                "texte": "Être rappelé",
                "suite": {
                  "humain": {}
                }
              }
            ],
            "autre_reponse": {
              "humain": {}
            }
          }
        }
      },
      {
        "texte": "Plus tard",
        "suite": {
          "message": {
            "texte": "C’est noté, merci de votre réponse."
          }
        }
      }
    ],
    "autre_reponse": {
      "humain": {}
    }
  }
}
```

Les deux cas types, à jouer par le test du niveau choisi :

1. Le client : Un organisme de formation en offre Pro, son numéro connecté par l’API, son modèle d’annonce de la session de printemps approuvé. Il dit : « Quand le prospect appuie sur « Ça m’intéresse », je veux l’étiqueter et lui proposer d’être rappelé ou de poser sa question. » Son contact : Un prospect touche « Ça m’intéresse », puis « Être rappelé », et répond « demain matin » ; un autre touche « Plus tard ». On attend : Le niveau 1 : le parcours redit en liste et validé, l’étiquette interet_offre posée, le moment du rappel rangé sur la fiche, puis l’équipe ; l’autre reçoit un merci et le parcours se termine. Publié au clic, puis lancé par la campagne.
2. Le client : Un loueur de matériel en offre Pro, dont le logiciel de réservation a une API à jeton. Il dit : « Quand le client choisit « Voir les dispos », il faut aller chercher la prochaine date libre dans notre logiciel et la lui donner. » Son contact : Un client touche « Ça m’intéresse », puis « Voir les dispos » : il reçoit la prochaine date. Pour un autre, le logiciel ne répond pas : il passe à l’équipe. On attend : Le niveau 2 : le système déclaré, la clé collée par la personne dans la console, l’appel essayé avant le scénario ; les deux chemins simulés, la réponse donnée au contact fictif ; publié au clic.
