import { describe, it, expect } from 'vitest';
import { decompilerGraphe } from '../src/workflow/recette-graphe';
import { parseGraph, type WorkflowEdge, type WorkflowGraph, type WorkflowNode, type WorkflowNodeType } from '../src/workflow/graph';
import { CODE_PREMIERE_FAMILLE, poigneeDeFamille } from '../src/workflow/conditions';
import { SORTIE_FICHIER } from '../web/lib/partage/question-piece';
import { SORTIE_FORMULAIRE_REMPLI } from '../web/lib/partage/sorties-formulaire';
import { SORTIE_TIMEOUT } from '../web/lib/partage/sorties-agent';
import { SORTIE_ENSUITE } from '../web/lib/partage/sortie-ensuite';
import { WORKFLOW_NODE_TYPES } from '../web/lib/partage/blocs';
import { RAISONS_DE_L_EDITEUR, RESTE_A_L_EDITEUR } from './parite/adresses';

/**
 * CE QUE LA RECETTE LAISSE À L'ÉDITEUR NE DÉRIVE PAS (lot 1 du CSM virtuel, B10, livraison 8e).
 *
 * `RESTE_A_L_EDITEUR` (`tests/parite/adresses.ts`) dit, bloc par bloc, ce que `create_scenario` et `update_scenario`
 * n'écrivent pas, et pourquoi : une décision écrite, qui ne vaut que tant qu'elle est vraie. Chaque entrée a donc ici son
 * graphe minimal, tel que la console l'enregistre : avec le bloc en cause, `decompilerGraphe` le refuse
 * (`scenario_not_describable`) pour la raison de l'entrée ; tiré de la même forme sans lui, il se décrit, sans quoi le refus
 * ne prouverait rien. Le jour où la recette apprend l'un de ces blocs, son refus tombe et le test dit de retirer l'entrée ;
 * une entrée ajoutée sans graphe le rend rouge aussi. Et un type de bloc que la recette ne connaît pas a sa place écrite.
 */

type Entree = keyof typeof RESTE_A_L_EDITEUR;

/**
 * Les types de bloc que la recette ne connaît pas du tout (son refus nomme le type), chacun à sa place : « Aller à » dans
 * `RESTE_A_L_EDITEUR` ; les blocs retirés du produit, que la
 * palette ne pose plus (`tag` et `field`, avant le bloc Action ; `mba_handoff` et `mba_disable`, que le moteur traverse).
 * « Envoyer au MBA » (`vers_mba`) en est sorti avec la livraison 7.5 du lot 7, « Message RCS » avec la 7.7 : la recette les dit.
 */
const TYPES_HORS_RECETTE: readonly string[] = ['aller_a', 'tag', 'field', 'mba_handoff', 'mba_disable'];

interface Exemple {
  /** Ce que `decompilerGraphe` dit du bloc en cause en refusant le graphe : la raison de l'entrée. */
  readonly motif: string;
  /** Le graphe minimal, avec le bloc ou la forme en cause, ou tiré de la même forme sans lui. */
  readonly graphe: (avecLeBloc: boolean) => WorkflowGraph;
}

const bloc = (id: string, type: WorkflowNodeType, data: Record<string, unknown> = {}): WorkflowNode =>
  ({ id, type, position: { x: 0, y: 0 }, data });
const arete = (source: string, target: string, sourceHandle?: string): WorkflowEdge =>
  ({ id: `${source}-${target}-${sourceHandle ?? 'suite'}`, source, target, ...(sourceHandle === undefined ? {} : { sourceHandle }) });
const BONJOUR = bloc('m', 'quick_message', { body: 'Bonjour' });
const MEMBRE = '5b0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d';
const GROUPE = '6c1d2e3f-4051-4b6c-9d7e-8f9a0b1c2d3e';

const EXEMPLES: Readonly<Record<Entree, Exemple>> = {
  aller_a: {
    motif: 'un bloc de type « aller_a »',
    graphe: (avec) => ({
      nodes: [BONJOUR, ...(avec ? [bloc('saut', 'aller_a', { cible: 'nod_abc_00000000000000000000000001' })] : [])],
      edges: avec ? [arete('m', 'saut')] : [],
    }),
  },
  branches_qui_se_rejoignent: {
    motif: 'deux branches mènent au même bloc',
    graphe: (avec) => ({
      nodes: [bloc('m', 'quick_message', { body: 'Un choix ?', quickReplies: ['Oui', 'Non'] }), bloc('h1', 'inbox'), ...(avec ? [] : [bloc('h2', 'inbox')])],
      edges: [arete('m', 'h1', 'btn:0'), arete('m', avec ? 'h1' : 'h2', 'btn:1')],
    }),
  },
  carrousel: {
    motif: 'une sortie de template inconnue',
    graphe: (avec) => ({
      nodes: [
        bloc('t', 'template', {
          templateName: 'promo_carrousel', language: 'fr', templateButtons: [], variables: [],
          ...(avec ? { templateCards: [{ type: 'QUICK_REPLY', text: 'Voir', handle: 'card:0:btn:0', cardIndex: 0 }] } : {}),
        }),
        ...(avec ? [bloc('h', 'inbox')] : []),
      ],
      edges: avec ? [arete('t', 'h', 'card:0:btn:0')] : [],
    }),
  },
  fichier_attendu: {
    motif: 'une question qui attend un fichier',
    graphe: (avec) => ({
      nodes: [
        bloc('q', 'question', { body: 'Votre justificatif ?', ...(avec ? { attendreFichier: true, genresFichier: ['pdf'] } : {}) }),
        bloc('h', 'inbox'),
        ...(avec ? [bloc('f', 'inbox')] : []),
      ],
      edges: [arete('q', 'h'), ...(avec ? [arete('q', 'f', SORTIE_FICHIER)] : [])],
    }),
  },
  affectation_double: {
    motif: 'un passage à l’équipe qui vise à la fois une personne et un groupe',
    graphe: (avec) => ({ nodes: [BONJOUR, bloc('h', 'inbox', avec ? { assigneA: MEMBRE, groupeA: GROUPE } : { assigneA: MEMBRE })], edges: [arete('m', 'h')] }),
  },
  rangement_du_formulaire: {
    motif: 'un formulaire dont les réponses se rangent autrement pour ce scénario',
    graphe: (avec) => ({
      nodes: [
        BONJOUR,
        bloc('f', 'flow', { flowId: '1234567890', flowName: 'Inscription', ...(avec ? { rangement: { email: 'email' } } : {}) }),
        bloc('h', 'inbox'),
      ],
      edges: [arete('m', 'f'), arete('f', 'h', SORTIE_FORMULAIRE_REMPLI)],
    }),
  },
  delai_du_template: {
    motif: 'un template qui attend une réponse avec un délai',
    graphe: (avec) => ({
      nodes: [
        bloc('t', 'template', {
          templateName: 'relance', language: 'fr', variables: [], templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }],
          ...(avec ? { timeoutValue: 2, timeoutUnit: 'hours' } : {}),
        }),
        bloc('h', 'inbox'),
        ...(avec ? [bloc('r', 'inbox')] : []),
      ],
      edges: [arete('t', 'h', 'btn:0'), ...(avec ? [arete('t', 'r', SORTIE_TIMEOUT)] : [])],
    }),
  },
  pdf_du_template: {
    motif: 'un template dont le PDF d’en-tête est choisi dans le bloc',
    graphe: (avec) => ({
      nodes: [
        bloc('t', 'template', {
          templateName: 'proposition', language: 'fr', variables: [], templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }],
          ...(avec ? { documentUrl: 'https://api.messagingme.app/m/abc123.pdf' } : {}),
        }),
        bloc('h', 'inbox'),
      ],
      edges: [arete('t', 'h', 'btn:0')],
    }),
  },
  puis_sans_attendre: {
    motif: 'une sortie de message inconnue',
    graphe: (avec) => ({
      nodes: [
        bloc('m', 'quick_message', { body: 'Un choix ?', quickReplies: ['Oui'] }),
        bloc('h', 'inbox'),
        ...(avec ? [bloc('a', 'action', { actionKind: 'add_tag', tag: 'relance' })] : []),
      ],
      edges: [arete('m', 'h', 'btn:0'), ...(avec ? [arete('m', 'a', SORTIE_ENSUITE)] : [])],
    }),
  },
  condition_sur_le_consentement: {
    motif: 'une condition sur le consentement',
    graphe: (avec) => ({
      nodes: [
        BONJOUR,
        bloc('c', 'condition', {
          match: 'all',
          clauses: [{ kind: 'tag', tag: 'vip', op: 'has' }, ...(avec ? [{ kind: 'optin', value: 'opted_in' }] : [])],
        }),
        bloc('h', 'inbox'),
      ],
      edges: [arete('m', 'c'), arete('c', 'h', poigneeDeFamille(CODE_PREMIERE_FAMILLE))],
    }),
  },
};

describe('ce que la recette laisse à l’éditeur : chaque entrée, un graphe que la recette refuse pour elle', () => {
  it('🔴 chaque entrée a son graphe d’exemple, et chaque graphe son entrée', () => {
    expect(Object.keys(EXEMPLES).sort(), 'Une entrée de RESTE_A_L_EDITEUR (tests/parite/adresses.ts) n’a pas de graphe '
      + 'd’exemple, ou un graphe n’a plus d’entrée : chaque bloc laissé à l’éditeur a ici le graphe minimal de la console que '
      + 'decompilerGraphe refuse pour lui.').toEqual(Object.keys(RESTE_A_L_EDITEUR).sort());
  });

  it('chaque entrée nomme son bloc, et sa raison est l’une des deux : la décision de Julien (Q1 (a)) ou le consentement', () => {
    for (const [cle, e] of Object.entries(RESTE_A_L_EDITEUR)) {
      expect(e.bloc.trim().length, cle).toBeGreaterThan(10);
      expect(RAISONS_DE_L_EDITEUR, cle).toContain(e.raison);
    }
  });

  it('🔴 un type de bloc que la recette ne connaît pas a sa place : l’éditeur, ou retiré du produit', () => {
    const inconnus = WORKFLOW_NODE_TYPES.filter((t) => {
      const r = decompilerGraphe({ nodes: [BONJOUR, bloc('x', t)], edges: [arete('m', 'x')] });
      return !r.ok && r.message.includes(`un bloc de type « ${t} »`);
    });
    expect([...inconnus].sort(), 'La recette ne connaît pas un type de bloc neuf : apprenez-le-lui, ou décidez-le (une entrée de '
      + 'RESTE_A_L_EDITEUR avec sa raison et son graphe) ; ou elle en a appris un : retirez-le d’ici et de sa '
      + 'place (RESTE_A_L_EDITEUR).').toEqual([...TYPES_HORS_RECETTE].sort());
    expect(Object.hasOwn(RESTE_A_L_EDITEUR, 'aller_a'), '« Aller à » reste à l’éditeur : sa place est son entrée').toBe(true);
  });

  for (const cle of Object.keys(EXEMPLES) as Entree[]) {
    const { motif, graphe } = EXEMPLES[cle];
    // Un graphe sans entrée (le premier test le dit) ne fait pas tomber la collecte des autres.
    const nom = RESTE_A_L_EDITEUR[cle]?.bloc ?? cle;
    it(`${cle} : sans le bloc, le graphe se décrit ; avec lui, la recette le refuse, pour lui`, () => {
      const sans = graphe(false);
      const avec = graphe(true);
      expect(parseGraph(sans), `${cle} : le graphe sans le bloc n’est pas un graphe que la console enregistre`).not.toBeNull();
      expect(parseGraph(avec), `${cle} : le graphe avec le bloc n’est pas un graphe que la console enregistre`).not.toBeNull();
      const decrit = decompilerGraphe(sans);
      expect(decrit.ok, `${cle} : le même graphe sans ${nom} doit se décrire, sinon son refus ne prouve rien `
        + `(${decrit.ok ? '' : decrit.message})`).toBe(true);
      const r = decompilerGraphe(avec);
      expect(r.ok, `La recette dit désormais ${nom} : retirez l’entrée ${cle} de RESTE_A_L_EDITEUR (tests/parite/adresses.ts), `
        + 'et ce bloc de la liste que donne la description de get_scenario (src/mcp/outils-scenarios.ts), s’il y est nommé.').toBe(false);
      if (r.ok) return;
      expect(r.code).toBe('scenario_not_describable');
      expect(r.message, `${cle} : la recette refuse ce graphe, mais pas pour ${nom} : corrigez le graphe d’exemple`).toContain(motif);
    });
  }
});
