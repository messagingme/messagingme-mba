---
description: The Assign to a group/agent block of a WhatsApp scenario: stop the journey and hand the conversation to a team member, to a group or to the shared pool.
slug: assign-to-an-agent-block
traduit_de: 42285a
---
# The Assign to a group/agent block

Stops the journey and hands the conversation to your team, in "To handle": to a chosen member, to a group, or to
the shared pool.

**1. Choose who.** Click the block, then choose in "Assign to": a group, a team member, or "no one in particular
(shared pool)".

- Only active members are offered. A member removed since then receives nothing: the screen warns you.
- A group applies its rule when the conversation arrives: an agent of the group gets it right away, or the group
  keeps it until a manager hands it out or a member takes it. A group deleted since then is flagged, like a removed
  member. Groups exist in the Business and Enterprise plans.
- "Shared pool" does not remove a person or a group already assigned to the conversation.
- Admins are notified by email when the conversation reaches them on a reply from the contact, never for a campaign,
  when a wait wakes up or after a "Go to".

**2. Connect nothing after it.** The block ends the journey: nothing you connect after it plays.

- The bottom dot, drawn on the canvas, does nothing.
- The blocks placed before it play first, then the conversation goes to the team.
- Alone at the start of a scenario, it prevents launching it as a campaign.
- It cannot follow the "Then, without waiting" output of a quick message: the scenario cannot be published.
