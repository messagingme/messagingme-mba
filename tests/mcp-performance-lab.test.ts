import { describe, it, expect, vi } from 'vitest';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';
import { BLOCS_QUI_ENVOIENT, MAX_CONVERSATIONS_ANALYSEES, MAX_MESURES_TABLEAU } from '../src/mcp/outils-performance-lab';
import { NomDeTableauDejaPris, type MesureRetenue, type WorkflowReport } from '../src/workflow/reports.pg';
import type { WorkflowRow } from '../src/workflow/store.pg';
import type { AnalyzedConversationRow, AnalyzedConversationsFilter } from '../src/stats/conversation-stats.pg';
import type { DateRange } from '../src/stats/range';
import { LimiteOffreError } from '../src/offres/refus';
import { CATALOGUE_MCP } from '../web/lib/partage/catalogue-mcp';
import { WORKFLOW_NODE_TYPES } from '../web/lib/partage/blocs';
import {
  blocsDuScenario, estMesurable, groupesDuTableau, handlesClicsLienParBloc, handlesMesuresParBloc,
  type CompteurBrut, type Graph, type MesureDispo,
} from '../web/lib/mesures-scenario';

/**
 * LE PERFORMANCE LAB DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.12) : la liste des conversations analysées, les
 * compteurs d'un scénario et les tableaux de Mes tableaux, par les MÊMES lectures que la console et le MÊME magasin.
 * Le faux magasin des tableaux est une CLASSE dont les méthodes lisent `this`, comme le vrai : une méthode détachée
 * lèverait ici.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const AILLEURS = 'f0f0f0f0-0000-4000-8000-000000000000';
const PERSONNE = { userId: 'u1', autorisationId: 'aut-1' };
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const outil = (nom: string) => OUTILS.find((o) => o.nom === nom)!;

const SCN = uuid(1);
const SCN_DEUX = uuid(2);
const SCN_VIDE = uuid(3);
const SCN_AILLEURS = uuid(4);

/** Un scénario publié : un template (premier message), une question qui attend un fichier, un e-mail, une étiquette. */
const scenario = (id: string, tenantId: string, nodes: Array<{ id: string; type: string; data?: Record<string, unknown> }>): WorkflowRow => ({
  id, tenantId, name: `Scénario ${id.slice(-1)}`,
  graph: { nodes: nodes.map((n) => ({ ...n, position: { x: 0, y: 0 }, data: n.data ?? {} })), edges: [] },
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
} as unknown as WorkflowRow);

const SCENARIOS: WorkflowRow[] = [
  scenario(SCN, T, [
    { id: 'n1', type: 'template' }, { id: 'n2', type: 'question', data: { attendreFichier: true } },
    { id: 'n3', type: 'email' }, { id: 'n4', type: 'tag' }, { id: 'n5', type: 'quick_message' },
    { id: 'n6', type: 'question' },
  ]),
  scenario(SCN_DEUX, T, [{ id: 'm1', type: 'rcs_message' }]),
  scenario(SCN_VIDE, T, []),
  scenario(SCN_AILLEURS, AILLEURS, [{ id: 'n1', type: 'template' }]),
];

/** Le magasin des tableaux, comme `PgWorkflowReportStore` : par espace, le nom unique, un id inconnu rend null. */
class FauxTableaux {
  private suivant = 1;
  private horloge = 0;
  readonly lignes: Array<WorkflowReport & { tenantId: string }> = [];
  async list(tenantId: string): Promise<WorkflowReport[]> {
    return this.lignes.filter((l) => l.tenantId === tenantId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ tenantId: _t, ...r }) => r);
  }
  async save(tenantId: string, input: { id?: string; workflowId: string; name: string; mesures: MesureRetenue[] }): Promise<WorkflowReport | null> {
    if (this.lignes.some((l) => l.tenantId === tenantId && l.name === input.name && l.id !== input.id)) throw new NomDeTableauDejaPris();
    const maintenant = `2026-12-09T10:00:${String(this.horloge++).padStart(2, '0')}Z`;
    if (input.id) {
      const l = this.lignes.find((x) => x.tenantId === tenantId && x.id === input.id);
      if (!l) return null;
      Object.assign(l, { workflowId: input.workflowId, name: input.name, mesures: input.mesures, updatedAt: maintenant });
      const { tenantId: _t, ...r } = l;
      return r;
    }
    const l = { id: uuid(100 + this.suivant++), tenantId, workflowId: input.workflowId, name: input.name, mesures: input.mesures, updatedAt: maintenant };
    this.lignes.push(l);
    const { tenantId: _t, ...r } = l;
    return r;
  }
  async remove(tenantId: string, id: string): Promise<boolean> {
    const i = this.lignes.findIndex((l) => l.tenantId === tenantId && l.id === id);
    if (i < 0) return false;
    this.lignes.splice(i, 1);
    return true;
  }
}

/** Les compteurs de SCN, tels que `getWorkflowNodeCounts` les rend : un bloc retiré du graphe depuis, en tête. */
const COMPTEURS: CompteurBrut[] = [
  { nodeId: 'gone', kind: 'sent', handle: null, count: 2, contacts: 2 },
  { nodeId: 'n2', kind: 'reply_text', handle: 'fichier', count: 1, contacts: 1 },
  { nodeId: 'n1', kind: 'sent', handle: null, count: 10, contacts: 10 },
  { nodeId: 'n1', kind: 'reply_button', handle: 'btn:0', count: 4, contacts: 3 },
  { nodeId: 'n1', kind: 'url_click', handle: 'btn:1', count: 6, contacts: null },
];

const ligneAnalysee = (n: number): AnalyzedConversationRow => ({
  conversationId: uuid(500 + n), waId: `3361234567${n}`, profileName: `Client ${n}`, sentiment: 'negatif', intent: 'sav',
  topic: 'livraison', resolved: false, actionSuggestion: 'rappeler', confidence: 0.8, justification: 'colis en retard',
  handledBy: 'humain', exchangesCount: 4, analyzedAt: '2026-12-08T09:00:00Z', inboxHref: `/inbox?c=${uuid(500 + n)}`,
  summary: 'Le client attend son colis.', entities: { produit: 'chaise' }, origines: ['humain'],
});

function monter(opts: { lignes?: AnalyzedConversationRow[] } = {}) {
  const tableaux = new FauxTableaux();
  const lectures: Array<{ tenant: string; range: DateRange; filtres: AnalyzedConversationsFilter }> = [];
  const compteurs: Array<{ tenant: string; workflowId: string; range: DateRange }> = [];
  const deps = {
    tableaux,
    editeurScenarios: {
      scenarios: {
        getById: async (id: string, tenantId: string) => SCENARIOS.find((s) => s.id === id && s.tenantId === tenantId) ?? null,
      },
    },
    chiffres: {
      conversationStats: {
        listAnalyzed: async (tenant: string, range: DateRange, filtres: AnalyzedConversationsFilter) => {
          lectures.push({ tenant, range, filtres });
          return (opts.lignes ?? [ligneAnalysee(1)]).slice(0, filtres.limit);
        },
      },
      route: {
        getWorkflowNodeCounts: async (tenant: string, workflowId: string, range: DateRange) => {
          compteurs.push({ tenant, workflowId, range });
          return COMPTEURS;
        },
      },
    },
  } as unknown as DepsMcp;
  const appeler = (nom: string, args: Record<string, unknown>, tenant = T, personne: typeof PERSONNE | null = PERSONNE) =>
    outil(nom).executer(deps, tenant, args, personne) as Promise<Record<string, any>>;
  return { deps, tableaux, lectures, compteurs, appeler };
}

describe('list_analyzed_conversations', () => {
  it('lit la liste de la console avec ses filtres, 20 par défaut, et dit qu’une page pleine peut avoir une suite', async () => {
    const m = monter({ lignes: Array.from({ length: 30 }, (_, i) => ligneAnalysee(i)) });
    const r = await m.appeler('list_analyzed_conversations', {
      du: '2026-12-01', au: '2026-12-08', sentiment: 'negatif', intent: 'sav', action: 'rappeler', topic: '  Livraison  ',
    });
    expect(m.lectures).toEqual([{
      tenant: T, range: { from: '2026-12-01', to: '2026-12-08' },
      filtres: { sentiment: 'negatif', intent: 'sav', action: 'rappeler', topic: 'Livraison', limit: 20 },
    }]);
    expect(r.conversations).toHaveLength(20);
    expect(r.more_possible).toBe(true);
    expect(r.conversations[0]).toEqual({
      conversation_id: uuid(500), wa_id: '33612345670', name: 'Client 0', sentiment: 'negatif', intent: 'sav', topic: 'livraison',
      resolved: false, suggested_action: 'rappeler', confidence: 0.8, summary: 'Le client attend son colis.',
      justification: 'colis en retard', entities: { produit: 'chaise' }, handled_by: 'humain', replied_by: ['humain'],
      exchanges: 4, analyzed_at: '2026-12-08T09:00:00Z',
    });
  });

  it('une page qui n’est pas pleine ne promet pas de suite ; le plafond annoncé est appliqué', async () => {
    const m = monter({ lignes: [ligneAnalysee(1)] });
    const r = await m.appeler('list_analyzed_conversations', { limit: MAX_CONVERSATIONS_ANALYSEES });
    expect(m.lectures[0]!.filtres).toEqual({ limit: MAX_CONVERSATIONS_ANALYSEES });
    expect(r.more_possible).toBe(false);
    const schema = outil('list_analyzed_conversations').entree.properties as Record<string, { maximum?: number; maxLength?: number }>;
    expect(schema.limit!.maximum).toBe(MAX_CONVERSATIONS_ANALYSEES);
    expect(schema.topic!.maxLength).toBe(120);
  });

  it.each([
    [{ sentiment: 'furieux' }, /sentiment/],
    [{ intent: 'rien' }, /intent/],
    [{ action: 'bruler' }, /action/],
    [{ topic: '   ' }, /topic/],
    [{ topic: 'x'.repeat(121) }, /topic/],
    [{ limit: 0 }, /limit/],
    [{ limit: MAX_CONVERSATIONS_ANALYSEES + 1 }, /limit/],
    [{ limit: 2.5 }, /limit/],
    [{ du: '2026-12-08', au: '2026-12-01' }, /du|au/],
  ])('refuse %j sans rien lire', async (args, motif) => {
    const m = monter();
    await expect(m.appeler('list_analyzed_conversations', args)).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(motif) });
    expect(m.lectures).toEqual([]);
  });
});

describe('get_scenario_stats', () => {
  it('rend les compteurs rangés par bloc dans l’ordre du scénario publié, chacun avec sa clé ; un bloc retiré à la fin', async () => {
    const m = monter();
    const r = await m.appeler('get_scenario_stats', { scenario: SCN, du: '2026-12-01', au: '2026-12-08' });
    expect(m.compteurs).toEqual([{ tenant: T, workflowId: SCN, range: { from: '2026-12-01', to: '2026-12-08' } }]);
    expect(r.scenario).toEqual({ id: SCN, name: 'Scénario 1' });
    expect(r.blocks).toEqual([
      {
        block_id: 'n1', type: 'template', measures: [
          { key: 'n1|sent', kind: 'sent', choice: null, count: 10, people: 10 },
          { key: 'n1|reply_button|btn:0', kind: 'reply_button', choice: 'btn:0', count: 4, people: 3 },
          { key: 'n1|url_click|btn:1', kind: 'url_click', choice: 'btn:1', count: 6, people: null },
        ],
      },
      { block_id: 'n2', type: 'question', measures: [{ key: 'n2|reply_text|fichier', kind: 'reply_text', choice: 'fichier', count: 1, people: 1 }] },
      { block_id: 'gone', type: null, measures: [{ key: 'gone|sent', kind: 'sent', choice: null, count: 2, people: 2 }] },
    ]);
  });

  it('🔴 un scénario d’un autre espace est inconnu, et rien n’est compté', async () => {
    const m = monter();
    await expect(m.appeler('get_scenario_stats', { scenario: SCN_AILLEURS })).rejects.toMatchObject({ code: 'not_found' });
    await expect(m.appeler('get_scenario_stats', { scenario: 'scn_abc' })).rejects.toMatchObject({ code: 'invalid_args' });
    expect(m.compteurs).toEqual([]);
  });

  it('les clés rendues se gardent telles quelles dans un tableau', async () => {
    const m = monter();
    const r = await m.appeler('get_scenario_stats', { scenario: SCN });
    const cles = (r.blocks as Array<{ type: string | null; measures: Array<{ key: string }> }>)
      .filter((b) => b.type !== null).flatMap((b) => b.measures.map((x) => x.key));
    const t = await m.appeler('create_scenario_report', { scenario: SCN, name: 'Tout', measures: cles });
    expect(t.measures.map((x: { key: string }) => x.key)).toEqual(cles);
  });
});

describe('les tableaux de Mes tableaux', () => {
  it('crée un tableau par le magasin de la route : la sélection, jamais des chiffres, et l’écran Mes tableaux', async () => {
    const m = monter();
    const r = await m.appeler('create_scenario_report', {
      scenario: SCN, name: 'Relance', measures: ['n1|sent', ' n1|reply_button|btn:0 ', 'n1|sent', 'n2|reply_text|fichier', 'n5|reply_text|stop', 'n3|failed'],
    });
    expect(r).toMatchObject({ name: 'Relance', scenario_id: SCN });
    expect(r.measures).toEqual([
      { key: 'n1|sent', kind: 'sent', choice: null },
      { key: 'n1|reply_button|btn:0', kind: 'reply_button', choice: 'btn:0' },
      { key: 'n2|reply_text|fichier', kind: 'reply_text', choice: 'fichier' },
      { key: 'n5|reply_text|stop', kind: 'reply_text', choice: 'stop' },
      { key: 'n3|failed', kind: 'failed', choice: null },
    ]);
    // Ce que la console relit : la clé, la nature et le choix, cohérents ; le libellé ne fait pas autorité.
    expect(m.tableaux.lignes[0]!.mesures[1]).toEqual({ cle: 'n1|reply_button|btn:0', label: 'n1|reply_button|btn:0', kind: 'reply_button', handle: 'btn:0' });
    expect(outil('create_scenario_report').ecran!({}, r)).toBe('/dashboard/tableaux');
    expect((await m.appeler('list_scenario_reports', {})).reports).toEqual([r]);
    expect((await m.appeler('list_scenario_reports', {}, AILLEURS)).reports).toEqual([]);
  });

  it('🔴 l’écran Mes tableaux relit ce que l’outil enregistre : chaque mesure a sa barre, à son compteur, sous un libellé lisible', async () => {
    const m = monter();
    const cles = ['n1|sent', 'n1|reply_button|btn:0', 'n1|url_click|btn:1', 'n2|reply_text|fichier', 'n5|read', 'n5|reply_text|stop'];
    await m.appeler('create_scenario_report', { scenario: SCN, name: 'Relu', measures: cles });
    // Les fonctions de la console elles-mêmes (`web/lib/mesures-scenario.ts`), sur le graphe et les compteurs de l'écran.
    const graphe = SCENARIOS[0]!.graph as unknown as Graph;
    const blocs = blocsDuScenario(graphe, 'fr', handlesMesuresParBloc(COMPTEURS), handlesClicsLienParBloc(COMPTEURS));
    const groupes = groupesDuTableau(m.tableaux.lignes[0]!.mesures as MesureDispo[], COMPTEURS, blocs, 'fr');
    const barres = groupes.flatMap((g) => g.barres);
    expect(Object.fromEntries(barres.map((b) => [b.cle, b.count]))).toEqual({
      'n1|sent': 10, 'n1|reply_button|btn:0': 4, 'n1|url_click|btn:1': 6, 'n2|reply_text|fichier': 1, 'n5|read': 0, 'n5|reply_text|stop': 0,
    });
    // Le libellé est celui de la console, jamais la clé enregistrée à sa place.
    for (const b of barres) expect(b.label).not.toBe(b.cle);
  });

  it('accepte chaque forme de choix que le moteur enregistre', async () => {
    const m = monter();
    const r = await m.appeler('create_scenario_report', {
      scenario: SCN, name: 'Formes',
      measures: ['n1|reply_button|card:0:btn:1', 'n2|reply_button|row:2', 'n5|reply_button|rempli', 'n1|url_click|card:1:btn:0'],
    });
    expect(r.measures.map((x: { choice: string }) => x.choice)).toEqual(['card:0:btn:1', 'row:2', 'rempli', 'card:1:btn:0']);
    const rcs = await m.appeler('create_scenario_report', { scenario: SCN_DEUX, name: 'RCS', measures: ['m1|url_click|lien:0'] });
    expect(rcs.measures).toEqual([{ key: 'm1|url_click|lien:0', kind: 'url_click', choice: 'lien:0' }]);
  });

  it.each([
    ['n1', /forme/],
    ['n1|sent|x|y', /forme/],
    ['n 1|sent', /bloc mal formé/],
    ['n1|clicked', /nature inconnue/],
    ['zz|sent', /version publiée/],
    ['n4|sent', /n’envoie rien/],
    ['n3|read', /e-mail/],
    ['n1|reply_button', /reply_button demande son choix/],
    ['n1|reply_button|bouton oui', /reply_button demande son choix/],
    ['n1|reply_button|lien:0', /reply_button demande son choix/],
    ['n1|url_click', /url_click demande son lien/],
    ['n1|url_click|row:0', /url_click demande son lien/],
    ['n1|url_click|rempli', /url_click demande son lien/],
    ['n1|url_click|' + 'x'.repeat(200), /200 caractères/],
    ['n1|sent|btn:0', /ne prend pas de choix/],
    ['n1|reply_text|oui', /ne prend que/],
    ['n1|reply_text|fichier', /question qui attend un fichier/],
    ['n6|reply_text|fichier', /question qui attend un fichier/],
  ])('🔴 refuse la mesure %s sans rien écrire', async (cle, motif) => {
    const m = monter();
    await expect(m.appeler('create_scenario_report', { scenario: SCN, name: 'X', measures: [cle] }))
      .rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(motif) });
    expect(m.tableaux.lignes).toEqual([]);
  });

  it('refuse un scénario sans version publiée, une liste vide ou trop longue, un nom vide ou trop long', async () => {
    const m = monter();
    await expect(m.appeler('create_scenario_report', { scenario: SCN_VIDE, name: 'X', measures: ['n1|sent'] })).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/pas de version publiée/) });
    await expect(m.appeler('create_scenario_report', { scenario: SCN, name: 'X', measures: [] })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(m.appeler('create_scenario_report', { scenario: SCN, name: 'X', measures: Array.from({ length: MAX_MESURES_TABLEAU + 1 }, () => 'n1|sent') })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(m.appeler('create_scenario_report', { scenario: SCN, name: '  ', measures: ['n1|sent'] })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(m.appeler('create_scenario_report', { scenario: SCN, name: 'x'.repeat(121), measures: ['n1|sent'] })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(m.appeler('create_scenario_report', { scenario: SCN_AILLEURS, name: 'X', measures: ['n1|sent'] })).rejects.toMatchObject({ code: 'not_found' });
    expect(m.tableaux.lignes).toEqual([]);
    const schema = outil('create_scenario_report').entree.properties as Record<string, { maxItems?: number; maxLength?: number }>;
    expect(schema.measures!.maxItems).toBe(MAX_MESURES_TABLEAU);
    expect(schema.name!.maxLength).toBe(120);
  });

  it('un nom déjà pris est un conflit dit ; les écritures exigent une personne', async () => {
    const m = monter();
    await m.appeler('create_scenario_report', { scenario: SCN, name: 'Relance', measures: ['n1|sent'] });
    await expect(m.appeler('create_scenario_report', { scenario: SCN_DEUX, name: 'Relance', measures: ['m1|sent'] })).rejects.toMatchObject({ code: 'conflict' });
    await expect(m.appeler('create_scenario_report', { scenario: SCN, name: 'Autre', measures: ['n1|sent'] }, T, null)).rejects.toMatchObject({ code: 'forbidden' });
    for (const nom of ['create_scenario_report', 'update_scenario_report', 'delete_scenario_report']) {
      expect(CATALOGUE_MCP[nom as keyof typeof CATALOGUE_MCP]).toEqual({ scope: 'mcp:write', exigePersonne: true });
    }
  });

  it('🔴 la limite de l’offre (4 en Business) est un refus dit, avec le lien de l’offre', async () => {
    const m = monter();
    vi.spyOn(m.tableaux, 'save').mockRejectedValueOnce(new LimiteOffreError(T, 'tableaux', 4, { offre: 'business' }));
    await expect(m.appeler('create_scenario_report', { scenario: SCN, name: 'Cinquième', measures: ['n1|sent'] })).rejects.toMatchObject({
      code: 'plan_limit', message: expect.stringMatching(/4 tableaux enregistrés/), precisions: { cause: 'plan_limit_reached', action: expect.stringMatching(/\/offre$/) },
    });
    expect(outil('create_scenario_report').description).toContain('A Business workspace keeps 4 reports at most');
  });

  it('renomme sans toucher aux mesures, remplace les mesures, change de scénario avec ses mesures', async () => {
    const m = monter();
    const cree = await m.appeler('create_scenario_report', { scenario: SCN, name: 'Relance', measures: ['n1|sent', 'n1|read'] });
    const renomme = await m.appeler('update_scenario_report', { report: 'Relance', name: 'Relance panier' });
    expect(renomme).toMatchObject({ id: cree.id, name: 'Relance panier', scenario_id: SCN, measures: cree.measures });
    const remplace = await m.appeler('update_scenario_report', { report: cree.id, measures: ['n1|delivered'] });
    expect(remplace.measures).toEqual([{ key: 'n1|delivered', kind: 'delivered', choice: null }]);
    const deplace = await m.appeler('update_scenario_report', { report: cree.id, scenario: SCN_DEUX, measures: ['m1|read'] });
    expect(deplace).toMatchObject({ scenario_id: SCN_DEUX, name: 'Relance panier', measures: [{ key: 'm1|read', kind: 'read', choice: null }] });
    expect(m.tableaux.lignes).toHaveLength(1);
  });

  it('🔴 refuse un autre scénario sans ses mesures, une demande vide, un tableau inconnu ou d’un autre espace', async () => {
    const m = monter();
    const cree = await m.appeler('create_scenario_report', { scenario: SCN, name: 'Relance', measures: ['n1|sent'] });
    await expect(m.appeler('update_scenario_report', { report: cree.id, scenario: SCN_DEUX })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(m.appeler('update_scenario_report', { report: cree.id })).rejects.toMatchObject({ code: 'invalid_args' });
    await expect(m.appeler('update_scenario_report', { report: 'Inconnu', name: 'Y' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(m.appeler('update_scenario_report', { report: cree.id, name: 'Y' }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    // Des mesures qui désignent un bloc de l'AUTRE scénario : vérifiées contre celui du tableau, refusées.
    await expect(m.appeler('update_scenario_report', { report: cree.id, measures: ['m1|sent'] })).rejects.toMatchObject({ code: 'invalid_args' });
    expect(m.tableaux.lignes[0]).toMatchObject({ name: 'Relance', workflowId: SCN, mesures: [{ cle: 'n1|sent', label: 'n1|sent', kind: 'sent', handle: null }] });
  });

  it('supprime par l’identifiant ou le nom, une fois ; jamais le tableau d’un autre espace', async () => {
    const m = monter();
    const cree = await m.appeler('create_scenario_report', { scenario: SCN, name: 'Relance', measures: ['n1|sent'] });
    await expect(m.appeler('delete_scenario_report', { report: cree.id }, AILLEURS)).rejects.toMatchObject({ code: 'not_found' });
    expect(await m.appeler('delete_scenario_report', { report: 'Relance' })).toEqual({ deleted: true, id: cree.id, name: 'Relance' });
    await expect(m.appeler('delete_scenario_report', { report: cree.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(m.tableaux.lignes).toEqual([]);
  });

  it('une écriture qui perd la course contre une suppression rend « inconnu », jamais une création', async () => {
    const m = monter();
    const cree = await m.appeler('create_scenario_report', { scenario: SCN, name: 'Relance', measures: ['n1|sent'] });
    const save = vi.spyOn(m.tableaux, 'save').mockResolvedValueOnce(null);
    await expect(m.appeler('update_scenario_report', { report: cree.id, name: 'Autre' })).rejects.toMatchObject({ code: 'not_found' });
    expect(save).toHaveBeenCalledWith(T, { id: cree.id, workflowId: SCN, name: 'Autre', mesures: [{ cle: 'n1|sent', label: 'n1|sent', kind: 'sent', handle: null }] });
  });
});

describe('ce que les outils déclarent', () => {
  it('🔴 les blocs qui envoient sont ceux que la console mesure (`estMesurable`), type par type', () => {
    for (const type of WORKFLOW_NODE_TYPES) expect([type, BLOCS_QUI_ENVOIENT.has(type)]).toEqual([type, estMesurable(type)]);
    for (const type of BLOCS_QUI_ENVOIENT) expect(WORKFLOW_NODE_TYPES as readonly string[]).toContain(type);
  });

  it('la fonction de leurs routes (Mes tableaux dès le Business, l’analyse à l’Entreprise), une lecture sans personne, des écritures signées', () => {
    expect(outil('list_analyzed_conversations').fonction).toBe('performance_lab');
    for (const nom of ['get_scenario_stats', 'list_scenario_reports', 'create_scenario_report', 'update_scenario_report', 'delete_scenario_report']) {
      expect([nom, outil(nom).fonction]).toEqual([nom, 'tableaux']);
    }
    expect(outil('create_scenario_report').annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false, openWorldHint: false });
    expect(outil('update_scenario_report').annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true, openWorldHint: false });
    expect(outil('delete_scenario_report').annotations).toMatchObject({ readOnlyHint: false, idempotentHint: true, openWorldHint: false });
    expect(outil('get_scenario_stats').annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
  });
});
