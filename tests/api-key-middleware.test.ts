import { describe, it, expect } from 'vitest';
import { makeRequireApiKey, requireScope } from '../src/auth/api-key';
import { RateLimiter } from '../src/auth/rate-limit';
import { sha256Hex } from '../src/lib/signature';
import type { ApiKeyLookup } from '../src/auth/api-key-store.pg';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { cleApiDeTest, aucunJetonOauth, aucunClient, aucunNumeroGele } from './aide/cle-api';
import { plafondsDeTest } from './aide/plafonds';
import type { GelNumeros } from '../src/comptes/gel';
import type { AccesOauthLookup } from '../src/oauth/store.pg';

class FakeKeys implements ApiKeyLookup {
  touched = 0;
  constructor(private readonly raw: string, private readonly rec: { id: string; tenantId: string; scopes: string[] }) {}
  async findActiveByHash(hash: string) { return hash === sha256Hex(this.raw) ? this.rec : null; }
  async touchLastUsed() { this.touched += 1; }
}

function fakeReq(auth?: string): FastifyRequest {
  return { headers: auth ? { authorization: auth } : {} } as unknown as FastifyRequest;
}
function fakeReply() {
  const state: { statusCode: number | null; body: unknown; headers: Record<string, string> } = { statusCode: null, body: undefined, headers: {} };
  const reply = {
    code(c: number) { state.statusCode = c; return reply; },
    header(k: string, v: string) { state.headers[k.toLowerCase()] = v; return reply; },
    async send(b: unknown) { state.body = b; return reply; },
  };
  return { reply: reply as unknown as FastifyReply, state };
}

const REC = { id: 'k1', tenantId: 't1', scopes: ['contacts:write'] };

/**
 * ⚠️ DES CLÉS AU FORMAT QUE LE PRODUIT ÉMET VRAIMENT (2026-09-14). Ces cas s'authentifiaient avec
 * « mba_ok », une clé de deux caractères que le générateur n'a jamais pu produire : tant que la garde ne
 * regardait que le préfixe, ça ne se voyait pas. Depuis qu'elle contrôle le FORMAT, un tel jeton est
 * refusé, et c'est le bon comportement.
 *
 * ⚠️ LE PRÉ-FILTRE EST LARGE ICI (1 000/minute) : ces cas éprouvent le plafond de l'ESPACE (2026-09-25), et
 * un pré-filtre serré le masquerait en refusant avant lui.
 */
const CLE = cleApiDeTest('ok');
const prefiltreLarge = (): RateLimiter => new RateLimiter(1000, 60_000);

describe('makeRequireApiKey', () => {
  it('clé valide -> pose req.auth synthétique role=api + apiScopes, touchLastUsed, headers', async () => {
    const guard = makeRequireApiKey(new FakeKeys(CLE, REC), plafondsDeTest({ minute: 5 }), prefiltreLarge(), aucunJetonOauth, aucunClient, aucunNumeroGele);
    const req = fakeReq(`Bearer ${CLE}`);
    const { reply, state } = fakeReply();
    await guard(req, reply);
    expect(state.statusCode).toBeNull(); // pas de réponse d'erreur -> passe
    expect(req.auth).toEqual({ userId: 'apikey:k1', tenantId: 't1', role: 'api' });
    expect(req.apiScopes).toEqual(['contacts:write']);
    expect(state.headers['x-ratelimit-limit']).toBe('5');
  });

  it('absente / mauvais préfixe / inconnue -> 401', async () => {
    const guard = makeRequireApiKey(new FakeKeys(CLE, REC), plafondsDeTest({ minute: 5 }), prefiltreLarge(), aucunJetonOauth, aucunClient, aucunNumeroGele);
    for (const h of [undefined, 'Bearer jwtish', `Bearer ${cleApiDeTest('inconnue')}`, 'Bearer mba_trop_court']) {
      const { reply, state } = fakeReply();
      await guard(fakeReq(h), reply);
      expect(state.statusCode).toBe(401);
    }
  });

  it('plafond de l’espace dépassé -> 429 + retry-after', async () => {
    const guard = makeRequireApiKey(new FakeKeys(CLE, REC), plafondsDeTest({ minute: 1 }), prefiltreLarge(), aucunJetonOauth, aucunClient, aucunNumeroGele);
    const first = fakeReply();
    await guard(fakeReq(`Bearer ${CLE}`), first.reply);
    expect(first.state.statusCode).toBeNull(); // 1re passe
    const second = fakeReply();
    await guard(fakeReq(`Bearer ${CLE}`), second.reply);
    expect(second.state.statusCode).toBe(429);
    expect(second.state.headers['retry-after']).toBeDefined();
    expect(second.state.headers['x-ratelimit-remaining']).toBe('0');
  });
});

describe('requireScope', () => {
  it('scope présent -> passe ; absent -> 403', async () => {
    const req = { apiScopes: ['contacts:write'] } as unknown as FastifyRequest;
    const ok = fakeReply();
    await requireScope('contacts:write')(req, ok.reply);
    expect(ok.state.statusCode).toBeNull();
    const ko = fakeReply();
    await requireScope('sends:create')(req, ko.reply);
    expect(ko.state.statusCode).toBe(403);
  });
});

/**
 * LE NUMÉRO GELÉ (comptes à plusieurs numéros, spec du 2026-12-29) : la clé ou le jeton d’un espace ajouté que la formule
 * de son compte ne couvre plus reçoit le refus d’offre, sous la forme exacte du refus d’un membre hors des places de l’offre.
 */
describe('makeRequireApiKey et un espace gelé', () => {
  const t1Gele: GelNumeros = { horsOffre: async (t) => (t === 't1' ? { limite: 'numeros', max: 1, offre: 'base', rang: 4 } : null) };
  const REFUS = { code: 'plan_limit_reached', limite: 'numeros', max: 1, acces: 'suspendu' };

  it('🔴 la clé d’un espace gelé reçoit le refus d’offre : 402, la limite de numéros, et la requête ne passe pas', async () => {
    const guard = makeRequireApiKey(new FakeKeys(CLE, REC), plafondsDeTest({ minute: 5 }), prefiltreLarge(), aucunJetonOauth, aucunClient, t1Gele);
    const req = fakeReq(`Bearer ${CLE}`);
    const { reply, state } = fakeReply();
    await guard(req, reply);
    expect(state.statusCode).toBe(402);
    expect(state.body).toMatchObject(REFUS);
    // Le cinquième numéro d'un compte revenu en Free : la formule nommée est celle qui le COUVRE, pas la première au-dessus.
    expect((state.body as { error: string }).error).toMatch(/1 numéro WhatsApp\. Passez en Business pour la lever/);
    expect(req.auth).toBeUndefined();
  });

  it('🔴 le jeton d’une IA sur un espace gelé reçoit le même refus, même si sa personne tient dans l’offre', async () => {
    const JETON = `mbo_${'j'.repeat(43)}`;
    const jetons: AccesOauthLookup = {
      resoudreAcces: async () => ({
        valide: true, tenantId: 't1', tenantStatus: 'active', scopes: ['mcp:read'], userId: 'u1', autorisationId: 'a1', horsOffre: null,
        client: { id: 'https://claude.ai/oauth/claude-code-client-metadata', hote: null, nom: null },
      }),
    };
    const guard = makeRequireApiKey(new FakeKeys(CLE, REC), plafondsDeTest({ minute: 5 }), prefiltreLarge(), jetons, aucunClient, t1Gele);
    const req = fakeReq(`Bearer ${JETON}`);
    const { reply, state } = fakeReply();
    await guard(req, reply);
    expect(state.statusCode).toBe(402);
    expect(state.body).toMatchObject(REFUS);
    expect(req.auth).toBeUndefined();
  });

  it('la clé d’un espace que sa formule couvre passe comme avant, et sa dernière utilisation se note', async () => {
    const keys = new FakeKeys(CLE, { ...REC, tenantId: 't2' });
    const guard = makeRequireApiKey(keys, plafondsDeTest({ minute: 5 }), prefiltreLarge(), aucunJetonOauth, aucunClient, t1Gele);
    const req = fakeReq(`Bearer ${CLE}`);
    const { reply, state } = fakeReply();
    await guard(req, reply);
    expect(state.statusCode).toBeNull();
    expect(req.auth).toMatchObject({ tenantId: 't2' });
    expect(keys.touched).toBe(1);
  });

  it('un espace suspendu reste refusé en 403 avant le gel : l’arrêt d’urgence dit sa propre cause', async () => {
    const keys: ApiKeyLookup = { findActiveByHash: async () => ({ ...REC, tenantStatus: 'locked' }), touchLastUsed: async () => {} };
    const guard = makeRequireApiKey(keys, plafondsDeTest({ minute: 5 }), prefiltreLarge(), aucunJetonOauth, aucunClient, t1Gele);
    const { reply, state } = fakeReply();
    await guard(fakeReq(`Bearer ${CLE}`), reply);
    expect(state.statusCode).toBe(403);
    expect(state.body).toMatchObject({ code: 'tenant_locked' });
  });
});
