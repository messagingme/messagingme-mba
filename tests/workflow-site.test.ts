import { jamaisDAccord, jamaisDesabonne, toujoursDAccord, toujoursDesabonne } from './consentement';
import { avecGardesDEtatInertes, depsInertes, aucunJetonRcs, filRcsNonJournalise } from './executeur-inerte';
import { describe, it, expect } from 'vitest';
import { WorkflowExecutor } from '../src/workflow/executor';
import type { WorkflowExecutorDeps } from '../src/workflow/executor';
import type { WorkflowGraph, WorkflowNodeType } from '../src/workflow/graph';
import type { RunState, WorkflowRunRow } from '../src/workflow/run-store.pg';
import { estAdresseDeVisiteur } from '../src/crm/identity';
import { RcsSender } from '../src/rcs/sender';
import { Reachability } from '../src/rcs/reachability';
import { FakeRcsProvider } from '../src/rcs/fake';

/**
 * LE MÊME SCÉNARIO SUR WHATSAPP ET SUR LE CHAT DU SITE (live chat, lot 1).
 *
 * La promesse faite au client : un scénario écrit pour WhatsApp se joue tel quel pour un visiteur de son site. Le premier
 * essai la prouve bout à bout, les suivants prennent une par une les règles qui n'existent QUE sur WhatsApp (la fenêtre de
 * 24 h, l'accord marketing, le numéro relié, l'agent de Meta) : posées contre le visiteur, elles ne doivent rien retenir,
 * et chacune a son témoin sur WhatsApp, où elle retient toujours.
 */
const CLIENT = '33600000001';
const VISITEUR = 'site_0123456789abcdef0123456789abcdef';

const n = (id: string, type: WorkflowNodeType, data: Record<string, unknown> = {}) => ({ id, type, position: { x: 0, y: 0 }, data });
const e = (source: string, target: string, sourceHandle?: string) =>
  ({ id: `${source}-${sourceHandle ?? 'suite'}-${target}`, source, target, ...(sourceHandle ? { sourceHandle } : {}) });

/** Un message à boutons, une étiquette, une question à menu, un modèle Marketing, une attente, un message, l'équipe. */
const COMPLET: WorkflowGraph = {
  nodes: [
    n('accueil', 'quick_message', { body: 'Bonjour, que cherchez-vous ?', quickReplies: ['Un devis', 'Rien'] }),
    n('etiquette', 'tag', { tag: 'devis' }),
    n('question', 'question', { body: 'Pour quand ?', buttonLabel: 'Choisir', rows: [{ title: 'Ce mois-ci' }, { title: 'Plus tard' }] }),
    n('offre', 'template', { templateName: 'offre_rentree', language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Je la prends' }] }),
    n('pause', 'wait', { delay: 1, unit: 'hours' }),
    n('merci', 'quick_message', { body: 'Votre conseiller arrive.' }),
    n('equipe', 'inbox'),
  ],
  edges: [
    e('accueil', 'etiquette', 'btn:0'), e('etiquette', 'question'), e('question', 'offre', 'row:1'), e('offre', 'pause', 'btn:0'),
    e('pause', 'merci'), e('merci', 'equipe'),
  ],
};

function monter(graphe: WorkflowGraph, over: Partial<WorkflowExecutorDeps> = {}) {
  let run: WorkflowRunRow | null = null;
  /** Ce que la personne reçoit et ce que l'espace en garde, dans l'ordre : c'est ce que les deux canaux doivent partager. */
  const trace: string[] = [];
  const versLeRobotDeMeta: string[] = [];
  const poser = (state: RunState) => {
    if (run) run = { ...run, ...state, lastMessageId: state.lastMessageId ?? run.lastMessageId };
  };
  const deps: WorkflowExecutorDeps = {
    ...depsInertes,
    estDesabonne: jamaisDesabonne,
    aAccordMarketing: toujoursDAccord,
    runs: avecGardesDEtatInertes({
      start: async (
        tenantId: string, workflowId: string, waId: string, contactId: string | null, state: RunState, grapheFige: WorkflowGraph | null,
        exigeAccordMarketing: boolean,
      ) => {
        run = { id: 'r1', workflowId, tenantId, waId, contactId, lastMessageId: null, grapheFige, neEnMasse: false, exigeAccordMarketing, evenement: null, ...state };
        return { id: 'r1' };
      },
      findWaitingByWaId: async () => (run?.status === 'waiting' ? run : null),
      setState: async (_id: string, state: RunState) => { poser(state); },
      closeActiveByWaId: async () => [],
    }),
    getGraph: async () => graphe,
    applyTag: async (_t, _w, tag) => { trace.push(`étiquette ${tag}`); },
    setField: async () => {},
    removeTag: async () => {},
    clearField: async () => {},
    sendTemplate: async (_t, _w, nom) => { trace.push(`modèle ${nom}`); },
    sendQuickMessage: async (_t, _w, corps, boutons) => { trace.push(`message ${corps} [${boutons.map((b) => b.text).join(', ')}]`); },
    sendFlow: async () => { trace.push('formulaire'); },
    sendQuestion: async (_t, _w, corps, _b, lignes) => { trace.push(`question ${corps} [${lignes.map((l) => l.title).join(', ')}]`); },
    recordNodeEvent: async (m) => { trace.push(`mesure ${m.kind} ${m.nodeId}${m.handle ? ` ${m.handle}` : ''}`); },
    escalateToHuman: async () => { trace.push('équipe'); },
    releaseToMba: async (_t, w) => { versLeRobotDeMeta.push(`fil rendu ${w}`); },
    transmettreHorsParcours: async (_t, w) => { versLeRobotDeMeta.push(`message transmis ${w}`); },
    confierAuRepondeur: async (_t, _w, messageId) => { trace.push(`répondeur ${messageId}`); },
    // Ce que répond la base (`getWindowOpenByWaIds`) quand personne n'a écrit depuis 24 h.
    isWindowOpen: async (_t, w) => estAdresseDeVisiteur(w),
    now: () => 1_000_000,
    ...over,
  };
  const ex = new WorkflowExecutor(deps);
  return {
    ex, trace, versLeRobotDeMeta,
    etat: () => run,
    demarrer: (waId: string, o: { type?: 'automatisme_ordinaire' | 'inbox'; fenetreOuverte?: boolean } = {}) =>
      ex.demarrer(o.type ?? 'automatisme_ordinaire', 't1', 'w1', graphe, { waId, contactId: 'c1' }, { depuis: 'entree', fenetreOuverte: o.fenetreOuverte ?? true }),
    reveiller: () => ex.resume({ ...run!, evenement: null }),
  };
}

describe('le même scénario, un client WhatsApp et un visiteur du site', () => {
  async function jouer(waId: string, over: Partial<WorkflowExecutorDeps> = {}) {
    const p = monter(COMPLET, over);
    const canaux: Array<string | undefined> = [];
    const noter = () => { canaux.push(p.etat()?.channel); };
    expect(await p.demarrer(waId)).toBe(true);
    noter();
    await p.ex.advance('t1', waId, 'm1', 'btn:0');
    noter();
    await p.ex.advance('t1', waId, 'm2', 'row:1');
    noter();
    await p.ex.advance('t1', waId, 'm3', 'btn:0');
    noter();
    await p.reveiller();
    return { trace: p.trace, canaux };
  }

  it('🔴 traversent les mêmes blocs, reçoivent les mêmes messages et finissent au même endroit', async () => {
    const client = await jouer(CLIENT, { isWindowOpen: async () => true });
    // Contre le visiteur, tout ce qui retient un envoi WhatsApp : aucun accord, un modèle Marketing, un numéro coupé, et
    // l'agent de Meta pour répondeur.
    const visiteur = await jouer(VISITEUR, {
      aAccordMarketing: jamaisDAccord, categorieDuModele: async () => 'marketing',
      verifierNumeroWhatsApp: async () => { throw new Error('numéro délié'); },
      mbaActifPour: async () => true,
    });
    expect(visiteur.trace).toEqual(client.trace);
    expect(client.trace.filter((t) => !t.startsWith('mesure'))).toEqual([
      'message Bonjour, que cherchez-vous ? [Un devis, Rien]', 'étiquette devis', 'question Pour quand ? [Ce mois-ci, Plus tard]',
      'modèle offre_rentree', 'message Votre conseiller arrive. []', 'équipe',
    ]);
    // Le parcours porte son canal à chaque arrêt : c'est lui que la réponse suivante doit rencontrer.
    expect(client.canaux).toEqual(['whatsapp', 'whatsapp', 'whatsapp', 'whatsapp']);
    expect(visiteur.canaux).toEqual(['site', 'site', 'site', 'site']);
  });
});

describe('ce qui n’existe que sur WhatsApp ne retient pas un visiteur', () => {
  const MODELE: WorkflowGraph = { nodes: [n('offre', 'template', { templateName: 'offre_rentree', language: 'fr' })], edges: [] };
  const MESSAGE: WorkflowGraph = { nodes: [n('bonjour', 'quick_message', { body: 'Bonjour' })], edges: [] };

  it('l’accord marketing : le modèle s’affiche à un visiteur, il ne part pas à un client sans accord', async () => {
    const over = { aAccordMarketing: jamaisDAccord, categorieDuModele: async () => 'marketing' };
    const visiteur = monter(MODELE, over);
    await visiteur.demarrer(VISITEUR);
    expect(visiteur.trace).toContain('modèle offre_rentree');
    const client = monter(MODELE, over);
    await client.demarrer(CLIENT);
    expect(client.trace).not.toContain('modèle offre_rentree');
  });

  it('la fenêtre de 24 h : un opérateur lance un scénario vers un visiteur quand il veut', async () => {
    const visiteur = monter(MESSAGE);
    expect(await visiteur.demarrer(VISITEUR, { type: 'inbox', fenetreOuverte: false })).toBe(true);
    expect(visiteur.trace).toContain('message Bonjour []');
    const client = monter(MESSAGE);
    expect(String(await client.demarrer(CLIENT, { type: 'inbox', fenetreOuverte: false }))).toContain('24 h');
    expect(client.trace).toEqual([]);
  });

  it('le numéro coupé : le site répond encore, WhatsApp s’arrête avant tout effet', async () => {
    const over = { verifierNumeroWhatsApp: async () => { throw new Error('numéro délié'); } };
    const visiteur = monter(MESSAGE, over);
    await visiteur.demarrer(VISITEUR);
    expect(visiteur.trace).toContain('message Bonjour []');
    const client = monter(MESSAGE, over);
    await expect(client.demarrer(CLIENT)).rejects.toThrow('numéro délié');
    expect(client.trace).toEqual([]);
  });

  it('🔴 l’agent de Meta : il ne reçoit jamais un visiteur, dont la question va au répondeur de l’espace', async () => {
    const choix: WorkflowGraph = { nodes: [n('accueil', 'quick_message', { body: 'Bonjour', quickReplies: ['Un devis'] })], edges: [] };
    const visiteur = monter(choix, { mbaActifPour: async () => true });
    await visiteur.demarrer(VISITEUR);
    await visiteur.ex.advance('t1', VISITEUR, 'm1', null);
    expect(visiteur.versLeRobotDeMeta).toEqual([]);
    expect(visiteur.trace.at(-1)).toBe('répondeur m1');
    // Le témoin : la même réponse « à côté » d'un client WhatsApp part bien à l'agent de Meta.
    const client = monter(choix, { mbaActifPour: async () => true, isWindowOpen: async () => true });
    await client.demarrer(CLIENT);
    await client.ex.advance('t1', CLIENT, 'm1', null);
    expect(client.versLeRobotDeMeta).toEqual([`fil rendu ${CLIENT}`, `message transmis ${CLIENT}`]);
  });

  it('🔴 un modèle sans bouton, selon qui répond aux clients : les mêmes blocs sur les deux canaux', async () => {
    const graphe: WorkflowGraph = {
      nodes: [n('offre', 'template', { templateName: 'offre_rentree', language: 'fr' }), n('etiquette', 'tag', { tag: 'relancé' })],
      edges: [e('offre', 'etiquette')],
    };
    for (const [actif, attendu] of [[true, ['modèle offre_rentree', 'étiquette relancé']], [false, ['modèle offre_rentree']]] as const) {
      for (const waId of [CLIENT, VISITEUR]) {
        const p = monter(graphe, { mbaActifPour: async () => actif, isWindowOpen: async () => true });
        await p.demarrer(waId);
        expect(p.trace.filter((x) => !x.startsWith('mesure')).sort(), `${waId} ${actif}`).toEqual([...attendu].sort());
      }
    }
  });

  it('🔴 « En cas d’échec » branché : aucun accusé ne vient du site, le visiteur ne l’attend pas', async () => {
    const graphe: WorkflowGraph = {
      nodes: [
        n('offre', 'template', { templateName: 'offre_rentree', language: 'fr' }), n('rate', 'tag', { tag: 'raté' }), n('suite', 'tag', { tag: 'suite' }),
      ],
      edges: [e('offre', 'rate', 'non_livre'), e('offre', 'suite')],
    };
    const jouer = async (waId: string, actif: boolean) => {
      const p = monter(graphe, { mbaActifPour: async () => actif, isWindowOpen: async () => true });
      await p.demarrer(waId);
      return p;
    };
    const etiquettes = (p: { trace: string[] }) => p.trace.filter((x) => x.startsWith('étiquette'));
    expect(etiquettes(await jouer(VISITEUR, true))).toEqual(['étiquette suite']);
    // Le témoin : un client WhatsApp attend, lui, que Meta dise si le modèle est livré.
    expect(etiquettes(await jouer(CLIENT, true))).toEqual([]);
    // Quand personne d'autre ne répond, les deux attendent la réponse du contact, comme sur tout modèle.
    const p = await jouer(VISITEUR, false);
    expect(etiquettes(p)).toEqual([]);
    await p.ex.advance('t1', VISITEUR, 'm1', null);
    expect(etiquettes(p)).toEqual(['étiquette suite']);
  });

  it('un formulaire que le site n’affiche pas passe la conversation à l’équipe, qui que ce soit qui réponde aux clients', async () => {
    const graphe: WorkflowGraph = {
      nodes: [
        n('accueil', 'quick_message', { body: 'Bonjour', quickReplies: ['Un devis'] }),
        n('devis', 'flow', { flowId: '12', body: 'Vos coordonnées', cta: 'Remplir' }), n('merci', 'tag', { tag: 'rempli' }),
      ],
      edges: [e('accueil', 'devis', 'btn:0'), e('devis', 'merci')],
    };
    for (const actif of [true, false]) {
      const p = monter(graphe, { mbaActifPour: async () => actif, sendFlow: async () => 'le chat du site n’affiche pas un formulaire écrit en JSON ou créé dans WhatsApp Manager' });
      await p.demarrer(VISITEUR);
      await p.ex.advance('t1', VISITEUR, 'm1', 'btn:0');
      expect(p.trace.at(-1), String(actif)).toBe('équipe');
      expect(p.trace, String(actif)).not.toContain('étiquette rempli');
    }
  });

  it('un clic sur un lien suivi du modèle prend sa sortie, sur le canal du visiteur', async () => {
    const graphe: WorkflowGraph = {
      nodes: [
        n('offre', 'template', { templateName: 'offre_rentree', language: 'fr', templateButtons: [{ type: 'URL', text: 'Voir', url: 'https://exemple.fr/{{1}}' }] }),
        n('vu', 'tag', { tag: 'a cliqué' }),
      ],
      edges: [e('offre', 'vu', 'clic:btn:0')],
    };
    for (const waId of [CLIENT, VISITEUR]) {
      const p = monter(graphe, { isWindowOpen: async () => true });
      await p.demarrer(waId);
      expect(await p.ex.lienTraceClique('t1', waId, 'ab12cd34ef56', { templateName: 'offre_rentree', langue: 'fr', cardIndex: null, buttonIndex: 0 }), waId).toBe(true);
      expect(p.trace, waId).toContain('étiquette a cliqué');
    }
  });

  it('🔴 un bloc agent IA ouvre sa session et prend la parole, comme sur WhatsApp', async () => {
    const graphe: WorkflowGraph = {
      nodes: [n('accueil', 'quick_message', { body: 'Bonjour', quickReplies: ['Une question'] }), n('ia', 'agent', { agentId: 'agent-1' })],
      edges: [e('accueil', 'ia', 'btn:0')],
    };
    const jouer = async (waId: string) => {
      const tours: unknown[] = [];
      const p = monter(graphe, {
        isWindowOpen: async () => true,
        agentSessions: { byRun: async () => null, open: async (s: { agentId: string; nodeId: string }) => ({ id: `session ${s.agentId} ${s.nodeId}`, tours: 0 }) } as unknown as WorkflowExecutorDeps['agentSessions'],
        enqueueAgentTurn: async ({ waId: _w, ...tour }) => { tours.push(tour); },
      });
      await p.demarrer(waId);
      await p.ex.advance('t1', waId, 'm1', 'btn:0');
      return { tours, etat: p.etat() };
    };
    const [client, visiteur] = [await jouer(CLIENT), await jouer(VISITEUR)];
    expect(client.tours).toEqual([expect.objectContaining({ sessionId: 'session agent-1 ia', raison: 'demarrage' })]);
    expect(visiteur.tours).toEqual(client.tours);
    expect([client.etat?.channel, visiteur.etat?.channel]).toEqual(['whatsapp', 'site']);
    expect(visiteur.etat).toMatchObject({ status: 'waiting', currentNode: 'ia' });
  });

  it('🔴 le message que le scénario finit sans lui répondre va au répondeur de l’espace, comme sur WhatsApp', async () => {
    const graphe: WorkflowGraph = {
      nodes: [n('accueil', 'quick_message', { body: 'Bonjour', quickReplies: ['Un devis'] }), n('etiquette', 'tag', { tag: 'autre demande' })],
      edges: [e('accueil', 'etiquette')],
    };
    for (const waId of [VISITEUR, CLIENT]) {
      const p = monter(graphe, { isWindowOpen: async () => true });
      await p.demarrer(waId);
      await p.ex.advance('t1', waId, 'm1', null);
      expect(p.trace.slice(-2), waId).toEqual(['étiquette autre demande', 'répondeur m1']);
    }
  });
});

describe('ce qui vaut pour tout le monde vaut pour un visiteur', () => {
  it('🔴 un contact bloqué ne reçoit rien, visiteur compris', async () => {
    const p = monter(COMPLET, { estDesabonne: toujoursDesabonne });
    await p.demarrer(VISITEUR);
    expect(p.trace.filter((t) => t.startsWith('message') || t.startsWith('modèle') || t.startsWith('question'))).toEqual([]);
  });

  it('un bloc RCS n’envoie rien à un visiteur et prend sa sortie « non joignable »', async () => {
    const graphe: WorkflowGraph = {
      nodes: [
        n('rcs', 'rcs_message', { text: 'Bonjour en RCS' }), n('lu', 'tag', { tag: 'rcs' }), n('repli', 'quick_message', { body: 'Bonjour' }),
      ],
      edges: [e('rcs', 'lu', 'sent'), e('rcs', 'repli', 'unreachable')],
    };
    const fournisseur = new FakeRcsProvider();
    const p = monter(graphe, {
      rcs: {
        sender: new RcsSender(fournisseur, new Reachability(fournisseur, { get: async () => null, put: async () => {} }), { isOptedOut: async () => false }),
        agentIdFor: async () => 'agent-1', recordOutbound: filRcsNonJournalise, jetonPour: aucunJetonRcs,
      },
    });
    await p.demarrer(VISITEUR);
    expect(fournisseur.sent).toEqual([]);
    expect(p.trace.filter((t) => !t.startsWith('mesure'))).toEqual(['message Bonjour []']);
  });
});
