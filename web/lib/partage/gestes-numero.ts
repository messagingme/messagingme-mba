/**
 * CE QUE DÉLIER LE NUMÉRO COUPE, et les étapes de sa déconnexion qui se jouent chez Meta : un seul texte pour la
 * confirmation de l'Accueil et pour la page du oui où Claude prépare le geste (B10, livraison 6d). En français et en
 * anglais, dans l'ordre de la confirmation.
 *
 * 🔴 « Le RCS et les e-mails continuent » était inexact des deux côtés (relecture du 2026-09-25) : une campagne RCS dont
 * le repli est WhatsApp passe ENTIÈRE en pause (`PgNumeroDelieStore.delier`), et un scénario ne démarre pas s'il doit
 * envoyer par WhatsApp, e-mails compris (`runFrom`).
 */
export const LIGNES_DELIEMENT: ReadonlyArray<readonly [string, string]> = [
  ['Plus aucun message WhatsApp ne part de cet espace : campagnes, scénarios, Inbox et API.', 'No WhatsApp message goes out of this workspace anymore: campaigns, scenarios, Inbox and API.'],
  ['Les campagnes en cours ou programmées qui ont un étage WhatsApp, repli compris, passent en pause. Les campagnes uniquement RCS continuent.', 'Running or scheduled campaigns with a WhatsApp stage, fallback included, are paused. RCS-only campaigns keep going.'],
  ['Un scénario s’arrête à son premier envoi WhatsApp ; un scénario sans WhatsApp (e-mail ou RCS seuls) continue.', 'A scenario stops at its first WhatsApp send; a scenario without WhatsApp (email or RCS only) keeps going.'],
  ['Une campagne « Au fil de l’eau » n’inscrit personne pendant ce temps : les contacts arrivés entre-temps ne seront pas repris au retour.', 'An “Au fil de l’eau” (live feed) campaign enrolls no one in the meantime: contacts who arrive then will not be picked up when the number is relinked.'],
  ['Les messages reçus sur ce numéro ne sont plus enregistrés.', 'Messages received on this number are no longer recorded.'],
  ['Rien ne change chez Meta : si l’agent de Meta est allumé, il continue de répondre. L’historique reste, et le numéro se relie d’un clic.', 'Nothing changes at Meta: if Meta’s agent is on, it keeps answering. History stays, and the number relinks in one click.'],
];

/** Les étapes de la déconnexion qui se jouent chez Meta : en échec, l'agent de Meta peut encore répondre sur ce numéro. */
export const ETAPES_CHEZ_META: readonly string[] = ['mba_eteint', 'mba_liste', 'waba_desabonne'];

/** Ce que la console dit d'une déconnexion dont une étape chez Meta a échoué. */
export const META_N_A_PAS_TOUT_ACCEPTE: readonly [string, string] = [
  'Meta n’a pas tout accepté : l’agent de Meta peut encore répondre sur ce numéro, ou Messaging Me rester abonné à votre compte. Notre équipe est prévenue et termine chez Meta ; vous pouvez aussi retirer l’app dans le Business Manager de Meta.',
  'Meta did not accept everything: Meta’s agent may still answer on this number, or Messaging Me may stay subscribed to your account. Our team is notified and will finish at Meta; you can also remove the app in Meta’s Business Manager.',
];
