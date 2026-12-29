import { describe, it, expect, beforeAll, vi } from 'vitest';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signLienNumero, signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import { ACTIONS_SANS_RETOUR, annuleeParRedirection, connecterParRedirection, registerEmbeddedSignup, type EmbeddedSignupRouteDeps } from '../src/http/embedded-signup';
import type { MetaInscriptionDep } from '../src/account/connexion-numero';
import { monterAvecEtapeEspace } from '../src/http/scope';
import { TenantConflictError, SecondNumeroRefuseError } from '../src/account/es-store.pg';
import { capturerJournal } from './journal';
import { metaInscriptionInerte, signupInerte } from './routes-inertes';

const SECRET = 'test-secret';
let adminTok = '';
let agentTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  agentTok = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
});
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };
const h = (t: string) => ({ headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` } });

interface Cap {
  exchanged: string[];
  verifiedWaba: string[];
  linked: Array<{ tenantId: string; wabaId: string; phoneNumberId: string; displayPhoneNumber: string | null }>;
  subscribed: string[];
  registered: Array<{ phoneNumberId: string; pin: string }>;
  saved: Array<{ wabaId: string; tenantId: string; token: string; pin: string | null }>;
  /** Les numéros pour lesquels la route a demandé le crédit de bienvenue. */
  offerts: Array<{ tenantId: string; phoneNumberId: string }>;
  /** Les comptes WhatsApp reliés SANS numéro (fin de fenêtre sans numéro, lot 3b). */
  sansNumero: Array<{ tenantId: string; wabaId: string }>;
  /** Le marquage de coexistence de chaque rattachement (plan 2026-10-24, tâche 2). */
  coexistences: Array<boolean | null>;
  /** Les espaces dont l'appareil lié par QR code a été retiré (passage en coexistence). */
  retraits: string[];
  /** Les connexions faites par la fenêtre du partenaire (lot E du Crédit WhatsApp), signalées à Julien. */
  parLaLigne: Array<{ tenantId: string; wabaId: string; phoneNumberId: string | null; numero: string | null }>;
  /** Les fins par la fenêtre du partenaire refusées chez nous (relecture du lot E, jaune 1), signalées à Julien. */
  refusees: Array<{ tenantId: string; statut: number; wabaId: string | null; phoneNumberId: string | null }>;
  /** Le journal d'audit de la route. */
  audits: Array<{ action: string; detail: unknown }>;
}

function app(
  over: Partial<MetaInscriptionDep> & {
    configId?: string; numeroDuTenant?: EmbeddedSignupRouteDeps['numeroDuTenant']; solution?: string | null;
    lien?: EmbeddedSignupRouteDeps['lienRedirection'];
    ailleurs?: string[];
  } = {},
  linkTenant?: EmbeddedSignupRouteDeps['inscriptions']['linkTenant'],
  offrirCredit?: EmbeddedSignupRouteDeps['offrirCredit'],
  lierCompteSansNumero?: EmbeddedSignupRouteDeps['inscriptions']['lierCompteSansNumero'],
) {
  const cap: Cap = { exchanged: [], verifiedWaba: [], linked: [], subscribed: [], registered: [], saved: [], offerts: [], sansNumero: [], coexistences: [], retraits: [], parLaLigne: [], refusees: [], audits: [] };
  const { configId = 'cfg-123', numeroDuTenant, solution = null, lien, ailleurs, ...meta } = over;
  const deps: EmbeddedSignupRouteDeps = {
    ...signupInerte,
    configId,
    appId: 'app-1',
    graphVersion: 'v25.0',
    meta: {
      ...metaInscriptionInerte,
      exchangeCode: async (code) => { cap.exchanged.push(code); return 'BIZ_TOKEN'; },
      verifyWaba: async (wabaId) => { cap.verifiedWaba.push(wabaId); },
      getPhone: async () => ({ displayPhoneNumber: '+33525680250', verifiedName: 'Messaging Me Tech', status: 'CONNECTED' }),
      subscribeApp: async (wabaId) => { cap.subscribed.push(wabaId); },
      register: async (phoneNumberId, _tok, pin) => { cap.registered.push({ phoneNumberId, pin }); },
      ...meta,
    },
    inscriptions: {
      linkTenant: linkTenant ?? (async (input) => {
        cap.linked.push({ tenantId: input.tenantId, wabaId: input.wabaId, phoneNumberId: input.phoneNumberId, displayPhoneNumber: input.displayPhoneNumber });
        cap.coexistences.push(input.coexistence);
        return input.coexistence === true;
      }),
      lierCompteSansNumero: lierCompteSansNumero ?? (async (input) => { cap.sansNumero.push({ tenantId: input.tenantId, wabaId: input.wabaId }); }),
    },
    saveCredentials: async (wabaId, tenantId, token, pin) => { cap.saved.push({ wabaId, tenantId, token, pin }); },
    offrirCredit: offrirCredit ?? (async (tenantId, phoneNumberId) => { cap.offerts.push({ tenantId, phoneNumberId }); }),
    retirerCompteApplication: async (tenantId) => { cap.retraits.push(tenantId); return 'retire'; },
    leverCoupure: async () => false,
    noterHistorique: async () => {},
    numeroCoupe: async () => null,
    solutionDuPartenaire: async () => solution,
    connexionParLaLigne: async (tenantId, n) => { cap.parLaLigne.push({ tenantId, ...n }); },
    fenetreRefusee: async (tenantId, i) => { cap.refusees.push({ tenantId, ...i }); },
    audit: async (_tenant, _acteur, action, _cible, detail) => { cap.audits.push({ action, detail }); },
    // L'activation du numéro a son propre fichier (`tests/numero-activation.test.ts`). Ici, ces dépendances
    // LÈVENT au lieu de ne rien faire : si un chemin d'inscription se mettait à les appeler, il faut le voir,
    // pas le laisser passer sous un faux silence.
    // Lu par l'inscription seulement pour départager plusieurs comptes ou numéros (un renouvellement) : ailleurs, il lève.
    numeroDuTenant: numeroDuTenant ?? (async () => { throw new Error('non attendu dans ce test'); }),
    etatNumero: async () => { throw new Error('non attendu dans ce test'); },
    demanderCode: async () => { throw new Error('non attendu dans ce test'); },
    verifierCode: async () => { throw new Error('non attendu dans ce test'); },
    enregistrerNumero: async () => { throw new Error('non attendu dans ce test'); },
    sauverPin: async () => { throw new Error('non attendu dans ce test'); },
    // Délier et relier (migration 0180) ont leurs tests dans `tests/numero-activation.test.ts`.
    delierNumero: async () => { throw new Error('non attendu dans ce test'); },
    relierNumero: async () => { throw new Error('non attendu dans ce test'); },
    // La minute entre deux demandes de code : `tests/numero-activation.test.ts` l'éprouve. Ici, aucun chemin ne la prend.
    verrous: { prendre: async () => { throw new Error('non attendu dans ce test'); }, relacher: async () => {} },
    ...(lien ? { lienRedirection: lien } : {}),
    ...(ailleurs ? { comptesDAutresEspaces: async () => new Set(ailleurs) } : {}),
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, embeddedSignup: deps }), cap, deps };
}

const BODY = { code: 'code-abc', wabaId: 'waba-1', phoneNumberId: 'pn-1' };

describe('la connexion par redirection, sur téléphone (2026-12-21)', () => {
  it('🔴 le lien de départ porte l’espace et le membre de la SESSION, et la coexistence demandée ; 503 sans configuration', async () => {
    const demandes: unknown[] = [];
    const { server } = app({ lien: (e) => { demandes.push(e); return 'https://www.facebook.com/v25.0/dialog/oauth?x=1'; } });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/lien?coexistence=1', ...h(adminTok) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ url: 'https://www.facebook.com/v25.0/dialog/oauth?x=1' });
    expect(demandes).toEqual([{ tenantId: 't1', userId: 'u1', viaLien: false, coexistence: true, historique: false }]);
    expect((await server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/lien', ...h(adminTok) })).statusCode).toBe(200);
    expect(demandes[1]).toMatchObject({ coexistence: false });
    // Le Oui à « Reprendre vos conversations récentes ? » part avec, et seulement lui.
    await server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/lien?coexistence=1&historique=1', ...h(adminTok) });
    expect(demandes[2]).toMatchObject({ coexistence: true, historique: true });
    // Un agent n'a pas la garde de la connexion ; un autre espace non plus.
    expect((await server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/lien', ...h(agentTok) })).statusCode).toBe(403);
    expect((await server.inject({ method: 'GET', url: '/tenants/t2/embedded-signup/lien', ...h(adminTok) })).statusCode).toBe(403);
    expect(demandes).toHaveLength(3);
    await server.close();
    const sans = app();
    expect((await sans.server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/lien', ...h(adminTok) })).statusCode).toBe(503);
    await sans.server.close();
  });

  it('🔴 le départ par le lien de l’IA : pour SON espace seulement, marqué « lien » ; 503 sans configuration', async () => {
    const { deps, server } = app();
    await server.close();
    const demandes: unknown[] = [];
    let url: string | null = 'https://www.facebook.com/v25.0/dialog/oauth?x=1';
    deps.lienRedirection = (e) => { demandes.push(e); return url; };
    const parLien = Fastify();
    const garde = async (req: FastifyRequest): Promise<void> => { req.auth = { userId: 'u1', tenantId: 't1', role: 'admin', viaLien: true }; };
    // La garde d'une session d'admin refuse un lien : la route qui la porterait rendrait 401 ici.
    const gardeAdmin = async (_req: FastifyRequest, reply: FastifyReply): Promise<void> => { await reply.code(401).send({ error: 'token invalide ou expiré' }); };
    monterAvecEtapeEspace(parLien, () => registerEmbeddedSignup(parLien, deps, garde, gardeAdmin));
    const partir = (espace: string, suite = '') => parLien.inject({
      method: 'GET', url: `/tenants/${espace}/embedded-signup/lien?coexistence=1${suite}`, headers: { origin: 'https://paul.agences.exemple' },
    });
    const res = await partir('t1', '&historique=1');
    expect([res.statusCode, res.json()]).toEqual([200, { url }]);
    expect(demandes).toEqual([{ tenantId: 't1', userId: 'u1', viaLien: true, coexistence: true, historique: true, origine: 'https://paul.agences.exemple' }]);
    expect((await partir('t2')).statusCode).toBe(403);
    expect(demandes).toHaveLength(1);
    url = null;
    expect((await partir('t1')).statusCode).toBe(503);
    await parLien.close();
  });

  it('🔴 sur le serveur construit, un vrai lien : le départ avant la connexion, plus rien après, jamais pour un autre espace', async () => {
    const { deps, server } = app();
    await server.close();
    const demandes: unknown[] = [];
    let actif = false;
    deps.lienRedirection = (e) => { demandes.push(e); return 'https://www.facebook.com/v25.0/dialog/oauth?x=1'; };
    const vrai = buildServer({
      queue: new FakeQueue(), embeddedSignup: deps,
      auth: { users: noUsers, secret: SECRET, getUserState: async () => ({ role: 'admin', disabled: false, horsOffre: null, sessionsDepuis: null }) },
      numeroFourni: { numeroConnecte: async () => (actif ? { chiffres: '33600000000', aActiver: false } : null) } as never,
    });
    const lien = await signLienNumero({ tenantId: 't1', userId: 'u1' }, SECRET);
    const partir = (espace: string, jeton: string) => vrai.inject({ method: 'GET', url: `/tenants/${espace}/embedded-signup/lien?coexistence=1`, ...h(jeton) });
    expect((await partir('t1', lien)).statusCode).toBe(200);
    expect(demandes).toEqual([{ tenantId: 't1', userId: 'u1', viaLien: true, coexistence: true, historique: false }]);
    expect((await partir('t2', lien)).statusCode).toBe(403);
    actif = true;
    const apres = await partir('t1', lien);
    expect([apres.statusCode, apres.json().code]).toEqual([409, 'lien_termine']);
    expect(demandes).toHaveLength(1);
    // La session d'admin, elle, relie encore : une coexistence à refaire, un autre numéro.
    expect((await partir('t1', adminTok)).statusCode).toBe(200);
    await vrai.close();
  });

  it('🔴 au retour, l’échange du code redonne l’adresse de retour, et la connexion se trace marquée « redirection »', async () => {
    const adresses: Array<string | undefined> = [];
    const { cap, deps, server } = app({
      exchangeCode: async (code, adresse) => { cap.exchanged.push(code); adresses.push(adresse); return 'BIZ_TOKEN'; },
      wabasForToken: async () => ['waba-1'],
      listPhones: async () => [{ id: 'pn-1' }],
    });
    const r = await connecterParRedirection(deps, 't1', { auth: { userId: 'u1' } }, 'code-r', 'https://api.exemple.test/embedded-signup/retour');
    expect(r).toEqual({ ok: true, connected: true, aActiver: false });
    expect(adresses).toEqual(['https://api.exemple.test/embedded-signup/retour']);
    expect(cap.linked).toEqual([expect.objectContaining({ tenantId: 't1', wabaId: 'waba-1', phoneNumberId: 'pn-1' })]);
    expect(cap.audits).toContainEqual({ action: 'numero.connecte', detail: expect.objectContaining({ redirection: true, parLaLigne: false }) });
    await server.close();
  });

  it('🔴 le client quitte Meta : la trace est de celles que l’attente de l’IA lit, la page en dit autant', async () => {
    const { cap, deps, server } = app();
    await annuleeParRedirection(deps, 't1', { auth: { userId: 'u1', viaLien: true } }, 'user_denied');
    expect(cap.audits).toEqual([{ action: 'numero.fenetre_annulee', detail: { redirection: true, raison: 'user_denied', via: 'lien_claude_code' } }]);
    expect(ACTIONS_SANS_RETOUR).toContain(cap.audits[0]!.action);
    await server.close();
  });

  it('🔴 un départ en coexistence passe l’événement de fin : la coexistence tient même si Meta dément is_on_biz_app, sans /register', async () => {
    const { cap, deps, server } = app({
      wabasForToken: async () => ['waba-1'],
      listPhones: async () => [{ id: 'pn-1' }],
      getPhone: async () => ({ displayPhoneNumber: '+33600000000', verifiedName: 'X', status: 'PENDING', codeVerificationStatus: 'VERIFIED' }),
      surApplication: async () => false,
    });
    await connecterParRedirection(deps, 't1', { auth: { userId: 'u1' } }, 'code-r', 'https://r', { coexistence: true, historique: false });
    expect(cap.coexistences).toEqual([true]);
    expect(cap.registered).toEqual([]);
    await server.close();
  });

  it('🔴 plusieurs comptes chez Meta : le SEUL possible, jamais le plus probable (essai du 2026-12-22)', async () => {
    type Compte = { phones?: number; app: boolean | null };
    const monter = (comptes: Record<string, Compte>, o: { ailleurs?: string[]; numero?: string } = {}) => app({
      ailleurs: o.ailleurs ?? [],
      numeroDuTenant: async () => o.numero ?? null,
      wabasForToken: async () => Object.keys(comptes),
      listPhones: async (w) => Array.from({ length: comptes[w]!.phones ?? 1 }, (_x, k) => ({ id: `pn-${w}-${k}` })),
      surApplication: async (id) => comptes[id.split('-')[1]!]!.app,
    });
    const aller = async (m: ReturnType<typeof monter>, coexistence: boolean) => {
      const r = await connecterParRedirection(m.deps, 't1', { auth: { userId: 'u1' } }, 'c', 'https://r', { coexistence, historique: false });
      await m.server.close();
      return r;
    };
    // Un compte de l'API et un de l'application : le mode du départ désigne le bon.
    for (const [coexistence, attendu] of [[true, 'app'], [false, 'api']] as const) {
      const m = monter({ api: { app: false }, app: { app: true } });
      expect(await aller(m, coexistence)).toMatchObject({ ok: true, connected: true });
      expect(m.cap.linked).toEqual([expect.objectContaining({ wabaId: attendu, phoneNumberId: `pn-${attendu}-0` })]);
    }
    // Celui d'un autre espace ne compte pas.
    const pris = monter({ pris: { app: true }, libre: { app: true } }, { ailleurs: ['pris'] });
    await aller(pris, true);
    expect(pris.cap.linked).toEqual([expect.objectContaining({ wabaId: 'libre' })]);
    // Le moindre doute refuse : deux possibles, un compte pas encore garni, deux numéros, Meta muet, un espace déjà numéroté.
    for (const [quoi, m] of Object.entries({
      deux: monter({ a: { app: true }, b: { app: true } }),
      vide: monter({ a: { app: true }, neuf: { app: true, phones: 0 } }),
      double: monter({ a: { app: true }, b: { app: true, phones: 2 } }),
      muet: monter({ a: { app: true }, neuf: { app: null } }),
      numerote: monter({ a: { app: true }, b: { app: false } }, { numero: 'pn-ailleurs' }),
    })) {
      expect(await aller(m, true), quoi).toEqual({ ok: false, cause: 'plusieurs_comptes' });
      expect(m.cap.linked, quoi).toEqual([]);
    }
  });

  it('🔴 la fenêtre muette, elle, ne devine jamais : son mode n’est pas connu', async () => {
    const { server, cap } = app({
      numeroDuTenant: async () => null,
      wabasForToken: async () => ['api', 'app'],
      listPhones: async (w) => [{ id: `pn-${w}` }],
      surApplication: async (id) => id === 'pn-app',
    });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify({ code: 'c' }) });
    expect(res.statusCode).toBe(409);
    expect(cap.linked).toEqual([]);
    await server.close();
  });

  it('un retour rejoué (code déjà échangé) sur un espace qui a son numéro : « relié », sans trace d’échec', async () => {
    const { cap, deps, server } = app({
      exchangeCode: async () => { throw new Error('code déjà utilisé'); },
      numeroDuTenant: async () => 'pn-1',
    });
    expect(await connecterParRedirection(deps, 't1', { auth: { userId: 'u1' } }, 'code-r', 'https://r')).toEqual({ ok: true, connected: true, aActiver: false });
    expect(cap.audits.map((a) => a.action)).not.toContain('numero.connexion_echouee');
    const sans = app({ exchangeCode: async () => { throw new Error('code déjà utilisé'); }, numeroDuTenant: async () => null });
    expect(await connecterParRedirection(sans.deps, 't1', { auth: { userId: 'u1' } }, 'code-r', 'https://r')).toEqual({ ok: false, cause: 'echange_code' });
    expect(sans.cap.audits.map((a) => a.action)).toContain('numero.connexion_echouee');
    // 🔴 Un numéro que Meta a coupé était à l'espace avant ce départ, qui devait le refaire : l'échec se dit et se trace.
    const coupe = app({ exchangeCode: async () => { throw new Error('refusé'); }, numeroDuTenant: async () => 'pn-1' });
    coupe.deps.numeroCoupe = async () => ({ id: 'pn-1', affiche: null });
    expect(await connecterParRedirection(coupe.deps, 't1', { auth: { userId: 'u1' } }, 'code-r', 'https://r')).toEqual({ ok: false, cause: 'echange_code' });
    expect(coupe.cap.audits.map((a) => a.action)).toContain('numero.connexion_echouee');
    await server.close();
    await sans.server.close();
    await coupe.server.close();
  });

  it('un refus au retour se trace comme celui de la fenêtre, marqué « redirection », et rend sa cause', async () => {
    const { cap, deps, server } = app({ wabasForToken: async () => [] });
    const r = await connecterParRedirection(deps, 't1', { auth: { userId: 'u1' } }, 'code-r', 'https://r');
    expect(r).toEqual({ ok: false, cause: 'aucun_compte' });
    expect(cap.audits).toContainEqual({ action: 'numero.connexion_echouee', detail: { statut: 422, parLaLigne: false, redirection: true, cause: 'aucun_compte' } });
    expect([cap.linked, cap.saved]).toEqual([[], []]);
    await server.close();
  });
});

describe('GET /embedded-signup/config', () => {
  it('admin -> 200 avec appId/configId (enabled true)', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/config', ...h(adminTok) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ enabled: true, appId: 'app-1', configId: 'cfg-123', graphVersion: 'v25.0' });
    await server.close();
  });

  it('configId vide -> enabled false (le front garde le placeholder)', async () => {
    const { server } = app({ configId: '' });
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/config', ...h(adminTok) });
    expect(res.json()).toMatchObject({ enabled: false });
    await server.close();
  });

  it('agent -> 403', async () => {
    const { server } = app();
    const res = await server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/config', ...h(agentTok) });
    expect(res.statusCode).toBe(403);
    await server.close();
  });

  it('🔴 l’identifiant de la solution du partenaire ne part qu’à l’espace que sa règle désigne (lot E du Crédit WhatsApp)', async () => {
    // La règle (`solutionDuPartenaire`) a ses tests ; ici, la route ne rend que ce qu'elle dit, et rien sans configuration.
    const avec = app({ solution: 'sol-1' });
    expect((await avec.server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/config', ...h(adminTok) })).json()).toMatchObject({ solutionId: 'sol-1' });
    await avec.server.close();
    const sans = app();
    expect((await sans.server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/config', ...h(adminTok) })).json().solutionId).toBeNull();
    await sans.server.close();
    const inactif = app({ configId: '', solution: 'sol-1' });
    expect((await inactif.server.inject({ method: 'GET', url: '/tenants/t1/embedded-signup/config', ...h(adminTok) })).json().solutionId).toBeNull();
    await inactif.server.close();
  });
});

describe('POST /embedded-signup/complete', () => {
  it('🔴 une connexion par la ligne du partenaire est signalée à Julien (lot E), et l’audit le garde (relecture du lot E, jaune 3) ; une connexion directe, jamais', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: { ...BODY, parLaLigne: true } });
    expect(res.statusCode).toBe(200);
    expect(cap.parLaLigne).toEqual([{ tenantId: 't1', wabaId: 'waba-1', phoneNumberId: 'pn-1', numero: '+33525680250', coexistence: false }]);
    expect(cap.refusees).toEqual([]);
    expect(cap.audits).toEqual([{ action: 'numero.connecte', detail: expect.objectContaining({ wabaId: 'waba-1', parLaLigne: true }) }]);
    await server.close();
    const directe = app();
    await directe.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(directe.cap.parLaLigne).toEqual([]);
    expect(directe.cap.audits).toEqual([{ action: 'numero.connecte', detail: expect.objectContaining({ parLaLigne: false }) }]);
    await directe.server.close();
  });

  it('🔴 une fin par la fenêtre du partenaire refusée chez nous est signalée à Julien, le compte étant peut-être déjà partagé (relecture du lot E, jaune 1) ; une connexion directe refusée, jamais', async () => {
    // Le compte ne nous appartient pas (anti-hijack) : rien n'est relié, mais le partage chez Meta a pu se faire.
    const ratee = app({ verifyWaba: async () => { throw new Error('pas à vous'); } });
    const r = await ratee.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: { ...BODY, parLaLigne: true } });
    expect(r.statusCode).toBe(422);
    expect(ratee.cap.parLaLigne).toEqual([]);
    expect(ratee.cap.refusees).toEqual([{ tenantId: 't1', statut: 422, wabaId: 'waba-1', phoneNumberId: 'pn-1' }]);
    await ratee.server.close();
    const directe = app({ verifyWaba: async () => { throw new Error('pas à vous'); } });
    await directe.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(directe.cap.refusees).toEqual([]);
    await directe.server.close();
  });

  it('🔴 le refus d’une fin par la fenêtre du partenaire écrit sa cause au journal du serveur, que l’alerte cite (relecture du lot E7, jaune 5) ; une connexion directe refusée, non', async () => {
    const ratee = app({ verifyWaba: async () => { throw new Error('pas à vous'); } });
    const { lignes } = await capturerJournal(() => ratee.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: { ...BODY, parLaLigne: true } }));
    const cause = lignes.filter((l) => l.msg === 'fenetre_partenaire_refusee');
    expect(cause).toEqual([expect.objectContaining({ lvl: 'warn', tenantId: 't1', statut: 422, error: expect.any(String) })]);
    await ratee.server.close();
    const directe = app({ verifyWaba: async () => { throw new Error('pas à vous'); } });
    const d = await capturerJournal(() => directe.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY }));
    expect(d.lignes.filter((l) => l.msg === 'fenetre_partenaire_refusee')).toEqual([]);
    await directe.server.close();
  });

  it('🔴 une fin par la fenêtre du partenaire qui LÈVE en route est signalée à Julien avant de remonter en 500 : le compte est peut-être partagé et relié à moitié (relecture du lot E5, jaune 7) ; une connexion directe, jamais', async () => {
    // Le rattachement lève (la base) : la fenêtre a fini chez Meta, le partage s'est peut-être fait.
    const enPanne = app({}, async () => { throw new Error('base indisponible'); });
    const r = await enPanne.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: { ...BODY, parLaLigne: true } });
    expect(r.statusCode).toBe(500);
    expect(enPanne.cap.refusees).toEqual([{ tenantId: 't1', statut: 500, wabaId: 'waba-1', phoneNumberId: 'pn-1' }]);
    expect(enPanne.cap.parLaLigne).toEqual([]);
    await enPanne.server.close();
    const directe = app({}, async () => { throw new Error('base indisponible'); });
    expect((await directe.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY })).statusCode).toBe(500);
    expect(directe.cap.refusees).toEqual([]);
    await directe.server.close();
  });

  it('🔴 un enregistrement refusé ou en panne après la fenêtre se journalise dans l’espace, son statut et la cause du refus (le parcours disséqué)', async () => {
    const refuse = app({ verifyWaba: async () => { throw new Error('pas à vous'); } });
    const r = await refuse.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(refuse.cap.audits).toEqual([{ action: 'numero.connexion_echouee', detail: { statut: r.statusCode, parLaLigne: false, cause: 'acces_refuse' } }]);
    await refuse.server.close();
    const enPanne = app({}, async () => { throw new Error('base indisponible'); });
    expect((await enPanne.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY })).statusCode).toBe(500);
    expect(enPanne.cap.audits).toEqual([{ action: 'numero.connexion_echouee', detail: { statut: 500, parLaLigne: false } }]);
    await enPanne.server.close();
  });

  it('numéro déjà CONNECTED : échange + link + subscribe + credentials, SANS register', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ connected: true, wabaId: 'waba-1', phoneNumberId: 'pn-1', displayPhoneNumber: '+33525680250' });
    expect(cap.exchanged).toEqual(['code-abc']);
    expect(cap.linked[0]).toMatchObject({ tenantId: 't1', wabaId: 'waba-1', phoneNumberId: 'pn-1', displayPhoneNumber: '+33525680250' });
    expect(cap.subscribed).toEqual(['waba-1']);
    expect(cap.registered).toHaveLength(0); // déjà connecté -> pas de register
    expect(cap.saved[0]).toMatchObject({ wabaId: 'waba-1', tenantId: 't1', token: 'BIZ_TOKEN', pin: null });
    await server.close();
  });

  it('numéro NEUF (status non CONNECTED) : register appelé avec un pin 6 chiffres, pin conservé', async () => {
    const { server, cap } = app({ getPhone: async () => ({ displayPhoneNumber: null, verifiedName: null, status: 'PENDING' }) });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(200);
    expect(cap.registered).toHaveLength(1);
    expect(cap.registered[0]!.pin).toMatch(/^\d{6}$/);
    expect(cap.saved[0]!.pin).toBe(cap.registered[0]!.pin);
    await server.close();
  });

  it('échange du code échoue -> 422, RIEN n\'est rattaché', async () => {
    const { server, cap } = app({ exchangeCode: async () => { throw new Error('Graph 400 (#100) : code expiré'); } });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(422);
    expect(cap.linked).toHaveLength(0);
    expect(cap.saved).toHaveLength(0);
    await server.close();
  });

  it('numéro déjà rattaché à un AUTRE workspace (link throw TenantConflictError) -> 409, pas de subscribe/register/save', async () => {
    const { server, cap } = app({}, async () => { throw new TenantConflictError('phone_number', 'pn-1'); });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(409);
    // Le journal de l'espace dit POURQUOI (axytq8, 2026-12-18 : un 409 sans cause, cinq motifs possibles).
    expect(cap.audits).toEqual([{ action: 'numero.connexion_echouee', detail: { statut: 409, parLaLigne: false, cause: 'rattache_ailleurs' } }]);
    // le conflit interrompt AVANT les étapes suivantes : rien n'est abonné, registré, ni sauvegardé.
    expect(cap.subscribed).toHaveLength(0);
    expect(cap.registered).toHaveLength(0);
    expect(cap.saved).toHaveLength(0);
    await server.close();
  });

  /**
   * UN SEUL numéro par espace (décision produit du 2026-08-31). Le message compte autant que le refus : sans
   * lui, l'opérateur conclut à une panne de l'embarquement et recommence en boucle.
   */
  it('🔴 un autre numéro après une coupure : le message dit lequel reprendre, et de ne pas déconnecter', async () => {
    const { server } = app({}, async () => { throw new SecondNumeroRefuseError('pn-deja', 'pn-nouveau', { affiche: '+33500000201', coupe: true }); });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(409);
    const message = res.json<{ error: string }>().error;
    expect(message).toContain('+33500000201');
    expect(message).toContain('conversations seraient effacées');
    expect(message).not.toContain('« Déconnecter le numéro »');
    await server.close();
  });

  it('second numéro sur le MÊME workspace -> 409, un message qui NOMME le numéro déjà là et dit quoi faire', async () => {
    const { server, cap } = app({}, async () => { throw new SecondNumeroRefuseError('pn-deja', 'pn-nouveau'); });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(409);
    const message = res.json<{ error: string }>().error;
    expect(message).toContain('pn-deja');
    expect(message).toContain('un seul numéro WhatsApp');
    expect(message).toContain('second espace');
    // Le renouvellement de l'Accueil aboutit ici quand l'admin choisit un autre numéro : le message dit quoi faire.
    expect(message).toContain('choisis ce même numéro');
    // Depuis le 2026-10-10, le geste qui libère l'espace existe : le message le nomme.
    expect(message).toContain('« Déconnecter le numéro »');
    expect(message).not.toContain('détache');
    // Comme pour le conflit inter-workspace : rien n'est abonné, registré ni sauvegardé derrière un refus.
    expect(cap.subscribed).toHaveLength(0);
    expect(cap.registered).toHaveLength(0);
    expect(cap.saved).toHaveLength(0);
    await server.close();
  });

  it('anti-hijack : le token ne possède PAS le WABA (verifyWaba throw) -> 422, RIEN persisté', async () => {
    const { server, cap } = app({ verifyWaba: async () => { throw new Error('Graph 403 (#200) : accès refusé au WABA'); } });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(422);
    expect(cap.linked).toHaveLength(0);
    expect(cap.subscribed).toHaveLength(0);
    expect(cap.saved).toHaveLength(0);
    await server.close();
  });

  it('anti-hijack : le token ne possède PAS le numéro (getPhone throw) -> 422, RIEN persisté', async () => {
    const { server, cap } = app({ getPhone: async () => { throw new Error('Graph 403 (#200) : accès refusé au numéro'); } });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(422);
    expect(cap.linked).toHaveLength(0);
    expect(cap.saved).toHaveLength(0);
    await server.close();
  });

  it('subscribe échoue -> 200 avec warnings (jamais de demi-échec silencieux)', async () => {
    const { server, cap } = app({ subscribeApp: async () => { throw new Error('Graph 403 : permission'); } });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ warnings?: string[] }>().warnings?.[0]).toMatch(/abonnement webhooks/);
    expect(cap.saved).toHaveLength(1); // le token est quand même conservé
    await server.close();
  });

  it('register échoue -> 200 avec warning et pin NON stocké', async () => {
    const { server, cap } = app({
      getPhone: async () => ({ displayPhoneNumber: null, verifiedName: null, status: null }),
      register: async () => { throw new Error('Graph 400 : pin mismatch'); },
    });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ warnings?: string[] }>().warnings?.some((w) => w.includes('register'))).toBe(true);
    expect(cap.saved[0]!.pin).toBeNull();
    await server.close();
  });

  it('body incomplet -> 400 ; agent -> 403 ; feature OFF -> 503', async () => {
    const { server } = app();
    // Sans `code` : le repêchage des identifiants est toujours câblé depuis le lot 3 de l'audit ponytail, donc
    // un corps qui n'a QUE le code n'est plus « incomplet ». Le code, lui, reste indispensable.
    const bad = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: {} });
    const agent = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(agentTok), payload: BODY });
    expect(bad.statusCode).toBe(400);
    expect(agent.statusCode).toBe(403);
    await server.close();
    const { server: off } = app({ configId: '' });
    const disabled = await off.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(disabled.statusCode).toBe(503);
    await off.close();
  });
});

/**
 * Popup MUETTE sur les identifiants. Meta ne les annonce que lorsqu'il exécute vraiment les étapes de
 * configuration : un client qui rouvre un parcours DÉJÀ abouti n'obtient qu'un code. Mesuré le 2026-08-17,
 * toute trace de filtrage retirée : le seul message reçu de facebook.com était le canal interne du SDK
 * portant le code. Tant qu'on exigeait les identifiants, ce client restait bloqué SANS RECOURS.
 */
describe('POST /embedded-signup/complete sans identifiants (parcours déjà abouti chez Meta)', () => {
  const repechage = {
    wabasForToken: async () => ['waba-decouvert'],
    listPhones: async () => [{ id: 'pn-decouvert' }],
  };

  it('🔴 code SEUL -> identifiants retrouvés depuis le token, rattachement complet', async () => {
    const { server, cap } = app(repechage);
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify({ code: 'code-abc' }) });
    expect(res.statusCode).toBe(200);
    expect(cap.linked).toEqual([{ tenantId: 't1', wabaId: 'waba-decouvert', phoneNumberId: 'pn-decouvert', displayPhoneNumber: '+33525680250' }]);
    // La preuve d'appartenance reste JOUÉE sur l'identifiant retrouvé : le repêchage ne l'a pas court-circuitée.
    expect(cap.verifiedWaba).toEqual(['waba-decouvert']);
    expect(cap.subscribed).toEqual(['waba-decouvert']);
    await server.close();
  });

  it('les identifiants ANNONCÉS par la popup restent prioritaires (aucun appel de repêchage)', async () => {
    let repeches = 0;
    const { server, cap } = app({ wabasForToken: async () => { repeches += 1; return ['autre']; }, listPhones: async () => [{ id: 'autre-pn' }] });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify(BODY) });
    expect(res.statusCode).toBe(200);
    expect(repeches).toBe(0);
    expect(cap.linked[0]).toMatchObject({ wabaId: 'waba-1', phoneNumberId: 'pn-1' });
    await server.close();
  });

  it('token n’exposant AUCUN compte -> 422 qui dit quoi faire, et RIEN n’est rattaché', async () => {
    const { server, cap } = app({ ...repechage, wabasForToken: async () => [] });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify({ code: 'code-abc' }) });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain('aucun compte WhatsApp');
    expect(cap.linked).toHaveLength(0);
    await server.close();
  });

  it('🔴 AMBIGUÏTÉ (plusieurs comptes, ou plusieurs numéros) -> 409, jamais un choix au hasard', async () => {
    // Rattacher le mauvais numéro serait bien pire qu'un message d'erreur.
    // L'espace n'a pas encore de numéro : rien ne départage.
    const sansNumeroActuel = { numeroDuTenant: async () => null };
    const deuxWabas = app({ ...repechage, ...sansNumeroActuel, wabasForToken: async () => ['w1', 'w2'] });
    const r1 = await deuxWabas.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify({ code: 'c' }) });
    expect(r1.statusCode).toBe(409);
    expect(deuxWabas.cap.audits.map((a) => a.detail)).toEqual([{ statut: 409, parLaLigne: false, cause: 'plusieurs_comptes' }]);
    expect(deuxWabas.cap.linked).toHaveLength(0);
    await deuxWabas.server.close();

    const deuxNums = app({ ...repechage, ...sansNumeroActuel, listPhones: async () => [{ id: 'a' }, { id: 'b' }] });
    const r2 = await deuxNums.server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify({ code: 'c' }) });
    expect(r2.statusCode).toBe(409);
    expect(deuxNums.cap.audits.map((a) => a.detail)).toEqual([{ statut: 409, parLaLigne: false, cause: 'plusieurs_numeros' }]);
    expect(deuxNums.cap.linked).toHaveLength(0);
    await deuxNums.server.close();
  });

  /** Deux comptes, chacun son numéro : le renouvellement d'un espace qui porte DÉJÀ l'un d'eux (mesuré le 2026-10-09). */
  const deuxComptes = {
    wabasForToken: async () => ['w-autre', 'w-espace'],
    listPhones: async (w: string) => (w === 'w-espace' ? [{ id: 'pn-espace' }] : [{ id: 'pn-autre' }]),
  };
  // Une fonction : le jeton admin n'existe qu'une fois le `beforeAll` passé.
  const corpsSeul = () => ({ method: 'POST' as const, url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify({ code: 'c' }) });

  it('🔴 renouvellement : plusieurs comptes, l’espace porte déjà un numéro -> son compte et son numéro sont retenus', async () => {
    const { server, cap } = app({ ...deuxComptes, numeroDuTenant: async () => 'pn-espace' });
    const res = await server.inject(corpsSeul());
    expect(res.statusCode).toBe(200);
    expect(cap.linked).toEqual([{ tenantId: 't1', wabaId: 'w-espace', phoneNumberId: 'pn-espace', displayPhoneNumber: '+33525680250' }]);
    // La preuve d'appartenance reste jouée sur le compte retenu.
    expect(cap.verifiedWaba).toEqual(['w-espace']);
    await server.close();
  });

  it('renouvellement : le numéro de l’espace n’est dans aucun compte, ou dans deux -> 409, rien n’est rattaché', async () => {
    const aucun = app({ ...deuxComptes, numeroDuTenant: async () => 'pn-inconnu' });
    expect((await aucun.server.inject(corpsSeul())).statusCode).toBe(409);
    expect(aucun.cap.linked).toHaveLength(0);
    await aucun.server.close();
    const deux = app({ ...deuxComptes, listPhones: async () => [{ id: 'pn-espace' }], numeroDuTenant: async () => 'pn-espace' });
    expect((await deux.server.inject(corpsSeul())).statusCode).toBe(409);
    expect(deux.cap.linked).toHaveLength(0);
    await deux.server.close();
  });

  it('renouvellement : plusieurs numéros dans le compte -> celui que l’espace porte, jamais un autre', async () => {
    const { server, cap } = app({ ...repechage, listPhones: async () => [{ id: 'a' }, { id: 'pn-espace' }], numeroDuTenant: async () => 'pn-espace' });
    expect((await server.inject(corpsSeul())).statusCode).toBe(200);
    expect(cap.linked[0]).toMatchObject({ wabaId: 'waba-decouvert', phoneNumberId: 'pn-espace' });
    await server.close();
  });

  it('trop de comptes à interroger (plus de 10) -> 409 sans en lire aucun', async () => {
    let lus = 0;
    const { server, cap } = app({
      wabasForToken: async () => Array.from({ length: 11 }, (_, i) => `w${i}`),
      listPhones: async () => { lus += 1; return [{ id: 'pn-espace' }]; },
      numeroDuTenant: async () => 'pn-espace',
    });
    expect((await server.inject(corpsSeul())).statusCode).toBe(409);
    expect([lus, cap.linked.length]).toEqual([0, 0]);
    await server.close();
  });

  it('code absent -> 400 (le code, lui, reste indispensable)', async () => {
    const { server } = app(repechage);
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify({ wabaId: 'w', phoneNumberId: 'p' }) });
    expect(res.statusCode).toBe(400);
    await server.close();
  });

  it('agent -> 403 : le repêchage n’ouvre aucune porte (l’embarquement reste admin)', async () => {
    const { server } = app(repechage);
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(agentTok), payload: JSON.stringify({ code: 'code-abc' }) });
    expect(res.statusCode).toBe(403);
    await server.close();
  });
});

/**
 * 🔴 UN COMPTE WHATSAPP SANS NUMÉRO EST GARDÉ, PLUS REFUSÉ (lot 3b, spec 2026-10-05-numero-fourni-design.md).
 *
 * En v4, la fenêtre de Meta laisse le client finir SANS numéro (`FINISH_ONLY_WABA`) ; c'est le parcours du numéro
 * fourni, où le serveur ajoute ensuite le nôtre à son compte. La route rendait 422 (« ce compte WhatsApp ne contient
 * aucun numéro ») et jetait le jeton : sans lui, rien ne peut plus être ajouté au compte du client. Elle relie
 * désormais le compte à l'espace, sans numéro, et garde son jeton, après la même preuve d'appartenance.
 */
describe('POST /embedded-signup/complete : compte WhatsApp SANS numéro', () => {
  const sansNumero = { listPhones: async () => [] };
  const COMPLET = '/tenants/t1/embedded-signup/complete';

  it('🔴 compte annoncé, aucun numéro : relié sans numéro, jeton gardé, abonné ; ni numéro, ni register, ni offre', async () => {
    const { server, cap } = app(sansNumero);
    const res = await server.inject({ method: 'POST', url: COMPLET, ...h(adminTok), payload: JSON.stringify({ code: 'code-abc', wabaId: 'waba-1', evenement: 'FINISH_ONLY_WABA' }) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ connected: false, sansNumero: true, wabaId: 'waba-1' });
    expect(res.json().warnings?.[0]).toContain('sans numéro');
    expect(cap.verifiedWaba).toEqual(['waba-1']);
    expect(cap.sansNumero).toEqual([{ tenantId: 't1', wabaId: 'waba-1' }]);
    expect(cap.saved).toEqual([{ wabaId: 'waba-1', tenantId: 't1', token: 'BIZ_TOKEN', pin: null }]);
    expect(cap.subscribed).toEqual(['waba-1']);
    expect(cap.linked).toHaveLength(0);
    expect(cap.registered).toHaveLength(0);
    expect(cap.offerts).toHaveLength(0);
    await server.close();
  });

  it('code SEUL, compte retrouvé depuis le jeton et sans numéro : même chemin', async () => {
    const { server, cap } = app({ ...sansNumero, wabasForToken: async () => ['waba-decouvert'] });
    const res = await server.inject({ method: 'POST', url: COMPLET, ...h(adminTok), payload: JSON.stringify({ code: 'code-abc' }) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ sansNumero: true, wabaId: 'waba-decouvert' });
    expect(cap.sansNumero).toEqual([{ tenantId: 't1', wabaId: 'waba-decouvert' }]);
    await server.close();
  });

  it('🔴 preuve d’appartenance refusée -> 422, RIEN n’est relié ni gardé', async () => {
    const { server, cap } = app({ ...sansNumero, verifyWaba: async () => { throw new Error('(#100) no permission'); } });
    const res = await server.inject({ method: 'POST', url: COMPLET, ...h(adminTok), payload: JSON.stringify({ code: 'c', wabaId: 'waba-x' }) });
    expect(res.statusCode).toBe(422);
    expect(cap.sansNumero).toHaveLength(0);
    expect(cap.saved).toHaveLength(0);
    await server.close();
  });

  it('compte d’un AUTRE espace -> 409, jeton non gardé', async () => {
    const { server, cap } = app(sansNumero, undefined, undefined, async () => { throw new TenantConflictError('waba', 'waba-1'); });
    const res = await server.inject({ method: 'POST', url: COMPLET, ...h(adminTok), payload: JSON.stringify({ code: 'c', wabaId: 'waba-1' }) });
    expect(res.statusCode).toBe(409);
    expect(cap.saved).toHaveLength(0);
    expect(cap.subscribed).toHaveLength(0);
    await server.close();
  });

  it('espace qui a DÉJÀ un numéro -> 409 qui le nomme, jeton non gardé', async () => {
    const { server, cap } = app(sansNumero, undefined, undefined, async () => { throw new SecondNumeroRefuseError('+33 5 25 68 02 50', ''); });
    const res = await server.inject({ method: 'POST', url: COMPLET, ...h(adminTok), payload: JSON.stringify({ code: 'c', wabaId: 'waba-1' }) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain('+33 5 25 68 02 50');
    expect(cap.saved).toHaveLength(0);
    await server.close();
  });

  it('abonnement des webhooks refusé -> 200 avec avertissement, le jeton est quand même gardé', async () => {
    const { server, cap } = app({ ...sansNumero, subscribeApp: async () => { throw new Error('boom'); } });
    const res = await server.inject({ method: 'POST', url: COMPLET, ...h(adminTok), payload: JSON.stringify({ code: 'c', wabaId: 'waba-1' }) });
    expect(res.statusCode).toBe(200);
    expect(res.json().warnings.join(' ')).toContain('boom');
    expect(cap.saved).toHaveLength(1);
    await server.close();
  });
});

/**
 * 🔴 POURQUOI 422 ET NON 502 sur un refus que l'utilisateur doit LIRE.
 *
 * Mesuré le 2026-08-17 : le domaine passe par Cloudflare, qui traite tout 5xx comme une panne d'origine et
 * REMPLACE le corps de la réponse par sa propre page HTML (« 502: Bad gateway », 6,4 ko). Notre message
 * n'atteignait donc JAMAIS l'utilisateur : il voyait « Erreur 502 » et nous cherchions une panne inexistante.
 * Un 4xx, lui, traverse intact. Cette garde interdit le retour en arrière.
 */
describe('aucun refus destiné à l’utilisateur ne part en 5xx (Cloudflare détruirait le message)', () => {
  it('échange du code refusé par Meta -> 422 avec le message de Meta, pas un 5xx', async () => {
    const { server } = app({ exchangeCode: async () => { throw new Error('Graph 400 (#100) : Invalid verification code format.'); } });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify(BODY) });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain('Invalid verification code format');
    await server.close();
  });

  it('preuve d’appartenance refusée -> 422, et rien n’est rattaché', async () => {
    const { server, cap } = app({ verifyWaba: async () => { throw new Error('Graph 403 : no access'); } });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: JSON.stringify(BODY) });
    expect(res.statusCode).toBe(422);
    expect(cap.linked).toHaveLength(0);
    await server.close();
  });
});

/**
 * v4 de l'inscription : on peut y terminer avec un numéro NON vérifié (la v2 imposait un numéro vérifié). Le
 * register d'un tel numéro échoue (133006), et chaque tentative consomme une des 10 permises par numéro sur
 * 72 h (au-delà : erreur 133016 et numéro bloqué 72 h). On ne le tente donc pas.
 *
 * 🔴 ON RATTACHE QUAND MÊME, et c'est l'arbitrage du 2026-09-22 au soir : refuser le parcours entier obligerait
 * le client à tout recommencer chez Meta pour un code qu'il peut saisir chez nous. Le numéro est rattaché, dit
 * « à activer », et le bouton d'activation fait le reste.
 */
describe('POST /embedded-signup/complete : numéro non vérifié (v4)', () => {
  it('NOT_VERIFIED : rattaché et abonné, register JAMAIS tenté, aActiver + avertissement', async () => {
    const { server, cap } = app({
      getPhone: async () => ({ displayPhoneNumber: '+33600000000', verifiedName: null, status: 'PENDING', codeVerificationStatus: 'NOT_VERIFIED' }),
    });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ aActiver?: boolean; warnings?: string[] }>();
    expect(body.aActiver).toBe(true);
    expect(body.warnings?.join(' ')).toMatch(/vérifié/);
    expect(cap.linked).toHaveLength(1);
    expect(cap.subscribed).toEqual(['waba-1']);
    expect(cap.registered).toHaveLength(0);
    expect(cap.saved[0]).toMatchObject({ pin: null }); // aucun PIN posé : rien à conserver
    await server.close();
  });

  it('déjà CONNECTED : rattaché sans register quel que soit code_verification_status (le statut prime)', async () => {
    const { server, cap } = app({
      getPhone: async () => ({ displayPhoneNumber: '+33600000000', verifiedName: 'X', status: 'CONNECTED', codeVerificationStatus: 'NOT_VERIFIED' }),
    });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ aActiver?: boolean }>().aActiver).toBeUndefined();
    expect(cap.linked).toHaveLength(1);
    expect(cap.registered).toHaveLength(0);
    await server.close();
  });

  it('EXPIRED sur un numéro neuf : register TENTÉ comme avant (valeur jamais mesurée, on ne la refuse pas)', async () => {
    const { server, cap } = app({
      getPhone: async () => ({ displayPhoneNumber: null, verifiedName: null, status: 'PENDING', codeVerificationStatus: 'EXPIRED' }),
    });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(200);
    expect(cap.registered).toHaveLength(1);
    await server.close();
  });
});

/**
 * LE CRÉDIT DE BIENVENUE, SEULEMENT POUR UN NUMÉRO QUE META DIT VÉRIFIÉ (relecture du 2026-09-29).
 *
 * 🔴 L'offre partait à la LIAISON (étape 3), avant le constat `NOT_VERIFIED` de l'étape 5 : un numéro que Meta n'a
 * pas vérifié recevait ses 5 €. Les bornes « une fois par espace, jamais deux fois par numéro » sont des contraintes
 * de la base (`tests/integration/agent-credits.integration.test.ts`) ; ici, QUAND la route demande l'offre.
 */
describe('POST /embedded-signup/complete : le crédit de bienvenue', () => {
  const inscrire = async (phone: Awaited<ReturnType<MetaInscriptionDep['getPhone']>>, over: Partial<MetaInscriptionDep> = {}) => {
    const { server, cap } = app({ getPhone: async () => phone, ...over });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    await server.close();
    return { res, cap };
  };

  it('🔴 numéro NOT_VERIFIED : relié, et RIEN n’est offert', async () => {
    const { res, cap } = await inscrire({ displayPhoneNumber: '+33600000000', verifiedName: null, status: 'PENDING', codeVerificationStatus: 'NOT_VERIFIED' });
    expect(res.statusCode).toBe(200);
    expect(cap.linked).toHaveLength(1);
    expect(cap.offerts).toEqual([]);
  });

  it('numéro déjà CONNECTED, ou VERIFIED : l’offre est demandée, une fois, pour CE numéro', async () => {
    expect((await inscrire({ displayPhoneNumber: '+33600000000', verifiedName: 'X', status: 'CONNECTED' })).cap.offerts)
      .toEqual([{ tenantId: 't1', phoneNumberId: 'pn-1' }]);
    expect((await inscrire({ displayPhoneNumber: '+33600000000', verifiedName: 'X', status: 'PENDING', codeVerificationStatus: 'VERIFIED' })).cap.offerts)
      .toEqual([{ tenantId: 't1', phoneNumberId: 'pn-1' }]);
  });

  it('numéro sans statut de vérification : offert SEULEMENT si Meta accepte son enregistrement', async () => {
    const neuf = { displayPhoneNumber: null, verifiedName: null, status: 'PENDING', codeVerificationStatus: null };
    expect((await inscrire(neuf)).cap.offerts).toHaveLength(1);
    const refuse = await inscrire(neuf, { register: async () => { throw new Error('Graph 400 : 133006 not verified'); } });
    expect(refuse.res.statusCode).toBe(200);
    expect(refuse.cap.offerts).toEqual([]);
  });

  it('🔴 une offre qui échoue ne fait pas échouer l’inscription : Meta a déjà relié le numéro', async () => {
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { server, cap } = app({}, undefined, async () => { throw new Error('base indisponible'); });
      const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
      expect(res.statusCode).toBe(200);
      expect(cap.saved).toHaveLength(1);
      expect(erreurs.mock.calls.flat().join(' ')).toContain('credit offert');
      await server.close();
    } finally {
      erreurs.mockRestore();
    }
  });

  it('une inscription refusée (numéro d’un autre espace) n’offre rien', async () => {
    const { server, cap } = app({}, async () => { throw new TenantConflictError('phone_number', 'pn-1'); });
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(409);
    expect(cap.offerts).toEqual([]);
    await server.close();
  });
});

/**
 * LA COEXISTENCE PAR LA ROUTE (plan 2026-10-24, tâche 2) : la fenêtre de Meta l'annonce par son événement, que la console
 * transmet tel quel ; la réponse ne porte `coexistence: true` que lorsque c'est vrai.
 */
describe('POST /embedded-signup/complete : la coexistence', () => {
  const PENDING = { getPhone: async () => ({ displayPhoneNumber: '+441555479304', verifiedName: 'Maison', status: 'PENDING', codeVerificationStatus: 'VERIFIED' }) };

  it('🔴 l’événement de la fenêtre : rattaché en coexistence, sans register, appareil lié retiré, et la réponse le dit', async () => {
    const { server, cap } = app(PENDING);
    const res = await server.inject({
      method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok),
      payload: { ...BODY, evenement: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ connected: true, wabaId: 'waba-1', phoneNumberId: 'pn-1', displayPhoneNumber: '+441555479304', coexistence: true });
    expect(cap.coexistences).toEqual([true]);
    expect(cap.registered).toEqual([]);
    expect(cap.saved[0]).toMatchObject({ pin: null });
    expect(cap.retraits).toEqual(['t1']);
    expect(cap.offerts).toEqual([{ tenantId: 't1', phoneNumberId: 'pn-1' }]);
    await server.close();
  });

  it('🔴 par la fenêtre du partenaire, la coexistence est transmise à l’alerte : le numéro garde l’application et ne passe pas sur la ligne (relecture du lot V2, jaune 6)', async () => {
    const { server, cap } = app(PENDING);
    await server.inject({
      method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok),
      payload: { ...BODY, evenement: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING', parLaLigne: true },
    });
    expect(cap.parLaLigne).toEqual([{ tenantId: 't1', wabaId: 'waba-1', phoneNumberId: 'pn-1', numero: '+441555479304', coexistence: true }]);
    await server.close();
  });

  it('hors coexistence : aucune clé `coexistence` dans la réponse, et rien n’est retiré', async () => {
    const { server, cap } = app();
    const res = await server.inject({ method: 'POST', url: '/tenants/t1/embedded-signup/complete', ...h(adminTok), payload: BODY });
    expect(res.statusCode).toBe(200);
    expect(res.json()).not.toHaveProperty('coexistence');
    expect([cap.coexistences, cap.retraits]).toEqual([[false], []]);
    await server.close();
  });
});
