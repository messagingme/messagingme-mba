---
description: The Condition block of a WhatsApp scenario: the conditions, their types, the groups and their outputs, and the traps of empty values.
slug: condition-block
traduit_de: e6e4fe
---
# The Condition block

Routes the contact according to their state: their tags, their fields, their consent, the day or the time.

**1. Add a condition.** Click the block, then "Add a condition" and choose its type: field, latest analysis (when it is
offered), tag, day of week, business hours, time of day, contact info or consent.

- A text or number field, or a language, left empty holds nothing back: the condition is always true. A tag, days or
  countries left empty hold nobody: it is always false.
- "is exactly" respects upper case, "contains" does not. A tag is compared letter for letter, upper case included.
- An empty number field is never compared: neither greater, nor smaller, nor equal.
- Day, time and business hours follow your workspace's time zone.

**2. Combine several conditions.** From two conditions on, choose: "all conditions are true" or "at least one condition
is true".

**3. Read the System fields.** In the list of fields, under "System": the last message received, the detected
language, the country of the dialling code and the conversation status.

- The country comes from the contact's number: without a number, no country holds them. French overseas departments
  have their own dialling code, to tick in addition to France.
- A language never detected counts as empty.
- "Last message received" is the date of their last message, reactions excluded.
- "Conversation status" compares with the Inbox folders: To handle, Pending, Done, Urgent, Flagged, Archived. A
  conversation can carry several: "is" means it carries that status.

**4. Add groups.** "Add a group" creates another branch, with its name and its conditions.

- 10 groups at most.
- The contact follows the first true group, from top to bottom; if none is true, they go to "Otherwise".
- Moving a group up or down changes the order without unhooking the arrows. Removing a group removes its arrow.

**5. Connect each output.** One output per group, with its name, then "Otherwise".

- An output connected to nothing stops the journey, without any warning.
- A contact whose record cannot be read goes to "Otherwise".

## The conversation status: what it can do

**Leave ongoing conversations out of a campaign.** This is its main use: a campaign with a scenario starts with a
condition "Conversation status is not Pending", and "is not To handle". The contacts your team is talking to receive
nothing.

**When it is read.** At the start of a scenario launched by a campaign, from the Inbox or by a link: the status the
conversation had just before the launch. After a wait or a reply from the customer: the status at that moment.

**What it cannot do.**
- "Pending" and "To handle" only help at the start of a scenario launched on purpose (campaign, Inbox, link). An
  automation, or a journey from your store or from HubSpot, does not act on a conversation your team is holding: it stops
  before reading the condition. So this criterion cannot chase a "Pending" customer on its own.
- In a scenario started by a customer's message, "Done" and "Pending" have already been cleared by that message, and an
  archived conversation has already left the archive.
- "Done", "Urgent", "Flagged" and "Archived" can be read in every scenario.

**Good to know.** A campaign with a scenario takes over each recipient's conversation before applying the condition. A
"Pending" conversation that the condition sets aside receives nothing, but it loses its status. A contact with no
conversation carries no status: "is" is always false for them, "is not" always true.
