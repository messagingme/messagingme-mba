---
description: A Klaviyo flow sends a WhatsApp template or starts a scenario through its Webhook action: the console gives you the address, the key and the body to paste.
slug: send-whatsapp-from-a-klaviyo-flow
traduit_de: 706744
---
# Send a WhatsApp message from a Klaviyo flow

An abandoned cart, an order, a profile joining a segment: your Klaviyo flow sends a WhatsApp template, or starts a
scenario, to the profile going through it. Nothing to install: the flow's Webhook action calls Messaging Me.

**1. Choose what goes out.** Open Tools > Integrations > Klaviyo, then "Klaviyo automation" (once Klaviyo is connected,
also in Scenario > Automation). Choose an approved template, or a published scenario that starts with a WhatsApp template. For a Marketing template, tick "Marketing send": you then confirm that these people agreed
to receive your marketing messages on WhatsApp.

Without this box, a Marketing template is refused. A contact who replied STOP receives nothing, even with it.

**2. Link the variables.** For each template variable, choose where its value comes from: the profile's first name,
last name, email or phone number, event data (for example extra.checkout_url for the cart link), or a fixed text. The
"If empty" field gives the fallback value.

Event data can be read in the flow activity, in Klaviyo. With no value and no fallback, the message is not sent. A
scenario takes its values from the contact record: only a template sent on its own receives the event data.

**3. Create the key.** "Create the Klaviyo key" creates an API key limited to sending (templates, messages and
scenarios), with no access to read your contacts, once for all your flows. Copy its value right away: it is not shown
again.

If you lose it, create a new one in the same place; the old one stays valid until you revoke it in Developers > API
keys. Revoke it too if it gets out of Klaviyo.

**4. Paste into Klaviyo.** In Klaviyo, open Flows then your flow and drag the "Webhook" action. Paste the address into
"Destination URL", add two headers with "+ Add Headers" (Key: Content-Type, Value: application/json; then Key:
Authorization, Value: the copied value), paste the body into "Body", then "Save".

Without the Content-Type header, Klaviyo does not send the body as JSON, and every call is refused.

Klaviyo requires two-step authentication, and a Manager, Admin or Owner role, to add a webhook.

**Good to know.** A profile without a phone number receives nothing: add the "Phone Number is set" filter to the flow.
The same contact does not get the same message twice within 24 hours: Klaviyo then shows a failure (422) in the webhook
activity, on purpose. A setting changed in the console gives a new body, which goes out right away. A double quote in a value (a first name, a
product name) stops that message from going out. The sends appear in Campaigns; beyond your plan's send limit, Klaviyo
retries for 24 hours.
