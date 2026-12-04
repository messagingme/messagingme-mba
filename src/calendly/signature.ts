import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * LA SIGNATURE D'UN WEBHOOK CALENDLY (intégration Calendly, tâche 2 du plan `2026-12-04-integration-calendly.md`).
 * Relevé le 2026-12-04 sur developer.calendly.com (« Webhooks overview », section « Verify the signature ») :
 *   - en-tête `Calendly-Webhook-Signature: t=<horodatage unix>,v1=<hex>` ;
 *   - `v1` = HMAC-SHA256, avec la clé de signature de l'abonnement, de `"<t>." + corps brut` (les octets reçus, avant
 *     toute lecture du JSON : un JSON relu puis réécrit n'a plus les mêmes octets) ;
 *   - les exemples de Calendly refusent un horodatage de plus de 180 s.
 * 🔴 Sans clé de signature à la création, un abonnement créé avec un jeton personnel n'est PAS signé : la clé est
 * toujours fournie, et une clé vide fait refuser, jamais accepter.
 */

export const FRAICHEUR_SIGNATURE_MS = 180_000;

export type VerdictSignature = 'ok' | 'absente' | 'fausse' | 'perimee';

const HEX_SHA256 = /^[0-9a-f]{64}$/;

/** Les paires `cle=valeur` de l'en-tête ; une clé répétée garde sa dernière valeur (Calendly n'en pose qu'une). */
function lireEntete(entete: string): { t: string | null; v1: string | null } {
  let t: string | null = null;
  let v1: string | null = null;
  for (const morceau of entete.split(',')) {
    const i = morceau.indexOf('=');
    if (i <= 0) continue;
    const cle = morceau.slice(0, i).trim();
    const valeur = morceau.slice(i + 1).trim();
    if (cle === 't') t = valeur;
    if (cle === 'v1') v1 = valeur.toLowerCase();
  }
  return { t, v1 };
}

export function verifierSignatureCalendly(
  entete: string | undefined, corps: Buffer, cle: string, maintenantMs: number,
): VerdictSignature {
  if (!entete || entete.trim() === '') return 'absente';
  if (!cle) return 'fausse';
  const { t, v1 } = lireEntete(entete);
  if (!t || !/^[0-9]{1,12}$/.test(t) || !v1 || !HEX_SHA256.test(v1)) return 'fausse';
  const attendue = createHmac('sha256', cle).update(`${t}.`).update(corps).digest();
  if (!timingSafeEqual(Buffer.from(v1, 'hex'), attendue)) return 'fausse';
  // La fraîcheur se juge APRÈS la signature : un horodatage n'a de sens que signé.
  if (Math.abs(maintenantMs - Number(t) * 1000) > FRAICHEUR_SIGNATURE_MS) return 'perimee';
  return 'ok';
}
