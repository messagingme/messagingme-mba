import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import { signSession } from '../src/auth/token';
import type { UserAuthStore, EmailIdentity } from '../src/auth/store';
import type { WorkflowRouteDeps } from '../src/http/workflows';
import type { WorkflowGraph } from '../src/workflow/graph';
import type { WorkflowRow } from '../src/workflow/store.pg';
import { WORKFLOW_NODE_TYPES } from '../web/lib/partage/blocs';
import { aucunePubliciteUtilise } from './pubs-fixtures';
import { scenariosDepInerte, scenariosInertes } from './routes-inertes';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { corpsCreationScenario, corpsModificationScenario, GRAPHE_INVALIDE } from '../src/http/corps-scenario';
import { CHAMPS } from './parite/champs';
import { aplatir } from './parite/schemas';
import { parseGraph, MAX_NODES } from '../src/workflow/graph';
import { nonEmpty } from '../src/http/scope';

/**
 * LES DEUX SAUVEGARDES DU BUILDER, QUI LISAIENT LEUR CORPS SANS SCHÉMA (CSM, B10, livraison 8c-5, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`, livraison 8) : `POST /workflows` et `PATCH /workflows/:id`.
 *
 * 🔴 CE QUE CE FICHIER TIENT. La console envoie un `PATCH` à chaque enregistrement du Builder : un corps légitime refusé
 * couperait l'édition de tout scénario, et un graphe lu autrement changerait ce qui s'exécute à la publication. La parité des
 * champs (`tests/parite/champs.ts`) compare à l'outil MCP le schéma qu'une route APPLIQUE : il faut donc (1) que chaque route
 * lise son corps par ce schéma exporté, champ par champ et à sa place, jamais par une lecture à côté, (2) que ce schéma ne
 * change rien à ce que la route répond ni à ce qu'elle enregistre (le nom, le graphe à l'octet, l'ordre des lectures) : ces
 * tests-là passent aussi sur le code d'avant la livraison, et (3) qu'il dise ce que la route accepte, confronté valeur par
 * valeur à la règle qui jugeait chaque champ (`nonEmpty`, `parseGraph`).
 */

/** Les codes de bloc que la route minte, rendus déterministes : le rang de l'appel, remis à zéro avant chaque requête. */
const codes = vi.hoisted(() => ({ rang: 0 }));
vi.mock('../src/ids/code', async (original) => {
  const vrai = await original<typeof import('../src/ids/code')>();
  return { ...vrai, makeCode: (type: string, client: string) => `${type}_${client}_${String((codes.rang += 1)).padStart(26, '0')}` };
});

const SECRET = 'test-secret';
let adminTok = '';
beforeAll(async () => {
  adminTok = await signSession({ userId: 'u1', tenantId: 't1', role: 'admin' }, SECRET);
});
afterEach(() => { vi.restoreAllMocks(); });
const noUsers: UserAuthStore = { findIdentity: async (): Promise<EmailIdentity | null> => null };

const INVALIDE = 'graphe invalide (nodes/edges, types, arêtes orphelines)';
const VIDE: WorkflowGraph = { nodes: [], edges: [] };
/** Un code de bloc déjà posé par l'espace `k7m2p3` (un ULID de 26 caractères), et celui que la route minte (`makeCode`). */
const CODE = (n: number): string => `nod_k7m2p3_01JDZ8M4K9QW2E5R7T3Y6V0${String(n).padStart(3, '0')}`;
const MINTE = (n: number): string => `nod_k7m2p3_${String(n).padStart(26, '0')}`;
/** Le graphe tel que la route l'enregistre : le bloc `id` reçoit le code `code`. */
const code = (g: WorkflowGraph, id: string, c: string): WorkflowGraph => ({
  nodes: g.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, code: c } } : n)), edges: g.edges,
});

/**
 * Le graphe que le Builder enregistre (`fromRF`, `web/lib/workflow-canevas.ts`) : chaque bloc `{ id, type, position, data }`,
 * ses positions arrondies, chaque flèche `{ id, source, target, sourceHandle? }`, la sortie libre sans poignée. Un bloc de
 * chaque famille d'aujourd'hui, déjà codés, et le dernier ajouté, sans code.
 */
const BUILDER: WorkflowGraph = {
  nodes: [
    { id: 'n1', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'bienvenue', language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }, { type: 'URL', text: 'Voir' }], variables: [{ position: 1, source: { type: 'attribute', key: 'name' } }], code: CODE(1) } },
    { id: 'n2', type: 'question', position: { x: 320, y: -80 }, data: { body: 'Votre ville ?', champReponse: 'ville', rows: [{ title: 'Paris' }, { title: 'Lyon' }], buttonLabel: 'Choisir', timeoutValue: 2, timeoutUnit: 'days', code: CODE(2) } },
    { id: 'n3', type: 'condition', position: { x: 640, y: -80 }, data: { match: 'all', clauses: [{ kind: 'field', key: 'ville', op: 'eq', value: 'Lyon' }], code: CODE(3) } },
    { id: 'n4', type: 'action', position: { x: 960, y: -160 }, data: { actionKind: 'add_tag', tag: 'lyonnais', suite: [{ actionKind: 'set_field', fieldKey: 'ville', value: 'Lyon' }], code: CODE(4) } },
    { id: 'n5', type: 'wait', position: { x: 960, y: 0 }, data: { waitMode: 'delai', delay: 1, unit: 'days', code: CODE(5) } },
    { id: 'n6', type: 'quick_message', position: { x: 320, y: 120 }, data: { body: 'Merci !', quickReplies: ['Super'], imageUrl: '', code: CODE(6) } },
    { id: 'n7', type: 'email', position: { x: 1280, y: 0 }, data: { emailAccountId: 'boite-1', templateId: 'mail-1', to: [{ kind: 'field', field: 'email' }], code: CODE(7) } },
    { id: 'n8', type: 'http', position: { x: 1600, y: 0 }, data: { requestId: 'appel-1', requeteLabel: 'Chercher la commande', champCible: 'commande', code: CODE(8) } },
    { id: 'n9', type: 'extraire', position: { x: 1920, y: 0 }, data: { champSource: 'commande', lignes: [{ chemin: 'order.status', champ: 'statut', prendre: 'valeur' }], code: CODE(9) } },
    { id: 'n10', type: 'js', position: { x: 2240, y: 0 }, data: { js: 'return valeur.toUpperCase();', champSource: 'statut', champCible: 'statut_maj', code: CODE(10) } },
    { id: 'n11', type: 'agent', position: { x: 2560, y: 0 }, data: { agentId: '66666666-6666-4666-8666-666666666666', agentLabel: 'Conseiller', sorties: [{ code: 'rdv', label: 'Rendez-vous pris' }], code: CODE(11) } },
    { id: 'n12', type: 'flow', position: { x: 640, y: 160 }, data: { flowId: '1234567890', flowName: 'Rendez-vous', body: 'Réservez votre créneau', cta: 'Ouvrir', code: CODE(12) } },
    { id: 'n13', type: 'inbox', position: { x: 2880, y: -160 }, data: { code: CODE(13) } },
    { id: 'n14', type: 'aller_a', position: { x: 960, y: 160 }, data: { cible: CODE(2), code: CODE(14) } },
    { id: 'node_1764663000000', type: 'vers_mba', position: { x: 2880, y: 160 }, data: {} },
  ],
  edges: [
    { id: 'e1', source: 'n1', target: 'n2', sourceHandle: 'btn:0' },
    { id: 'e2', source: 'n1', target: 'n6', sourceHandle: 'clic:btn:1' },
    { id: 'e3', source: 'n2', target: 'n3', sourceHandle: 'row:1' },
    { id: 'e4', source: 'n2', target: 'n13', sourceHandle: 'timeout' },
    { id: 'e5', source: 'n3', target: 'n4', sourceHandle: 'true' },
    { id: 'e6', source: 'n3', target: 'n5', sourceHandle: 'false' },
    { id: 'e7', source: 'n5', target: 'n7' },
    { id: 'e8', source: 'n7', target: 'n8' },
    { id: 'e9', source: 'n8', target: 'n9' },
    { id: 'e10', source: 'n9', target: 'n10' },
    { id: 'e11', source: 'n10', target: 'n11' },
    { id: 'e12', source: 'n11', target: 'n13', sourceHandle: 'humain' },
    { id: 'e13', source: 'n11', target: 'node_1764663000000', sourceHandle: 'sortie:rdv' },
    { id: 'e14', source: 'n6', target: 'n12' },
    { id: 'e15', source: 'n12', target: 'n14', sourceHandle: 'rempli' },
  ],
};
const BUILDER_ENREGISTRE = code(BUILDER, 'node_1764663000000', MINTE(1));

/** Un scénario d'avant, que le Builder doit pouvoir réenregistrer : les blocs que la palette ne crée plus. */
const ANCIEN: WorkflowGraph = {
  nodes: [
    { id: 'a1', type: 'rcs_message', position: { x: 0, y: 0 }, data: { text: 'Bonjour', code: CODE(21) } },
    { id: 'a2', type: 'tag', position: { x: 300, y: 0 }, data: { tag: 'ancien', code: CODE(22) } },
    { id: 'a3', type: 'field', position: { x: 600, y: 0 }, data: { fieldKey: 'source', value: 'rcs', code: CODE(23) } },
    { id: 'a4', type: 'mba_handoff', position: { x: 900, y: 0 }, data: { code: CODE(24) } },
    { id: 'a5', type: 'mba_disable', position: { x: 1200, y: 0 }, data: { code: CODE(25) } },
  ],
  edges: [
    { id: 'b1', source: 'a1', target: 'a2', sourceHandle: 'sent' },
    { id: 'b2', source: 'a2', target: 'a3' },
    { id: 'b3', source: 'a3', target: 'a4' },
    { id: 'b4', source: 'a4', target: 'a5' },
  ],
};

/** Le premier bloc d'une automation, marqué par le serveur (`verrouille`), et la suite qu'on lui ajoute dans le Builder. */
const DEPART = { id: 'depart', type: 'template' as const, position: { x: 0, y: 0 }, data: { verrouille: true, templateName: 'commande_payee', language: 'fr', code: CODE(31) } };
const MERCI = { id: 'merci', type: 'quick_message' as const, position: { x: 320, y: 0 }, data: { body: 'Merci pour votre commande !' } };
const SUITE: WorkflowGraph = { nodes: [DEPART, MERCI], edges: [{ id: 'e1', source: 'depart', target: 'merci' }] };
const PERDU: WorkflowGraph = { nodes: [MERCI], edges: [] };

const W_GENERAL = '11111111-1111-4111-8111-111111111111';
const W_SHOPIFY = '22222222-2222-4222-8222-222222222222';
const W_HUBSPOT = '33333333-3333-4333-8333-333333333333';
const W_HUBSPOT_LIBRE = '44444444-4444-4444-8444-444444444444';
const W_INCONNU = '55555555-5555-4555-8555-555555555555';
const ligne = (id: string, rayon: WorkflowRow['rayon'], graph: WorkflowGraph): WorkflowRow => ({
  id, tenantId: 't1', name: 'Scénario', rayon, graph, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
});
const LIGNES: Record<string, WorkflowRow> = {
  [W_GENERAL]: ligne(W_GENERAL, 'general', ANCIEN),
  [W_SHOPIFY]: ligne(W_SHOPIFY, 'shopify', { nodes: [DEPART], edges: [] }),
  [W_HUBSPOT]: ligne(W_HUBSPOT, 'hubspot', { nodes: [{ ...DEPART, data: { ...DEPART.data, templateName: 'devis_envoye' } }], edges: [] }),
  // Un scénario HubSpot lancé par un workflow : aucun bloc marqué, il s'enregistre librement (lot 6b).
  [W_HUBSPOT_LIBRE]: ligne(W_HUBSPOT_LIBRE, 'hubspot', { nodes: [{ ...DEPART, data: { templateName: 'devis' } }], edges: [] }),
};

/** Le module des scénarios, avec des faux qui relèvent, dans l'ordre, chaque lecture et chaque écriture. */
function montage() {
  const appels: string[] = [];
  const deps: WorkflowRouteDeps = {
    ...scenariosInertes,
    scenarios: {
      ...scenariosDepInerte,
      insert: async (_t, name, graph, rayon) => { appels.push(`insert ${rayon} ${JSON.stringify(name)} ${JSON.stringify(graph)}`); return { id: 'wNew' }; },
      list: async () => [],
      listResume: async () => [],
      getById: async (id) => { appels.push(`getById ${id}`); return LIGNES[id] ?? null; },
      update: async (id, _t, patch) => { appels.push(`update ${id} ${JSON.stringify(patch)}`); return { trouve: id in LIGNES, brouillon: true }; },
      remove: async () => false,
    },
    tenantCode: async () => { appels.push('tenantCode'); return 'k7m2p3'; },
    publicites: { publicitesQuiUtilisent: aucunePubliciteUtilise },
    declareTags: async (_t, tags) => { appels.push(`declareTags ${JSON.stringify(tags)}`); },
  };
  return { server: buildServer({ queue: new FakeQueue(), auth: { users: noUsers, secret: SECRET }, workflows: deps }), appels };
}

/**
 * Un appel de l'admin de t1, comme la console le fait (`web/lib/http.ts` pose toujours le type JSON) : le corps part tel
 * quel en JSON, une chaîne, un tableau ou `null` compris, ou pas de corps du tout. Les codes mintés repartent de 1.
 */
async function appel(server: FastifyInstance, methode: 'POST' | 'PATCH', chemin: string, corps?: unknown) {
  codes.rang = 0;
  const res = await server.inject({
    method: methode,
    url: `/tenants/t1${chemin}`,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
    ...(corps === undefined ? {} : { payload: JSON.stringify(corps) }),
  });
  return { statut: res.statusCode, corps: res.json<Record<string, unknown>>() };
}

/** Une position dont la forme nombre lève (`Number` ne trouve ni `valueOf` ni `toString` à appeler) : `parseGraph` lève. */
const QUI_LEVE = { valueOf: 1, toString: 1 };
const GRAPHE_QUI_LEVE = { nodes: [{ id: 'n1', type: 'template', position: { x: QUI_LEVE, y: 0 }, data: {} }], edges: [] };
const PANNE = { statut: 500, corps: { error: 'Internal Server Error' } };

// ----- (1) Chaque route lit son corps par le schéma exporté que la parité compare. -----

describe('🔴 chaque route lit son corps par le schéma que la parité des champs compare à l’outil', () => {
  it('la parité déclare, pour les deux routes, le schéma même que la route applique ; le graphe est une seule règle', () => {
    expect((CHAMPS['POST /workflows'] as { schema?: unknown } | undefined)?.schema).toBe(corpsCreationScenario);
    expect((CHAMPS['PATCH /workflows/:id'] as { schema?: unknown } | undefined)?.schema).toBe(corpsModificationScenario);
    expect(corpsCreationScenario.shape.graph).toBe(corpsModificationScenario.shape.graph);
    // Un champ, un schéma : deux champs qui partageraient une instance se liraient l'un pour l'autre sous l'espion.
    for (const s of [corpsCreationScenario, corpsModificationScenario]) expect(new Set(Object.values(s.shape)).size).toBe(Object.keys(s.shape).length);
  });

  /*
   * L'espion ne fait pas que compter : il fait rendre au schéma d'un champ une AUTRE valeur que celle du corps, et ce qui
   * s'enregistre doit la suivre (une route qui appellerait le schéma puis lirait le corps à côté resterait sinon verte) ; il
   * le fait aussi refuser un corps que la règle d'avant acceptait, et la route doit refuser avec sa phrase.
   */
  type Espionnable = { safeParse: (v: unknown) => unknown };
  const AUTRE: WorkflowGraph = { nodes: [{ id: 'autre', type: 'inbox', position: { x: 5, y: 6 }, data: { code: CODE(40) } }], edges: [] };
  const AUTRE_JSON = JSON.stringify(AUTRE);
  const refuse = { success: false, error: new z.ZodError([]) };

  it('la création : le nom et le graphe s’enregistrent tels que leur schéma les rend, et son refus est celui de la route', async () => {
    const { server, appels } = montage();
    const envoye = { name: 'Relance panier', graph: BUILDER, en_trop: 1 };
    const nom = vi.spyOn(corpsCreationScenario.shape.name as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: 'Autre nom' });
    expect(await appel(server, 'POST', '/workflows', envoye)).toEqual({ statut: 201, corps: { id: 'wNew', name: 'Autre nom', graph: BUILDER_ENREGISTRE } });
    expect(nom).toHaveBeenCalledWith('Relance panier');
    expect(appels.find((a) => a.startsWith('insert'))).toContain('"Autre nom"');
    nom.mockRestore();

    appels.length = 0;
    const graphe = vi.spyOn(corpsCreationScenario.shape.graph as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: AUTRE });
    expect(await appel(server, 'POST', '/workflows', envoye)).toEqual({ statut: 201, corps: { id: 'wNew', name: 'Relance panier', graph: AUTRE } });
    expect(graphe).toHaveBeenCalledWith(BUILDER);
    expect(appels).toEqual(['tenantCode', `insert general "Relance panier" ${AUTRE_JSON}`, 'declareTags []']);
    graphe.mockRestore();

    appels.length = 0;
    vi.spyOn(corpsCreationScenario.shape.name as Espionnable, 'safeParse').mockReturnValueOnce(refuse);
    expect(await appel(server, 'POST', '/workflows', envoye)).toEqual({ statut: 400, corps: { error: 'name requis' } });
    vi.spyOn(corpsCreationScenario.shape.graph as Espionnable, 'safeParse').mockReturnValueOnce(refuse);
    expect(await appel(server, 'POST', '/workflows', envoye)).toEqual({ statut: 400, corps: { error: INVALIDE } });
    expect(appels).toEqual([]);
    await server.close();
  });

  it('la modification : le nom et le graphe s’enregistrent tels que leur schéma les rend, et son refus est celui de la route', async () => {
    const { server, appels } = montage();
    const envoye = { name: 'Nouveau nom', graph: BUILDER, en_trop: 1 };
    const nom = vi.spyOn(corpsModificationScenario.shape.name as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: 'Autre nom' });
    expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, envoye))
      .toEqual({ statut: 200, corps: { id: W_GENERAL, name: 'Autre nom', graph: BUILDER_ENREGISTRE, brouillon: true } });
    expect(nom).toHaveBeenCalledWith('Nouveau nom');
    nom.mockRestore();

    appels.length = 0;
    const graphe = vi.spyOn(corpsModificationScenario.shape.graph as Espionnable, 'safeParse').mockReturnValueOnce({ success: true, data: AUTRE });
    expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, envoye))
      .toEqual({ statut: 200, corps: { id: W_GENERAL, name: 'Nouveau nom', graph: AUTRE, brouillon: true } });
    expect(graphe).toHaveBeenCalledWith(BUILDER);
    expect(appels).toEqual(['tenantCode', `getById ${W_GENERAL}`, `update ${W_GENERAL} {"name":"Nouveau nom","graph":${AUTRE_JSON}}`, 'declareTags []']);
    graphe.mockRestore();

    appels.length = 0;
    vi.spyOn(corpsModificationScenario.shape.name as Espionnable, 'safeParse').mockReturnValueOnce(refuse);
    expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, envoye)).toEqual({ statut: 400, corps: { error: 'name vide' } });
    vi.spyOn(corpsModificationScenario.shape.graph as Espionnable, 'safeParse').mockReturnValueOnce(refuse);
    expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, envoye)).toEqual({ statut: 400, corps: { error: INVALIDE } });
    expect(appels).toEqual([]);
    await server.close();
  });

  /*
   * Ce que l'espion ne voit pas : un champ lu À CÔTÉ du schéma (`corps.graph` testé pour sa présence, une clé de plus), que la
   * parité ignorerait. Sur le texte du code des deux handlers : le corps brut ne paraît qu'une fois (`objetOuNull(req.body)`),
   * et l'objet qu'il donne ne se lit que par le safeParse de son champ, le nom puis le graphe ; toute autre lecture (une
   * clé, une conversion, une déstructuration, un étalement, un autre nom) en ajoute une mention, refusée.
   */
  it('dans ces deux handlers, le corps brut ne se lit que par le safeParse de son champ, le nom avant le graphe', () => {
    const source = readFileSync(new URL('../src/http/workflows.ts', import.meta.url), 'utf8');
    const routes: Array<[string, string]> = [
      ["app.post('/tenants/:tenantId/workflows', opts,", 'corpsCreationScenario'],
      ["app.patch('/tenants/:tenantId/workflows/:id', opts,", 'corpsModificationScenario'],
    ];
    for (const [route, schema] of routes) {
      const debut = source.indexOf(route);
      expect(debut, route).toBeGreaterThan(-1);
      // Le handler finit à la première accolade fermante de son indentation ; son code seul (un commentaire peut citer une lecture).
      const handler = source.slice(debut, source.indexOf('\n  });', debut)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(handler.split('req.body').length - 1, route).toBe(1);
      expect(handler, route).toContain('const corps = objetOuNull(req.body) ?? {};');
      const lectures = [...handler.matchAll(/(\w+)\.shape\.(\w+)\.safeParse\(corps\.(\w+)\)/g)].map((m) => m.slice(1).join(' '));
      expect(lectures, route).toEqual([`${schema} name name`, `${schema} graph graph`]);
      expect(handler.match(/\bcorps\b/g)?.length, route).toBe(1 + lectures.length);
    }
  });
});

// ----- (2) Rien ne change dans ce que la route répond, ni dans ce qu'elle enregistre. -----

describe('la création répond et enregistre comme avant', () => {
  it('les corps réels de la console : un nom seul (la liste du Builder, la création depuis une campagne)', async () => {
    const { server, appels } = montage();
    expect(await appel(server, 'POST', '/workflows', { name: 'Relance panier' })).toEqual({ statut: 201, corps: { id: 'wNew', name: 'Relance panier', graph: VIDE } });
    expect(appels).toEqual(['tenantCode', `insert general "Relance panier" ${JSON.stringify(VIDE)}`, 'declareTags []']);
    await server.close();
  });

  it('avec un graphe (`createWorkflow` le permet) : codé, ses étiquettes déclarées, un ancien scénario compris ; le nom rendu sans ses blancs', async () => {
    const { server, appels } = montage();
    expect(await appel(server, 'POST', '/workflows', { name: '  Relance panier  ', graph: BUILDER }))
      .toEqual({ statut: 201, corps: { id: 'wNew', name: 'Relance panier', graph: BUILDER_ENREGISTRE } });
    expect(appels).toEqual(['tenantCode', `insert general "Relance panier" ${JSON.stringify(BUILDER_ENREGISTRE)}`, 'declareTags ["lyonnais"]']);
    appels.length = 0;
    expect(await appel(server, 'POST', '/workflows', { name: 'Ancien', graph: ANCIEN })).toEqual({ statut: 201, corps: { id: 'wNew', name: 'Ancien', graph: ANCIEN } });
    expect(appels).toEqual(['tenantCode', `insert general "Ancien" ${JSON.stringify(ANCIEN)}`, 'declareTags ["ancien"]']);
    // Chaque type de bloc a son graphe réel ici.
    expect(new Set([...BUILDER.nodes, ...ANCIEN.nodes].map((n) => n.type)), 'type de bloc ajouté : donnez-lui un bloc dans BUILDER')
      .toEqual(new Set(WORKFLOW_NODE_TYPES));
    await server.close();
  });

  it('les tolérances : un corps qui n’est pas un objet, une clé inconnue, un graphe dont les clés inconnues sont retirées', async () => {
    const { server, appels } = montage();
    for (const corps of ['texte', [], null, 5, true, undefined]) {
      expect(await appel(server, 'POST', '/workflows', corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: 'name requis' } });
    }
    expect(appels).toEqual([]);
    // Une clé inconnue est ignorée : ni le rayon, ni un identifiant, ni un code ne passent par le corps.
    expect(await appel(server, 'POST', '/workflows', { name: 'X', rayon: 'shopify', id: W_SHOPIFY, code: 'scn_k7m2p3_x', draftGraph: BUILDER }))
      .toEqual({ statut: 201, corps: { id: 'wNew', name: 'X', graph: VIDE } });
    // Le graphe propre de `parseGraph` : les clés du canevas retirées, une poignée vide ôtée, une position lue comme nombre,
    // un `data` qui n'est pas un objet vide, un code d'un autre espace refait.
    const brut = {
      nodes: [
        { id: 'n1', type: 'template', position: { x: '12', y: ' 7 ' }, data: { templateName: 'promo', code: 'nod_autre_01JDZ8M4K9QW2E5R7T3Y6V0001' }, selected: true, width: 240, dragging: false },
        { id: 'n2', type: 'quick_message', position: { x: 1.5, y: true }, data: ['pas', 'un objet'], measured: { width: 1 } },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2', sourceHandle: '', type: 'wf', markerEnd: { type: 'arrowclosed' }, animated: true }],
      viewport: { x: 0, y: 0, zoom: 1 },
    };
    const propre: WorkflowGraph = {
      nodes: [
        { id: 'n1', type: 'template', position: { x: 12, y: 7 }, data: { templateName: 'promo', code: MINTE(1) } },
        { id: 'n2', type: 'quick_message', position: { x: 1.5, y: 1 }, data: { code: MINTE(2) } },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
    };
    expect(await appel(server, 'POST', '/workflows', { name: 'Propre', graph: brut })).toEqual({ statut: 201, corps: { id: 'wNew', name: 'Propre', graph: propre } });
    await server.close();
  });

  it('🔴 chaque refus garde son statut, sa phrase et son ordre : le nom avant le graphe, et un graphe qui lève ne lève qu’à sa place', async () => {
    const { server, appels } = montage();
    const cas: Array<[unknown, { statut: number; corps: unknown }]> = [
      [{}, { statut: 400, corps: { error: 'name requis' } }],
      [{ name: '', graph: null }, { statut: 400, corps: { error: 'name requis' } }],
      [{ name: '   ', graph: BUILDER }, { statut: 400, corps: { error: 'name requis' } }],
      [{ name: null }, { statut: 400, corps: { error: 'name requis' } }],
      [{ name: 5 }, { statut: 400, corps: { error: 'name requis' } }],
      [{ name: ['Relance'] }, { statut: 400, corps: { error: 'name requis' } }],
      // 🔴 Le graphe ne se lit qu'après le nom : un graphe qui lève, sous un nom refusé, rend le refus du nom.
      [{ name: ' ', graph: GRAPHE_QUI_LEVE }, { statut: 400, corps: { error: 'name requis' } }],
      [{ name: 'X', graph: GRAPHE_QUI_LEVE }, PANNE],
      [{ name: 'X', graph: null }, { statut: 400, corps: { error: INVALIDE } }],
      [{ name: 'X', graph: [] }, { statut: 400, corps: { error: INVALIDE } }],
      [{ name: 'X', graph: 'graphe' }, { statut: 400, corps: { error: INVALIDE } }],
      [{ name: 'X', graph: {} }, { statut: 400, corps: { error: INVALIDE } }],
      [{ name: 'X', graph: { nodes: [] } }, { statut: 400, corps: { error: INVALIDE } }],
      [{ name: 'X', graph: { ...BUILDER, nodes: [...BUILDER.nodes, { ...BUILDER.nodes[0]! }] } }, { statut: 400, corps: { error: INVALIDE } }],
      [{ name: 'X', graph: { ...BUILDER, edges: [...BUILDER.edges, { id: 'e99', source: 'n1', target: 'absent' }] } }, { statut: 400, corps: { error: INVALIDE } }],
      [{ name: 'X', graph: { nodes: [{ ...MERCI, type: 'inconnu' }], edges: [] } }, { statut: 400, corps: { error: INVALIDE } }],
      [{ name: 'X', graph: { nodes: [{ ...MERCI, position: { x: 'a', y: 0 } }], edges: [] } }, { statut: 400, corps: { error: INVALIDE } }],
    ];
    for (const [corps, attendu] of cas) {
      expect(await appel(server, 'POST', '/workflows', corps), JSON.stringify(corps)).toEqual(attendu);
    }
    expect(appels).toEqual([]);
    await server.close();
  });
});

describe('la modification répond et enregistre comme avant', () => {
  it('les corps réels du Builder : un scénario de chaque rayon, le premier bloc verrouillé de Shopify et de HubSpot gardé', async () => {
    const { server, appels } = montage();
    // Le rayon général : le Builder ouvert, un bloc ajouté, enregistré.
    expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, { graph: BUILDER }))
      .toEqual({ statut: 200, corps: { id: W_GENERAL, graph: BUILDER_ENREGISTRE, brouillon: true } });
    expect(appels).toEqual(['tenantCode', `getById ${W_GENERAL}`, `update ${W_GENERAL} {"graph":${JSON.stringify(BUILDER_ENREGISTRE)}}`, 'declareTags ["lyonnais"]']);
    // Shopify et HubSpot : la suite ajoutée au premier bloc marqué, qui garde sa marque et son code.
    const suite = code(SUITE, 'merci', MINTE(1));
    for (const [id, depart] of [[W_SHOPIFY, DEPART], [W_HUBSPOT, LIGNES[W_HUBSPOT]!.graph.nodes[0]!]] as const) {
      appels.length = 0;
      const corps = { graph: { nodes: [depart, MERCI], edges: SUITE.edges } };
      expect(await appel(server, 'PATCH', `/workflows/${id}`, corps), id)
        .toEqual({ statut: 200, corps: { id, graph: { nodes: [depart, suite.nodes[1]], edges: SUITE.edges }, brouillon: true } });
      expect(appels, id).toEqual(['tenantCode', `getById ${id}`, `update ${id} ${JSON.stringify({ graph: { nodes: [depart, suite.nodes[1]], edges: SUITE.edges } })}`, 'declareTags []']);
    }
    // 🔴 Perdre le premier bloc : refusé en 422, rien n'est écrit.
    for (const id of [W_SHOPIFY, W_HUBSPOT]) {
      appels.length = 0;
      expect(await appel(server, 'PATCH', `/workflows/${id}`, { graph: PERDU }), id).toEqual({
        statut: 422,
        corps: { error: 'Enregistrement refusé : le premier bloc d’une automation (le template qui l’ouvre) ne se supprime pas et ne se déplace pas.', code: 'premier_bloc_verrouille' },
      });
      expect(appels, id).toEqual(['tenantCode', `getById ${id}`]);
    }
    // Un scénario HubSpot lancé par un workflow s'enregistre librement, mais un corps n'y pose pas de marque.
    appels.length = 0;
    expect(await appel(server, 'PATCH', `/workflows/${W_HUBSPOT_LIBRE}`, { graph: PERDU })).toMatchObject({ statut: 200 });
    expect(await appel(server, 'PATCH', `/workflows/${W_HUBSPOT_LIBRE}`, { graph: SUITE })).toEqual({
      statut: 422, corps: { error: 'Enregistrement refusé : la marque du premier bloc d’une automation ne se pose que par le serveur.', code: 'premier_bloc_verrouille' },
    });
    await server.close();
  });

  it('les corps réels des renommages : la liste du Builder, le nom d’un scénario HubSpot ; aucun graphe n’est jugé', async () => {
    const { server, appels } = montage();
    expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, { name: 'Relance des paniers' }))
      .toEqual({ statut: 200, corps: { id: W_GENERAL, name: 'Relance des paniers', brouillon: true } });
    expect(await appel(server, 'PATCH', `/workflows/${W_HUBSPOT}`, { name: '  Relance devis ' }))
      .toEqual({ statut: 200, corps: { id: W_HUBSPOT, name: 'Relance devis', brouillon: true } });
    expect(appels).toEqual([`update ${W_GENERAL} {"name":"Relance des paniers"}`, `update ${W_HUBSPOT} {"name":"Relance devis"}`]);
    // Le nom et le graphe ensemble : le nom d'abord, dans le corps enregistré comme dans la réponse.
    appels.length = 0;
    expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, { graph: ANCIEN, name: 'Ancien' }))
      .toEqual({ statut: 200, corps: { id: W_GENERAL, name: 'Ancien', graph: ANCIEN, brouillon: true } });
    expect(appels).toEqual(['tenantCode', `getById ${W_GENERAL}`, `update ${W_GENERAL} {"name":"Ancien","graph":${JSON.stringify(ANCIEN)}}`, 'declareTags ["ancien"]']);
    await server.close();
  });

  it('les tolérances : un corps qui n’est pas un objet, ou sans rien à modifier, une clé inconnue ignorée', async () => {
    const { server, appels } = montage();
    for (const corps of ['texte', [], null, 5, true, undefined, {}, { inconnue: 1, rayon: 'general', draftGraph: BUILDER }]) {
      expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, corps), JSON.stringify(corps)).toEqual({ statut: 400, corps: { error: 'rien à modifier (name/graph)' } });
    }
    expect(appels).toEqual([]);
    expect(await appel(server, 'PATCH', `/workflows/${W_GENERAL}`, { name: 'X', inconnue: 1 })).toEqual({ statut: 200, corps: { id: W_GENERAL, name: 'X', brouillon: true } });
    await server.close();
  });

  it('🔴 chaque refus garde son statut, sa phrase et son ordre : l’identifiant, le nom, le graphe, « rien à modifier », le scénario, le verrou', async () => {
    const { server, appels } = montage();
    const cas: Array<[string, unknown, { statut: number; corps: unknown }, string[]]> = [
      // L'identifiant avant le corps.
      ['pas-un-uuid', { name: '' }, { statut: 404, corps: { error: 'workflow inconnu' } }, []],
      ['pas-un-uuid', { graph: GRAPHE_QUI_LEVE }, { statut: 404, corps: { error: 'workflow inconnu' } }, []],
      // Le nom avant le graphe ; `null` n'est pas une absence.
      [W_GENERAL, { name: '', graph: null }, { statut: 400, corps: { error: 'name vide' } }, []],
      [W_GENERAL, { name: null }, { statut: 400, corps: { error: 'name vide' } }, []],
      [W_GENERAL, { name: '  ', graph: BUILDER }, { statut: 400, corps: { error: 'name vide' } }, []],
      [W_GENERAL, { name: 5 }, { statut: 400, corps: { error: 'name vide' } }, []],
      [W_GENERAL, { name: {} }, { statut: 400, corps: { error: 'name vide' } }, []],
      // 🔴 Un graphe qui lève ne lève qu'après le nom.
      [W_GENERAL, { name: null, graph: GRAPHE_QUI_LEVE }, { statut: 400, corps: { error: 'name vide' } }, []],
      [W_GENERAL, { graph: GRAPHE_QUI_LEVE }, PANNE, []],
      [W_GENERAL, { name: 'X', graph: null }, { statut: 400, corps: { error: INVALIDE } }, []],
      [W_GENERAL, { graph: { nodes: BUILDER.nodes } }, { statut: 400, corps: { error: INVALIDE } }, []],
      [W_GENERAL, { graph: { ...SUITE, edges: [{ id: 'e1', source: 'depart', target: 'depart', sourceHandle: 5 }, { id: 'e1', source: 'depart', target: 'merci' }] } }, { statut: 400, corps: { error: INVALIDE } }, []],
      // Un scénario inconnu : avec un graphe, la lecture du verrou le dit ; sans graphe, l'écriture.
      [W_INCONNU, { graph: BUILDER }, { statut: 404, corps: { error: 'workflow inconnu' } }, ['tenantCode', `getById ${W_INCONNU}`]],
      [W_INCONNU, { name: 'X' }, { statut: 404, corps: { error: 'workflow inconnu' } }, [`update ${W_INCONNU} {"name":"X"}`]],
      [W_INCONNU, {}, { statut: 400, corps: { error: 'rien à modifier (name/graph)' } }, []],
      // Le verrou, en dernier : un nom ou un graphe refusés passent avant lui.
      [W_SHOPIFY, { name: '', graph: PERDU }, { statut: 400, corps: { error: 'name vide' } }, []],
      [W_SHOPIFY, { name: 'X', graph: [] }, { statut: 400, corps: { error: INVALIDE } }, []],
      [W_SHOPIFY, { graph: { nodes: [DEPART, MERCI], edges: [{ id: 'e1', source: 'merci', target: 'depart' }] } }, {
        statut: 422, corps: { error: 'Enregistrement refusé : rien n’y mène : le premier bloc ouvre le scénario de l’automation.', code: 'premier_bloc_verrouille' },
      }, ['tenantCode', `getById ${W_SHOPIFY}`]],
    ];
    for (const [id, corps, attendu, lectures] of cas) {
      appels.length = 0;
      expect(await appel(server, 'PATCH', `/workflows/${id}`, corps), `${id} ${JSON.stringify(corps)}`).toEqual(attendu);
      expect(appels, `${id} ${JSON.stringify(corps)}`).toEqual(lectures);
    }
    await server.close();
  });
});

// ----- (3) Chaque schéma dit ce que sa route accepte : la parité ne compare à l'outil que ce que le schéma dit. -----

describe('🔴 chaque schéma accepte exactement ce que la règle de son champ acceptait', () => {
  // Le hasard, déterministe : un corpus de graphes valides, presque valides et invalides, de chaque type de bloc.
  let graine = 0x8c5;
  const alea = (): number => {
    graine = (graine + 0x6d2b79f5) | 0;
    let t = Math.imul(graine ^ (graine >>> 15), 1 | graine);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const choix = <T>(l: readonly T[]): T => l[Math.floor(alea() * l.length)]!;
  const entre = (a: number, b: number): number => a + Math.floor(alea() * (b - a + 1));
  const ABSENT = Symbol('absent');
  /** Un objet aux clés tirées : `ABSENT` retire la clé. */
  const objet = (cles: Record<string, () => unknown>): Record<string, unknown> => {
    const o: Record<string, unknown> = {};
    for (const [k, gen] of Object.entries(cles)) { const v = gen(); if (v !== ABSENT) o[k] = v; }
    return o;
  };
  const TYPES: unknown[] = [...WORKFLOW_NODE_TYPES, ...WORKFLOW_NODE_TYPES, 'TEMPLATE', 'template ', '', 'inconnu', 5, null, ABSENT];
  const NOMBRES: unknown[] = [0, -0, 320, -80, 1.5, 2 ** 53, '12', ' 7 ', '', '1e3', 'a', null, true, false, [], [3], [[]], {}, NaN, Infinity, ABSENT, QUI_LEVE, [QUI_LEVE]];
  const DONNEES: unknown[] = [
    {}, { code: CODE(1) }, { code: 'nod_autre_01JDZ8M4K9QW2E5R7T3Y6V0001' }, { verrouille: true, templateName: 'commande_payee' }, { body: 'x', quickReplies: ['a'] },
    [], ['x'], null, 'x', 5, ABSENT, { profond: { liste: [1, { a: null }] } },
  ];
  const POIGNEES: unknown[] = ['btn:0', 'row:1', 'timeout', 'true', 'false', 'sent', 'rempli', 'clic:btn:1', 'sortie:rdv', 'humain', '', null, 5, ABSENT];
  const noeud = (i: number): unknown => (alea() < 0.03 ? choix([null, 'x', 5, [], true]) : objet({
    id: () => (alea() < 0.9 ? `n${i}` : choix(['', 5, null, ABSENT, `n${i - 1}`])),
    type: () => (alea() < 0.92 ? choix(WORKFLOW_NODE_TYPES) : choix(TYPES)),
    position: () => (alea() < 0.85 ? { x: entre(-500, 3000), y: entre(-500, 500) }
      : alea() < 0.8 ? objet({ x: () => choix(NOMBRES), y: () => choix(NOMBRES) }) : choix([null, 'x', [1, 2], ABSENT, {}])),
    data: () => (alea() < 0.8 ? { n: i, ...(choix(DONNEES) as object) } : choix(DONNEES)),
    selected: () => (alea() < 0.1 ? true : ABSENT),
  }));
  const arete = (j: number, n: number): unknown => (alea() < 0.03 ? choix([null, 'x', 5]) : objet({
    id: () => (alea() < 0.92 ? `e${j}` : choix(['', 5, null, ABSENT, `e${j - 1}`])),
    source: () => (alea() < 0.92 ? `n${entre(0, Math.max(0, n - 1))}` : choix(['absent', 5, null, ABSENT])),
    target: () => (alea() < 0.92 ? `n${entre(0, Math.max(0, n - 1))}` : choix(['absent', 5, null, ABSENT])),
    sourceHandle: () => (alea() < 0.5 ? ABSENT : choix(POIGNEES)),
    type: () => (alea() < 0.1 ? 'wf' : ABSENT),
  }));
  const graphe = (): unknown => {
    if (alea() < 0.04) return choix([null, 'graphe', 5, [], true, {}, { nodes: [] }, { edges: [] }, { nodes: 'x', edges: [] }]);
    const n = alea() < 0.02 ? choix([MAX_NODES, MAX_NODES + 1]) : entre(0, 8);
    const m = alea() < 0.02 ? choix([400, 401]) : entre(0, n + 2);
    return { nodes: Array.from({ length: n }, (_, i) => noeud(i)), edges: Array.from({ length: m }, (_, j) => arete(j, n)), ...(alea() < 0.1 ? { viewport: { zoom: 1 } } : {}) };
  };
  const CORPUS = Array.from({ length: 6000 }, graphe);

  it('le nom : un texte que `nonEmpty` accepte, rendu sans ses blancs ; son absence n’est permise qu’à la modification', () => {
    const VALEURS: unknown[] = [
      undefined, null, true, false, 0, 1, NaN, '', ' ', '   ', '\t', '\n', String.fromCharCode(0xa0), String.fromCharCode(0xfeff),
      String.fromCharCode(0x2003), 'x', ' x ', '  Relance panier  ', 'Relance\tpanier', `${String.fromCharCode(0xa0)}Relance${String.fromCharCode(0xa0)}`,
      'é', 'x'.repeat(500), [], [''], ['x'], {}, { name: 'x' }, QUI_LEVE,
    ];
    const quoi = (v: unknown): string => JSON.stringify(v) ?? String(v);
    for (const v of VALEURS) {
      const creation = corpsCreationScenario.shape.name.safeParse(v);
      expect(creation.success, quoi(v)).toBe(nonEmpty(v));
      if (creation.success) expect(creation.data).toBe((v as string).trim());
      const modification = corpsModificationScenario.shape.name.safeParse(v);
      expect(modification.success, quoi(v)).toBe(v === undefined || nonEmpty(v));
      if (modification.success) expect(modification.data).toBe(v === undefined ? undefined : (v as string).trim());
    }
  });

  it('le graphe : le verdict de `parseGraph` et le graphe qu’il rend, à l’octet, sur 6 000 graphes de chaque type de bloc', () => {
    const g = corpsCreationScenario.shape.graph;
    const issues = { acceptes: 0, refuses: 0, leves: 0 };
    CORPUS.forEach((v, i) => {
      let attendu: WorkflowGraph | null;
      try {
        attendu = parseGraph(v);
      } catch (e) {
        issues.leves += 1;
        // Le schéma lève la même erreur, que la route laisse remonter comme avant (un 500).
        expect(() => g.safeParse(v), `#${i}`).toThrow((e as Error).message);
        return;
      }
      const r = g.safeParse(v);
      expect(r.success, `#${i}`).toBe(attendu !== null);
      if (attendu === null) {
        issues.refuses += 1;
        expect(r.error?.issues.map((x) => x.message), `#${i}`).toEqual([GRAPHE_INVALIDE]);
      } else {
        issues.acceptes += 1;
        expect(JSON.stringify(r.data), `#${i}`).toBe(JSON.stringify(attendu));
      }
    });
    // Absent, le graphe n'est pas lu : la route décide (vide à la création, inchangé à la modification).
    expect(g.safeParse(undefined)).toEqual({ success: true, data: undefined });
    // La garde de la garde : le corpus atteint les trois issues, chacune assez souvent pour dire quelque chose.
    expect(issues.acceptes).toBeGreaterThan(1000);
    expect(issues.refuses).toBeGreaterThan(1000);
    expect(issues.leves).toBeGreaterThan(20);
  });

  it('aucune clé inconnue n’est refusée ; le schéma JSON annonce la borne du nom, et rien du graphe que `parseGraph` juge', () => {
    const json = (s: z.ZodType) => aplatir(z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }));
    for (const s of [corpsCreationScenario, corpsModificationScenario]) {
      expect(s.safeParse({ name: 'x', inconnue: 1, rayon: 'shopify' }).success).toBe(true);
      expect(json(s).get('name')).toEqual({ types: new Set(['string']), minLength: 1 });
      expect(json(s).get('graph')).toEqual({ types: new Set() });
    }
  });
});
