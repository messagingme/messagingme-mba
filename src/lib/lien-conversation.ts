import { config } from '../config';

/**
 * L'ADRESSE D'UNE CONVERSATION DANS L'INBOX, quand elle SORT de la console (2026-12-01, plan
 * `docs/superpowers/plans/2026-12-01-lien-conversation.md`) : le champ `lien_conversation` de la fiche, l'e-mail de
 * passage à l'équipe, la tâche HubSpot, l'analyse poussée au connecteur. Un seul endroit.
 *
 * 🔴 ELLE PORTE L'ESPACE (`e`). Un lien copié dans un CRM ou un e-mail est ouvert par quelqu'un qui peut être connecté à
 * un AUTRE de ses espaces : sans `e`, l'Inbox ne trouvait pas le fil et ne disait rien. Avec, elle bascule d'espace
 * (`web/app/inbox/page.tsx`). Un lien d'un écran de la console reste relatif et sans `e` : il est cliqué dans la session
 * qui l'affiche. ⚠️ Sauf l'écran d'un outil MCP (`ECRANS.conversation`), ouvert depuis Claude : contrat commun du CSM,
 * il n'a pas encore l'espace (`todo.md`). `tests/lien-conversation.test.ts` tient la liste de ces exceptions.
 */

/** Le chemin dans la console : `/inbox?c=<fil>&e=<espace>`. */
export function cheminConversation(tenantId: string, conversationId: string): string {
  return `/inbox?c=${encodeURIComponent(conversationId)}&e=${encodeURIComponent(tenantId)}`;
}

/** L'adresse complète, sur la base de la console (`APP_URL`), sans `/` final doublé. */
export function lienConversation(base: string, tenantId: string, conversationId: string): string {
  return `${base.trim().replace(/\/+$/, '')}${cheminConversation(tenantId, conversationId)}`;
}

/**
 * La console de chaque espace, lisible sans attendre : les lectures de fiches composent ces liens ligne par ligne. Celle de
 * l'instance tant que rien n'est posé ; `AdressesDesEspaces.suivre` y met celle de l'agence pour ses marchands (marque blanche).
 */
let consoleDe: (tenantId: string) => string = () => config.APP_URL;
export const poserConsoleDesEspaces = (f: (tenantId: string) => string): void => { consoleDe = f; };

/**
 * L'adresse sur la console de CETTE instance (`APP_URL`, la base des liens d'e-mail) : celle que le socle câble pour
 * les e-mails, HubSpot et le connecteur, et que les lectures de fiche posent dans `lien_conversation`.
 */
export function lienConversationConsole(tenantId: string, conversationId: string): string {
  return lienConversation(consoleDe(tenantId), tenantId, conversationId);
}
