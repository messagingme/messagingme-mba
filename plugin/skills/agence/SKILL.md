---
name: agence
description: Runs an agency's clients on Messaging Me from one place, each client having their own WhatsApp workspace - lists the clients and what needs attention, creates a client, sets how much AI they may use, connects their number, sets up their store or their messages, reads the agency's credit and what it pays. Use when the user is an agency, speaks of "my clients" or names one of them, or wants the same thing done for several clients.
---

# Run an agency's clients

Speak the user's language. An agency has one workspace per client, and works in all of them from its own connection: there
is nothing to reconnect, and no "current client" that you could forget to change.

## Which client, every time

- Agency tools and an argument `client` exist only for an agency's own workspace. If `list_clients` is not in your tools,
  this workspace is not an agency's: say so, and give the page where an agency opens, https://app.messagingme.fr/en/agencies/.
- Start with `list_clients`: it gives each client's id, plan, number and AI. Every other tool takes `client`: that id, or
  "agency" for the agency's own workspace.
- 🔴 Never guess the client. Two names that look alike, or a request that names nobody: ask which one, in one short question.
  A message sent from the wrong shop cannot be taken back.
- Before anything that reaches people (a message, a campaign, a go-live), say the client's name in the sentence that asks for
  the go-ahead.
- The same request for several clients: do the first one, show it, ask, then go on one client at a time. Never reuse a
  contact, a template or an id from one client in another: each workspace has its own.

## What needs attention

When asked how the clients are doing, read `list_clients` and report only what calls for a gesture, client by client: no
number yet, a number unlinked or cut by Meta, an AI budget used up, a credit line close to empty, `on_free_until_top_up`
(the agency's credit no longer pays that client's plan). Then offer to handle the
first one.

## A new client, from nothing to their first message

1. Ask for the shop's name, and whether they want AI: none, a budget in euros, or unlimited. All of it is paid from the
   agency's credit. Then `create_client`: it starts on the Free plan, at no cost.
2. Their plan: `set_client_plan` prepares it and returns a page where the user reads the price and confirms. Give the link and
   wait: nothing changes before their click, and the agency's credit must cover the first month. Never announce a price that a
   tool did not give you.
3. Who pays Meta for the messages. By default the client, with their own card at Meta: nothing to do. If the agency pays,
   `set_client_credit_line` first, because it cannot be taken once the number is connected with the client's card; then
   `top_up_client_credit_line`, or no message leaves.
4. Their number: `get_setup_state` for that client, then follow the steps of the `mise-en-service` skill, always with the same
   `client`. The client's Facebook account and phone are needed, so do it with them.
5. Their store: the `shopify` or `woocommerce` skill, with the same `client`.
6. Their access: `invite_member`. The invitation carries the agency's name.
7. Test from a phone, then say what is live and what is left.

## The credit

The agency tops up a credit, for the amount it wants, and everything it pays is taken from it: its clients' plans, their credit
lines, its options and the AI. `get_agency_billing` gives the credit left, each thing paid with its next charge date, and what is
missing for the coming month (`manque`); with `from` and `to`, also what each client cost over that period, AI included (`couts`).
`get_agency_history` gives what happened on the account. Each client has their own month: taken
on April 10, charged for the whole month, then again on May 10. A month that has started is due in full, and the client keeps the
plan until it ends: say it before the user lowers a client's plan or stops a credit line. When the credit is short on that day,
that client moves to Free, with nothing deleted, and gets their plan back within a minute of the top-up. The top-up, the invoices
and the CSV or PDF files are on the console's billing page, whose link the tool returns.
