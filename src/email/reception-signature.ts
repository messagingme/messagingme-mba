import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * LA SIGNATURE D'UN E-MAIL REÇU. Le Worker de Cloudflare (`ops/cloudflare/reception-email/worker.js`) signe chaque message qu'il nous
 * poste : l'instant, le destinataire, l'expéditeur et l'empreinte du corps, une ligne chacun, en HMAC SHA-256.
 *
 * 🔴 Vérifiée avant que le message ne soit lu. Les deux adresses de l'enveloppe ne valent qu'après elle.
 */

/** 15 Mo, comme `TAILLE_MAX` du Worker : au-delà, l'expéditeur reçoit un refus lisible. */
export const TAILLE_EMAIL_MAX = 15 * 1024 * 1024;

export const TOLERANCE_SIGNATURE_EMAIL_S = 300;

/** L'enveloppe du message : à qui le serveur de l'expéditeur l'a remis, et au nom de qui. */
export interface EnveloppeEmail { destinataire: string; expediteur: string }

const lireAdresse = (encodee: string): string | null => {
  try { return decodeURIComponent(encodee); } catch { return null; }
};

/**
 * LA CLÉ DE LA PORTE : l'instant et le destinataire, signés. Elle se vérifie sur les en-têtes, AVANT de lire le corps : sans elle,
 * n'importe qui ferait lire 15 Mo à l'API pour un refus, et avec elle une adresse inconnue se refuse sans rien lire. Rend le
 * destinataire, ou `null`. Elle ne remplace pas la signature, qui seule couvre le message et son expéditeur.
 */
export function verifierPorteEmail(
  entetes: { instant?: string; destinataire?: string; porte?: string }, secret: string, maintenantMs: number,
): string | null {
  const { instant, destinataire, porte } = entetes;
  if (!secret || !instant || !destinataire || !porte || !/^\d{1,12}$/.test(instant) || !/^[0-9a-f]{64}$/.test(porte)) return null;
  const attendue = createHmac('sha256', secret).update(`porte\n${instant}\n${destinataire}`, 'utf8').digest();
  if (!timingSafeEqual(attendue, Buffer.from(porte, 'hex'))) return null;
  if (Math.abs(maintenantMs / 1000 - Number(instant)) > TOLERANCE_SIGNATURE_EMAIL_S) return null;
  return lireAdresse(destinataire);
}

/** L'enveloppe si la signature est la nôtre et a moins de cinq minutes, sinon `null`. Secret vide : tout est refusé. */
export function verifierSignatureEmail(
  brut: Buffer,
  entetes: { instant?: string; destinataire?: string; expediteur?: string; signature?: string },
  secret: string,
  maintenantMs: number,
): EnveloppeEmail | null {
  const { instant, destinataire, expediteur, signature } = entetes;
  // Un expéditeur vide est légitime : c'est l'enveloppe d'un avis de non-remise.
  if (!secret || !instant || !destinataire || expediteur === undefined || !signature) return null;
  if (!/^\d{1,12}$/.test(instant) || !/^[0-9a-f]{64}$/.test(signature)) return null;
  const empreinte = createHash('sha256').update(brut).digest('hex');
  const attendue = createHmac('sha256', secret).update(`${instant}\n${destinataire}\n${expediteur}\n${empreinte}`, 'utf8').digest();
  if (!timingSafeEqual(attendue, Buffer.from(signature, 'hex'))) return null;
  if (Math.abs(maintenantMs / 1000 - Number(instant)) > TOLERANCE_SIGNATURE_EMAIL_S) return null;
  const a = lireAdresse(destinataire);
  const de = lireAdresse(expediteur);
  return a === null || de === null ? null : { destinataire: a, expediteur: de };
}
