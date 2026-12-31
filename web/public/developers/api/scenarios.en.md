<!-- Markdown version of https://console.messagingme.app/developers/api/scenarios, generated from the page (npm run doc:md). Français : https://console.messagingme.app/developers/api/scenarios.md -->

# Scenarios

Create a simple scenario without opening the console, with the scenarios:write right: a template and its buttons, links included, quick-reply messages with a file, questions whose answer goes into a field, WhatsApp forms, waits, tags and fields set along the way, values taken from a JSON field, emails, declared API calls, JS functions, conditions, an AI agent and its outputs, the team. Every write publishes it at once; it then goes out through [Sends](https://console.messagingme.app/developers/api/sends.en.md).

On this page

|   |   |
| --- | --- |
| POST | [/v1/scenarios](https://console.messagingme.app/developers/api/scenarios.en.md#creer) : Creates a scenario from a recipe and publishes it at once. |
| GET | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.en.md#lire) : Reads a scenario as a recipe, with the fingerprint that guards its replacement. |
| PUT | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.en.md#remplacer) : Replaces a scenario created through the API and publishes it at once. |
| DELETE | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.en.md#supprimer) : Deletes a scenario created through the API, if nothing uses it any more. |

<a id="recette"></a>

## The recipe

A scenario is described as a tree of steps, with no id or position. Each step is exactly one of these thirteen forms:

| Step | Meaning |
| --- | --- |
| `template` | Sends an APPROVED template (name, language, variables). boutons: one next step per quick reply, named by its exact text; each one needs one. autre_reponse: the contact writes instead of tapping. si_echec: WhatsApp could not deliver the template (no WhatsApp on the number, unreachable). si_clic: one next step per link button, named by its text, each optional; it runs when the contact taps that link (only a link we track, from a template created in the console or through the API), and a tap does not reopen the 24-hour window. Without any button, the template ends the scenario. |
| `message` | A free message within the 24-hour window, with an optional file (JPEG, PNG or GIF image, MP4 video, PDF). reponses: 3 quick replies at most, 20 characters each. lien: a button that opens an address (a 20-character texte, an http or https url written in full, without a variable), instead of quick replies, never with them. Without quick replies, it does not wait: suite is the next step. |
| `agent` | Hands the conversation to an active AI agent of the workspace, which holds it and gives it back through one of its outputs. Without any output in the recipe, as before: its stop rules, the hand-over to a human and no reply end the scenario, no source, the cap and a failure go to the team. With sorties (the stop rules followed, each with its next step, even none), the wiring is the console’s: si_humain, sans_reponse, sans_source, si_plafond and si_echec lead to their next step, and an output not given leads nowhere (the team takes over; the workspace’s responder after no reply). |
| `humain` | Hands the conversation to the team (To handle). It ends the scenario. With neither, to the shared pool; membre: an active member of the workspace, who gets it; groupe: a group of the workspace (Business and Enterprise plans, otherwise plan_feature_unavailable), whose rule hands it to an agent or keeps it; never both. |
| `question` | Asks a question and waits for the answer, stored in champ if you give it. menu: a WhatsApp list of 10 lines at most (24-character title, 72-character description), each with its next step; with a menu, bouton labels the list, ranger_choix stores the chosen title and autre_reponse takes a written answer; without a menu, suite comes after the answer. fichiers_attendus (photo, pdf, document, video, vocal): the question waits for a file, which leads to fichier_recu; any other file goes like a written answer; champ receives a dated mention, and an appel_api placed after sends a link to the file in its place, valid 15 minutes. sans_reponse_apres (valeur, and unite: minutes, hours or days; 30 days at most) leads to sans_reponse: the team, or a reminder (beyond 24 hours after the contact’s last message, only a template reaches them). |
| `action` | Plays up to 10 operations in order: etiquette (add a tag), retirer_etiquettes, champ and valeur (give a field a value), champ and remplir_avec (maintenant: the date and time of the passage; derniere_saisie: the last message the contact wrote; never a JSON field), vider_champs. Never the contact’s consent. suite: the next step. |
| `attente` | Pauses the scenario, then plays suite: a delay (a whole valeur, and unite: seconds, minutes, hours or days; 59 seconds at most in seconds, 30 days at most in all), a date (YYYY-MM-DDTHH:MM, in the workspace time zone, 30 days at most after the write), or the next business hours (heures_ouvrees: true). Never before the first send. After 24 hours or more, a date or business hours, only a template reaches a contact who has not written. |
| `formulaire` | Sends a PUBLISHED WhatsApp form of the workspace (formulaire_id), within the 24-hour window, with a text (1,024 characters; absent: “Formulaire :” and its name) and the label of its button (30 characters; absent: “Envoyer”), then waits. The answers are saved as the form says. si_rempli: the contact sent the form back (absent: autre_reponse); autre_reponse: they write instead. |
| `extraire` | Reads a JSON field of the workspace (source, where an API call stores its answer) and stores values in other fields: 1 to 20 lines, each a path (order.status, items[0].name, items[-1]; empty: the whole JSON), a field, and prendre: valeur (default) or nombre (the items of a list). A missing path, or an empty source, EMPTIES the field. suite: the next step. |
| `email` | Sends an email: boite, a mailbox of the workspace; modele, an email template of the workspace (its {{field}} variables take the contact’s values); destinataires, 1 to 3, distinct, each a written address (adresse) or the contact field holding one (champ, for example email; never name or wa_id). The first is in To, the others in Bcc. It waits for nothing: a failure is logged and never stops the journey. Needs the email feature of the plan. suite: the next step. |
| `appel_api` | Runs a call declared in API connectors (appel_id): its address, method, variables and body live there, tested with “Try”; no address is typed in the recipe. champ: where to store the answer (a JSON field receives it whole; absent, the call only sends). It waits for nothing: a failure empties the field. The variables the call reads from the record leave with it. suite: the next step. |
| `fonction_js` | Transforms a value: code (4,000 characters), the body of a function that receives the value of source (a field, or now: the date and time of the passage) and returns it transformed with return; the result goes into champ, which a failure empties. The code runs in a sandbox without network, 200 ms at most. suite: the next step. |
| `condition` | Tests 1 to 10 groups top to bottom, without waiting: the contact takes the FIRST true one, otherwise sinon. A group: nom (40 characters; absent: “Si réunie” for the first, “Famille N”), combiner (all, the default: all its conditions; any: one of them), clauses (20 at most) and suite; a group or sinon without a next step ends the scenario. A condition reads a field of the workspace (or name, phone, bsuid) with the operators of its type, as in the console (text, number, yes or no, JSON, date: before or after now or a date, age in minutes, hours or days, 3,650 days at most), a system field (systeme:dernier_message_recu, systeme:langue_detectee, systeme:pays, systeme:statut_conversation: is or is_not, on a_traiter, en_attente, traitee, urgente, signalee or archivee, as it was just before the launch), the latest analysis, a tag, the day, business hours, the time or contact details. Never the consent: such a condition stays in the console. |

- variables: for each template position ({{1}} is written 1), a record field (champ), a fixed text (texte), or the contact’s name or number (attribut: name or phone). Absent: the associations set in the console.
- document: { url }, for a template with a document header only. Every contact receives this PDF in place of the sample file of the template, with no new review by Meta. Refused when the template already sends each recipient a document of their own.
- A file is given by its public https address (16 MB at most, 5 MB for an image, no redirect; that of a header PDF ends in .pdf). It is read once at write time to be checked, then kept up to 7 days at WhatsApp once sent: to change the file, change its address. A signed link that expires would end up making the sends fail.
- A template must be approved by Meta before it goes into a recipe: create it first with [POST /v1/templates](https://console.messagingme.app/developers/api/templates.en.md#creer).

<a id="creer"></a>

## POST /v1/scenarios

Creates a scenario from a recipe and publishes it at once.

Scope: `scenarios:write`

Compiles the recipe, publishes the scenario and returns the recipe read back, its fingerprint and its opening.

_Command_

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

### 201 response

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

### Errors

| Status | Code | Cause |
| --- | --- | --- |
| 400 | `invalid_body` | Recipe outside the shape: chemin says where. |
| 402 | `plan_feature_unavailable` | Scenarios are not in the workspace plan, or, for an email step, emails. |
| 404 | `template_not_found` | No template with this name in this language. |
| 422 | `template_not_approved` | The template is not approved yet: nothing is saved. |
| 422 | `template_button_unknown` | A button text is not a quick reply (boutons) or a link button (si_clic) of the template. |
| 422 | `quick_reply_unwired` | A quick reply of the template has no next step. |
| 422 | `agent_unavailable` | The agent does not exist in the workspace, or it is inactive. |
| 422 | `field_unknown` | A quoted field does not exist. |
| 422 | `file_refused` | The file could not be read, or WhatsApp does not accept it. |
| 422 | `unsendable_target` | The scenario could not go out (for example, a wait comes before any send, or its form does not exist or is not published), or a quoted mailbox, email template or declared call does not exist in the workspace. A scenario that only hands over (to the team, to the Meta agent) is written, with a null opening: a trigger starts it, Sends refuses it. |
| 409 | `scenario_name_taken` | The name is taken: id gives the existing scenario. |

> **Caution**
>
> No draft: the scenario is live as soon as the response arrives. It writes to nobody until a send or a trigger starts it.

<a id="lire"></a>

## GET /v1/scenarios/{scenarioId}

Reads a scenario as a recipe, with the fingerprint that guards its replacement.

Scope: `scenarios:write`

Returns the scenario as a recipe, by its id or its scn_ code, with the fingerprint to send back to replace it.

_Command_

```
curl https://api.messagingme.app/v1/scenarios/7d2e4c1a-3b5f-4e6d-8a9b-0c1d2e3f4a5b \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx"
```

### Errors

| Status | Code | Cause |
| --- | --- | --- |
| 404 | `scenario_not_found` | No such scenario in the workspace. |
| 409 | `scenario_not_describable` | Edited in the console beyond what a recipe can describe, or not published yet (a draft written by Claude). |

<a id="remplacer"></a>

## PUT /v1/scenarios/{scenarioId}

Replaces a scenario created through the API and publishes it at once.

Scope: `scenarios:write`

Replaces the whole scenario and publishes it. The fingerprint read goes in If-Match (or in empreinte, in the body): if the scenario changed in the meantime, the call is refused instead of overwriting.

_Command_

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

- Only scenarios created through the API can be replaced. A step where a contact can be waiting (attente, question, template, formulaire, AI agent, message with quick replies) keeps its id, and that contact resumes where they were, if it stays in the same place or moves unchanged (the same step, followed by the same steps). Changed and moved, or removed, it gets a new one: a contact waiting on it leaves the scenario.

### Errors

| Status | Code | Cause |
| --- | --- | --- |
| 428 | `precondition_required` | The fingerprint is missing. |
| 409 | `scenario_managed_in_console` | The scenario was created in the console. |
| 409 | `scenario_changed` | It changed since you read it, or a draft is waiting to be published (made in the console or by Claude). |
| 409 | `scenario_not_describable` | Edited in the console beyond what a recipe can describe, or not published yet (a draft written by Claude). |

And the errors of creation.

<a id="supprimer"></a>

## DELETE /v1/scenarios/{scenarioId}

Deletes a scenario created through the API, if nothing uses it any more.

Scope: `scenarios:write`

Deletes a scenario created through the API, if nothing uses it any more.

_Command_

```
curl -X DELETE https://api.messagingme.app/v1/scenarios/7d2e4c1a-3b5f-4e6d-8a9b-0c1d2e3f4a5b \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx"
```

### Errors

| Status | Code | Cause |
| --- | --- | --- |
| 409 | `scenario_managed_in_console` | The scenario was created in the console. |
| 409 | `scenario_in_use` | An automation, the responder, a campaign, an ad, a widget or a “Go to” uses it: the message says which. |
