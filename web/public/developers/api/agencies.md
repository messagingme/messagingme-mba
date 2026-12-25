<!-- Version Markdown de https://console.messagingme.app/developers/api/agencies, générée depuis la page (npm run doc:md). English: https://console.messagingme.app/developers/api/agencies.en.md -->

# Les clients d’une agence

Vous êtes une agence ? Une seule clé suffit pour tous vos clients : elle les liste, en crée, et travaille chez chacun d’eux avec toutes les routes de cette API.

Sur cette page

|   |   |
| --- | --- |
| GET | [/v1/clients](https://console.messagingme.app/developers/api/agencies.md#lister) : Liste les clients d’une agence : formule, numéro, IA et ligne de crédit. L’id d’un client, envoyé en X-Client-Id sur toute autre route, fait travailler dans son espace. |
| POST | [/v1/clients](https://console.messagingme.app/developers/api/agencies.md#creer) : Crée l’espace d’un client, en Free, sans rien coûter. |

<a id="cle"></a>

## Votre clé

Dans l’espace de votre agence, créez une clé d’API et cochez `clients:manage`, avec les droits des routes que vous appellerez chez vos clients. Une clé sans ce droit reste dans l’espace de votre agence.

> **Attention**
>
> Cette clé ouvre tous vos clients : gardez-la sur un serveur, jamais dans une page web ni chez un client.

<a id="chez-un-client"></a>

## Travailler chez un client

Ajoutez l’en-tête X-Client-Id à n’importe quelle autre route, avec l’id du client. L’appel se fait alors dans son espace : ses contacts, son numéro, son offre, son journal.

_Commande_

```
curl -X POST https://api.messagingme.app/v1/contacts \
  -H "X-Client-Id: d2a9f3c6-4b1e-4c7d-9e8a-5f6b7c8d9e01" \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
  "phone": "+33612345678",
  "externalId": "crm-7781",
  "name": "Camille Roy",
  "fields": {
    "ville": "Lyon"
  },
  "tags": [
    "prospect"
  ],
  "consent": "opted_in",
  "consentSource": "formulaire-site"
}'
```

- Sans l’en-tête, l’appel se fait dans l’espace de votre agence.
- Le débit par minute est celui de votre agence, tous clients confondus. Le quota du jour (envois, fiches) est celui de chaque client.
- L’en-tête ne vaut que pour cette API. Avec Claude, chaque outil demande le client : [MCP](https://console.messagingme.app/developers/mcp.md).

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 404 | `client_not_found` | Aucun client de votre agence n’a cet id. |
| 403 | `missing_scope` | La clé n’a pas clients:manage. |
| 403 | `tenant_locked` | L’espace du client est suspendu. |

<a id="lister"></a>

## GET /v1/clients

Liste les clients d’une agence : formule, numéro, IA et ligne de crédit. L’id d’un client, envoyé en X-Client-Id sur toute autre route, fait travailler dans son espace.

Droit : `clients:manage`

_Commande_

```
curl https://api.messagingme.app/v1/clients \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx"
```

### Réponse 200

_JSON_

```
{
  "clients": [
    {
      "id": "d2a9f3c6-4b1e-4c7d-9e8a-5f6b7c8d9e01",
      "name": "Boutique Marie",
      "workspace_code": "k7m2p3",
      "plan": "solo",
      "users": 1,
      "whatsapp_number": {
        "number": "+33612345678",
        "state": "connected"
      },
      "ai": {
        "mode": "budget",
        "cost_this_month_eur": 2.4,
        "given_eur": 10,
        "left_eur": 7.6
      },
      "credit_line": null
    }
  ]
}
```

| Champ | Sens |
| --- | --- |
| `on_free_until_top_up` | Présent, à true, quand votre crédit ne paie plus sa formule : il est en Free et la retrouve à votre prochaine recharge. |
| `keeps_until_month_end` | Présent quand vous avez baissé sa formule : l’ancienne (plan) est payée, il la garde jusqu’à until. |
| `whatsapp_number` | null tant qu’aucun numéro n’est connecté. state : connected, unlinked (délié par un administrateur) ou cut_by_meta (coupé par Meta). |
| `ai` | none : pas d’IA. budget : given_eur et left_eur, en euros. unlimited : seul le crédit de votre agence, vide, l’arrête. |
| `credit_line` | null sans ligne de crédit. balance_eur : son solde. Arrêtée (stopped), elle marche jusqu’à until. |

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 403 | `agency_required` | L’espace de la clé n’est pas celui d’une agence, ou l’appel porte X-Client-Id. |

<a id="creer"></a>

## POST /v1/clients

Crée l’espace d’un client, en Free, sans rien coûter.

Droit : `clients:manage`

_Commande_

```
curl -X POST https://api.messagingme.app/v1/clients \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
  "name": "Boutique Marie",
  "ai_mode": "budget",
  "ai_budget_eur": 10
}'
```

### Réponse 201

_JSON_

```
{
  "id": "d2a9f3c6-4b1e-4c7d-9e8a-5f6b7c8d9e01",
  "name": "Boutique Marie",
  "plan": "free"
}
```

- ai_mode : none (par défaut), budget (avec ai_budget_eur, en euros entiers) ou unlimited. Payé par le crédit de votre agence.
- Le numéro du client, sa formule payante et sa ligne de crédit se choisissent dans la console, où vous lisez leur prix.
- Deux appels identiques créent deux clients : avant de réessayer, relisez la liste.

### Erreurs

| Statut | Code | Cause |
| --- | --- | --- |
| 409 | `client_limit_reached` | Vous avez déjà tous les clients en Free que vous pouvez avoir. |
| 409 | `agency_suspended` | Le compte de votre agence est suspendu. |
| 403 | `agency_required` | L’espace de la clé n’est pas celui d’une agence. |
