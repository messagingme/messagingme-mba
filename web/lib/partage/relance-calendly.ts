/**
 * LA RELANCE DES INVITÉS QUI N'ONT PAS RÉSERVÉ (`calendly_sans_rdv`, pilote Calendly du CSM) : les bornes de son délai. La
 * route et le balayage (`src/calendly/relance.ts`) les appliquent, l'écran Automation les propose et les dit : écrites
 * ici une fois, pour qu'un délai accepté par l'écran ne soit jamais refusé par la route.
 */

/** Plancher du délai : une relance plus rapide qu'une réservation n'a pas de sens, et la grâce ne la couvrirait plus. */
export const RELANCE_DELAI_MIN_MINUTES = 5;
/** Plafond du délai : au-delà d'un mois, ce n'est plus une relance. */
export const RELANCE_DELAI_MAX_MINUTES = 30 * 24 * 60;
