import { describe, it, expect } from 'vitest';
import { walk, type ActionSheets } from '../src/workflow/engine';
import { WorkflowExecutor } from '../src/workflow/executor';
import type { WorkflowExecutorDeps } from '../src/workflow/executor';
import type { WorkflowRunRow } from '../src/workflow/run-store.pg';
import type { WorkflowGraph } from '../src/workflow/graph';
import { simulerParcours } from '../src/workflow/simulation';
import { BORNES_SHEETS } from '../web/lib/partage/action-sheets';
import { summarize } from '../src/workflow/node-list';
import { vueDuGraphe } from '../src/workflow/vue-du-graphe';
import { copierGraphe } from '../src/ops/duplication/graphe';
import { DROITS } from '../src/offres/offres';
import { jamaisDesabonne, toujoursDAccord } from './consentement';
import { avecGardesDEtatInertes, depsInertes } from './executeur-inerte';

/**
 * L'action « Écrire dans Google Sheets » d'un bloc Action (intégration Google Sheets, tâche 5 du plan
 * `2026-12-04-integration-google-sheets.md`) : lue par le moteur (une action à moitié réglée ne fait rien), puis figée et
 * enfilée par l'exécuteur sans retenir le parcours, jamais jouée en simulation.
 */
const n = (id: string, type: string, data: Record<string, unknown> = {}) =>
  ({ id, type, position: { x: 0, y: 0 }, data }) as WorkflowGraph['nodes'][number];
const SHEET = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const REGLAGE = {
  actionKind: 'google_sheets', spreadsheetId: SHEET, spreadsheetNom: 'Leads Eduservices', onglet: 'Sans réponse',
  mode: 'mettre_a_jour_ou_ajouter', colonneTelephone: 'Téléphone', colonneEspace: 'Campus',
  colonnes: [
    { entete: 'Téléphone', source: { type: 'calcul', valeur: 'telephone' } },
    { entete: 'Formation', source: { type: 'champ', cle: 'formation_souhaitee' } },
    { entete: 'Résumé', source: { type: 'calcul', valeur: 'resume' } },
    { entete: 'Statut', source: { type: 'texte', valeur: 'Sans réponse 24 h' } },
  ],
};

describe('lecture du graphe : l’action google_sheets', () => {
  const actionsDu = (data: Record<string, unknown>): unknown[] =>
    walk({ nodes: [n('a', 'action', data)], edges: [] }, 'a').actions.map((e) => e.action);

  it('🔴 une action réglée devient googleSheets, avec son réglage entier', () => {
    expect(actionsDu(REGLAGE)).toEqual([{
      kind: 'googleSheets', spreadsheetId: SHEET, spreadsheetNom: 'Leads Eduservices', onglet: 'Sans réponse',
      mode: 'mettre_a_jour_ou_ajouter', colonneTelephone: 'Téléphone', colonneEspace: 'Campus', colonnes: REGLAGE.colonnes,
    }]);
  });

  it('🔴 à moitié réglée, elle ne fait rien : sans Sheet, Sheet mal formée, sans onglet, sans repérage, sans colonne', () => {
    for (const manque of [{ spreadsheetId: '' }, { spreadsheetId: '../etc' }, { onglet: ' ' }, { colonneTelephone: '' }, { colonnes: [] }]) {
      expect(actionsDu({ ...REGLAGE, ...manque }), JSON.stringify(manque)).toEqual([]);
    }
  });

  it('les colonnes mal formées sont écartées, un en-tête en double garde sa première entrée, et leur nombre est borné', () => {
    const [a] = actionsDu({
      ...REGLAGE, mode: 'inconnu', colonneEspace: '',
      colonnes: [
        { entete: 'Nom', source: { type: 'champ', cle: 'prenom' } },
        { entete: 'Nom', source: { type: 'texte', valeur: 'doublon' } },
        { entete: '', source: { type: 'texte', valeur: 'sans en-tête' } },
        { entete: 'Ville', source: { type: 'calcul', valeur: 'inventee' } },
        { entete: 'Vide', source: { type: 'texte', valeur: '' } },
        ...Array.from({ length: 40 }, (_, i) => ({ entete: `C${i}`, source: { type: 'texte', valeur: 'x' } })),
      ],
    }) as ActionSheets[];
    expect(a!.mode).toBe('mettre_a_jour_ou_ajouter');
    expect(a!.colonneEspace).toBeNull();
    expect(a!.colonnes.slice(0, 2)).toEqual([{ entete: 'Nom', source: { type: 'champ', cle: 'prenom' } }, { entete: 'Vide', source: { type: 'texte', valeur: '' } }]);
    expect(a!.colonnes).toHaveLength(BORNES_SHEETS.colonnesMax);
  });

  it('seconde action d’un bloc : lue de la même façon', () => {
    const actions = actionsDu({ actionKind: 'add_tag', tag: 'sans-reponse', suite: [REGLAGE] });
    expect(actions.map((a) => (a as { kind: string }).kind)).toEqual(['tag', 'googleSheets']);
  });

  it('🔴 la simulation la nomme, jamais ne la joue', () => {
    const s = simulerParcours({ nodes: [n('a', 'action', REGLAGE)], edges: [] }, []);
    expect(JSON.stringify(s.etapes)).toContain('écriture dans Google Sheets « Leads Eduservices », onglet « Sans réponse » (4 colonnes) : jamais jouée en simulation');
  });
});

describe('exécuteur : l’écriture est figée et enfilée, le parcours continue', () => {
  function executeur(graph: WorkflowGraph, o: { desabonne?: boolean; avecDep?: boolean } = {}) {
    const ecrits: Array<{ waId: string; action: ActionSheets; ou: { workflowId: string | null; nodeId: string } }> = [];
    const envois: string[] = [];
    const run = { id: 'r1', workflowId: 'wf1', tenantId: 't1', waId: '33600000001', currentNode: 'n1', lastMessageId: null } as unknown as WorkflowRunRow;
    const deps: WorkflowExecutorDeps = {
      ...depsInertes,
      estDesabonne: o.desabonne ? async () => true : jamaisDesabonne,
      aAccordMarketing: toujoursDAccord,
      runs: avecGardesDEtatInertes({
        findWaitingByWaId: async () => run,
        setState: async () => {},
        closeActiveByWaId: async () => [],
        start: async () => ({ id: 'r1' }),
      }),
      getGraph: async () => graph,
      applyTag: async () => {},
      setField: async () => {},
      removeTag: async () => {},
      clearField: async () => {},
      sendTemplate: async () => {},
      sendQuickMessage: async (_t: string, _w: string, body: string) => { envois.push(body); },
      sendFlow: async () => {},
      sendQuestion: async () => {},
      ...(o.avecDep === false ? {} : {
        ecrireDansSheets: async (_t: string, waId: string, action: ActionSheets, ou: { workflowId: string | null; nodeId: string }) => {
          ecrits.push({ waId, action, ou });
        },
      }),
    };
    return { ex: new WorkflowExecutor(deps), ecrits, envois };
  }

  const graphe: WorkflowGraph = {
    nodes: [
      n('n1', 'quick_message', { body: 'Toujours intéressé ?', quickReplies: [{ text: 'Non' }] }),
      n('n2', 'action', REGLAGE),
      n('n3', 'quick_message', { body: 'Merci, à bientôt.' }),
    ],
    edges: [
      { id: 'e1', source: 'n1', target: 'n2', sourceHandle: 'Non' },
      { id: 'e2', source: 'n2', target: 'n3' },
    ],
  };

  it('🔴 le parcours atteint l’action : l’écriture part avec son bloc, et le message suivant part aussi', async () => {
    const { ex, ecrits, envois } = executeur(graphe);
    await ex.advance('t1', '33600000001', 'msg1', 'Non');
    expect(ecrits).toHaveLength(1);
    expect(ecrits[0]).toMatchObject({ waId: '33600000001', ou: { workflowId: 'wf1', nodeId: 'n2' }, action: { kind: 'googleSheets', spreadsheetId: SHEET, onglet: 'Sans réponse' } });
    expect(envois).toEqual(['Merci, à bientôt.']);
  });

  it('🔴 un contact qui a dit STOP est quand même écrit : ce n’est pas un message, seul l’envoi est retenu', async () => {
    const { ex, ecrits, envois } = executeur(graphe, { desabonne: true });
    await ex.advance('t1', '33600000001', 'msg1', 'Non');
    expect(ecrits).toHaveLength(1);
    expect(envois).toEqual([]);
  });

  it('sans câblage, l’action ne fait rien et ne casse pas le parcours', async () => {
    const { ex, ecrits, envois } = executeur(graphe, { avecDep: false });
    await expect(ex.advance('t1', '33600000001', 'msg1', 'Non')).resolves.not.toThrow();
    expect(ecrits).toEqual([]);
    expect(envois).toEqual(['Merci, à bientôt.']);
  });
});

describe('les lectures du graphe : résumé, vue de Claude, copie dans un autre espace', () => {
  it('le résumé nomme la Sheet et son onglet ; une écriture à régler ne dit rien', () => {
    expect(summarize('action', REGLAGE)).toBe('Google Sheets « Leads Eduservices » > Sans réponse');
    expect(summarize('action', { ...REGLAGE, spreadsheetId: '' })).toBe('');
  });

  it('🔴 Claude lit le réglage entier, et ce qui manque à une écriture à régler', () => {
    const vue = vueDuGraphe({ nodes: [n('a', 'action', { ...REGLAGE, suite: [{ ...REGLAGE, spreadsheetId: '' }] })], edges: [] }, '');
    const ops = vue.blocks[0]!.content.operations as Array<Record<string, unknown>>;
    expect(ops[0]).toEqual({
      kind: 'google_sheets', spreadsheet_id: SHEET, spreadsheet_name: 'Leads Eduservices', tab: 'Sans réponse', mode: 'mettre_a_jour_ou_ajouter',
      phone_column: 'Téléphone', workspace_column: 'Campus',
      columns: [
        { header: 'Téléphone', computed: 'telephone' }, { header: 'Formation', field: 'formation_souhaitee' },
        { header: 'Résumé', computed: 'resume' }, { header: 'Statut', text: 'Sans réponse 24 h' },
      ],
    });
    expect(ops[1]).toEqual({ kind: 'google_sheets', incomplete: true, spreadsheet_id: null, tab: 'Sans réponse' });
  });

  it('🔴 copié dans un autre espace, le scénario y arrive sans la Sheet (celle de l’origine), colonnes et champs gardés', () => {
    const copie = copierGraphe({ nodes: [n('a', 'action', { ...REGLAGE, suite: [{ actionKind: 'add_tag', tag: 'x' }, REGLAGE] })], edges: [] }, 'dest');
    const data = copie.graphe.nodes[0]!.data;
    expect([data.spreadsheetId, data.spreadsheetNom]).toEqual(['', '']);
    expect((data.suite as Array<Record<string, unknown>>)[1]).toMatchObject({ spreadsheetId: '', spreadsheetNom: '', onglet: 'Sans réponse', colonnes: REGLAGE.colonnes });
    expect((data.suite as Array<Record<string, unknown>>)[0]).toEqual({ actionKind: 'add_tag', tag: 'x' });
    expect(copie.debranches).toEqual([{ nodeId: 'a', nom: expect.any(String), type: 'action', raison: 'google_sheets' }]);
    expect(copie.clesDeChamp).toEqual(['formation_souhaitee']);
    // Une action sans Sheet n'est pas débranchée une seconde fois.
    expect(copierGraphe(copie.graphe, 'autre').debranches).toEqual([]);
  });
});

describe('🔴 l’offre : enregistrer l’action exige les scénarios, qui ne vont jamais sans la console', () => {
  it('toute offre qui ouvre les scénarios ouvre la console : sinon, une garde d’enregistrement de l’action serait à poser', () => {
    // Les routes des scénarios exigent la fonction scenarios (écritures) et les outils de Claude aussi : l'action ne
    // s'enregistre donc que dans un espace qui a la console. Si une offre séparait un jour les deux, ce test rougit ; la
    // garde à l'EXÉCUTION (ecrireDansSheets, puis le travail) tient de toute façon un espace redescendu en Base.
    for (const [offre, droits] of Object.entries(DROITS)) {
      if (droits.fonctions.has('scenarios')) expect(droits.fonctions.has('console'), offre).toBe(true);
    }
  });
});
