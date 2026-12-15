---
description: Meetings booked on Calendly reach the contact record and start your automations: a personal token, then your link in a button.
slug: connect-calendly
traduit_de: b1098b
---
# Connect Calendly

Meetings your contacts book on Calendly reach their contact record: booked or not, the date, the host. They start your
automations, to confirm, remind or follow up on WhatsApp.

**1. Create the token in Calendly.** In Calendly, open your profile menu, then Developer, Personal access tokens tab.
Click "Create personal access token", name it "Messaging Me", then "Next". Tick users:read, organizations:read,
webhooks:write and scheduled_events:read, then "Create". Calendly emails you a code; copy the token, it is shown only
once.

The token of an administrator of your Calendly organization covers all its members. Without an organization, create one
token per member.

**2. Connect Calendly.** In Tools > Integrations, expand Calendly, paste the token, then "Connect Calendly". The token is
tried before being kept, and is never shown again. Meetings from the last thirty days are read in the background.

Another member's token is pasted in the same place. A rejected token (revoked, or missing one of the four scopes) shows on
the card: paste a new one from the same account.

**3. Send your link in a button.** A meeting is matched to a contact only if your Calendly link reached them in a
Messaging Me link button: the one of a scenario quick message, or the one of a template. The link gets what identifies the
contact there. A link shared any other way is counted on the card, without being matched.

**4. Start your automations.** In Automations, choose "a Calendly meeting is booked", "… is rescheduled" or "… is
canceled", then the scenario to start. It begins with a template, as the 24-hour window may be closed. For a reminder the
day before, add an automation "a delay before or after a stored date" on "Date du RDV (Calendly)".

To follow up with whoever has not booked after an invitation, choose "no Calendly meeting after an invitation": the
scenario and the block that send your link, the delay, then the follow-up scenario, which begins with a template. The
Calendly card then says what each follow-up decided.

**Good to know.** The record holds "RDV pris (Calendly)", the date, the date in words ("lundi 7 décembre à 14 h"), the
host, the meeting type and its identifier, to use in your templates and scenarios. A reschedule changes the date without
going back to "Non"; a cancellation sets "Non" again. "Read the history again" reads an account up to one year back.
Disconnecting stops the new meetings of that account; records keep what they received. The Meta Business Agent's buttons
do not carry the mark: a meeting booked through one of them is not matched.
