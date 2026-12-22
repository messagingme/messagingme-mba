import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { brancheHumainMuette, creerSortiesMuettes, sansSourceVersLEquipe } from '../src/workflow/branche-humain';
import { grapheDuRepondeur, BLOC_AGENT_REPONDEUR } from '../src/repondeur/graphe';
import { compilerRecette, type ReferencesResolues } from '../src/workflow/recette-graphe';
import type { WorkflowGraph, WorkflowNode } from '../src/workflow/graph';

/**
 * LA PHRASE D'ESCALADE QU'AUCUNE BRANCHE NE DIT (essai réel du 2026-11-02, scénario créé par l'API) : l'agent a passé la
 * main en écrivant « Un conseiller SMATIS prend le relais… », le cerveau a jeté la phrase parce que le parcours n'était
 * pas le répondeur, et la sortie `humain` menait à une fin muette : le contact n'a rien reçu.
 */
const bloc = (id: string, type: WorkflowNode['type'], data: Record<string, unknown> = {}): WorkflowNode =>
  ({ id, type, position: { x: 0, y: 0 }, data });
const humain = (cible: string) => ({ id: `a>${cible}`, source: 'a', target: cible, sourceHandle: 'sortie:humain' });
const libre = (source: string, cible: string) => ({ id: `${source}>${cible}`, source, target: cible });
const agent = bloc('a', 'agent', { agentId: 'ag-1' });

describe('brancheHumainMuette', () => {
  it('🔴 la recette de l’API (sortie humain vers un bloc Action vide) est muette', () => {
    const g: WorkflowGraph = { nodes: [agent, bloc('fin', 'action', { name: 'Fin' })], edges: [humain('fin')] };
    expect(brancheHumainMuette(g, 'a')).toBe(true);
  });

  it('🔴 le graphe que compile VRAIMENT une recette à agent est muet sur son bloc agent', () => {
    const AGENT = '7f6b1c2e-1d2a-4b3c-8d4e-5f6a7b8c9d0e';
    const refs: ReferencesResolues = {
      templates: new Map(),
      agents: new Map([[AGENT, { actif: true, label: 'Conseiller', sorties: [{ code: 'devis', label: 'Veut un devis' }] }]]),
      champs: new Set(),
      champsJson: new Set(),
      formulaires: new Map(),
      boitesEmail: new Set(),
      modelesEmail: new Set(),
      appels: new Map(),
    };
    const c = compilerRecette({ message: { texte: 'Je vous passe notre assistant.' }, suite: { agent: { agent_id: AGENT } } }, refs, null);
    if (!c.ok) throw new Error('recette attendue valide');
    const blocAgent = c.valeur.nodes.find((n) => n.type === 'agent')!;
    expect(brancheHumainMuette(c.valeur, blocAgent.id)).toBe(true);
  });

  it('le répondeur est muet, par le même critère', () => {
    expect(brancheHumainMuette(grapheDuRepondeur({ id: 'ag-1', sorties: [] }), BLOC_AGENT_REPONDEUR)).toBe(true);
  });

  it('des actions enchaînées puis rien sont muettes', () => {
    const g: WorkflowGraph = {
      nodes: [agent, bloc('t', 'action', { actionKind: 'add_tag', tag: 'vip' }), bloc('f', 'action', { actionKind: 'set_field', fieldKey: 'k', value: 'v' })],
      edges: [humain('t'), libre('t', 'f')],
    };
    expect(brancheHumainMuette(g, 'a')).toBe(true);
  });

  it('« Passer à un humain » ne l’est pas : il bascule le fil avant l’escalade, la phrase serait jetée quand même', () => {
    // Relecture du lot : compté muet, le cas aurait été annoncé couvert sans l'être (`run-turn`, main perdue).
    const g: WorkflowGraph = {
      nodes: [agent, bloc('t', 'action', { actionKind: 'add_tag', tag: 'vip' }), bloc('h', 'inbox', { assigneA: 'u-1' })],
      edges: [humain('t'), libre('t', 'h')],
    };
    expect(brancheHumainMuette(g, 'a')).toBe(false);
  });

  it('une branche qui parle ne l’est pas, même après des actions : une seule voix', () => {
    const parle: WorkflowGraph = { nodes: [agent, bloc('m', 'quick_message', { body: 'Un conseiller arrive' })], edges: [humain('m')] };
    expect(brancheHumainMuette(parle, 'a')).toBe(false);
    const apres: WorkflowGraph = {
      nodes: [agent, bloc('t', 'action', { actionKind: 'add_tag', tag: 'vip' }), bloc('m', 'quick_message', { body: 'x' })],
      edges: [humain('t'), libre('t', 'm')],
    };
    expect(brancheHumainMuette(apres, 'a')).toBe(false);
  });

  it('🔴 la sortie humain NON câblée est muette : le moteur laisse l’escalade passer le fil, la phrase part', () => {
    const fin = bloc('fin', 'action');
    expect(brancheHumainMuette({ nodes: [agent], edges: [] }, 'a')).toBe(true);
    expect(brancheHumainMuette({ nodes: [agent, fin], edges: [{ id: 'x', source: 'a', target: 'fin', sourceHandle: 'timeout' }] }, 'a')).toBe(true);
  });

  it('🔴 non câblée mais une flèche LIBRE vers un bloc qui parle : le moteur la suit, donc parlante (une seule voix)', () => {
    const parle = bloc('m', 'quick_message', { body: 'Un conseiller arrive' });
    expect(brancheHumainMuette({ nodes: [agent, parle], edges: [libre('a', 'm')] }, 'a')).toBe(false);
    expect(brancheHumainMuette({ nodes: [agent, bloc('t', 'action')], edges: [libre('a', 't')] }, 'a')).toBe(true);
  });

  it('dans le doute, parlante : condition, bifurcation, boucle, bloc absent', () => {
    const fin = bloc('fin', 'action');
    expect(brancheHumainMuette({ nodes: [agent, bloc('c', 'condition')], edges: [humain('c')] }, 'a')).toBe(false);
    const deux: WorkflowGraph = { nodes: [agent, bloc('t', 'action'), fin, bloc('g', 'action')], edges: [humain('t'), libre('t', 'fin'), libre('t', 'g')] };
    expect(brancheHumainMuette(deux, 'a')).toBe(false);
    const boucle: WorkflowGraph = { nodes: [agent, bloc('t', 'action'), bloc('u', 'action')], edges: [humain('t'), libre('t', 'u'), libre('u', 't')] };
    expect(brancheHumainMuette(boucle, 'a')).toBe(false);
    expect(brancheHumainMuette({ nodes: [agent], edges: [humain('fantome')] }, 'a')).toBe(false);
  });
});

/** « Tu as quoi comme produit ? » : aucune fiche, la conversation passait à l'équipe sans un mot (essai réel du 2026-12-22). */
describe('sansSourceVersLEquipe', () => {
  const source = (cible: string) => ({ id: `s>${cible}`, source: 'a', target: cible, sourceHandle: 'sortie:sans_source' });
  const equipe = bloc('h', 'inbox', { assigneA: 'u-1' });

  it('🔴 rien de relié : la conversation va à l’équipe en silence, l’agent doit le dire', () => {
    expect(sansSourceVersLEquipe({ nodes: [agent], edges: [] }, 'a')).toBe(true);
    // Une AUTRE sortie reliée n'y change rien.
    expect(sansSourceVersLEquipe({ nodes: [agent, equipe], edges: [humain('h')] }, 'a')).toBe(true);
    expect(sansSourceVersLEquipe(grapheDuRepondeur({ id: 'ag-1', sorties: [] }), BLOC_AGENT_REPONDEUR)).toBe(true);
  });

  it('reliée à « Passer à un humain », actions comprises : l’équipe aussi, en silence', () => {
    expect(sansSourceVersLEquipe({ nodes: [agent, equipe], edges: [source('h')] }, 'a')).toBe(true);
    expect(sansSourceVersLEquipe({ nodes: [agent, bloc('t', 'action'), equipe], edges: [source('t'), libre('t', 'h')] }, 'a')).toBe(true);
  });

  it('🔴 reliée à un bloc qui parle, ou à rien d’autre que des actions : l’agent ne dit rien (deux voix, ou une promesse fausse)', () => {
    const parle = bloc('m', 'quick_message', { body: 'Je n’ai pas la réponse' });
    expect(sansSourceVersLEquipe({ nodes: [agent, parle], edges: [source('m')] }, 'a')).toBe(false);
    expect(sansSourceVersLEquipe({ nodes: [agent, parle], edges: [libre('a', 'm')] }, 'a')).toBe(false);
    expect(sansSourceVersLEquipe({ nodes: [agent, bloc('t', 'action')], edges: [source('t')] }, 'a')).toBe(false);
    expect(sansSourceVersLEquipe({ nodes: [agent, bloc('c', 'condition')], edges: [source('c')] }, 'a')).toBe(false);
  });
});

describe('creerSortiesMuettes', () => {
  const muet: WorkflowGraph = { nodes: [agent, bloc('fin', 'action')], edges: [humain('fin')] };
  // L'escalade parle, « Aucune source » n'est pas reliée : les deux réponses diffèrent.
  const parlant: WorkflowGraph = { nodes: [agent, bloc('m', 'quick_message', { body: 'x' })], edges: [humain('m')] };
  const RIEN = { humain: false, sansSource: false };

  // Des classes dont les méthodes lisent `this` : un câblage qui les détacherait de leur objet casserait ici.
  class Scenarios {
    constructor(private readonly lignes: Record<string, { systeme: 'repondeur' | null; graph: WorkflowGraph }>) {}
    async designation(id: string) { const l = this.lignes[id]; return l ? { nom: id, systeme: l.systeme } : null; }
    async getById(id: string) { const l = this.lignes[id]; return l ? { graph: l.graph } as never : null; }
  }
  class Parcours {
    constructor(private readonly lignes: Record<string, WorkflowGraph | null>) {}
    async byId(_t: string, id: string) { return id in this.lignes ? { grapheFige: this.lignes[id] ?? null } as never : null; }
  }

  it('le répondeur se tait, sans lire le graphe', async () => {
    const f = creerSortiesMuettes({ workflows: new Scenarios({ w: { systeme: 'repondeur', graph: parlant } }), runs: new Parcours({}) });
    expect(await f('t', 'w', 'r', 'a')).toEqual({ humain: true, sansSource: true });
  });

  it('🔴 un scénario publié dont l’escalade finit muette se tait ; parlant, non', async () => {
    const runs = new Parcours({ r: null });
    expect(await creerSortiesMuettes({ workflows: new Scenarios({ w: { systeme: null, graph: muet } }), runs })('t', 'w', 'r', 'a')).toEqual({ humain: true, sansSource: true });
    expect(await creerSortiesMuettes({ workflows: new Scenarios({ w: { systeme: null, graph: parlant } }), runs })('t', 'w', 'r', 'a')).toEqual({ humain: false, sansSource: true });
  });

  it('le graphe figé du parcours prime sur le publié (grapheDuRun)', async () => {
    const f = creerSortiesMuettes({ workflows: new Scenarios({ w: { systeme: null, graph: parlant } }), runs: new Parcours({ r: muet }) });
    expect(await f('t', 'w', 'r', 'a')).toEqual({ humain: true, sansSource: true });
  });

  it('🔴 le worker la câble : une flèche à deux paramètres (l’ancien câblage) compilerait encore', () => {
    const source = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
    expect(source).toContain('sortiesMuettes: creerSortiesMuettes({ workflows: workflowStore, runs: runStore })');
  });

  it('parcours ou scénario introuvable : comme avant, la phrase est jetée', async () => {
    expect(await creerSortiesMuettes({ workflows: new Scenarios({ w: { systeme: null, graph: muet } }), runs: new Parcours({}) })('t', 'w', 'r', 'a')).toEqual(RIEN);
    expect(await creerSortiesMuettes({ workflows: new Scenarios({}), runs: new Parcours({ r: null }) })('t', 'w', 'r', 'a')).toEqual(RIEN);
  });
});
