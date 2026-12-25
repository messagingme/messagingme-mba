---
description: Create a WhatsApp message template and get it approved by Meta: the text, the variables, the validity period, the language, then submission.
slug: get-a-template-approved
traduit_de: ee31f1
---
# Create a template and get it approved

A template is a message WhatsApp validates before you are allowed to send it. It is the required route to write to
someone who has not replied to you recently.

**1. Write the message.** On the Templates screen (Content > WhatsApp menu), write the body text, then add if needed a header (text, image, video or PDF
document), a footer and buttons. A Document header can also send each contact their own PDF: see below, and
“Integrate WhatsApp with HubSpot” for a quote.

The file of an image, video or document header comes from your computer, or from the media library through “Pick
from the media library”. The text header and the footer are limited to sixty characters and do not accept a variable. Under each limited
field, a counter tells you how many characters you have left: the body accepts 1,024, a button’s text 25. A body
that is too long turns red, and the template does not go out as long as it is over. You can also create a carousel:
a shared introduction message, then two to ten cards with an image (160 characters of text each), each carrying the
same buttons.

**A PDF specific to each recipient**: a booking form, an invoice or a quote, different for each person. Create the
template with a Document header and a sample PDF, then mark it “one document per recipient”, through the API (when
creating it, or later) or by asking Claude or the console's assistant; the Templates screen shows it next to the name. Each send then carries its recipient’s PDF, 5 MB at most: your site
gives it through the API, one recipient per call, or Claude receives its address and downloads it while preparing the
send, which goes out on an administrator’s click. The sample PDF is never sent again: a send without a document is
refused, from the Inbox, a campaign or a scenario.

**A PDF your scenarios send on their own**, such as the quote attached to its reminder: when creating the template,
choose **the contact record’s PDF** in “Document sent”, then the field that holds it, of type link. For each customer,
write the address of their PDF in it: that of a file in your media library, or a public address that lasts. For each new
document, change this address or empty the field, otherwise the old PDF goes out again; a contact whose field is empty
receives nothing. The console’s assistant sets all of this up with you. One exception: such a template cannot be the first
message of a HubSpot, Shopify or WooCommerce automation.

**2. Personalise with variables.** Write a variable between double curly braces: when the message goes out, it is
replaced by what is in the contact’s record.

A contact whose field is empty does not receive the message: WhatsApp refuses a template with a missing variable,
and you find them among the campaign’s excluded recipients, with the reason.

**A link specific to each contact**: in a link button’s address, the “Variable” button inserts a field from the
record, for example an order number. Each contact lands on their own page: the field is filled in at the time of
the click, and simply removed if it is empty. An example, under the address, shows what the contact will receive.
The field goes after the site’s name, never inside it, and not in the links of a carousel’s cards.

**3. Choose the validity period.** Under the category, say how long WhatsApp tries to deliver the message before
giving up: from 12 hours to 30 days for a marketing template, from 1 to 12 hours for a utility template, and 30 days
if you leave it alone.

A message that is given up gets no delivery receipt. A promotion no longer arrives after the offer ends, a reminder
no longer after the appointment. For a marketing template, Meta only applies it to sends through its Marketing
Messages API; and if Meta changes the template’s category, the period goes back to 30 days.

**4. Choose the language and submit.** Choose the language from a list, then submit: WhatsApp usually replies within
a few minutes, sometimes a few hours, and the screen follows the status for you.

**Good to know.** Clicks on your link buttons are counted, without you having to do anything. You enter your link
normally, and the console always shows you yours. The counters are read in each campaign’s details, and in the
Performance Lab (Quantitative > Funnel). Two limits, stated plainly:
only **buttons** are tracked, not a link written in the message body; and an already approved template keeps the
address frozen at WhatsApp, so its clicks remain anonymous.

To find your way around, file your templates in folders: the tabs above the list filter, and “Move to…” files one
row or the ticked templates. A template is filed with all its languages.
