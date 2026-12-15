import { describe, it, expect } from 'vitest';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { sha256Hex } from '../src/lib/signature';
import { GardeUsageMemoire } from './aide/usage';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import { cleApiDeTest, aucunJetonOauth } from './aide/cle-api';
import { contactsV1Muets } from './aide/contacts-v1';
import { fixerBudget, lireBudget, type DepsReglageBudget, type RegimeDuNumero } from '../src/budget-meta/reglage';
import type { BudgetMeta } from '../src/budget-meta/budget';

/**
 * LE BUDGET MENSUEL DES MESSAGES WHATSAPP PAR L'API (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 4) : `GET` et `PATCH /v1/message-budget`, sous le droit `sends:create`. 🔴 Une clé ne fait que resserrer : poser un
 * premier budget ou le baisser ; le relever ou le retirer est réservé à un administrateur (Claude, la console).
 */
class FakeApiKeys implements ApiKeyLookup {
  private readonly byHash = new Map<string, { id: string; tenantId: string; scopes: string[] }>();
  add(raw: string, rec: { id: string; tenantId: string; scopes: string[] }) { this.byHash.set(sha256Hex(raw), rec); return this; }
  async findActiveByHash(hash: string) { return this.byHash.get(hash) ?? null; }
  async touchLastUsed(): Promise<void> {}
}

const ENVOYEUR = cleApiDeTest('envoyeur-budget');
const VOISIN = cleApiDeTest('voisin-budget');
const LECTEUR = cleApiDeTest('lecteur-budget');

function monter(o: { regime?: RegimeDuNumero } = {}) {
  const budgets = new Map<string, { montant: number; consomme: number }>();
  const reglage: DepsReglageBudget = {
    budgets: {
      lire: async (t): Promise<BudgetMeta | null> => {
        const b = budgets.get(t);
        return b === undefined ? null : { tenantId: t, montantMicroEur: b.montant, poseLe: new Date('2026-12-01T00:00:00Z'), mois: '2026-12', consommeMicroEur: b.consomme };
      },
      fixer: async (t, montant) => { budgets.set(t, { montant, consomme: budgets.get(t)?.consomme ?? 0 }); },
      retirer: async (t) => { budgets.delete(t); },
    },
    regimeDuNumero: async () => o.regime ?? 'carte',
    journaliser: async () => {},
    maintenant: () => new Date('2026-12-15T12:00:00Z'),
  };
  const keys = new FakeApiKeys()
    .add(ENVOYEUR, { id: 'k1', tenantId: 't-1', scopes: ['sends:create'] })
    .add(VOISIN, { id: 'k2', tenantId: 't-2', scopes: ['sends:create'] })
    .add(LECTEUR, { id: 'k3', tenantId: 't-1', scopes: ['contacts:read'] });
  const server = buildServer({
    queue: new FakeQueue(),
    usage: new GardeUsageMemoire(),
    v1: {
      apiKeys: keys, oauth: aucunJetonOauth, contacts: contactsV1Muets(),
      budget: {
        lire: (t) => lireBudget(reglage, t),
        fixer: (t, montant) => fixerBudget(reglage, t, montant, { userId: null, email: null, admin: false }),
      },
    },
  });
  const appel = (method: 'GET' | 'PATCH', corps?: unknown, cle = ENVOYEUR) =>
    server.inject({
      method, url: '/v1/message-budget',
      headers: { authorization: `Bearer ${cle}`, ...(corps === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(corps === undefined ? {} : { payload: corps as object }),
    });
  return { server, appel, budgets };
}

describe('/v1/message-budget', () => {
  it('🔴 sans le droit sends:create : 403', async () => {
    const { appel, server } = monter();
    const res = await appel('GET', undefined, LECTEUR);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'missing_scope' });
    await server.close();
  });

  it('lit le budget de l’espace de la clé, en euros HT', async () => {
    const { appel, server, budgets } = monter();
    budgets.set('t-1', { montant: 5_000_000, consomme: 1_250_000 });
    const res = await appel('GET');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      amount_eur: 5, month: '2026-12', spent_eur: 1.25, remaining_eur: 3.75, since: '2026-12-01T00:00:00.000Z', number_billing: 'card',
    });
    await server.close();
  });

  it('🔴 une clé pose un premier budget et le baisse ; le relever est refusé en 403 budget_raise_forbidden', async () => {
    const { appel, server, budgets } = monter();
    expect((await appel('PATCH', { amount_eur: 5 })).statusCode).toBe(200);
    expect((await appel('PATCH', { amount_eur: 4 })).json()).toMatchObject({ amount_eur: 4 });
    const releve = await appel('PATCH', { amount_eur: 9 });
    expect(releve.statusCode).toBe(403);
    expect(releve.json()).toMatchObject({ code: 'budget_raise_forbidden' });
    expect(budgets.get('t-1')?.montant).toBe(4_000_000);
    await server.close();
  });

  it('🔴 l’espace vient de la clé : la clé d’un autre espace ne lit ni n’écrit celui-ci', async () => {
    const { appel, server, budgets } = monter();
    budgets.set('t-1', { montant: 5_000_000, consomme: 0 });
    expect((await appel('GET', undefined, VOISIN)).json()).toMatchObject({ amount_eur: null });
    await appel('PATCH', { amount_eur: 1 }, VOISIN);
    expect(budgets.get('t-1')?.montant).toBe(5_000_000);
    expect(budgets.get('t-2')?.montant).toBe(1_000_000);
    await server.close();
  });

  it('🔴 null (retirer le budget) : 403 budget_raise_forbidden, avec le message qui le dit, jamais un 400 qui dirait que null le retire', async () => {
    const x = monter();
    const res = await x.appel('PATCH', { amount_eur: null });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'budget_raise_forbidden' });
    expect(res.json().error).toMatch(/administrateur/);
    expect(res.json().error).not.toMatch(/null/);
    await x.server.close();
  });

  it('un corps invalide : 400 invalid_body ; un compte 360dialog : 409 budget_not_supported', async () => {
    const x = monter();
    for (const corps of [{}, { amount_eur: '5' }, { amount_eur: 0 }, { amount_eur: 0.001 }, { amount_eur: 100000.5 }, { amount_eur: 5, autre: 1 }]) {
      const res = await x.appel('PATCH', corps);
      expect(res.statusCode, JSON.stringify(corps)).toBe(400);
      expect(res.json()).toMatchObject({ code: 'invalid_body' });
    }
    await x.server.close();
    const y = monter({ regime: '360dialog' });
    const res = await y.appel('PATCH', { amount_eur: 5 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'budget_not_supported' });
    await y.server.close();
  });
});
