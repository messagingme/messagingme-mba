<!-- Version Markdown de https://console.messagingme.app/developers/api/templates, générée depuis la page (npm run doc:md). English: https://console.messagingme.app/developers/api/templates.en.md -->

# Modèles

Créer un modèle WhatsApp et suivre sa validation par Meta, avec le droit templates:write. Une fois approuvé, il part par [Envois](https://console.messagingme.app/developers/api/sends.md).

Sur cette page

|   |   |
| --- | --- |
| POST | [/v1/templates](https://console.messagingme.app/developers/api/templates.md#creer) : Crée un modèle au format de Meta et le soumet à sa validation. |
| GET | [/v1/templates/{name}](https://console.messagingme.app/developers/api/templates.md#statut) : Lit le statut d’un modèle chez Meta, langue par langue. |
| PATCH | [/v1/templates/{name}](https://console.messagingme.app/developers/api/templates.md#marque) : Marque un modèle « un document par destinataire », ou retire cette marque, sans rien envoyer à Meta. |

<a id="creer"></a>

## POST /v1/templates

Crée un modèle au format de Meta et le soumet à sa validation.

Droit : `templates:write`

Le corps de Meta (Cloud API, modèles de message) : name, language, category, components, et en option message_send_ttl_seconds. Il passe par la création de l’écran Modèles : ses liens sont tracés et ses gardes s’appliquent.

| Champ | Sens |
| --- | --- |
| `name` | Minuscules, chiffres et _, comme chez Meta. |
| `category` | UTILITY ou MARKETING. Meta peut reclasser : la réponse dit la sienne. |
| `HEADER` | format TEXT avec text, sans variable ; ou IMAGE, VIDEO, DOCUMENT avec example.header_url : l’adresse https du fichier. |
| `BODY` | Obligatoire. Variables {{1}}, {{2}}… contiguës, une valeur d’exemple chacune dans example.body_text. |
| `FOOTER` | Texte court, sans variable. |
| `BUTTONS` | QUICK_REPLY, ou URL (2 au plus) : l’adresse est tracée par nous, sans {{1}}. |
| `message_send_ttl_seconds` | Facultatif. La durée de validité, en secondes : passé ce délai, WhatsApp abandonne un message qu’il n’a pas pu livrer. UTILITY : de 30 à 43 200 (12 heures), ou -1 pour 30 jours, le défaut. MARKETING : de 43 200 à 2 592 000 (30 jours, le défaut). Absente : le défaut de Meta. |

_Commande_

```
curl -X POST https://api.messagingme.app/v1/templates \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
  "name": "commande_prete",
  "language": "fr",
  "category": "UTILITY",
  "components": [
    {
      "type": "HEADER",
      "format": "IMAGE",
      "example": {
        "header_url": [
          "https://www.exemple.fr/img/commande.jpg"
        ]
      }
    },
    {
      "type": "BODY",
      "text": "Bonjour {{1}}, votre commande est prête. Vous pouvez passer la retirer.",
      "example": {
        "body_text": [
          [
            "Claire"
          ]
        ]
      }
    },
    {
      "type": "FOOTER",
      "text": "Boutique du centre"
    },
    {
      "type": "BUTTONS",
      "buttons": [
        {
          "type": "QUICK_REPLY",
          "text": "J’arrive"
        },
        {
          "type": "URL",
          "text": "Voir la commande",
          "url": "https://www.exemple.fr/commandes"
        }
      ]
    }
  ]
}'
```

### Réponse 201

_JSON_

```
{
  "id": "1489201163476524",
  "name": "commande_prete",
  "language": "fr",
  "category": "utility",
  "status": "pending",
  "perRecipientDocument": false
}
```

### Erreurs

Dans l’ordre où elles sont vérifiées :

| Statut | Code | Cause |
| --- | --- | --- |
| 400 | `invalid_body` | Corps hors du format, avec le champ fautif ; puis un champ {cle} inconnu dans l’adresse d’un bouton. |
| 409 | `no_whatsapp_number` | Espace sans compte WhatsApp. |
| 429 | `rate_limited` | Toutes les places de dépôt d’en-tête sont prises, ou Meta est momentanément indisponible : réessayez après Retry-After. |
| 422 | `invalid_header_media` | Fichier d’en-tête introuvable, trop lourd, ou d’un autre type. |
| 422 | `template_rejected` | Un lien n’a pas pu être tracé. |
| 409 | `meta_auth_failed` | Meta refuse le jeton de l’espace : reconnectez le compte WhatsApp. |
| 422 | `meta_rejected` | Meta refuse le modèle (nom déjà pris dans cette langue, contenu) : son motif suit. |

### Notes

- Bornes de Meta : corps 1 024 caractères, en-tête et pied 60, texte de bouton 25, 10 boutons.
- Fichier d’en-tête : image JPEG ou PNG jusqu’à 5 Mo, vidéo MP4 ou document PDF jusqu’à 16 Mo. L’adresse ne doit pas rediriger.
- Hors de cette route : carrousel, authentification, Flow, variables nommées.

> **Attention**
>
> Pas d’idempotence : rejouer l’appel avec le même nom est refusé par Meta.

<a id="statut"></a>

## GET /v1/templates/{name}

Lit le statut d’un modèle chez Meta, langue par langue.

Droit : `templates:write`

Le statut de chaque langue chez Meta : pending, approved, rejected, paused… La validation prend de quelques minutes à quelques heures.

_Commande_

```
curl https://api.messagingme.app/v1/templates/commande_prete?language=fr \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx"
```

### Réponse 200

_JSON_

```
{
  "name": "commande_prete",
  "languages": [
    {
      "language": "fr",
      "status": "approved",
      "category": "utility",
      "rejectedReason": null
    },
    {
      "language": "en_US",
      "status": "rejected",
      "category": "utility",
      "rejectedReason": "INVALID_FORMAT"
    }
  ]
}
```

- language (facultatif) : une seule langue. Absent : toutes.
- rejectedReason : le motif de Meta pour un refus, null sinon.

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 400 | `invalid_body` | Langue hors de la liste WhatsApp. |
| 409 | `no_whatsapp_number` | Espace sans compte WhatsApp. |
| 404 | `template_not_found` | Aucun modèle de ce nom, ou pas dans cette langue. |

<a id="marque"></a>

## PATCH /v1/templates/{name}

Marque un modèle « un document par destinataire », ou retire cette marque, sans rien envoyer à Meta.

Droit : `templates:write`

Pour un modèle à en-tête Document dont le PDF change à chaque destinataire (un bon de réservation, un devis). Marqué, chaque envoi du modèle doit porter le PDF de son destinataire, et le fichier donné à la création du modèle ne part plus, par aucun chemin : un envoi sans document est refusé. La marque vaut pour une langue, se pose sur un modèle déjà soumis, et ne change rien chez Meta.

_Commande_

```
curl -X PATCH https://api.messagingme.app/v1/templates/bon_de_reservation \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
  "language": "fr",
  "perRecipientDocument": true
}'
```

### Réponse 200

_JSON_

```
{
  "name": "bon_de_reservation",
  "language": "fr",
  "perRecipientDocument": true
}
```

- perRecipientDocument : true pose la marque, false la retire (le fichier du modèle part de nouveau).
- À la création, le même champ perRecipientDocument dans le corps de POST /v1/templates pose la marque d’emblée.

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 400 | `invalid_body` | Corps hors du format, ou langue hors de la liste WhatsApp. |
| 409 | `no_whatsapp_number` | Espace sans compte WhatsApp. |
| 404 | `template_not_found` | Aucun modèle de ce nom dans cette langue. |
| 422 | `template_rejected` | Le modèle n’a pas d’en-tête Document, ou son document vient déjà d’un champ de la fiche, réglé dans la console. |
