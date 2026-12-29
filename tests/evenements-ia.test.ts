import { describe, it, expect } from 'vitest';
import { traiterMessage, type ContexteMcp } from '../src/mcp/serveur';
import type { DepsMcp } from '../src/mcp/outils';
import {
  CHEVAUCHEMENT_SECRET_MS, DUREE_DEFAUT_MS, DUREE_MAX_MS, DUREE_MIN_MS, dureeAccordee, idAbonnement, type DepsAbonnementsIa,
} from '../src/mcp/evenements';
import type { AbonnementAPoser } from '../src/evenements/abonnements-ia.pg';
import { EVENEMENTS_IA, concerneAbonnement, corpsPourIa, type MessagePourIa } from '../src/evenements/abonnements-ia';
import { signer } from '../src/evenements/signature';
import type { IssueAppel } from '../src/evenements/envoi';
import { mcpEvenementsInertes } from './routes-inertes';

/**
 * LES ÉVÉNEMENTS MCP (plan `2026-12-28-evenements-mcp.md`) : une IA connectée s'abonne aux messages reçus. Testés par la porte
 * du serveur MCP (`traiterMessage`), avec un magasin en mémoire et une adresse qui rend le défi.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const CONV = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const AUT = 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f';
const URL_IA = 'https://events.ia.example/hook';
const S1 = `whsec_${Buffer.alloc(32, 1).toString('base64')}`;
const S2 = `whsec_${Buffer.alloc(32, 2).toString('base64')}`;
const MAINTENANT = new Date('2026-12-28T20:00:00.000Z');

type Appel = { url: string; corps: string; enTetes: Record<string, string> };
const rendLeDefi = (a: Appel): IssueAppel => ({ livre: true, definitif: false, code: 200, extrait: JSON.stringify({ challenge: JSON.parse(a.corps).challenge }) });

function banc(o: {
  ouvert?: boolean; limite?: number | null; deja?: number; revoquee?: boolean; repondre?: (a: Appel) => IssueAppel; chiffrementPret?: boolean; enPanne?: boolean;
} = {}) {
  const lignes = new Map<string, AbonnementAPoser>();
  const appels: Appel[] = [];
  const poses: AbonnementAPoser[] = [];
  const traces: unknown[] = [];
  const lus: string[] = [];
  let invalide = 0;
  const abonnementsIa: DepsAbonnementsIa = {
    ouvertA: (t) => t === T && (o.ouvert ?? true),
    abonnements: {
      lire: async (t, id) => (t === T && lignes.has(id) ? { secretChiffre: lignes.get(id)!.secretChiffre } : null),
      compter: async (t, sauf) => { if (o.enPanne) throw new Error('relation "secrete" does not exist'); return t === T ? [...lignes.keys()].filter((id) => id !== sauf).length + (o.deja ?? 0) : 0; },
      poser: async (t, a) => { if (t !== T || o.revoquee) return false; lignes.set(a.id, a); poses.push(a); return true; },
      retirer: async (t, id) => t === T && lignes.delete(id),
    },
    chiffrementPret: o.chiffrementPret ?? true,
    chiffrer: (c) => `c:${c}`,
    dechiffrer: (c) => c.slice(2),
    appeler: async (a) => { appels.push(a); return (o.repondre ?? rendLeDefi)(a); },
    invaliderCache: () => { invalide += 1; },
    maintenant: () => MAINTENANT,
  };
  const deps = {
    evenements: { ...mcpEvenementsInertes.evenements, abonnementsIa },
    offres: { offreDe: async (t: string) => { lus.push(t); return { droits: { limites: { appelsJour: null, abonnementsIa: o.limite === undefined ? 5 : o.limite } } }; } },
    inbox: { getConversationContext: async (id: string, t: string) => (id === CONV && t === T ? { waId: '33600000001' } : null) },
    journal: async (...a: unknown[]) => { traces.push(a); },
    // `tools/list` lit ce que l'instance vend.
    agentIa: { paiement: { stripe: null }, creditWhatsapp: { achat: { stripe: null } } },
  } as unknown as DepsMcp;
  const ctx: ContexteMcp = { tenantId: T, scopes: ['mcp:read', 'mcp:write'], personne: { userId: 'u1', autorisationId: AUT }, acces: `oauth:${AUT}` };
  const appeler = async (methode: string, params: unknown = {}, over: Partial<ContexteMcp> = {}) =>
    (await traiterMessage(deps, { ...ctx, ...over }, { jsonrpc: '2.0', id: 1, method: methode, params })) as unknown as { result?: Record<string, unknown>; error?: { code: number; message: string; data?: unknown } };
  return { appeler, lignes, appels, poses, traces, lus, invalide: () => invalide };
}

const demande = (over: Record<string, unknown> = {}, delivery: Record<string, unknown> = {}) => ({
  name: 'message.received', arguments: {}, cursor: null, delivery: { mode: 'webhook', url: URL_IA, secret: S1, ...delivery }, ...over,
});

describe('la porte : qui voit les événements', () => {
  const FERMES: Array<[string, Parameters<typeof banc>[0], Partial<ContexteMcp>]> = [
    ['un espace hors de l’interrupteur', { ouvert: false }, {}],
    ['une offre qui n’en a pas (Free, Solo)', { limite: 0 }, {}],
    ['une clé d’API, sans personne derrière', {}, { personne: null }],
    ['le CSM de la console, sans autorisation OAuth', {}, { personne: { userId: 'u1', autorisationId: null } }],
    ['un accès sans le droit de lire', {}, { scopes: ['mcp:write'] }],
  ];

  it.each(FERMES)('🔴 %s : rien n’est annoncé, et les méthodes sont inconnues', async (_nom, o, ctx) => {
    const b = banc(o);
    const init = await b.appeler('initialize', {}, ctx);
    expect(init.result!.capabilities).toEqual({ tools: { listChanged: false } });
    for (const m of ['events/list', 'events/subscribe', 'events/unsubscribe']) {
      expect((await b.appeler(m, demande(), ctx)).error).toEqual({ code: -32601, message: `méthode inconnue : ${m}` });
    }
    expect(b.appels).toEqual([]);
    expect(b.poses).toEqual([]);
  });

  it('un espace ouvert : la capacité est annoncée à côté des outils, et events/list rend le catalogue', async () => {
    const b = banc();
    expect((await b.appeler('initialize')).result!.capabilities).toEqual({ tools: { listChanged: false }, events: {} });
    const liste = (await b.appeler('events/list')).result as { events: Array<Record<string, unknown>> };
    expect(liste.events.map((e) => e.name)).toEqual(['message.received']);
    expect(Object.keys(liste.events[0]!).sort()).toEqual(['delivery', 'description', 'inputSchema', 'name', 'payloadSchema']);
    expect(liste.events[0]!.delivery).toEqual(['webhook']);
  });

  it('🔴 ouvert, l’abonnement se dit AVANT l’attente, à ChatGPT comme aux autres ; fermé, rien ne change', async () => {
    const lire = async (o: Parameters<typeof banc>[0], sansVente: boolean) => {
      const b = banc(o);
      const outils = (await b.appeler('tools/list', {}, { sansVente })).result!.tools as Array<{ name: string; description: string }>;
      return { instructions: String((await b.appeler('initialize', {}, { sansVente })).result!.instructions), outils };
    };
    for (const sansVente of [false, true]) {
      const ouvert = await lire({}, sansVente);
      const ferme = await lire({ ouvert: false }, sansVente);
      const attente = (l: typeof ouvert) => l.outils.find((x) => x.name === 'wait_for_messages')!.description;
      expect(ouvert.instructions.indexOf('subscribe to the message.received event')).toBeGreaterThan(0);
      expect(ouvert.instructions.indexOf('subscribe to the message.received event')).toBeLessThan(ouvert.instructions.indexOf('wait_for_messages'));
      expect(attente(ouvert)).toMatch(/^Waits while this chat is open.*subscribe to the message\.received event instead, if this client handles MCP events\. Waits for the next message/);
      expect(attente(ouvert).endsWith(attente(ferme))).toBe(true);
      expect(ferme.instructions).toContain('To be told when a customer writes, wait_for_messages waits for the next incoming message: do not call list_conversations in a loop. ');
      expect(JSON.stringify(ferme)).not.toMatch(/subscribe to the message|MCP events/);
      // Aucun autre outil ne bouge.
      const autres = (l: typeof ouvert) => l.outils.filter((x) => x.name !== 'wait_for_messages');
      expect(autres(ouvert)).toEqual(autres(ferme));
    }
  });

  it('events/stream et toute autre méthode restent inconnues', async () => {
    expect((await banc().appeler('events/poll')).error!.code).toBe(-32601);
  });
});

describe('s’abonner', () => {
  it('🔴 le défi part signé, avec l’identifiant de l’abonnement, avant toute écriture ; le secret s’écrit chiffré', async () => {
    const b = banc();
    const r = await b.appeler('events/subscribe', demande());
    expect(r.result).toEqual({ id: b.poses[0]!.id, refreshBefore: new Date(MAINTENANT.getTime() + DUREE_DEFAUT_MS).toISOString(), cursor: null, truncated: false });
    const a = b.appels[0]!;
    expect(a.url).toBe(URL_IA);
    expect(JSON.parse(a.corps)).toEqual({ type: 'verification', challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    expect(a.enTetes['x-mcp-subscription-id']).toBe(r.result!.id);
    expect(a.enTetes['webhook-id']).toMatch(/^msg_verification_/);
    expect(a.enTetes['webhook-signature']).toBe(signer({ secret: S1, id: a.enTetes['webhook-id']!, horodatage: Number(a.enTetes['webhook-timestamp']), corps: a.corps }));
    expect(b.poses[0]).toMatchObject({ autorisationId: AUT, url: URL_IA, evenement: 'message.received', filtre: {}, secretChiffre: `c:${S1}`, precedent: null });
    expect(b.invalide()).toBe(1);
  });

  it('🔴 la trace dit le geste et son auteur, jamais l’adresse ni le secret', async () => {
    const b = banc();
    await b.appeler('events/subscribe', demande());
    expect(b.traces).toEqual([[T, { userId: 'u1', email: null }, 'mcp.ecriture', { kind: 'outil', id: 'events/subscribe' }, { via: 'mcp', par: 'personne', acces: `oauth:${AUT}`, autorisation: AUT }]]);
    expect(JSON.stringify(b.traces)).not.toMatch(/whsec_|ia\.example/);
    // Le renouvellement hebdomadaire n'est pas un geste : il ne remplit pas le journal.
    await b.appeler('events/subscribe', demande());
    expect(b.traces).toHaveLength(1);
  });

  it('🔴 redemandé à l’identique, il retombe sur la même ligne ; un autre filtre, une autre adresse, un autre compte en font une autre', async () => {
    const b = banc();
    const un = (await b.appeler('events/subscribe', demande())).result!.id;
    expect((await b.appeler('events/subscribe', demande({ arguments: null }))).result!.id).toBe(un);
    expect(b.lignes.size).toBe(1);
    expect(b.poses[1]!.precedent).toBeNull();
    const autres = await Promise.all([
      b.appeler('events/subscribe', demande({ arguments: { conversation_id: CONV } })),
      b.appeler('events/subscribe', demande({}, { url: `${URL_IA}2` })),
      b.appeler('events/subscribe', demande(), { personne: { userId: 'u2', autorisationId: AUT } }),
    ]);
    expect(new Set([un, ...autres.map((r) => r.result!.id)]).size).toBe(4);
    expect(un).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('🔴 un nouveau secret : le défi le signe, et l’ancien signe encore dix minutes', async () => {
    const b = banc();
    await b.appeler('events/subscribe', demande());
    await b.appeler('events/subscribe', demande({}, { secret: S2 }));
    expect(b.poses[1]).toMatchObject({
      secretChiffre: `c:${S2}`, precedent: { secretChiffre: `c:${S1}`, jusqua: new Date(MAINTENANT.getTime() + CHEVAUCHEMENT_SECRET_MS) },
    });
    const a = b.appels[1]!;
    expect(a.enTetes['webhook-signature']).toBe(signer({ secret: S2, id: a.enTetes['webhook-id']!, horodatage: Number(a.enTetes['webhook-timestamp']), corps: a.corps }));
  });

  it('la durée accordée : demandée, bornée, jamais sans fin', () => {
    expect(dureeAccordee(undefined)).toBe(DUREE_DEFAUT_MS);
    expect(dureeAccordee(null)).toBe(DUREE_MAX_MS);
    expect(dureeAccordee(1)).toBe(DUREE_MIN_MS);
    expect(dureeAccordee(2 * DUREE_MIN_MS)).toBe(2 * DUREE_MIN_MS);
    expect(dureeAccordee(10 * DUREE_MAX_MS)).toBe(DUREE_MAX_MS);
  });

  const DEFIS: Array<[string, (a: Appel) => IssueAppel, string]> = [
    ['une adresse qui refuse', () => ({ livre: false, definitif: false, code: 401, extrait: 'non' }), 'challenge_failed'],
    ['un délai dépassé', () => ({ livre: false, definitif: false, code: null, extrait: 'délai', delaiDepasse: true }), 'timeout'],
    ['une adresse injoignable', () => ({ livre: false, definitif: false, code: null, extrait: 'ce nom pointe vers une adresse interne' }), 'unreachable'],
    ['un 200 qui ne rend rien', () => ({ livre: true, definitif: false, code: 200, extrait: 'ok' }), 'challenge_failed'],
    ['un aléa inventé', () => ({ livre: true, definitif: false, code: 200, extrait: '{"challenge":"autre"}' }), 'challenge_failed'],
    ['un JSON sans aléa', () => ({ livre: true, definitif: false, code: 200, extrait: 'null' }), 'challenge_failed'],
  ];
  it.each(DEFIS)('🔴 le défi manqué (%s) : -32015, et rien n’est posé', async (_nom, repondre, reason) => {
    const b = banc({ repondre });
    expect((await b.appeler('events/subscribe', demande())).error).toMatchObject({ code: -32015, data: { reason } });
    expect(b.poses).toEqual([]);
    expect(b.traces).toEqual([]);
  });

  const REFUS: Array<[string, Record<string, unknown>, number]> = [
    ['un événement inconnu', demande({ name: 'message.read' }), -32023],
    ['un autre mode', demande({}, { mode: 'streaming' }), -32026],
    ['une adresse en http', demande({}, { url: 'http://events.ia.example/hook' }), -32602],
    ['une adresse interne', demande({}, { url: 'https://169.254.169.254/latest' }), -32602],
    ['une adresse locale', demande({}, { url: 'https://localhost/hook' }), -32602],
    ['un secret absent', demande({}, { secret: undefined }), -32602],
    ['un secret trop court', demande({}, { secret: `whsec_${Buffer.alloc(23, 1).toString('base64')}` }), -32602],
    ['un secret trop long', demande({}, { secret: `whsec_${Buffer.alloc(65, 1).toString('base64')}` }), -32602],
    ['un filtre inconnu', demande({ arguments: { contact_id: CONV } }), -32602],
    ['un filtre illisible', demande({ arguments: { conversation_id: 'cv1' } }), -32602],
    ['une conversation d’un autre espace', demande({ arguments: { conversation_id: AUT } }), -32023],
    ['une durée absurde', demande({ ttlMs: -1 }), -32602],
    ['aucun paramètre', {}, -32602],
  ];
  it.each(REFUS)('🔴 refusé avant tout appel : %s', async (_nom, params, code) => {
    const b = banc();
    expect((await b.appeler('events/subscribe', params)).error!.code).toBe(code);
    expect(b.appels).toEqual([]);
    expect(b.poses).toEqual([]);
  });

  it('🔴 la limite de l’offre : refusée au-delà sans nommer de formule, et un renouvellement passe toujours', async () => {
    const b = banc({ limite: 1 });
    const params = demande();
    expect((await b.appeler('events/subscribe', params)).result).toBeDefined();
    expect((await b.appeler('events/subscribe', params)).result).toBeDefined();
    const refus = (await b.appeler('events/subscribe', demande({ arguments: { conversation_id: CONV } }))).error!;
    expect(refus.code).toBe(-32025);
    expect(refus.message).not.toMatch(/\b(pro|solo|free|business|entreprise|offre|formule)\b/i);
    expect((await banc({ limite: null, deja: 500 }).appeler('events/subscribe', params)).result).toBeDefined();
  });

  it('🔴 une connexion révoquée pendant l’appel : refusée, sans trace', async () => {
    const b = banc({ revoquee: true });
    expect((await b.appeler('events/subscribe', demande())).error!.code).toBe(-32024);
    expect(b.traces).toEqual([]);
  });

  it('sans clé de chiffrement, le secret ne s’écrit pas', async () => {
    const b = banc({ chiffrementPret: false });
    expect((await b.appeler('events/subscribe', demande())).error!.code).toBe(-32024);
    expect(b.appels).toEqual([]);
  });

  it('🔴 une panne interne ne dit pas laquelle', async () => {
    const r = (await banc({ enPanne: true }).appeler('events/subscribe', demande())).error!;
    expect(r).toEqual({ code: -32603, message: 'échec interne de l’abonnement' });
  });
});

describe('se désabonner', () => {
  it('retire la ligne, une seule fois au journal, et le redire rend le même succès vide', async () => {
    const b = banc();
    await b.appeler('events/subscribe', demande());
    // Le protocole ne redonne pas le secret pour résilier.
    const sansSecret = demande({}, { secret: undefined });
    expect((await b.appeler('events/unsubscribe', sansSecret)).result).toEqual({});
    expect(b.lignes.size).toBe(0);
    expect((await b.appeler('events/unsubscribe', sansSecret)).result).toEqual({});
    expect(b.traces.map((t) => (t as unknown[])[3])).toEqual([{ kind: 'outil', id: 'events/subscribe' }, { kind: 'outil', id: 'events/unsubscribe' }]);
  });

  it('🔴 l’abonnement d’un autre compte n’est pas touché', async () => {
    const b = banc();
    await b.appeler('events/subscribe', demande());
    await b.appeler('events/unsubscribe', demande(), { personne: { userId: 'u2', autorisationId: AUT } });
    expect(b.lignes.size).toBe(1);
  });

  it('l’identifiant dépend de l’espace', () => {
    const c = { name: 'message.received', url: URL_IA, filtre: {} };
    expect(idAbonnement(T, 'u1', c)).not.toBe(idAbonnement(CONV, 'u1', c));
  });
});

describe('ce qui part à l’IA', () => {
  const message: MessagePourIa = {
    messageId: 'wamid.1', conversationId: CONV, contactId: null, contact: 'Claire', telephone: '33611111111', canal: 'whatsapp',
    type: 'text', texte: 'Bonjour, mon colis ?', detenteur: 'app_workflow', bloque: false,
  };

  it('🔴 le corps suit le schéma annoncé, clé pour clé, et ses types', () => {
    const corps = JSON.parse(corpsPourIa({ eventId: 'evt_1', le: '2026-12-28T20:00:00.000Z', message })) as { data: Record<string, unknown> };
    expect(corps).toMatchObject({ eventId: 'evt_1', name: 'message.received', timestamp: '2026-12-28T20:00:00.000Z', cursor: null });
    const { payloadSchema } = EVENEMENTS_IA[0];
    expect(Object.keys(corps.data).sort()).toEqual([...payloadSchema.required].sort());
    expect(Object.keys(corps.data).sort()).toEqual(Object.keys(payloadSchema.properties).sort());
    for (const [cle, { type }] of Object.entries(payloadSchema.properties)) {
      const v = corps.data[cle];
      expect([type].flat(), cle).toContain(v === null ? 'null' : typeof v);
    }
  });

  it('🔴 le filtre d’une conversation, et un contact bloqué ne réveille personne', () => {
    expect(concerneAbonnement({}, message)).toBe(true);
    expect(concerneAbonnement({ conversation_id: CONV }, message)).toBe(true);
    expect(concerneAbonnement({ conversation_id: T }, message)).toBe(false);
    expect(concerneAbonnement({}, { ...message, bloque: true })).toBe(false);
  });
});
