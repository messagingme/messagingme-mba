import { describe, it, expect } from 'vitest';
import { fixerBudget, lireBudget, BUDGET_MAX_MICRO_EUR, type DepsReglageBudget, type AuteurBudget } from '../src/budget-meta/reglage';
import type { BudgetMeta } from '../src/budget-meta/budget';

/**
 * LE RÉGLAGE DU BUDGET MENSUEL DES MESSAGES WHATSAPP (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 4) : une fonction, appelée par Claude (un administrateur) et par l'API publique (une clé, qui ne fait que
 * resserrer). Les bornes, le refus des comptes 360dialog, le journal.
 */
const MAINTENANT = new Date('2026-12-15T12:00:00Z');
const ADMIN: AuteurBudget = { userId: 'u1', email: 'admin@exemple.fr', admin: true };
const CLE: AuteurBudget = { userId: null, email: null, admin: false };

function monter(o: { budget?: number | null; consomme?: number; numero?: 'carte' | 'ligne' | '360dialog' | 'aucun' } = {}) {
  const etat = {
    budget: o.budget === undefined || o.budget === null ? null : { montant: o.budget, consomme: o.consomme ?? 0, mois: '2026-12', poseLe: new Date('2026-12-01T00:00:00Z') },
    journal: [] as Array<{ avant: number | null; apres: number | null; par: string | null }>,
  };
  const d: DepsReglageBudget = {
    budgets: {
      lire: async (tenantId): Promise<BudgetMeta | null> => (etat.budget === null ? null : {
        tenantId, montantMicroEur: etat.budget.montant, poseLe: etat.budget.poseLe, mois: etat.budget.mois, consommeMicroEur: etat.budget.consomme,
      }),
      fixer: async (_t, montant, _par, mois) => {
        etat.budget = etat.budget === null ? { montant, consomme: 0, mois, poseLe: MAINTENANT } : { ...etat.budget, montant };
      },
      retirer: async () => { etat.budget = null; },
    },
    regimeDuNumero: async () => o.numero ?? 'carte',
    journaliser: async (_t, e) => { etat.journal.push({ avant: e.avantMicroEur, apres: e.apresMicroEur, par: e.auteur.email }); },
    maintenant: () => MAINTENANT,
  };
  return { d, etat };
}

describe('le réglage du budget mensuel des messages WhatsApp', () => {
  it('lire sans budget : aucun montant, le régime du numéro, le mois de Paris', async () => {
    expect(await lireBudget(monter({ budget: null }).d, 't1')).toEqual({
      montantEuros: null, mois: '2026-12', consommeEuros: 0, restantEuros: null, depuis: null, numero: 'carte',
    });
  });

  it('lire avec un budget : montant, consommé et restant du mois, en euros HT, et la date de pose', async () => {
    expect(await lireBudget(monter({ budget: 5_000_000, consomme: 1_234_567 }).d, 't1')).toEqual({
      montantEuros: 5, mois: '2026-12', consommeEuros: 1.23, restantEuros: 3.76, depuis: '2026-12-01T00:00:00.000Z', numero: 'carte',
    });
  });

  it('🔴 une clé (pas un administrateur) pose un premier budget, ou le baisse ; le relever ou le retirer lui est refusé', async () => {
    const pose = monter({ budget: null });
    expect(await fixerBudget(pose.d, 't1', 5, CLE)).toMatchObject({ ok: true });
    expect(pose.etat.budget?.montant).toBe(5_000_000);
    const baisse = monter({ budget: 5_000_000 });
    expect(await fixerBudget(baisse.d, 't1', 4, CLE)).toMatchObject({ ok: true });
    expect(await fixerBudget(baisse.d, 't1', 6, CLE)).toMatchObject({ ok: false, code: 'budget_raise_forbidden' });
    expect(await fixerBudget(baisse.d, 't1', null, CLE)).toMatchObject({ ok: false, code: 'budget_raise_forbidden' });
    expect(baisse.etat.budget?.montant).toBe(4_000_000);
  });

  it('un administrateur relève et retire le budget', async () => {
    const x = monter({ budget: 5_000_000 });
    expect(await fixerBudget(x.d, 't1', 8, ADMIN)).toMatchObject({ ok: true, vue: { montantEuros: 8 } });
    expect(await fixerBudget(x.d, 't1', null, ADMIN)).toMatchObject({ ok: true, vue: { montantEuros: null } });
    expect(x.etat.budget).toBeNull();
  });

  it('les bornes : de 0,01 € à 100 000 € HT, deux décimales au plus', async () => {
    const x = monter({ budget: null });
    for (const refuse of [0, -1, 0.001, 100_000.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await fixerBudget(x.d, 't1', refuse, ADMIN), String(refuse)).toMatchObject({ ok: false, code: 'invalid_body' });
    }
    expect(await fixerBudget(x.d, 't1', 0.01, ADMIN)).toMatchObject({ ok: true });
    expect(await fixerBudget(x.d, 't1', 100_000, ADMIN)).toMatchObject({ ok: true });
    expect(x.etat.budget?.montant).toBe(BUDGET_MAX_MICRO_EUR);
  });

  it('🔴 un compte 360dialog est refusé : la garde ne s’y applique pas, un budget y promettrait ce qu’on ne tient pas', async () => {
    const x = monter({ budget: null, numero: '360dialog' });
    expect(await fixerBudget(x.d, 't1', 5, ADMIN)).toMatchObject({ ok: false, code: 'budget_not_supported' });
    expect(x.etat.budget).toBeNull();
  });

  it('chaque changement entre au journal, avec l’avant et l’après ; un geste refusé n’y entre pas', async () => {
    const x = monter({ budget: 5_000_000 });
    await fixerBudget(x.d, 't1', 3, CLE);
    await fixerBudget(x.d, 't1', 9, CLE);
    await fixerBudget(x.d, 't1', null, ADMIN);
    expect(x.etat.journal).toEqual([
      { avant: 5_000_000, apres: 3_000_000, par: null },
      { avant: 3_000_000, apres: null, par: 'admin@exemple.fr' },
    ]);
  });
});
