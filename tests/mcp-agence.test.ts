import { afterEach, describe, expect, it, vi } from 'vitest';
import { traiterPourUneAgence } from '../src/mcp/agence';
import { adresseEcran, lienDansLEspace } from '../src/mcp/ecran';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { NOMS_OUTILS_AGENCE, outilsDeLAgence, type DepsAgenceMcp } from '../src/mcp/outils-agence';
import { RefusOutil } from '../src/mcp/saisie';
import { OUTILS_DE_VENTE } from '../src/mcp/vente';
import type { EspaceMarchand } from '../src/agences/store.pg';
import type { VueDeLAgence } from '../src/http/agence';
import { mcpAgenceInerte } from './routes-inertes';

/**
 * UNE AGENCE GÈRE SES CLIENTS PAR CLAUDE. L'isolation d'abord : chaque outil du catalogue, essayé avec un espace qui n'est pas à elle.
 * La requête qui répond à `entrer` : `tests/integration/agences-clients.integration.test.ts`.
 */
const uuid = (n: number): string => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [AGENCE, CLIENT, D_UNE_AUTRE, DIRECT, PATRON, PATRON_CHEZ_LE_CLIENT] = [1, 2, 3, 4, 8, 9].map(uuid) as [string, string, string, string, string, string];
const BOUTIQUE = {
  id: CLIENT, code: 'ABC', nom: 'Boutique', formule: 'solo', formulePayee: null, numero: null, creditMessagesMicroEur: 0, utilisateurs: 1,
  ia: { mode: 'budget', donneMicroEur: 20_000_000, resteMicroEur: 5_500_000, coutDuMoisMicroEur: 3_210_000 }, ligne: { etat: null, jusquAu: null, numeroDessus: false, sansCredit: false }, sansCredit: false,
} satisfies EspaceMarchand;

type Resultat = { tools: Array<{ name: string; description: string; inputSchema: { properties: Record<string, unknown>; required?: string[] } }>; instructions: string;
  content: Array<{ type: string; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };

function monter(o: { sansVente?: boolean; suspendue?: boolean; client?: Partial<EspaceMarchand>; ligneEnVente?: boolean } = {}) {
  const ecrits: string[] = [];
  const journal: Array<{ espace: string; action: string; par: unknown }> = [];
  const agence: DepsAgenceMcp = {
    gestes: {
      ...mcpAgenceInerte.gestes,
      agences: {
        ...mcpAgenceInerte.gestes.agences,
        entrer: async (t, client, personne) => (t === AGENCE && client.toLowerCase() === CLIENT && personne === PATRON ? { id: CLIENT, nom: 'Boutique', userId: PATRON_CHEZ_LE_CLIENT } : null),
        contexte: async (t, client) => (t !== AGENCE ? null : {
          agence: { id: 'g1', tenantId: t, nom: 'Agence Paul', plafondFree: 20, suspendueLe: o.suspendue ? '2026-12-24T00:00:00.000Z' : null, options: [] },
          estClient: client?.toLowerCase() === CLIENT,
        }),
        marchands: async () => new Map([['g1', [{ ...BOUTIQUE, ...o.client }]]]),
        creerMarchand: async (g, nom, formule, ia) => { ecrits.push(`creer ${g} ${nom} ${formule} ${JSON.stringify(ia)}`); return { id: CLIENT }; },
        reglerIa: async (g, client, ia) => { ecrits.push(`ia ${g} ${client} ${JSON.stringify(ia)}`); return { avant: 'aucune' }; },
      },
      ligne: { enVente: o.ligneEnVente ?? true, numeroAvecCarte: async () => false, recharger: async (t, client, corps, payeur) => ({ ok: true, valeur: { url: `https://stripe.test/${t}/${client}/${JSON.stringify(corps)}/${payeur}` } }) },
      audit: async (espace, par, action) => { journal.push({ espace, action, par }); },
    },
    facturation: async (t, u) => ({ enVente: true, clients: [], pour: [t, u] }) as unknown as VueDeLAgence,
    historique: async (_t, p) => ({ entries: [], suite: null, ...(p.depuis ? { depuis: p.depuis.toISOString() } : {}) }) as never,
    couts: async (t, p) => [{ client: { id: t, nom: p.jusqua?.toISOString() ?? null }, famille: 'ia', poste: 'agent', microEur: 3_000 }],
  };
  const deps = {
    offres: { offreDe: async (t: string) => ({ agence: t === AGENCE ? { role: 'agence', suspendue: false, supportPrioritaire: false } : { role: 'marchand', nom: 'Agence Paul', nomSousLeWidget: null }, droits: { fonctions: { has: () => true } } }) },
    numero: { abonnement: async () => null, suiteDuPro: async () => null },
    application: { filiere: async () => 'api' },
    couteux: { consommer: async () => ({ accepte: true }) }, agentIa: { paiement: { stripe: null }, creditWhatsapp: { achat: { stripe: null } } },
    journal: async (espace: string, par: unknown, action: string) => { journal.push({ espace, action, par }); },
    offre: { option: {}, gestion: {} },
  } as unknown as DepsMcp;
  const ctx = { tenantId: AGENCE, scopes: ['mcp:read', 'mcp:write'], personne: { userId: PATRON, autorisationId: 'aut' }, acces: 'oauth:aut', sansVente: o.sansVente ?? false };
  const demander = async (method: string, params?: unknown): Promise<Resultat> => {
    const r = await traiterPourUneAgence(deps, agence, ctx, { jsonrpc: '2.0', id: 1, method, ...(params === undefined ? {} : { params }) });
    if (r === null || !('result' in r)) throw new Error(`sans résultat : ${JSON.stringify(r)}`);
    return r.result as Resultat;
  };
  return { ecrits, journal, demander, appeler: (name: string, args: Record<string, unknown> = {}) => demander('tools/call', { name, arguments: args }) };
}

/** Chaque outil du catalogue remplacé par un témoin : dans quel espace, pour qui, avec quels arguments. */
function temoins(rendre: () => unknown = () => ({})): Array<{ nom: string; espace: string; personne: string | undefined; args: Record<string, unknown> }> {
  const vus: Array<{ nom: string; espace: string; personne: string | undefined; args: Record<string, unknown> }> = [];
  for (const o of OUTILS) {
    vi.spyOn(o, 'executer').mockImplementation(async (_d, espace, args, personne) => { vus.push({ nom: o.nom, espace, personne: personne?.userId, args }); return rendre(); });
  }
  return vus;
}
afterEach(() => { vi.restoreAllMocks(); });

describe('🔴 L’isolation : l’espace servi est celui que la base rend', () => {
  it('chaque outil du catalogue refuse le client d’une autre agence, un client direct, l’espace d’une agence et un nom inventé, sans rien faire', async () => {
    const vus = temoins();
    const m = monter();
    for (const o of OUTILS) {
      for (const client of [D_UNE_AUTRE, DIRECT, AGENCE, 'Boutique', `${CLIENT}' or true --`, { id: CLIENT }, [CLIENT], 0, null]) {
        const r = await m.appeler(o.nom, { client });
        expect(r.isError, o.nom).toBe(true);
        expect(r.structuredContent?.code, `${o.nom} ${JSON.stringify(client)}`).toBe('not_found');
      }
      expect((await m.appeler(o.nom)).structuredContent?.code, o.nom).toBe('invalid_args');
    }
    expect(vus).toEqual([]);
    expect(m.journal).toEqual([]);
  });

  it('chaque outil d’agence qui prend un client le refuse de même', async () => {
    const m = monter();
    for (const o of outilsDeLAgence(mcpAgenceInerte).filter((x) => 'client' in x.entree.properties)) {
      for (const client of [D_UNE_AUTRE, DIRECT, AGENCE, 'agency', '', undefined]) {
        // Seulement ses arguments à lui : une clé inconnue le refuserait avant qu'il regarde le client.
        const siens = Object.fromEntries(Object.entries({ plan: 'pro', active: true, ai_mode: 'none', amount: 'wa_50' }).filter(([k]) => k in o.entree.properties));
        const r = await m.appeler(o.nom, { ...(client === undefined ? {} : { client }), ...siens });
        expect(r.isError, `${o.nom} ${String(client)}`).toBe(true);
        if (typeof client === 'string' && client.length === 36) expect(r.structuredContent?.code, `${o.nom} ${client}`).toBe('not_found');
      }
    }
    expect([m.ecrits, m.journal]).toEqual([[], []]);
  });

  it('chez son client, chaque outil agit dans l’espace du client, avec le compte que la personne y a, sans recevoir `client`', async () => {
    const vus = temoins();
    const m = monter();
    const servis = OUTILS.filter((o) => !OUTILS_DE_VENTE.has(o.nom) && !['create_api_key', 'create_webhook_endpoint', 'update_webhook_endpoint'].includes(o.nom));
    for (const o of servis) await m.appeler(o.nom, { client: CLIENT.toUpperCase() });
    expect(vus.map((v) => v.nom)).toEqual(servis.map((o) => o.nom));
    for (const v of vus) expect(v).toEqual({ nom: v.nom, espace: CLIENT, personne: PATRON_CHEZ_LE_CLIENT, args: {} });
    expect(new Set(m.journal.map((j) => j.espace))).toEqual(new Set([CLIENT]));
  });

  it('« agency » vise l’espace de l’agence, au nom de la personne elle-même', async () => {
    const vus = temoins();
    await monter().appeler('list_tags', { client: 'agency' });
    expect(vus).toEqual([{ nom: 'list_tags', espace: AGENCE, personne: PATRON, args: {} }]);
  });

  it('🔴 un numéro ne se relie jamais à l’espace de l’agence : l’assistant demande pour quel client', async () => {
    const vus = temoins();
    const m = monter();
    for (const nom of ['get_setup_state', 'start_whatsapp_connection', 'watch_whatsapp_connection']) {
      const r = await m.appeler(nom, { client: 'agency' });
      expect(r.structuredContent?.code, nom).toBe('invalid_args');
      expect(JSON.stringify(r.content), nom).toMatch(/list_clients.*create_client/);
    }
    expect(vus).toEqual([]);
    await m.appeler('start_whatsapp_connection', { client: CLIENT });
    expect(vus.map((v) => v.espace)).toEqual([CLIENT]);
  });

  it('rien ne se vend chez un client, et aucun accès durable ne s’y crée d’ici', async () => {
    const vus = temoins();
    const m = monter();
    for (const nom of OUTILS_DE_VENTE) expect((await m.appeler(nom, { client: CLIENT })).content[0]!.text, nom).toContain('set_client_plan');
    const r = await m.appeler('create_api_key', { client: CLIENT });
    expect(r.structuredContent).toMatchObject({ code: 'unsupported', action: lienDansLEspace(AGENCE, CLIENT, '/developers/keys') });
    expect(vus).toEqual([]);
  });
});

describe('Ce que Claude voit', () => {
  it('les outils de l’agence d’abord, puis ceux de la console avec `client` obligatoire, sans ceux qui vendent, sauf son Crédit IA', async () => {
    const { tools } = await monter().demander('tools/list');
    expect(tools.slice(0, NOMS_OUTILS_AGENCE.length).map((o) => o.name)).toEqual([...NOMS_OUTILS_AGENCE]);
    const console = tools.slice(NOMS_OUTILS_AGENCE.length);
    for (const o of console) {
      expect(o.inputSchema.required?.[0], o.name).toBe('client');
      expect(Object.keys(o.inputSchema.properties)[0], o.name).toBe('client');
    }
    expect(console.map((o) => o.name).filter((n) => OUTILS_DE_VENTE.has(n))).toEqual(['buy_credit']);
    const connexion = console.find((o) => o.name === 'start_whatsapp_connection')!;
    expect(Object.keys(connexion.inputSchema.properties)).toEqual(['client']);
    expect(connexion.description).not.toContain('take_credit_line');
  });

  it('un outil de la console n’a jamais eu d’argument `client` à lui', () => {
    expect(OUTILS.filter((o) => 'client' in o.entree.properties).map((o) => o.nom)).toEqual([]);
    expect(OUTILS.map((o) => o.nom).filter((n) => (NOMS_OUTILS_AGENCE as readonly string[]).includes(n))).toEqual([]);
  });

  it('les instructions disent de désigner le client, et de demander plutôt que deviner', async () => {
    expect((await monter().demander('initialize', { protocolVersion: '2025-06-18' })).instructions).toMatch(/get_setup_state.*list_clients comes first.*Never guess the client/s);
  });

  it('un client d’OpenAI ne voit ni n’appelle ceux qui mènent à payer', async () => {
    const m = monter({ sansVente: true });
    const noms = (await m.demander('tools/list')).tools.map((o) => o.name);
    expect(noms.filter((n) => /plan|billing|credit_line|buy_credit/.test(n))).toEqual([]);
    await expect(m.appeler('set_client_plan', { client: CLIENT, plan: 'pro' })).rejects.toThrow('outil inconnu');
  });

  it('un lien d’écran s’ouvre dans l’espace du client, un lien à jeton part tel quel', async () => {
    const jeton = adresseEcran('/brancher#abc');
    temoins(() => ({ voir: `Ouvrez ${adresseEcran('/workflows?open=w1')}.`, jeton }));
    const { content } = await monter().appeler('create_tag', { client: CLIENT, name: 'vip' });
    expect(content[0]!.text).toContain(`Ouvrez ${lienDansLEspace(AGENCE, CLIENT, '/workflows?open=w1')}.`);
    expect(content[0]!.text).toContain(jeton);
    expect(JSON.parse(content[1]!.text)).toEqual({ ecran: lienDansLEspace(AGENCE, CLIENT, '/tags') });
  });

  it('une fonction hors de la formule du client renvoie à set_client_plan, jamais à la page de l’offre', async () => {
    temoins(() => { throw new RefusOutil(`Les campagnes demandent le Pro. Voir ${adresseEcran('/offre')}`, 'plan_limit', { action: adresseEcran('/offre') }); });
    const r = await monter().appeler('create_tag', { client: CLIENT, name: 'vip' });
    expect(r.content[0]!.text).toBe('Les campagnes demandent le Pro. Pour Boutique, set_client_plan prépare le changement de formule.');
    expect(JSON.stringify(r)).not.toContain('/offre');
  });
});

describe('Les outils de l’agence', () => {
  it('list_clients rend chaque client en clair, en euros', async () => {
    const r = JSON.parse((await monter().appeler('list_clients')).content[0]!.text) as unknown;
    expect(r).toEqual({
      agency: { name: 'Agence Paul', suspended: false, free_clients_max: 20 }, credit_line_available: true,
      clients: [{ id: CLIENT, name: 'Boutique', workspace_code: 'ABC', plan: 'solo', users: 1, whatsapp_number: null, credit_line: null, ai: { mode: 'budget', given_eur: 20, left_eur: 5.5, cost_this_month_eur: 3.21 } }],
    });
  });

  it('create_client crée en Free, set_client_ai règle tout de suite, au journal des deux', async () => {
    const m = monter();
    await m.appeler('create_client', { name: 'Chez Marie', ai_mode: 'budget', ai_budget_eur: 20 });
    await m.appeler('set_client_ai', { client: CLIENT, ai_mode: 'unlimited' });
    expect(m.ecrits).toEqual([`creer g1 Chez Marie base {"mode":"budget","montantMicroEur":20000000}`, `ia g1 ${CLIENT} {"mode":"illimite"}`]);
    expect(m.journal.filter((j) => j.action.startsWith('agence.')).map((j) => `${j.espace} ${j.action}`)).toEqual([
      `${AGENCE} agence.client_cree`, `${CLIENT} agence.client_cree`, `${AGENCE} agence.ia_reglee`, `${CLIENT} agence.ia_reglee`,
    ]);
    for (const args of [{ ai_mode: 'budget' }, { ai_mode: 'none', ai_budget_eur: 5 }, { ai_mode: 'constructor' }, { ai_mode: 'budget', ai_budget_eur: 1.5 }]) {
      expect((await m.appeler('set_client_ai', { client: CLIENT, ...args })).structuredContent?.code).toBe('invalid_args');
    }
    expect(m.ecrits).toHaveLength(2);
  });

  it('🔴 set_client_plan et set_client_credit_line ne changent rien : ils rendent la page où confirmer', async () => {
    const m = monter({ client: { formule: 'pro' } });
    const plan = JSON.parse((await m.appeler('set_client_plan', { client: CLIENT.toUpperCase(), plan: 'free' })).content[0]!.text) as { confirm_url: string };
    expect(plan.confirm_url).toBe(lienDansLEspace(AGENCE, AGENCE, `/clients?client=${CLIENT}&formule=base`));
    const ligne = JSON.parse((await m.appeler('set_client_credit_line', { client: CLIENT, active: true })).content[0]!.text) as { confirm_url: string };
    expect(ligne.confirm_url).toBe(lienDansLEspace(AGENCE, AGENCE, `/clients?client=${CLIENT}`));
    expect(JSON.parse((await m.appeler('set_client_plan', { client: CLIENT, plan: 'pro' })).content[0]!.text)).toEqual({ deja_fait: true, plan: 'pro' });
    expect(m.ecrits).toEqual([]);
  });

  it('un client que le crédit ne paie plus se dit ; hors Pro, sans ligne en vente ou suspendue, un refus', async () => {
    expect((await monter({ client: { sansCredit: true } }).appeler('list_clients')).content[0]!.text).toContain('on_free_until_top_up');
    expect((await monter().appeler('list_clients')).content[0]!.text).not.toContain('on_free_until_top_up');
    expect((await monter().appeler('set_client_credit_line', { client: CLIENT, active: true })).structuredContent).toMatchObject({ cause: 'ligne_hors_pro' });
    expect((await monter({ ligneEnVente: false }).appeler('set_client_credit_line', { client: CLIENT, active: true })).structuredContent).toMatchObject({ cause: 'ligne_indisponible' });
    expect((await monter({ suspendue: true }).appeler('set_client_plan', { client: CLIENT, plan: 'free' })).structuredContent).toMatchObject({ cause: 'agence_suspendue' });
  });

  it('la recharge ouvre Stripe pour CE client, la facture et l’historique sont ceux de l’agence', async () => {
    const m = monter();
    expect(JSON.parse((await m.appeler('top_up_client_credit_line', { client: CLIENT, amount: 'wa_50' })).content[0]!.text)).toEqual({ url: `https://stripe.test/${AGENCE}/${CLIENT}/{"offre":"wa_50"}/${PATRON}` });
    expect(JSON.parse((await m.appeler('get_agency_billing')).content[0]!.text)).toMatchObject({ pour: [AGENCE, PATRON], page: lienDansLEspace(AGENCE, AGENCE, '/agence') });
    expect(JSON.parse((await m.appeler('get_agency_billing')).content[0]!.text)).not.toHaveProperty('couts');
    expect(JSON.parse((await m.appeler('get_agency_billing', { to: '2027-01-01' })).content[0]!.text)).toMatchObject({
      pour: [AGENCE, PATRON], couts: [{ client: { id: AGENCE, nom: '2027-01-01T00:00:00.000Z' }, famille: 'ia', poste: 'agent', microEur: 3_000 }],
    });
    expect((await m.appeler('get_agency_billing', { from: 'hier' })).structuredContent?.code).toBe('invalid_args');
    expect(JSON.parse((await m.appeler('get_agency_history', { from: '2026-12-01' })).content[0]!.text)).toMatchObject({ depuis: '2026-12-01T00:00:00.000Z' });
    expect((await m.appeler('get_agency_history', { from: 'hier' })).structuredContent?.code).toBe('invalid_args');
  });
});
