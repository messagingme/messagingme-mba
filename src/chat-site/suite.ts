import { CROCKFORD, chaineAleatoire } from '../lib/jeton-aleatoire';

/**
 * LE MESSAGE QUI FAIT CONTINUER SUR WHATSAPP la conversation d'un visiteur du site. C'est lui qui l'envoie, déjà écrit par le lien
 * de l'icône : son numéro est prouvé, sa fenêtre de 24 heures s'ouvre, et rien n'est à payer.
 *
 * Le code dit quelle conversation continuer. 🔴 Il ne vaut qu'une fois, un jour, dans son espace (`suite.pg.ts`) : qui l'envoie
 * depuis son téléphone reçoit la conversation du site.
 */
const TAILLE = 8;

export type LangueDuSite = 'fr' | 'en';

export function nouveauCodeDeSuite(): string {
  return chaineAleatoire(TAILLE, CROCKFORD);
}

const PHRASE: Record<LangueDuSite, string> = {
  fr: 'Je continue ici ma conversation',
  en: 'I’m continuing my conversation here',
};

/** Le message prêt à envoyer, tel que le visiteur le voit dans WhatsApp : son code en capitales, coupé en deux. */
export function messageDeSuite(code: string, langue: LangueDuSite): string {
  const lisible = code.toUpperCase();
  return `${PHRASE[langue]} (${lisible.slice(0, TAILLE / 2)}-${lisible.slice(TAILLE / 2)})`;
}

const LETTRE = '[0-9a-hjkmnp-tv-z]';
const CODE = new RegExp(`\\((${LETTRE}{${TAILLE / 2}})-(${LETTRE}{${TAILLE / 2}})\\)`, 'i');

/**
 * Le code que porte ce texte, ou `null` : le filtre du chemin chaud, lu sur chaque message WhatsApp reçu. Il ne juge que la forme
 * du code et de ses parenthèses, jamais la phrase : le visiteur peut la compléter, ou l'avoir reçue dans une autre langue.
 */
export function lireCodeDeSuite(texte: string | null): string | null {
  const lu = CODE.exec(texte ?? '');
  return lu ? `${lu[1]}${lu[2]}`.toLowerCase() : null;
}
