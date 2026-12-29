import { describe, it, expect } from 'vitest';
import { buildServer } from '../src/server';
import { sha256Hex } from '../src/lib/signature';
import { nouveauJeton, PREFIXE_ACCES } from '../src/oauth/jetons';
import { adressesOauth } from '../src/oauth/metadonnees';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import type { AccesOauthResolu, AccesOauthLookup } from '../src/oauth/store.pg';
import type { CablageMcp } from '../src/mcp/outils';
import type { AuteurDuChangement } from '../src/inbox/evenements';
import { FakeQueue } from './fake-queue';
import { cleApiDeTest, aucunClient, aucunNumeroGele } from './aide/cle-api';
import { contactsV1Muets } from './aide/contacts-v1';
import { jamaisDesabonne } from './consentement';
import { mcpAgenceInerte, mcpAgentInerte, mcpNumeroInerte, mcpAttenteInerte, mcpAgentMetaInerte, mcpDerouleInerte, mcpPrerequisInerte, mcpEvenementsInertes, mcpChiffresInertes, mcpMessagesInertes, mcpOffreInerte, mcpCampagnesInertes, mcpChampsInertes, mcpFichesInertes, mcpInboxInertes, mcpAgentReglagesInertes, mcpConnecteursInertes, mcpAppelsInertes, mcpServeursMcpInertes, mcpSuppressionInerte, mcpShopifyInerte, mcpKlaviyoInerte, mcpRcsInerte, mcpHubspotInerte, mcpChaineInerte, mcpTableauxInerte, mcpPublicitesInerte, mcpWoocommerceInerte, mcpCalendlyInerte, mcpGoogleSheetsInerte, mcpFilInerte, mcpJournalMuet, mcpMisesEnLigneInertes, mcpEtiquettesInertes, mcpInerte, mcpWidgetsInertes, scenariosApiInerte } from './routes-inertes';
import { filiereApiSeule, aucunPremierMessage } from './gardes';
import { OUTILS_HORS_OPENAI } from '../src/mcp/openai';
import { budgetMessagesMuet } from './aide/budget-messages';

/**
 * `/mcp` ET L'OAUTH (tâche 5 du plan `2026-10-03-oauth-mcp.md`).
 *
 * 🔴 Deux choses, et aucune n'est du protocole MCP :
 *   1. le 401 de `/mcp` porte `WWW-Authenticate`, qui fait ouvrir la connexion à Claude, mais SEULEMENT sur
 *      l'hôte de `PUBLIC_API_URL` : ailleurs (`mba.`), la ressource annoncée ne correspondrait pas à l'adresse
 *      appelée. Jamais sur `/v1`, ni sur un 403 ou un 429 ;
 *   2. une écriture faite avec un jeton est signée de la personne qui l'a autorisé ; avec une clé, de personne.
 */

const BASE = 'https://api.exemple.test';
const API = 'api.exemple.test';
const CLE = cleApiDeTest('oauth_mcp');
const JETON = nouveauJeton(PREFIXE_ACCES);
const JETON_SUSPENDU = nouveauJeton(PREFIXE_ACCES);
/** Un jeton de ChatGPT : sa fiche d'identité et son retour chez OpenAI (plan 2026-12-15-openai-sans-vente). */
const JETON_OPENAI = nouveauJeton(PREFIXE_ACCES);

class FaussesCles implements ApiKeyLookup {
  async findActiveByHash(hash: string) {
    return hash === sha256Hex(CLE) ? { id: 'k1', tenantId: 't1', scopes: ['mcp:read', 'mcp:write', 'contacts:write'] } : null;
  }
  async touchLastUsed() { /* sans objet */ }
}

class FauxJetons implements AccesOauthLookup {
  async resoudreAcces(empreinte: string): Promise<AccesOauthResolu | null> {
    const base = { autorisationId: 'a1', tenantId: 't1', userId: 'u-admin', scopes: ['mcp:read', 'mcp:write'], valide: true, horsOffre: null, client: { id: 'https://claude.ai/oauth/claude-code-client-metadata', hote: null, nom: null } };
    if (empreinte === JETON.empreinte) return { ...base, tenantStatus: 'active' };
    if (empreinte === JETON_SUSPENDU.empreinte) return { ...base, tenantStatus: 'locked' };
    if (empreinte === JETON_OPENAI.empreinte) return { ...base, tenantStatus: 'active', client: { id: 'https://chatgpt.com/oauth/client-metadata', hote: 'chatgpt.com', nom: 'ChatGPT' } };
    return null;
  }
}

interface Traces {
  envois: Array<{ auteur: string | null | undefined; origine: string }>;
  assignations: AuteurDuChangement[];
  /** Le journal d'audit des écritures MCP (B0c) : qui, et sous quelle autorisation. */
  journal: Array<{ userId: string | null; detail: unknown }>;
}

function monter(o: { publicApiUrl?: string; secondeApi?: string; apiParMinute?: number } = {}) {
  const traces: Traces = { envois: [], assignations: [], journal: [] };
  const mcp: CablageMcp = {
    paroleDe: async () => null,
    agence: mcpAgenceInerte,
    budgetMessages: budgetMessagesMuet,
    estDesabonne: jamaisDesabonne,
    inbox: {
      ...mcpInerte,
      listConversations: async () => [],
      getConversationContext: async (id, tenant) => (tenant === 't1' && id === 'cv1'
        ? { waId: '33600000001', lastInboundAt: '2026-10-03T09:00:00.000Z', windowOpen: true }
        : null),
      getDerniersMessages: async () => [],
      recordOutbound: async (_id, _corps, _msg, origine, _type, _cat, _nom, auteur) => { traces.envois.push({ auteur, origine }); },
      setAssignee: async (_t, _id, _membre, par) => { traces.assignations.push(par); return true; },
    },
    repo: { getTenantPhoneNumberId: async () => 'pn-1' },
    sendReply: async () => 'wamid-1',
    takeControl: async () => {},
    filTenuParLApplication: async () => false,
    application: filiereApiSeule,
    ecrirePremier: aucunPremierMessage,
    contacts: {
      query: async () => [],
      count: async () => 0,
      contactIdsForTarget: async () => [],
      applyEditsMany: async () => { throw new Error('applyEditsMany ne devrait pas être appelée'); },
      findByPhone: async () => null,
      getById: async () => null,
      fieldUsage: async () => ({ total: 0, parChamp: {} }),
      setBlocked: async () => { throw new Error('setBlocked ne devrait pas être appelée'); },
      isBlockedByWaId: async () => false,
      analysesEtResumes: async () => new Map(),
      filsDesContacts: async () => new Map(),
      suiviSegments: async () => ({ boutique: null }),
      produitsVus: async () => [],
      etiquettesInconnues: async () => [],
    },
    listerMembres: async () => [],
    scenariosApi: scenariosApiInerte,
    ...mcpEtiquettesInertes,
    ...mcpWidgetsInertes,
    ...mcpAgentInerte,
    ...mcpNumeroInerte,
    ...mcpAttenteInerte,
    ...mcpAgentMetaInerte,
    ...mcpDerouleInerte,
    ...mcpPrerequisInerte,
    ...mcpEvenementsInertes,
    ...mcpChiffresInertes,
    ...mcpMessagesInertes,
    ...mcpOffreInerte,
    ...mcpCampagnesInertes,
    ...mcpChampsInertes,
    ...mcpFichesInertes, ...mcpInboxInertes, ...mcpAgentReglagesInertes, ...mcpConnecteursInertes, ...mcpAppelsInertes, ...mcpServeursMcpInertes,
    ...mcpSuppressionInerte,
    ...mcpShopifyInerte,
    ...mcpKlaviyoInerte,
    ...mcpRcsInerte,
    ...mcpHubspotInerte,
    ...mcpChaineInerte,
    ...mcpTableauxInerte,
    ...mcpPublicitesInerte,
    ...mcpWoocommerceInerte,
    ...mcpCalendlyInerte,
    ...mcpGoogleSheetsInerte,
    ...mcpFilInerte,
    ...mcpJournalMuet,
    ...mcpMisesEnLigneInertes,
    journal: async (_t, actor, _a, _c, detail) => { traces.journal.push({ userId: actor.userId, detail }); },
  };
  const server = buildServer({
    queue: new FakeQueue(),
    adressesOauth: adressesOauth({
      publicApiUrl: o.publicApiUrl ?? BASE, appUrl: 'https://console.exemple.test',
      secondeApi: o.secondeApi ?? '', secondeConsole: o.secondeApi ? 'https://console.neutre.test' : '',
    }),
    plafonds: { apiParMinute: o.apiParMinute ?? 1000 },
    v1: { apiKeys: new FaussesCles(), oauth: new FauxJetons(), clients: aucunClient, gelNumeros: aucunNumeroGele, contacts: contactsV1Muets(), mcp },
  });
  return { server, traces };
}

const entetes = (hote: string, bearer?: string) => ({
  host: hote,
  'content-type': 'application/json',
  ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
});
const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
const appeler = (nom: string, args: Record<string, unknown>) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nom, arguments: args } });
const ANNONCE = `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp", scope="mcp:read mcp:write"`;

describe('le 401 de /mcp annonce la connexion OAuth', () => {
  it('🔴 sur l’hôte de PUBLIC_API_URL : sans authentification, l’en-tête sans code d’erreur', async () => {
    const { server } = monter();
    for (const method of ['POST', 'GET'] as const) {
      const res = await server.inject({ method, url: '/mcp', headers: entetes(API), ...(method === 'POST' ? { payload: ping } : {}) });
      expect(res.statusCode).toBe(401);
      expect(res.headers['www-authenticate']).toBe(ANNONCE);
    }
    await server.close();
  });

  it('🔴 un jeton OAuth refusé : `error="invalid_token"` ; une clé refusée : l’en-tête sans code d’erreur', async () => {
    const { server } = monter();
    const jeton = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, nouveauJeton(PREFIXE_ACCES).brut), payload: ping });
    expect(jeton.statusCode).toBe(401);
    expect(jeton.headers['www-authenticate']).toBe(`${ANNONCE}, error="invalid_token"`);
    const cle = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, cleApiDeTest('inconnue')), payload: ping });
    expect(cle.statusCode).toBe(401);
    expect(cle.headers['www-authenticate']).toBe(ANNONCE);
    await server.close();
  });

  it('🔴 jamais sur un autre hôte (mba.), ni sans PUBLIC_API_URL', async () => {
    const { server } = monter();
    for (const hote of ['mba.exemple.test', 'api.exemple.test.evil.test', 'localhost']) {
      const res = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(hote), payload: ping });
      expect(res.statusCode).toBe(401);
      expect(res.headers['www-authenticate'], hote).toBeUndefined();
    }
    await server.close();
    const sans = monter({ publicApiUrl: '' });
    const res = await sans.server.inject({ method: 'POST', url: '/mcp', headers: entetes(API), payload: ping });
    expect(res.statusCode).toBe(401);
    expect(res.headers['www-authenticate']).toBeUndefined();
    await sans.server.close();
  });

  it('🔴 avec une seconde adresse : chaque hôte annonce la SIENNE, un troisième n’annonce rien', async () => {
    const { server } = monter({ secondeApi: 'https://api.neutre.test' });
    const annonce = async (hote: string) =>
      (await server.inject({ method: 'POST', url: '/mcp', headers: entetes(hote), payload: ping })).headers['www-authenticate'];
    expect(await annonce(API)).toBe(ANNONCE);
    expect(await annonce('api.neutre.test')).toBe(ANNONCE.replace(BASE, 'https://api.neutre.test'));
    expect(await annonce('api.neutre.test.evil.test')).toBeUndefined();
    await server.close();
    // Sans elle, son hôte est un hôte comme un autre.
    const sans = monter();
    const r = await sans.server.inject({ method: 'POST', url: '/mcp', headers: entetes('api.neutre.test'), payload: ping });
    expect(r.statusCode).toBe(401);
    expect(r.headers['www-authenticate']).toBeUndefined();
    await sans.server.close();
  });

  it('🔴 jamais sur /v1, ni sur un 403 ou un 429, ni sur un succès', async () => {
    const { server } = monter({ apiParMinute: 2 });
    const v1 = await server.inject({ method: 'POST', url: '/v1/contacts', headers: entetes(API), payload: { phone: '+33612345678' } });
    expect(v1.statusCode).toBe(401);
    expect(v1.headers['www-authenticate']).toBeUndefined();
    const suspendu = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, JETON_SUSPENDU.brut), payload: appeler('outil_inconnu', {}) });
    expect(suspendu.statusCode).toBe(403);
    expect(suspendu.headers['www-authenticate']).toBeUndefined();
    const ok = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, JETON.brut), payload: appeler('outil_inconnu', {}) });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['www-authenticate']).toBeUndefined();
    const trop = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, JETON.brut), payload: appeler('outil_inconnu', {}) });
    expect(trop.statusCode).toBe(429);
    expect(trop.headers['www-authenticate']).toBeUndefined();
    await server.close();
  });
});

describe('le plafond de /mcp, par la vraie route : les appels d’outils d’un côté, le protocole de l’autre', () => {
  it('🔴 initialize puis tools/call, chacun dans sa famille : le protocole ne prend rien aux appels, ni l’inverse', async () => {
    const { server } = monter({ apiParMinute: 2 });
    const poster = (payload: object) => server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, JETON.brut), payload });
    const initialiser = { jsonrpc: '2.0', id: 1, method: 'initialize' };
    for (let i = 0; i < 2; i += 1) {
      const ouverture = await poster(initialiser);
      expect(ouverture.statusCode).toBe(200);
      expect(ouverture.headers['x-ratelimit-limit']).toBeUndefined();
      expect((await poster({ jsonrpc: '2.0', method: 'notifications/initialized' })).statusCode).toBe(202);
      const appel = await poster(appeler('outil_inconnu', {}));
      expect(appel.statusCode).toBe(200);
      expect([appel.headers['x-ratelimit-limit'], appel.headers['x-ratelimit-remaining']]).toEqual(['2', String(1 - i)]);
    }
    // Les appels à bout, le protocole a encore deux places sur six : une session s'ouvre, puis lui aussi refuse.
    expect((await poster(appeler('outil_inconnu', {}))).json()).toMatchObject({ error: expect.stringContaining('plafond de l’espace atteint, 2 appels') });
    expect((await poster(initialiser)).statusCode).toBe(200);
    expect((await server.inject({ method: 'GET', url: '/mcp', headers: entetes(API, JETON.brut) })).statusCode).toBe(405);
    const trop = await poster(initialiser);
    expect(trop.statusCode).toBe(429);
    expect(trop.json()).toMatchObject({ code: 'rate_limited', error: expect.stringContaining('gardez la session ouverte') });
    await server.close();
  });
});

describe('qui signe une écriture faite par /mcp', () => {
  it('🔴 avec un jeton, la personne qui l’a autorisé signe la réponse, origine `mcp` ; avec une clé, personne', async () => {
    const { server, traces } = monter();
    const args = { conversation_id: 'cv1', text: 'bonjour' };
    const parJeton = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, JETON.brut), payload: appeler('reply_in_open_window', args) });
    expect(parJeton.json<{ result: { isError: boolean } }>().result.isError).toBe(false);
    await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, CLE), payload: appeler('reply_in_open_window', args) });
    expect(traces.envois).toEqual([{ auteur: 'u-admin', origine: 'mcp' }, { auteur: null, origine: 'mcp' }]);
    await server.close();
  });

  it('🔴 avec un jeton, la personne est l’acteur d’une assignation ; avec une clé, la cause « agent tiers »', async () => {
    const { server, traces } = monter();
    const args = { conversation_id: 'cv1', member_id: 'u2' };
    await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, JETON.brut), payload: appeler('assign_conversation', args) });
    await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, CLE), payload: appeler('assign_conversation', args) });
    expect(traces.assignations).toEqual([{ collaborateur: 'u-admin' }, { cause: 'automatique : agent tiers (MCP)' }]);
    await server.close();
  });
});

describe('la trace d’une écriture faite par /mcp (lot 1 du CSM virtuel, B0c)', () => {
  it('🔴 avec un jeton, la personne et son autorisation signent la ligne du journal ; avec une clé, la clé', async () => {
    const { server, traces } = monter();
    const args = { conversation_id: 'cv1', text: 'bonjour' };
    await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, JETON.brut), payload: appeler('reply_in_open_window', args) });
    await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, CLE), payload: appeler('reply_in_open_window', args) });
    expect(traces.journal).toEqual([
      // L'accès (lot J2) : l'autorisation OAuth (`oauth:<id>`) ou l'identifiant de la clé, la valeur du journal de l'API.
      { userId: 'u-admin', detail: { via: 'mcp', par: 'personne', acces: 'oauth:a1', autorisation: 'a1', ecran: '/inbox?c=cv1' } },
      { userId: null, detail: { via: 'mcp', par: 'cle_api', acces: 'k1', ecran: '/inbox?c=cv1' } },
    ]);
    await server.close();
  });
});

describe('le catalogue sans vente des clients d’OpenAI, de la garde jusqu’à tools/list (plan 2026-12-15-openai-sans-vente)', () => {
  const lister = async (bearer: string): Promise<string[]> => {
    const { server } = monter();
    const res = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, bearer), payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    await server.close();
    return res.json<{ result: { tools: Array<{ name: string }> } }>().result.tools.map((t) => t.name);
  };

  it('un jeton de ChatGPT ne voit aucun outil de vente ; celui de Claude Code, le même catalogue qu’avant', async () => {
    const claude = await lister(JETON.brut);
    const chatgpt = await lister(JETON_OPENAI.brut);
    expect(claude).toContain('subscribe_pro');
    expect(chatgpt).not.toContain('subscribe_pro');
    expect(chatgpt).not.toContain('buy_credit');
    expect(chatgpt.length).toBeGreaterThan(0);
    expect(claude.filter((n) => !chatgpt.includes(n)).sort()).toEqual([...OUTILS_HORS_OPENAI].sort());
  });

  it('ni appelable : un outil de vente appelé par ChatGPT est « inconnu », comme un outil hors de ses droits', async () => {
    const { server } = monter();
    const res = await server.inject({ method: 'POST', url: '/mcp', headers: entetes(API, JETON_OPENAI.brut), payload: appeler('subscribe_pro', {}) });
    await server.close();
    expect(res.json<{ error?: { message: string } }>().error?.message).toMatch(/outil inconnu/);
  });
});
