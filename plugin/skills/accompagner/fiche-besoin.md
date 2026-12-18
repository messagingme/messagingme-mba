<!-- GÉNÉRÉ depuis src/csm/ par scripts/csm/consigne.ts (dépôt messagingme-mba) : ne pas modifier à la main. -->

# La fiche de besoin

Tenez-la au fil de l’entretien, à ce format ; montrez-la au récapitulatif, et joignez-la à une demande au Support.

```json
{
  "type": "object",
  "properties": {
    "demande": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000,
      "description": "La demande, dans les mots de la personne, telle qu’elle l’a dite."
    },
    "besoin": {
      "anyOf": [
        {
          "type": "string",
          "enum": [
            "agenda",
            "qualification_leads",
            "relance_devis_panier",
            "rappel_rendez_vous",
            "repondeur_hors_horaires",
            "boutique_shopify",
            "donnees_du_client",
            "campagne",
            "parcours_conversation"
          ]
        },
        {
          "type": "null"
        }
      ],
      "description": "Le besoin du catalogue que la demande reconnaît, ou null : hors du catalogue, ou pas encore reconnu."
    },
    "mode": {
      "type": "string",
      "enum": [
        "brancher",
        "prendre_en_main",
        "projet"
      ],
      "description": "Le mode de la séance ; il peut changer en route."
    },
    "contexte": {
      "type": "object",
      "properties": {
        "espace": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 300
            },
            {
              "type": "null"
            }
          ],
          "description": "Le nom de l’espace (nom_espace de get_setup_state), ou null s’il est illisible."
        },
        "offre": {
          "anyOf": [
            {
              "type": "string",
              "enum": [
                "free",
                "solo",
                "pro",
                "business",
                "entreprise"
              ]
            },
            {
              "type": "null"
            }
          ],
          "description": "L’offre de l’espace (offre de get_setup_state), ou null si elle est illisible."
        },
        "etape": {
          "type": "string",
          "enum": [
            "connecter_numero",
            "activer_numero",
            "creer_agent",
            "completer_agent",
            "activer_agent",
            "choisir_repondeur",
            "poser_bulle",
            "premiers_scenarios",
            "pret"
          ],
          "description": "L’étape de la séance : celle de get_setup_state, ou premiers_scenarios."
        },
        "alertes": {
          "maxItems": 12,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          },
          "description": "Les alertes du bilan de santé, dites avant la demande."
        }
      },
      "required": [
        "espace",
        "offre",
        "etape",
        "alertes"
      ],
      "additionalProperties": false,
      "description": "L’espace, tel que get_setup_state le lit au démarrage."
    },
    "outils_du_client": {
      "maxItems": 12,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "famille": {
            "type": "string",
            "enum": [
              "agenda",
              "formulaire",
              "devis",
              "boutique",
              "crm"
            ],
            "description": "Ce que l’outil tient chez la personne."
          },
          "outil": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300,
            "description": "L’outil, tel que la personne le nomme : Calendly, Google Agenda."
          },
          "offre": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1,
                "maxLength": 300
              },
              {
                "type": "null"
              }
            ],
            "description": "Son offre chez l’éditeur quand elle compte (Calendly Free), ou null."
          }
        },
        "required": [
          "famille",
          "outil",
          "offre"
        ],
        "additionalProperties": false
      },
      "description": "Les outils que la personne a déjà et dont le besoin dépend, lus dans « Les outils du client »."
    },
    "prerequis_verifies": {
      "maxItems": 12,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "quoi": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300,
            "description": "Le prérequis, tel que le catalogue le dit."
          },
          "verifie_par": {
            "type": "string",
            "maxLength": 64,
            "pattern": "^[a-z]+(?:_[a-z]+)*$",
            "description": "L’outil de lecture qui l’a vérifié."
          },
          "rempli": {
            "type": "boolean",
            "description": "Ce que la lecture a montré."
          }
        },
        "required": [
          "quoi",
          "verifie_par",
          "rempli"
        ],
        "additionalProperties": false
      },
      "description": "Les prérequis vérifiés, chacun par sa lecture, jamais sur parole."
    },
    "niveaux_proposes": {
      "maxItems": 4,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "titre": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300,
            "description": "Le niveau, par son titre au catalogue."
          },
          "offre": {
            "type": "string",
            "enum": [
              "free",
              "solo",
              "pro",
              "business",
              "entreprise"
            ],
            "description": "L’offre qu’il demande."
          },
          "limites": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300,
            "description": "Ses limites, telles qu’elles ont été dites."
          }
        },
        "required": [
          "titre",
          "offre",
          "limites"
        ],
        "additionalProperties": false
      },
      "description": "Les niveaux présentés en entier, du plus simple au plus poussé : un seul quand il répond."
    },
    "niveau_choisi": {
      "anyOf": [
        {
          "type": "integer",
          "minimum": 1,
          "maximum": 4
        },
        {
          "type": "null"
        }
      ],
      "description": "Le rang du niveau choisi dans niveaux_proposes (1 pour le premier, ou pour le seul présenté dès le oui au plan), ou null tant que rien n’est choisi."
    },
    "plan": {
      "maxItems": 12,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 300
      },
      "description": "Le plan annoncé : ce qui sera créé, dans l’ordre."
    },
    "actions": {
      "maxItems": 12,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "quoi": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300,
            "description": "L’action, en une ligne."
          },
          "etat": {
            "type": "string",
            "enum": [
              "propose",
              "valide",
              "construit",
              "teste",
              "en_ligne"
            ],
            "description": "Où elle en est."
          }
        },
        "required": [
          "quoi",
          "etat"
        ],
        "additionalProperties": false
      },
      "description": "Le chantier : chaque action du plan et son état."
    },
    "ecrans": {
      "maxItems": 12,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "quoi": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300,
            "description": "Ce qui a été créé ou réglé."
          },
          "ou": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300,
            "description": "Où le retrouver pour le retoucher seul : l’écran de la console, la fiche d’aide."
          }
        },
        "required": [
          "quoi",
          "ou"
        ],
        "additionalProperties": false
      },
      "description": "Les écrans, pour le récapitulatif."
    },
    "questions_ouvertes": {
      "maxItems": 12,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 300
      },
      "description": "Les questions qui restent ouvertes."
    }
  },
  "required": [
    "demande",
    "besoin",
    "mode",
    "contexte",
    "outils_du_client",
    "prerequis_verifies",
    "niveaux_proposes",
    "niveau_choisi",
    "plan",
    "actions",
    "ecrans",
    "questions_ouvertes"
  ],
  "additionalProperties": false
}
```
