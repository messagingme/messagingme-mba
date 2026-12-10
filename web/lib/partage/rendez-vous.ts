/**
 * LA PAGE DE RÉSERVATION DE L'ÉQUIPE (lot 4 du CSM virtuel, livraison 4.6 a), sous une demande au Support partie depuis la
 * console. Le serveur la tire de sa variable (`CSM_LIEN_RENDEZ_VOUS`, jamais dans le dépôt public), la pose sur l'entrée
 * du fil et la relit à l'affichage ; le panneau l'ouvre dans un autre onglet. Les trois (le démarrage, le pas, le panneau)
 * vérifient la même chose, ici : une adresse https, un hôte et au besoin un chemin, dans la longueur que le fil garde.
 */

/** La longueur qu'une entrée du fil garde d'une page de réservation. */
export const RENDEZ_VOUS_MAX = 500;

/** La page, si le panneau peut l'ouvrir ; sinon `null` (absente, pas en https, trop longue). */
export function pageDeRendezVous(lien: string | null | undefined): string | null {
  return typeof lien === 'string' && lien.length <= RENDEZ_VOUS_MAX && /^https:\/\/[^\s/]+(?:\/\S*)?$/.test(lien) ? lien : null;
}

/**
 * Le libellé du bouton, dans les deux langues de la console : le panneau l'affiche, le modèle le nomme tel quel (relecture de
 * la 4.6 a : écrit à trois endroits, il pouvait nommer un bouton qui n'existait plus).
 */
export const LIBELLE_RENDEZ_VOUS = { fr: 'Prendre rendez-vous avec l’équipe', en: 'Book a meeting with the team' } as const;
