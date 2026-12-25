import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { InboxDep, InboxRouteDeps, OutboundTemplate } from '../src/http/inbox';
import { creerOuvertureConversationInbox, type DepsOuvertureConversationInbox } from '../src/inbox/ouverture';
import type { VocalLu } from '../src/inbox/transcrire';
import type { LangueConsole } from '../src/traduction/traduire';
import { inboxDepInerte, inboxInerte, sansVisiteur } from './routes-inertes';
import { jamaisDesabonne } from './consentement';
import { corpsAffectation, corpsEnvoiModele, corpsLancementScenario, corpsReponse, corpsTranscription } from '../src/http/inbox';
import { z } from 'zod';
import { estLangueConsole, TEXTE_MAX_CARACTERES } from '../src/traduction/traduire';
import { CHAMPS } from './parite/champs';
import { aplatir } from './parite/schemas';

/**
 * LES CINQ ROUTES DE L'INBOX QUI LISAIENT LEUR CORPS SANS SCHÉMA (CSM, B10, livraison 8c-2, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`, livraison 8) : affecter, répondre, envoyer un modèle,
 * lancer un scénario, transcrire un vocal.
 *
 * 🔴 CE QUE CE FICHIER TIENT. Ce sont des chemins d'envoi que la console emprunte à chaque réponse d'un agent : un corps
 * légitime refusé couperait l'Inbox. La parité des champs (`tests/parite/champs.ts`) compare à l'outil MCP le schéma
 * qu'une route APPLIQUE : il faut donc (1) que chaque route lise son corps par ce schéma exporté, et pas par une lecture
 * à côté, (2) que ce schéma ne change rien à ce que la route répond, ni à ce qu'elle fait partir, sur les corps réels de
 * l'écran comme sur les corps limites (ces tests-là passent aussi sur le code d'avant la livraison), et (3) qu'il dise ce
 * que la route refuse et rende ce qu'elle lit, son schéma JSON annonçant les bornes que la parité compare.
 */

const SECRET = 'test-secret';
const MSG = '22222222-2222-4222-8222-222222222222';
const CONV = '44444444-4444-4444-8444-444444444444';
let adminTok = '';
let agentTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
  agentTok = await signSession({ userId: 'u2', tenantId: 't1', role: 'agent' }, SECRET);
});
afterEach(() => { vi.restoreAllMocks(); });
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };

/** La transcription sans traduction : la console n'envoie AUCUN corps, sous son en-tête JSON habituel. */
const SANS_CORPS = Symbol('sans corps');
const nom = (corps: unknown): string => (corps === SANS_CORPS ? 'sans corps' : JSON.stringify(corps));

/** Un appel de la console : l'en-tête JSON qu'elle pose toujours (`web/lib/http.ts`), le corps tel quel, une chaîne, un tableau ou `null` compris. */
async function appel(server: FastifyInstance, methode: 'POST' | 'PATCH', chemin: string, corps: unknown, jeton = adminTok) {
  const res = await server.inject({
    method: methode,
    url: `/tenants/t1/conversations/${chemin}`,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton}` },
    ...(corps === SANS_CORPS ? {} : { payload: JSON.stringify(corps) }),
  });
  return { statut: res.statusCode, corps: res.json<Record<string, unknown>>() };
}

/*
 * LES CORPS RÉELS DE L'ÉCRAN : `web/lib/api/inbox.ts`, appelé par `web/app/inbox/page.tsx`, seul appelant de ces cinq
 * routes (le SDK ne parle qu'à `/v1`, aucun module de `src/` ne les appelle).
 */
const WF = '33333333-3333-4333-8333-333333333333';
/** `sendTemplateToConversation` : un modèle sans variable, sans catégorie dans la liste (`bodyParams` part toujours). */
const MODELE_SIMPLE = { templateName: 'bienvenue', language: 'fr', bodyParams: [] };
/** Les variables pré-remplies depuis la fiche, et la catégorie de la liste, en capitales comme Meta la rend. */
const MODELE_SERVICE = { templateName: 'commande_prete', language: 'fr', bodyParams: ['Marie', '4521'], templateCategory: 'UTILITY' };
/** Un modèle à image : le média du modèle (ou celui saisi en secours) et son format. */
const MODELE_IMAGE = {
  templateName: 'soldes_hiver', language: 'en_US', bodyParams: ['Marie'], templateCategory: 'MARKETING',
  headerMediaUrl: 'https://cdn.example.com/soldes.jpg', headerFormat: 'IMAGE',
};
/** Un modèle à document (une facture) : le troisième format d'en-tête que l'écran envoie. */
const MODELE_DOCUMENT = {
  templateName: 'facture_disponible', language: 'fr', bodyParams: ['Marie'], templateCategory: 'UTILITY',
  headerMediaUrl: 'https://cdn.example.com/facture.pdf', headerFormat: 'DOCUMENT',
};
/** Une catégorie que l'envoi ne déclare pas : la console la passe telle que la liste la donne. */
const MODELE_AUTHENTIFICATION = { templateName: 'code_connexion', language: 'fr', bodyParams: ['123456'], templateCategory: 'AUTHENTICATION' };

const vocal = (cible: LangueConsole | null): VocalLu => ({ texte: 'Hola, tengo un problema', deja: false, langue: 'es', traduction: cible === null ? null : `traduit (${cible})` });

// ----- Le montage : les faux de `tests/http-inbox.test.ts`, et ce que chaque route fait partir, relevé. -----

type ConversationsTest = InboxDep & DepsOuvertureConversationInbox['conversations'];

function inbox(o: { affecteA?: string } = {}) {
  const releve = {
    affectations: [] as Array<string | null>, reponses: [] as string[], traces: [] as unknown[][], modeles: [] as OutboundTemplate[],
    scenarios: [] as string[], transcriptions: [] as Array<LangueConsole | null | undefined>,
  };
  const conversations: ConversationsTest = {
    ...inboxDepInerte,
    listConversations: async () => [],
    getConversationContext: async (id) => (id === CONV ? { waId: '33611', windowOpen: true, lastInboundAt: '2026-12-01T00:00:00.000Z' } : null),
    getMessages: async () => [],
    getDerniersRepris: async () => [],
    getControlOwner: async () => 'app_workflow',
    markConversationRead: async () => {},
    recordOutbound: async (...args) => { releve.traces.push(args); },
    // `undefined` : une conversation inconnue, où l'affectation ne se prononce pas (`refusAffectation`).
    getAssignee: async (_t, id) => (id === CONV ? (o.affecteA ?? null) : undefined),
    cibleDe: async (_t, id) => (id === CONV ? { assignedTo: o.affecteA ?? null, assignedGroup: null } : undefined),
    setAssignee: async (_t, _c, assignee) => { releve.affectations.push(assignee); return assignee !== 'u-etranger'; },
  };
  const deps: InboxRouteDeps = {
    ...inboxInerte,
    estDesabonne: jamaisDesabonne,
    inbox: conversations,
    ouvrirConversation: creerOuvertureConversationInbox({
      conversations,
      visiteurs: sansVisiteur,
      lireMediaMessage: async () => null,
      transcrireMessage: async (_t, _m, _c, cible) => { releve.transcriptions.push(cible); return vocal(cible ?? null); },
    }),
    repo: { getTenantPhoneNumberId: async () => 'pn1' },
    sendReply: async (_t, _pn, _to, texte) => { releve.reponses.push(texte); return 'wamid.OUT'; },
    sendTemplateMessage: async (_t, _pn, _to, modele) => { releve.modeles.push(modele); return 'wamid.TPL'; },
    startWorkflow: async (_t, workflowId) => {
      releve.scenarios.push(workflowId);
      return workflowId === 'inconnu' ? null : workflowId === 'vide' ? 'ce scénario est vide' : true;
    },
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, inbox: deps }), releve };
}

const AFFECTEE_A_UN_AUTRE = { statut: 403, corps: { error: 'Cette conversation est affectée à un autre membre de l’équipe.', code: 'assigned_to_other' } };

// ----- (1) Chaque route lit son corps par le schéma exporté que la parité compare. -----

describe('🔴 chaque route lit son corps par le schéma que la parité des champs compare à l’outil', () => {
  it('la parité déclare, pour chacune des cinq routes, le schéma même que la route applique', () => {
    const declares: Array<[string, unknown]> = [
      ['PATCH /conversations/:conversationId/assignee', corpsAffectation],
      ['POST /conversations/:conversationId/reply', corpsReponse],
      ['POST /conversations/:conversationId/send-template', corpsEnvoiModele],
      ['POST /conversations/:conversationId/workflow', corpsLancementScenario],
      ['POST /conversations/:conversationId/messages/:messageId/transcrire', corpsTranscription],
    ];
    for (const [cle, schema] of declares) expect((CHAMPS[cle] as { schema?: unknown } | undefined)?.schema, cle).toBe(schema);
  });

  /*
   * L'espion ne fait pas que compter : il fait rendre au schéma une AUTRE valeur valide que celle du corps, et ce qui part
   * doit la suivre (une route qui appellerait le schéma puis lirait le corps à côté resterait sinon verte). Le corps porte
   * une clé de trop : le schéma reçoit le corps entier, jamais quelques champs repris à la main.
   */
  type Espionnable = { safeParse: (v: unknown) => unknown };

  it('chaque route l’applique pendant un vrai appel, au corps entier, et ce qui part suit ce que le schéma rend', async () => {
    const { server, releve } = inbox();
    const cas: Array<{ schema: Espionnable; methode: 'POST' | 'PATCH'; chemin: string; corps: Record<string, unknown>; rendu: unknown; effet: () => unknown; attendu: unknown }> = [
      { schema: corpsAffectation, methode: 'PATCH', chemin: `${CONV}/assignee`, corps: { assignee: 'u2' }, rendu: { assignee: 'u-rendu' }, effet: () => releve.affectations.at(-1), attendu: 'u-rendu' },
      {
        schema: corpsReponse, methode: 'POST', chemin: `${CONV}/reply`, corps: { text: 'Merci !' }, rendu: { text: 'Texte rendu', redactionOrigine: 'Origine rendue' },
        // Ce qui part, et la trace : la rédaction d'origine en 10e position.
        effet: () => [releve.reponses.at(-1), releve.traces.at(-1)?.[9]], attendu: ['Texte rendu', 'Origine rendue'],
      },
      {
        schema: corpsEnvoiModele, methode: 'POST', chemin: `${CONV}/send-template`, corps: MODELE_SERVICE,
        rendu: { templateName: 'facture', language: 'en', bodyParams: ['F-12'], headerMediaUrl: 'https://cdn.example.com/f.pdf', headerFormat: 'DOCUMENT', templateCategory: 'marketing' },
        effet: () => releve.modeles.at(-1),
        attendu: { name: 'facture', language: 'en', bodyParams: ['F-12'], headerMediaUrl: 'https://cdn.example.com/f.pdf', headerFormat: 'DOCUMENT', templateCategory: 'marketing' },
      },
      { schema: corpsLancementScenario, methode: 'POST', chemin: `${CONV}/workflow`, corps: { workflowId: WF }, rendu: { workflowId: 'wf-rendu' }, effet: () => releve.scenarios.at(-1), attendu: 'wf-rendu' },
      {
        schema: corpsTranscription, methode: 'POST', chemin: `${CONV}/messages/${MSG}/transcrire`, corps: { traduire: 'fr' }, rendu: { traduire: 'en' },
        effet: () => releve.transcriptions.at(-1), attendu: 'en',
      },
    ];
    for (const c of cas) {
      const envoye = { ...c.corps, en_trop: 1 };
      const espion = vi.spyOn(c.schema, 'safeParse').mockReturnValueOnce({ success: true, data: c.rendu });
      expect((await appel(server, c.methode, c.chemin, envoye)).statut, c.chemin).toBe(200);
      expect(espion, c.chemin).toHaveBeenCalledWith(envoye);
      expect(c.effet(), c.chemin).toEqual(c.attendu);
      espion.mockRestore();
    }
    // Sans corps (la transcription sans traduction de la console), le schéma lit un objet vide.
    const espion = vi.spyOn(corpsTranscription, 'safeParse');
    expect((await appel(server, 'POST', `${CONV}/messages/${MSG}/transcrire`, SANS_CORPS)).statut).toBe(200);
    expect(espion).toHaveBeenCalledWith({});
    await server.close();
  });

  it('🔴 dans ces cinq handlers, `req.body` ne se lit QUE par `safeParse(objetOuNull(req.body) ?? {})`', () => {
    const source = readFileSync(new URL('../src/http/inbox.ts', import.meta.url), 'utf8');
    const routes = [
      "app.patch('/tenants/:tenantId/conversations/:conversationId/assignee',",
      "app.post('/tenants/:tenantId/conversations/:conversationId/reply',",
      "app.post('/tenants/:tenantId/conversations/:conversationId/send-template',",
      "app.post('/tenants/:tenantId/conversations/:conversationId/workflow',",
      "app.post('/tenants/:tenantId/conversations/:conversationId/messages/:messageId/transcrire',",
    ];
    for (const route of routes) {
      const debut = source.indexOf(route);
      expect(debut, route).toBeGreaterThan(-1);
      // Le handler finit à la première accolade fermante de son indentation.
      const handler = source.slice(debut, source.indexOf('\n  });', debut));
      expect(handler.split('req.body').length - 1, route).toBe(1);
      expect(handler, route).toContain('.safeParse(objetOuNull(req.body) ?? {})');
    }
  });
});

// ----- (2) Rien ne change dans ce que la route répond, ni dans ce qu'elle fait partir. -----

describe('l’affectation répond comme avant', () => {
  const REQUIS = { statut: 400, corps: { error: 'assignee requis (identifiant de membre, ou null pour libérer), ou groupe (identifiant d’un groupe), pas les deux' } };

  it('la console : un membre, ou null qui libère ; l’identifiant passe tel quel, une clé inconnue est ignorée', async () => {
    const { server, releve } = inbox();
    expect(await appel(server, 'PATCH', `${CONV}/assignee`, { assignee: 'u2' })).toEqual({ statut: 200, corps: { conversationId: CONV, assignee: 'u2' } });
    expect(await appel(server, 'PATCH', `${CONV}/assignee`, { assignee: null })).toEqual({ statut: 200, corps: { conversationId: CONV, assignee: null } });
    expect(await appel(server, 'PATCH', `${CONV}/assignee`, { assignee: ' u2 ', inconnue: 1 })).toEqual({ statut: 200, corps: { conversationId: CONV, assignee: ' u2 ' } });
    expect(releve.affectations).toEqual(['u2', null, ' u2 ']);
    await server.close();
  });

  it('🔴 toute autre forme est refusée, l’absence et un corps qui n’est pas un objet compris : jamais une libération silencieuse', async () => {
    const { server, releve } = inbox();
    // Un corps qui porte les deux cibles (lot 3 des groupes) : ambigu, jamais lu comme une libération.
    for (const corps of [{}, { assignee: '' }, { assignee: '   ' }, { assignee: 5 }, { assignee: false }, { assignee: ['u2'] }, 'u2', null, [], SANS_CORPS,
      { assignee: null, groupe: '22222222-2222-4222-8222-222222222222' }, { assignee: 'u2', groupe: '22222222-2222-4222-8222-222222222222' }]) {
      expect(await appel(server, 'PATCH', `${CONV}/assignee`, corps), nom(corps)).toEqual(REQUIS);
    }
    expect(releve.affectations).toEqual([]);
    await server.close();
  });

  it('le rôle avant le corps, le corps avant le membre', async () => {
    const { server, releve } = inbox();
    expect(await appel(server, 'PATCH', `${CONV}/assignee`, { assignee: 5 }, agentTok)).toEqual({ statut: 403, corps: { error: 'réservé aux managers et aux admins' } });
    expect(await appel(server, 'PATCH', `${CONV}/assignee`, { assignee: 'u-etranger' }))
      .toEqual({ statut: 404, corps: { error: 'conversation inconnue, ou membre étranger à cet espace' } });
    expect(releve.affectations).toEqual(['u-etranger']);
    await server.close();
  });
});

describe('la réponse répond comme avant', () => {
  it('la console : le texte seul, ou le texte traduit et ce que l’opérateur avait écrit', async () => {
    const { server, releve } = inbox();
    for (const corps of [{ text: 'Merci !' }, { text: 'Hello, I am looking into it.', redactionOrigine: 'Bonjour, je regarde ça.' }]) {
      expect(await appel(server, 'POST', `${CONV}/reply`, corps)).toEqual({ statut: 200, corps: { messageId: 'wamid.OUT', journal: 'recorded' } });
    }
    expect(releve.reponses).toEqual(['Merci !', 'Hello, I am looking into it.']);
    // La trace : ce qui part en 2e position, la rédaction d'origine en 10e.
    expect(releve.traces.map((t) => [t[1], t[9]])).toEqual([['Merci !', null], ['Hello, I am looking into it.', 'Bonjour, je regarde ça.']]);
    await server.close();
  });

  it('le texte part tel quel, sans borne haute ; la rédaction d’origine sans ses blancs, null valant absente', async () => {
    const { server, releve } = inbox();
    const long = 'x'.repeat(TEXTE_MAX_CARACTERES + 1000);
    // Le plafond se compte en unités UTF-16, comme `POST .../traduire` : 2 048 emojis en font 4 096, la limite même.
    const emojis = '😀'.repeat(TEXTE_MAX_CARACTERES / 2);
    const cas = [
      { text: '  Merci  ', redactionOrigine: '  Bonjour  ' },
      { text: long, redactionOrigine: null },
      { text: 'Hi', redactionOrigine: 'o'.repeat(TEXTE_MAX_CARACTERES), inconnue: 1 },
      { text: 'Hi', redactionOrigine: emojis },
    ];
    for (const corps of cas) expect((await appel(server, 'POST', `${CONV}/reply`, corps)).statut, nom(corps).slice(0, 80)).toBe(200);
    expect(releve.reponses).toEqual(['  Merci  ', long, 'Hi', 'Hi']);
    expect(releve.traces.map((t) => t[9])).toEqual(['Bonjour', null, 'o'.repeat(TEXTE_MAX_CARACTERES), emojis]);
    await server.close();
  });

  it('🔴 le texte refusé d’abord, puis la rédaction d’origine, un corps qui n’est pas un objet compris ; rien ne part', async () => {
    const { server, releve } = inbox();
    const TEXTE = 'text requis';
    const ORIGINE = 'redactionOrigine invalide';
    const cas: Array<[unknown, string]> = [
      [{}, TEXTE], [{ text: '' }, TEXTE], [{ text: '   ', redactionOrigine: 42 }, TEXTE], [{ text: 5 }, TEXTE], [{ text: null }, TEXTE],
      [{ redactionOrigine: 'Bonjour' }, TEXTE], ['Merci', TEXTE], [null, TEXTE], [[], TEXTE], [SANS_CORPS, TEXTE],
      [{ text: 'Hi', redactionOrigine: 42 }, ORIGINE], [{ text: 'Hi', redactionOrigine: '' }, ORIGINE], [{ text: 'Hi', redactionOrigine: '   ' }, ORIGINE],
      [{ text: 'Hi', redactionOrigine: false }, ORIGINE], [{ text: 'Hi', redactionOrigine: ['Bonjour'] }, ORIGINE],
      // La longueur se compte avant de rogner : le plafond et un blanc, c'est trop.
      [{ text: 'Hi', redactionOrigine: `${'o'.repeat(TEXTE_MAX_CARACTERES)} ` }, ORIGINE],
      // Et en unités UTF-16 : 2 048 emojis et une lettre font 4 097 unités, pour 2 049 points de code.
      [{ text: 'Hi', redactionOrigine: `${'😀'.repeat(TEXTE_MAX_CARACTERES / 2)}x` }, ORIGINE],
    ];
    for (const [corps, phrase] of cas) {
      expect(await appel(server, 'POST', `${CONV}/reply`, corps), nom(corps).slice(0, 80)).toEqual({ statut: 400, corps: { error: phrase } });
    }
    expect(releve.reponses).toEqual([]);
    await server.close();
  });

  it('le corps avant l’affectation : un agent devant le fil d’un collègue', async () => {
    const { server, releve } = inbox({ affecteA: 'u-autre' });
    expect(await appel(server, 'POST', `${CONV}/reply`, { text: '  ' }, agentTok)).toEqual({ statut: 400, corps: { error: 'text requis' } });
    expect(await appel(server, 'POST', `${CONV}/reply`, { text: 'Hi', redactionOrigine: 5 }, agentTok)).toEqual({ statut: 400, corps: { error: 'redactionOrigine invalide' } });
    expect(await appel(server, 'POST', `${CONV}/reply`, { text: 'Hi' }, agentTok)).toEqual(AFFECTEE_A_UN_AUTRE);
    expect(releve.reponses).toEqual([]);
    await server.close();
  });
});

describe('l’envoi d’un modèle répond comme avant', () => {
  it('la console : le modèle, sa langue, ses variables, sa catégorie en minuscules, et le média de son en-tête', async () => {
    const { server, releve } = inbox();
    for (const corps of [MODELE_SIMPLE, MODELE_SERVICE, MODELE_IMAGE, MODELE_DOCUMENT, MODELE_AUTHENTIFICATION]) {
      expect(await appel(server, 'POST', `${CONV}/send-template`, corps), corps.templateName).toEqual({ statut: 200, corps: { messageId: 'wamid.TPL', journal: 'recorded' } });
    }
    expect(releve.modeles).toStrictEqual([
      { name: 'bienvenue', language: 'fr', bodyParams: [] },
      { name: 'commande_prete', language: 'fr', bodyParams: ['Marie', '4521'], templateCategory: 'utility' },
      {
        name: 'soldes_hiver', language: 'en_US', bodyParams: ['Marie'],
        headerMediaUrl: 'https://cdn.example.com/soldes.jpg', headerFormat: 'IMAGE', templateCategory: 'marketing',
      },
      {
        name: 'facture_disponible', language: 'fr', bodyParams: ['Marie'],
        headerMediaUrl: 'https://cdn.example.com/facture.pdf', headerFormat: 'DOCUMENT', templateCategory: 'utility',
      },
      { name: 'code_connexion', language: 'fr', bodyParams: ['123456'] },
    ]);
    // La catégorie de la trace (6e position) : celle qui part, ou rien.
    expect(releve.traces.map((t) => t[5])).toEqual([null, 'utility', 'marketing', 'utility', null]);
    await server.close();
  });

  it('les tolérances : le nom et la langue tels quels, un en-tête ou une catégorie d’une autre forme ignorés, jamais refusés', async () => {
    const { server, releve } = inbox();
    const cas = [
      { templateName: ' promo ', language: ' fr ', headerMediaUrl: ' https://cdn.example.com/a.mp4 ', headerFormat: 'VIDEO', templateCategory: 'Marketing' },
      { templateName: 'promo', language: 'fr', bodyParams: ['', ' a '], headerMediaUrl: '   ', headerFormat: 'image', templateCategory: 'AUTHENTICATION' },
      { templateName: 'promo', language: 'fr', headerMediaUrl: 5, headerFormat: 'TEXT', templateCategory: 5, inconnue: 1 },
      { templateName: 'promo', language: 'fr', headerMediaUrl: null, headerFormat: null, templateCategory: null },
      { templateName: 'promo', language: 'fr', headerMediaUrl: ['https://cdn.example.com/a.jpg'], headerFormat: ['IMAGE'], templateCategory: ['utility'] },
    ];
    for (const corps of cas) expect((await appel(server, 'POST', `${CONV}/send-template`, corps)).statut, nom(corps)).toBe(200);
    expect(releve.modeles).toStrictEqual([
      { name: ' promo ', language: ' fr ', bodyParams: [], headerMediaUrl: ' https://cdn.example.com/a.mp4 ', headerFormat: 'VIDEO', templateCategory: 'marketing' },
      { name: 'promo', language: 'fr', bodyParams: ['', ' a '] },
      { name: 'promo', language: 'fr', bodyParams: [] },
      { name: 'promo', language: 'fr', bodyParams: [] },
      { name: 'promo', language: 'fr', bodyParams: [] },
    ]);
    await server.close();
  });

  it('🔴 le nom refusé d’abord, puis la langue, puis les variables, un corps qui n’est pas un objet compris ; rien ne part', async () => {
    const { server, releve } = inbox();
    const NOM = 'templateName requis';
    const LANGUE = 'language requis';
    const VARIABLES = 'bodyParams invalide (tableau de chaînes)';
    const cas: Array<[unknown, string]> = [
      [{}, NOM], [{ templateName: '  ', language: 5, bodyParams: 'x' }, NOM], [{ templateName: 5, language: 'fr' }, NOM],
      [{ language: 'fr', bodyParams: [] }, NOM], ['bienvenue', NOM], [null, NOM], [[], NOM], [SANS_CORPS, NOM],
      [{ templateName: 'promo' }, LANGUE], [{ templateName: 'promo', language: ' ', bodyParams: 5 }, LANGUE], [{ templateName: 'promo', language: null }, LANGUE],
      [{ templateName: 'promo', language: 'fr', bodyParams: 'Marie' }, VARIABLES], [{ templateName: 'promo', language: 'fr', bodyParams: null }, VARIABLES],
      [{ templateName: 'promo', language: 'fr', bodyParams: ['Marie', 5] }, VARIABLES], [{ templateName: 'promo', language: 'fr', bodyParams: [null] }, VARIABLES],
      [{ templateName: 'promo', language: 'fr', bodyParams: { 0: 'Marie' } }, VARIABLES],
    ];
    for (const [corps, phrase] of cas) {
      expect(await appel(server, 'POST', `${CONV}/send-template`, corps), nom(corps)).toEqual({ statut: 400, corps: { error: phrase } });
    }
    expect(releve.modeles).toEqual([]);
    await server.close();
  });

  it('le corps avant la conversation et l’affectation', async () => {
    const { server, releve } = inbox({ affecteA: 'u-autre' });
    expect(await appel(server, 'POST', 'inconnue/send-template', {})).toEqual({ statut: 400, corps: { error: 'templateName requis' } });
    expect(await appel(server, 'POST', 'inconnue/send-template', MODELE_SIMPLE)).toEqual({ statut: 404, corps: { error: 'conversation inconnue' } });
    expect(await appel(server, 'POST', `${CONV}/send-template`, { templateName: 'promo' }, agentTok)).toEqual({ statut: 400, corps: { error: 'language requis' } });
    expect(await appel(server, 'POST', `${CONV}/send-template`, MODELE_SIMPLE, agentTok)).toEqual(AFFECTEE_A_UN_AUTRE);
    expect(releve.modeles).toEqual([]);
    await server.close();
  });
});

describe('le lancement d’un scénario répond comme avant', () => {
  it('la console : l’identifiant du scénario choisi, passé tel quel ; une clé inconnue ignorée', async () => {
    const { server, releve } = inbox();
    expect(await appel(server, 'POST', `${CONV}/workflow`, { workflowId: WF })).toEqual({ statut: 200, corps: { ok: true } });
    expect(await appel(server, 'POST', `${CONV}/workflow`, { workflowId: ` ${WF} `, inconnue: 1 })).toEqual({ statut: 200, corps: { ok: true } });
    expect(await appel(server, 'POST', `${CONV}/workflow`, { workflowId: 'inconnu' })).toEqual({ statut: 404, corps: { error: 'scénario inconnu' } });
    expect(await appel(server, 'POST', `${CONV}/workflow`, { workflowId: 'vide' })).toEqual({ statut: 422, corps: { error: 'ce scénario est vide' } });
    expect(releve.scenarios).toEqual([WF, ` ${WF} `, 'inconnu', 'vide']);
    await server.close();
  });

  it('🔴 un identifiant absent, vide, blanc ou d’une autre forme est refusé, avant la conversation et l’affectation', async () => {
    const { server, releve } = inbox({ affecteA: 'u-autre' });
    const REQUIS = { statut: 400, corps: { error: 'workflowId requis' } };
    for (const corps of [{}, { workflowId: '' }, { workflowId: '  ' }, { workflowId: 5 }, { workflowId: null }, { workflowId: [WF] }, WF, null, [], SANS_CORPS]) {
      expect(await appel(server, 'POST', `${CONV}/workflow`, corps, agentTok), nom(corps)).toEqual(REQUIS);
    }
    expect(await appel(server, 'POST', 'inconnue/workflow', { scenario: WF })).toEqual(REQUIS);
    expect(await appel(server, 'POST', `${CONV}/workflow`, { workflowId: WF }, agentTok)).toEqual(AFFECTEE_A_UN_AUTRE);
    expect(releve.scenarios).toEqual([]);
    await server.close();
  });
});

describe('la transcription répond comme avant', () => {
  const URL_VOCAL = `${CONV}/messages/${MSG}/transcrire`;

  it('la console : sans corps, elle transcrit sans traduire ; avec la langue de lecture, elle traduit', async () => {
    const { server, releve } = inbox();
    expect(await appel(server, 'POST', URL_VOCAL, SANS_CORPS)).toEqual({ statut: 200, corps: vocal(null) });
    expect(await appel(server, 'POST', URL_VOCAL, { traduire: 'fr' })).toEqual({ statut: 200, corps: vocal('fr') });
    expect(await appel(server, 'POST', URL_VOCAL, { traduire: 'en' })).toEqual({ statut: 200, corps: vocal('en') });
    expect(await appel(server, 'POST', URL_VOCAL, { traduire: 'de' })).toEqual({ statut: 200, corps: vocal('de') });
    expect(releve.transcriptions).toEqual([null, 'fr', 'en', 'de']);
    await server.close();
  });

  it('🔴 rien n’est refusé : une autre langue, une autre forme ou un corps qui n’est pas un objet transcrivent sans traduire', async () => {
    const { server, releve } = inbox();
    const corpus = [{}, { traduire: 'nl' }, { traduire: 'FR' }, { traduire: null }, { traduire: 5 }, { traduire: ['fr'] }, 'fr', null, [], { inconnue: 1 }];
    for (const corps of corpus) expect(await appel(server, 'POST', URL_VOCAL, corps), nom(corps)).toEqual({ statut: 200, corps: vocal(null) });
    expect(releve.transcriptions).toEqual(corpus.map(() => null));
    await server.close();
  });
});

// ----- (3) Chaque schéma dit ce que sa route accepte, et rend ce qu'elle en lit. -----

/** Le corps tel que la route le lit : un objet, sinon un objet vide. */
const commeLaRoute = (corps: unknown): unknown => (typeof corps === 'object' && corps !== null && !Array.isArray(corps) ? corps : {});

describe('🔴 chaque schéma accepte exactement les corps que sa route accepte, et rend ce qu’elle en lit', () => {
  it('route par route, le verdict du schéma seul', () => {
    type Schema = { safeParse(v: unknown): { success: boolean } };
    const cas: Array<[string, Schema, Array<[unknown, boolean]>]> = [
      ['assignee', corpsAffectation, [
        [{ assignee: 'u2' }, true], [{ assignee: null }, true], [{ assignee: ' u2 ' }, true],
        [{}, false], [{ assignee: '' }, false], [{ assignee: ' ' }, false], [{ assignee: 5 }, false], ['u2', false],
      ]],
      ['reply', corpsReponse, [
        [{ text: 'Merci' }, true], [{ text: ' ', redactionOrigine: 'x' }, false], [{ text: '' }, false], [{}, false],
        [{ text: 'Hi', redactionOrigine: null }, true], [{ text: 'Hi', redactionOrigine: ' x ' }, true], [{ text: 'Hi', redactionOrigine: ' ' }, false],
        [{ text: 'Hi', redactionOrigine: 'o'.repeat(TEXTE_MAX_CARACTERES) }, true], [{ text: 'Hi', redactionOrigine: ` ${'o'.repeat(TEXTE_MAX_CARACTERES)}` }, false],
        [{ text: 'Hi', redactionOrigine: '😀'.repeat(TEXTE_MAX_CARACTERES / 2) }, true], [{ text: 'Hi', redactionOrigine: `${'😀'.repeat(TEXTE_MAX_CARACTERES / 2)}x` }, false],
      ]],
      ['send-template', corpsEnvoiModele, [
        [MODELE_SIMPLE, true], [MODELE_IMAGE, true], [{ templateName: 'promo', language: 'fr' }, true],
        [{ templateName: 'promo', language: 'fr', headerMediaUrl: 5, headerFormat: 'TEXT', templateCategory: 5 }, true],
        [{ templateName: ' ', language: 'fr' }, false], [{ templateName: 'promo', language: '' }, false],
        [{ templateName: 'promo', language: 'fr', bodyParams: [5] }, false], [{ templateName: 'promo', language: 'fr', bodyParams: null }, false],
      ]],
      ['workflow', corpsLancementScenario, [[{ workflowId: WF }, true], [{ workflowId: ' x ' }, true], [{ workflowId: ' ' }, false], [{}, false]]],
      // La transcription ne refuse aucun corps : une valeur qui n'est pas une langue de lecture compte pour absente.
      ['transcrire', corpsTranscription, [[{}, true], [{ traduire: 'fr' }, true], [{ traduire: 'nl' }, true], [{ traduire: 5 }, true], ['fr', true]]],
    ];
    for (const [route, schema, corpus] of cas) {
      for (const [corps, accepte] of corpus) expect(schema.safeParse(commeLaRoute(corps)).success, `${route} ${nom(corps).slice(0, 80)}`).toBe(accepte);
    }
  });

  it('ce qu’il rend : les textes qui partent tels quels, la rédaction d’origine sans ses blancs, les tolérances ramenées à rien', () => {
    expect(corpsAffectation.safeParse({ assignee: ' u2 ' }).data).toEqual({ assignee: ' u2 ' });
    expect(corpsReponse.safeParse({ text: ' Hi ', redactionOrigine: ' Bonjour ' }).data).toEqual({ text: ' Hi ', redactionOrigine: 'Bonjour' });
    expect(corpsLancementScenario.safeParse({ workflowId: ' x ' }).data).toEqual({ workflowId: ' x ' });
    expect(corpsEnvoiModele.safeParse({
      templateName: ' promo ', language: 'fr', headerMediaUrl: ' https://x ', headerFormat: 'DOCUMENT', templateCategory: 'Utility',
    }).data).toEqual({ templateName: ' promo ', language: 'fr', headerMediaUrl: ' https://x ', headerFormat: 'DOCUMENT', templateCategory: 'utility' });
    expect(corpsEnvoiModele.safeParse({ templateName: 'promo', language: 'fr', headerMediaUrl: ' ', headerFormat: 'image', templateCategory: 'authentication' }).data)
      .toEqual({ templateName: 'promo', language: 'fr' });
    // La langue d'une transcription : exactement les langues de lecture de la console (`estLangueConsole`), le reste à rien.
    for (const v of ['fr', 'en', 'es', 'FR', '', null, 5]) {
      expect(corpsTranscription.safeParse({ traduire: v }).data?.traduire, String(v)).toBe(estLangueConsole(v) ? v : undefined);
    }
  });

  it('🔴 le schéma JSON que la parité compare à l’outil dit les bornes que la route applique', () => {
    const json = (s: z.ZodType) => aplatir(z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }));
    expect(json(corpsAffectation).get('assignee')).toMatchObject({ types: new Set(['string', 'null']), minLength: 1 });
    expect(json(corpsReponse).get('text')).toMatchObject({ minLength: 1 });
    expect(json(corpsReponse).get('redactionOrigine')).toMatchObject({ minLength: 1, maxLength: TEXTE_MAX_CARACTERES });
    expect(json(corpsEnvoiModele).get('templateName')).toMatchObject({ minLength: 1 });
    expect(json(corpsEnvoiModele).get('language')).toMatchObject({ minLength: 1 });
    expect(json(corpsEnvoiModele).get('bodyParams[]')?.types).toEqual(new Set(['string']));
    expect(json(corpsLancementScenario).get('workflowId')).toMatchObject({ minLength: 1 });
    expect(json(corpsTranscription).get('traduire')?.enum).toEqual(['fr', 'en', 'es', 'pt', 'de', 'it', 'tr']);
  });
});
