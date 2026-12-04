---
description: Groups in the Inbox: the team members who handle one topic, and a rule that hands each WhatsApp conversation to the right agent.
slug: share-out-conversations-in-groups
traduit_de: 989c51
---
# Share out conversations in groups

A group gathers the team members who handle the same topic, and decides who takes care of each conversation.
Business and Enterprise plans.

**What it is for.** Without a group, a conversation goes to a person chosen by hand, or stays unassigned until someone
takes it. With a group, you send the conversation to the “Claims” group, and its rule hands it straight to the right
agent: at random by weight, each in turn, or nobody in particular, until a manager hands it over. You can also set what
each agent and each manager sees in the Inbox: only their own, those of their groups, or the whole company.

**1. Create the group.** Open the Account menu, top right, then “Account & team”. Under the list of accounts, in the
“Groups” card, type a name (for example “Claims”) and click “Create a group”. Only administrators create, edit and
delete groups, and two groups of the same workspace cannot share a name.

**2. Choose its members and its rule.** On the group's line, click “Edit”. Tick the members who belong to it, choose the
assignment rule, then click “Save”: nothing changes before that, and the card confirms “Group … saved”. “Cancel”
forgets your changes.

The three rules:
- **No assignment**: the conversation stays with the group. It shows under its name in the Inbox (“Group Claims”), its
  members reply to it, and a manager hands it to one of them.
- **At random, by weight**: the conversation goes straight to an agent of the group drawn at random. Each agent has a
  weight from 0 to 100 (100 to start with): a weight of 50 gets half as many as a weight of 100, and 0 gets none, which
  is useful for a newcomer or someone who is away.
- **Each in turn**: the conversation goes straight to the agent who has waited longest for theirs.

Only the **agents** of a group receive conversations automatically, and only once they have signed in at least once.
Its managers and administrators supervise it: they see its conversations and share them out by hand. That is why the
weight only shows next to agents, and only for the “at random” rule. A group with no agent able to receive keeps the
conversation.

**3. Send it conversations.** In the Inbox, the assignment menu of the open conversation offers the groups, then the
people. Choose a group: its rule applies at once, and the badge next to the customer's name says who follows it (the
first name of the chosen agent, or “Group Claims” when the group keeps it).

In a scenario, the “Assign to a group/agent” block does the same with nobody involved: a customer who picks “Report a
claim” goes to the “Claims” group.

In the Inbox's left menu, under “Assignment”, each group has its line with the number of conversations it keeps, under
“Unassigned” and before the team members.

**4. Set who reassigns, and what each person sees.** In Settings > General, the “Assignment and visibility” section
gathers the administrators' settings. Change what you need, then click “Save”.

Who can hand a conversation to someone else:
- “An agent can reassign a conversation assigned to them”, off to start with: on, they hand it to the members and
  groups of their groups, or to the whole team if they are in no group;
- “A manager can assign outside their groups”, on to start with: off, they only hand it to the members and groups of
  their groups, or to the whole team if they are in no group.

What each person sees in the Inbox:
- an agent sees **their own**, **their own and their groups'** (those a group of theirs keeps), **their own, their
  groups' and their group colleagues'**, or **the whole company**;
- a manager sees **their groups', assigned or not**, or **the whole company**;
- each has a box “And unassigned conversations”.

A conversation a member cannot see does not exist for them: not in their folders, not in their counters, not by its
address. Administrators see everything and assign everywhere. To start with, everyone sees the whole company,
unassigned included: nothing changes until you restrict it.

**Good to know.** Deleting a group (“Delete”, on its line) sends the conversations it kept back to unassigned; the
confirmation says how many. Removing someone from a group does not take away the conversations already assigned to
them. On the Pro plan, every member is an administrator: the Groups card shows closed, with the link to the plan. The
same actions work from Claude, connected to your workspace: list, create, edit or delete a group, hand it a
conversation, set these rules, and build a scenario whose “Assign” block targets a group.
