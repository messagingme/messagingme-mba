import { describe, it, expect } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { creerScenario, lireScenario, lireScenarioEnLecture, type LectureDuScenario } from '../src/workflow/scenarios-api';
import { vueDuGraphe } from '../src/workflow/vue-du-graphe';
import type { WorkflowGraph, WorkflowNode, WorkflowNodeType } from '../src/workflow/graph';
import type { AttachesDuScenario, LigneApi } from '../src/workflow/store.pg';
import type { Lanceur } from '../web/lib/partage/fenetre-scenario';
import { WORKFLOW_NODE_TYPES } from '../web/lib/partage/blocs';
import { TENANT, depsScenarios, recette } from './aide/scenarios-api';

/**
 * LIRE TOUT SCÉNARIO DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 7g-6) : `get_scenario` rend en VUE de lecture ce
 * que la recette ne dit pas (ses blocs, leur contenu, leurs sorties et où elles mènent, en clés anglaises, une liste
 * blanche par type), au lieu de le refuser, et dit qu'une réécriture reste à l'éditeur ; et, pour tout scénario, ce qui le
 * lance, lu par les fonctions de la console. Le contrat de `/v1/scenarios` ne bouge pas : `lireScenario` refuse toujours.
 */
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;
const MOI = { userId: 'u1', autorisationId: 'aut-1' };
const C1 = '88888888-8888-4888-8888-888888888888';
const noeud = (id: string, type: WorkflowNodeType, data: Record<string, unknown> = {}): WorkflowNode => ({ id, type, position: { x: 0, y: 0 }, data });

/** Un scénario de la console qu'aucune recette ne dit : un « Aller à », l'envoi au MBA, deux branches qui se rejoignent. */
const CONSOLE: WorkflowGraph = {
  nodes: [
    noeud('n1', 'template', {
      code: 'nod_t1_01JD7Z8Y9X0W1V2Q3T4S5R6Q7P', name: 'Ouverture', templateName: 'relance', language: 'fr', secret: 'jamais-rendu',
      templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }, { type: 'URL', text: 'Voir le panier', url: 'https://boutique.fr/panier?jeton=abc' }],
      variables: [{ position: 1, source: { type: 'field', key: 'prenom' } }],
    }),
    noeud('n2', 'question', { body: 'Votre ville ?', rows: [{ title: 'Paris' }, { title: 'Lyon', description: 'Rhône' }], champReponse: 'ville' }),
    noeud('n3', 'condition', {
      familles: [{ code: 'f1', nom: 'Parisiens', groupe: { match: 'any', clauses: [{ kind: 'field', key: 'ville', op: 'equals', value: 'Paris', motDePasse: 'jamais-rendu' }, { kind: 'statut_conversation', op: 'is_not', value: 'en_attente' }] } }],
    }),
    noeud('n4', 'aller_a', { cible: 'nod_t1_01JD7Z8Y9X0W1V2U3T4S5R6Q7Q', cibleLibelle: 'Menu, Question 2' }),
    noeud('n5', 'vers_mba'),
    noeud('n6', 'agent', { agentId: 'a1', agentLabel: 'Léa', sorties: [{ code: 'rdv', label: 'Rendez-vous pris' }], regles: 'jamais-rendu' }),
    noeud('n7', 'email', { emailAccountId: 'b1', templateId: 'm1', to: [{ kind: 'literal', value: 'ventes@boutique.fr' }, { kind: 'field', field: 'email_pro' }], smtp: 'jamais-rendu' }),
    noeud('n8', 'http', { requestId: 'r1', requeteLabel: 'Chercher la commande', champCible: 'commande', jeton: 'jamais-rendu' }),
  ],
  edges: [
    { id: 'e1', source: 'n1', target: 'n2', sourceHandle: 'btn:0' },
    { id: 'e2', source: 'n1', target: 'n7', sourceHandle: 'clic:btn:1' },
    { id: 'e3', source: 'n2', target: 'n3', sourceHandle: 'row:1' },
    { id: 'e4', source: 'n3', target: 'n4', sourceHandle: 'famille:f1' },
    { id: 'e5', source: 'n3', target: 'n5', sourceHandle: 'false' },
    { id: 'e6', source: 'n6', target: 'n8', sourceHandle: 'sortie:rdv' },
    // Deux branches qui se rejoignent : la recette ne le dit pas.
    { id: 'e7', source: 'n7', target: 'n8' },
  ],
};

const ligneConsole = (graph: WorkflowGraph, draftGraph: WorkflowGraph | null = null): LigneApi => ({
  id: C1, tenantId: TENANT, name: 'Panier abandonné', code: 'scn_t1_c1', graph, draftGraph, publishedAt: 'x', createdAt: 'x', updatedAt: 'x',
  origine: 'console', rayon: 'general',
});

/** Ce que la console lit de ce qui lance un scénario : des faux qui comptent leurs appels, l'espace compris. */
function monter() {
  const s = depsScenarios();
  const appels: string[] = [];
  const lanceurs: Lanceur[] = [{ type: 'campagne', nom: 'Noël', declencheur: null, blocDeDepart: null }];
  const attaches: AttachesDuScenario = {
    parcoursEnCours: 2, outilsDAgent: [{ outil: 'lancer_relance', agent: 'Léa', meta: false }], lienDEssai: true,
    brouillons: { campagnes: ['Soldes de janvier'], publicites: ['Pub de Noël'] },
  };
  const editeurScenarios = {
    scenarios: {
      lanceursDuScenario: async (t: string, id: string) => { appels.push(`lanceurs ${t} ${id}`); return lanceurs; },
      utilisationsDuScenario: async (t: string, id: string) => { appels.push(`utilisations ${t} ${id}`); return ['la campagne « Noël »']; },
    },
  };
  const attachesDesScenarios = { attaches: async (t: string, id: string) => { appels.push(`attaches ${t} ${id}`); return attaches; } };
  const deps = { scenariosApi: s.d, editeurScenarios, attachesDesScenarios } as unknown as DepsMcp;
  return { ...s, deps, appels };
}

describe('get_scenario lit tout scénario (CSM, B10, livraison 7g-6)', () => {
  it('🔴 un scénario de la console que la recette ne dit pas : une vue en lecture au lieu du refus, et l’API refuse toujours', async () => {
    const { deps, d, store } = monter();
    store.lignes.set(C1, ligneConsole(CONSOLE));
    // Le contrat de `/v1/scenarios` ne bouge pas : son GET refuse ce scénario, avec la raison de la recette.
    const api = await lireScenario(d, TENANT, C1);
    expect(api).toMatchObject({ ok: false, code: 'scenario_not_describable' });
    if (api.ok) return;
    const lu = await outil('get_scenario').executer(deps, TENANT, { scenario: 'scn_t1_c1' }, null) as LectureDuScenario & { starts: unknown };
    expect(lu).toMatchObject({ id: C1, origine: 'console', publie: true, recette: null, empreinte: null, brouillon: null, draft_graph: null });
    // La raison est celle de la recette, et elle dit qu'une réécriture reste à la console.
    expect(lu.graph?.not_describable).toBe(api.message);
    expect(lu.graph?.not_describable).toContain('seule la console peut le modifier');
    expect(lu.graph?.entry).toBe('n1');
    expect(lu.graph?.blocks.map((b) => [b.id, b.type])).toEqual([
      ['n1', 'template'], ['n2', 'question'], ['n3', 'condition'], ['n4', 'aller_a'], ['n5', 'vers_mba'], ['n6', 'agent'], ['n7', 'email'], ['n8', 'http'],
    ]);
    const bloc = (id: string) => lu.graph!.blocks.find((b) => b.id === id)!;
    expect(bloc('n1')).toEqual({
      id: 'n1', code: 'nod_t1_01JD7Z8Y9X0W1V2Q3T4S5R6Q7P', type: 'template', name: 'Ouverture', summary: 'relance',
      content: {
        template: 'relance', language: 'fr', variables: [{ position: 1, field: 'prenom' }],
        buttons: [{ type: 'QUICK_REPLY', text: 'Oui' }, { type: 'URL', text: 'Voir le panier' }], cards: [], document: null, no_answer_after: null,
      },
      outputs: [{ output: 'btn:0', label: 'Oui', to: 'n2' }, { output: 'clic:btn:1', label: 'Voir le panier', to: 'n7' }],
    });
    expect(bloc('n2').outputs).toEqual([{ output: 'row:1', label: 'Lyon', to: 'n3' }]);
    expect(bloc('n2').content).toMatchObject({ text: 'Votre ville ?', field: 'ville', rows: [{ title: 'Paris', description: null }, { title: 'Lyon', description: 'Rhône' }] });
    expect(bloc('n3').outputs).toEqual([{ output: 'famille:f1', label: 'Parisiens', to: 'n4' }, { output: 'false', label: 'Sinon', to: 'n5' }]);
    expect(bloc('n3').content).toEqual({ families: [{ name: 'Parisiens', match: 'any', conditions: [{ kind: 'field', key: 'ville', op: 'equals', value: 'Paris' }, { kind: 'statut_conversation', op: 'is_not', value: 'en_attente' }] }] });
    expect(bloc('n4').content).toEqual({ target_code: 'nod_t1_01JD7Z8Y9X0W1V2U3T4S5R6Q7Q', target: 'Menu, Question 2' });
    expect(bloc('n6')).toMatchObject({ content: { agent_id: 'a1', agent: 'Léa', outputs: [{ code: 'rdv', label: 'Rendez-vous pris' }] }, outputs: [{ output: 'sortie:rdv', label: 'Rendez-vous pris', to: 'n8' }] });
    expect(bloc('n7')).toMatchObject({
      content: { account_id: 'b1', template_id: 'm1', to: [{ address: 'ventes@boutique.fr' }, { field: 'email_pro' }] },
      outputs: [{ output: 'next', label: null, to: 'n8' }],
    });
    expect(bloc('n8').content).toEqual({ call_id: 'r1', call: 'Chercher la commande', field: 'commande' });
    // 🔴 Une liste blanche par type : rien de ce que la vue ne connaît ne sort, ni un lien de bouton.
    const tout = JSON.stringify(lu);
    expect(tout).not.toContain('jamais-rendu');
    expect(tout).not.toContain('jeton=abc');
  });

  it('une recette qui se dit : rien ne change, ni la recette ni son empreinte, et aucune vue', async () => {
    const { deps, d } = monter();
    const cree = await creerScenario(d, TENANT, recette(), 'api');
    if (!cree.ok) throw new Error(cree.message);
    const lu = await outil('get_scenario').executer(deps, TENANT, { scenario: cree.valeur.id }, null) as LectureDuScenario;
    expect(lu).toMatchObject({ graph: null, draft_graph: null, empreinte: cree.valeur.empreinte, recette: cree.valeur.recette });
    const api = await lireScenario(d, TENANT, cree.valeur.id);
    if (!api.ok) throw new Error(api.message);
    // La lecture de Claude est celle de l'API, plus ses deux vues (vides) et ce qui le lance.
    const { graph: _g, draft_graph: _dg, starts: _s, ...reste } = lu as LectureDuScenario & { starts: unknown };
    expect(reste).toEqual(api.valeur);
  });

  it('un brouillon de la console que la recette ne dit pas : sa vue, à côté de la recette publiée', async () => {
    const { deps, d, store } = monter();
    const cree = await creerScenario(d, TENANT, recette(), 'api');
    if (!cree.ok) throw new Error(cree.message);
    const l = store.lignes.get(cree.valeur.id)!;
    store.lignes.set(l.id, { ...l, draftGraph: CONSOLE });
    const lu = await lireScenarioEnLecture(d, TENANT, l.id);
    if (!lu.ok) throw new Error(lu.message);
    expect(lu.valeur).toMatchObject({ recette: cree.valeur.recette, brouillon: null, brouillonNonDecrit: true, graph: null });
    expect(lu.valeur.draft_graph?.blocks).toHaveLength(8);
    expect(lu.valeur.draft_graph?.not_describable).toContain('ce scénario ne se décrit plus par une recette');
  });

  it('🔴 publié non dit, brouillon dit : l’écriture en brouillon rend ok, avec le brouillon écrit (relecture de la 7g-6)', async () => {
    const { deps, d, store } = monter();
    // Un brouillon que la recette dit : celui qu'une création en brouillon compile.
    const brouillon = await creerScenario(d, TENANT, recette(), 'mcp', { userId: 'u1', acces: null }, { brouillon: true });
    if (!brouillon.ok) throw new Error(brouillon.message);
    const dit = store.lignes.get(brouillon.valeur.id)!.draftGraph!;
    store.lignes.set(C1, ligneConsole(CONSOLE, dit));
    const lu = await outil('get_scenario').executer(deps, TENANT, { scenario: C1 }, null) as LectureDuScenario;
    expect(lu).toMatchObject({ recette: null, graph: { entry: 'n1' }, brouillonNonDecrit: false });
    const autre = { nom: 'Panier abandonné', entree: { message: { texte: 'Bonjour à tous' } } };
    const ecrit = await outil('update_scenario').executer(deps, TENANT, { scenario: C1, ...autre, empreinte: lu.brouillon!.empreinte, brouillon: true }, MOI) as LectureDuScenario;
    // L'écriture a eu lieu, et sa réponse le dit : le brouillon écrit, la version publiée toujours en vue.
    expect(ecrit.brouillon?.recette.entree).toEqual(autre.entree);
    expect(ecrit).toMatchObject({ id: C1, recette: null, empreinte: null, graph: { entry: 'n1' } });
    expect(store.lignes.get(C1)!.draftGraph).not.toEqual(dit);
    // Relue, la lecture rend l'empreinte que l'écriture a rendue : un nouvel essai ne tombe pas en `scenario_changed`.
    const relu = await outil('get_scenario').executer(deps, TENANT, { scenario: C1 }, null) as LectureDuScenario;
    expect(relu.brouillon?.empreinte).toBe(ecrit.brouillon?.empreinte);
  });

  it('🔴 ce qui le lance, lu par les fonctions de la console, dans l’espace du jeton', async () => {
    const { deps, store, appels } = monter();
    store.lignes.set(C1, ligneConsole(CONSOLE));
    const lu = await outil('get_scenario').executer(deps, TENANT, { scenario: C1 }, null) as { starts: unknown };
    expect(lu.starts).toEqual({
      // Les départs du Builder (`departsDuScenario`) : l'entrée, ouverte par un message du contact, et la campagne, fermée.
      windows: [{ block: null, window: 'open', by: null }, { block: null, window: 'closed', by: 'la campagne « Noël »' }],
      used_by: ['la campagne « Noël »'],
      agent_tools: [{ tool: 'lancer_relance', agent: 'Léa', meta_agent: false }],
      test_link: true,
      contacts_in_progress: 2,
      // Les brouillons qui le nomment et que la suppression viderait (relecture de la 7g-6, jaune 4).
      drafts: { campaigns: ['Soldes de janvier'], ads: ['Pub de Noël'] },
    });
    expect(appels.sort()).toEqual([`attaches ${TENANT} ${C1}`, `lanceurs ${TENANT} ${C1}`, `utilisations ${TENANT} ${C1}`]);
  });

  it('🔴 hors de la fonction des scénarios de l’offre, la lecture est refusée, comme celle de l’API', async () => {
    const { d, store } = monter();
    store.lignes.set(C1, ligneConsole(CONSOLE));
    const sans = { ...d, offres: { offreDe: async () => ({ droits: { fonctions: new Set() } }) as never } };
    expect(await lireScenarioEnLecture(sans, TENANT, C1)).toMatchObject({ ok: false, statut: 402 });
    expect(await lireScenario(sans, TENANT, C1)).toMatchObject({ ok: false, statut: 402 });
  });

  it('un scénario inconnu, ou d’un autre espace : introuvable, et rien n’est lu de ce qui le lance', async () => {
    const { deps, store, appels } = monter();
    store.lignes.set(C1, ligneConsole(CONSOLE));
    await expect(outil('get_scenario').executer(deps, 'autre-espace', { scenario: C1 }, null)).rejects.toMatchObject({ code: 'not_found' });
    await expect(outil('get_scenario').executer(deps, TENANT, { scenario: 'scn_t1_inconnu' }, null)).rejects.toMatchObject({ code: 'not_found' });
    expect(appels).toEqual([]);
  });

  it('la description dit la vue, la réécriture à l’éditeur et ce qui le lance', () => {
    const description = outil('get_scenario').description;
    for (const mot of ['ANY scenario', 'graph', 'draft_graph', 'not_describable', 'only the console editor rewrites it', 'starts', 'windows', 'used_by', 'agent_tools', 'test_link', 'contacts_in_progress']) {
      expect(description, mot).toContain(mot);
    }
  });
});

describe('la vue d’un graphe, bloc par bloc (B10, livraison 7g-6)', () => {
  it('chaque type par sa lecture, en clés anglaises', () => {
    const g: WorkflowGraph = {
      nodes: [
        noeud('w1', 'wait', { waitMode: 'delai', delay: 3, unit: 'days' }),
        noeud('w2', 'wait', { waitMode: 'date', waitDate: '2026-12-24T09:00' }),
        noeud('w3', 'wait', { waitMode: 'heures_ouvrees' }),
        noeud('a1', 'action', { actionKind: 'add_tag', tag: 'client', suite: [{ actionKind: 'set_field', fieldKey: 'vu', valueKind: 'now' }, { actionKind: 'remove_tag', tags: ['prospect'] }] }),
        noeud('x1', 'extraire', { champSource: 'reponse_api', lignes: [{ chemin: 'commande.total', mesure: 'nombre', champCible: 'total' }] }),
        noeud('j1', 'js', { js: 'return valeur * 2;', champSource: 'total', champCible: 'double' }),
        noeud('f1', 'flow', { flowId: '1234', flowName: 'Inscription', body: 'Remplissez', cta: 'Ouvrir', rangement: { email: 'email_pro' } }),
        noeud('i1', 'inbox', { assigneA: 'u-1' }),
        // Le groupe l'emporte sur le membre, comme dans le moteur (lot 3 des groupes).
        noeud('i2', 'inbox', { assigneA: 'u-1', groupeA: 'g-1', groupeNom: 'Support' }),
        noeud('r1', 'rcs_message', { text: 'Bonjour', suggestions: [{ text: 'Oui', postbackData: 'p' }] }),
        noeud('q1', 'quick_message', { body: 'Une question ?', quickReplies: ['Oui', 'Non'], lienActif: true, lienTexte: 'Voir', lienUrl: 'https://x.fr' }),
      ],
      edges: [{ id: 'e1', source: 'q1', target: 'w1', sourceHandle: 'btn:1' }],
    };
    const v = vueDuGraphe(g, 'raison');
    const contenu = Object.fromEntries(v.blocks.map((b) => [b.id, b.content]));
    expect(contenu).toEqual({
      w1: { mode: 'delay', delay: 3, unit: 'days' },
      w2: { mode: 'date', until: '2026-12-24T09:00' },
      w3: { mode: 'business_hours' },
      a1: { operations: [{ kind: 'add_tag', tag: 'client' }, { kind: 'set_field', field: 'vu', value_from: 'now' }, { kind: 'remove_tag', tags: ['prospect'] }] },
      x1: { source: 'reponse_api', lines: [{ path: 'commande.total', take: 'nombre', field: 'total' }] },
      j1: { code: 'return valeur * 2;', source: 'total', field: 'double' },
      f1: { form_id: '1234', form: 'Inscription', text: 'Remplissez', button: 'Ouvrir', answers_to_fields: { email: 'email_pro' } },
      i1: { assigned_to: 'u-1' },
      i2: { assigned_to: null, assigned_group: 'g-1' },
      r1: { text: 'Bonjour', image: null, suggestions: ['Oui'] },
      q1: { text: 'Une question ?', file: null, quick_replies: ['Oui', 'Non'], link: { text: 'Voir', url: 'https://x.fr' } },
    });
    expect(v.blocks.find((b) => b.id === 'q1')!.outputs).toEqual([{ output: 'btn:1', label: 'Non', to: 'w1' }]);
    expect(v.not_describable).toBe('raison');
  });

  it('🔴 une Fonction JS à l’ancien format ne rend pas son source comme code de bloc (relecture de la 7g-6)', () => {
    // Son source vivait dans `data.code` (`sourceDuBlocJs`) : seul un code `nod_` est le code d'un bloc.
    const v = vueDuGraphe({ nodes: [noeud('j0', 'js', { code: 'return valeur.trim();', champSource: 'nom', champCible: 'nom_propre' })], edges: [] }, 'raison');
    expect(v.blocks[0]).toMatchObject({ code: null, content: { code: 'return valeur.trim();', source: 'nom', field: 'nom_propre' } });
  });

  it('un carrousel : chaque sortie dit sa carte et le texte de son bouton, jamais un lien ni un média (relecture de la 7g-6)', () => {
    const v = vueDuGraphe({
      nodes: [
        noeud('k1', 'template', {
          templateName: 'catalogue', language: 'fr', templateButtons: [],
          templateCards: [
            { type: 'QUICK_REPLY', text: 'Je le veux', handle: 'card:0:btn:0', cardIndex: 0, mediaUrl: 'https://cdn.exemple/media-123.jpg', mediaId: 'media-123' },
            { type: 'URL', text: 'Voir', handle: 'card:0:btn:1', cardIndex: 0, url: 'https://boutique.fr/p/1' },
            { type: 'QUICK_REPLY', text: 'Celui-ci', handle: 'card:1:btn:0', cardIndex: 1 },
          ],
        }),
        noeud('a', 'inbox'), noeud('b', 'inbox'), noeud('c', 'inbox'), noeud('d', 'inbox'),
      ],
      edges: [
        { id: 'e1', source: 'k1', target: 'a', sourceHandle: 'card:0:btn:0' },
        { id: 'e2', source: 'k1', target: 'b', sourceHandle: 'clic:card:0:btn:1' },
        { id: 'e3', source: 'k1', target: 'c', sourceHandle: 'card:1:btn:0' },
        { id: 'e4', source: 'k1', target: 'd', sourceHandle: 'card:2:btn:0' },
      ],
    }, 'raison');
    const k1 = v.blocks.find((b) => b.id === 'k1')!;
    expect(k1.content).toMatchObject({
      buttons: [],
      cards: [{ card: 1, type: 'QUICK_REPLY', text: 'Je le veux' }, { card: 1, type: 'URL', text: 'Voir' }, { card: 2, type: 'QUICK_REPLY', text: 'Celui-ci' }],
    });
    expect(k1.outputs).toEqual([
      { output: 'card:0:btn:0', label: 'carte 1 : Je le veux', to: 'a' },
      { output: 'clic:card:0:btn:1', label: 'carte 1 : Voir', to: 'b' },
      { output: 'card:1:btn:0', label: 'carte 2 : Celui-ci', to: 'c' },
      // Une sortie dont la carte n'est plus décrite dans le bloc : son rang, sans texte inventé.
      { output: 'card:2:btn:0', label: 'carte 3, bouton 1', to: 'd' },
    ]);
    const tout = JSON.stringify(v);
    for (const interdit of ['https://cdn.exemple', 'media-123', 'https://boutique.fr']) expect(tout, interdit).not.toContain(interdit);
  });

  it('🔴 la liste blanche, type par type : aucune clé inconnue de `data` ni de ses sous-objets ne sort (relecture de la 7g-6)', () => {
    // 🔴 Un type de bloc ajouté à `WORKFLOW_NODE_TYPES` fait échouer ce test tant que ses données hostiles ne sont pas ici.
    expect(Object.keys(HOSTILES).sort()).toEqual([...WORKFLOW_NODE_TYPES].sort());
    const nodes = Object.entries(HOSTILES).flatMap(([type, variantes]) => variantes.map((data, i) => noeud(`${type}-${i}`, type as WorkflowNodeType, {
      secret: F(`${type}-${i}-data`), token: F(`${type}-${i}-token`), headers: { Authorization: F(`${type}-${i}-auth`) }, ...data,
    })));
    const edges = [
      { id: 'e1', source: 'template-0', target: 'quick_message-0', sourceHandle: 'btn:1', secret: F('arete') },
      { id: 'e2', source: 'template-0', target: 'email-0', sourceHandle: 'clic:btn:0', jeton: F('arete-clic') },
      { id: 'e3', source: 'template-1', target: 'inbox-0', sourceHandle: 'card:0:btn:0' },
      { id: 'e4', source: 'condition-0', target: 'aller_a-0', sourceHandle: 'famille:f1' },
      { id: 'e5', source: 'agent-0', target: 'http-0', sourceHandle: 'sortie:rdv' },
      { id: 'e6', source: 'question-0', target: 'js-0', sourceHandle: 'row:0' },
    ];
    const v = vueDuGraphe({ nodes, edges } as unknown as WorkflowGraph, 'raison');
    expect(JSON.stringify(v).match(/FUITE-[a-z0-9_-]+/g)).toBeNull();
    // Chaque type a bien rendu ses blocs : la boucle couvre vraiment tous les types.
    expect(new Set(v.blocks.map((b) => b.type))).toEqual(new Set(WORKFLOW_NODE_TYPES));
  });
});

/** Une clé que la vue ne connaît pas : elle ne doit jamais sortir. */
const F = (k: string) => `FUITE-${k}`;

/**
 * Pour chaque type de bloc, des données chargées de clés que la vue ne connaît pas, dans `data` et dans chaque sous-objet
 * qu'elle lit (boutons et leur lien, sources de variable, cartes, lignes, suggestions, clauses à valeur objet, sorties
 * d'agent, destinataires, opérations, extraction, rangement, membre affecté). Un `Record` sur le type : le compilateur
 * exige chaque type, et le test le vérifie aussi à l'exécution.
 */
const HOSTILES: Record<WorkflowNodeType, Array<Record<string, unknown>>> = {
  template: [
    {
      templateName: 'relance', language: 'fr', headerUrl: F('header'), mediaUrl: F('media'), timeoutValue: 2, timeoutUnit: 'hours',
      templateButtons: [{ type: 'URL', text: 'Voir', url: F('url-bouton'), example: [F('exemple')] }, { type: 'QUICK_REPLY', text: 'Oui', payload: F('payload') }],
      variables: [{ position: 1, source: { type: 'literal', value: 'v', cle: F('src-extra') } }, { position: 2, source: { type: 'attribute', key: 'phone', x: F('attr-extra') } }],
    },
    {
      templateName: 'catalogue', language: 'fr', templateButtons: [],
      templateCards: [
        { type: 'QUICK_REPLY', text: 'Je le veux', handle: 'card:0:btn:0', cardIndex: 0, mediaUrl: F('carte-media'), mediaId: F('carte-media-id'), url: F('carte-url') },
        { type: 'URL', text: 'Voir', handle: 'card:0:btn:1', cardIndex: 0, url: F('carte-lien'), example: [F('carte-exemple')] },
      ],
    },
  ],
  quick_message: [{ body: 'B', imageUrl: 'https://media/x.png', quickReplies: ['A', { texte: F('qr-objet') }], lienActif: false, lienUrl: F('lien-inactif'), lienTexte: F('lien-texte-inactif') }],
  question: [{
    body: 'Q', rows: [{ title: 'L1', description: 'd', id: F('row-id'), payload: F('row-payload') }], champReponse: 'ville', fichier: F('q-fichier'),
    attendreFichier: true, genresFichier: ['image', F('genre')],
  }],
  rcs_message: [{ text: 'R', imageUrl: 'https://img', suggestions: [{ text: 'S', url: F('rcs-url'), phone: F('rcs-tel'), postbackData: F('rcs-postback') }], agentId: F('rcs-agent') }],
  flow: [{ flowId: '1', flowName: 'Form', body: 'b', cta: 'c', rangement: { email: 'email_pro', 'bad key!': F('rangement') }, flowJson: F('flow-json') }],
  action: [{
    actionKind: 'set_field', fieldKey: 'k', value: 'v', apiKey: F('action-extra'),
    suite: [{ actionKind: 'add_tag', tag: 't', x: F('suite-extra') }, { actionKind: 'set_optin', preuve: F('optin-preuve') }, { actionKind: 'inconnu', y: F('inconnu') },
      { actionKind: 'clear_field', champs: [{ key: 'a', label: 'A', z: F('champ-vide') }] }, { actionKind: 'remove_tag', tags: ['x'], w: F('retrait') }],
  }],
  tag: [{ tag: 'vip', z: F('tag-extra') }],
  field: [{ fieldKey: 'k', value: 'v', fieldLabel: 'L', z: F('field-extra') }],
  wait: [{ waitMode: 'delai', delay: 2, unit: 'days', cron: F('wait') }, { waitMode: 'date', waitDate: '2026-12-24T09:00', fuseau: F('wait-fuseau') }],
  condition: [
    {
      familles: [{
        code: 'f1', nom: 'N', extra: F('famille'),
        groupe: {
          match: 'any', z: F('groupe'),
          clauses: [{ kind: 'field', key: 'k', op: 'eq', value: { objet: F('valeur-objet') }, motDePasse: F('clause') }, { kind: 'pays', op: 'is_one_of', values: ['FR', { x: F('values-objet') }] }],
        },
      }],
    },
    { match: 'all', clauses: [{ kind: 'tag', op: 'has', tag: 't', w: F('clause-ancienne') }] },
  ],
  agent: [{ agentId: 'a1', agentLabel: 'Léa', regles: F('regles'), sorties: [{ code: 'rdv', label: 'RDV', consigne: F('sortie-consigne') }] }],
  email: [{ emailAccountId: 'b', templateId: 'm', smtpPassword: F('smtp'), to: [{ kind: 'literal', value: 'a@b.fr', mdp: F('to-extra') }, { kind: 'field', field: 'email', z: F('to-field-extra') }] }],
  http: [{ requestId: 'r', requeteLabel: 'Appel', champCible: 'c', url: F('http-url'), method: 'POST', body: F('http-body') }],
  js: [{ js: 'return 1;', champSource: 's', champCible: 'c', cle: F('js-extra') }],
  extraire: [{ champSource: 's', lignes: [{ chemin: 'a.b', mesure: 'nombre', champCible: 'c', z: F('ligne-extra') }] }],
  aller_a: [{ cible: 'nod_x', cibleLibelle: 'Menu', z: F('aller-extra') }],
  inbox: [{ assigneA: 'u-1', assigneNom: F('assigne-nom-ou-email') }, { groupeA: 'g-1', groupeNom: F('groupe-nom') }],
  vers_mba: [{ z: F('vers-mba') }],
  mba_handoff: [{ z: F('mba-handoff') }],
  mba_disable: [{ z: F('mba-disable') }],
};
