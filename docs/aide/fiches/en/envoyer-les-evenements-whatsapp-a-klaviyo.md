---
description: Your WhatsApp events in Klaviyo: replies, reads, clicks and analyses land on your contacts' profiles, for your flows.
slug: send-whatsapp-events-to-klaviyo
traduit_de: b997d5
---
# Send WhatsApp events to Klaviyo

What happens on WhatsApp reaches Klaviyo: a reply, a message read, a link clicked, an unsubscribe, a conversation
analyzed. Each event is added to the activity of the contact's profile, and your Klaviyo flows and segments use it.

**1. Connect Klaviyo with the Events access.** The private key needs Events full access (Full Access), on top of
Segments and Profiles read access. It connects as for segments, in Tools > Integrations > Klaviyo. If your connected key
lacks this access, create a new one in Klaviyo, then "Replace the key" on the card.

**2. Turn sending on.** On the Klaviyo card, tick "Send WhatsApp events to Klaviyo". Also tick "Attach the summary of
each analyzed conversation" to find the summary in Klaviyo: it contains your customers' words.

**3. Use them in Klaviyo.** Events arrive under their name: em_replied for a reply, em_message_read for a message read,
em_link_clicked for a click. Each carries its details: the button tapped, the link, the intent and satisfaction of an
analyzed conversation. A flow can start on one of them, for example to stop an email reminder once the customer has
replied on WhatsApp.

**Good to know.** Only contacts Klaviyo already knows receive their events: those of your followed segments. No profile
is created in Klaviyo. The card counts the events sent, and the signals from contacts with no linked Klaviyo profile:
following a segment that contains these contacts can link them. A rejected key stops sending and the card says so; your
segments are not affected.
