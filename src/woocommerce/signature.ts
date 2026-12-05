import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * La signature d'un webhook WooCommerce (`X-WC-Webhook-Signature`) : le HMAC SHA-256 du CORPS BRUT, en base64, avec le
 * secret que NOUS avons donné à la création du webhook (plan 2026-12-05, lot 1, tâche 2).
 *   - 🔴 sur le corps brut, tel que reçu : un JSON relu puis réécrit n'a plus les mêmes octets ;
 *   - comparaison à temps constant, sur les octets décodés ;
 *   - WooCommerce ne signe aucun horodatage : le rejeu se borne par la réservation des événements (lot 2), pas ici.
 */
export function verifierSignatureWoo(brut: Buffer, entete: string | undefined, secret: string): boolean {
  // Un secret vide signerait avec une clé que tout le monde connaît : refus, jamais une vérification.
  if (!secret || !entete || !/^[A-Za-z0-9+/]{43}=$/.test(entete)) return false;
  const attendue = createHmac('sha256', secret).update(brut).digest();
  return timingSafeEqual(Buffer.from(entete, 'base64'), attendue);
}

/**
 * Le PING que WooCommerce envoie à la création d'un webhook : un corps de formulaire `webhook_id=<n>`, SANS signature.
 * S'il ne reçoit pas un 2xx, WooCommerce refuse de créer le webhook. Il ne porte rien : on y répond 200 sans rien faire.
 */
export function estPingWoo(brut: Buffer, typeDeContenu: string | undefined): boolean {
  if (!typeDeContenu || !/^application\/x-www-form-urlencoded\b/i.test(typeDeContenu)) return false;
  return brut.length <= 40 && /^webhook_id=[0-9]+$/.test(brut.toString('latin1'));
}
