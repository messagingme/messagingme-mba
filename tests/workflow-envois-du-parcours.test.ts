import { describe, it, expect } from 'vitest';
import { envoisDuParcours, type EnvoiDuParcours } from '../src/workflow/envois-du-parcours';
import { WORKFLOW_NODE_TYPES } from '../web/lib/partage/blocs';
import type { WorkflowGraph, WorkflowNode } from '../src/workflow/graph';

/**
 * CE QUE LE PARCOURS D'UN SCÉNARIO PEUT FAIRE PARTIR, LU DANS SON GRAPHE (B10, livraison 9c) : la page du oui d'une campagne
 * de scénario le dit. Par la lecture du moteur (`actionOf`) : un bloc à moitié réglé n'envoie rien ; chaque envoi une fois ;
 * le modèle d'ouverture à part ; 🔴 jamais un silence sur un bloc qu'elle ne sait pas décrire.
 */
const noeud = (id: string, type: string, data: Record<string, unknown> = {}): WorkflowNode => ({ id, type: type as WorkflowNode['type'], position: { x: 0, y: 0 }, data });
const graphe = (...nodes: WorkflowNode[]): WorkflowGraph => ({
  nodes, edges: nodes.slice(1).map((n, i) => ({ id: `e${i}`, source: nodes[i]!.id, target: n.id })),
});
const OUVERTURE = noeud('t0', 'template', { templateName: 'ouverture', language: 'fr' });

/** Un bloc RÉGLÉ de chaque type, comme l'éditeur l'enregistre. */
const REGLE: Record<(typeof WORKFLOW_NODE_TYPES)[number], Record<string, unknown>> = {
  template: { templateName: 'suivi', language: 'en' },
  quick_message: { body: 'Merci', quickReplies: ['Oui', '', 'Non'], imageUrl: 'https://x.test/m/a.png' },
  inbox: {},
  flow: { flowId: '42', flowName: 'Inscription' },
  question: { body: 'Quel créneau ?', rows: [{ title: 'Matin' }, { title: '' }, { title: 'Soir' }] },
  tag: { tag: 'vip' },
  field: { fieldKey: 'ville', value: 'Lyon' },
  condition: { match: 'all', clauses: [] },
  action: { actionKind: 'add_tag', tag: 'vip', suite: [{ actionKind: 'set_optin' }] },
  wait: { delay: 1, unit: 'days' },
  mba_handoff: {},
  mba_disable: {},
  rcs_message: { text: 'Bonjour en RCS' },
  email: { emailAccountId: 'b', templateId: 'm', to: { kind: 'literal', value: 'a@b.fr' } },
  agent: { agentId: 'ag-1', agentLabel: 'Léa' },
  http: { requestId: 'r' },
  js: { code: 'return v', champSource: 'a', champCible: 'b' },
  extraire: { champSource: 'json', lignes: [{ chemin: 'a', champCible: 'b' }] },
  aller_a: { cible: 'nod_t_ailleurs_01', cibleLibelle: 'Menu' },
  vers_mba: {},
};
/** Ce que chacun fait partir vers le contact ; `[]` : rien (hors de WhatsApp, `ceQuiPart` nomme l'e-mail et l'appel). */
const ATTENDU: Record<(typeof WORKFLOW_NODE_TYPES)[number], EnvoiDuParcours[]> = {
  template: [{ quoi: 'modele', nom: 'suivi', langue: 'en' }],
  quick_message: [{ quoi: 'message', texte: 'Merci', visuel: true, lien: false, choix: 2 }],
  inbox: [{ quoi: 'equipe' }],
  flow: [{ quoi: 'formulaire', nom: 'Inscription' }],
  question: [{ quoi: 'question', texte: 'Quel créneau ?', choix: 2 }],
  tag: [], field: [], condition: [], wait: [], mba_handoff: [], mba_disable: [], email: [], http: [], js: [], extraire: [],
  action: [{ quoi: 'accord', valeur: 'opted_in' }],
  rcs_message: [{ quoi: 'rcs', texte: 'Bonjour en RCS' }],
  agent: [{ quoi: 'agent_ia', nom: 'Léa' }],
  aller_a: [{ quoi: 'autre_scenario', cible: 'Menu' }],
  vers_mba: [{ quoi: 'agent_meta' }],
};

describe('envoisDuParcours', () => {
  it('🔴 chaque type de bloc a sa réponse, réglé : ce qu’il fait partir vers le contact, ou rien', () => {
    for (const type of WORKFLOW_NODE_TYPES) {
      expect(envoisDuParcours(graphe(OUVERTURE, noeud('b', type, REGLE[type])), 't0'), type).toEqual(ATTENDU[type]);
    }
  });

  it('🔴 jamais un silence : un type que ce code ne connaît pas se dit, un « Aller à » vers un autre scénario aussi', () => {
    expect(envoisDuParcours(graphe(OUVERTURE, noeud('x', 'futur')), 't0')).toEqual([{ quoi: 'inconnu', type: 'futur' }]);
    // Sans libellé, son code ; vers un bloc de CE scénario, rien de plus que ce bloc (que la liste lit déjà).
    expect(envoisDuParcours(graphe(OUVERTURE, noeud('j', 'aller_a', { cible: 'nod_t_ailleurs_02' })), 't0')).toEqual([{ quoi: 'autre_scenario', cible: 'nod_t_ailleurs_02' }]);
    const ici = graphe(OUVERTURE, noeud('j', 'aller_a', { cible: 'nod_t_ici_01' }), noeud('m', 'quick_message', { body: 'Ici', code: 'nod_t_ici_01' }));
    expect(envoisDuParcours(ici, 't0')).toEqual([{ quoi: 'message', texte: 'Ici', visuel: false, lien: false, choix: 0 }]);
  });

  it('un bloc à moitié réglé n’envoie rien, comme le moteur le lit, et ne se dit pas', () => {
    for (const [type, data] of [
      ['template', { templateName: ' ' }], ['quick_message', { body: '' }], ['question', { body: '' }], ['flow', { flowName: 'Sans id' }],
      ['rcs_message', { text: '' }], ['agent', { agentLabel: 'Sans agent' }], ['aller_a', { cible: '' }],
    ] as const) {
      expect(envoisDuParcours(graphe(OUVERTURE, noeud('b', type, data)), 't0'), type).toEqual([]);
    }
  });

  it('le modèle d’ouverture n’y est pas, chaque envoi une fois, dans l’ordre du graphe, tous les blocs comptés', () => {
    const g: WorkflowGraph = {
      nodes: [
        OUVERTURE, noeud('m1', 'quick_message', { body: 'Merci' }), noeud('t1', 'template', { templateName: 'ouverture', language: 'fr' }),
        noeud('m2', 'quick_message', { body: 'Merci' }),
        // Un bloc qu'aucune flèche n'atteint : la page dit ce qui PEUT partir, jamais moins.
        noeud('seul', 'flow', { flowId: '7', flowName: 'Isolé' }),
      ],
      edges: [{ id: 'a', source: 't0', target: 'm1' }, { id: 'b', source: 'm1', target: 't1' }, { id: 'c', source: 't1', target: 'm2' }],
    };
    expect(envoisDuParcours(g, 't0')).toEqual([
      { quoi: 'message', texte: 'Merci', visuel: false, lien: false, choix: 0 },
      // Le même modèle, renvoyé plus loin par un autre bloc : il y est.
      { quoi: 'modele', nom: 'ouverture', langue: 'fr' },
      { quoi: 'formulaire', nom: 'Isolé' },
    ]);
  });

  it('🔴 rien d’exclu quand la page ne nomme pas l’ouverture à part (RCS, illisible) : le modèle de repli est listé (relecture de la 9c)', () => {
    const rcs: WorkflowGraph = {
      nodes: [noeud('r0', 'rcs_message', { text: 'Bonjour' }), noeud('t9', 'template', { templateName: 'repli', language: 'fr' })],
      edges: [{ id: 'a', source: 'r0', target: 't9', sourceHandle: 'unreachable' }],
    };
    expect(envoisDuParcours(rcs, null)).toEqual([{ quoi: 'rcs', texte: 'Bonjour' }, { quoi: 'modele', nom: 'repli', langue: 'fr' }]);
    // Seul le bloc nommé sort : un autre identifiant n'exclut rien d'autre.
    expect(envoisDuParcours(rcs, 'r0')).toEqual([{ quoi: 'modele', nom: 'repli', langue: 'fr' }]);
  });

  it('la conversion du moteur, `String(x ?? \'\')` : un nombre ou une liste écrits par l’API envoient, et se disent (relecture de la 9c)', () => {
    expect(envoisDuParcours(graphe(OUVERTURE, noeud('r', 'rcs_message', { text: 42 })), 't0')).toEqual([{ quoi: 'rcs', texte: '42' }]);
    expect(envoisDuParcours(graphe(OUVERTURE, noeud('a', 'agent', { agentId: 7, agentLabel: ['Léa'] })), 't0')).toEqual([{ quoi: 'agent_ia', nom: 'Léa' }]);
    expect(envoisDuParcours(graphe(OUVERTURE, noeud('o', 'action', { actionKind: ['set_optout'] })), 't0')).toEqual([{ quoi: 'accord', valeur: 'opted_out' }]);
    // Sans `trim` pour la sorte d'action, comme le moteur : « set_optin » entouré d'espaces ne fait rien.
    expect(envoisDuParcours(graphe(OUVERTURE, noeud('o', 'action', { actionKind: ' set_optin ' })), 't0')).toEqual([]);
  });
});
