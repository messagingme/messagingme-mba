import { SORTIE_HUMAIN, SORTIE_SANS_SOURCE } from '../../web/lib/partage/sorties-agent';
import { grapheDuRun } from './executor';
import type { WorkflowGraph } from './graph';
import type { PgWorkflowRunStore } from './run-store.pg';
import type { PgWorkflowStore } from './store.pg';

/**
 * La sortie `humain` de ce bloc agent mène-t-elle à une fin MUETTE ? Alors aucune branche ne parle après l'escalade, et
 * la phrase de l'agent (« un conseiller prend le relais ») est la seule que le contact recevra : le cerveau doit la
 * garder (`ContexteTourAgent.repondeur`). C'est le montage du répondeur (`grapheDuRepondeur`) et celui d'une recette
 * de l'API (`compilerRecette`).
 *
 * Muette : aucune arête (le moteur laisse alors l'escalade passer le fil elle-même, `advance`), ou une suite de blocs
 * Action (étiquette, champ, consentement : rien ne part au contact), une arête au plus chacun, qui finit sur rien.
 * Tout autre bloc est tenu pour PARLANT, une condition ou une attente comprises : c'est le comportement d'avant
 * (phrase jetée), et se tromper dans l'autre sens ferait parler deux voix. « Passer à un humain » n'en est pas une
 * non plus : il passe le fil à l'équipe PENDANT la sortie, avant l'escalade de l'agent, qui rend alors `false`, et le
 * tour jette la phrase comme une main perdue
 * (`src/repondeur/graphe.ts`, `run-turn`). Ce mécanisme-là, ce critère ne le change pas (`todo.md`).
 */
export function brancheHumainMuette(graph: WorkflowGraph, nodeId: string): boolean {
  const suite = suiteDeLaSortie(graph, nodeId, SORTIE_HUMAIN);
  return suite === 'rien' || suite === 'fin';
}

/**
 * La sortie « Aucune source » de ce bloc passe-t-elle la conversation à l'ÉQUIPE sans qu'un bloc parle ? L'agent dit alors
 * qu'il transmet la question (`src/agent/sans-source.ts`), et ce doit être vrai : non reliée (`advance` passe la main,
 * `boutonSansSuite`), ou reliée à « Passer à un humain », actions comprises. Une branche d'actions qui finit sur rien ne
 * l'est pas : le contact n'y va pas à l'équipe, la phrase mentirait.
 */
export function sansSourceVersLEquipe(graph: WorkflowGraph, nodeId: string): boolean {
  const suite = suiteDeLaSortie(graph, nodeId, SORTIE_SANS_SOURCE);
  return suite === 'rien' || suite === 'equipe';
}

/**
 * Où mène une sortie du bloc agent, sans jouer le graphe : `rien` (aucune arête), `fin` (des blocs Action, puis rien),
 * `equipe` (des blocs Action éventuels, puis « Passer à un humain »), `parle` (tout le reste, et tout doute).
 */
function suiteDeLaSortie(graph: WorkflowGraph, nodeId: string, sortie: string): 'rien' | 'fin' | 'equipe' | 'parle' {
  const reliee = graph.edges.filter((e) => e.source === nodeId && e.sourceHandle === `sortie:${sortie}`);
  // Non câblée : `advance` suit alors l'arête LIBRE du bloc s'il en a une (`nextNodeSansHandle`), qu'on juge comme
  // la branche ; sans elle, rien ne suit.
  const depart = reliee.length > 0 ? reliee : graph.edges.filter((e) => e.source === nodeId && !e.sourceHandle);
  if (depart.length === 0) return 'rien';
  if (depart.length !== 1) return 'parle';
  const vus = new Set<string>();
  let courant: string | undefined = depart[0]!.target;
  while (courant !== undefined) {
    if (vus.has(courant)) return 'parle';
    vus.add(courant);
    const ici: string = courant;
    const bloc = graph.nodes.find((n) => n.id === ici);
    if (bloc?.type === 'inbox') return 'equipe';
    if (bloc?.type !== 'action') return 'parle';
    const apres = graph.edges.filter((e) => e.source === ici);
    if (apres.length > 1) return 'parle';
    courant = apres[0]?.target;
  }
  return 'fin';
}

/** Les sorties du bloc après lesquelles le contact ne recevrait rien si l'agent se taisait. */
export interface SortiesMuettes { humain: boolean; sansSource: boolean }

/**
 * Le câblage de `RunTurnDeps.sortiesMuettes` : le répondeur de l'espace (son graphe ne relie pas « Aucune source »,
 * `grapheDuRepondeur`), ou un parcours dont la sortie de ce bloc finit muette, sur le graphe que le parcours JOUE
 * (`grapheDuRun` : le figé s'il en porte un, le publié sinon). Parcours ou scénario introuvable : rien n'est muet, l'agent
 * ne dit rien de plus.
 */
export function creerSortiesMuettes(deps: {
  workflows: Pick<PgWorkflowStore, 'designation' | 'getById'>;
  runs: Pick<PgWorkflowRunStore, 'byId'>;
}): (tenantId: string, workflowId: string, runId: string, nodeId: string) => Promise<SortiesMuettes> {
  return async (tenantId, workflowId, runId, nodeId) => {
    if ((await deps.workflows.designation(workflowId, tenantId))?.systeme === 'repondeur') return { humain: true, sansSource: true };
    const run = await deps.runs.byId(tenantId, runId);
    if (!run) return { humain: false, sansSource: false };
    const graphe = await grapheDuRun(run, async () => (await deps.workflows.getById(workflowId, tenantId))?.graph ?? null);
    if (graphe === null) return { humain: false, sansSource: false };
    return { humain: brancheHumainMuette(graphe, nodeId), sansSource: sansSourceVersLEquipe(graphe, nodeId) };
  };
}
