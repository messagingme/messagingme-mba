/**
 * CE QUE LA PAGE D'AUTORISATION DIT EN CLAIR (`components/CapacitesConsentement.tsx`), avant la liste complète qu'on déplie.
 *
 * 🔴 C'EST UN CONSENTEMENT : chaque mot désigne des outils du serveur MCP, et `tests/consentement-outils.test.ts` les nomme
 * un par un. Un outil qui passe au clic d'un administrateur, ou qui cesse d'y passer, y rend la phrase rouge.
 *
 * Ce qu'il faut garder exact :
 * - `lire` ne promet ni les mots de passe ni les clés : aucun outil ne les relit ;
 * - `agir` nomme ce qui se fait sans clic et surprendrait : supprimer des contacts ou des modèles, débrancher un outil, allumer
 *   les messages automatiques d'une boutique ou de HubSpot, créer une clé d'API, dépenser le crédit IA ;
 * - `clic` dit ses deux exceptions : ces messages automatiques et cette clé envoient sans lui ;
 * - `achat` nomme le passage entre Solo et Pro, que `subscribe_pro` fait sur la carte de l'abonnement, sans page de paiement.
 */
export const PHRASES_CONSENTEMENT: Record<'lire' | 'agir' | 'clic' | 'achat', readonly [string, string]> = {
  lire: [
    'votre espace : conversations, contacts, modèles, campagnes, scénarios, agents IA, réglages et chiffres. Jamais vos mots de passe ni vos clés d’API.',
    'your workspace: conversations, contacts, templates, campaigns, scenarios, AI agents, settings and figures. Never your passwords or your API keys.',
  ],
  agir: [
    'répondre à un client, gérer et supprimer vos contacts, créer et supprimer des modèles, publier des scénarios, préparer des campagnes, régler vos agents IA (chaque essai est débité de votre crédit IA), brancher ou débrancher vos outils, allumer les messages automatiques de votre boutique ou de HubSpot, créer une clé d’API et régler votre espace.',
    'reply to a customer, manage and delete your contacts, create and delete templates, publish scenarios, prepare campaigns, configure your AI agents (each test is charged to your AI credit), connect or disconnect your tools, turn on the automatic messages of your store or HubSpot, create an API key and configure your workspace.',
  ],
  clic: [
    'L’envoi d’une campagne, ou d’un modèle à un client, attend votre clic dans la console, sauf ces messages automatiques et ce qui part avec une clé d’API.',
    'Sending a campaign, or a template to a customer, waits for your click in the console, except those automatic messages and what is sent with an API key.',
  ],
  achat: [
    'Un achat attend ce clic ou votre paiement, sauf un passage entre Solo et Pro, débité sur votre carte enregistrée.',
    'A purchase waits for that click or for your payment, except a move between Solo and Pro, charged to your saved card.',
  ],
};

/**
 * L'application voit-elle de quoi acheter ? Le serveur masque ces outils tous ensemble. `undefined`, l'API ne l'a pas dit :
 * la page se tait plutôt que d'annoncer un achat que l'application ne peut peut-être pas faire.
 */
export function annonceUnAchat(outilsMasques: readonly string[] | undefined): boolean {
  return outilsMasques !== undefined && !outilsMasques.includes('subscribe_pro');
}
