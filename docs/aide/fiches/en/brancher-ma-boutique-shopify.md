---
description: Connect a Shopify store to WhatsApp from the console: order confirmation, shipping notice, abandoned checkout reminders, and their follow-up.
slug: connect-my-shopify-store
traduit_de: 3ce146
bouton_console: Connect Shopify in the console
---
# Connect my Shopify store

Your Shopify customers get on WhatsApp the **confirmation of their paid order**, the **shipping notice** and a
**reminder if they abandon their checkout**: three automations, each with the follow-up you want. This guide follows
the console, with the Pro plan.

## From the console, with the Pro plan

The console guides you from start to finish, in eight steps.

**1. Open the Shopify card.** In the Tools > Integrations menu, the Shopify card says what it
does and guides you in two steps, the first at Shopify, the second in the console.

It only shows to the workspace’s administrators.

**2. Create your app at Shopify.** On the Shopify developer dashboard, signed in with the account that manages your
store, create the app manually (Create app manually) and paste the address and the scopes that the card lets you copy
in one click. Allow five minutes.

Untick “Embed app in Shopify admin”, leave the rest as it is, then Create app and Release. Then install it on your
store: the message “This app hasn’t been reviewed” is expected, it is your own app. Finally, open the app in Apps:
its Client ID and its Client secret are in the Credentials box, on the right. If Shopify refuses the release because of
the read_all_orders scope, remove it from the list and release again: only reading orders older than 60 days will need it.

**3. Connect the store.** Back in the card, paste the store's internal name (the one ending in .myshopify.com, not your
website's public address: the “?” bubble says where to read it), the Client ID and the Client secret, tick the
confirmation, then “Connect the store”. Your three messages are written at once and sent to Meta for approval.

With this box, you confirm that your store’s customers have agreed to receive your WhatsApp messages, offers included,
and you take responsibility for it: Meta requires their agreement for any message you send them first. Without it, the
store does not connect. The sentence, the date and your address are kept.

**4. See your messages, then switch them on.** Scenario > Automation > Shopify lists your automations: Order
paid, Order shipped, Abandoned checkout and Abandoned checkout with AI agent (below). Hover over a line to read its message, with examples in place of the data;
click it to open its scenario.

The first name, the order number, the links to the order or the parcel are already linked, and the checkout message
has its “Reprendre mon panier” button (back to my cart). Meta usually
approves within minutes: the line goes from “off, message under review at Meta” to “ready: turn it on to send it”.
Nothing goes out to your customers until you turn its switch on; switched on during the review, it sends for the
events that come after the approval.

For the checkout, also choose the delay after its last change: 15 min, 1 h (by default), 3 h or 24 h. Switching an
automation off stops its journeys under way.

At the top of the page, the confirmation box says when and by whom it was ticked. Without it, no automation switches
on. Unticking it switches your three automations off: the console asks you first.

**Good to know.** On a number linked by QR code, no message is proposed and an automation does not switch on: WhatsApp
does not let it write first to a customer. An automation that still has no message gets the proposed one when you
switch it on.

**5. Improve the message, if you want to.** In the scenario, the first block, marked “first message”, is the template
the event sends. “Edit this template” reworks it and keeps its Shopify data; you can also choose another one, or “Write
a new template” and link its variables. Finally, “Publish”.

The new text goes out as soon as Meta approves it; until then, the old one carries on. A template written from an
automation belongs to it: do not reuse it elsewhere, it is deleted at Meta shortly after it is replaced. The first
block itself cannot be deleted. The scenario opens right under its line, in a frame; “Close”, which stays visible at the
top of the frame, folds it.

**6. Build the follow-up, if you want one.** After the first message, add blocks as in any scenario: a Wait block then a
reminder, a template button that leads to an answer, a message that quotes a piece of the order’s data (“Shopify
data”, in the choice of variables). Without a follow-up, only the first message goes out.

As long as the customer has neither replied nor clicked, every send must be a template: the builder tells you so. Each
block has its own page in the help.

**7. Import your customers.** “Import”, on the Shopify card, opens the import of the store’s customers subscribed to
your marketing (email or SMS) who have a phone number. They are counted first, along with the room your plan leaves;
you choose how many to import, the most recent first.

The records are tagged “Shopify” and arrive without WhatsApp consent: an email or SMS agreement is not one.

**8. Disconnect or reconnect.** At the top of the Shopify card, your store’s name and, facing it, “**Disconnect**”: no
message goes out anymore, your contacts, their orders and their tags stay. Once disconnected, the same button becomes
“**Reconnect**” and asks again for its app’s keys.

**Good to know.** Each message from the store makes the customer’s record consenting everywhere, campaigns included,
on the strength of your confirmation; a customer who replied STOP stays opted out and gets nothing.

## The abandoned checkout reminder

A customer who fills in the checkout with their phone number without ordering gets the first message of the Abandoned
checkout automation, with the button that reopens their checkout, at the delay you chose after its last change, then the
follow-up of its scenario. Nothing goes out if an order came of it in the meantime, even an unpaid one, and an order
born from the checkout stops its journey, wherever it stands. A second checkout takes the place of the first: its
reminder stops the journey of the previous one.

The proposed message does not show the checkout address: its “Reprendre mon panier” button (back to my cart) leads
there. On click, the customer lands on their own checkout, the last one recorded for their number, or on your store if
they no longer have one; the click is counted like those of your other tracked links. To put this button in another
template of the scenario, a second reminder for example: add a link button, open the menu of its field and choose
“Cart link (Shopify)”. A checkout message created before 20 November 2026 keeps its link in the text.

A customer who replies STOP gets nothing more: the proposed message says so at the bottom (“Répondez STOP pour ne plus
recevoir ces messages”, reply STOP to stop these messages), keep that sentence if you rewrite it. The card counts the
reminders sent, the checkouts that turned into an order in time, and those waiting; and, by reminder date, the checkouts recovered (reminded then paid) and their amount.

## The reminder with an AI agent

The **Abandoned checkout with AI agent** automation sends the same reminder, with one more button: “Vous avez une
question ?” (“Have a question?”). The customer who taps it is taken care of right away by the AI agent you chose.

You need an active AI agent: without one, the switch stays greyed out. If you have none, “Create an AI agent”, on the
line, opens the dialogue right there: four questions, and your agent is active (“All options” leads to the AI Agent
page). The reminder’s scenario then shows just below, ready and switched off: read it through, then switch it on. A
reminder that already has its agent keeps it: the new agent is only offered to you.

When you switch it on, the console asks which agent; you can change it later on the same line. Its message and its
scenario are created for you, and Meta approves the message before the first send.

The two checkout reminders do not run together: switching one on switches the other off, so that a checkout gets only
one reminder. An advisor who already took the conversation keeps it. If the agent cannot answer (no AI credit left,
agent disabled), the question reaches your team in “To handle”. The line warns you when the button no longer leads to
the agent, when the agent is no longer active, or when Meta has not approved the message yet.

**Good to know.** The first name is optional at Shopify: many customers do not give it, especially before abandoning
their checkout. A message that contains the first name still goes out, with “there” in its place (“Hello there”; “à
vous” for a template in French).

## An AI agent for incoming messages

The last line of the page, **AI agent on incoming messages**, has an AI agent answer every message that neither a
scenario, nor a keyword, nor your team is handling. It is the “Who answers the customer” setting of the Home screen, read
and changed from here: changing one changes the other.

Pick the agent, or create it right there, then when it answers: “at any time”, or “only when you are closed”. In the
second case, during your business hours, messages go to your team, in “To handle”; “See and edit the hours” sets them
without leaving the page.

If another responder is in place (Meta’s agent, a scenario, your application), the line says so and asks you to confirm
before replacing it. Switching the line off hands messages back to your team.

## A phone number required at checkout

In Shopify, set the shipping address phone number to “Required” (Settings > Checkout). Without a phone number, an order
gets neither a confirmation nor a reminder on WhatsApp, and only a visit that came through one of your campaign links
can still tie it to your messages.

## What your sends brought in

The revenue from your orders paid after a WhatsApp message, and what your messages cost.

**9. Open Performance Lab > Quantitative > Shopify.** Pro plan: the revenue, what your messages cost, and
your ROI, overall, for each campaign and for each Shopify automation.

**Good to know.** The figure counts the orders paid within 5 days after a WhatsApp message was received, credited to
the last send. It is gross (refunds not deducted) and counted per currency. The **proven** part: the reminded checkout
itself paid, or a visit that came through a WhatsApp link; the rest is a match in time. Shopify test orders are shown
apart, never counted. The cost only counts what can bring a sale: never the first message of an order (the
confirmation, the shipping notice), only the follow-up of its scenario.

## Targeting your customers by their orders

Your customers picked by their paid orders: how many, for how much, the last one when, and what they bought.

**10. Filter in the “Shopify” section.** Pro plan: in the mini-CRM, open the filters then the Shopify section; in a
campaign, the audience’s Shopify button opens it. Paid orders, spend, last order, over the period you choose.

And products: those who bought a product (or a single variant, by its SKU), those who did not buy it (always together
with a bought product, never alone), and restock, the last purchase of a product so many days ago. You pick them among
the products already ordered in your store; gift cards cannot be targeted.

And collections: those who bought at least one product of each of the chosen collections. They are read from Shopify on
your products already ordered, when you open the section, which says “reading” while they are read. A collection counts
as it is in your store at that reading, whose date the section gives, not as it was on the day of the order: a product
taken out of a collection no longer counts in it.

And the tags you put on your customers in Shopify (VIP, wholesale...), in the “Shopify tags” block, apart from your
Messaging Me tags: the same word on both sides makes two criteria. They are read when you click “**Sync now**” on the
Shopify card: the first reading starts at once, then every day, and the same button starts it again; a tag you then add
or remove in Shopify arrives within seconds. A record gets the
tags of every Shopify customer who has its number, in their contact details or their addresses; “Sync
now” reads every number again, the daily reading adds the new records. Target one or more (all of them, or any of them);
the block gives the date of the last reading.
“Copy as a Messaging Me tag” adds now the tag of your choice to the records that carry this Shopify tag, a copy that
does not follow Shopify afterwards. No record is created, and neither the reading nor the copy gives consent.

And the segments you build in Shopify (Customers > Segments), in the “Shopify segments” block. On the Shopify card,
after a first sync, tick the ones to follow, 20 at most, then “**Save the followed segments**”: their members are read at
once, then every day. A customer in the segment counts for every record of their numbers. Target one or more (all of
them, or any of them); each segment gives the date of its last reading, and “Copy as a Messaging Me tag” works for it
too.

And two ready-made buttons, with no setting: “Wrote without ordering” (at least one message still known) and “Clicked
without ordering” (at least one tracked link click), for contacts with no order recorded. One click sets the button, a
second removes it; the number on each button says how many contacts it finds, and a button that finds nobody is not
shown.

**11. Catch up past orders.** On the Shopify card, “Catch up” first counts, writing nothing, the paid orders: already
known, to attach to a record, the buyer records to create and the places your plan leaves, without a record or without
a phone. “Start the catch-up” reads them all again in the background, and the card tells where it stands.

The catch-up goes back 60 days, or 24 months on the Pro plan and above when the store app has the read_all_orders scope:
the preview gives the start date, and what is missing to go further back.

Each order joins the record of its phone, with its amount and products. A buyer with a mobile phone and no record yet
gets one, on the customer’s or the billing phone, never the shipping one (a gift recipient does not get in): opted in
on the strength of your attestation, tagged “Shopify”, within your plan’s contact limit; beyond it, their order is
counted, never kept. The preview warns you when these records would take your last places: a new customer writing to
you first could then no longer get in. No message goes out, and the revenue brought in by WhatsApp does not change.
Allow a few minutes for most stores, over an hour for the largest.

**Good to know.** The catch-up needs your customers’ consent attestation, the box at the top of Scenario > Automation >
Shopify: without it, the preview says so and nothing starts. A contact you deleted never comes back through the
catch-up: only an order placed after its deletion gives it a record again. Nor is a record created without a mobile
number, for a customer who had replied STOP, or for a number WhatsApp already refused. A record the catch-up creates is
deleted if WhatsApp does not find its number at the first message: its place comes back. Run again, the catch-up
creates nothing more.

**Good to know.** The catch-up and the collections need the read_products scope on your Shopify app. An app created
before November 24, 2026 does not have it: add it to its scopes on the Shopify developer dashboard, release its new
version, then install it again on your store to accept it. As long as it is missing, the preview and the section say
so, and nothing is read.

**Good to know.** Orders count from the moment the store was connected; a catch-up adds those of the 60 days before
it, or of the 24 months on the Pro plan with the read_all_orders scope. Without a catch-up, right after connecting, “at least 2 orders”
therefore finds nobody; the section gives the date tracking started, and the date of the catch-up. As they come, only
orders from a number already in your contacts count, or one their confirmation message brings in, test orders
included; the catch-up, for its part, creates the buyer’s record. Products are known for orders paid since November 23,
2026, and for those of a catch-up. Country and activity work in every workspace, with or without a store.

## The sending rules

A customer who replied STOP gets nothing, and the monthly templates and your plan’s contact limit count: a new
customer’s record counts. If that limit is reached, new customers no longer get their messages; the card counts them,
and you get an email at the first refusal of the month. A landline number is set aside in favour of a mobile on the
order. And if a new customer’s number is not on WhatsApp, the record created for their message is deleted as soon as
Meta says so: its place comes back. Each first message shows in Campaigns, one line per order. It
goes out even when the agent or your team holds the conversation, without cutting it.

If the customer writes during a Wait block, or taps a button of another of your messages: the AI agent, the responder
scenario or your application answers them, and the automation goes on. In Team or Meta agent mode, the automation
stops: the request lands in “To handle”, or Meta’s agent answers. If they reply in writing to a block that waits for
their reply, the automation follows that block’s “Any other reply” output; without it, it stops.

## Your customers’ requests

An erasure request from a customer forwarded by Shopify erases their record; an access request is reported to you by
email, and it is up to you to answer it. A store connected from the console does not forward these requests to us:
when Shopify forwards one to you, delete the customer’s record yourself in Contacts.
