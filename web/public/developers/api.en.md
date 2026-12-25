<!-- Markdown version of https://console.messagingme.app/developers/api, generated from the page (npm run doc:md). Français : https://console.messagingme.app/developers/api.md -->

# Messaging Me API

REST API: contacts, WhatsApp and RCS messages, sends, and every event pushed to your server through a signed webhook.

<a id="api-ou-mcp"></a>

## API or MCP?

| In short | API | MCP |
| --- | --- | --- |
| Who acts | Your code, on each event of your application | An assistant (Claude, ChatGPT…), when you ask it |
| What you connect | An API key, in your server | The Claude Code plugin, or the MCP server endpoint |
| For | Sending on each order, sign-up or appointment, and receiving every message through a signed webhook | Setting the workspace up, tuning the AI agent, replying, preparing a campaign, reading your figures, in conversation |
| Start | [API quickstart](https://console.messagingme.app/developers/api/quickstart.en.md) | [MCP server](https://console.messagingme.app/developers/mcp.en.md) |

The two work together: Claude sets the workspace up and creates your application’s key, your code sends and receives.

<a id="authentification"></a>

## Your key

Every call carries an API key in the Authorization header:

_Header_

```
Authorization: Bearer mba_xxxxxxxxxxxxxxxx
```

- A workspace administrator creates it in the console, Developers > API keys, whatever the plan, or asks Claude for it (`create_api_key`); a key created by Claude has limited scopes (no MCP, no webhooks, no contact deletion), which are granted in the console.
- Tick only the scopes your code needs. The key (mba_…) is shown only once: keep it server-side, in an environment variable.

> **Caution**
>
> Calls are real: there is no test workspace. A send really goes out on WhatsApp, and it may be charged: billed by Meta to your business, or debited from your credit line. To try things out, write to your own phone first.

<a id="adresse"></a>

### Base URL

_Base URL_

```
https://api.messagingme.app/v1
```

Scopes, rate limit and errors: [Authentication, limits and errors](https://console.messagingme.app/developers/api/reference.en.md).

<a id="premier-appel"></a>

## First call

Create a record, or update it if it exists. Nothing goes out on WhatsApp:

_Command_

```
curl -X POST https://api.messagingme.app/v1/contacts \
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

_200 response_

```
{
  "contactId": "5f0c1e2a-8b7d-4c3e-9a1f-2d6b7e8c9f01",
  "status": "created"
}
```

Details: [POST /v1/contacts](https://console.messagingme.app/developers/api/contacts.en.md#creer).

<a id="ensuite"></a>

## Next

- [Quickstart](https://console.messagingme.app/developers/api/quickstart.en.md): from the number to the first message sent, step by step.
- [The TypeScript SDK](https://console.messagingme.app/developers/api/sdk.en.md): typed calls and errors, webhook verification.
- [The concepts](https://console.messagingme.app/developers/api/concepts.en.md): identifying a person, consent and STOP, the 24-hour window, idempotency.
- [The errors](https://console.messagingme.app/developers/api/errors.en.md): every code, and what to do.

<a id="openapi"></a>

## Use the contract in your tool

The OpenAPI 3.1 contract of the API, served by the API itself and therefore always equal to the code in production: every route, its scope, its body, its response, its errors, and the outgoing webhook events.

_Contract_

```
https://api.messagingme.app/openapi.json
```

Import this address, or the file, into Postman, Bruno or Insomnia: each one turns it into a collection of requests, ready to try. Add the Authorization header with your key there.

[Open the contract](https://api.messagingme.app/openapi.json)

In TypeScript, the client generated from this contract: [TypeScript SDK](https://console.messagingme.app/developers/api/sdk.en.md).

<a id="endpoints"></a>

## All endpoints

### Contacts

|   |   |   |
| --- | --- | --- |
| POST | [/v1/contacts](https://console.messagingme.app/developers/api/contacts.en.md#creer) : Creates or updates a record. | `contacts:write` |
| POST | [/v1/contacts/batch](https://console.messagingme.app/developers/api/contacts.en.md#lot) : Creates or updates up to 50 records in one call. | `contacts:write` |
| GET | [/v1/contacts/{contactId}](https://console.messagingme.app/developers/api/contacts.en.md#lire) : Reads a record. | `contacts:read` |
| POST | [/v1/contacts/search](https://console.messagingme.app/developers/api/contacts.en.md#rechercher) : Finds a record by phone, BSUID or external id. | `contacts:read` |
| DELETE | [/v1/contacts/{contactId}](https://console.messagingme.app/developers/api/contacts.en.md#effacer) : Erases a record for good (GDPR), within the plan’s daily limit. | `contacts:admin` |
| GET | [/v1/fields](https://console.messagingme.app/developers/api/contacts.en.md#champs) : Lists the custom fields: the keys to use in fields. | `contacts:read` |
| POST | [/v1/fields](https://console.messagingme.app/developers/api/contacts.en.md#creer-champ) : Creates a custom field; its key comes from the label. | `contacts:admin` |
| PATCH | [/v1/contacts/{contactId}](https://console.messagingme.app/developers/api/contacts.en.md#modifier) : Updates a record’s fields, tags, consent or external id. | `contacts:write` |

### Messages

|   |   |   |
| --- | --- | --- |
| POST | [/v1/messages](https://console.messagingme.app/developers/api/messages.en.md#message-meta) : Sends a message in Meta’s format: image, document, location, buttons, list, link button. | `sends:create` |
| POST | [/v1/messages/whatsapp](https://console.messagingme.app/developers/api/messages.en.md#message-whatsapp) : Sends a WhatsApp text right away to an existing record. | `sends:create` |
| POST | [/v1/messages/rcs](https://console.messagingme.app/developers/api/messages.en.md#message-rcs) : Sends an RCS text right away to an existing record. | `sends:create` |

### Conversations

|   |   |   |
| --- | --- | --- |
| GET | [/v1/conversations](https://console.messagingme.app/developers/api/conversations.en.md#lister) : Lists conversations, most recent first, page by page. | `conversations:read` |
| GET | [/v1/conversations/{conversationId}](https://console.messagingme.app/developers/api/conversations.en.md#lire) : Reads a conversation: the contact, who handles it, the 24-hour window. | `conversations:read` |
| GET | [/v1/conversations/{conversationId}/messages](https://console.messagingme.app/developers/api/conversations.en.md#messages) : A conversation’s messages, most recent first, page by page. | `conversations:read` |
| GET | [/v1/messages/{messageId}](https://console.messagingme.app/developers/api/conversations.en.md#message) : Reads a message by its ID. | `conversations:read` |
| GET | [/v1/messages/{messageId}/media](https://console.messagingme.app/developers/api/conversations.en.md#media) : Downloads the file of a received message. | `conversations:read` |

### Sends

|   |   |   |
| --- | --- | --- |
| POST | [/v1/sends](https://console.messagingme.app/developers/api/sends.en.md#envoi) : Starts an asynchronous, idempotent send to 1 to 50 recipients. | `sends:create` |
| GET | [/v1/sends/{sendId}](https://console.messagingme.app/developers/api/sends.en.md#suivi) : Reads the state and results of a send. | `sends:create` |
| GET | [/v1/message-budget](https://console.messagingme.app/developers/api/sends.en.md#budget) : Reads the monthly WhatsApp message budget (excluding VAT) and what this month has used. | `sends:create` |
| PATCH | [/v1/message-budget](https://console.messagingme.app/developers/api/sends.en.md#budget-reglage) : Sets a first monthly WhatsApp message budget, or lowers it; only an administrator raises or removes it. | `sends:create` |

### Templates

|   |   |   |
| --- | --- | --- |
| POST | [/v1/templates](https://console.messagingme.app/developers/api/templates.en.md#creer) : Creates a template in Meta’s format and submits it for review. | `templates:write` |
| GET | [/v1/templates/{name}](https://console.messagingme.app/developers/api/templates.en.md#statut) : Reads a template’s status at Meta, language by language. | `templates:write` |
| PATCH | [/v1/templates/{name}](https://console.messagingme.app/developers/api/templates.en.md#marque) : Marks or unmarks a template as "one document per recipient", without sending anything to Meta. | `templates:write` |

### Scenarios

|   |   |   |
| --- | --- | --- |
| POST | [/v1/scenarios](https://console.messagingme.app/developers/api/scenarios.en.md#creer) : Creates a scenario from a recipe and publishes it at once. | `scenarios:write` |
| GET | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.en.md#lire) : Reads a scenario as a recipe, with the fingerprint that guards its replacement. | `scenarios:write` |
| PUT | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.en.md#remplacer) : Replaces a scenario created through the API and publishes it at once. | `scenarios:write` |
| DELETE | [/v1/scenarios/{scenarioId}](https://console.messagingme.app/developers/api/scenarios.en.md#supprimer) : Deletes a scenario created through the API, if nothing uses it any more. | `scenarios:write` |

### Outgoing webhooks

|   |   |   |
| --- | --- | --- |
| GET | [/v1/webhooks](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#lister) : Lists the endpoints, the plan limit and the available types. | `webhooks:write` |
| POST | [/v1/webhooks](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#creer) : Registers an endpoint and returns its secret, only once. | `webhooks:write` |
| GET | [/v1/webhooks/{webhookId}](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#lire) : Reads an endpoint and the state of its deliveries. | `webhooks:write` |
| PATCH | [/v1/webhooks/{webhookId}](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#modifier) : Changes the types, the description, or pauses the endpoint. | `webhooks:write` |
| POST | [/v1/webhooks/{webhookId}/rotate-secret](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#rotation) : Rotates the secret; the old one still signs for 24 h. | `webhooks:write` |
| DELETE | [/v1/webhooks/{webhookId}](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#supprimer) : Deletes an endpoint. | `webhooks:write` |
| POST | [/v1/webhooks/{webhookId}/test](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#essai) : Sends a signed test event and returns the app’s answer. | `webhooks:write` |
| GET | [/v1/webhooks/{webhookId}/deliveries](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#journal) : Reads an endpoint’s log, most recent first. | `webhooks:write` |
| POST | [/v1/webhooks/deliveries/{deliveryId}/replay](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#rejeu) : Replays a finished delivery, with the same body. | `webhooks:write` |
| POST | [/v1/webhooks/{webhookId}/replay-failures](https://console.messagingme.app/developers/api/webhook-endpoints.en.md#rejeu-echecs) : Replays the failed deliveries since a date. | `webhooks:write` |

### Catalogs

|   |   |   |
| --- | --- | --- |
| GET | [/v1/templates](https://console.messagingme.app/developers/api/catalogs.en.md#templates) : Lists the approved, sendable WhatsApp templates. | `sends:create` |
| GET | [/v1/scenarios](https://console.messagingme.app/developers/api/catalogs.en.md#scenarios) : Lists the published scenarios and their opening message. | `sends:create` |
| GET | [/v1/rcs-messages](https://console.messagingme.app/developers/api/catalogs.en.md#messages-rcs) : Lists the RCS messages of the library. | `sends:create` |

### Agencies

|   |   |   |
| --- | --- | --- |
| GET | [/v1/clients](https://console.messagingme.app/developers/api/agencies.en.md#lister) : Lists an agency’s clients: plan, number, AI and credit line. Send a client’s id as X-Client-Id on any other route to work in its workspace. | `clients:manage` |
| POST | [/v1/clients](https://console.messagingme.app/developers/api/agencies.en.md#creer) : Creates a client’s workspace, on the Free plan, at no cost. | `clients:manage` |
