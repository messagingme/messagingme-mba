---
description: Connect Messaging Me to ChatGPT, screen by screen: add the server, authorize it on your workspace, then ask for anything in one sentence.
slug: connect-messaging-me-to-chatgpt
traduit_de: 72c495
---
# Connect Messaging Me to ChatGPT

ChatGPT can run your Messaging Me workspace: connect your WhatsApp number, read your conversations, prepare a template or a
campaign. You give it one address, once. No key to copy.

**1. Open the server form.** On chatgpt.com or in the desktop app, open “Plugins” in the left menu. Click “+”, then “Add
custom MCP server”.

You add it on a computer, not on a phone. OpenAI decides which ChatGPT plans have this option (as of December 2026):

- **Business, Enterprise and Edu**: OpenAI announces it. The administrator of your ChatGPT account may have to open it for you.
- **Paid personal subscription**: OpenAI does not announce it, but we tried it. Messaging Me reads your conversations and
  sends your replies there.
- **Free account**: OpenAI does not announce it, and we have not tried it. See whether the option shows up.

Not there? The same address works in Claude, even with a free account, and in Codex, included in ChatGPT plans.

**2. Give the Messaging Me address.** In “Name”, type Messaging Me. In “Server URL”, paste
**https://api.messagingme.app/mcp** and choose OAuth as the authentication. Leave the rest as it is.

**3. Create the plugin.** Tick “I understand and want to continue”, then click “Create as a plugin”.

ChatGPT shows this warning for any server added by hand.

**4. Connect Messaging Me.** ChatGPT then offers to connect Messaging Me: accept. Our page opens in your browser.

**5. Authorize access to your workspace.** Continue with Google or with your email address: with no account yet, your
workspace is created at that moment, free of charge. Then click “Authorize in”, followed by the name of your workspace.

That last click matters: without it, ChatGPT has access to nothing. Only a workspace administrator can do it. The page says
what ChatGPT will be able to read and do, and what will wait for your click. It is valid for ten minutes: if it shows
“Request expired”, start again from Messaging Me in ChatGPT.

**6. Ask in one sentence.** In a chat, type “@”, pick Messaging Me, then write “Connect my WhatsApp number”. ChatGPT gives you
a link: the page asks a few questions, then opens Meta's window.

The rest is the same as from the console: see “Connect my WhatsApp number”. Everything else is asked the same way: “Show me
my latest conversations”, “Prepare an appointment reminder template”.

To approve each message before it is sent, open ChatGPT's settings, “Plugins”, then Messaging Me, and choose “Allow read-only
tools”. By default, ChatGPT also lets through the tools it considers low-risk.

**Good to know.** From ChatGPT, a plan, a credit line and a provided number are taken in the console. To remove ChatGPT's
access to your workspace: in the console, Developers, “API keys”, “Authorized applications”.
