---
name: woocommerce
description: Connects the user's WooCommerce store to Messaging Me so that customers receive a WhatsApp message when an order is paid and when it moves to Completed - the merchant approves the connection on their own WordPress screen, no plugin to install and no key to copy, then attests the consent of their customers and turns each message on. Use when the user wants to connect WooCommerce or a WordPress shop, send WooCommerce order confirmations or completed order messages on WhatsApp, catch up past WooCommerce orders into their contacts, target customers by what they bought, know what WhatsApp brought in on their store, or check or cut the WooCommerce connection.
allowed-tools: mcp__plugin_messagingme_messagingme__get_woocommerce_state, mcp__plugin_messagingme_messagingme__get_setup_state, mcp__plugin_messagingme_messagingme__list_templates, mcp__plugin_messagingme_messagingme__get_template_status
---

# Connect a WooCommerce store

Speak the user's language. The merchant types no command and copies no key: they open one link while logged in to
their WordPress admin, and click Approve. A link exists for the user only once you write it, in full, as plain text on
its own line.

## Tell the way first

Before the first call, tell the user in a few short lines what is coming:

- it takes two minutes and needs nothing to install on their site;
- they make one gesture: open a link while logged in as a WordPress administrator, and click Approve on the screen
  that names their Messaging Me workspace;
- two WhatsApp messages follow: one when an order is paid, one when it moves to Completed. They are sent to Meta for
  approval, and turned on only once the merchant has confirmed that their customers agreed to receive them.

## Before anything

- Call `get_woocommerce_state`. If a store is connected, say which one and go straight to The messages, below.
- The workspace needs its WhatsApp number connected through the official API (`get_setup_state`, `numero.filiere`
  `api`). On a number linked by QR code, order messages cannot go out (WhatsApp does not let a linked device write first
  to a customer): say it, and offer to connect the same number through Meta while keeping the WhatsApp Business app.
- A workspace has one store platform: a workspace with a Shopify store refuses WooCommerce. Use another workspace.

## Connect

1. Ask for the address of their site (the one customers visit; with its folder if WordPress lives in one).
2. Call `connect_woocommerce` with `store_url`. It checks the site first; a refusal says what to fix (permalinks set to
   « Plain », WooCommerce not active, the REST API closed to visitors by a security plugin).
3. Give the approval link it returns (approval_link) on its own line, and say: open it while logged in to WordPress as an administrator, check that
   the screen names your Messaging Me workspace, then click Approve. It expires after 30 minutes.
4. When they say it is done, call `get_woocommerce_state` until the store is connected (a few seconds) and its webhooks
   are active (webhooks_ok). A failure of the pending request says why it failed: tell it, and start again from step 2.

## The messages

- Ask the merchant, in your own words, whether the customers of their store agreed to receive their WhatsApp messages,
  offers included. Only on their own yes, call `set_woocommerce_automation` with `customers_consent_attested` true (any
  automation): it records who and when, and sends the two standard messages to Meta for approval. Never answer for
  them.
- Show the two messages (`get_woocommerce_state`: each automation, its template and its status at Meta). Utility templates are
  usually approved within minutes.
- Turn each one on when they want it: `set_woocommerce_automation` with `automation` (`order_paid` or
  `order_completed`) and `active` true. An order paid before the connection sends nothing, nor a payment or a completion
  more than 6 hours old (after an outage, for example).
- The text of a message and what follows it are changed in the console: Scenario > Automation > WooCommerce.

## Catch up past orders, target, measure

- Past orders do not reach the contact records by themselves. Offer the catch-up: `preview_woocommerce_order_history`
  counts, writing nothing, the paid orders of the last 60 days (24 months on Pro and above), the records it would join and
  the buyer records it would create within the places of the plan. Say the counts, and say it plainly when
  `fills_free_places` is true. On the user's yes, `import_woocommerce_order_history` starts it in the background (with
  `customers_consent_attested` true only if the merchant has just confirmed the consent themself); it sends no message.
  `get_woocommerce_order_history` follows it.
- Then `find_contacts` targets by orders, amount spent, last order and products bought, for a campaign
  (`prepare_campaign`).
- `get_revenue_stats` says what the WhatsApp sends brought in: an order paid within 5 days of a send goes to it, and an
  order that came through the link of a template is proven. `get_shopify_purchases` reads the orders of one contact, for
  a WooCommerce store too.

## Check or cut

- `get_woocommerce_state` tells the state, the webhooks and what happened to the orders of the last 7 days (sent, too old,
  without a phone...).
- `disconnect_woocommerce` cuts the store: the messages stop, contacts and orders stay. Give the name of the key it
  returns (key_to_revoke): the merchant deletes that REST key in WooCommerce > Settings > Advanced > REST API (WooCommerce adds the date to its name).
