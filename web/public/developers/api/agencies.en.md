<!-- Markdown version of https://console.messagingme.app/developers/api/agencies, generated from the page (npm run doc:md). Français : https://console.messagingme.app/developers/api/agencies.md -->

# An agency’s clients

Are you an agency? A single key covers all your clients: it lists them, creates them, and works in each one’s workspace with every route of this API.

On this page

|   |   |
| --- | --- |
| GET | [/v1/clients](https://console.messagingme.app/developers/api/agencies.en.md#lister) : Lists an agency’s clients: plan, number, AI and credit line. Send a client’s id as X-Client-Id on any other route to work in its workspace. |
| POST | [/v1/clients](https://console.messagingme.app/developers/api/agencies.en.md#creer) : Creates a client’s workspace, on the Free plan, at no cost. |

<a id="cle"></a>

## Your key

In your agency’s workspace, create an API key and tick `clients:manage`, plus the scopes of the routes you will call for your clients. A key without this scope stays in your agency’s workspace.

> **Caution**
>
> This key opens every client: keep it on a server, never in a web page nor at a client’s.

<a id="chez-un-client"></a>

## Working for a client

Add the X-Client-Id header to any other route, with the client’s id. The call then runs in that client’s workspace: its contacts, its number, its plan, its log.

_Command_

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

- Without the header, the call runs in your agency’s workspace.
- The per-minute rate is your agency’s, all clients together. The daily quota (sends, records) is each client’s.
- The header only applies to this API. With Claude, every tool asks for the client: [MCP](https://console.messagingme.app/developers/mcp.en.md).

### Errors

| Status | Code | Cause |
| --- | --- | --- |
| 404 | `client_not_found` | No client of your agency has this id. |
| 403 | `missing_scope` | The key lacks clients:manage. |
| 403 | `tenant_locked` | The client’s workspace is suspended. |

<a id="lister"></a>

## GET /v1/clients

Lists an agency’s clients: plan, number, AI and credit line. Send a client’s id as X-Client-Id on any other route to work in its workspace.

Scope: `clients:manage`

_Command_

```
curl https://api.messagingme.app/v1/clients \
  -H "Authorization: Bearer mba_xxxxxxxxxxxxxxxx"
```

### 200 response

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

| Field | Meaning |
| --- | --- |
| `on_free_until_top_up` | Present, true, when your credit no longer pays their plan: they are on Free and get it back on your next top-up. |
| `keeps_until_month_end` | Present once you have lowered their plan: the former one (plan) is paid, they keep it until until. |
| `whatsapp_number` | null until a number is connected. state: connected, unlinked (by an administrator) or cut_by_meta. |
| `ai` | none: no AI. budget: given_eur and left_eur, in euros. unlimited: only your agency’s credit, once empty, stops it. |
| `credit_line` | null without a credit line. balance_eur: its balance. Once stopped, it runs until the until date. |

### Errors

| Status | Code | Cause |
| --- | --- | --- |
| 403 | `agency_required` | The key’s workspace is not an agency’s, or the call carries X-Client-Id. |

<a id="creer"></a>

## POST /v1/clients

Creates a client’s workspace, on the Free plan, at no cost.

Scope: `clients:manage`

_Command_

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

### 201 response

_JSON_

```
{
  "id": "d2a9f3c6-4b1e-4c7d-9e8a-5f6b7c8d9e01",
  "name": "Boutique Marie",
  "plan": "free"
}
```

- ai_mode: none (default), budget (with ai_budget_eur, in whole euros) or unlimited. Paid from your agency’s credit.
- The client’s number, paid plan and credit line are chosen in the console, where you read their price.
- Two identical calls create two clients: before retrying, read the list again.

### Errors

| Status | Code | Cause |
| --- | --- | --- |
| 409 | `client_limit_reached` | You already have every Free client you may have. |
| 409 | `agency_suspended` | Your agency’s account is suspended. |
| 403 | `agency_required` | The key’s workspace is not an agency’s. |
