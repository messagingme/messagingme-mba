/**
 * 🔴 OÙ UN RENVOI PART SEUL (lot 1 du CSM virtuel, B10, livraison 5a, relecture). Renvoyer à un destinataire en échec le
 * remet en attente, puis enfile un run de SA campagne : or un run envoie TOUTE l'attente de la campagne, et il repasse en
 * cours un brouillon ou une campagne programmée (`run-job.ts` ne refuse que la pause, l'arrêt d'une campagne au fil de
 * l'eau et, depuis la relecture de la 8d de B10, l'échec). Un clic qui annonce UN message en aurait fait partir des
 * milliers. Un renvoi n'est donc ouvert que sur une campagne en cours (son attente part de toute façon) ou terminée (il
 * n'y reste que lui), hors campagne au fil de l'eau terminée, c'est-à-dire arrêtée, d'où rien ne part plus. Le bouton
 * « Corriger + renvoyer » de la console, le oui de Claude et sa reprise passent tous par cette règle
 * (`resetRecipientForRetry`, et le relevé du oui).
 */
export function renvoiOuvert(statut: string, webhookId: string | null): boolean {
  return statut === 'running' || (statut === 'completed' && webhookId === null);
}

/**
 * La même règle en SQL, sur une campagne aliasée `c` : celle des relances automatiques (le réessai d'un 131049 ou d'un
 * 131026 et la bascule d'étage, relecture de la livraison 9e de B10), dont le run enverrait lui aussi toute l'attente
 * d'un brouillon, d'une campagne programmée (avant l'heure choisie) ou en pause (et une pause levée des semaines plus
 * tard ferait partir un réessai hors de toute borne d'âge). Tenue égale à `renvoiOuvert`, statut par statut, au banc
 * (`tests/integration/relance-131049.integration.test.ts`).
 */
export const RENVOI_OUVERT_SQL = `(c.status = 'running' or (c.status = 'completed' and c.webhook_id is null))`;

/** Pourquoi un renvoi est refusé, dit à la personne avec ce qu'elle peut faire à la place. */
export function raisonDuRenvoiFerme(statut: string, webhookId: string | null): string {
  if (statut === 'paused') return 'la campagne est en pause : reprenez-la d’abord, puis renvoyez';
  if (statut === 'draft' || statut === 'scheduled') return 'la campagne n’est pas lancée : un renvoi la ferait partir entière, lancez-la d’abord';
  if (statut === 'completed' && webhookId !== null) return 'la campagne au fil de l’eau est arrêtée : plus rien n’en part';
  return 'la campagne a échoué : plus rien n’en part';
}
