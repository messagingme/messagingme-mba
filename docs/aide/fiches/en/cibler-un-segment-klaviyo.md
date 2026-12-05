---
description: Your Klaviyo segments become WhatsApp audiences: a private read key, the segments to follow, then the Klaviyo section of your filters.
slug: target-a-klaviyo-segment
traduit_de: 875be5
---
# Target a Klaviyo segment

Your Klaviyo segments become WhatsApp audiences: their profiles join your contacts, and you target them in your
campaigns. Reading the segments writes nothing in Klaviyo.

**1. Create the private key in Klaviyo.** In Klaviyo, open Settings, then API keys, and click "Create Private API Key".
Give read access (Read Access) to Segments and Profiles, and Events full access (Full Access) to also send WhatsApp
events, then copy the key: it starts with pk_.

**2. Connect Klaviyo.** In Tools > Integrations, expand Klaviyo, paste the key, tick the attestation, then "Connect
Klaviyo". You confirm that the profiles of the segments you will follow agreed to receive your WhatsApp messages. The
key is tried with Klaviyo before it is kept, and is never shown again.

A refused key (revoked, or without both accesses) shows on the card: paste a new key in the same place, your segments
and their contacts are kept.

**3. Choose the segments.** The list of your Klaviyo segments appears a few moments after connecting. Tick the ones to
follow, 20 at most, then "Save the followed segments": they are read in the background. They are read again every day,
and "Sync now" reads them right away.

Each profile with a usable mobile number joins the contact with that number, or creates one, consenting on the strength
of your attestation and tagged "Klaviyo".

**4. Target.** In the mini-CRM, open the filters, expand the Klaviyo section and click "Target" on a segment that has
been read. Target several, then choose "all of them" or "any of them". A campaign's audience has the same section, in
its contact list.

"Copy as a Messaging Me tag" adds a tag to the segment's contacts, once: it does not follow Klaviyo afterwards. From
Claude, ask for example for a campaign for the "Abandoned carts" segment: it targets it, and shows you the audience
before sending.

**Good to know.** A contact deleted from your workspace is never recreated, nor a number that replied STOP. Beyond your
plan's contact limit, the extra profiles are counted on the card, never added. A segment not read yet, no longer
followed or deleted in Klaviyo cannot be targeted: the refusal names it. Disconnecting erases the key and the followed
segments; the contacts already created stay.
