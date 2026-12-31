---
description: Team performance, in the Performance Lab: how many WhatsApp conversations each person receives, how fast they reply and how fast they close.
slug: track-your-team-performance
traduit_de: 944fdb
---
# Track your team’s performance

The “Team performance” screen shows how each person handles the conversations assigned to them: how many they receive, how
fast they reply, how fast they close. It is for administrators only.

**1. Open the screen and choose the period.** Open the Performance Lab tab, then Quantitative > Team performance. The bar
at the top sets the period, thirty days to start with. The two lines under the title say how times are counted, and since
when.

Times are counted in your workspace’s opening hours, set in Settings > General: a request received on Friday evening and
answered on Monday morning did not wait all weekend. Without opening hours, times are raw, nights and weekends included.

**2. Read the three figures at the top.** “Assigned”: the conversations handed over during the period. “First reply”: the
time before the first answer. “Closing time”: the time until “Done” or archiving. Both times are shown as an average and a
median.

- The clock starts when the customer is waiting for that person: on assignment if they have already written, otherwise at
  their next message. It never runs while a bot is answering.
- The first reply is the first message the assigned person writes themselves. A colleague’s reply does not count for them.
- Closing counts for the person who has the conversation at that moment, even if a colleague clicked “Done”.
- The median splits the requests into two equal halves. When the average is much higher, a few very long requests are
  pulling it up.

**3. Deduct “Pending” time or not.** The “Deduct “Pending” time” box is ticked to start with: the time spent waiting for the
customer, in that status, is taken out of the closing time. Untick it to see the total time, waiting included. Only the
closing time changes.

This time is only known since the “Pending” status arrived in the Inbox. Over an earlier period, the box changes nothing.

**4. See what becomes of the requests.** A request is a conversation that a bot handed over to your team, or that the
customer resumed while your team held it. The card says how many there were, and how they ended.

- “Returning”: the customer resumed a conversation that already belonged to this person.
- “Closed”: closed after a reply from the person. Only these count in the closing time.
- “Closed without a reply”: closed although they had not written. They are counted apart.
- “Ended without closing”: the conversation changed hands (reassigned, released, passed to a group or handed back to a bot).
- “In progress”: not closed yet.
- “Right now, any date” does not follow the period: it is the current workload, with “Pending” conversations counted apart.

**5. Compare people.** The “By person” table gives each person a line, with their average times. To see a single person in
the cards at the top, choose them in the “Person” list.

“Not available” means that nothing has been measured yet, for example for someone who has not answered any request. A person
whose account was deleted appears as “Former teammate”.

## What the screen does not count

- **Replies written outside the console.** A message sent from the WhatsApp Business app, or a reply by email, counts for
  nobody: the request looks unanswered.
- **Conversations a person starts themselves.** Nobody was waiting: they are in “Assigned”, not in the times.
- **Conversations held by a group or by nobody.** As long as no person is assigned, no clock runs.
- **Anything from before the measurement.** The screen shows the start date.

So “Assigned” and “Requests” do not add up: the first counts every assignment, even when the customer is not waiting for
anything.

**Good to know.** The screen next to it, Quantitative > Performance, measures your team as a whole: the reply goes to
whoever answered first, assigned or not. The two screens can therefore give different times. Claude, connected to your
workspace, reads the same figures: ask it “how is my team handling its assigned conversations this month?”.
