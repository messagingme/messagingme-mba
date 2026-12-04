import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp } from './outils';
import type { PgCalendlyStore, VueBranchement } from '../calendly/store.pg';
import { CHAMPS_CALENDLY } from '../calendly/fiche';

/**
 * L'INTÉGRATION CALENDLY DEPUIS CLAUDE (tâche 9 du plan `2026-12-04-integration-calendly.md`) : l'état de la carte de
 * Tools > Intégrations > Calendly (`GET /integrations/calendly`), sous les noms anglais du catalogue, et les clés des
 * champs que les RDV remplissent, pour qu'un scénario ou une automation les cite. Pro et au-delà (fonction `console`),
 * au nom d'une personne, comme la carte, réservée aux admins.
 *
 * 🔴 Ni branchement ni débranchement d'ici (`tests/parite/adresses.ts`) : le jeton personnel se colle dans la console, un
 * secret ne passe jamais par une conversation, et débrancher coupe la remontée des RDV, un geste de l'admin.
 */
export interface DepsEtatCalendly {
  /** Le MÊME magasin que la carte, passé ENTIER : ses méthodes lisent `this`. */
  magasin: Pick<PgCalendlyStore, 'branchementsDeLEspace'>;
  /** L'instance sait-elle brancher un compte ? Le MÊME calcul que la carte (`calendlyBranchable`). */
  disponible: boolean;
}

/** La vue sous les noms de l'outil ; le jeton n'y est jamais (la vue de la carte ne le porte pas). */
export function versEtatCalendly(disponible: boolean, comptes: readonly VueBranchement[]) {
  return {
    available: disponible,
    accounts: comptes.map((c) => ({
      id: c.compteId,
      name: c.nom,
      scope: c.portee,
      // « aucun » et « desactive » se lisent pareil sur la carte : la surveillance recrée l'abonnement et relit ce qui a manqué.
      subscription: c.abonnementEtat === 'actif' ? 'active' : 'restoring',
      token_refused: c.jetonRefuse,
      connected_at: c.brancheLe,
      last_booking_received_at: c.derniereReceptionLe,
      bookings_last_7_days: c.rdvSeptJours,
      ignored_bookings: c.ignores,
      last_ignored_at: c.dernierIgnoreLe,
    })),
    contact_fields: {
      booked: CHAMPS_CALENDLY.rdvPris,
      meeting_date: CHAMPS_CALENDLY.dateRdv,
      meeting_date_text: CHAMPS_CALENDLY.dateRdvLisible,
      adviser: CHAMPS_CALENDLY.conseiller,
      event_type: CHAMPS_CALENDLY.typeRdv,
      invitee_id: CHAMPS_CALENDLY.invite,
    },
  };
}

/** Ce qui reste à faire, dit à Claude d'après l'état : toujours un geste d'admin dans la console, jamais un jeton ici. */
function suite(disponible: boolean, comptes: readonly VueBranchement[]): string | null {
  if (!disponible) return 'none possible: this Messaging Me instance cannot connect Calendly';
  if (comptes.length === 0) {
    return 'an admin connects Calendly in the console, Tools > Integrations > Calendly, with a personal access token created in '
      + 'Calendly; never ask for the token in this conversation';
  }
  if (comptes.some((c) => c.jetonRefuse)) {
    return 'an admin pastes a new personal access token of the same Calendly account in the console, Tools > Integrations > Calendly';
  }
  return null;
}

export const OUTILS_CALENDLY: OutilMcp[] = [
  {
    ...ficheOutilMcp('get_calendly_state'),
    fonction: 'console',
    description:
      'Tells whether Calendly is connected to the workspace (never the token): each Calendly account, its scope '
      + '(organization: an admin token that covers all the advisers; user: one adviser), its booking subscription (active, '
      + 'or restoring: recreated within fifteen minutes and what was missed is read again), whether Calendly refused its '
      + 'token, the last booking received, the bookings recorded in this workspace over seven days, and the bookings that '
      + 'matched no contact (the Calendly link did not go out in a Messaging Me link button). A booking is matched to a '
      + 'contact only when the Calendly link reached them in the link button of a scenario quick message or of a template. '
      + 'contact_fields gives the keys of the contact fields the bookings fill (booked "Oui" or "Non", meeting date, the '
      + 'date written out, adviser, event type, invitee id), to cite in templates and scenarios. With an account connected, '
      + 'create_automation takes the kinds calendly_rdv_pris, calendly_rdv_deplace and calendly_rdv_annule, and a reminder '
      + 'before the meeting is an avant_date automation on the meeting_date field. Connecting or disconnecting an account '
      + 'is an admin\'s gesture in the console, never here: next_step says what is left to do.',
    annotations: { title: 'Read the Calendly connection', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const comptes = await deps.calendly.magasin.branchementsDeLEspace(tenantId);
      return { ...versEtatCalendly(deps.calendly.disponible, comptes), next_step: suite(deps.calendly.disponible, comptes) };
    },
  },
];
