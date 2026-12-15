import { describe, it, expect } from 'vitest';
import { OUTILS_CALENDLY } from '../src/mcp/outils-calendly';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import type { VueBranchement } from '../src/calendly/store.pg';
import { CHAMPS_CALENDLY } from '../src/calendly/fiche';
import { calendlyBranchable } from '../src/calendly/branchement';
import type { ResumeRelances } from '../src/calendly/relances.pg';

/**
 * L'OUTIL D'ÉTAT CALENDLY DE CLAUDE (tâche 9 du plan `2026-12-04-integration-calendly.md`) : la vue de la carte sous les
 * noms de l'outil, les clés des champs que les RDV remplissent, et la suite à faire, toujours un geste d'admin dans la
 * console. Sa fonction d'offre (`console`) et ses annotations sont tenues par `tests/mcp-serveur.test.ts`.
 */
const T = '11111111-1111-4111-8111-111111111111';
const outil: OutilMcp = OUTILS_CALENDLY.find((o) => o.nom === 'get_calendly_state')!;
const personne = { userId: 'u1' };

const compte = (c: Partial<VueBranchement> = {}): VueBranchement => ({
  compteId: '22222222-2222-4222-8222-222222222222', nom: 'École Pigier', portee: 'organization', abonnementEtat: 'actif',
  jetonRefuse: false, brancheLe: '2026-12-04T10:00:00.000Z', derniereReceptionLe: null, rdvSeptJours: 0, ignores: 0,
  dernierIgnoreLe: null, ...c,
});

/** Un magasin dont la méthode lit `this`, comme le vrai : un câblage qui la détacherait la ferait échouer ici. */
class MagasinEnMemoire {
  appels: string[] = [];
  constructor(private readonly comptes: VueBranchement[]) {}
  async branchementsDeLEspace(tenantId: string): Promise<VueBranchement[]> {
    this.appels.push(tenantId);
    return this.comptes;
  }
}

/** Les relances, en mémoire, dont la méthode lit `this` comme le vrai magasin. */
class RelancesEnMemoire {
  depuis: Date[] = [];
  constructor(private readonly r: ResumeRelances) {}
  async resume(_tenantId: string, depuis: Date): Promise<ResumeRelances> {
    this.depuis.push(depuis);
    return this.r;
  }
}

function monter(comptes: VueBranchement[], disponible = true, resume: ResumeRelances = { parEtat: [], aRegarder: [] }) {
  const magasin = new MagasinEnMemoire(comptes);
  const relances = new RelancesEnMemoire(resume);
  return { magasin, relances, deps: { calendly: { magasin, relances, disponible } } as unknown as DepsMcp };
}

type Etat = {
  available: boolean; next_step: string | null; contact_fields: Record<string, string>;
  accounts: Array<Record<string, unknown>>;
};

describe('get_calendly_state', () => {
  it('🔴 aucun compte : la suite est un geste d’admin dans la console, et le jeton ne se demande jamais ici', async () => {
    const m = monter([]);
    const r = await outil.executer(m.deps, T, {}, personne as never) as Etat;
    expect(m.magasin.appels).toEqual([T]);
    expect(r.available).toBe(true);
    expect(r.accounts).toEqual([]);
    expect(r.next_step).toMatch(/Tools > Integrations > Calendly/);
    expect(r.next_step).toMatch(/never ask for the token/);
  });

  it('🔴 les clés des champs sont celles que les RDV remplissent, toutes', async () => {
    const r = await outil.executer(monter([]).deps, T, {}, personne as never) as Etat;
    expect(Object.values(r.contact_fields).sort()).toEqual(Object.values(CHAMPS_CALENDLY).sort());
    expect(r.contact_fields.meeting_date).toBe(CHAMPS_CALENDLY.dateRdv);
  });

  it('un compte branché : sa vue sous les noms de l’outil, et rien à faire', async () => {
    const r = await outil.executer(monter([compte({
      derniereReceptionLe: '2026-12-04T11:00:00.000Z', rdvSeptJours: 3, ignores: 2, dernierIgnoreLe: '2026-12-04T09:00:00.000Z',
    })]).deps, T, {}, personne as never) as Etat;
    expect(r.accounts).toEqual([{
      id: '22222222-2222-4222-8222-222222222222', name: 'École Pigier', scope: 'organization', subscription: 'active',
      token_refused: false, connected_at: '2026-12-04T10:00:00.000Z', last_booking_received_at: '2026-12-04T11:00:00.000Z',
      bookings_last_7_days: 3, ignored_bookings: 2, last_ignored_at: '2026-12-04T09:00:00.000Z',
    }]);
    expect(r.next_step).toBeNull();
  });

  it('un abonnement absent ou désactivé se rétablit seul ; un jeton refusé demande un jeton neuf du même compte', async () => {
    const r = await outil.executer(monter([
      compte({ abonnementEtat: 'desactive' }), compte({ abonnementEtat: 'aucun', portee: 'user' }),
    ]).deps, T, {}, personne as never) as Etat;
    expect(r.accounts.map((a) => a.subscription)).toEqual(['restoring', 'restoring']);
    expect(r.next_step).toBeNull();
    const refuse = await outil.executer(monter([compte({ jetonRefuse: true })]).deps, T, {}, personne as never) as Etat;
    expect(refuse.next_step).toMatch(/new personal access token of the same Calendly account/);
  });

  it('🔴 jamais le jeton : seuls les champs nommés de la vue sortent, quoi que le magasin rende de plus', async () => {
    const avecSecret = { ...compte(), jetonChiffre: 'SECRET-CHIFFRE', cleSignatureChiffree: 'SECRET-CLE' } as VueBranchement;
    const r = await outil.executer(monter([avecSecret]).deps, T, {}, personne as never);
    expect(JSON.stringify(r)).not.toMatch(/SECRET/);
  });

  it('les relances des invités sans RDV : sept jours par état et par motif, et celles à regarder, sous les noms de l’outil', async () => {
    const m = monter([compte()], true, {
      parEtat: [
        { etat: 'relancee', motif: null, nombre: 4 },
        { etat: 'ignoree', motif: 'a_reserve', nombre: 9 },
        { etat: 'suspendue', motif: 'livraisons_en_retard', nombre: 1 },
      ],
      aRegarder: [{
        automationId: 'a1', automationNom: 'Relance RDV', contactId: 'c1', contactNom: 'Léa', contactNumero: '+33612345678',
        invitationLe: '2026-12-07T09:00:00.000Z',
        echeanceLe: '2026-12-08T09:00:00.000Z', etat: 'suspendue', motif: 'livraisons_en_retard', tentatives: 3, decideLe: '2026-12-08T09:05:00.000Z',
      }],
    });
    const avant = Date.now();
    const r = await outil.executer(m.deps, T, {}, personne as never) as { follow_ups: { last_7_days: unknown[]; to_check: unknown[] } };
    const apres = Date.now();
    expect(r.follow_ups.last_7_days).toEqual([
      { state: 'sent', reason: null, count: 4 },
      { state: 'skipped', reason: 'booked_since_invitation', count: 9 },
      { state: 'suspended', reason: 'deliveries_delayed', count: 1 },
    ]);
    // Le numéro que la carte de la console affiche (lot E) ne part pas chez Claude : la liste reste celle d'avant.
    expect(r.follow_ups.to_check).toEqual([{
      automation_id: 'a1', automation_name: 'Relance RDV', contact_id: 'c1', contact_name: 'Léa', invited_at: '2026-12-07T09:00:00.000Z',
      due_at: '2026-12-08T09:00:00.000Z', state: 'suspended', reason: 'deliveries_delayed', attempts: 3, decided_at: '2026-12-08T09:05:00.000Z',
    }]);
    // Sept jours, comptés depuis l'appel : l'instant de l'appel tombe entre `avant` et `apres`. Comparer à `avant` seul
    // exigeait la même milliseconde, et rougissait une fois sur trois sous charge (mesuré le 2026-12-07).
    expect(m.relances.depuis[0]!.getTime()).toBeGreaterThanOrEqual(avant - 7 * 86_400_000);
    expect(m.relances.depuis[0]!.getTime()).toBeLessThanOrEqual(apres - 7 * 86_400_000);
  });

  it('une instance qui ne sait pas brancher le dit, et le calcul est celui de la carte', async () => {
    const r = await outil.executer(monter([], false).deps, T, {}, personne as never) as Etat;
    expect(r.available).toBe(false);
    expect(r.next_step).toMatch(/cannot connect Calendly/);
    expect([calendlyBranchable(true, 'https://api.exemple'), calendlyBranchable(false, 'https://api.exemple'), calendlyBranchable(true, '  ')])
      .toEqual([true, false, false]);
  });
});
