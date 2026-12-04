import { describe, it, expect } from 'vitest';
import { OUTILS_CALENDLY } from '../src/mcp/outils-calendly';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import type { VueBranchement } from '../src/calendly/store.pg';
import { CHAMPS_CALENDLY } from '../src/calendly/fiche';
import { calendlyBranchable } from '../src/calendly/branchement';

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

function monter(comptes: VueBranchement[], disponible = true) {
  const magasin = new MagasinEnMemoire(comptes);
  return { magasin, deps: { calendly: { magasin, disponible } } as unknown as DepsMcp };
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

  it('une instance qui ne sait pas brancher le dit, et le calcul est celui de la carte', async () => {
    const r = await outil.executer(monter([], false).deps, T, {}, personne as never) as Etat;
    expect(r.available).toBe(false);
    expect(r.next_step).toMatch(/cannot connect Calendly/);
    expect([calendlyBranchable(true, 'https://api.exemple'), calendlyBranchable(false, 'https://api.exemple'), calendlyBranchable(true, '  ')])
      .toEqual([true, false, false]);
  });
});
