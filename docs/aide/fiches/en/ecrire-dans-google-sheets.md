---
description: Your scenarios write a contact's row in a Sheet of your Drive: connect Google, pick the Sheet, then the "Write to Google Sheets" action.
slug: write-to-google-sheets
traduit_de: 962980
---
# Write to Google Sheets

Your scenarios write a contact's row in a Sheet of your Drive: their fields, the summary of their conversation, the date.
Their row is found by their phone number, and is updated on the next pass.

Before you start, write your column headers on the first row of the tab, in Google Sheets: one column for the phone, then
the ones to fill (First name, Program, Summary, Date…).

**1. Connect Google.** In Tools > Integrations, expand Google Sheets, then "Connect Google". Pick the account in Google's
window and accept access. Messaging Me only opens the files you pick for it: nothing else in your Drive. Connect the
account in each workspace that writes to a Sheet: the same account can serve several workspaces.

**2. Pick the Sheet.** In the same card, "Add a Sheet" opens Google's file picker: pick your Sheet. Only the member who
connected the account opens the picker, since it shows their Drive.

**3. Set up the action.** In a scenario, add an Action block, then "Write to Google Sheets". Pick the Sheet, the tab and
the phone column, then, under each header, what is written there: a contact field, a computed value (phone, date written,
conversation summary, workspace name) or a fixed text.

**Good to know.** "Update the contact's row, or add it" keeps one row per contact; "Add a row on every pass" adds one each
time. Columns are found by their header: move them or add some without touching the scenario, but a renamed header stops
the write, and the reason goes to the error log. The scenario does not wait: the row is written a few seconds later. A
Sheet shared by several workspaces takes a workspace column: the row is then found by phone and workspace. A row written
in your Sheet is not erased when a contact is deleted: it lives in your Drive. Disconnecting stops every write; your files
stay in your Drive.
