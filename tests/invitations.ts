import type { PlaceDuJour } from '../src/agences/plafond-invitations';

/**
 * LA PLACE DU JOUR D'UNE INVITATION, EN DEUX ADAPTATEURS NOMMÉS (`src/agences/plafond-invitations.ts`).
 *
 * `placeDuJour` est REQUISE dans le geste d'invitation : absente, une invitation au nom d'une agence partirait sans être
 * comptée. Une fixture qui ne parle pas du plafond passe `sansPlafondDuJour`, ce qui DIT son hypothèse : l'espace n'est
 * celui d'aucune agence, ou la place est prise.
 */
export const sansPlafondDuJour: PlaceDuJour = async () => null;

/** Le plafond est plein. C'est CELUI-CI qui prouve que le geste refuse, sans compte créé ni e-mail parti. */
export const plafondDuJourPlein: PlaceDuJour = async () => ({ max: 50, attenteS: 3_600 });
