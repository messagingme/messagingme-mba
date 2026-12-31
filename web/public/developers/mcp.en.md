<!-- Markdown version of https://console.messagingme.app/developers/mcp, generated from the page (npm run doc:md). Français : https://console.messagingme.app/developers/mcp.md -->

# MCP server

Connect an assistant (Claude, or any MCP-compatible client) to the workspace, with no integration to build.

<a id="api-ou-mcp"></a>

## API or MCP?

| In short | API | MCP |
| --- | --- | --- |
| Who acts | Your code, on each event of your application | An assistant (Claude, ChatGPT…), when you ask it |
| What you connect | An API key, in your server | The Claude Code plugin, or the MCP server endpoint |
| For | Sending on each order, sign-up or appointment, and receiving every message through a signed webhook | Setting the workspace up, tuning the AI agent, replying, preparing a campaign, reading your figures, in conversation |
| Start | [API quickstart](https://console.messagingme.app/developers/api/quickstart.en.md) | [MCP server](https://console.messagingme.app/developers/mcp.en.md) |

The two work together: Claude sets the workspace up and creates your application’s key, your code sends and receives.

<a id="plugin"></a>

## Path 1: Claude Code, with the plugin (recommended)

The simplest way in Claude Code. No key to copy: every tool, and the step-by-step setup (number, AI agent, bubble, test).

1. Install the plugin, one command after the other:

  _Command 1_

  ```
  /plugin marketplace add https://github.com/messagingme/messagingme-plugin.git
  ```

  _Command 2_

  ```
  /plugin install messagingme@messagingme
  ```
2. Authorize: `/mcp`, pick `plugin:messagingme:messagingme`, then `Authenticate`. Our authorization page opens; an administrator signs in and picks the workspace. No account yet? The workspace is created at that moment.
3. Start the setup:

  _Then, in Claude Code_

  ```
  /messagingme:demarrer
  ```

Check, without changing anything: ask “Where does my workspace stand?”. The assistant reads the workspace state (get_setup_state) and tells the next step.

<a id="oauth"></a>

## Path 2: another client, through OAuth (ChatGPT, Cursor, VS Code, Lovable)

No key to copy: OAuth authorization. The same tools as with the plugin, on behalf of the administrator who authorized; the guided setup is specific to the plugin.

1. Add a remote MCP server (or a connector) at this address:

  _Endpoint_

  ```
  https://api.messagingme.app/mcp
  ```
2. Choose OAuth authentication. The client opens our authorization page, where a workspace administrator signs in and picks the workspace.
3. Check, without changing anything: ask “Where does my workspace stand?”. The assistant reads the workspace state (get_setup_state) and tells the next step.

- The authorization page says where the client’s name comes from: verified for Claude, published by its domain for a client with an identity document (ChatGPT), unverified for a client that registers itself (Cursor, VS Code).
- The client receives its code on an https address, or on localhost, 127.0.0.1 and [::1]: a return through an app scheme (cursor://) is refused.

<a id="cle"></a>

## Path 3: by hand, with an API key

For a client that cannot do OAuth, or a script.

1. Create an API key with the `mcp:read` scope, and `mcp:write` to act. [Create a key](https://console.messagingme.app/developers/keys)
2. Replace VOTRE_CLE with that key, then run:

  _Command to copy_

  ```
  claude mcp add --transport http mba https://api.messagingme.app/mcp --header "Authorization: Bearer VOTRE_CLE"
  ```
3. Check, without changing anything: ask “Where does my workspace stand?”. The assistant reads the workspace state (get_setup_state) and tells the next step.

> **Caution**
>
> A key does not open the tools that act on behalf of a person, that is most writes (templates, webhooks, campaigns, AI agent, credit, contact deletion): the “Scope” column below marks them “OAuth connection required”. A read-only key does not see the ones that write. With the plugin, do not also add this command: Claude Code would keep that server, which does not open the setup tools.

<a id="limites"></a>

## What it does not do

- **No send without your yes.** It prepares a campaign or a scenario for one person (on Pro), or a template for one person (every plan), and shows you its summary; nothing leaves except on an administrator’s click in the console, on the page it links to.
- **Outside the 24 h window, only an approved template goes out.** A free-form message is refused, with the reason; an approved template is prepared with send_template_to_contact.
- **WhatsApp number unlinked, nothing is sent.** The tool refuses, with the reason, until an admin relinks the number from the Home page.
- **Automations are not triggered.** A tag set by the assistant classifies the contact, without waking the automations listening for that tag.
- **Activating an AI agent does not make it answer.** Created and activated by the assistant, it talks to customers inside a published scenario that contains it, or once chosen to answer the customer (set_default_responder, “agent” mode): it then answers every message nobody handles, and Meta’s agent, if on, stays on standby.

<a id="acces"></a>

## Removing access, and if it does not work

- **Cutting an assistant off.** A key, like an OAuth connection, carries the workspace and the scopes: revoke either one under Developers > API keys.
- **A 401 refusal.** The key is revoked or miscopied; with OAuth, authorize again (in Claude Code: /mcp, then Authenticate).
- **Connected, but no tool.** The key has no MCP scope: give it `mcp:read`, and `mcp:write` to act.
- **The setup tools are missing in Claude Code.** A server added by hand with a key hides the plugin’s one: remove it (`claude mcp remove mba`, or the name you gave it).
- **The plugin does not update itself.** In Claude Code: /plugin, Marketplaces tab, messagingme, “Update marketplace”.
- **A tool refuses because of too many calls.** The workspace has reached its number of calls for the hour or the day; the refusal says when they resume. [The details](https://console.messagingme.app/developers/api/reference.en.md#debit).

<a id="par-formule"></a>

## The tools, plan by plan

An MCP tool is something Claude Code, Codex or ChatGPT does for you. An API endpoint does the same from your code.

|  | Free | Solo | Pro | Business | Enterprise |
| --- | --- | --- | --- | --- | --- |
| MCP tools | 148 | 253 | 253 | 318 | 348 |
| Setup and plan | 27 | 27 | 27 | 31 | 31 |
| WhatsApp number | 12 | 12 | 12 | 12 | 12 |
| AI agent | 23 | 42 | 42 | 42 | 42 |
| Agent knowledge | 7 | 7 | 7 | 7 | 7 |
| Meta Business Agent | 0 | 0 | 0 | 41 | 41 |
| Conversations | 7 | 15 | 15 | 15 | 17 |
| Templates | 8 | 8 | 8 | 8 | 8 |
| Contacts and campaigns | 30 | 65 | 65 | 65 | 65 |
| Chat bubble | 4 | 4 | 4 | 4 | 4 |
| Shopify store | 13 | 13 | 13 | 13 | 13 |
| Klaviyo | 0 | 4 | 4 | 4 | 4 |
| HubSpot | 0 | 0 | 0 | 15 | 15 |
| WhatsApp channel | 0 | 0 | 0 | 0 | 9 |
| Ads | 0 | 0 | 0 | 0 | 12 |
| RCS | 0 | 0 | 0 | 0 | 7 |
| WooCommerce store | 7 | 7 | 7 | 7 | 7 |
| Calendly | 0 | 1 | 1 | 1 | 1 |
| Google Sheets | 0 | 1 | 1 | 1 | 1 |
| Webhooks | 8 | 15 | 15 | 15 | 15 |
| Email | 0 | 8 | 8 | 8 | 8 |
| WhatsApp forms | 0 | 8 | 8 | 8 | 8 |
| Automations | 0 | 4 | 4 | 4 | 4 |
| Statistics | 2 | 12 | 12 | 17 | 17 |
| API endpoints | 34 | 38 | 38 | 38 | 40 |
| Contacts | 8 | 8 | 8 | 8 | 8 |
| Messages | 2 | 2 | 2 | 2 | 3 |
| Conversations | 5 | 5 | 5 | 5 | 5 |
| Sends | 4 | 4 | 4 | 4 | 4 |
| Templates | 3 | 3 | 3 | 3 | 3 |
| Scenarios | 0 | 4 | 4 | 4 | 4 |
| Outgoing webhooks | 10 | 10 | 10 | 10 | 10 |
| Catalogs | 2 | 2 | 2 | 2 | 3 |

<a id="outils"></a>

## What the assistant can do

Tools marked "OAuth connection required" act on behalf of a person: an API key does not see them. They open when the assistant connects to the workspace with an administrator’s consent, who signs what they do.

### Setup and plan

| Tool | Scope | What it does |
| --- | --- | --- |
| get_setup_state | mcp:read | Where the workspace setup stands (number, AI agent, responder, bubble, credit, plan, Getting started progress), and the next step with its tools. Call it first to set up a workspace, or to resume. |
| get_plan | mcp:read | The workspace plan, its limits and current usage, with the link to upgrade. After a payment link, waits until the plan is open and says so. |
| get_message_budget | mcp:read | The monthly WhatsApp message budget (excluding VAT) of a number paid by card at Meta: its amount, what this month has used, what remains; beyond it, no message Meta charges for goes out. |
| set_message_budget | mcp:write OAuth connection required | Set, raise, lower or remove the monthly WhatsApp message budget, as an administrator; it applies at once. |
| subscribe_pro | mcp:write OAuth connection required | Open the free trial with no card of the Pro plan (14 days) or Solo plan (7 days) when the workspace is entitled to it, otherwise the plan payment, monthly or yearly, amount before tax; the person pays on Stripe’s page and comes back to “Payment received”. From Solo to Pro, Stripe’s page shows the difference to pay; from Pro to Solo, an admin clicks in the console, with nothing to pay. |
| take_credit_line | mcp:write OAuth connection required | Open the credit line option payment, billed per number per month, before connecting the number; the person pays on Stripe’s page and comes back to “Payment received”. |
| get_credit | mcp:read | The AI credit balance and its latest movements; on the Pro and Business plans, where the credit line and its option stand. |
| buy_credit | mcp:write OAuth connection required | Open a top-up payment, amount before tax; the person pays on the Stripe page themselves. |
| get_billing | mcp:read OAuth connection required | The invoices of the workspace read at Stripe, with their page and PDF, and the real price of the running Pro plan. |
| change_plan_quantity | mcp:write OAuth connection required | Prepare one more or one less user, pack of 1,000 contacts or credit line number; nothing changes before an admin’s click, which charges the card. |
| set_pro_cancellation | mcp:write OAuth connection required | Prepare cancelling the Pro plan at the end of its period, or withdrawing that; nothing changes before an admin’s click. |
| start_pro_now | mcp:write OAuth connection required | Prepare starting the Pro plan during its trial; at an admin’s click, Stripe charges the first payment at once. |
| create_api_key | mcp:write OAuth connection required | Create your application’s API key, shown only once: it passes through the conversation, to put at once in the .env file. |
| list_api_keys | mcp:read OAuth connection required | The API keys of the workspace: name, scopes, creation, last use, revocation, and the application that created it. |
| revoke_api_key | mcp:write OAuth connection required | Prepare revoking an API key; nothing changes before an admin’s click, and a revoked key is never restored. |
| list_authorized_apps | mcp:read OAuth connection required | The applications authorized in the workspace, who authorized them, their last use and what they created. |
| revoke_authorized_app | mcp:write OAuth connection required | Prepare revoking an authorized application and what it created; nothing changes before an admin’s click. |
| get_email_preferences | mcp:read OAuth connection required | The e-mail preferences of the person connected: language, information e-mails, conversation alerts. |
| set_email_preferences | mcp:write OAuth connection required | Set the e-mail preferences of the person connected, as their My account page does. |
| rename_workspace | mcp:write OAuth connection required | Rename the workspace, as the Account & team page does. |
| list_members | mcp:read | Workspace members, their role and state, to assign threads to them. |
| invite_member | mcp:write OAuth connection required | Prepare inviting a member; the e-mail leaves at an admin’s click, an invitation gives access to the workspace. |
| rename_member | mcp:write OAuth connection required | Rename a member, as the Account & team page does. |
| set_member_role | mcp:write OAuth connection required | Change a member’s role; making an administrator is prepared, and waits for an admin’s click. |
| set_member_disabled | mcp:write OAuth connection required | Disable an account, or prepare its reactivation, which waits for an admin’s click. |
| remove_member | mcp:write OAuth connection required | Prepare deleting an account; nothing changes before an admin’s click, and it is irreversible. |
| list_groups | mcp:read OAuth connection required | List the Inbox groups, their rule and their members, as the Account & team page does. |
| create_group | mcp:write OAuth connection required | Create an Inbox group, with its assignment rule. |
| update_group | mcp:write OAuth connection required | Rename a group, change its rule or set its members and their weights. |
| delete_group | mcp:write OAuth connection required | Delete a group; its conversations go back to unassigned. |
| contact_support | mcp:write OAuth connection required | Write to Messaging Me Support, with the workspace context joined by the server. |

### WhatsApp number

| Tool | Scope | What it does |
| --- | --- | --- |
| start_whatsapp_connection | mcp:write OAuth connection required | Give the link that opens the WhatsApp number connection, without the console, valid for one hour: provided or own number, or the WhatsApp Business app number, keeping the app (messages sent through Messaging Me are billed by Meta). A provided number can also go into the WhatsApp Business app, kept the same way. Without a Meta Business account, Meta’s window creates it along the way. |
| watch_whatsapp_connection | mcp:write OAuth connection required | Follow the number connection to the end: number assigned, verification code to read out, number connected, or linked while keeping the WhatsApp Business app. |
| get_account_status | mcp:read OAuth connection required | The WhatsApp account status, read again at Meta: display name, quality, messaging tier, business verification, Marketing Messages. |
| request_number_code | mcp:write OAuth connection required | Have Meta send the number verification code, by call or by SMS. |
| activate_number | mcp:write OAuth connection required | Activate the connected number with its verification code. |
| get_number_subscription | mcp:read | The provided number’s subscription: its status, the end of the paid period and the number. |
| manage_number_subscription | mcp:write OAuth connection required | Open the Stripe portal for the number subscription: card, invoices, cancellation. |
| resubscribe_number | mcp:write OAuth connection required | Renew the number subscription when it is overdue or ended: the Stripe portal, or a new payment that restores the same number. |
| return_number_at_plan_end | mcp:write OAuth connection required | Choose to give back the provided number when Pro ends, or keep it, billed monthly on the same card. |
| get_disconnection_impact | mcp:read OAuth connection required | What disconnecting the number would cut, as the Home confirmation shows it. |
| set_number_link | mcp:write OAuth connection required | Prepare unlinking the number, or linking it again; nothing changes before an admin’s click. |
| disconnect_number | mcp:write OAuth connection required | Prepare disconnecting the number; nothing changes before an admin’s click, and it cannot be undone. |

### AI agent

| Tool | Scope | What it does |
| --- | --- | --- |
| list_agents | mcp:read | AI agents, their status, and what is still missing before they can be activated. |
| get_agent | mcp:read | An AI agent: its profile, model, limits, knowledge, what it lacks, the offered models with their price and its tools; one tool in full, with what the model sees of it. |
| create_agent | mcp:write OAuth connection required | Create a draft AI agent. A workspace’s first agent needs a little credit. |
| update_agent | mcp:write OAuth connection required | Edit an AI agent (its label, the name it gives itself to the contact, goal, tone, handovers, stop rules) and its model, logged under the person’s name. |
| set_agent_limits | mcp:write OAuth connection required | Set the limits of an AI agent’s conversation (answers, actions, credit spent, inactivity) and tighten what it does for an unknown contact, logged under the person’s name. |
| set_agent_tools | mcp:write OAuth connection required | Add and enable an AI agent’s four safe tools (finish, search, read the contact, hand over). |
| set_agent_action | mcp:write OAuth connection required | Create or edit an AI agent action: what it collects and sends to your app (agent.action webhook) when the customer makes a request, once a day per contact. |
| delete_agent_action | mcp:write OAuth connection required | Delete an AI agent action. |
| test_agent | mcp:write OAuth connection required | Try an AI agent on a mock conversation. Each try is charged to the credit. |
| activate_agent | mcp:write OAuth connection required | Activate a complete AI agent, or deactivate it. It answers in a published scenario, or if chosen to answer the customer. |
| set_default_responder | mcp:write OAuth connection required | Choose who answers the customer (a new contact, and every message nobody handles): Meta’s agent, an active AI agent, a published scenario, the team, or your app (an outgoing webhook address). A robot (Meta’s agent, an AI agent, a scenario) happens at the click of an admin; the team and your app, at once. Outside Meta’s agent mode, it stays on standby. |
| set_transfer_mode | mcp:write OAuth connection required | Set what AI agents promise about team availability when they hand over. |
| set_business_hours | mcp:write OAuth connection required | Set the workspace’s opening hours and time zone: the ones AI agents announce outside hours. |
| get_business_hours | mcp:read | Read the workspace’s opening hours and time zone. |
| list_agent_tool_library | mcp:read | The workspace tool library, or what an AI agent can still be given. |
| add_agent_tool | mcp:write OAuth connection required | Add to an AI agent a tool with a target, disabled: tag, information, chained steps, qualification and, from the Pro plan, a block or a scenario, whose autonomy is checked in the console. |
| update_agent_tool | mcp:write OAuth connection required | Attach, enable, disable or change a tool of an AI agent (words, gestures, target), or withdraw its autonomy; only what is given changes. |
| list_agent_tests | mcp:read | The last kept tests of an AI agent: the conversation, the answer, the tools called, the cost. |
| get_settings_history | mcp:read | Who changed what in the settings of an AI agent, or of Meta’s agent (Business and Enterprise). |
| get_ai_disclosure | mcp:read | How often the AI agents say they are an AI, and what each one says. |
| set_ai_disclosure | mcp:write OAuth connection required | Set how often the AI agents say they are an AI. |
| get_agent_usage | mcp:read | What an AI agent consumed over 30 days: conversations, cost, messages. |
| delete_agent | mcp:write OAuth connection required | Prepare the deletion of an AI agent; nothing goes before an admin clicks, and nothing brings it back. |
| list_connector_systems | mcp:read OAuth connection required | The systems your AI agents call (CRM, ERP, booking tool): address, authentication mode, status. |
| create_connector_system | mcp:write OAuth connection required | Declare a system your AI agents will call; its key is pasted in the console, never in Claude. |
| update_connector_system | mcp:write OAuth connection required | Change, activate or disable a connected system; only what is given changes. |
| delete_connector_system | mcp:write OAuth connection required | Delete a connected system, with its key; refused while active tools depend on it. |
| test_connector_system | mcp:write OAuth connection required | Test a connected system: a real call, and whether it answers. |
| list_connector_calls | mcp:read OAuth connection required | The calls saved on your connected systems: method, path, data sent, fields read. |
| create_connector_call | mcp:write OAuth connection required | Save a call to a connected system, checked when saved. |
| update_connector_call | mcp:write OAuth connection required | Change a saved call; only what is given changes. |
| delete_connector_call | mcp:write OAuth connection required | Delete a saved call; refused while an agent or a scenario uses it. |
| test_connector_call | mcp:write OAuth connection required | Try a call that reads, for real, and see what the system answers. |
| attach_connector_call | mcp:write OAuth connection required | Give a call to an AI agent as a tool, disabled, with what it will send. |
| list_mcp_servers | mcp:read OAuth connection required | The MCP servers your AI agents may call: address, authentication mode, status. |
| create_mcp_server | mcp:write OAuth connection required | Declare an MCP server without a key; a server with a key is declared in the console, never in Claude. |
| delete_mcp_server | mcp:write OAuth connection required | Delete an MCP server and its imported tools; refused while an agent has one enabled. |
| list_mcp_server_tools | mcp:read OAuth connection required | The tools imported from an MCP server: their parameters, their risk, the agents that have them. |
| preview_mcp_import | mcp:write OAuth connection required | See what importing an MCP server will add, change or remove, without writing anything. |
| import_mcp_tools | mcp:write OAuth connection required | Import the tools of an MCP server; none serves an agent before it is enabled there. |
| update_mcp_tool | mcp:write OAuth connection required | Set an imported tool: its parameters, its risk (only raised), when not to call it. |
| set_mcp_tool_proposed | mcp:write OAuth connection required | Offer an imported tool to your AI agents, or withdraw it. |

### Agent knowledge

| Tool | Scope | What it does |
| --- | --- | --- |
| list_knowledge | mcp:read | An AI agent’s knowledge entries, with their source. |
| add_knowledge | mcp:write OAuth connection required | Add written knowledge entries, up to 50 per call. |
| update_knowledge | mcp:write OAuth connection required | Change the title or body of a knowledge entry; only what is given changes. |
| delete_knowledge | mcp:write OAuth connection required | Delete knowledge entries; their content stays in the history. |
| preview_site | mcp:read OAuth connection required | Read a site from the server and see what an import would make of it, without writing anything. |
| import_site | mcp:write OAuth connection required | Import a site’s pages as knowledge; a page read again replaces its entries. |
| import_document_text | mcp:write OAuth connection required | Import a document’s text under its name, filed like an uploaded document. |

### Meta Business Agent

| Tool | Scope | What it does |
| --- | --- | --- |
| get_meta_agent | mcp:read | The Meta Business Agent of the number: opened by Meta, set up, switched on, its settings and what is left to do. |
| get_meta_agent_business_info | mcp:read | The business info the Meta Business Agent answers from. |
| update_meta_agent_business_info | mcp:write OAuth connection required | Update the Meta Business Agent business info, field by field. |
| list_meta_agent_faq | mcp:read | The Meta Business Agent FAQ, and how many entries it has. |
| add_meta_agent_faq | mcp:write OAuth connection required | Add a question and its answer to the Meta Business Agent FAQ. |
| update_meta_agent_faq | mcp:write OAuth connection required | Replace a question and its answer in the Meta Business Agent FAQ. |
| delete_meta_agent_faq | mcp:write OAuth connection required | Delete a Meta Business Agent FAQ entry; the history keeps it. |
| preview_meta_agent_faq_import | mcp:read OAuth connection required | See what a FAQ import would create and change, without writing anything. |
| import_meta_agent_faq | mcp:write OAuth connection required | Import a FAQ into the Meta Business Agent: a list, a CSV or a page. |
| list_meta_agent_skills | mcp:read | The Meta Business Agent skills, and where Meta stands in reviewing them. |
| add_meta_agent_skill | mcp:write OAuth connection required | Add a skill to the Meta Business Agent: when to apply it, and what to do. |
| update_meta_agent_skill | mcp:write OAuth connection required | Replace a Meta Business Agent skill. |
| delete_meta_agent_skill | mcp:write OAuth connection required | Delete a Meta Business Agent skill; the history keeps it. |
| test_meta_agent | mcp:write OAuth connection required | Try the Meta Business Agent in Meta’s sandbox, with no real recipient. |
| list_meta_agent_tests | mcp:read | The latest Meta Business Agent tests. |
| list_meta_agent_interactive_messages | mcp:read | The Meta Business Agent interactive messages: buttons, list, link, form, carousel. |
| create_meta_agent_interactive_message | mcp:write OAuth connection required | Create a Meta Business Agent interactive message, and say when it sends it. |
| update_meta_agent_interactive_message | mcp:write OAuth connection required | Update a Meta Business Agent interactive message, or turn it off. |
| delete_meta_agent_interactive_message | mcp:write OAuth connection required | Delete a Meta Business Agent interactive message; the history keeps it. |
| list_meta_agent_websites | mcp:read | The websites Meta reads for its agent, and where it stands. |
| add_meta_agent_website | mcp:write OAuth connection required | Add a website to the Meta Business Agent knowledge. |
| delete_meta_agent_website | mcp:write OAuth connection required | Remove a website from the Meta Business Agent knowledge. |
| list_meta_agent_files | mcp:read | The documents of the Meta Business Agent knowledge. |
| add_meta_agent_file | mcp:write OAuth connection required | Add a document to the Meta Business Agent knowledge, from its address. |
| delete_meta_agent_file | mcp:write OAuth connection required | Remove a document from the Meta Business Agent knowledge. |
| update_meta_agent_settings | mcp:write OAuth connection required | Set the Meta Business Agent: phrases it never says, follow-up, hand-off message. |
| set_meta_agent_active | mcp:write OAuth connection required | Switch the Meta Business Agent on or off; switched on while the team answers, it becomes the responder, at the click of an admin. |
| get_meta_agent_budget | mcp:read | The Meta Business Agent cap: in tokens, the spend; in replies, each conversation. |
| set_meta_agent_budget | mcp:write OAuth connection required | Set or remove the Meta Business Agent cap, in tokens (the spend) or in replies (per conversation). |
| get_meta_agent_stats | mcp:read | The Meta Business Agent dashboard over 30 days: conversations, tools, messages. |
| list_meta_agent_tools | mcp:read | The Meta Business Agent tools, as the Tools tab shows them: tag, field, block, scenario, connector, MCP. |
| list_meta_agent_tool_blocks | mcp:read | The blocks of a published scenario that a Meta Business Agent tool can send. |
| list_meta_agent_mcp_tools | mcp:read | The workspace MCP tools that can be given to the Meta Business Agent. |
| add_meta_agent_mcp_tool | mcp:write OAuth connection required | Give a workspace MCP tool to the Meta Business Agent. |
| add_meta_agent_tool | mcp:write OAuth connection required | Create a Meta Business Agent tool: set a tag, fill a field, send a block, start a scenario, call an API. |
| update_meta_agent_tool | mcp:write OAuth connection required | Fix a Meta Business Agent tool: its words or its target. |
| delete_meta_agent_tool | mcp:write OAuth connection required | Remove a Meta Business Agent tool. |
| reactivate_meta_agent_tool | mcp:write OAuth connection required | Switch back on a Meta Business Agent tool that went off when its author left. |
| set_meta_agent_hand_off_mode | mcp:write OAuth connection required | When the Meta Business Agent hands over to the team: always, never or during opening hours. |
| get_meta_agent_publication | mcp:read | What sending the Meta Business Agent tools would change at Meta, nothing written. |
| publish_meta_agent_tools | mcp:write OAuth connection required | Prepare sending the Meta Business Agent tools to Meta: it goes at an administrator’s click. |

### Conversations

| Tool | Scope | What it does |
| --- | --- | --- |
| list_conversations | mcp:read | Conversations, most recently active first, over a period if needed, by folder (urgent, flagged, done, pending, archived), by member, by group or by search, with each one’s contact. |
| get_conversation | mcp:read | Thread details, the member or group it is assigned to, and whether the 24 h window is open. |
| get_messages | mcp:read | The last 50 messages of a thread, oldest first, and before to go further back, the emails of the conversation included; the received messages translated into any of the console languages on request, from the AI credit. |
| wait_for_messages | mcp:read | Wait for the next customer message, 25 seconds at most, and get the new incoming messages with their conversation, without calling the list in a loop; the returned cursor is passed back unchanged, nothing lost and nothing twice. |
| reply_in_open_window | mcp:write | Reply, only while the 24 h window is open; on a number linked by QR code, outside the window, a reply to a customer who wrote is queued; this number never writes first. |
| send_message | mcp:write | Send within the 24-hour window an image, a document, a location, buttons, a list or a link button, in Meta’s format; a media library file is given by its address. |
| control_conversation | mcp:write | Take over a thread, or hand it back to the automatic responder, which answers the next message. |
| tag_conversation | mcp:write | Add tags to a thread’s contact. |
| assign_conversation | mcp:write | Assign a thread to a member or a group, or release it. |
| update_conversation | mcp:write | Archive, flag, mark urgent, done, pending or read a conversation, as its buttons do. |
| transcribe_message | mcp:write OAuth connection required | Transcribe the voice message of a message, and translate it if needed; paid from the AI credit, once. |
| get_message_media | mcp:read | See the photo a contact sent; any other file opens in the console. |
| get_inbox_settings | mcp:read | Who can take a conversation from the shared pool, the delay before the automation takes it back, who can reassign, and what each role sees. |
| update_inbox_settings | mcp:write OAuth connection required | Set who can take a conversation, the handback delay, who can reassign and what each role sees; only what is given changes. |
| erase_conversation_messages | mcp:write OAuth connection required | Prepare the erasure of the messages of a conversation; nothing goes before an admin clicks, and nothing brings them back. |
| get_conversation_insights | mcp:read | What the analysis understood of conversations: sentiment, intents, resolution, topics, satisfaction and urgency over time, and the satisfaction x urgency grid. |
| list_analyzed_conversations | mcp:read | The analyzed conversations of the period, one by one: sentiment, intent, topic, summary and suggested action, with filters. |

### Templates

| Tool | Scope | What it does |
| --- | --- | --- |
| list_templates | mcp:read | The workspace’s WhatsApp templates, with their language, category and status at Meta. |
| get_template_status | mcp:read | A template’s status at Meta, language by language, with the reason for a rejection and each language’s validity period. |
| create_template | mcp:write OAuth connection required | Create a template in Meta’s format, its validity period included, and submit it for review; a header image is given by its address, and a Document header can wait for each recipient’s PDF, given with the send or read on their record. |
| update_template | mcp:write OAuth connection required | Edit one language of a template, in Meta’s format, its validity period included, which goes back to review; a media header cannot be edited. |
| set_template_per_recipient_document | mcp:write OAuth connection required | Mark a template with a Document header “one document per recipient”, or remove the mark: marked, its sample file is never sent, each send carries the PDF of its recipient. |
| delete_template | mcp:write OAuth connection required | Delete a template, all its languages; refused while an active campaign uses it. |
| send_template_to_contact | mcp:write OAuth connection required | Prepare sending an approved template to one person, even outside the 24-hour window: it goes out on an administrator’s click in the console, once, with the sends rules (STOP, monthly templates); the person’s agreement is declared by the client, and a Document header can carry this person’s own PDF. |
| get_message_status | mcp:read | The delivery status of a sent message: sent, delivered, read or failed, with Meta’s reason. |

### Contacts and campaigns

| Tool | Scope | What it does |
| --- | --- | --- |
| search_contacts | mcp:read | Find a contact by name or number, with their latest analysis. |
| get_contact | mcp:read | A contact record from its number or its id: their latest analysis and its summary, the link to their conversation in the Inbox, their risk, their WhatsApp reachability and their BSUID. |
| create_contact | mcp:write OAuth connection required | Add a contact by hand: number, name, fields, tags, and their consent, always stated (yes or no). |
| update_contact | mcp:write OAuth connection required | Edit a record: its name, or clear fields; without touching its tags or its consent. |
| preview_contacts_import | mcp:read | Read a CSV of contacts without writing anything: its columns, examples, the proposed mapping and the plan’s free places. |
| import_contacts | mcp:write OAuth connection required | Import a CSV of contacts: records created or updated, consent always stated (yes or no), a STOP stays a STOP. |
| get_contact_history | mcp:read | The history of a record: the sends received and the conversations held. |
| get_contact_report | mcp:read | The report of a record: what its sends cost at Meta, and how far its journeys went. |
| export_contact_history | mcp:read OAuth connection required | Export every send of a record for a GDPR access request; the export is logged in the audit log under your name. |
| list_unsubscribed_contacts | mcp:read | The contacts who asked not to be contacted any more, newest first, with the date and the source of the refusal. |
| list_possible_refusals | mcp:read | Messages of the last 30 days that look like a request to stop without being a clear STOP, to read: nobody is unsubscribed. |
| list_blocked_contacts | mcp:read | The blocked contacts, most recently blocked first. |
| get_optout_push | mcp:read OAuth connection required | The connector call notified at each unsubscription, and those the workspace can choose. |
| set_optout_push | mcp:write OAuth connection required | Choose the call notified at each unsubscription, or none: an administrator clicks to accept it. |
| set_contacts_consent | mcp:write OAuth connection required | Prepare marking the contacts of a target as opted in or opted out, 1,000 at most: an administrator clicks to accept it; a STOP is never lifted this way. |
| block_contact | mcp:write OAuth connection required | Block or unblock a contact: nothing is sent to them anymore, their messages are still recorded. |
| prepare_contacts_deletion | mcp:write OAuth connection required | Show what a deletion of contacts would remove, without erasing anything (tags, consent, a list, the N oldest, 1,000 at most): their count and 10 records at most. |
| delete_contacts | mcp:write OAuth connection required | Delete the selection, once the person agrees: records, conversations and messages erased, as in the console. Irreversible. |
| find_contacts | mcp:read | The contacts of a target, like the contact list filters, or of a saved segment: tags to target or leave out, consent, number, name, risk, fields of the record, activity, country and, with a connected Shopify store, orders (count, amount spent, last order) and, on the Enterprise plan, the latest analysis. The total, and up to 100 contacts per page. |
| tag_contacts | mcp:write OAuth connection required | Add or remove tags on the contacts of a target (the criteria of find_contacts) or of a list of conversations: a tag freezes the contacts of the moment, where a saved segment keeps criteria. Through the console’s bulk action, without starting any automation. |
| list_saved_segments | mcp:read | The workspace’s saved segments, those of the contact list: their name, their criteria, and whether they are still readable. |
| create_saved_segment | mcp:write OAuth connection required | Save the criteria of a target under a name, like “Save as segment”: applied later, the segment also finds new matching contacts. |
| update_saved_segment | mcp:write OAuth connection required | Rename a saved segment, or replace its criteria. |
| delete_saved_segment | mcp:write OAuth connection required | Delete a saved segment for the whole team; no contact is touched. |
| create_tag | mcp:write OAuth connection required | Declare a tag without putting it on anyone: the public API then accepts it on a record, and a target can exclude it. |
| list_tags | mcp:read | The workspace tags, with the number of contacts carrying each one. |
| rename_tag | mcp:write OAuth connection required | Rename a tag on every record; a name already taken merges the two tags. |
| delete_tag | mcp:write OAuth connection required | Remove a tag from every record, with no way back. |
| list_fields | mcp:read | The custom contact fields: key, label, type. A template variable can come from one of them. |
| create_field | mcp:write OAuth connection required | Create a custom field, as in the console: its key comes from the label. |
| update_field | mcp:write OAuth connection required | Change the label or the type of a field: its key does not change. |
| delete_field | mcp:write OAuth connection required | Delete a field: the values already written stay in the records, hidden. |
| get_field_usage | mcp:read | How many records have each field filled in, out of the total: before changing or deleting a field. |
| set_contact_field | mcp:write OAuth connection required | Set a field on the contacts of a target (the criteria of find_contacts) or of a list of conversations, like the console’s bulk action, without starting any automation. |
| prepare_campaign | mcp:write OAuth connection required | Prepare a template campaign without sending anything, for a target (the criteria of find_contacts): a draft visible in the console, a summary (targeted, sent, left out and why, five names, the billable volume) and the link of the button an administrator clicks to send; or a scenario campaign, each contact starting its published version, whose button page says the opening and every send of the journey. |
| launch_campaign | mcp:write OAuth connection required | What an administrator’s click did with a prepared campaign: sending, scheduled for its date or resumed; nothing leaves without that click in the console. Resumes a sending cut short without sending anything twice. |
| control_campaign | mcp:write OAuth connection required | Pause a sending campaign, unschedule a scheduled one, stop a webhook-fed one for good, or prepare to resume a paused one (a summary and the link of the button that resumes it). |
| list_campaigns | mcp:read | The campaigns of the workspace and their status, or the archived ones. |
| get_campaign | mcp:read | One campaign: its chain, its variables, its failed recipients and those that can be sent again. |
| list_campaign_failures | mcp:read | All the failed recipients of a campaign, page by page, and those that can be sent again. |
| archive_campaign | mcp:write OAuth connection required | Archive a campaign, or bring it back; nothing is sent or stopped. |
| delete_campaign | mcp:write OAuth connection required | Delete a campaign that sent nothing; a campaign that sent is archived. |
| retry_campaign_recipient | mcp:write OAuth connection required | Prepare sending a campaign again to a failed recipient, once fixed; nothing goes before an admin clicks. |
| list_scenarios | mcp:read | Scenarios, and which are published: a widget only starts a published scenario. On request, also those started by automations, each with its rayon. |
| get_scenario | mcp:read | Any scenario: its recipe, with the fingerprint that guards its replacement, and its draft if it has one; what a recipe cannot say, read-only, block by block; and what starts it. |
| simulate_scenario | mcp:read | Play a scenario for a fictitious contact, sending and writing nothing: the blocks passed, the branch each answer takes, the planned effects and the end. |
| get_scenario_test_link | mcp:read OAuth connection required | The test link of a scenario: a WhatsApp link to your number with the test word already typed, to try the draft from your phone. |
| get_contact_journey | mcp:read | Where a contact stands in a scenario: their runs, the blocks passed and when, the errors of their number. |
| list_delivery_errors | mcp:read | The delivery error log: what Meta answered when a message did not leave or did not arrive. |
| list_system_errors | mcp:read | The system error log: the calls to your own systems that did not succeed. |
| create_scenario | mcp:write OAuth connection required | Create a scenario from its recipe (template and buttons, links included, quick-reply messages and a file, questions and actions, waits, WhatsApp forms, values taken from a JSON field, emails, API calls, JS functions, conditions, AI agent and its outputs, team), published at once, or as a draft that an administrator puts live with one click. |
| update_scenario | mcp:write OAuth connection required | Replace a scenario, published at once if it comes from the API or Claude, or as a draft, the console’s included, if nobody changed it in the meantime. |
| rename_scenario | mcp:write OAuth connection required | Rename a scenario, the console’s included, at once: only its name changes (an application that sent it by its name must switch to the new one, or to its code). |
| delete_scenario | mcp:write OAuth connection required | Delete a scenario if nothing uses it any more: at once if it was created through the API or by Claude, at an administrator’s click if it was made in the console or is a copy, after reading what the deletion cuts. |
| send_scenario_to_contact | mcp:write OAuth connection required | Prepare starting a published scenario for one person, even outside the 24-hour window, through its opening template: it goes out on an administrator’s click in the console, once, with the sends rules (STOP, monthly templates); the person’s agreement is declared by the client. |
| list_scenario_versions | mcp:read | The published versions of a scenario, most recent first, and the one that is live. |
| duplicate_scenario | mcp:write OAuth connection required | Duplicate a scenario: the copy is born as a draft. |
| test_js_function | mcp:read OAuth connection required | Test a JS Function on a test value, in the scenario sandbox. |
| get_scenario_templates | mcp:read | The state at Meta of the block templates a scenario names, and its scheduled publication. |
| cancel_scheduled_publication | mcp:write OAuth connection required | Cancel the scheduled publication of a scenario. |
| list_media | mcp:read | The media library: each file, its address to send it in a conversation, and the storage used. |
| add_media | mcp:write OAuth connection required | Add a file to the media library from its public address, with the screen’s checks. |
| delete_media | mcp:write OAuth connection required | Delete a media library file that is no longer used. |
| propose_go_live | mcp:write OAuth connection required | Prepare a go-live (publish a draft, restore a version, set the responder): returns the link of the page where an administrator accepts it with one click; nothing happens before that click. |
| get_go_live | mcp:read | Where a go-live or the button of a prepared send stands: waiting for the click, done or stopped, and the result of each action (the id of a send that went out). |

### Chat bubble

| Tool | Scope | What it does |
| --- | --- | --- |
| list_widgets | mcp:read | The workspace’s WhatsApp widgets, with the tag to paste on the site. |
| create_widget | mcp:write | Create a WhatsApp widget, with the screen’s checks, and get its tag. |
| update_widget | mcp:write | Edit a widget; its tag never changes. |
| delete_widget | mcp:write OAuth connection required | Prepare deleting a widget, at the click of an administrator: its tag becomes inert. |

### Shopify store

| Tool | Scope | What it does |
| --- | --- | --- |
| connect_shopify | mcp:write OAuth connection required | Connect the merchant’s Shopify store with the app the shopify skill created in its organization; the connection is checked with Shopify before the secret is kept, encrypted. |
| set_shopify_message | mcp:write OAuth connection required | Set the first message of a Shopify event’s automation (order paid or fulfilled, abandoned checkout), or turn it off: an approved template, with Shopify data, through the sends rules (STOP, monthly templates, contact limit); the rest of the scenario is set in the console. The customer’s record becomes opted in, under the merchant’s responsibility. A number linked by QR code cannot send them: it never writes first. |
| get_shopify_state | mcp:read OAuth connection required | The connected Shopify store: its state, its pause, its automations (on or off, their first template and its status at Meta, their number of steps), the last event received, the last 30 days of outcomes, the last 7 days of checkouts, and the Shopify tags read with the state of their sync. |
| preview_shopify_customers | mcp:read OAuth connection required | Count, writing nothing, the Shopify customers subscribed to marketing (email or SMS) who have a phone: already in the workspace, new, free places of the plan, importable. |
| import_shopify_customers | mcp:write OAuth connection required | Import the subscribed Shopify customers the merchant chose, newest first: records tagged Shopify, opted in by the client’s declaration, within the plan’s limit. |
| preview_shopify_order_history | mcp:read OAuth connection required | Count, writing nothing, the paid orders of the Shopify store (60 days, or 24 months on Pro when the app has the read_all_orders scope): already known, to attach, buyer records to create within the plan’s free places, without a record or a phone, never paid. |
| import_shopify_order_history | mcp:write OAuth connection required | Catch up the paid orders (60 days, or 24 months on Pro when the app has the read_all_orders scope): each one joins the record of its phone, or the one created for its buyer, opted in on the strength of the merchant’s attestation, with its amount and products; no message sent. |
| get_shopify_order_history | mcp:read OAuth connection required | The state of the last orders catch-up: running, done or stopped, and its counts (read, attached, records created, over the plan’s limit, already known, without a record, without a phone). |
| sync_shopify_customer_tags | mcp:write OAuth connection required | Turn on and start, or turn off, the sync of the tags the merchant puts on their customers in Shopify: a list of their own, never mixed with the Messaging Me tags; no record created. Refreshed daily on the Pro plan, on demand at most once every 24 hours on the Free plan. |
| disconnect_shopify | mcp:write OAuth connection required | Cut the Shopify store: no message leaves anymore, the store’s privacy requests are still honored. |
| resume_shopify_store | mcp:write OAuth connection required | Resume a paused Shopify store: its automations that are on send again. |
| withdraw_shopify_consent | mcp:write OAuth connection required | Withdraw the Shopify customers consent attestation: the automations on turn off. |
| get_shopify_purchases | mcp:read OAuth connection required | The Shopify purchases of a contact: their orders, checkouts, and what WhatsApp brought in. |

### Klaviyo

| Tool | Scope | What it does |
| --- | --- | --- |
| get_klaviyo_state | mcp:read OAuth connection required | The Klaviyo state: connected or not, the key refused, the consent attestation, the last sync and the account’s segments. |
| connect_klaviyo | mcp:write OAuth connection required | Connect Klaviyo with a private key, tried before it is kept, and the attestation of the profiles’ consent. |
| sync_klaviyo_segments | mcp:write OAuth connection required | Choose the followed Klaviyo segments and read them: their profiles with a usable mobile become contacts, targetable in campaigns. |
| disconnect_klaviyo | mcp:write OAuth connection required | Disconnect Klaviyo: the key, the followed segments and their members go, the contacts created stay. |

### HubSpot

| Tool | Scope | What it does |
| --- | --- | --- |
| get_hubspot_state | mcp:read OAuth connection required | The HubSpot state: the linked portal, the features turned on, the number sync and the HubSpot Inbox. |
| connect_hubspot | mcp:write OAuth connection required | The link that connects the HubSpot portal to the workspace, or makes it authorize again, approved by a portal administrator. |
| set_hubspot_features | mcp:write OAuth connection required | Turn HubSpot features on or off: analysis, tasks, replies from the card, workflows, automations, STOP, lists. |
| set_hubspot_inbox | mcp:write OAuth connection required | Plug the WhatsApp line into a HubSpot Inbox, or unplug it. |
| set_hubspot_sync | mcp:write OAuth connection required | Pause or resume the HubSpot sync of a number; resuming catches the analyses up. |
| disconnect_hubspot | mcp:write OAuth connection required | Disconnect HubSpot: the workspace is unlinked from the portal and its numbers stop syncing. |
| list_hubspot_lines | mcp:read OAuth connection required | The HubSpot automations: deal stage, meeting or workflow, their scenario, their first template and their state. |
| get_hubspot_deal_stages | mcp:read OAuth connection required | The deal pipelines of the HubSpot portal and their stages, to set a deal-stage automation. |
| create_hubspot_line | mcp:write OAuth connection required | Create a HubSpot automation, off, with its scenario: a deal stage, a meeting or a workflow. |
| set_hubspot_line | mcp:write OAuth connection required | Set the first message of a HubSpot automation, and turn it on or off. |
| delete_hubspot_line | mcp:write OAuth connection required | Delete a HubSpot automation: its journeys stop, its scenario stays. |
| get_hubspot_fields | mcp:read OAuth connection required | The HubSpot fields imported onto the records, and the portal properties that can be added. |
| set_hubspot_fields | mcp:write OAuth connection required | Choose the HubSpot fields imported onto the records: the whole list, each field created in the workspace. |
| list_hubspot_lists | mcp:read OAuth connection required | The lists of the HubSpot portal, to import as contacts. |
| import_hubspot_list | mcp:write OAuth connection required | Import a HubSpot list as contacts, tagged and opted in; a STOP stays a STOP. |

### WhatsApp channel

| Tool | Scope | What it does |
| --- | --- | --- |
| get_channel_state | mcp:read OAuth connection required | The WhatsApp channel: the Channels Me connection, the organisation and its channels, read live. |
| connect_channel | mcp:write OAuth connection required | Connect the WhatsApp channel: the Channels Me credentials tried, then kept encrypted. |
| disconnect_channel | mcp:write OAuth connection required | Disconnect the WhatsApp channel: the credentials forgotten, the buttons already out keep working. |
| list_channel_links | mcp:read OAuth connection required | The channel links: each phrase, its scenario, its button and how many people sent it. |
| create_channel_link | mcp:write OAuth connection required | Create a channel link: a phrase that starts a scenario, its button off until the first post. |
| set_channel_link | mcp:write OAuth connection required | Turn the "Chat" button of a channel link on or off. |
| list_channel_posts | mcp:read OAuth connection required | The posts published on the channel, with their status read live. |
| prepare_channel_post | mcp:write OAuth connection required | Prepare a channel post, published to every subscriber when an administrator clicks. |
| request_channel_activation | mcp:write OAuth connection required | Ask the Messaging Me team to set up the WhatsApp channel of the workspace. |

### Ads

| Tool | Scope | What it does |
| --- | --- | --- |
| get_ads_state | mcp:read OAuth connection required | The ad account connection: the account, the Page, the currency, and the account status at Meta. |
| list_ads | mcp:read OAuth connection required | The Click-to-WhatsApp ads: their state, their Meta status, their spend and figures. |
| get_ad | mcp:read OAuth connection required | One ad and its funnel: spend, impressions, clicks, leads, qualified, not handled. |
| pause_ad | mcp:write OAuth connection required | Pause an ad: its spending stops. Publishing and resuming stay in the console. |
| set_ad_archived | mcp:write OAuth connection required | Put an ad away from the list, or bring it back; refused while it can still spend. |
| list_ad_audiences | mcp:read OAuth connection required | The custom audiences of the ad account, read at Meta, usable or not. |
| list_segment_audiences | mcp:read OAuth connection required | The audiences built from a segment, and how their push to Meta went. |
| list_ad_drafts | mcp:read OAuth connection required | The ad drafts, without their visual. |
| get_ad_draft | mcp:read OAuth connection required | One ad draft, every field, without its visual. |
| create_ad_draft | mcp:write OAuth connection required | Prepare an ad draft without a visual: an admin adds the image or video, then publishes in the console. |
| update_ad_draft | mcp:write OAuth connection required | Change an ad draft; the visual an admin added stays. |
| delete_ad_draft | mcp:write OAuth connection required | Delete an ad draft. |

### RCS

| Tool | Scope | What it does |
| --- | --- | --- |
| get_rcs_channel | mcp:read OAuth connection required | The RCS channel state: connected or not, the agent the recipients see, its status. Never the key. |
| connect_rcs_channel | mcp:write OAuth connection required | Connect the RCS channel with the provider key, tried before it is kept, encrypted, never returned. |
| disconnect_rcs_channel | mcp:write OAuth connection required | Disconnect the RCS channel: no RCS message goes out anymore, the library stays. |
| list_rcs_messages | mcp:read OAuth connection required | The RCS messages saved in the library: text, card or carousel, with their buttons. |
| create_rcs_message | mcp:write OAuth connection required | Save an RCS message in the library: a text, a card or a carousel. Nothing is sent. |
| update_rcs_message | mcp:write OAuth connection required | Replace the name and the content of an RCS message of the library. |
| delete_rcs_message | mcp:write OAuth connection required | Delete an RCS message from the library: a scenario keeps its own copy. |

### WooCommerce store

| Tool | Scope | What it does |
| --- | --- | --- |
| connect_woocommerce | mcp:write OAuth connection required | Connect a WooCommerce store: the link to the WordPress Approve screen, opened as an administrator; no key goes through Claude. |
| set_woocommerce_automation | mcp:write OAuth connection required | Turn a WooCommerce order message on or off (paid, completed), and attest the customers’ consent. |
| get_woocommerce_state | mcp:read OAuth connection required | The WooCommerce store state: connected or not, its webhooks, the consent attestation, and its two order messages. |
| preview_woocommerce_order_history | mcp:read OAuth connection required | Count, writing nothing, the paid orders of the WooCommerce store (60 days, or 24 months on Pro): already known, to attach, buyer records to create within the plan’s free places, without a record or a phone, left out. |
| import_woocommerce_order_history | mcp:write OAuth connection required | Catch up the paid orders of the WooCommerce store (60 days, or 24 months on Pro): each one joins the record of its phone, or the one created for its buyer, opted in on the strength of the merchant’s attestation, with its amount and products; no message sent. |
| get_woocommerce_order_history | mcp:read OAuth connection required | The state of the last WooCommerce orders catch-up: running, done or stopped, and its counts. |
| disconnect_woocommerce | mcp:write OAuth connection required | Disconnect the WooCommerce store: its webhooks and keys go, the messages turn off, contacts and orders stay. |

### Calendly

| Tool | Scope | What it does |
| --- | --- | --- |
| get_calendly_state | mcp:read OAuth connection required | The Calendly state: the connected accounts, their subscription, a refused token, the bookings received and ignored, and the fields the bookings fill. |

### Google Sheets

| Tool | Scope | What it does |
| --- | --- | --- |
| get_google_sheets_state | mcp:read OAuth connection required | The Google Sheets state: the connected Google account, the picked Sheets, and the tabs of a Sheet with their headers, to set the "Write to Google Sheets" action of a scenario. |

### Webhooks

| Tool | Scope | What it does |
| --- | --- | --- |
| create_webhook_endpoint | mcp:write OAuth connection required | Register the HTTPS address of the app that will receive the chosen events (signed outgoing webhook); the signing secret is shown only once. |
| list_webhook_endpoints | mcp:read OAuth connection required | The outgoing webhook endpoints, their event types and status, and the plan limit. |
| update_webhook_endpoint | mcp:write OAuth connection required | Edit an endpoint: its event types, a pause, or a new secret, shown once. |
| delete_webhook_endpoint | mcp:write OAuth connection required | Delete an endpoint and its log; to change its URL, delete it and create it again. |
| send_test_event | mcp:write OAuth connection required | Send a signed test event to an address right away, and read what the app answered. |
| get_webhook_deliveries | mcp:read OAuth connection required | An endpoint’s log: each delivery, its status, the app’s answer and the body sent. |
| replay_webhook_delivery | mcp:write OAuth connection required | Replay a finished delivery: same body, same event id. |
| replay_failed_deliveries | mcp:write OAuth connection required | Replay at once the failed deliveries of an endpoint since a date. |
| list_incoming_webhooks | mcp:read OAuth connection required | The incoming webhooks: whether they require a secret, what they file and the contacts they created; their address can only be read again in the console. |
| get_incoming_webhook | mcp:read OAuth connection required | An incoming webhook and the last content it received, on which what it files is set. |
| create_incoming_webhook | mcp:write OAuth connection required | Create an incoming webhook, the address a form, an automation tool or an app calls to write contacts. |
| update_incoming_webhook | mcp:write OAuth connection required | Change an incoming webhook; what changes what an active webhook sends goes through an admin’s click. |
| delete_incoming_webhook | mcp:write OAuth connection required | Prepare deleting an incoming webhook; nothing changes before an admin’s click, and it cannot be undone. |
| set_incoming_webhook_secret | mcp:write OAuth connection required | Set a new secret on an incoming webhook, shown only once, or prepare removing it at an admin’s click. |
| erase_incoming_webhook_payload | mcp:write OAuth connection required | Erase the last content an incoming webhook received. |

### Email

| Tool | Scope | What it does |
| --- | --- | --- |
| list_email_accounts | mcp:read OAuth connection required | The mailboxes of the “Send email” block, never their password, and the scenarios that send through them. |
| update_email_account | mcp:write OAuth connection required | Change a mailbox, and have it receive replies in the Inbox; its server and password are set in the console. |
| delete_email_account | mcp:write OAuth connection required | Prepare deleting a mailbox; nothing changes before an admin’s click. |
| test_email_account | mcp:write OAuth connection required | Send a mailbox’s test message to an address. |
| list_email_templates | mcp:read OAuth connection required | The email templates and the scenarios that send them. |
| create_email_template | mcp:write OAuth connection required | Create an email template: a subject and a body, in text or HTML. |
| update_email_template | mcp:write OAuth connection required | Change an email template; one a scenario sends changes at an admin’s click. |
| delete_email_template | mcp:write OAuth connection required | Delete an email template; one a scenario sends, at an admin’s click. |

### WhatsApp forms

| Tool | Scope | What it does |
| --- | --- | --- |
| list_whatsapp_forms | mcp:read | The WhatsApp forms, their fields, where each answer is saved, and the scenarios that send them. |
| get_whatsapp_form | mcp:read | A WhatsApp form in full: its screens and what it returns. |
| create_whatsapp_form | mcp:write OAuth connection required | Create a WhatsApp form as a draft: its screens, its questions, where each answer is saved. |
| update_whatsapp_form | mcp:write OAuth connection required | Replace a WhatsApp form draft. |
| duplicate_whatsapp_form | mcp:write OAuth connection required | Duplicate a WhatsApp form into a draft, to change a published form. |
| refresh_whatsapp_forms | mcp:write OAuth connection required | Read the forms of the WhatsApp account at Meta again. |
| publish_whatsapp_form | mcp:write OAuth connection required | Prepare publishing a WhatsApp form; nothing changes before an admin’s click. |
| delete_whatsapp_form | mcp:write OAuth connection required | Delete a WhatsApp form draft; a published form is withdrawn at an admin’s click. |

### Automations

| Tool | Scope | What it does |
| --- | --- | --- |
| list_automations | mcp:read | The automations: what triggers them, the scenario they start, and the agent actions that can trigger them. |
| create_automation | mcp:write OAuth connection required | Create an automation, always off: a trigger and the scenario it starts. |
| update_automation | mcp:write OAuth connection required | Change an automation; turning it on, or changing one that is on, happens at the click of an admin. |
| delete_automation | mcp:write OAuth connection required | Delete an automation; its scenario stays. |

### Statistics

| Tool | Scope | What it does |
| --- | --- | --- |
| get_message_stats | mcp:read | Message figures as chart-ready series: templates sent, delivered, read, failed; with the plan’s statistics, categories, exchanges, contacts and estimated cost, which can be narrowed to some campaigns or templates. |
| get_campaign_stats | mcp:read | The period’s campaigns with their estimated cost, clicks and Meta errors, archived ones included on request, or one campaign’s funnel. |
| get_ai_stats | mcp:read | AI agent figures: cost of agent turns on the credit, messages written by AI, requests opened for the team and actions triggered. |
| get_revenue_stats | mcp:read | What your WhatsApp sends brought in on the Shopify store: gross revenue per currency, its proven part, the breakdown by source, and the checkouts reminded and recovered; test orders apart. |
| get_template_stats | mcp:read | The templates sent over the period, with their category and sends, and what Meta billed: its total, the cost and volume per category, and the workspace margin. |
| get_error_stats | mcp:read | Meta errors on the campaign sends of the period, by code, with their breakdown by template and campaign. |
| list_error_contacts | mcp:read | The contacts reached by one Meta error code on the period’s campaigns: the number, the campaign and Meta’s answer. |
| get_team_performance | mcp:read | The team’s response and resolution times: median and 90th percentile, requests resolved and still open, per day and per member. |
| get_assignment_performance | mcp:read | How each person handles the conversations assigned to them: assignments received, response and closing times, with and without the time on hold, what is in progress and on hold. |
| get_roi_stats | mcp:read | The return of WhatsApp sends on the Shopify store: what the levers cost against the revenue they brought in, the ROI per source and the two cumulative curves. |
| get_reachability_stats | mcp:read | The WhatsApp reachability of shipped Shopify orders: delivered, contact deleted, no number, invalid number, pending or no deliverable message. |
| get_audit_log | mcp:read OAuth connection required | The workspace audit log: who did what and when, filterable by target, text, author or number. |
| get_scenario_stats | mcp:read | The counters of a scenario block by block over a period: sent, delivered, read, replies and clicks. |
| list_scenario_reports | mcp:read | The saved reports of My reports: their scenario and the measures they show. |
| create_scenario_report | mcp:write OAuth connection required | Save a report in My reports: a scenario and the measures to show. |
| update_scenario_report | mcp:write OAuth connection required | Rename a saved report, or replace its scenario and measures. |
| delete_scenario_report | mcp:write OAuth connection required | Delete a saved report, for the whole team. |
