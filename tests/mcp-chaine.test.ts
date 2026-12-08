import { describe, it, expect } from 'vitest';
import { OUTILS_CHAINE } from '../src/mcp/outils-chaine';
import type { DepsMcp, OutilMcp } from '../src/mcp/outils';
import type { ChannelsMeRouteDeps } from '../src/http/channels-me';
import { creerPublicationChannelsMe } from '../src/channels-me/publication';
import { RateLimiter } from '../src/auth/rate-limit';
import { ChannelsMeApiError } from '../src/channels-me/client';
import type { Connexion, ConnexionPublique, Message, MessageChannel, Organisation } from '../src/channels-me/types';
import type { LienRow } from '../src/channels-me/link-store.pg';
import type { PostRow } from '../src/channels-me/post-store.pg';
import type { AutomationInput } from '../src/automation/store.pg';

/**
 * LA CHAÎNE WHATSAPP DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.11) : les huit outils directs, sur les MÊMES fonctions
 * que le menu Chaîne (`src/http/channels-me.ts`) et la VRAIE création d'un lien (`creerPublicationChannelsMe`), devant des
 * magasins en mémoire rangés par espace dont les méthodes lisent `this`. Le post au oui a ses tests
 * (`tests/mise-en-ligne-chaine.test.ts`) ; la fonction d'offre et les annotations, `tests/mcp-serveur.test.ts`.
 */
const T = 't-chaine';
const AUTRE = 't-autre';
const MOI = { userId: 'u-admin', autorisationId: 'aut-1' };
const outil = (nom: string): OutilMcp => OUTILS_CHAINE.find((o) => o.nom === nom)!;
const refusDe = (p: Promise<unknown>) => p.then(() => { throw new Error('refus attendu'); }, (e: unknown) => e);

const WF = '1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a';
const L1 = '2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b';
const L2 = '4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d';
const SECRETS = { apiKey: 'cle-tres-secrete-123', secret: 'secret-hmac-456' };
const CX: Connexion = { orgId: 'org-1', channelId: 'chan-1', ...SECRETS };

class FaussesConnexions {
  readonly lignes = new Map<string, { cx: Connexion; verifiee: string | null }>([[T, { cx: CX, verifiee: null }]]);
  readonly ecrites: Array<{ tenant: string; cx: Connexion }> = [];
  async get(t: string): Promise<ConnexionPublique | null> {
    const l = this.lignes.get(t);
    return l === undefined ? null : { orgId: l.cx.orgId, channelId: l.cx.channelId, hasApiKey: true, hasSecret: true, verifiedAt: l.verifiee };
  }
  async getSecrets(t: string): Promise<Connexion | null> { return this.lignes.get(t)?.cx ?? null; }
  async upsert(t: string, cx: Connexion): Promise<void> { this.ecrites.push({ tenant: t, cx }); this.lignes.set(t, { cx, verifiee: null }); }
  async markVerified(t: string): Promise<void> { const l = this.lignes.get(t); if (l) l.verifiee = '2026-12-08T20:00:00.000Z'; }
  async supprimer(t: string): Promise<boolean> { return this.lignes.delete(t); }
}

class FauxClient {
  panne = false;
  readonly essais: Connexion[] = [];
  async getOrganisation(cx: Connexion): Promise<Organisation> {
    this.essais.push(cx);
    if (this.panne || cx.apiKey !== SECRETS.apiKey) throw new Error('401 refusé');
    return { id: 'org-1', name: 'Démo' } as Organisation;
  }
  async listChannels(_cx: Connexion): Promise<MessageChannel[]> {
    if (this.panne) throw new Error('muet');
    return [{ id: 'chan-1', name: 'Ma chaîne', messages_count: 12 }];
  }
  async getMessages(_cx: Connexion): Promise<Message[]> {
    if (this.panne) throw new Error('muet');
    return [{ id: 'cm-1', text: 'Le post', status: 'published', published_at: '2026-12-01T10:00:00.000Z' }];
  }
  async createMessage(): Promise<Message> { throw new Error('createMessage : ne devrait pas être appelée'); }
}

class FauxLiens {
  readonly lignes = new Map<string, LienRow>([
    [L1, { id: L1, tenantId: T, workflowId: WF, startNodeId: null, token: 'cm-jeton-1', phrase: 'Je veux les offres', automationId: 'a-1', maxParHeure: null, createdAt: '2026-12-01T00:00:00.000Z', enabled: true }],
    [L2, { id: L2, tenantId: T, workflowId: WF, startNodeId: null, token: 'cm-jeton-2', phrase: 'Mon devis', automationId: null, maxParHeure: 50, createdAt: '2026-12-02T00:00:00.000Z', enabled: null as unknown as boolean }],
  ]);
  readonly bascules: string[] = [];
  readonly crees: Array<Record<string, unknown>> = [];
  async list(t: string): Promise<LienRow[]> { return [...this.lignes.values()].filter((l) => l.tenantId === t); }
  async byId(t: string, id: string): Promise<LienRow | null> { const l = this.lignes.get(id); return l !== undefined && l.tenantId === t ? l : null; }
  async conversationsParLien(t: string) { return { parLien: t === T ? [{ linkId: L1, contacts: 7 }] : [], partiel: false }; }
  async allumerAutomation(t: string, id: string): Promise<void> { this.bascules.push(`on ${t} ${id}`); }
  async eteindreAutomation(t: string, id: string): Promise<void> { this.bascules.push(`off ${t} ${id}`); }
  async create(t: string, l: { workflowId: string; startNodeId: string | null; token: string; phrase: string; automationId: string | null; maxParHeure: number | null }): Promise<LienRow> {
    this.crees.push({ tenant: t, ...l });
    return { id: '5e5e5e5e-5e5e-4e5e-8e5e-5e5e5e5e5e5e', tenantId: t, createdAt: '2026-12-08T20:00:00.000Z', enabled: false, ...l };
  }
  async supprimerAutomationCompagnon(): Promise<void> { throw new Error('supprimerAutomationCompagnon : ne devrait pas être appelée'); }
  occurrences = 0;
  async messagesContenantLaPhrase(): Promise<number> { return this.occurrences; }
}

class FauxPosts {
  async list(t: string): Promise<PostRow[]> {
    return t === T ? [{ id: 'p-1', tenantId: T, cmMessageId: 'cm-1', linkId: L1, createdAt: '2026-12-01T10:00:00.000Z' }] : [];
  }
  async create(): Promise<void> { throw new Error('posts.create : ne devrait pas être appelée'); }
}

function monter(o: { numero?: string | null; conflit?: boolean; limiteur?: RateLimiter } = {}) {
  const connexions = new FaussesConnexions();
  const client = new FauxClient();
  const liens = new FauxLiens();
  const posts = new FauxPosts();
  const automations: AutomationInput[] = [];
  const demandes: Array<{ tenantId: string; userId: string | null; message: string }> = [];
  const numero = o.numero === undefined ? '+33 5 25 68 02 50' : o.numero;
  const chaine: ChannelsMeRouteDeps = {
    connexions, client, liens, posts,
    publication: creerPublicationChannelsMe({
      connexions, client, liens, posts,
      automations: { create: async (_t, input) => { automations.push(input); return { id: 'a-neuve' }; } },
      phraseEnConflit: async () => o.conflit ?? false,
      scenarioEtat: async (t, wf) => (t === T && wf === WF ? 'ok' : 'inconnu'),
      getDisplayPhoneNumber: async () => numero,
    }),
    getDisplayPhoneNumber: async () => numero,
    demanderActivation: async (d) => { demandes.push(d); },
    limiteurActivation: o.limiteur ?? new RateLimiter(3, 60_000),
  };
  return { deps: { chaine } as unknown as DepsMcp, connexions, client, liens, automations, demandes };
}

describe('get_channel_state', () => {
  it('la connexion, l’organisation et les chaînes lues en direct ; 🔴 jamais un secret', async () => {
    const m = monter();
    const r = await outil('get_channel_state').executer(m.deps, T, {}, MOI);
    expect(r).toEqual({
      connected: true, connection: { organisation_id: 'org-1', channel_id: 'chan-1', verified_at: null },
      organisation: { id: 'org-1', name: 'Démo' }, channels: [{ id: 'chan-1', name: 'Ma chaîne', messages: 12 }], remote: 'ok',
    });
    expect(JSON.stringify(r)).not.toContain(SECRETS.apiKey);
    expect(JSON.stringify(r)).not.toContain(SECRETS.secret);
  });

  it('sans connexion : not_configured ; Channels Me muet : la connexion reste dite, unreachable', async () => {
    expect(await outil('get_channel_state').executer(monter().deps, AUTRE, {}, MOI)).toMatchObject({ connected: false, connection: null, remote: 'not_configured' });
    const muet = monter();
    muet.client.panne = true;
    expect(await outil('get_channel_state').executer(muet.deps, T, {}, MOI)).toMatchObject({ connected: true, organisation: null, channels: [], remote: 'unreachable' });
  });
});

describe('connect_channel', () => {
  const ARGS = { organisation_id: 'org-2', channel_id: 'chan-2', api_key: SECRETS.apiKey, secret: 'nouveau-secret' };

  it('🔴 essayés chez Channels Me AVANT d’être gardés, puis marqués vérifiés ; la réponse ne rend aucun secret', async () => {
    const m = monter();
    const r = await outil('connect_channel').executer(m.deps, AUTRE, ARGS, MOI);
    expect(m.client.essais).toEqual([{ orgId: 'org-2', channelId: 'chan-2', apiKey: SECRETS.apiKey, secret: 'nouveau-secret' }]);
    expect(m.connexions.ecrites).toEqual([{ tenant: AUTRE, cx: { orgId: 'org-2', channelId: 'chan-2', apiKey: SECRETS.apiKey, secret: 'nouveau-secret' } }]);
    expect(r).toMatchObject({ connected: true, connection: { organisation_id: 'org-2', channel_id: 'chan-2', verified_at: '2026-12-08T20:00:00.000Z' } });
    expect(JSON.stringify(r)).not.toContain(SECRETS.apiKey);
    expect(JSON.stringify(r)).not.toContain('nouveau-secret');
  });

  it('🔴 refusés par Channels Me : RIEN n’est gardé, le refus a sa phrase fixe', async () => {
    const m = monter();
    const e = await refusDe(outil('connect_channel').executer(m.deps, AUTRE, { ...ARGS, api_key: 'mauvaise-cle' }, MOI));
    expect(e).toMatchObject({ code: 'invalid_args' });
    expect((e as Error).message).toContain('Channels Me a refuse ces identifiants');
    expect(m.connexions.ecrites).toEqual([]);
    expect(m.connexions.lignes.has(AUTRE)).toBe(false);
  });

  it('Channels Me muet (réseau ou 5xx) n’est pas un refus des identifiants : « réessayez », et rien n’est gardé', async () => {
    for (const panne of [new ChannelsMeApiError(0, 'délai'), new ChannelsMeApiError(503, 'indisponible')]) {
      const m = monter();
      m.client.getOrganisation = async () => { throw panne; };
      const e = await refusDe(outil('connect_channel').executer(m.deps, AUTRE, ARGS, MOI));
      expect(e, String(panne.status)).toMatchObject({ code: 'unavailable' });
      expect(m.connexions.ecrites).toEqual([]);
    }
  });

  it('un identifiant manquant ou vide est refusé avant tout appel', async () => {
    for (const args of [{ ...ARGS, secret: '' }, { organisation_id: 'org-2', channel_id: 'chan-2', api_key: 'k' }, { ...ARGS, channel_id: 'x'.repeat(201) }]) {
      const m = monter();
      expect(await refusDe(outil('connect_channel').executer(m.deps, T, args, MOI)), JSON.stringify(args)).toMatchObject({ code: 'invalid_args' });
      expect(m.client.essais).toEqual([]);
      expect(m.connexions.ecrites).toEqual([]);
    }
  });
});

describe('disconnect_channel', () => {
  it('oublie les identifiants de CET espace seulement ; rejouable', async () => {
    const m = monter();
    m.connexions.lignes.set(AUTRE, { cx: CX, verifiee: null });
    expect(await outil('disconnect_channel').executer(m.deps, T, {}, MOI)).toEqual({ disconnected: true });
    expect(m.connexions.lignes.has(T)).toBe(false);
    expect(m.connexions.lignes.has(AUTRE)).toBe(true);
    expect(await outil('disconnect_channel').executer(m.deps, T, {}, MOI)).toEqual({ disconnected: false });
  });
});

describe('list_channel_links', () => {
  it('chaque lien avec son wa.me prêt, son bouton et combien de personnes ont envoyé sa phrase ; ni jeton, ni lien d’un autre espace', async () => {
    const m = monter();
    const r = await outil('list_channel_links').executer(m.deps, T, {}, MOI) as { links: Array<Record<string, unknown>>; senders_partial: boolean; phone: string };
    expect(r.phone).toBe('+33 5 25 68 02 50');
    expect(r.senders_partial).toBe(false);
    expect(r.links).toHaveLength(2);
    expect(r.links[0]).toMatchObject({ id: L1, phrase: 'Je veux les offres', scenario_id: WF, button_on: true, senders: 7 });
    expect(String(r.links[0]!.wa_me_url)).toMatch(/^https:\/\/wa\.me\/33525680250\?text=/);
    expect(r.links[1]).toMatchObject({ id: L2, max_per_hour: 50, senders: null });
    expect(JSON.stringify(r)).not.toContain('cm-jeton');
    expect(await outil('list_channel_links').executer(m.deps, AUTRE, {}, MOI)).toMatchObject({ links: [] });
  });
});

describe('create_channel_link', () => {
  it('🔴 un lien créé avec son automation compagnon ÉTEINTE : le bouton attend le premier post', async () => {
    const m = monter();
    const r = await outil('create_channel_link').executer(m.deps, T, { scenario_id: WF, phrase: 'Je découvre la collection', max_per_hour: 200 }, MOI) as { link: Record<string, unknown>; next_step: string };
    expect(r.link).toMatchObject({ phrase: 'Je découvre la collection', scenario_id: WF, button_on: false, max_per_hour: 200 });
    expect(m.automations).toHaveLength(1);
    expect(m.automations[0]).toMatchObject({ enabled: false, workflowId: WF, maxFiresPerHour: 200 });
    expect(m.liens.crees[0]).toMatchObject({ tenant: T, phrase: 'Je découvre la collection' });
    expect(r.next_step).toContain('prepare_channel_post');
  });

  it('chaque garde de la phrase dit sa cause, et rien n’est créé', async () => {
    const cas: Array<[ReturnType<typeof monter>, Record<string, unknown>, string, string]> = [
      [monter(), { scenario_id: WF, phrase: 'Stop les offres' }, 'invalid_args', 'mot d arret'],
      [monter({ conflit: true }), { scenario_id: WF, phrase: 'Je veux les offres du mois' }, 'conflict', 'entre en conflit'],
      [monter(), { scenario_id: '9f9f9f9f-9f9f-4f9f-9f9f-9f9f9f9f9f9f', phrase: 'Une phrase neuve' }, 'invalid_args', 'workflowId inconnu'],
      [monter({ numero: null }), { scenario_id: WF, phrase: 'Une phrase neuve' }, 'conflict', 'aucun numero WhatsApp'],
      [monter(), { scenario_id: 'pas-un-uuid', phrase: 'Une phrase neuve' }, 'invalid_args', 'workflowId (uuid)'],
    ];
    for (const [m, args, code, phrase] of cas) {
      const e = await refusDe(outil('create_channel_link').executer(m.deps, T, args, MOI));
      expect(e, JSON.stringify(args)).toMatchObject({ code });
      expect((e as Error).message, JSON.stringify(args)).toContain(phrase);
      expect(m.liens.crees, JSON.stringify(args)).toEqual([]);
    }
    const deja = monter();
    deja.liens.occurrences = 4;
    const e = await refusDe(outil('create_channel_link').executer(deja.deps, T, { scenario_id: WF, phrase: 'Bonjour' }, MOI));
    expect(e).toMatchObject({ code: 'conflict' });
    expect((e as Error).message).toContain('4 message(s)');
  });
});

describe('set_channel_link', () => {
  it('🔴 allume et éteint par l’identifiant du LIEN, en direct', async () => {
    const m = monter();
    expect(await outil('set_channel_link').executer(m.deps, T, { link_id: L1, active: false }, MOI)).toEqual({ link_id: L1, button_on: false });
    expect(await outil('set_channel_link').executer(m.deps, T, { link_id: L1, active: true }, MOI)).toEqual({ link_id: L1, button_on: true });
    expect(m.liens.bascules).toEqual([`off ${T} ${L1}`, `on ${T} ${L1}`]);
  });

  it('un lien inconnu ou d’un autre espace est introuvable ; sans automation, le refus le dit ; une forme fausse avant tout appel', async () => {
    const m = monter();
    expect(await refusDe(outil('set_channel_link').executer(m.deps, AUTRE, { link_id: L1, active: true }, MOI))).toMatchObject({ code: 'not_found' });
    expect(await refusDe(outil('set_channel_link').executer(m.deps, T, { link_id: '9f9f9f9f-9f9f-4f9f-9f9f-9f9f9f9f9f9f', active: true }, MOI))).toMatchObject({ code: 'not_found' });
    expect(await refusDe(outil('set_channel_link').executer(m.deps, T, { link_id: L2, active: true }, MOI))).toMatchObject({ code: 'conflict' });
    expect(await refusDe(outil('set_channel_link').executer(m.deps, T, { link_id: 'x', active: true }, MOI))).toMatchObject({ code: 'invalid_args' });
    expect(await refusDe(outil('set_channel_link').executer(m.deps, T, { link_id: L1, active: 'oui' }, MOI))).toMatchObject({ code: 'invalid_args' });
    expect(m.liens.bascules).toEqual([]);
  });
});

describe('list_channel_posts', () => {
  it('les posts et leur statut lu en direct ; Channels Me muet, les posts restent sans statut', async () => {
    const m = monter();
    expect(await outil('list_channel_posts').executer(m.deps, T, {}, MOI)).toEqual({
      posts: [{ id: 'p-1', message_id: 'cm-1', link_id: L1, created_at: '2026-12-01T10:00:00.000Z', text: 'Le post', status: 'published', published_at: '2026-12-01T10:00:00.000Z' }],
      remote: 'ok',
    });
    m.client.panne = true;
    expect(await outil('list_channel_posts').executer(m.deps, T, {}, MOI)).toMatchObject({ posts: [{ id: 'p-1', text: null, status: null }], remote: 'unreachable' });
  });
});

describe('request_channel_activation', () => {
  it('prévient l’équipe au nom de la personne, sous le MÊME plafond que la console (trois par minute)', async () => {
    const limiteur = new RateLimiter(3, 60_000);
    const m = monter({ limiteur });
    expect(await outil('request_channel_activation').executer(m.deps, T, { message: 'Ouvrez-nous une chaîne' }, MOI)).toEqual({ requested: true });
    expect(m.demandes).toEqual([{ tenantId: T, userId: MOI.userId, message: 'Ouvrez-nous une chaîne' }]);
    // La console a déjà pris deux demandes sur le même plafond : la quatrième est refusée.
    limiteur.take(MOI.userId);
    limiteur.take(MOI.userId);
    expect(await refusDe(outil('request_channel_activation').executer(m.deps, T, {}, MOI))).toMatchObject({ code: 'rate_limited' });
    expect(m.demandes).toHaveLength(1);
    expect(await refusDe(outil('request_channel_activation').executer(monter().deps, T, { message: 'x'.repeat(2001) }, MOI))).toMatchObject({ code: 'invalid_args' });
  });
});
