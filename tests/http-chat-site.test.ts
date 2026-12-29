import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { RateLimiter } from '../src/auth/rate-limit';
import type { JugementDuDefi } from '../src/auth/turnstile';
import type { ContenuDuSite } from '../src/chat-site/contenu';
import { FILE_ENTRANT_SITE, lireJobEntrantDuSite } from '../src/chat-site/entrant';
import { signerVisiteur, visiteurNe } from '../src/chat-site/jeton';
import type { EtatDuFil, MessageDuPanneau } from '../src/chat-site/lecture.pg';
import { ACCEPTE, identifiantDePiece, POIDS_MAX } from '../src/chat-site/pieces';
import { CSP_API } from '../src/http/entetes-securite';
import type { FlowRow } from '../src/flow/store.pg';
import type { ChatSiteRouteDeps } from '../src/http/chat-site';
import { buildServer } from '../src/server';
import type { WidgetRow } from '../src/widgets/store.pg';
import type { WorkflowGraph } from '../src/workflow/graph';
import { FakeQueue } from './fake-queue';

/**
 * LA PORTE DU CHAT DU SITE (`src/http/chat-site.ts`), montée par le vrai serveur : le navigateur de n'importe quel visiteur l'appelle.
 * 🔴 L'espace vient du widget, le visiteur de son jeton signé, et ce que dit le navigateur ne vaut rien sans l'un des deux.
 */
const T = 'bbbbbbbb-2222-4222-8222-000000000002';
const VOISIN = 'cccccccc-3333-4333-8333-000000000003';
const TIERS = 'eeeeeeee-5555-4555-8555-000000000005';
const CODE = 'k7m2p3q4r5s6';
const SECRET = 's'.repeat(40);
const CLE = 'c'.repeat(32);
const NUMERO = 'n0'.repeat(8);
const V = visiteurNe(T, CLE, SECRET);
const jeton = (tenantId = T, le = new Date()): string => signerVisiteur(tenantId, V, SECRET, le);
const VIEUX = new Date(Date.now() - 3_600_000);

const widget = (autre: Partial<WidgetRow> = {}): WidgetRow => ({
  id: 'aaaaaaaa-1111-4111-8111-000000000001', tenantId: T, code: CODE, nom: 'Nom interne', phrase: 'Bonjour', devenir: null,
  agentId: null, workflowId: null, couleur: '#123abc', position: 'bas_gauche', libelle: null, avatarUrl: null, badge: true, actif: true,
  maxParHeure: null, ouvre: 'site', createdAt: '', updatedAt: '',
  chat: { nom: 'Boutique', accueil: 'Bonjour, que cherchez-vous ?', phrases: ['Un devis'], whatsapp: true, confidentialite: 'https://boutique.test/vie-privee' },
  ...autre,
});

const SANS_WHATSAPP = widget({ chat: { ...widget().chat!, whatsapp: false } });

/** Un scénario dont le premier bloc offre deux boutons. */
const SCENARIO = 'dddddddd-4444-4444-8444-000000000004';
const graphe = (premier = 'Un devis'): WorkflowGraph => ({
  nodes: [{ id: 'a', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Que cherchez-vous ?', quickReplies: [premier, 'Ma commande'] } }], edges: [],
});

/** Un formulaire publié de deux écrans ; « Ville » n'est demandée qu'à qui veut être rappelé. */
const FORMULAIRE: FlowRow = {
  id: '123456', tenantId: T, name: 'Devis', status: 'PUBLISHED', ref: 'ref-secret', mapping: { nom: '@profile_name' }, cta: 'Recevoir', createdAt: '', updatedAt: '', fields: [],
  screens: [
    { title: 'Vous', elements: [{ kind: 'field', label: 'Nom', key: 'nom', type: 'text', required: true }] },
    { elements: [
      { kind: 'field', label: 'Rappel', key: 'rappel', type: 'optin', required: false },
      { kind: 'field', label: 'Ville', key: 'ville', type: 'text', required: true, visibleIf: { fieldKey: 'rappel', op: 'eq', value: true } },
    ] },
  ],
};

let app: FastifyInstance | undefined;
// Un dépôt encore en vol (un test qui échoue au milieu) tiendrait la fermeture : son délai cacherait la vraie erreur.
afterEach(async () => { app?.server.closeAllConnections(); await app?.close(); app = undefined; });

interface Reglages {
  widget?: WidgetRow | null;
  /** Les widgets d'autres espaces, servis par la même copie. */
  ailleurs?: WidgetRow[];
  graphe?: ReturnType<typeof graphe>;
  defi?: JugementDuDefi;
  place?: boolean;
  fiche?: string | null;
  /** Où en est son fil (`null` : il n'en a pas), ce qu'il porte, et ce qu'il n'en a pas vu. */
  etat?: Partial<EtatDuFil> | null;
  fil?: MessageDuPanneau[];
  nonVus?: { combien: number; texte: string | null };
  /** Quand l'équipe de l'espace reprend, si elle est fermée. */
  reprise?: Date | null;
  /** Le code qui fait continuer sa conversation sur WhatsApp (`null` : elle n'est pas écrite), le numéro de l'espace, et celui où elle continue déjà. */
  code?: string | null;
  numero?: { displayPhoneNumber: string; delieLe: string | null } | null;
  suivie?: string | null;
  propose?: string | null;
  /** Le formulaire que l'espace garde ; et si un message le propose à ce visiteur. */
  formulaire?: FlowRow | null;
  proposeFormulaire?: boolean;
  contenu?: ContenuDuSite | null;
  plafonds?: Partial<ChatSiteRouteDeps['plafonds']>;
  budget?: RateLimiter;
  lectures?: RateLimiter;
  telecharger?: ChatSiteRouteDeps['telecharger'];
  mediatheque?: ChatSiteRouteDeps['mediatheque'];
  /** L'envoi de fichiers est-il ouvert ; et si les pièces de l'espace tiennent déjà toute leur place. */
  pieces?: boolean;
  piecesPleines?: boolean;
  ouvre?: boolean;
}
function monter(r: Reglages = {}) {
  const queue = new FakeQueue();
  const w = r.widget === undefined ? widget() : r.widget;
  const lecture = {
    etat: vi.fn(async (_t: string, _v: string) => (r.etat === null ? null : { robot: true, attendEquipe: false, muetDepuisMs: 1_000, vuIlYaMs: 1_000, page: null, ...r.etat })),
    noterPresence: vi.fn(async (_t: string, _v: string, _p: string | null) => {}),
    fil: vi.fn(async (_t: string, _v: string, _d: Date | null) => r.fil ?? []),
    nonVus: vi.fn(async (_t: string, _v: string) => r.nonVus ?? { combien: 0, texte: null }),
    reponseProposee: vi.fn(async (_t: string, _v: string, _m: string, _i: string) => r.propose ?? null),
    proposeFormulaire: vi.fn(async (_t: string, _v: string, _m: string, _f: string) => r.proposeFormulaire ?? true),
    marquerLus: vi.fn(async (_t: string, _v: string, _i: readonly string[]) => {}),
    contenuEnvoye: vi.fn(async (_t: string, _m: string) => r.contenu ?? null),
  };
  const parCode = vi.fn(async (code: string) => [w, ...(r.ailleurs ?? [])].find((x) => x?.code === code) ?? null);
  const verifierAvecPanne = vi.fn(async (_j: string, _ip: string | null) => r.defi ?? 'accepte');
  const ranger = vi.fn(async (p: Parameters<NonNullable<ChatSiteRouteDeps['rangerPiece']>>[0]) => (r.piecesPleines ? null : identifiantDePiece(p.messageId).mediaId));
  const reprise = vi.fn(async (_t: string) => r.reprise ?? null);
  const suites = {
    codeDe: vi.fn(async (_t: string, _v: string) => (r.code === undefined ? 'k7p2qx9m' : r.code)),
    suivie: vi.fn(async (_t: string, _v: string) => r.suivie ?? null),
  };
  const contacts = { aUnePlace: vi.fn(async (_t: string, _v: string) => r.place ?? true), findIdByWaId: vi.fn(async (_t: string, _v: string) => (r.fiche === undefined ? 'fiche-1' : r.fiche)) };
  app = buildServer({
    queue: new FakeQueue(),
    chatSite: {
      widgets: { parCode }, ouvre: (x) => (r.ouvre ?? true) && x.actif && x.ouvre === 'site',
      scenario: async (tenant, id) => (tenant === T && id === SCENARIO ? r.graphe ?? graphe() : null),
      numero: async () => (r.numero === undefined ? { displayPhoneNumber: '+44 1887 593342', delieLe: null } : r.numero) as never,
      qrSvg: async () => '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      presentationDeLOffre: async () => ({ badge: 'Messaging Me', apparencePersonnalisee: true }),
      formulaire: async (tenant, id) => (tenant === T && id === FORMULAIRE.id ? (r.formulaire === undefined ? FORMULAIRE : r.formulaire) : null),
      lecture, reprise, suites, contacts, queue, secret: SECRET,
      defi: r.defi === undefined ? null : { cleDuSite: '0xCLE', verificateur: { verifierAvecPanne } },
      rangerPiece: r.pieces === false ? null : ranger,
      plafonds: { messagesParMinute: 0, messagesParJour: 0, fichiersParJour: 0, nouveauxParReseau: 0, nouveauxParEspace: 0, ...r.plafonds },
      budgetInconnus: r.budget ?? new RateLimiter(0, 60_000), lectures: r.lectures ?? new RateLimiter(0, 60_000),
      mediatheque: r.mediatheque ?? { ouvrirPourVisiteur: async () => null },
      telecharger: r.telecharger ?? (async () => ({ refus: 'pas de réseau dans un test' })),
    },
  });
  return { app, queue, lecture, reprise, suites, parCode, verifierAvecPanne, contacts, ranger };
}

const premier = { numero: NUMERO, texte: 'bonjour', appui: null, ouvertureVue: false, naissance: { cle: CLE, defi: 'preuve' } };
const suivant = { ...premier, naissance: null };
const poster = (corps: unknown, entetes: Record<string, string> = {}, code = CODE) =>
  app!.inject({ method: 'POST', url: `/chat/${code}/messages`, payload: corps as object, headers: entetes });
const lire = (entetes: Record<string, string> = {}, requete = '', code = CODE) =>
  app!.inject({ method: 'GET', url: `/chat/${code}/messages${requete}`, headers: entetes });
const connu = (le?: Date, tenantId?: string) => ({ 'x-chat-jeton': jeton(tenantId, le) });
const refus = (r: { statusCode: number; json(): unknown }) => [r.statusCode, (r.json() as { code?: string }).code];

describe('la page du panneau', () => {
  it('🔴 elle seule se met dans le cadre d’un autre site ; ni l’essai, ni un refus, ni les autres routes', async () => {
    monter();
    const page = await app!.inject({ method: 'GET', url: `/chat/${CODE}` });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.headers['x-frame-options']).toBeUndefined();
    const csp = String(page.headers['content-security-policy']);
    expect(csp).toContain('frame-ancestors *');
    expect(csp).toMatch(/script-src 'sha256-[\w+/=]+' https:\/\/challenges\.cloudflare\.com;/);
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
    expect(page.headers['x-content-type-options']).toBe('nosniff');

    const essai = await app!.inject({ method: 'GET', url: `/chat/${CODE}/essai` });
    expect(essai.body).toContain(`<script src="../../widget/${CODE}.js" async></script>`);
    expect([essai.headers['x-frame-options'], String(essai.headers['content-security-policy'])]).toEqual(['DENY', expect.stringContaining("frame-ancestors 'none'")]);
    expect(String(essai.headers['content-security-policy'])).not.toMatch(/script-src[^;]*unsafe/);
    for (const url of [`/chat/${CODE}/messages`, '/health', '/nulle-part']) {
      const r = await app!.inject({ method: 'GET', url });
      expect([r.headers['x-frame-options'], r.headers['content-security-policy']], url).toEqual(['DENY', CSP_API]);
    }
  });

  it('🔴 les empreintes de ses en-têtes sont celles du script et du style qu’elle porte', async () => {
    monter();
    const page = await app!.inject({ method: 'GET', url: `/chat/${CODE}` });
    const { createHash } = await import('node:crypto');
    const empreinte = (re: RegExp) => `'sha256-${createHash('sha256').update(re.exec(page.body)![1]!, 'utf8').digest('base64')}'`;
    const csp = String(page.headers['content-security-policy']);
    expect(csp).toContain(`script-src ${empreinte(/<script>([\s\S]*?)<\/script>/)}`);
    expect(csp).toContain(`style-src ${empreinte(/<style>([\s\S]*?)<\/style>/)}`);
  });

  it('elle porte le réglage du client et rien d’interne ; un texte hostile n’en sort pas', async () => {
    monter({ widget: widget({ chat: { nom: 'X</script><script>alert(1)</script>', accueil: null, phrases: [], whatsapp: true, confidentialite: null } }) });
    const { body } = await app!.inject({ method: 'GET', url: `/chat/${CODE}` });
    expect(body.match(/<\/script>/g)).toHaveLength(2);
    const config = JSON.parse(/<script type="application\/json" id="config">(.*)<\/script>/.exec(body)![1]!) as Record<string, unknown>;
    expect(config).toEqual({
      ouvert: true, nom: 'X</script><script>alert(1)</script>', accueil: null, phrases: [], ouverture: null, couleur: '#123abc', badge: 'Messaging Me',
      site: { fr: 'https://app.messagingme.fr/', en: 'https://app.messagingme.fr/en/' },
      whatsapp: { lien: expect.stringContaining('https://wa.me/441887593342'), qr: expect.stringContaining('<svg') }, confidentialite: null, defi: null, fichiers: { accepte: ACCEPTE, max: POIDS_MAX },
    });
    expect(body).not.toMatch(/Nom interne|bbbbbbbb-2222|aaaaaaaa-1111/);
  });

  it('le premier message du scénario du widget s’y montre déjà, avec ses boutons', async () => {
    monter({ widget: widget({ devenir: 'scenario', workflowId: SCENARIO }), defi: 'accepte' });
    const { body } = await app!.inject({ method: 'GET', url: `/chat/${CODE}` });
    const config = JSON.parse(/id="config">(.*)<\/script>/.exec(body)![1]!) as Record<string, unknown>;
    expect(config).toMatchObject({ ouverture: { texte: 'Que cherchez-vous ?', boutons: [{ id: 'btn:0', texte: 'Un devis' }, { id: 'btn:1', texte: 'Ma commande' }] }, defi: '0xCLE' });
  });

  it('🔴 un code inconnu, un widget éteint, un widget qui ouvre WhatsApp, un espace sans chat : la même absence partout', async () => {
    const absences = [{ widget: null }, { widget: widget({ actif: false }) }, { widget: widget({ ouvre: 'whatsapp' }) }, { ouvre: false }] as const;
    const pages = new Set<string>();
    for (const r of absences) {
      const { queue, lecture } = monter(r);
      const page = await app!.inject({ method: 'GET', url: `/chat/${CODE}` });
      expect([page.statusCode, page.headers['cache-control']]).toEqual([404, 'no-store']);
      pages.add(page.body);
      expect(refus(await poster(premier))).toEqual([404, 'indisponible']);
      expect(refus(await lire(connu()))).toEqual([404, 'indisponible']);
      expect(refus(await app!.inject({ method: 'GET', url: `/chat/${CODE}/essai` }))).toEqual([404, 'indisponible']);
      expect(refus(await app!.inject({ method: 'GET', url: `/chat/${CODE}/fichiers/x` }))).toEqual([404, 'indisponible']);
      expect([queue.enqueued.length, lecture.fil.mock.calls.length]).toEqual([0, 0]);
      await app!.close();
    }
    expect(pages.size).toBe(1);
  });

  it('🔴 le client vient de changer son chat : la console, qui demande sa version, le voit tout de suite ; les visiteurs gardent le cache', async () => {
    const chat = (nom: string, updatedAt: string): WidgetRow => widget({ updatedAt, chat: { ...widget().chat!, nom } });
    const { parCode } = monter({ widget: chat('Avant', '2026-12-24T10:00:00.000Z'), lectures: new RateLimiter(2, 60_000) });
    const nom = async (requete = ''): Promise<unknown> => {
      const { body } = await app!.inject({ method: 'GET', url: `/chat/${CODE}${requete}` });
      return (JSON.parse(/id="config">(.*)<\/script>/.exec(body)![1]!) as { nom: unknown }).nom;
    };
    expect(await nom()).toBe('Avant');
    parCode.mockResolvedValue(chat('Après', '2026-12-24T10:05:00.000Z'));
    expect([await nom(), await nom('?v=2026-12-24T10:00:00.000Z')]).toEqual(['Avant', 'Avant']);
    expect(await nom('?v=2026-12-24T10:05:00.000Z')).toBe('Après');
    expect(await nom()).toBe('Après');
    expect(parCode).toHaveBeenCalledTimes(2);
    // Une version inventée fait relire la base, un nombre borné de fois.
    for (let i = 0; i < 5; i += 1) await nom('?v=9999');
    expect(parCode).toHaveBeenCalledTimes(3);
  });

  it('un code mal formé ne touche pas la base, et les codes inventés ont un budget qui ne ferme pas les vrais', async () => {
    const { parCode } = monter({ budget: new RateLimiter(2, 60_000) });
    await lire(connu(), '', 'PAS-UN-CODE');
    expect(parCode).not.toHaveBeenCalled();
    expect((await lire(connu())).statusCode).toBe(200);
    await lire(connu(), '', '0123456789ab');
    await lire(connu(), '', '0123456789ac');
    expect(parCode).toHaveBeenCalledTimes(2);
    expect((await lire(connu())).statusCode).toBe(200);
  });
});

describe('un premier message', () => {
  it('🔴 un visiteur naît : son message part au worker, et il reçoit la preuve de qui il est', async () => {
    const { queue } = monter();
    const r = await poster(premier);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toEqual({ id: `site:${V}:${NUMERO}`, jeton: expect.any(String) });
    expect(queue.enqueued).toEqual([{ name: FILE_ENTRANT_SITE, opts: { groupId: V }, data: {
      tenantId: T, code: CODE, visiteurId: V, messageId: `site:${V}:${NUMERO}`, texte: 'bonjour', appui: null, ouvertureVue: false, recuLe: expect.any(String),
    } }]);
    // Ce que la porte écrit, le worker le relit.
    expect(lireJobEntrantDuSite(JSON.parse(JSON.stringify(queue.enqueued[0]!.data)))).not.toBeNull();
    // Le jeton rendu ouvre bien SA conversation, et ne se rend qu'une fois.
    const suite = await poster({ ...suivant, numero: `${NUMERO}b` }, { 'x-chat-jeton': (r.json() as { jeton: string }).jeton });
    expect(suite.json()).toEqual({ id: `site:${V}:${NUMERO}b` });
  });

  it('🔴 renvoyé parce que sa réponse s’est perdue : la même personne, le même message', async () => {
    const { queue } = monter();
    await poster(premier);
    await poster(premier);
    expect(new Set(queue.enqueued.map((e) => (e.data as { messageId: string }).messageId)).size).toBe(1);
  });

  it('🔴 le défi : refusé, rien ne part ; Cloudflare muet, le message passe ; au premier message seulement', async () => {
    const a = monter({ defi: 'refuse' });
    expect(refus(await poster(premier, { 'cf-connecting-ip': '203.0.113.7' }))).toEqual([403, 'defi']);
    expect(a.verifierAvecPanne).toHaveBeenCalledWith('preuve', '203.0.113.7');
    expect(a.queue.enqueued).toHaveLength(0);
    expect((await poster(suivant, connu())).statusCode).toBe(200);
    expect(a.verifierAvecPanne).toHaveBeenCalledTimes(1);
    await app!.close();
    const b = monter({ defi: 'muet' });
    expect((await poster(premier)).statusCode).toBe(200);
    expect(b.queue.enqueued).toHaveLength(1);
  });

  it('les plafonds : un réseau qui amène trop de visiteurs, un visiteur qui écrit trop', async () => {
    const { queue } = monter({ plafonds: { nouveauxParReseau: 1, messagesParMinute: 2 } });
    const autre = (cle: string) => ({ ...premier, naissance: { cle: cle.repeat(32), defi: '' } });
    expect((await poster(premier)).statusCode).toBe(200);
    expect(refus(await poster(autre('d')))).toEqual([429, 'trop']);
    expect((await poster(autre('d'), { 'cf-connecting-ip': '198.51.100.9' })).statusCode).toBe(200);
    expect((await poster(suivant, connu())).statusCode).toBe(200);
    expect(refus(await poster(suivant, connu()))).toEqual([429, 'trop']);
    expect(queue.enqueued).toHaveLength(3);
  });

  it('🔴 espace plein : le panneau le dit, et le message part quand même au worker, dont la porte prévient l’équipe', async () => {
    const { queue, contacts } = monter({ place: false });
    expect(refus(await poster(premier))).toEqual([404, 'indisponible']);
    expect(contacts.aUnePlace).toHaveBeenCalledWith(T, V);
    expect(queue.enqueued).toHaveLength(1);
  });

  it('ce qui ne se lit pas est refusé : texte vide, trop long, numéro ou clé fantaisistes', async () => {
    const { queue } = monter();
    for (const faux of [
      null, {}, { ...premier, texte: '  ' }, { ...premier, texte: '\u0000' }, { ...premier, texte: 'x'.repeat(4097) }, { ...premier, numero: 'a:b' },
      { ...premier, numero: 'x' }, { ...premier, naissance: { cle: 'x', defi: '' } }, { ...premier, appui: { id: "btn:0'", message: null } },
      { ...premier, appui: { id: 'btn:0', message: 'wamid.x' } },
    ]) expect(refus(await poster(faux)), JSON.stringify(faux)?.slice(0, 80)).toEqual([400, 'requete']);
    expect(queue.enqueued).toHaveLength(0);
  });

  it('un caractère nul ou une moitié d’emoji ne fait pas échouer la base : retirés', async () => {
    const { queue } = monter();
    expect((await poster({ ...premier, texte: 'a\u0000b\ud83d' })).statusCode).toBe(200);
    expect((queue.enqueued[0]!.data as { texte: string }).texte).toBe('ab\ufffd');
  });
});

describe('le jeton', () => {
  it('🔴 celui d’un autre espace, retouché ou absent ne lit rien et n’écrit au nom de personne', async () => {
    const { queue, lecture } = monter();
    for (const entetes of [connu(undefined, VOISIN), { 'x-chat-jeton': `${jeton()}a` }, { 'x-chat-jeton': V }, {}]) {
      expect(refus(await lire(entetes as Record<string, string>))).toEqual([410, 'conversation_effacee']);
      expect(refus(await poster(suivant, entetes as Record<string, string>))).toEqual([410, 'conversation_effacee']);
    }
    expect([queue.enqueued.length, lecture.fil.mock.calls.length]).toEqual([0, 0]);
  });

  it('🔴 une fiche effacée ne renaît pas sous son ancien jeton ; un jeton tout neuf attend que la fiche naisse', async () => {
    const { queue } = monter({ fiche: null, etat: null });
    expect(refus(await poster(suivant, connu(VIEUX)))).toEqual([410, 'conversation_effacee']);
    expect(refus(await lire(connu(VIEUX)))).toEqual([410, 'conversation_effacee']);
    expect(queue.enqueued).toHaveLength(0);
    expect((await poster(suivant, connu())).statusCode).toBe(200);
    expect((await lire(connu())).json()).toEqual({ messages: [], robot: false });
  });

  it('une conversation purgée dont la fiche demeure se lit vide', async () => {
    monter({ etat: null });
    expect((await lire(connu(VIEUX))).json()).toEqual({ messages: [], robot: false });
  });
});

describe('une réponse touchée', () => {
  const surMessage = { ...suivant, texte: 'ce que dit le navigateur', appui: { id: 'btn:0', message: 'site:7f3b0c1e-55aa-4b7e-9f0d-2f6a1b9c8d7e' } };

  it('🔴 se retrouve dans ce qu’on lui a montré : le texte est le nôtre, et une réponse qu’on ne propose pas est refusée', async () => {
    const a = monter({ propose: 'Oui' });
    expect((await poster(surMessage, connu())).statusCode).toBe(200);
    expect(a.lecture.reponseProposee).toHaveBeenCalledWith(T, V, surMessage.appui.message, 'btn:0');
    expect(a.queue.enqueued[0]!.data).toMatchObject({ texte: 'Oui', appui: surMessage.appui });
    await app!.close();
    const b = monter({ propose: null });
    expect(refus(await poster(surMessage, connu()))).toEqual([409, 'appui']);
    expect(b.queue.enqueued).toHaveLength(0);
  });

  const surOuverture = (texte: string) => ({ ...premier, texte, appui: { id: 'btn:0', message: null }, ouvertureVue: true });
  const avecScenario = { widget: widget({ devenir: 'scenario', workflowId: SCENARIO }) };

  it('sur le premier message du scénario, encore à écrire', async () => {
    const { queue } = monter(avecScenario);
    expect((await poster(surOuverture('Un devis'))).statusCode).toBe(200);
    expect(queue.enqueued[0]!.data).toMatchObject({ texte: 'Un devis', appui: { id: 'btn:0', message: null }, ouvertureVue: true });
  });

  it('🔴 le scénario a changé entre l’affichage et l’appui : ce qu’il a touché reste ce qu’il dit, sans être une réponse', async () => {
    const { queue } = monter({ ...avecScenario, graphe: graphe('Un rendez-vous') });
    expect((await poster(surOuverture('Un devis'))).statusCode).toBe(200);
    expect(queue.enqueued[0]!.data).toMatchObject({ texte: 'Un devis', appui: null, ouvertureVue: false });
    await app!.close();
    // Le widget ne lance plus de scénario : rien n'était à l'écran que nous puissions rejouer.
    const sans = monter();
    expect((await poster(surOuverture('Un devis'))).statusCode).toBe(200);
    expect(sans.queue.enqueued[0]!.data).toMatchObject({ texte: 'Un devis', appui: null, ouvertureVue: false });
  });
});

describe('un formulaire', () => {
  const MESSAGE = 'site:7f3b0c1e-55aa-4b7e-9f0d-2f6a1b9c8d7e';
  const ouvrir = (entetes: Record<string, string> = connu(), id = FORMULAIRE.id, message: string = MESSAGE) =>
    app!.inject({ method: 'GET', url: `/chat/${CODE}/formulaires/${id}?message=${encodeURIComponent(message)}`, headers: entetes });
  const rempli = (valeurs: unknown, autre: object = {}) => ({ ...suivant, texte: 'Formulaire envoyé', formulaire: { id: FORMULAIRE.id, message: MESSAGE, valeurs }, ...autre });

  it('🔴 s’ouvre pour le visiteur à qui ce message le propose ; ce qui range ses réponses chez nous n’en sort pas', async () => {
    const { lecture } = monter();
    const r = await ouvrir();
    expect([r.statusCode, r.headers['cache-control']]).toEqual([200, 'no-store']);
    expect(r.json()).toEqual({ ecrans: [
      { titre: 'Vous', bouton: 'Continuer', elements: FORMULAIRE.screens![0]!.elements }, { titre: 'Devis', bouton: 'Recevoir', elements: FORMULAIRE.screens![1]!.elements },
    ] });
    expect(r.body).not.toMatch(/ref-secret|profile_name/);
    expect(lecture.proposeFormulaire).toHaveBeenCalledWith(T, V, MESSAGE, FORMULAIRE.id);
  });

  it('🔴 ni pour un autre : jeton absent ou d’un autre espace, message qui ne le propose pas, formulaire disparu', async () => {
    const a = monter();
    for (const entetes of [{}, connu(undefined, VOISIN)]) expect(refus(await ouvrir(entetes as Record<string, string>))).toEqual([410, 'conversation_effacee']);
    expect(refus(await ouvrir(connu(), "1' or '1"))).toEqual([409, 'appui']);
    expect(refus(await ouvrir(connu(), FORMULAIRE.id, 'wamid.x'))).toEqual([409, 'appui']);
    expect(a.lecture.proposeFormulaire).not.toHaveBeenCalled();
    await app!.close();
    for (const r of [{ proposeFormulaire: false }, { formulaire: null }, { formulaire: { ...FORMULAIRE, status: 'DRAFT' as const } }]) {
      const { queue } = monter(r);
      expect(refus(await ouvrir()), JSON.stringify(r)).toEqual([409, 'appui']);
      expect(refus(await poster(rempli({ nom: 'Camille' }), connu())), JSON.stringify(r)).toEqual([409, 'appui']);
      expect(queue.enqueued).toEqual([]);
      await app!.close();
    }
    monter({ lectures: new RateLimiter(1, 60_000) });
    expect((await ouvrir()).statusCode).toBe(200);
    expect(refus(await ouvrir())).toEqual([429, 'trop']);
  });

  it('🔴 rempli : le worker reçoit les réponses jugées ici, et le formulaire qui les range', async () => {
    const { queue } = monter();
    const r = await poster(rempli({ nom: ' Camille ', rappel: false, ville: 'jamais demandée', _ref: 'un-autre' }), connu());
    expect(r.json()).toEqual({ id: `site:${V}:${NUMERO}` });
    expect(queue.enqueued[0]!.data).toMatchObject({ texte: 'Formulaire envoyé', appui: null, formulaire: { id: FORMULAIRE.id, ref: 'ref-secret', valeurs: { nom: 'Camille', rappel: false } } });
    expect((queue.enqueued[0]!.data as { formulaire: { valeurs: object } }).formulaire.valeurs).toEqual({ nom: 'Camille', rappel: false });
    expect(lireJobEntrantDuSite(JSON.parse(JSON.stringify(queue.enqueued[0]!.data)))).toMatchObject({ formulaire: { ref: 'ref-secret' } });
  });

  it('🔴 des réponses qui ne suivent pas le formulaire sont refusées, et rien ne part', async () => {
    const { queue } = monter();
    for (const valeurs of [{}, { nom: '' }, { nom: 12 }, { nom: 'Camille', rappel: true }, { nom: 'x'.repeat(81) }]) {
      expect(refus(await poster(rempli(valeurs), connu())), JSON.stringify(valeurs)).toEqual([422, 'formulaire']);
    }
    for (const faux of [rempli(null), rempli(['Camille']), rempli({ nom: 'Camille' }, { appui: { id: 'btn:0', message: MESSAGE } })]) {
      expect(refus(await poster(faux, connu())), JSON.stringify(faux).slice(0, 200)).toEqual([400, 'requete']);
    }
    expect(queue.enqueued).toEqual([]);
  });

  it('un long formulaire passe : chaque champ à sa longueur la plus grande', async () => {
    const elements = Array.from({ length: 80 }, (_, i) => ({ kind: 'field' as const, label: `Q${i}`, key: `q${i}`, type: 'textarea' as const, required: true }));
    const { queue } = monter({ formulaire: { ...FORMULAIRE, screens: [{ elements }] } });
    expect((await poster(rempli(Object.fromEntries(elements.map((e) => [e.key, 'é'.repeat(600)]))), connu())).statusCode).toBe(200);
    expect(queue.enqueued).toHaveLength(1);
  });
});

describe('un fichier', () => {
  const PHOTO = Buffer.from('ffd8ffe000104a464946', 'hex');
  const enveloppe = (autre: object = {}) => ({ numero: NUMERO, nom: 'Été n°1.JPG', ouvertureVue: false, naissance: null, ...autre });
  const enTetes = (env: unknown) => ({ 'content-type': 'application/octet-stream', 'x-chat-envoi': encodeURIComponent(JSON.stringify(env)) });
  const joindre = (octets: Buffer, env: unknown = enveloppe(), entetes: Record<string, string> = connu(), code = CODE) =>
    app!.inject({ method: 'POST', url: `/chat/${code}/fichiers`, payload: octets, headers: { ...enTetes(env), ...entetes } });
  const ID = `site:${V}:${NUMERO}`;

  it('🔴 il se range dans l’espace du widget, sous le type de ses octets, puis part au worker comme un fichier de WhatsApp', async () => {
    const { queue, ranger } = monter();
    const r = await joindre(PHOTO);
    expect([r.statusCode, r.headers['cache-control'], r.json()]).toEqual([200, 'no-store', { id: ID }]);
    expect(ranger.mock.calls).toEqual([[{ tenantId: T, visiteurId: V, messageId: ID, nom: 'Été n°1.jpg', mime: 'image/jpeg', octets: PHOTO }]]);
    const piece = { id: identifiantDePiece(ID).mediaId, type: 'image', mime: 'image/jpeg', nom: 'Été n°1.jpg' };
    expect(queue.enqueued).toEqual([{ name: FILE_ENTRANT_SITE, opts: { groupId: V }, data: {
      tenantId: T, code: CODE, visiteurId: V, messageId: ID, texte: '[image]', appui: null, piece, ouvertureVue: false, recuLe: expect.any(String),
    } }]);
    expect(lireJobEntrantDuSite(JSON.parse(JSON.stringify(queue.enqueued[0]!.data)))).toMatchObject({ piece });
    // Le nom et le type que donne le navigateur ne comptent pas.
    await joindre(Buffer.from('%PDF-1.7'), enveloppe({ numero: `${NUMERO}b` }));
    expect(queue.enqueued[1]!.data).toMatchObject({ texte: '[document]', piece: { type: 'document', mime: 'application/pdf', nom: 'Été n°1.pdf' } });
  });

  it('🔴 un premier message : le défi, la naissance, et le jeton rendu ; refusé, rien n’est lu ni rangé', async () => {
    const naissance = { cle: CLE, defi: 'preuve' };
    const a = monter({ defi: 'accepte' });
    const r = await joindre(PHOTO, enveloppe({ naissance }), {});
    expect(r.json()).toEqual({ id: ID, jeton: expect.any(String) });
    expect((await poster({ ...suivant, numero: `${NUMERO}c` }, { 'x-chat-jeton': (r.json() as { jeton: string }).jeton })).statusCode).toBe(200);
    expect(a.ranger).toHaveBeenCalledTimes(1);
    await app!.close();
    const b = monter({ defi: 'refuse' });
    expect(refus(await joindre(PHOTO, enveloppe({ naissance }), {}))).toEqual([403, 'defi']);
    for (const entetes of [{}, connu(undefined, VOISIN)]) expect(refus(await joindre(PHOTO, enveloppe(), entetes as Record<string, string>))).toEqual([410, 'conversation_effacee']);
    expect([b.ranger.mock.calls.length, b.queue.enqueued.length]).toEqual([0, 0]);
  });

  it('🔴 ce que le chat ne prend pas est refusé, chaque raison sous son nom, sans rien ranger ni remettre', async () => {
    const a = monter();
    expect(refus(await joindre(Buffer.from('MZ\u0090\u0000\u0003', 'latin1')))).toEqual([415, 'fichier_refuse']);
    expect(refus(await joindre(Buffer.alloc(0)))).toEqual([415, 'fichier_refuse']);
    expect(refus(await joindre(PHOTO, enveloppe(), { ...connu(), 'content-length': String(POIDS_MAX + 1) }))).toEqual([413, 'fichier_lourd']);
    for (const faux of [null, 'x', enveloppe({ numero: 'a:b' }), enveloppe({ nom: 12 }), enveloppe({ naissance: { cle: 'x', defi: '' } })]) {
      expect(refus(await joindre(PHOTO, faux)), JSON.stringify(faux)).toEqual([400, 'requete']);
    }
    expect(refus(await joindre(PHOTO, enveloppe(), { ...connu(), 'x-chat-envoi': '%E0%A4%A' }))).toEqual([400, 'requete']);
    expect(refus(await joindre(PHOTO, enveloppe(), connu(), '0123456789ab'))).toEqual([404, 'indisponible']);
    expect([a.ranger.mock.calls.length, a.queue.enqueued.length]).toEqual([0, 0]);
    await app!.close();
    const pleines = monter({ piecesPleines: true });
    expect(refus(await joindre(PHOTO))).toEqual([503, 'fichiers_fermes']);
    expect(pleines.queue.enqueued).toEqual([]);
  });

  it('l’envoi de fichiers fermé ferme les fichiers, pas le chat', async () => {
    monter({ pieces: false });
    expect(refus(await joindre(PHOTO))).toEqual([503, 'fichiers_fermes']);
    expect((await poster(suivant, connu())).statusCode).toBe(200);
    expect(JSON.parse(/id="config">(.*)<\/script>/.exec((await app!.inject({ method: 'GET', url: `/chat/${CODE}` })).body)![1]!)).toMatchObject({ ouvert: true, fichiers: null });
  });

  it('les plafonds : ceux d’un message, plus un nombre de fichiers par jour, que les messages n’épuisent pas', async () => {
    monter({ plafonds: { messagesParJour: 5, fichiersParJour: 2 } });
    expect((await poster(suivant, connu())).statusCode).toBe(200);
    for (const n of ['a', 'b']) expect((await joindre(PHOTO, enveloppe({ numero: `${NUMERO}${n}` }))).statusCode).toBe(200);
    expect(refus(await joindre(PHOTO, enveloppe({ numero: `${NUMERO}c` })))).toEqual([429, 'trop_de_fichiers']);
    expect((await poster({ ...suivant, numero: `${NUMERO}d` }, connu())).statusCode).toBe(200);
    expect(refus(await joindre(PHOTO, enveloppe({ numero: `${NUMERO}e` })))).toEqual([429, 'trop']);
  });

  it('🔴 espace plein : rien ne se range pour quelqu’un qui n’entre pas, et l’équipe est prévenue par le worker', async () => {
    const { queue, ranger } = monter({ place: false });
    expect(refus(await joindre(PHOTO))).toEqual([404, 'indisponible']);
    expect([ranger.mock.calls.length, queue.enqueued.length]).toEqual([0, 1]);
  });

  /** Un dépôt en cours, sur un vrai serveur : `inject` lit tout le corps avant d'appeler la route. Son jeton est ancien, donc la porte relit sa fiche. */
  function deposer(base: string, numero: string, code = CODE, tenantId = T) {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const ecrivain = writable.getWriter();
    const reponse = fetch(`${base}/chat/${code}/fichiers`, { method: 'POST', body: readable, duplex: 'half', headers: { ...enTetes(enveloppe({ numero })), ...connu(VIEUX, tenantId) } } as RequestInit)
      .then(async (r) => (r.ok ? 'reçu' : `${r.status} ${((await r.json()) as { code: string }).code}`), () => 'coupé');
    const ecrire = (octets: Buffer): void => { void ecrivain.write(octets).catch(() => {}); };
    ecrire(PHOTO);
    return { reponse, ecrire, finir: () => { void ecrivain.close().catch(() => {}); }, couper: () => { void ecrivain.abort().catch(() => {}); } };
  }

  /** Ces dépôts-là ont passé la porte, leur place est prise. 🔴 Le demander par un vrai dépôt en prenait une au passage, et faisait parfois refuser celui qu'on attendait. */
  const entres = (contacts: ReturnType<typeof monter>['contacts'], n: number) => vi.waitFor(() => expect(contacts.findIdByWaId).toHaveBeenCalledTimes(n), { timeout: 20_000 });

  it('🔴 quatre dépôts à la fois, deux par espace, places prises avant de lire : le suivant est refusé tout de suite, et chaque place se rend', { timeout: 60_000 }, async () => {
    const { contacts } = monter({ ailleurs: [widget({ tenantId: VOISIN, code: 'aaaabbbb2222' }), widget({ tenantId: TIERS, code: 'ccccdddd3333' })] });
    const base = await app!.listen({ port: 0, host: '127.0.0.1' });
    const plein = async (tenantId: string, code: string) => expect(refus(await joindre(PHOTO, enveloppe(), connu(undefined, tenantId), code))).toEqual([429, 'trop']);
    const siens = ['a', 'b'].map((n) => deposer(base, `${NUMERO}${n}`));
    await entres(contacts, 2);
    await plein(T, CODE);
    expect((await joindre(PHOTO, enveloppe(), connu(undefined, VOISIN), 'aaaabbbb2222')).statusCode, 'un espace plein laisse de la place aux autres').toBe(200);
    contacts.findIdByWaId.mockClear();
    const voisins = ['c', 'd'].map((n) => deposer(base, `${NUMERO}${n}`, 'aaaabbbb2222', VOISIN));
    await entres(contacts, 2);
    await plein(VOISIN, 'aaaabbbb2222');
    for (let i = 0; i < 2; i += 1) expect(refus(await joindre(PHOTO, enveloppe(), connu(undefined, TIERS), 'ccccdddd3333')), 'quatre en tout').toEqual([429, 'trop']);

    // Trop lourd sans l'avoir annoncé, coupé, ou mené au bout : la place se rend toujours.
    siens[0]!.ecrire(Buffer.alloc(POIDS_MAX));
    siens[1]!.couper();
    for (const d of voisins) d.finir();
    expect(await Promise.all([...siens, ...voisins].map((d) => d.reponse))).toEqual(['413 fichier_lourd', 'coupé', 'reçu', 'reçu']);
    for (let i = 0; i < 5; i += 1) {
      for (const [tenantId, code] of [[T, CODE], [VOISIN, 'aaaabbbb2222'], [TIERS, 'ccccdddd3333']]) {
        expect((await joindre(PHOTO, enveloppe({ numero: `ensuite00${i}` }), connu(undefined, tenantId), code)).statusCode).toBe(200);
      }
    }
  });

  it('🔴 un dépôt qui n’en finit pas reçoit sa réponse, au lieu d’une connexion coupée que le panneau prendrait pour une panne', { timeout: 60_000 }, async () => {
    const { contacts } = monter();
    const base = await app!.listen({ port: 0, host: '127.0.0.1' });
    const lents = ['a', 'b'].map((n) => deposer(base, `${NUMERO}${n}`));
    await entres(contacts, 2);
    expect(refus(await joindre(PHOTO))).toEqual([429, 'trop']);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 121_000 });
    try {
      for (const d of lents) d.ecrire(PHOTO);
      expect(await Promise.all(lents.map((d) => d.reponse))).toEqual(['422 fichier_lent', '422 fichier_lent']);
      expect((await joindre(PHOTO, enveloppe({ numero: 'ensuite00' }))).statusCode).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('🔴 des octets bruts n’entrent que par cette porte', async () => {
    monter();
    const r = await app!.inject({ method: 'POST', url: `/chat/${CODE}/messages`, payload: PHOTO, headers: { 'content-type': 'application/octet-stream', ...connu() } });
    expect(r.statusCode).toBe(415);
  });
});

describe('continuer sur WhatsApp', () => {
  const continuer = (entetes: Record<string, string> = connu(), requete = '?langue=fr') =>
    app!.inject({ method: 'GET', url: `/chat/${CODE}/whatsapp${requete}`, headers: entetes });

  it('🔴 son message déjà écrit, avec son code, dans sa langue ; aucun cache ne le garde', async () => {
    const { suites } = monter();
    const r = await continuer();
    expect([r.statusCode, r.headers['cache-control']]).toEqual([200, 'no-store']);
    const { lien, qr } = r.json() as { lien: string; qr: string };
    expect([decodeURIComponent(lien), qr]).toEqual(['https://wa.me/441887593342?text=Je continue ici ma conversation (K7P2-QX9M)', '<svg xmlns="http://www.w3.org/2000/svg"></svg>']);
    expect(decodeURIComponent(((await continuer(connu(), '?langue=en')).json() as { lien: string }).lien)).toMatch(/text=I’m continuing my conversation here \(K7P2-QX9M\)$/);
    expect(suites.codeDe.mock.calls).toEqual([[T, V], [T, V]]);
  });

  it('🔴 à lui seul : un jeton absent, retouché ou d’un autre espace n’obtient aucun code ; une boucle est arrêtée', async () => {
    const { suites } = monter({ lectures: new RateLimiter(1, 60_000) });
    for (const entetes of [{}, { 'x-chat-jeton': `${jeton()}a` }, connu(undefined, VOISIN)]) expect(refus(await continuer(entetes as Record<string, string>))).toEqual([410, 'conversation_effacee']);
    expect(suites.codeDe).not.toHaveBeenCalled();
    expect([(await continuer()).statusCode, refus(await continuer())]).toEqual([200, [429, 'trop']]);
  });

  it('le client ne propose pas WhatsApp, n’a plus de numéro ou l’a délié : pas de lien, et aucun code ne se prépare', async () => {
    for (const r of [{ widget: SANS_WHATSAPP }, { numero: null }, { numero: { displayPhoneNumber: '+44 1887 593342', delieLe: '2026-12-24' } }]) {
      const { suites } = monter(r);
      expect((await continuer()).json()).toEqual({ lien: null, qr: null });
      expect(suites.codeDe).not.toHaveBeenCalled();
      await app!.close();
    }
  });

  it('son premier message n’est pas encore écrit : à redemander', async () => {
    monter({ code: null });
    expect(refus(await continuer())).toEqual([409, 'pas_encore']);
  });

  it('🔴 passée sur WhatsApp, elle ne se lit ni ne s’écrit plus ici, si neuf que soit le jeton : la même réponse partout', async () => {
    const { queue, lecture, ranger } = monter({ suivie: '33612345678', fiche: null, etat: null, code: null });
    for (const entetes of [connu(), connu(VIEUX)]) {
      const fichier = await app!.inject({
        method: 'POST', url: `/chat/${CODE}/fichiers`, payload: Buffer.from('%PDF-1.4'),
        headers: { ...entetes, 'content-type': 'application/octet-stream', 'x-chat-envoi': encodeURIComponent(JSON.stringify({ numero: NUMERO, ouvertureVue: false, naissance: null, nom: 'a.pdf' })) },
      });
      for (const r of [await lire(entetes), await lire(entetes, '?ferme=1'), await poster(suivant, entetes), await continuer(entetes), fichier]) expect(refus(r)).toEqual([410, 'sur_whatsapp']);
    }
    expect([queue.enqueued.length, lecture.fil.mock.calls.length, ranger.mock.calls.length]).toEqual([0, 0, 0]);
  });
});

describe('relire', () => {
  const le = new Date('2026-12-24T09:00:00.000Z');
  const fil = [
    { id: `site:${V}:1`, de: 'visiteur' as const, contenu: { texte: 'bonjour' }, le, lu: true },
    { id: 'site:7f3b0c1e-55aa-4b7e-9f0d-2f6a1b9c8d7e', de: 'site' as const, le, lu: false, contenu: { texte: 'Voici', fichier: { type: 'image' as const, adresse: 'https://cdn.exemple.test/secret.png' } } },
  ];

  it('🔴 son fil : aucune adresse de fichier n’en sort, et ce qu’il vient de voir est « lu »', async () => {
    const { lecture } = monter({ fil });
    const r = await lire(connu());
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).not.toContain('exemple.test');
    expect(r.json()).toEqual({ robot: true, messages: [
      { id: `site:${V}:1`, de: 'visiteur', contenu: { texte: 'bonjour' }, le: le.getTime() },
      { id: fil[1]!.id, de: 'site', contenu: { texte: 'Voici', fichier: { type: 'image', adresse: expect.stringMatching(/^7f3b0c1e-.*\.0\./) } }, le: le.getTime() },
    ] });
    expect(lecture.fil).toHaveBeenCalledWith(T, V, null);
    expect(lecture.marquerLus).toHaveBeenCalledWith(T, V, [fil[1]!.id]);
  });

  it('la suite seulement, avec dix secondes de recouvrement ; une date illisible relit tout', async () => {
    const { lecture } = monter();
    await lire(connu(), `?depuis=${le.getTime()}`);
    await lire(connu(), '?depuis=hier');
    await lire(connu(), '?depuis=99999999999999999999');
    expect(lecture.fil.mock.calls.map((c) => c[2]?.getTime() ?? null)).toEqual([le.getTime() - 10_000, null, null]);
  });

  it('🔴 il est là : sa page se note sans ce qui suit « ? », toutes les vingt secondes au plus, ou quand il en change', async () => {
    const notee = async (etat: Reglages['etat'], page?: string) => {
      await app?.close();
      const { lecture } = monter({ etat });
      expect((await lire({ ...connu(), ...(page ? { 'x-chat-page': page } : {}) })).statusCode).toBe(200);
      return lecture.noterPresence.mock.calls;
    };
    const ICI = '/canapes/lin?jeton=secret';
    expect(await notee({ vuIlYaMs: null }, ICI)).toEqual([[T, V, '/canapes/lin']]);
    expect(await notee({ vuIlYaMs: 5_000, page: '/canapes/lin' }, ICI)).toEqual([]);
    expect(await notee({ vuIlYaMs: 5_000, page: '/' }, ICI)).toEqual([[T, V, '/canapes/lin']]);
    expect(await notee({ vuIlYaMs: 21_000, page: '/canapes/lin' }, ICI)).toEqual([[T, V, '/canapes/lin']]);
    // Un panneau d'avant ne dit pas sa page ; un visiteur dont le fil n'est pas encore écrit n'en a pas à noter.
    expect(await notee({ vuIlYaMs: 21_000, page: '/' })).toEqual([[T, V, null]]);
    expect(await notee(null, ICI)).toEqual([]);
  });

  it('🔴 panneau fermé : ce qu’il n’a pas vu, sans le fil et sans rien marquer « lu » ; il est là quand même', async () => {
    const { lecture, reprise } = monter({ fil, nonVus: { combien: 2, texte: 'Oui, sous trois jours.' }, etat: { vuIlYaMs: null, attendEquipe: true }, reprise: le });
    const r = await lire({ ...connu(), 'x-chat-page': '/panier' }, '?ferme=1');
    expect([r.json(), r.headers['cache-control']]).toEqual([{ nonVus: { combien: 2, texte: 'Oui, sous trois jours.' } }, 'no-store']);
    expect(lecture.nonVus).toHaveBeenCalledWith(T, V);
    expect([lecture.fil.mock.calls, lecture.marquerLus.mock.calls, reprise.mock.calls]).toEqual([[], [], []]);
    expect(lecture.noterPresence.mock.calls).toEqual([[T, V, '/panier']]);
  });

  it('effacée pendant que son panneau est fermé : le même refus que panneau ouvert', async () => {
    monter({ etat: null, fiche: null });
    expect(refus(await lire(connu(VIEUX), '?ferme=1'))).toEqual([410, 'conversation_effacee']);
  });

  it('🔴 c’est à l’équipe de répondre et elle est fermée : quand elle reprend ; sinon rien, et ses horaires ne se lisent pas', async () => {
    const a = monter({ etat: { robot: false, attendEquipe: true }, reprise: le });
    expect((await lire(connu())).json()).toEqual({ messages: [], robot: false, reprise: le.getTime(), whatsapp: true });
    expect(a.reprise.mock.calls).toEqual([[T]]);
    await app!.close();
    monter({ etat: { robot: false, attendEquipe: true }, reprise: null });
    expect((await lire(connu())).json()).toEqual({ messages: [], robot: false });
    await app!.close();
    const c = monter({ etat: { robot: true, attendEquipe: false }, reprise: le });
    expect((await lire(connu())).json()).toEqual({ messages: [], robot: true });
    expect(c.reprise).not.toHaveBeenCalled();
  });

  it('🔴 l’équipe est fermée, ou ne répond pas depuis deux minutes : le chat propose WhatsApp, si le client l’a choisi', async () => {
    const propose = async (etat: Partial<EtatDuFil>, sur: Reglages = {}) => {
      await app?.close();
      monter({ etat: { robot: false, ...etat }, ...sur });
      return ((await lire(connu())).json() as { whatsapp?: boolean }).whatsapp;
    };
    const attend = { attendEquipe: true, muetDepuisMs: 5_000 };
    expect(await propose(attend, { reprise: le })).toBe(true);
    expect(await propose({ ...attend, muetDepuisMs: 121_000 })).toBe(true);
    expect(await propose({ ...attend, muetDepuisMs: 119_000 })).toBeUndefined();
    expect(await propose({ attendEquipe: false, muetDepuisMs: 999_000 }, { reprise: le })).toBeUndefined();
    expect(await propose(attend, { reprise: le, widget: SANS_WHATSAPP })).toBeUndefined();
  });

  it('une boucle de relectures est arrêtée, sans freiner un autre visiteur', async () => {
    monter({ lectures: new RateLimiter(1, 60_000) });
    expect((await lire(connu())).statusCode).toBe(200);
    expect(refus(await lire(connu()))).toEqual([429, 'trop']);
    const autre = signerVisiteur(T, `site_${'9'.repeat(32)}`, SECRET, new Date());
    expect((await lire({ 'x-chat-jeton': autre })).statusCode).toBe(200);
  });
});

describe('un fichier', () => {
  const MESSAGE = 'site:7f3b0c1e-55aa-4b7e-9f0d-2f6a1b9c8d7e';
  const octets = Buffer.from('0123456789');
  const video: ContenuDuSite = { texte: '', fichier: { type: 'video', adresse: 'https://api.exemple.test/m/0123456789abcdefghjkmnpqrs.mp4', nom: 'démo.mp4' } };
  const image: ContenuDuSite = { texte: '', fichier: { type: 'image', adresse: 'https://cdn.exemple.test/a.png' } };
  const nomDe = async (): Promise<string> => {
    const r = (await lire(connu())).json() as { messages: { contenu: ContenuDuSite }[] };
    return r.messages[0]!.contenu.fichier!.adresse;
  };
  const filAvec = (contenu: ContenuDuSite) => [{ id: MESSAGE, de: 'site' as const, contenu, le: new Date(), lu: true }];
  const ouvrir = (nom: string, range?: string) => app!.inject({ method: 'GET', url: `/chat/${CODE}/fichiers/${nom}`, headers: range ? { range } : {} });

  it('🔴 une vidéo se lit par plages, sans quoi un iPhone ne la lit pas', async () => {
    const plages: unknown[] = [];
    const ouvrirPourVisiteur = vi.fn(async (_t: string, _c: string) => ({
      mime: 'video/mp4' as const, nom: 'démo.mp4', taille: 10, lire: async (p: { debut: number; fin: number }) => { plages.push(p); return octets.subarray(p.debut, p.fin + 1); },
    }));
    const { lecture } = monter({ fil: filAvec(video), contenu: video, mediatheque: { ouvrirPourVisiteur } });
    const nom = await nomDe();
    const tout = await ouvrir(nom);
    expect([tout.statusCode, tout.body, tout.headers['content-length'], tout.headers['accept-ranges'], tout.headers['content-type']]).toEqual([200, '0123456789', '10', 'bytes', 'video/mp4']);
    expect([tout.headers['x-content-type-options'], tout.headers['cache-control'], tout.headers['x-frame-options']]).toEqual(['nosniff', 'private, max-age=900', 'DENY']);
    const debut = await ouvrir(nom, 'bytes=0-1');
    expect([debut.statusCode, debut.body, debut.headers['content-range'], debut.headers['content-length']]).toEqual([206, '01', 'bytes 0-1/10', '2']);
    const trop = await ouvrir(nom, 'bytes=10-');
    expect([trop.statusCode, trop.headers['content-range']]).toEqual([416, 'bytes */10']);
    expect(plages).toEqual([{ debut: 0, fin: 9 }, { debut: 0, fin: 1 }]);
    expect(ouvrirPourVisiteur).toHaveBeenCalledWith(T, '0123456789abcdefghjkmnpqrs');
    expect(lecture.contenuEnvoye).toHaveBeenCalledWith(T, MESSAGE);
  });

  it('un fichier hors de la médiathèque se télécharge une fois pour toutes ses plages, sous son type', async () => {
    const telecharger = vi.fn(async (_f: string, _u: string) => ({ octets, mime: 'image/png' }));
    monter({ fil: filAvec(image), contenu: image, telecharger });
    const nom = await nomDe();
    const [a, b] = await Promise.all([ouvrir(nom), ouvrir(nom, 'bytes=2-3')]);
    expect([a!.statusCode, a!.headers['content-disposition'], b!.statusCode, b!.body]).toEqual([200, expect.stringMatching(/^inline;/), 206, '23']);
    await ouvrir(nom);
    expect(telecharger.mock.calls).toEqual([['IMAGE', 'https://cdn.exemple.test/a.png']]);
  });

  it('🔴 un nom retouché, un message effacé, un fichier illisible ou une base en panne : la même absence, jamais une 500', async () => {
    const { lecture } = monter({ fil: filAvec(image), contenu: image });
    const nom = await nomDe();
    expect(refus(await ouvrir(nom))).toEqual([404, 'indisponible']);
    expect(lecture.contenuEnvoye).toHaveBeenCalledTimes(1);
    expect(refus(await ouvrir(nom.replace('.0.', '.1.')))).toEqual([404, 'indisponible']);
    expect(lecture.contenuEnvoye).toHaveBeenCalledTimes(1);
    lecture.contenuEnvoye.mockResolvedValueOnce(null);
    expect(refus(await ouvrir(nom))).toEqual([404, 'indisponible']);
    const muet = vi.spyOn(console, 'error').mockImplementation(() => {});
    lecture.contenuEnvoye.mockRejectedValueOnce(new Error('base en panne'));
    expect(refus(await ouvrir(nom))).toEqual([404, 'indisponible']);
    expect(muet.mock.calls.flat().join(' ')).not.toContain(nom);
    muet.mockRestore();
  });
});
