import { describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { buildServer } from '../src/server';
import { makeRequireApiKey } from '../src/auth/api-key';
import { RateLimiter } from '../src/auth/rate-limit';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import type { DepsReglageBudget } from '../src/budget-meta/reglage';
import { lireBudget } from '../src/budget-meta/reglage';
import { sha256Hex } from '../src/lib/signature';
import { FakeQueue } from './fake-queue';
import { aucunJetonOauth, cleApiDeTest, aucunNumeroGele } from './aide/cle-api';
import { contactsV1Muets } from './aide/contacts-v1';
import { plafondsDeTest } from './aide/plafonds';
import { GardeUsageMemoire } from './aide/usage';

/**
 * LA CLÉ D'UNE AGENCE (`/v1/clients` et `X-Client-Id`). 🔴 Elle n'ouvre que SES clients, seulement avec le droit `clients:manage`, et
 * l'en-tête n'est jamais ignoré : l'appel écrirait dans l'espace de l'agence en croyant écrire chez le client.
 */
const AGENCE = 't-agence';
const MARIE = '11111111-1111-4111-8111-111111111111';
const FERME = '22222222-2222-4222-8222-222222222222';
const AILLEURS = '33333333-3333-4333-8333-333333333333';
const CLE = cleApiDeTest('agence');
const SANS_DROIT = cleApiDeTest('agence-sans-droit');
const ORDINAIRE = cleApiDeTest('ordinaire');

function monter(o: { plein?: boolean; suspendue?: boolean; sansCredit?: boolean } = {}) {
  const cles = new Map([
    [sha256Hex(CLE), { id: 'k1', tenantId: AGENCE, scopes: ['clients:manage', 'sends:create', 'mcp:read'] }],
    [sha256Hex(SANS_DROIT), { id: 'k2', tenantId: AGENCE, scopes: ['sends:create'] }],
    [sha256Hex(ORDINAIRE), { id: 'k3', tenantId: 't-ordinaire', scopes: ['clients:manage', 'sends:create'] }],
  ]);
  const apiKeys: ApiKeyLookup = { findActiveByHash: async (h) => cles.get(h) ?? null, touchLastUsed: async () => {} };
  const clients: Record<string, string> = { [MARIE]: 'active', [FERME]: 'locked' };
  const statutDuClient = vi.fn(async (t: string, id: string) => (t === AGENCE ? clients[id.toLowerCase()] ?? null : null));
  const lus: string[] = [];
  const budgets = {
    budgets: { lire: async (t: string) => { lus.push(t); return null; }, fixer: async () => {}, retirer: async () => {} },
    regimeDuNumero: async () => 'carte', journaliser: async () => {}, maintenant: () => new Date('2026-12-24T12:00:00Z'),
  } as unknown as DepsReglageBudget;
  const crees: unknown[][] = [];
  const traces: unknown[][] = [];
  const agence = { id: 'a-1', tenantId: AGENCE, nom: 'Agence Paul', plafondFree: 20, suspendueLe: o.suspendue ? '2026-12-01T00:00:00Z' : null, suspendueParPaiement: false, options: [] };
  const marie = {
    id: MARIE, code: 'mar1e2', nom: 'Boutique Marie', formule: 'base', numero: { numero: '+33612345678', etat: 'coupe' }, utilisateurs: 1,
    ia: { mode: 'budget', donneMicroEur: 10_000_000, resteMicroEur: 7_600_000, coutDuMoisMicroEur: 2_400_000 }, creditMessagesMicroEur: 0,
    ligne: { etat: null, jusquAu: null, numeroDessus: false }, formulePayee: { formule: 'solo' as const, jusquAu: '2027-05-10T10:00:00.000Z' }, sansCredit: o.sansCredit ?? false,
  };
  const usage = new GardeUsageMemoire();
  const server = buildServer({
    queue: new FakeQueue(), usage,
    v1: {
      apiKeys, oauth: aucunJetonOauth, clients: { statutDuClient }, gelNumeros: aucunNumeroGele, contacts: contactsV1Muets(),
      budget: { lire: (t) => lireBudget(budgets, t), fixer: async () => { throw new Error('non appelé'); } },
      agence: {
        gestes: {
          agences: {
            contexte: async (t: string) => (t === AGENCE ? { agence, estClient: false } : null),
            marchands: async () => new Map([['a-1', [marie]]]),
            creerMarchand: async (...a: unknown[]) => { crees.push(a); return o.plein ? 'plafond_free' : { id: MARIE }; },
          },
          audit: async (...a: unknown[]) => { traces.push(a); },
        } as never,
      },
    },
  });
  const appel = (method: 'GET' | 'POST', url: string, x: { cle?: string; client?: string; corps?: unknown } = {}) => server.inject({
    method, url, headers: { authorization: `Bearer ${x.cle ?? CLE}`, ...(x.client === undefined ? {} : { 'x-client-id': x.client }) },
    ...(x.corps === undefined ? {} : { payload: x.corps as object }),
  });
  return { appel, lus, crees, traces, statutDuClient, usage };
}

describe('🔴 X-Client-Id : la clé d’une agence chez SES clients', () => {
  it('chez son client, la route ne voit que l’espace du client ; sans l’en-tête, celui de l’agence', async () => {
    const m = monter();
    expect((await m.appel('GET', '/v1/message-budget', { client: MARIE.toUpperCase() })).statusCode).toBe(200);
    expect((await m.appel('GET', '/v1/message-budget')).statusCode).toBe(200);
    expect(m.lus).toEqual([MARIE, AGENCE]);
  });

  it.each([
    ['l’espace d’ailleurs', AILLEURS, CLE, 404, 'client_not_found'],
    ['un identifiant mal formé', 'marie', CLE, 404, 'client_not_found'],
    ['un en-tête vide', '', CLE, 404, 'client_not_found'],
    ['un client suspendu', FERME, CLE, 403, 'tenant_locked'],
    ['une clé de l’agence sans le droit', MARIE, SANS_DROIT, 403, 'missing_scope'],
    ['la clé d’un espace ordinaire', MARIE, ORDINAIRE, 404, 'client_not_found'],
  ])('%s : refusé, rien n’est lu', async (_nom, client, cle, statut, code) => {
    const m = monter();
    const r = await m.appel('GET', '/v1/message-budget', { client, cle });
    expect([r.statusCode, r.json().code]).toEqual([statut, code]);
    expect(m.lus).toEqual([]);
  });

  it('hors de /v1, l’en-tête est refusé, jamais ignoré', async () => {
    const apiKeys: ApiKeyLookup = { findActiveByHash: async () => ({ id: 'k1', tenantId: AGENCE, scopes: ['clients:manage', 'mcp:write'] }), touchLastUsed: async () => {} };
    const app = Fastify();
    const garde = makeRequireApiKey(apiKeys, plafondsDeTest(), new RateLimiter(100, 60_000), aucunJetonOauth, { statutDuClient: async () => 'active' }, aucunNumeroGele);
    app.post('/mcp', { preHandler: garde }, async (req) => req.auth);
    const appel = (enTetes: Record<string, string>) => app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${CLE}`, ...enTetes } });
    expect((await appel({ 'x-client-id': MARIE })).statusCode).toBe(403);
    expect((await appel({})).json().tenantId).toBe(AGENCE);
  });
});

describe('/v1/clients', () => {
  it('liste ses clients dans les mots de l’API', async () => {
    const r = await monter().appel('GET', '/v1/clients');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ clients: [{
      id: MARIE, name: 'Boutique Marie', workspace_code: 'mar1e2', plan: 'free', users: 1, whatsapp_number: { number: '+33612345678', state: 'cut_by_meta' },
      keeps_until_month_end: { plan: 'solo', until: '2027-05-10T10:00:00.000Z' },
      ai: { mode: 'budget', cost_this_month_eur: 2.4, given_eur: 10, left_eur: 7.6 }, credit_line: null,
    }] });
  });

  it('dit qu’un client est en Free jusqu’à la recharge du crédit, et n’en dit rien des autres', async () => {
    const lu = async (sansCredit: boolean) => (await monter({ sansCredit }).appel('GET', '/v1/clients')).json().clients[0];
    expect(await lu(true)).toMatchObject({ plan: 'free', on_free_until_top_up: true });
    expect(await lu(false)).not.toHaveProperty('on_free_until_top_up');
  });

  it('🔴 crée un client en Free, sans crédit, et signe les deux journaux de la clé', async () => {
    const m = monter();
    const r = await m.appel('POST', '/v1/clients', { corps: { name: ' Boutique Marie ', ai_mode: 'budget', ai_budget_eur: 10 } });
    expect([r.statusCode, r.json()]).toEqual([201, { id: MARIE, name: 'Boutique Marie', plan: 'free' }]);
    expect(m.crees).toEqual([['a-1', 'Boutique Marie', 'base', { mode: 'budget', montantMicroEur: 10_000_000 }]]);
    expect(m.traces.map((t) => t[0])).toEqual([AGENCE, MARIE]);
    expect(m.traces[0]).toEqual([AGENCE, { userId: null, email: null }, 'agence.client_cree', { kind: 'tenant', id: MARIE }, { formule: 'base', ia: 'budget', via: 'api', acces: 'k1' }]);
  });

  it('sans rien dire de l’IA, le client n’en a pas', async () => {
    const m = monter();
    expect((await m.appel('POST', '/v1/clients', { corps: { name: 'Léa' } })).statusCode).toBe(201);
    expect(m.crees[0]![3]).toEqual({ mode: 'aucune' });
  });

  it.each([
    ['une formule payante', { name: 'Léa', plan: 'pro' }],
    ['un budget sans euros', { name: 'Léa', ai_mode: 'budget' }],
    ['des euros sans budget', { name: 'Léa', ai_budget_eur: 5 }],
    ['un nom invisible', { name: '\u200b\u200b' }],
  ])('%s : 400, rien n’est créé', async (_nom, corps) => {
    const m = monter();
    const r = await m.appel('POST', '/v1/clients', { corps });
    expect([r.statusCode, r.json().code]).toEqual([400, 'invalid_body']);
    expect(m.crees).toEqual([]);
  });

  it.each([
    ['le plafond de clients en Free', { plein: true }, 409, 'client_limit_reached'],
    ['une agence suspendue', { suspendue: true }, 409, 'agency_suspended'],
  ])('%s se dit avec son code', async (_nom, o, statut, code) => {
    const r = await monter(o).appel('POST', '/v1/clients', { corps: { name: 'Léa' } });
    expect([r.statusCode, r.json().code]).toEqual([statut, code]);
  });

  it('🔴 un espace qui n’est pas une agence, chez un client compris, n’a pas de clients', async () => {
    const m = monter();
    for (const x of [{ cle: ORDINAIRE }, { client: MARIE }]) {
      for (const [methode, corps] of [['GET', undefined], ['POST', { name: 'Léa' }]] as const) {
        const r = await m.appel(methode, '/v1/clients', { ...x, corps });
        expect([r.statusCode, r.json().code]).toEqual([403, 'agency_required']);
      }
    }
    expect((await m.appel('GET', '/v1/clients', { cle: SANS_DROIT })).json().code).toBe('missing_scope');
    expect(m.crees).toEqual([]);
  });
});
