import { echelleDe } from '../../web/lib/marque';
import type { MessageResend } from '../support/resend';

/**
 * AU NOM DE QUI PART UN E-MAIL (marque blanche, lot 2). `null` : au nôtre. Sinon celui de l'agence qui tient l'espace : son nom,
 * son logo, sa couleur, et une adresse d'expéditeur sous le domaine neutre.
 */
export interface Signature {
  nom: string;
  /** `null` : l'agence n'a aucune marque servie, l'e-mail reste neutre. */
  couleur: string | null;
  /** L'adresse complète du logo, sous le domaine neutre. */
  logo: string | null;
  /** Où répond une personne, et où va une demande de support. */
  support: string | null;
  /** Le domaine neutre : jamais une adresse à nous dans l'en-tête. */
  domaine: string;
}

const NOTRE_NOM = 'Messaging Me';
export const auNomDe = (texte: string, s: Signature | null): string => (s === null ? texte : texte.replaceAll(NOTRE_NOM, () => s.nom));

/** L'en-tête `From`. 🔴 Le nom est saisi par l'agence : sans guillemet, chevron ni saut de ligne, il ne peut pas en sortir. */
export function expediteur(s: Signature): string {
  return `"${s.nom.replace(/["\\<>\p{Cc}]/gu, ' ').trim()}" <ne-pas-repondre@${s.domaine}>`;
}

/** Le même message, signé par l'agence ; ses réponses vont à son support. */
export function signerParLAgence(message: MessageResend, s: Signature): MessageResend & { from: string } {
  return { ...message, from: expediteur(s), ...(message.replyTo === undefined && s.support !== null ? { replyTo: s.support } : {}) };
}

/** La couleur des boutons, assez foncée pour un texte blanc (`echelleDe`), en hexadécimal : Outlook ne lit pas `rgb()`. */
export function couleurDesBoutons(s: Signature): string {
  if (s.couleur === null) return '#374151';
  return `#${echelleDe(s.couleur)[600]!.split(' ').map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Un refus d'offre, chez le client d'une agence : elle tient sa formule, il n'achète rien ici. La phrase qui donne NOTRE page de
 * l'offre tombe, avec elle. `adresse` est celle que porte le refus (`upgradeUrl`).
 */
export function porteUneOffre(corps: unknown): corps is { error: string; upgradeUrl: string } {
  const c = corps as { error?: unknown; upgradeUrl?: unknown } | null;
  return typeof c === 'object' && c !== null && typeof c.error === 'string' && typeof c.upgradeUrl === 'string';
}

export function refusChezLAgence<T extends { error: string; upgradeUrl: string }>(corps: T, laConsole: string): T {
  const phrases = corps.error.split(/(?<=\.)\s+/).filter((p) => !p.includes(corps.upgradeUrl));
  return { ...corps, error: [...phrases, 'Voyez avec votre agence.'].join(' '), upgradeUrl: `${laConsole}/offre` };
}
