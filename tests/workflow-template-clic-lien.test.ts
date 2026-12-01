import { describe, it, expect } from 'vitest';
import { jamaisDesabonne, toujoursDAccord } from './consentement';
import { avecGardesDEtatInertes, depsInertes } from './executeur-inerte';
import { parseGraph, type WorkflowGraph } from '../src/workflow/graph';
import { walk, nextNode, nextNodeHorsTimeout, nextNodeSansHandle } from '../src/workflow/engine';
import { WorkflowExecutor, type WorkflowExecutorDeps } from '../src/workflow/executor';
import type { RunState, WorkflowRunRow } from '../src/workflow/run-store.pg';
import { handleClicLien } from '../web/lib/partage/sortie-clic-lien';

/**
 * La sortie « A cliqué sur le lien » d'un bloc template (Julien, 2026-11-30).
 *
 * 🔴 CE QU'ELLE RÉPARE. Un bouton lien ne renvoie RIEN à WhatsApp : le parcours qui attend sur le bloc n'en repart que
 * si le contact ÉCRIT. Mais notre redirection voit le clic passer, et elle sait de quel contact et de quel bouton il
 * s'agit. Mesuré avant d'écrire : un bouton URL LIBELLÉ fait déjà attendre le bloc (`etapeOffreUnChoix` compte tous les
 * boutons non vides), donc le parcours est bien là, à attendre, quand le clic arrive.
 */
const pos = { x: 0, y: 0 };
const WA = '33600000001';
const CODE = 'ab12cd34ef56';
const CIBLE = { templateName: 'black_friday', langue: 'fr', cardIndex: null, buttonIndex: 0 };

/**
 * Un template à UN bouton lien, « Réservez ». Sorties : (clic sur le lien) → étiquette « clic », (toute autre réponse,
 * l'arête libre) → étiquette « ecrit ». La sortie de clic est placée EN PREMIER à dessein : une suite qui prendrait
 * « la première arête venue » la volerait, et c'est exactement le défaut que `estSortieDUnSignal` ferme.
 */
function graphe(opts: { clicBranche?: boolean; rang?: number } = {}): WorkflowGraph {
  const { clicBranche = true, rang = 0 } = opts;
  return parseGraph({
    nodes: [
      {
        id: 't',
        type: 'template',
        position: pos,
        data: { templateName: 'black_friday', language: 'fr', templateButtons: [{ type: 'URL', text: 'Réservez' }] },
      },
      { id: 'apresClic', type: 'action', position: pos, data: { actionKind: 'add_tag', tag: 'clic' } },
      { id: 'apresEcrit', type: 'action', position: pos, data: { actionKind: 'add_tag', tag: 'ecrit' } },
    ],
    edges: [
      ...(clicBranche ? [{ id: 'e0', source: 't', target: 'apresClic', sourceHandle: handleClicLien(null, rang) }] : []),
      { id: 'e1', source: 't', target: 'apresEcrit' },
    ],
  })!;
}

function monter(graph: WorkflowGraph, opts: { mbaActif?: boolean; evenement?: boolean } = {}) {
  const tags: string[] = [];
  const etats: RunState[] = [];
  const mesures: Array<{ kind: string; handle?: string }> = [];
  let run: WorkflowRunRow | null = null;
  const etat = { filANous: true };
  const deps: WorkflowExecutorDeps = {
    ...depsInertes,
    estDesabonne: jamaisDesabonne,
    aAccordMarketing: toujoursDAccord,
    getGraph: async () => graph,
    mbaActifPour: async () => opts.mbaActif === true,
    mayAct: async () => etat.filANous,
    applyTag: async (_t, _w, tag) => { tags.push(tag); },
    setField: async () => {},
    removeTag: async () => {},
    clearField: async () => {},
    sendTemplate: async () => ({ messageId: 'wamid.1' }),
    sendQuickMessage: async () => {},
    sendFlow: async () => {},
    sendQuestion: async () => {},
    recordNodeEvent: async (e) => { mesures.push({ kind: e.kind, ...(e.handle ? { handle: e.handle } : {}) }); },
    now: () => 1_000,
    runs: avecGardesDEtatInertes({
      start: async (_t: string, _w: string, waId: string, _c: string | null, state: RunState) => {
        etats.push({ ...state });
        run = {
          id: 'run-1', tenantId: 't1', workflowId: 'w1', waId, currentNode: state.currentNode ?? null, status: state.status as 'waiting',
          lastMessageId: null, channel: 'whatsapp', grapheFige: null, neEnMasse: false, exigeAccordMarketing: false,
          evenement: opts.evenement ? { origine: 'shopify:x', variables: {}, messageId: 'wamid.1', noeudDepart: 't' } : null,
        };
        return { id: 'run-1' };
      },
      setState: async (_id: string, state: RunState) => {
        etats.push({ ...state });
        if (run) run = { ...run, currentNode: state.currentNode ?? null, status: state.status as 'waiting', lastMessageId: state.lastMessageId ?? run.lastMessageId };
      },
      closeActiveByWaId: async () => [],
      findWaitingByWaId: async () => (run && run.status === 'waiting' ? run : null),
      findWaitingSurBloc: async (_t: string, _w: string, workflowId: string, nodeId: string) =>
        (run && run.status === 'waiting' && run.workflowId === workflowId && run.currentNode === nodeId ? run : null),
    }),
  };
  const executor = new WorkflowExecutor(deps);
  return { executor, tags, etats, mesures, run: () => run, set filANous(v: boolean) { etat.filANous = v; } };
}

async function demarrer(m: ReturnType<typeof monter>, g: WorkflowGraph): Promise<void> {
  await m.executor.demarrer('campagne_scenario', 't1', 'w1', g, { waId: WA, contactId: 'c1' });
}

describe('sortie « A cliqué sur le lien » : le moteur', () => {
  it('🔴 aucune suite ne prend la sortie de clic, même placée en premier', () => {
    // Sans ça, un bloc traversé en passe-plat enverrait le contact dans la branche du clic sans qu'il ait rien fait.
    const g = graphe();
    expect(nextNode(g, 't')).toBe('apresEcrit');
    expect(nextNodeHorsTimeout(g, 't')).toBe('apresEcrit');
    expect(nextNodeSansHandle(g, 't')).toBe('apresEcrit');
  });

  it('un bouton lien libellé fait attendre le bloc : c’est ce qui rend le clic utile', () => {
    // La règle n'est pas nouvelle, mais toute la sortie repose dessus : si le bloc n'attendait pas, il n'y aurait
    // aucun parcours à réveiller quand le clic arrive.
    expect(walk(graphe(), 't', undefined, { mbaActif: true }).rest).toEqual({ status: 'waiting', nodeId: 't' });
  });
});

describe('sortie « A cliqué sur le lien » : le clic', () => {
  it('🔴 le clic fait partir le parcours par sa branche, et pas par « toute autre réponse »', async () => {
    const g = graphe();
    const m = monter(g, { mbaActif: true });
    await demarrer(m, g);
    expect(m.etats.at(-1)).toMatchObject({ currentNode: 't', status: 'waiting' });

    expect(await m.executor.lienTraceClique('t1', WA, CODE, CIBLE)).toBe(true);
    expect(m.tags).toEqual(['clic']);
  });

  it('🔴 un clic n’est PAS une réponse du contact : aucune mesure de réponse', async () => {
    // Le dépôt sépare délibérément « a cliqué sur le lien » (`url_click`, compté par la redirection) de « a tapé Oui »
    // (`reply_button`). Mesurer le réveil ici gonflerait les réponses du bloc d'un geste qui n'en est pas une.
    const g = graphe();
    const m = monter(g, { mbaActif: true });
    await demarrer(m, g);
    await m.executor.lienTraceClique('t1', WA, CODE, CIBLE);
    expect(m.mesures.filter((x) => x.kind === 'reply_button' || x.kind === 'reply_text')).toEqual([]);
    // Et la garde n'a pas simplement tout éteint : l'envoi du template, lui, s'est bien mesuré.
    expect(m.mesures.map((x) => x.kind)).toContain('sent');
  });

  it('un clic rejoué ne rejoue pas la branche', async () => {
    const g = graphe();
    const m = monter(g, { mbaActif: true });
    await demarrer(m, g);
    await m.executor.lienTraceClique('t1', WA, CODE, CIBLE);
    await m.executor.lienTraceClique('t1', WA, CODE, CIBLE);
    expect(m.tags).toEqual(['clic']);
  });

  it('🔴 sortie non branchée : rien ne bouge, le parcours attend toujours une réponse écrite', async () => {
    // C'est le comportement d'avant cette sortie, et il doit rester intact pour les scénarios déjà en production.
    const g = graphe({ clicBranche: false });
    const m = monter(g, { mbaActif: true });
    await demarrer(m, g);
    expect(await m.executor.lienTraceClique('t1', WA, CODE, CIBLE)).toBe(false);
    expect(m.tags).toEqual([]);
    expect(m.run()).toMatchObject({ currentNode: 't', status: 'waiting' });
  });

  it('🔴 le clic d’un AUTRE bouton ne prend pas cette branche', async () => {
    // La sortie porte le rang du bouton chez Meta : un deuxième lien ne doit pas hériter de la branche du premier.
    const g = graphe({ rang: 1 });
    const m = monter(g, { mbaActif: true });
    await demarrer(m, g);
    expect(await m.executor.lienTraceClique('t1', WA, CODE, CIBLE)).toBe(false);
    expect(m.tags).toEqual([]);
  });

  it('🔴 le clic sur le lien d’un AUTRE modèle ne fait pas avancer ce parcours', async () => {
    // Un lien reçu dans un message plus ancien, ou par une campagne : le parcours attend tout autre chose.
    const g = graphe();
    const m = monter(g, { mbaActif: true });
    await demarrer(m, g);
    expect(await m.executor.lienTraceClique('t1', WA, CODE, { ...CIBLE, templateName: 'autre_modele' })).toBe(false);
    expect(await m.executor.lienTraceClique('t1', WA, CODE, { ...CIBLE, langue: 'en' })).toBe(false);
    expect(m.tags).toEqual([]);
  });

  it('🔴 DÉCISION : le clic ne prouve pas de QUEL envoi il vient, et on l’accepte', async () => {
    // Un code de lien tracé est alloué par (espace, modèle, langue, carte, rang) et RÉUTILISÉ à chaque envoi : il ne
    // porte aucune trace du message. Un contact qui remonte son fil et appuie sur le bouton d'un envoi plus ancien du
    // MÊME modèle (une campagne de lundi) fait donc avancer le parcours qui attend aujourd'hui sur ce bloc. La parade
    // des réponses rapides (`messageCite`) est hors de portée ici. Ce test épingle le choix : s'il tombe un jour, c'est
    // que quelqu'un a resserré la garde, et il devra le faire exprès.
    const g = graphe();
    const m = monter(g, { mbaActif: true });
    await demarrer(m, g);
    // Le même code que celui de n'importe quel autre envoi de ce modèle : rien ne les distingue.
    expect(await m.executor.lienTraceClique('t1', WA, 'zz99zz99zz99', CIBLE)).toBe(true);
    expect(m.tags).toEqual(['clic']);
  });

  it('le fil tenu par un opérateur ou par l’agent de Meta : on n’écrit pas dessus', async () => {
    const g = graphe();
    const m = monter(g, { mbaActif: true });
    await demarrer(m, g);
    m.filANous = false;
    expect(await m.executor.lienTraceClique('t1', WA, CODE, CIBLE)).toBe(false);
    expect(m.tags).toEqual([]);
  });

  it('aucun parcours en attente : le clic ne réveille rien', async () => {
    const g = graphe();
    const m = monter(g, { mbaActif: true });
    expect(await m.executor.lienTraceClique('t1', WA, CODE, CIBLE)).toBe(false);
    expect(m.tags).toEqual([]);
  });
});
