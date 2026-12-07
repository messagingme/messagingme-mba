import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp } from './outils';
import type { PgCalendlyStore, VueBranchement } from '../calendly/store.pg';
import { CHAMPS_CALENDLY } from '../calendly/fiche';
import type { EtatRelance, PgRelancesCalendlyStore, ResumeRelances } from '../calendly/relances.pg';
import type { MotifIgnore, MotifSuspension } from '../calendly/relance';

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
  /** Les relances des invités sans RDV (pilote Calendly du CSM, lot A) : le magasin ENTIER, ses méthodes lisent `this`. */
  relances: Pick<PgRelancesCalendlyStore, 'resume'>;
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

/** Les états d'une relance sous les noms de l'outil. */
const ETAT_DE_RELANCE: Readonly<Record<EtatRelance, string>> = {
  publiee: 'queued', relancee: 'sent', non_partie: 'not_started', ignoree: 'skipped', suspendue: 'suspended', abandonnee: 'abandoned',
};
/** Les motifs sous les noms de l'outil ; un motif ajouté sans sa ligne ne compile pas. */
const MOTIF_DE_RELANCE: Readonly<Record<MotifIgnore | MotifSuspension, string>> = {
  fiche_inconnue: 'unknown_contact', contact_bloque: 'blocked_contact', desabonne: 'unsubscribed',
  a_reserve: 'booked_since_invitation', rdv_en_cours: 'meeting_active', deja_relance: 'already_followed_up',
  hors_offre: 'plan_without_calendly', aucun_compte: 'no_calendly_account', jeton_refuse: 'token_refused',
  abonnement_inactif: 'subscription_inactive', rattrapage_en_cours: 'catch_up_pending', livraisons_en_retard: 'deliveries_delayed',
  calendly_injoignable: 'calendly_unreachable',
};
const motifDeRelance = (m: string | null): string | null => (m === null ? null : (MOTIF_DE_RELANCE as Readonly<Record<string, string>>)[m] ?? m);

/** Les décisions des relances (`calendly_sans_rdv`) sous les noms de l'outil. */
export function versRelances(r: ResumeRelances) {
  return {
    last_7_days: r.parEtat.map((l) => ({ state: ETAT_DE_RELANCE[l.etat], reason: motifDeRelance(l.motif), count: l.nombre })),
    to_check: r.aRegarder.map((l) => ({
      automation_id: l.automationId,
      automation_name: l.automationNom,
      contact_id: l.contactId,
      contact_name: l.contactNom,
      invited_at: l.invitationLe,
      due_at: l.echeanceLe,
      state: ETAT_DE_RELANCE[l.etat],
      reason: motifDeRelance(l.motif),
      attempts: l.tentatives,
      decided_at: l.decideLe,
    })),
  };
}

const SEPT_JOURS_MS = 7 * 86_400_000;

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
      + 'create_automation takes the kinds calendly_rdv_pris, calendly_rdv_deplace and calendly_rdv_annule, a reminder '
      + 'before the meeting is an avant_date automation on the meeting_date field, and the follow-up of the contacts who did not '
      + 'book is a calendly_sans_rdv automation (a delay after the invitation block of a scenario was sent). follow_ups tells '
      + 'what those follow-ups decided over seven days, by state (queued, sent, not_started: refused by the common start, '
      + 'skipped, suspended, abandoned) and reason (skipped: booked_since_invitation, meeting_active (booked and upcoming), '
      + 'unsubscribed, blocked_contact, unknown_contact, already_followed_up (one follow-up per contact and automation until '
      + 'they book); suspended while the Calendly state is unknown, read '
      + 'again every minute: token_refused, subscription_inactive, catch_up_pending, deliveries_delayed, calendly_unreachable, '
      + 'plan_without_calendly, no_calendly_account; abandoned after the delay of the follow-up, between one hour and 24 hours '
      + 'after the due time), and to_check lists the last ones to look at (a queued one with no outcome after fifteen minutes '
      + 'included). Only bookings made through a Messaging Me link button, with an adviser and an event type the connected '
      + 'accounts cover, count: someone who booked another way is followed up. Connecting or disconnecting an account is an admin\'s gesture in the console, never here: next_step says what is '
      + 'left to do.',
    annotations: { title: 'Read the Calendly connection', readOnlyHint: true, openWorldHint: false },
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps: DepsMcp, tenantId) {
      const comptes = await deps.calendly.magasin.branchementsDeLEspace(tenantId);
      const relances = await deps.calendly.relances.resume(tenantId, new Date(Date.now() - SEPT_JOURS_MS));
      return {
        ...versEtatCalendly(deps.calendly.disponible, comptes),
        follow_ups: versRelances(relances),
        next_step: suite(deps.calendly.disponible, comptes),
      };
    },
  },
];
