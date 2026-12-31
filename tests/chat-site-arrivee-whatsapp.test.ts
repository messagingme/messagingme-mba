import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { relierLesSuites, reposerLesQuestions, type DepsArriveeSurWhatsapp } from '../src/chat-site/arrivee-whatsapp';
import type { SuiteReliee } from '../src/chat-site/suite.pg';
import { handleWebhookJob } from '../src/webhooks/handler';
import type { WorkflowGraph } from '../src/workflow/graph';
import type { DemandeSuiteDuSite } from '../src/workflow/lancements';
import type { WorkflowRunRow } from '../src/workflow/run-store.pg';
import { aucunStop } from './consentement';
import {
  agentEteintALArrivee, aucuneArriveePub, aucuneCorrectionDuDetenteur, aucuneCoupureCoexistence, aucunEchoCoexistence, aucunNumeroDelie,
  aucunRoutagePub, aucunSignalReponse, entrantsDe,
} from './webhook-fixtures';

/**
 * LE VISITEUR DU SITE QUI ÉCRIT SUR WHATSAPP AVEC SON CODE (`src/chat-site/arrivee-whatsapp.ts`) : quel message le relie, qui tient alors la
 * conversation, et ce que la réception en fait. La réunion elle-même se prouve sur une vraie base (`chat-site-suites.integration.test.ts`).
 */
const T = 't1';
const W = '33633000002';
const V = `site_${'a1'.repeat(16)}`;
const SUITE = 'Je continue ici ma conversation (K7P2-QX9M)';
const CODE = 'k7p2qx9m';

const texte = (id: string, body: string, from = W) => ({ id, from, type: 'text', text: { body } });
const recu = (messages: object[], field = 'messages') => ({ entry: [{ changes: [{ field, value: { metadata: { phone_number_id: 'pn1' }, messages } }] }] });

const graphe = (texteDuBloc = 'Quelle taille ?'): WorkflowGraph => ({
  nodes: [
    { id: 'q', type: 'question', position: { x: 0, y: 0 }, data: { body: texteDuBloc } },
    { id: 'ia', type: 'agent', position: { x: 0, y: 0 }, data: { agentId: 'a1' } },
  ],
  edges: [],
});
const run = (sur: Partial<WorkflowRunRow> = {}): WorkflowRunRow => ({
  id: 'r1', workflowId: 'wf1', tenantId: T, waId: W, contactId: 'c1', currentNode: 'q', status: 'waiting', lastMessageId: 'site:1', channel: 'whatsapp',
  grapheFige: null, exigeAccordMarketing: true, neEnMasse: false, evenement: null, ...sur,
});

let journal: MockInstance[];
beforeEach(() => { journal = (['log', 'warn', 'error'] as const).map((n) => vi.spyOn(console, n).mockImplementation(() => {})); });
afterEach(() => { vi.restoreAllMocks(); });
const lignes = (): string => journal.flatMap((j) => j.mock.calls.flat()).join('\n');

function banc(o: { suite?: SuiteReliee | null | Error; run?: WorkflowRunRow | null; publie?: WorkflowGraph | null; issue?: true | string | Error; geste?: Error } = {}) {
  const gestes: string[] = [];
  const lances: DemandeSuiteDuSite[] = [];
  const relier = vi.fn(async () => {
    if (o.suite instanceof Error) throw o.suite;
    return o.suite === undefined ? { visiteurId: V, runId: 'r1', equipe: false } : o.suite;
  });
  const geste = async (nom: string): Promise<void> => { gestes.push(nom); if (o.geste) throw o.geste; };
  const deps: DepsArriveeSurWhatsapp = {
    suites: { relier },
    fil: {
      reprendreLaMain: async (_t, w) => { await geste(`l’équipe garde ${w}`); return 'pris'; },
      reprendrePourLApp: async (_t, w, opts) => { await geste(`nous prenons ${w}${opts?.saufOperateur ? ', jamais à un opérateur' : ''}`); return true; },
    },
    runs: {
      byId: async () => (o.run === undefined ? run() : o.run),
      closeOrdinairesByWaId: async (_t, w) => { gestes.push(`parcours clos de ${w}`); return ['r1']; },
    },
    graphePublie: async () => (o.publie === undefined ? graphe() : o.publie),
    lancer: async (d) => {
      lances.push(d);
      if (o.issue instanceof Error) throw o.issue;
      return o.issue ?? true;
    },
  };
  return { deps, relier, gestes, lances };
}

describe('quel message relie un visiteur du site à son numéro', () => {
  const espace = vi.fn(async (): Promise<string | null> => T);
  beforeEach(() => { espace.mockReset().mockResolvedValue(T); });

  it('🔴 un texte qui porte un code, dans l’espace du numéro qui le reçoit', async () => {
    const b = banc();
    const reliees = await relierLesSuites(recu([texte('wamid.1', SUITE)]), espace, b.deps);
    expect(b.relier.mock.calls).toEqual([[T, CODE, { waId: W, messageId: 'wamid.1' }]]);
    expect([...reliees]).toEqual([['wamid.1', { visiteurId: V, runId: 'r1', equipe: false }]]);
  });

  it('🔴 un message ordinaire ne coûte aucune lecture ; ni une légende ni un bouton ne portent un code', async () => {
    const b = banc();
    const messages = [
      texte('wamid.1', 'bonjour'), texte('wamid.2', 'test-a7k2m9p3'),
      { id: 'wamid.3', from: W, type: 'image', image: { id: 'm1', mime_type: 'image/png', caption: SUITE } },
      { id: 'wamid.4', from: W, type: 'button', button: { text: SUITE, payload: SUITE } },
    ];
    expect((await relierLesSuites(recu(messages), espace, b.deps)).size).toBe(0);
    expect([espace.mock.calls, b.relier.mock.calls]).toEqual([[], []]);
  });

  it('un numéro inconnu, un code inconnu ou périmé : rien n’est relié, et le code ne s’écrit pas au journal', async () => {
    const b = banc({ suite: null });
    expect((await relierLesSuites(recu([texte('wamid.1', SUITE)]), espace, b.deps)).size).toBe(0);
    espace.mockResolvedValue(null);
    expect((await relierLesSuites(recu([texte('wamid.2', SUITE)]), espace, b.deps)).size).toBe(0);
    expect(b.relier).toHaveBeenCalledTimes(1);
    expect(b.gestes).toEqual([]);
    expect(lignes()).toContain('suite_du_site_inconnue');
    expect(lignes().toLowerCase()).not.toMatch(/k7p2-?qx9m/);
  });

  it('🔴 une panne ne fait jamais échouer la réception, ni ne prive le message suivant', async () => {
    const b = banc({ suite: new Error('base coupée') });
    expect((await relierLesSuites(recu([texte('wamid.1', SUITE)]), espace, b.deps)).size).toBe(0);
    espace.mockRejectedValueOnce(new Error('base coupée'));
    const c = banc();
    expect([...(await relierLesSuites(recu([texte('wamid.1', SUITE), texte('wamid.2', SUITE)]), espace, c.deps)).keys()]).toEqual(['wamid.2']);
    expect(lignes()).toContain('suite_du_site_impossible');
    expect(lignes().toLowerCase()).not.toMatch(/k7p2-?qx9m/);
  });

  it('🔴 une seule voix : le numéro quitte la liste de l’agent de Meta quand l’équipe ou un scénario tenait la conversation', async () => {
    const gestesPour = async (suite: SuiteReliee) => {
      const b = banc({ suite });
      await relierLesSuites(recu([texte('wamid.1', SUITE)], 'standby'), espace, b.deps);
      return b.gestes;
    };
    expect(await gestesPour({ visiteurId: V, runId: null, equipe: true })).toEqual([`l’équipe garde ${W}`]);
    expect(await gestesPour({ visiteurId: V, runId: 'r1', equipe: true })).toEqual([`l’équipe garde ${W}`]);
    expect(await gestesPour({ visiteurId: V, runId: 'r1', equipe: false })).toEqual([`nous prenons ${W}, jamais à un opérateur`]);
    expect(await gestesPour({ visiteurId: V, runId: null, equipe: false })).toEqual([]);
  });

  it('Meta injoignable : la conversation est reliée quand même', async () => {
    const b = banc({ geste: new Error('Meta injoignable') });
    expect((await relierLesSuites(recu([texte('wamid.1', SUITE)]), espace, b.deps)).size).toBe(1);
  });
});

describe('la question restée sur le site', () => {
  const RELIEE: SuiteReliee = { visiteurId: V, runId: 'r1', equipe: false };
  const reposer = async (b: ReturnType<typeof banc>, suite: SuiteReliee = RELIEE) =>
    [...(await reposerLesQuestions(await entrantsDe(recu([texte('wamid.1', SUITE), texte('wamid.2', 'et aussi…')])), new Map([['wamid.1', suite]]), b.deps))];

  it('🔴 elle est reposée au même bloc, avec la garde du parcours, et le message qui l’a demandée n’y répond pas', async () => {
    const b = banc();
    expect(await reposer(b)).toEqual(['wamid.1']);
    expect(b.lances).toEqual([{
      type: 'suite_du_site', tenantId: T, workflowId: 'wf1', waId: W, graphe: graphe(), noeudId: 'q', messageDeclencheur: 'wamid.1',
      exigeAccordMarketing: true, evenement: null,
    }]);
    expect(b.gestes).toEqual([]);
  });

  it('un parcours qui joue une version figée garde la sienne', async () => {
    const b = banc({ run: run({ grapheFige: graphe('Version du visiteur') }) });
    await reposer(b);
    expect(b.lances[0]?.graphe).toEqual(graphe('Version du visiteur'));
  });

  it('🔴 rien à reposer : l’équipe tient la conversation, aucun parcours, un agent IA qui répondra, une Attente qui dort', async () => {
    for (const [b, suite] of [
      [banc(), { ...RELIEE, equipe: true }], [banc(), { ...RELIEE, runId: null }], [banc({ run: run({ currentNode: 'ia' }) }), RELIEE],
      [banc({ run: run({ status: 'sleeping' }) }), RELIEE], [banc({ run: null }), RELIEE],
    ] as const) {
      expect(await reposer(b, suite)).toEqual([]);
      expect([b.lances, b.gestes]).toEqual([[], []]);
    }
  });

  it('🔴 redélivré par Meta, le message ne la repose pas une seconde fois et n’y répond pas non plus', async () => {
    for (const status of ['done', 'inbox'] as const) {
      const b = banc({ run: run({ status, currentNode: null }) });
      expect(await reposer(b)).toEqual(['wamid.1']);
      expect(b.lances).toEqual([]);
    }
  });

  it('🔴 refusée (contact désabonné, numéro suspendu, bloc disparu) : le parcours s’arrête, et le message va à qui répond', async () => {
    for (const b of [banc({ issue: 'ce contact est désabonné' }), banc({ issue: new Error('numéro suspendu') }), banc({ publie: null }), banc({ run: run({ currentNode: 'disparu' }) })]) {
      expect(await reposer(b)).toEqual([]);
      expect(b.gestes).toEqual([`parcours clos de ${W}`]);
      expect(lignes()).toContain('suite_du_site_non_reposee');
    }
  });
});

describe('sa place dans la réception', () => {
  /** La réception entière autour de la reprise ; ce qu'on lit : l'ordre des étapes, et qui a reçu le message. */
  const recevoir = async (b: ReturnType<typeof banc>, message: object) => {
    const ordre: string[] = [];
    const vus = { widget: [] as string[], automations: [] as string[], parcours: [] as string[], repondeur: [] as string[] };
    const noter = (nom: string): void => { if (ordre.at(-1) !== nom) ordre.push(nom); };
    const relier = b.deps.suites.relier;
    await handleWebhookJob(recu([message]), {
      store: { insertEvent: async () => { noter('journal brut'); return true; } },
      inbox: { phoneNumberTenant: async () => T, recordInbound: async () => { noter('écrit'); return { rouverte: false, attenteLevee: false }; } },
      espacesPleins: { refuses: async () => { noter('porte d’un espace plein'); return null; }, prevenir: async () => {} },
      suitesDuSite: {
        ...b.deps, suites: { relier: async (t, c, m) => { noter('reliée'); return relier(t, c, m); } },
        lancer: async (d) => { noter('question reposée'); return b.deps.lancer(d); },
      },
      inboundWidget: async (_t, m) => { vus.widget.push(m.messageId); return false; },
      triggers: { run: async (_t, ev) => { if (ev.kind === 'message') vus.automations.push(ev.messageId ?? 'sans message'); return 0; } },
      workflowAdvance: { advance: async (_t, _w, id) => { vus.parcours.push(id); return false; } },
      remiseMbaEntrant: { remettre: async (_t, _w, contenu) => { vus.repondeur.push(contenu); } },
      inboundOptOut: aucunStop, detenteur: aucuneCorrectionDuDetenteur, listeALArrivee: agentEteintALArrivee, signalReponse: aucunSignalReponse,
      numerosDelies: aucunNumeroDelie, arriveesPub: aucuneArriveePub, routagePub: aucunRoutagePub, echosCoexistence: aucunEchoCoexistence, coupuresCoexistence: aucuneCoupureCoexistence,
    });
    return { ordre, vus };
  };

  it('🔴 relié AVANT la porte d’un espace plein, sa question reposée après l’écriture ; personne d’autre ne prend le message', async () => {
    expect(await recevoir(banc(), texte('wamid.1', SUITE))).toEqual({
      ordre: ['reliée', 'porte d’un espace plein', 'journal brut', 'écrit', 'question reposée'],
      vus: { widget: [], automations: [], parcours: [], repondeur: [] },
    });
  });

  it('🔴 rien à reposer : ni widget ni mot-clé (« conversation »), mais le parcours puis qui répond', async () => {
    const { vus } = await recevoir(banc({ suite: { visiteurId: V, runId: null, equipe: false } }), texte('wamid.1', SUITE));
    expect(vus).toEqual({ widget: [], automations: [], parcours: ['wamid.1'], repondeur: [SUITE] });
  });

  it('🔴 un message ordinaire, ou un code qui ne vaut plus rien, suit toutes les étapes d’avant', async () => {
    const toutes = (contenu: string) => ({ widget: ['wamid.1'], automations: ['wamid.1'], parcours: ['wamid.1'], repondeur: [contenu] });
    expect((await recevoir(banc(), texte('wamid.1', 'bonjour'))).vus).toEqual(toutes('bonjour'));
    expect((await recevoir(banc({ suite: null }), texte('wamid.1', SUITE))).vus).toEqual(toutes(SUITE));
  });

  it('le worker la câble, avec les lancements de production', () => {
    const worker = readFileSync(new URL('../src/worker.ts', import.meta.url), 'utf8');
    expect(worker).toMatch(/suitesDuSite: \{[^}]*lancer: \(d\) => lancements\.lancer\(d\)/s);
  });
});
