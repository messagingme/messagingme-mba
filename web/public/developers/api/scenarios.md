<!-- Version Markdown de https://console.messagingme.app/developers/api/scenarios, générée depuis la page (npm run doc:md). English: https://console.messagingme.app/developers/api/scenarios.en.md -->

# Scénarios

Créer un scénario simple sans ouvrir la console, avec le droit scenarios:write : un template et ses boutons, lien compris, des messages à réponses rapides avec un fichier, des questions dont la réponse se range dans un champ, des formulaires WhatsApp, des attentes, des étiquettes et des champs posés en chemin, des valeurs tirées d’un champ JSON, des e-mails, des appels API déclarés, des fonctions JS, des conditions, un agent IA et ses sorties, l’équipe. Toute écriture le publie aussitôt ; il part ensuite par [Envois](https://console.messagingme.app/developers/api/sends.md).

Sur cette page

|   |   |
| --- | --- |
| POST | [/v1/scenarios](https://console.messagingme.app/developers/api/scenarios.md#creer) : Crée un scénario depuis une recette et le publie aussitôt. |
| GET | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.md#lire) : Lit un scénario sous forme de recette, avec l’empreinte qui garde son remplacement. |
| PUT | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.md#remplacer) : Remplace un scénario créé par l’API et le publie aussitôt. |
| DELETE | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.md#supprimer) : Supprime un scénario créé par l’API, si plus rien ne l’utilise. |

<a id="recette"></a>

## La recette

Un scénario se décrit par une arborescence d’étapes, sans identifiant ni position. Chaque étape est exactement une de ces treize formes :

| Étape | Sens |
| --- | --- |
| `template` | Envoie un template APPROUVÉ (nom, langue, variables). boutons : une suite par réponse rapide, nommée par son texte exact ; chacune en demande une. autre_reponse : le contact écrit au lieu de cliquer. si_echec : WhatsApp n’a pas pu livrer le template (numéro sans WhatsApp, injoignable). si_clic : une suite par bouton lien, nommée par son texte, chacune facultative ; elle part quand le contact clique ce lien (seulement un lien que nous suivons, d’un template créé dans la console ou par l’API), et un clic ne rouvre pas la fenêtre de 24 h. Sans aucun bouton, le template termine le parcours. |
| `message` | Un message libre dans la fenêtre de 24 h, avec un fichier facultatif (image JPEG, PNG ou GIF, vidéo MP4, PDF). reponses : 3 réponses rapides au plus, 20 caractères chacune. lien : un bouton qui ouvre une adresse (texte de 20 caractères, url http ou https écrite en entier, sans variable), à la place des réponses rapides, jamais avec elles. Sans réponse rapide, il n’attend pas : suite est l’étape d’après. |
| `agent` | Confie la conversation à un agent IA actif de l’espace, qui la tient et la rend par une de ses sorties. Sans aucune sortie dans la recette, comme avant : ses règles d’arrêt, le transfert à un humain et l’absence de réponse terminent le parcours, « aucune source », le plafond et l’échec passent à l’équipe. Avec sorties (les règles d’arrêt suivies, chacune avec sa suite, même aucune), le câblage est celui de la console : si_humain, sans_reponse, sans_source, si_plafond et si_echec mènent à leur suite, et une sortie non donnée ne mène nulle part (l’équipe la reprend ; le répondeur de l’espace après l’absence de réponse). |
| `humain` | Passe la conversation à l’équipe (À traiter). Il termine le parcours. Sans rien, au pot commun ; membre : un membre actif de l’espace, à qui elle est affectée ; groupe : un groupe de l’espace (offres Business et Entreprise, sinon plan_feature_unavailable), dont la règle la donne à un agent ou la garde ; jamais les deux. |
| `question` | Pose une question et attend la réponse, rangée dans champ si vous le donnez. menu : une liste WhatsApp de 10 lignes au plus (titre de 24 caractères, description de 72), chacune avec sa suite ; avec menu, bouton nomme la liste, ranger_choix range le titre choisi et autre_reponse reçoit une réponse écrite ; sans menu, suite vient après la réponse. fichiers_attendus (photo, pdf, document, video, vocal) : la question attend un fichier, qui mène à fichier_recu ; tout autre fichier part comme une réponse écrite ; champ reçoit une mention datée, et un appel_api placé après envoie à sa place un lien vers le fichier, valable 15 minutes. sans_reponse_apres (valeur, et unite : minutes, hours ou days ; 30 jours au plus) mène à sans_reponse : l’équipe, ou une relance (au-delà de 24 h après le dernier message du contact, seul un template l’atteint). |
| `action` | Joue dans l’ordre 10 opérations au plus : etiquette (poser une étiquette), retirer_etiquettes, champ et valeur (donner une valeur à un champ), champ et remplir_avec (maintenant : la date et l’heure du passage ; derniere_saisie : le dernier message écrit par le contact ; jamais un champ JSON), vider_champs. Jamais le consentement du contact. suite : l’étape d’après. |
| `attente` | Met le parcours en pause, puis joue suite : un délai (valeur entière, et unite : seconds, minutes, hours ou days ; 59 secondes au plus en secondes, 30 jours au plus en tout), une date (AAAA-MM-JJTHH:MM, dans le fuseau de l’espace, 30 jours au plus après l’écriture), ou les prochaines heures ouvrées (heures_ouvrees : true). Jamais avant le premier envoi. Après 24 h ou plus, une date ou les heures ouvrées, seul un template atteint un contact qui n’a pas écrit. |
| `formulaire` | Envoie un formulaire WhatsApp PUBLIÉ de l’espace (formulaire_id), dans la fenêtre de 24 h, avec un texte (1 024 caractères ; absent : « Formulaire : » et son nom) et le libellé de son bouton (30 caractères ; absent : « Envoyer »), puis attend. Les réponses se rangent comme le formulaire le dit. si_rempli : le contact a renvoyé le formulaire (absent : autre_reponse) ; autre_reponse : il écrit à la place. |
| `extraire` | Lit un champ JSON de l’espace (source, là où un appel API range sa réponse) et range des valeurs dans d’autres champs : de 1 à 20 lignes, chacune un chemin (commande.statut, articles[0].nom, articles[-1] ; vide : le JSON entier), un champ, et prendre : valeur (par défaut) ou nombre (les éléments d’une liste). Un chemin absent, ou une source vide, VIDE le champ. suite : l’étape d’après. |
| `email` | Envoie un e-mail : boite, une boîte d’envoi de l’espace ; modele, un modèle d’e-mail de l’espace (ses variables {{champ}} prennent les valeurs du contact) ; destinataires, de 1 à 3, distincts, chacun une adresse écrite (adresse) ou le champ du contact qui porte la sienne (champ, par exemple email ; jamais name ni wa_id). Le premier est en « À », les suivants en copie cachée. Il n’attend rien : un échec est journalisé et n’arrête jamais le parcours. Demande la fonction e-mail de l’offre. suite : l’étape d’après. |
| `appel_api` | Joue un appel déclaré dans Connecteurs API (appel_id) : son adresse, sa méthode, ses variables et son corps vivent là, éprouvés par « Essayer » ; aucune adresse ne se saisit dans la recette. champ : où ranger la réponse (un champ JSON la reçoit entière ; absent, l’appel envoie seulement). Il n’attend rien : un échec vide le champ. Les variables que l’appel lit sur la fiche partent avec lui. suite : l’étape d’après. |
| `fonction_js` | Transforme une valeur : code (4 000 caractères), le corps d’une fonction qui reçoit la valeur de source (un champ, ou now : la date et l’heure du passage) et la rend transformée par return ; le résultat va dans champ, qu’un échec vide. Le code tourne dans un bac à sable sans réseau, 200 ms au plus. suite : l’étape d’après. |
| `condition` | Teste de 1 à 10 familles de haut en bas, sans attendre : le contact suit la PREMIÈRE vraie, sinon sinon. Une famille : nom (40 caractères ; absent : « Si réunie » pour la première, « Famille N »), combiner (all, par défaut : toutes ses conditions ; any : l’une d’elles), clauses (20 au plus) et suite ; une famille ou sinon sans suite termine le parcours. Une condition porte sur un champ de l’espace (ou name, phone, bsuid) avec les opérateurs de son type, comme dans la console (texte, nombre, oui ou non, JSON, date : avant ou après now ou une date, ancienneté en minutes, heures ou jours, 3 650 jours au plus), sur un champ système (systeme:dernier_message_recu, systeme:langue_detectee, systeme:pays, systeme:statut_conversation : is ou is_not, sur a_traiter, en_attente, traitee, urgente, signalee ou archivee, tel qu’il était juste avant le lancement), sur la dernière analyse, une étiquette, le jour, les heures ouvrées, l’heure ou les coordonnées. Jamais sur le consentement : cette condition reste à la console. |

- variables : pour chaque position du template ({{1}} s’écrit 1), un champ de la fiche (champ), un texte fixe (texte), ou le nom ou le numéro du contact (attribut : name ou phone). Absent : les associations posées dans la console.
- document : { url }, pour un template à en-tête document seulement. Chaque contact reçoit ce PDF à la place du fichier d’exemple du template, sans nouvelle validation de Meta. Refusé quand le template envoie déjà un document propre à chaque destinataire.
- Un fichier se donne par son adresse https publique (16 Mo au plus, 5 Mo pour une image, sans redirection ; celle d’un PDF d’en-tête finit par .pdf). Il est lu une fois à l’écriture pour être vérifié, puis gardé jusqu’à 7 jours chez WhatsApp une fois envoyé : pour changer le fichier, changez son adresse. Un lien signé qui expire finirait par faire échouer les envois.
- Un template doit être approuvé par Meta avant d’entrer dans une recette : créez-le d’abord par [POST /v1/templates](https://console.messagingme.app/developers/api/templates.md#creer).

<a id="creer"></a>

## POST /v1/scenarios

Crée un scénario depuis une recette et le publie aussitôt.

Droit : `scenarios:write`

Compile la recette, publie le scénario et rend la recette relue, son empreinte et son ouverture.

_Commande_

```
curl -X POST https://api.messagingme.app/v1/scenarios \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
  "nom": "Relance devis",
  "entree": {
    "template": {
      "nom": "relance_devis",
      "langue": "fr",
      "variables": {
        "1": {
          "champ": "prenom"
        }
      }
    },
    "boutons": [
      {
        "texte": "Oui, intéressé",
        "suite": {
          "agent": {
            "agent_id": "5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01"
          }
        }
      },
      {
        "texte": "Plus tard",
        "suite": {
          "message": {
            "texte": "Voici notre brochure. On en reparle ?",
            "fichier": {
              "url": "https://www.exemple.fr/brochure.pdf"
            }
          },
          "reponses": [
            {
              "texte": "Oui",
              "suite": {
                "humain": {}
              }
            },
            {
              "texte": "Non merci",
              "suite": {
                "message": {
                  "texte": "Entendu, à bientôt."
                }
              }
            }
          ]
        }
      }
    ],
    "autre_reponse": {
      "humain": {}
    }
  }
}'
```

### Réponse 201

_JSON_

```
{
  "id": "7d2e4c1a-3b5f-4e6d-8a9b-0c1d2e3f4a5b",
  "code": "scn_k7m2p3_01JCZ5Q8V9X3B2N4M6P7R8S9T0",
  "nom": "Relance devis",
  "origine": "api",
  "entreeCode": "nod_k7m2p3_01JCZ5Q8VA1B2C3D4E5F6G7H8J",
  "recette": {
    "nom": "Relance devis",
    "entree": {
      "template": {
        "nom": "relance_devis",
        "langue": "fr",
        "variables": {
          "1": {
            "champ": "prenom"
          }
        }
      },
      "boutons": [
        {
          "texte": "Oui, intéressé",
          "suite": {
            "agent": {
              "agent_id": "5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01"
            }
          }
        },
        {
          "texte": "Plus tard",
          "suite": {
            "message": {
              "texte": "Voici notre brochure. On en reparle ?",
              "fichier": {
                "url": "https://www.exemple.fr/brochure.pdf"
              }
            },
            "reponses": [
              {
                "texte": "Oui",
                "suite": {
                  "humain": {}
                }
              },
              {
                "texte": "Non merci",
                "suite": {
                  "message": {
                    "texte": "Entendu, à bientôt."
                  }
                }
              }
            ]
          }
        }
      ],
      "autre_reponse": {
        "humain": {}
      }
    }
  },
  "empreinte": "9b1c4e7f2a0d5c8e3b6f1a4d7c0e9b2f",
  "ouverture": "whatsapp_template"
}
```

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 400 | `invalid_body` | Recette hors de la forme : chemin dit où. |
| 402 | `plan_feature_unavailable` | Les scénarios ne sont pas dans l’offre de l’espace, ou, pour une étape email, les e-mails. |
| 404 | `template_not_found` | Aucun template de ce nom dans cette langue. |
| 422 | `template_not_approved` | Le template n’est pas encore approuvé : rien n’est enregistré. |
| 422 | `template_button_unknown` | Un texte de bouton n’est pas une réponse rapide (boutons) ou un bouton lien (si_clic) du template. |
| 422 | `quick_reply_unwired` | Une réponse rapide du template n’a pas de suite. |
| 422 | `agent_unavailable` | L’agent n’existe pas dans l’espace, ou il est inactif. |
| 422 | `field_unknown` | Un champ cité n’existe pas. |
| 422 | `file_refused` | Le fichier n’a pas pu être lu, ou WhatsApp ne l’accepte pas. |
| 422 | `unsendable_target` | Le scénario ne pourrait pas partir (par exemple, une attente précède tout envoi, ou son formulaire n’existe pas ou n’est pas publié), ou une boîte d’envoi, un modèle d’e-mail ou un appel déclaré cité n’existe pas dans l’espace. Un scénario qui ne fait que passer la main (à l’équipe, à l’agent de Meta) s’écrit, avec une ouverture nulle : un déclencheur le lance, Envois le refuse. |
| 409 | `scenario_name_taken` | Le nom est pris : id donne le scénario existant. |

> **Attention**
>
> Pas de brouillon : le scénario est en ligne dès la réponse. Il n’écrit à personne tant qu’aucun envoi ni déclencheur ne le lance.

<a id="lire"></a>

## GET /v1/scenarios/{scenarioId}

Lit un scénario sous forme de recette, avec l’empreinte qui garde son remplacement.

Droit : `scenarios:write`

Rend le scénario sous forme de recette, par son id ou son code scn_, avec l’empreinte à renvoyer pour le remplacer.

_Commande_

```
curl https://api.messagingme.app/v1/scenarios/7d2e4c1a-3b5f-4e6d-8a9b-0c1d2e3f4a5b \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx"
```

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 404 | `scenario_not_found` | Aucun scénario de ce nom dans l’espace. |
| 409 | `scenario_not_describable` | Modifié dans la console au-delà de ce qu’une recette sait dire, ou pas encore publié (un brouillon de Claude). |

<a id="remplacer"></a>

## PUT /v1/scenarios/{scenarioId}

Remplace un scénario créé par l’API et le publie aussitôt.

Droit : `scenarios:write`

Remplace tout le scénario et le publie. L’empreinte lue passe dans If-Match (ou dans empreinte, dans le corps) : si le scénario a changé entre-temps, l’appel est refusé au lieu d’écraser.

_Commande_

```
curl -X PUT https://api.messagingme.app/v1/scenarios/7d2e4c1a-3b5f-4e6d-8a9b-0c1d2e3f4a5b \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
  "nom": "Relance devis",
  "entree": {
    "template": {
      "nom": "relance_devis",
      "langue": "fr",
      "variables": {
        "1": {
          "champ": "prenom"
        }
      }
    },
    "boutons": [
      {
        "texte": "Oui, intéressé",
        "suite": {
          "agent": {
            "agent_id": "5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01"
          }
        }
      },
      {
        "texte": "Plus tard",
        "suite": {
          "message": {
            "texte": "Voici notre brochure. On en reparle ?",
            "fichier": {
              "url": "https://www.exemple.fr/brochure.pdf"
            }
          },
          "reponses": [
            {
              "texte": "Oui",
              "suite": {
                "humain": {}
              }
            },
            {
              "texte": "Non merci",
              "suite": {
                "message": {
                  "texte": "Entendu, à bientôt."
                }
              }
            }
          ]
        }
      }
    ],
    "autre_reponse": {
      "humain": {}
    }
  },
  "empreinte": "9b1c4e7f2a0d5c8e3b6f1a4d7c0e9b2f"
}'
```

- Seuls les scénarios créés par l’API se remplacent. Un bloc où un contact peut attendre (attente, question, template, formulaire, agent IA, message à réponses rapides) garde son identifiant, et ce contact reprend où il était, s’il reste au même endroit ou s’il se déplace sans changer (le même bloc, suivi des mêmes blocs). Modifié et déplacé, ou retiré, il en reçoit un neuf : un contact qui y attendait sort du scénario.

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 428 | `precondition_required` | L’empreinte manque. |
| 409 | `scenario_managed_in_console` | Le scénario a été créé dans la console. |
| 409 | `scenario_changed` | Il a changé depuis votre lecture, ou un brouillon attend d’être publié (fait dans la console ou par Claude). |
| 409 | `scenario_not_describable` | Modifié dans la console au-delà de ce qu’une recette sait dire, ou pas encore publié (un brouillon de Claude). |

Et les erreurs de la création.

<a id="supprimer"></a>

## DELETE /v1/scenarios/{scenarioId}

Supprime un scénario créé par l’API, si plus rien ne l’utilise.

Droit : `scenarios:write`

Supprime un scénario créé par l’API, si plus rien ne l’utilise.

_Commande_

```
curl -X DELETE https://api.messagingme.app/v1/scenarios/7d2e4c1a-3b5f-4e6d-8a9b-0c1d2e3f4a5b \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx"
```

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 409 | `scenario_managed_in_console` | Le scénario a été créé dans la console. |
| 409 | `scenario_in_use` | Une automation, le répondeur, une campagne, une publicité, un widget ou un « Aller à » l’utilise : le message dit lequel. |
