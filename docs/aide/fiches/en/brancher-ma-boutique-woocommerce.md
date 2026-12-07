---
description: Connect a WooCommerce store to WhatsApp from the console: the confirmation of the paid order, then the shipping notice.
slug: connect-my-woocommerce-store
traduit_de: 99c9cb
bouton_console: Connect WooCommerce in the console
---
# Connect my WooCommerce store

Your WooCommerce customers receive a WhatsApp message when their **order is paid**, then when it moves to
**"Completed"**. Nothing to install on your site, no key to copy.

**1. Type the store address.** In Tools > Integrations, expand WooCommerce, type the address of your site, the one your
customers visit, then "Connect the store".

If WordPress is installed in a folder, the address includes it (https://mystore.com/shop). A refusal says what to fix:
permalinks set to "Plain" (pick another setting in Settings > Permalinks), WooCommerce deactivated, or the WordPress
API closed to visitors by a security plugin.

**2. Approve in WordPress.** The "Approve" screen of your WordPress opens: logged in as an administrator, check that it
names your Messaging Me workspace, then click "Approve". The card then shows the store, its connection date and "The
store's orders reach Messaging Me."

The link is valid for 30 minutes. A security email goes to your store's address.

**3. Confirm your customers' consent.** In Scenario > Automation > WooCommerce, tick the box: you confirm that your
customers agreed to receive your WhatsApp messages. Your two standard messages then go to Meta for review, usually in a
few minutes.

**4. Turn your messages on.** One line per message, "Order paid" and "Order shipped": turn each on once Meta has
approved it. Its text and the rest of its scenario are set by clicking its line.

"Order paid" goes out for an order "Processing" or "Completed"; an order "On hold", paid by bank transfer, is not paid
yet. "Order shipped" goes out when the order moves to "Completed".

**Good to know.** An order paid before the connection sends nothing, nor does a payment or a move to "Completed" older
than 6 hours (after an outage, for example). Each message goes out once per order, even if WooCommerce sends it several
times. Every 15 minutes, Messaging Me reads the store's orders again to catch up on anything missed. "Disconnect", in
Tools > Integrations > WooCommerce, stops the messages; your contacts and their orders stay. Then delete the key the card
names in WooCommerce > Settings > Advanced > REST API.
