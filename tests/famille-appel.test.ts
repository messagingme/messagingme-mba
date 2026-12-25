import { describe, it, expect } from 'vitest';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { familleDAppel } from '../src/auth/famille-appel';
import { makeRequireApiKey } from '../src/auth/api-key';
import { PlafondEspace, SANS_REGLAGE, type ReglagePlafondApi } from '../src/auth/plafond-espace';
import { RateLimiter } from '../src/auth/rate-limit';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import { CompteurDebitMemoire } from '../src/db/debit.memoire';
import { DROITS } from '../src/offres/offres';
import { sha256Hex } from '../src/lib/signature';
import { DROIT_RELAIS } from '../web/lib/partage/droits-api';
import { aucunJetonOauth, cleApiDeTest } from './aide/cle-api';
import { plafondGlobalEteint } from './aide/plafonds';

/**
 * LES MESSAGES DU PROTOCOLE MCP SE COMPTENT À PART DES APPELS D'OUTILS (`src/auth/famille-appel.ts`).
 *
 * 🔴 Une IA qui rouvre sa session à chaque action envoie `initialize`, sa notification, puis `tools/call` : seul le
 * dernier dépense les appels de l'espace. Le protocole garde un plafond à lui, trois fois plus haut.
 */
const rpc = (method: string, reste: Record<string, unknown> = { id: 1 }) => ({ jsonrpc: '2.0', method, ...reste });
const INITIALISER = rpc('initialize');
const NOTIFICATION = rpc('notifications/initialized', {});
const LISTER = rpc('tools/list');
const APPELER = rpc('tools/call', { id: 1, params: { name: 'list_conversations' } });

describe('la règle : un appel, ou un message de protocole', () => {
  const mcp = (corps: unknown, methode = 'POST') => familleDAppel({ route: '/mcp', methode, corps });

  it('🔴 sur /mcp, seul un POST dont le corps est un objet de méthode `tools/call` est un appel, même mal formé', () => {
    for (const corps of [
      APPELER,
      { method: 'tools/call' },
      { jsonrpc: '1.0', id: 1, method: 'tools/call' },
      rpc('tools/call', {}),
    ]) expect(mcp(corps), JSON.stringify(corps)).toBe('appel');
  });

  it('tout le reste de /mcp est un message de protocole', () => {
    for (const corps of [
      INITIALISER, NOTIFICATION, rpc('ping'), LISTER, rpc('resources/list'), rpc('TOOLS/CALL'), rpc('tools/call '),
      {}, { method: ['tools/call'] }, { method: null },
      [APPELER], [], undefined, null, 'tools/call', 42,
    ]) expect(mcp(corps), JSON.stringify(corps)).toBe('protocole');
    expect(mcp(undefined, 'GET')).toBe('protocole');
    expect(mcp(undefined, 'HEAD')).toBe('protocole');
  });

  it('🔴 hors de /mcp, tout est un appel, même un corps qui imite le protocole', () => {
    for (const route of ['/v1/contacts', '/v1/sends/:id', '/mba-relay/x', undefined]) {
      for (const corps of [INITIALISER, LISTER, undefined, [INITIALISER]]) {
        expect(familleDAppel({ route, methode: 'POST', corps }), String(route)).toBe('appel');
      }
    }
  });
});

const CLE = cleApiDeTest('famille_appel_espace');
const RELAIS = cleApiDeTest('famille_appel_relais');
const cles: ApiKeyLookup = {
  findActiveByHash: async (h) => (h === sha256Hex(CLE) ? { id: 'k1', tenantId: 't1', scopes: ['mcp:read'] }
    : h === sha256Hex(RELAIS) ? { id: 'kr', tenantId: 't1', scopes: [DROIT_RELAIS] } : null),
  touchLastUsed: async () => {},
};

/** La garde de production sur un compteur et une horloge de test, avec les plafonds de l'offre Free. */
function monter(o: { reglage?: ReglagePlafondApi; defauts?: { minute: number; heure: number }; relais?: number } = {}) {
  let t = 1_800_000_000_000;
  const now = () => t;
  const compteur = new CompteurDebitMemoire(now);
  const espace = new PlafondEspace(
    o.defauts ?? { minute: 60, heure: 1000 }, { reglage: async () => o.reglage ?? SANS_REGLAGE }, compteur, plafondGlobalEteint(),
    { limitesApi: async () => DROITS.base.limites },
  );
  const garde = makeRequireApiKey(cles, { espace, relais: new RateLimiter(o.relais ?? 1000, 60_000, now) }, new RateLimiter(1000, 60_000, now), aucunJetonOauth);
  const recevoir = async (corps: unknown, r: { route?: string; methode?: string; cle?: string } = {}) => {
    const etat: { code: number | null; corps: unknown; entetes: Record<string, string> } = { code: null, corps: undefined, entetes: {} };
    const reply = {
      code(c: number) { etat.code = c; return reply; },
      header(k: string, v: string) { etat.entetes[k.toLowerCase()] = v; return reply; },
      async send(b: unknown) { etat.corps = b; return reply; },
    };
    await garde({
      headers: { authorization: `Bearer ${r.cle ?? CLE}` }, method: r.methode ?? 'POST', routeOptions: { url: r.route ?? '/mcp' }, body: corps,
    } as unknown as FastifyRequest, reply as unknown as FastifyReply);
    return etat;
  };
  return { recevoir, compteur, avancer: (ms: number) => { t += ms; } };
}

describe('le plafond de chaque famille, par la garde de clé, en Free', () => {
  it('🔴 une IA qui rouvre sa session à chaque appel garde ses 500 appels d’outils par heure ; le 501e est refusé par le plafond d’appels', async () => {
    expect(DROITS.base.limites).toMatchObject({ appelsMinute: 30, appelsHeure: 500 });
    const { recevoir, avancer } = monter();
    for (let i = 1; i <= 500; i += 1) {
      for (const message of [INITIALISER, NOTIFICATION, APPELER]) expect((await recevoir(message)).code, `action ${i}, ${message.method}`).toBeNull();
      avancer(7_000);
    }
    expect((await recevoir(INITIALISER)).code).toBeNull();
    expect((await recevoir(NOTIFICATION)).code).toBeNull();
    const refus = await recevoir(APPELER);
    expect(refus.code).toBe(429);
    expect(refus.corps).toEqual({ error: 'trop de requêtes : plafond de l’espace atteint, 500 appels par heure', code: 'rate_limited' });
    expect(refus.entetes).toMatchObject({ 'retry-after': '100', 'x-ratelimit-limit': '500', 'x-ratelimit-remaining': '0' });
  });

  it('🔴 le protocole a son plafond, trois fois celui des appels, refusé avec SON message, sans rien prendre aux appels', async () => {
    const { recevoir, compteur, avancer } = monter();
    for (let i = 0; i < 90; i += 1) {
      const r = await recevoir(i % 2 ? LISTER : INITIALISER);
      expect(r.code, String(i)).toBeNull();
      expect(r.entetes, 'aucun x-ratelimit : ils décrivent la fenêtre des appels').toEqual({});
    }
    avancer(20_000);
    const refus = await recevoir(LISTER);
    expect(refus.code).toBe(429);
    expect(refus.corps).toEqual({
      error: 'trop de messages de protocole MCP, 90 par minute au plus : gardez la session ouverte entre deux appels d’outils', code: 'rate_limited',
    });
    expect(refus.entetes).toEqual({ 'retry-after': '40' });
    expect(await compteur.lister('api.minute|', 3_600_000)).toEqual([]);
    expect(await compteur.lister('api.heure|', 3_600_000)).toEqual([]);
    const appel = await recevoir(APPELER);
    expect(appel.code).toBeNull();
    expect(appel.entetes).toMatchObject({ 'x-ratelimit-limit': '30', 'x-ratelimit-remaining': '29' });
  });

  it('🔴 un espace au plafond d’appels peut encore s’initialiser et lister ; /v1 et tools/call partagent le même plafond', async () => {
    const { recevoir } = monter();
    for (let i = 0; i < 30; i += 1) {
      expect((await (i % 2 ? recevoir(APPELER) : recevoir({ method: 'initialize' }, { route: '/v1/contacts' }))).code, String(i)).toBeNull();
    }
    expect((await recevoir(APPELER)).code).toBe(429);
    expect((await recevoir(INITIALISER, { route: '/v1/contacts' })).code, 'un corps qui imite le protocole reste un appel').toBe(429);
    for (const m of [INITIALISER, NOTIFICATION, LISTER]) expect((await recevoir(m)).code, m.method).toBeNull();
    expect((await recevoir(undefined, { methode: 'GET' })).code).toBeNull();
  });

  it('le plafond du protocole suit le réglage de l’espace ; un plafond d’appels à 0 n’en donne aucun', async () => {
    const regle = monter({ reglage: { ...SANS_REGLAGE, minute: 2 } });
    for (let i = 0; i < 6; i += 1) expect((await regle.recevoir(INITIALISER)).code).toBeNull();
    expect((await regle.recevoir(INITIALISER)).corps).toMatchObject({ error: expect.stringContaining('6 par minute') });
    const eteint = monter({ defauts: { minute: 0, heure: 0 } });
    for (let i = 0; i < 200; i += 1) expect((await eteint.recevoir(INITIALISER)).code).toBeNull();
    expect(await eteint.compteur.lister('api.', 3_600_000)).toEqual([]);
  });

  it('🔴 le plus grand réglage, multiplié, tient encore dans l’entier du compteur', async () => {
    const vus: Array<number | null> = [];
    const espace = new PlafondEspace({ minute: 60, heure: 1000 }, { reglage: async () => ({ ...SANS_REGLAGE, minute: 2_147_483_647 }) }, {
      compter: async (c) => {
        vus.push(...c.map((x) => x.max));
        return { accepte: true, maintenantMs: 0, fenetres: c.map((x) => ({ cle: x.cle, max: x.max, pleine: false, compte: 1, finMs: 1 })) };
      },
      lister: async () => [],
    }, plafondGlobalEteint(), { limitesApi: async () => DROITS.base.limites });
    expect(await espace.consommer('t1', {} as FastifyReply, 'protocole')).toBe(true);
    expect(vus).toEqual([2_147_483_647, 1500]);
  });

  it('la clé du relais garde son compteur par clé, quel que soit le corps', async () => {
    const { recevoir, compteur } = monter({ relais: 2 });
    const relais = (corps: unknown) => recevoir(corps, { route: '/mcp', cle: RELAIS });
    expect((await relais(INITIALISER)).entetes).toMatchObject({ 'x-ratelimit-limit': '2' });
    expect((await relais(APPELER)).code).toBeNull();
    expect((await relais(INITIALISER)).code).toBe(429);
    expect(await compteur.lister('api.', 3_600_000)).toEqual([]);
  });
});
