/**
 * L'instant du dernier message HORS e-mail d'une conversation `c`. Un e-mail fait remonter la conversation dans l'Inbox
 * (`last_message_at`), et pose `email_dernier_le` au même instant, dans la même instruction : égaux, le dernier « message » est un
 * e-mail, et le vrai se lit dans `conversation_messages`. 🔴 À employer partout où `last_message_at` veut dire « le client a écrit
 * sur WhatsApp » (les relances et l'Inbox de HubSpot), sinon chaque e-mail y passerait pour un message.
 */
export const dernierMessageHorsEmail = (c: string): string => `(case when ${c}.email_dernier_le is not distinct from ${c}.last_message_at
        then (select max(m.created_at) from conversation_messages m where m.conversation_id = ${c}.id)
        else ${c}.last_message_at end)`;
