---
slug: integrate-whatsapp-with-hubspot
traduit_de: 5f8a31
description: WhatsApp in HubSpot: every analyzed conversation becomes an action, your lists become campaigns, you reply without leaving HubSpot.
---
# Integrate WhatsApp with HubSpot, without Sales Hub

The Messaging Me app fills your HubSpot on its own: every WhatsApp conversation comes back analyzed on the contact
record and becomes an action for your team, your campaigns start from your HubSpot lists, and you reply without leaving
HubSpot. Without Sales Hub, and without Data Hub for webhooks.

## What the app does

- **Every conversation becomes an action.** The intent, the sentiment and the suggested action land on the record, as
  properties your workflows can follow, with a task and one-click actions: create or attach the quote, call back,
  escalate to a human. No conversation is left without an answer from your team.
- **A task as soon as a customer asks for a human.** It reaches the contact owner within a minute, with the link to the
  conversation, and checks itself off when someone replies.
- **Your HubSpot lists become campaigns.** A WhatsApp campaign targets a HubSpot list directly: its contacts are
  imported and tagged, then the campaign goes out.
- **Reply from the contact record.** The Messaging Me card shows the WhatsApp conversation, and anyone in the portal
  replies there, each reply signed with their address. When the customer has not written for 24 hours, it offers your
  approved templates, already filled in from the record.
- **Conversations in the HubSpot Inbox.** A conversation waiting for an advisor arrives in a HubSpot inbox, assigned
  to whoever handles it. The advisor replies there, and closing the conversation hands it back to your AI agent.
- **A “Messaging Me” page in HubSpot.** It lists the conversations waiting for a person, urgent ones first: you reply
  there without looking for the contact record.
- **Your HubSpot workflows write on WhatsApp.** Three actions join your workflows: send a template, launch a scenario,
  or launch it from a deal, with the HubSpot fields you choose.
- **A deal stage launches a scenario.** When a deal reaches the chosen stage, its contact receives the scenario,
  without writing a workflow, and their record is created if they are new to Messaging Me.

## What you need in HubSpot

**No need for Sales Hub.** The card, the page, the tasks, the analysis and the lists work whatever your HubSpot plan.
**No need for Data Hub either** (formerly Operations Hub), the only HubSpot plan that gives workflows the webhook
action: the scenario a deal stage triggers listens to HubSpot through the app itself. Only the three workflow actions
need HubSpot workflows, which a Pro subscription brings: Marketing Hub Pro is enough. And the HubSpot Inbox needs
Sales Hub or Service Hub, Professional or Enterprise.

## Set it up

Everything is set in the console, on the HubSpot card of Tools > Integrations, reserved for administrators. Each
feature turns on and off with a switch.

**1. Connect HubSpot.** In Tools > Integrations, the HubSpot card offers “Connect HubSpot”, with or without a WhatsApp
number: you authorize the Messaging Me app on your portal, at HubSpot, in another tab.

A brand new workspace can therefore connect HubSpot before it has a number.

**2. Choose what you connect.** When you come back, the card asks what goes into HubSpot: the contact record and the
analysis of every conversation, the immediate task when a customer asks for a human, the creation of tasks, the
contact unreachable on WhatsApp, your lists as a campaign audience.

Without “Create tasks in HubSpot”, only the properties arrive, for your HubSpot workflows; this setting applies to the
whole portal. If the right to read your lists is missing, “Authorize access to HubSpot lists” asks the portal for it.

**Good to know.** The optional accesses (your lists, your advisors' calendars, your quotes) are ticked on HubSpot's
authorization screen. If their boxes are greyed out, with “This permission has been disabled for this app by an
administrator”, follow the message's “Go to admin settings” link, enable Messaging Me's accesses, save, then run the
authorization again from the console.

**3. Add the card to the contact record.** In HubSpot, open Settings, then Objects: choose Contacts, the “Record
customization” tab, then “Default view”. In the middle column, click the “+” of the first section, then “App cards”:
under “Messaging Me : conversation WhatsApp”, “Add card”, then “Save and exit”.

The card appears on every contact record: the WhatsApp conversation, who holds it, the time left in the 24-hour window,
and the analysis of the last conversation. To see it in the preview too (the panel that opens from a contact list),
open Settings, Integrations, Connected apps, then Messaging Me: the “Settings” tab, “App cards” section, lists the
record card and its “(aperçu)” preview version, and their “Manage locations” button places them without going through
the editor.

**4. Reply from HubSpot.** Turn on “Reply to customers from HubSpot”, off at first. Anyone in the portal then reads the
conversation in the card and replies, signed with their address, as long as the 24-hour window is open; “Hand back to
the bot” gives control back to the agent.

The card never writes to a contact who said STOP or to a blocked contact. A conversation held by a member can only be
answered by them, an admin or a manager, and each person sends at most 20 replies a minute.

The “Messaging Me” page in HubSpot (the Marketplace icon, then the app) lists the conversations waiting for a person:
urgent ones first, then the longest wait. “Open” shows the conversation so you can reply, as from the card. Anyone in
the portal sees the whole list, whatever their rights on contacts in HubSpot. If the number's sync is paused, the page
says so.

**5. Send templates from HubSpot.** Turn on “Send templates from HubSpot”, offered once replying is on. When the
customer has not written for 24 hours, the card offers your approved templates, with their variables already filled in
from the contact record: you check them, then “Send the template”.

A Marketing template only goes to a contact who has agreed; the other templates go to any contact who has not said
STOP and is not blocked. Meta charges for each template, and each person sends at most 5 a minute.

**6. Connect your HubSpot workflows.** Turn on “HubSpot workflows: send templates and launch scenarios”. Your contact
workflows gain “Send a WhatsApp template (Messaging Me)” and “Launch a Messaging Me scenario”, your deal workflows
“Launch a Messaging Me scenario (deal)”.

With the line off, the actions stay visible in HubSpot but do nothing: the workflow history says workflows are not
enabled. In the action, you choose the workspace, an approved Utility template or a scenario of Scenario > Automation >
HubSpot, filed under “Started by a HubSpot workflow” (“Add a scenario”, then its name), published, that starts with such a template and
contains no Marketing template, the property holding the contact's WhatsApp number and, for each
template variable, the property that fills it (fixed text lives in the template). A scenario that starts with a
question, a quick message or the AI agent is not offered: WhatsApp requires the contact to have written within the
last 24 hours. A Builder scenario chosen in an older workflow is no longer launched: the workflow history says
“scenario refused”; those your workflows were launching on 19 November 2026 were filed under “Started by a HubSpot workflow”,
and keep going out.

Nothing goes to a contact who said STOP or is blocked, nor to a landline, nor the same template or scenario to the same
contact twice within 24 hours. A scenario never goes to a conversation an agent
has taken over, and it replaces an automatic scenario in progress. The workflow history says, contact by contact, what
was sent or why nothing was sent, and each send shows up in Campaigns. At most 60 sends a minute and 2,000 a day for
the workspace, all three actions counted together; Meta charges for each template.

Marketing templates and scenarios are offered in the action, marked “(Marketing)”, but are only sent if you choose
“Marketing send”: you then confirm you have your contacts' marketing consent, and Messaging Me records it on the record
of each contact reached. Without this choice, nothing is sent and the workflow history says why. A contact who said
STOP receives nothing, even with this confirmation.

The deal action writes only to the one contact associated with the deal: with several associated contacts, nothing is
sent.

Once this line or the automations line (step 7) is on, the “HubSpot fields to import” block, below the switches, lists
the contact and deal properties, plus the advisor (the deal owner), their booking link (when Messaging Me can read
their calendar), the quote link and the quote PDF (when Messaging Me can read your quotes), and the PDF attached to the last email (when
Messaging Me can read your emails and their files). The quote used is the most
recent one of the deal that is published, neither voided, nor rejected, nor expired. When an access is missing, these
fields are greyed out: the “Authorize access to quotes, the calendar and attachments” button asks HubSpot for it, once
for all, then reload the page. Check 20 at most, then “Save the fields”. Each field becomes a field of the Messaging Me record, its
HubSpot name followed by “(HubSpot)”, for instance **First name (HubSpot)**. The deal action and the deal stage of step
7 write them all to the record, the “Launch a scenario” action those of the contact. An empty property in HubSpot removes the field from the record, and an unchecked field is not deleted.

The variables of the opening template come from the sources set on the template (for instance “{{1}}” = First name
(HubSpot)), and the scenario's messages can write “{{hs_calc_conseiller}}” or “{{hs_calc_lien_agenda}}”. In the
opening template, only set what is always filled in, such as the first name: an empty variable stops the send. The
advisor and their link go in the messages that follow. The quote link can go in the opening template if every deal that
gets there has a published quote: without a quote, nothing is sent, never the quote of another deal. This link is
public, that is its purpose: anyone who has it sees the quote.

**Send each customer their own PDF.** When your advisors send the quote as an email attachment from HubSpot, the
scenario can send it again on WhatsApp, as a document, under the file name. Three settings:

- in “HubSpot fields to import”, check **PDF attached to the last email** and write below the box how the file name
  starts, for instance “Mrs, Mr” (case and accents ignored): this is what leaves out the other attachments, a brochure
  or terms and conditions;
- in Templates, create a template with a **Document (PDF)** header: upload a sample PDF for Meta's review, then choose in
  “Document sent” **the contact record's PDF: PDF attached to the last email (HubSpot)**;
- make the scenario start with this template.

When the deal reaches the stage (deal action or step 7), Messaging Me takes the most recent PDF attached to the deal's
emails whose name starts this way; failing that, the HubSpot quote PDF; otherwise nothing is sent and the workflow
history says so. So send the email before changing the stage. Messaging Me keeps a copy of the PDF for thirty days,
deleted with the contact record. This template is only sent from a scenario: a campaign or the Inbox would send everyone
the same sample PDF, they refuse it.

Place the action right after the trigger, and turn re-enrollment on so that a revised proposal goes out again (it is
refused within 24 hours). Do not also connect a console automation to the same stage: the contact would receive two
scenarios.

**7. Launch a scenario at a deal stage or before an appointment.** No workflow needed: turn on “HubSpot automations:
launch a scenario when a deal reaches a stage”. Then, in Scenario > Automation > HubSpot, “Add a stage” under “Deal stage change”:
choose the pipeline and the stage.

The scenario opens right under its line; its first block, marked “first message”, is the
template, Utility or Marketing, sent to the deal's contact when the deal reaches that stage. For a Marketing template,
your contacts' consent is your responsibility. Choose that template, link its variables
to the record's fields, publish, then switch the line on. Under “Appointment”, “Add an appointment” on a “date and time”
field imported from HubSpot, with the delay before or after: an appointment reminder.

With the switch off in Tools > Integrations, no line goes out. A contact Messaging Me does not
know yet gets a record, within your plan's contact limit, and the HubSpot fields you chose are written to it before the
first message. Without a line switched on for that stage, no record is created.

A deal without a contact, or a contact without a number, triggers nothing, and a deal that comes back to the same stage
on the same day only triggers once. Nothing is sent to a contact who said STOP or whom you blocked. If a team
member holds the conversation, the first message still goes out, but the rest of the scenario does not start. The rest of the
scenario is built like a Shopify automation's: the record's fields are read again at each block, so a second deal of
the same contact can change them on the way.

**8. Receive conversations in the HubSpot Inbox.** Below the switches, the “Conversations in the HubSpot Inbox” block
offers your portal's inboxes: choose one.

Conversations waiting for an advisor arrive there: the customer asked for a
human, or writes while your team is handling the conversation. Each one arrives with its exchanges of the last 24 hours,
then everything written while the team handles it. Those the AI agent settles on its own do not show up.

The advisor replies from the Inbox, on the same terms as from the card (step 4): the reply goes out on WhatsApp and shows
“Sent”, or failed with its reason. The Inbox only sends text: when the 24-hour window is closed, send a template from
the contact record card (step 5).

The conversation is assigned, in HubSpot, to the advisor who handles it in Messaging Me, and otherwise to the owner of
the contact's HubSpot record. If “Authorize conversation assignment” shows below the inbox name, click it: HubSpot asks
you for this right once. A reassignment made in HubSpot does not go back to Messaging Me.

When the advisor closes the conversation in HubSpot, Messaging Me hands it back to your responder and files it as
“Done”, within a minute: the customer's next message gets the AI agent's reply. If the customer wrote again in the
meantime, the team keeps it. “Disconnect” removes the Inbox: nothing arrives there any more.

**9. Follow, pause or cut off.** On the Home screen, the HubSpot block shows the portal, the sync status and whether
your lists serve as audiences. Cutting off the sync makes you choose between a pause, which can be undone, and a full
disconnection.

The analyses produced during a pause are sent when it resumes. The full disconnection unlinks the HubSpot account and
cuts off every number of the workspace; with no number, it is a button of the block, without the pause option. With no
portal linked, the Home screen only shows a line that sends you to Integrations.
