/**
 * LE VISITEUR EST-IL LÀ, ET SUR QUELLE PAGE : ce que son panneau en dit à chaque relecture, ouvert ou fermé, et que l'Inbox montre.
 * Rien ne se lit d'un visiteur qui n'a jamais écrit : sans jeton, son panneau ne relit pas.
 */

/** Vu depuis moins longtemps que ça, il est « en ligne » : deux relectures d'un panneau fermé (trente secondes) et de quoi en perdre une. */
export const EN_LIGNE_MS = 75_000;
/** Une relecture ne réécrit pas une présence plus fraîche que ça, sauf s'il a changé de page. */
export const PRESENCE_MS = 20_000;
const PAGE_MAX = 200;

/**
 * Le chemin de la page où il est, tel que l'équipe le lira ; `null` : il ne l'a pas dit, ou ce n'en est pas un. 🔴 Ni ce qui suit « ? »
 * ni ce qui suit « # » ne se garde : un site y met des jetons et des adresses.
 */
export function pageDuVisiteur(entete: unknown): string | null {
  if (typeof entete !== 'string' || !entete.startsWith('/')) return null;
  const chemin = entete.replace(/[?#].*$/s, '');
  let lisible = chemin;
  try {
    lisible = decodeURI(chemin);
  } catch {
    // Un chemin mal encodé se montre tel que le site l'écrit.
  }
  return Array.from(lisible.replace(/\p{C}/gu, '')).slice(0, PAGE_MAX).join('');
}
