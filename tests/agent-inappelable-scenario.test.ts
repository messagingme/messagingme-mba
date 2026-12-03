import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { messageInappelable, type Inappelable } from '../src/agent/catalog';
import { raisonInappelable, type Inappelable as InappelableDeLaConsole } from '../web/lib/api-agent-tools';
import { jamaisDesabonne, toujoursDAccord } from './consentement';
import { avecGardesDEtatInertes, depsInertes } from './executeur-inerte';
import { offresToutOuvert } from './gardes';
import { verrousEnMemoire } from './verrous';
import { WorkflowExecutor, type WorkflowExecutorDeps } from '../src/workflow/executor';
import { creerLancements } from '../src/workflow/lancements';
import type { WorkflowGraph } from '../src/workflow/graph';
import type { WorkflowRow } from '../src/workflow/store.pg';
import { SCENARIO_INCONNU, creerGestesEnvoiAgent } from '../src/agent/gestes-envoi';
import { BLOC_DISPARU } from '../src/mba/outils-maison';

/**
 * L'OUTIL QUI VISE UN SCÉNARIO SUPPRIMÉ OU VIDE (B10, livraison 9f). Relevé à l'essai réel 324 (2026-12-02) : l'outil
 * `essai_7g6_lancer_copie` de l'agent « test », dont le scénario avait été supprimé, n'était dit mort ni par `get_agent`
 * ni par l'onglet Outils. Deux causes de plus à la règle unique (`CAUSE_INAPPELABLE`, prouvée au banc par
 * `tests/integration/agent-catalog.integration.test.ts`) ; ici, les deux textes qui les disent, et le miroir de la console.
 */

/** Toutes les causes, écrites une fois : le type les tient égales à celles du serveur ET à celles du miroir de la console. */
const CAUSES = ['non_activable', 'disparu', 'source_inactive', 'scenario_supprime', 'scenario_non_publie'] as const;
type Egales<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _serveur: Egales<(typeof CAUSES)[number], Inappelable['cause']> = true;
const _console: Egales<(typeof CAUSES)[number], InappelableDeLaConsole['cause']> = true;
void _serveur;
void _console;

describe('les deux causes du scénario visé', () => {
  it('🔴 le texte du serveur (get_agent, le refus d’activation)', () => {
    expect(messageInappelable({ cause: 'scenario_supprime' }, 'mba'))
      .toBe('le scénario que vise cet outil n’existe plus dans les scénarios de cet espace : choisissez-en un autre, ou retirez l’outil');
    expect(messageInappelable({ cause: 'scenario_non_publie' }, 'mba'))
      .toBe('le scénario que vise cet outil est vide ou n’est pas publié : publiez-le, ou choisissez-en un autre');
  });

  it('🔴 le texte de l’onglet Outils, dans les deux langues', () => {
    expect(raisonInappelable({ origin: 'mba', inappelable: { cause: 'scenario_supprime' } })).toEqual({
      fr: 'Le scénario que vise cet outil n’existe plus dans les scénarios de cet espace : choisissez-en un autre (« Modifier »), ou retirez l’outil.',
      en: 'The scenario this tool targets no longer exists among this workspace’s scenarios: pick another one (“Edit”), or remove the tool.',
    });
    expect(raisonInappelable({ origin: 'mba', inappelable: { cause: 'scenario_non_publie' } })).toEqual({
      fr: 'Le scénario que vise cet outil est vide ou n’est pas publié : publiez-le, ou choisissez-en un autre (« Modifier »).',
      en: 'The scenario this tool targets is empty or not published: publish it, or pick another one (“Edit”).',
    });
  });

  it('chaque cause du serveur a son texte, à l’écran comme dans un refus, jamais le texte générique', () => {
    const generique = raisonInappelable({ origin: 'mba', inappelable: { cause: 'cause_de_demain' } as unknown as InappelableDeLaConsole });
    for (const cause of CAUSES) {
      const i = (cause === 'non_activable' ? { cause, detail: 'le paramètre tags est une liste' } : { cause }) as Inappelable;
      expect(messageInappelable(i, 'mba').trim(), cause).not.toBe('');
      const r = raisonInappelable({ origin: 'mba', inappelable: i as InappelableDeLaConsole });
      expect(r?.fr.trim() ?? '', cause).not.toBe('');
      expect(r?.en.trim() ?? '', cause).not.toBe('');
      expect(r?.fr, cause).not.toBe(generique?.fr);
      expect(r?.en, cause).not.toBe(generique?.en);
    }
  });

  /**
   * 🔴 Une cause que la console ne connaît pas encore (relecture de la 9f) : un onglet ouvert avant le push d'une cause
   * neuve, ou un build de la console en retard sur l'API. Le texte rendait `undefined`, et la ligne le lisait (`mort.fr`) :
   * l'onglet Outils plantait.
   */
  it('🔴 une cause inconnue de la console : un texte générique, jamais `undefined`', () => {
    expect(raisonInappelable({ origin: 'mba', inappelable: { cause: 'cause_de_demain' } as unknown as InappelableDeLaConsole }))
      .toEqual({ fr: 'Cet outil n’est pas appelable en ce moment.', en: 'This tool cannot be called right now.' });
  });

  it('les deux lignes de l’onglet tiennent aussi une raison absente (`!= null`, jamais `!== null`)', () => {
    for (const nom of ['LigneOutilAgent.tsx', 'ToujoursLa.tsx']) {
      const source = readFileSync(resolve(__dirname, '../web/components/agent-outils', nom), 'utf8');
      expect(source, nom).toContain('mort != null &&');
      expect(source, nom).toContain('activable={mort == null}');
      expect(source, nom).not.toMatch(/mort [!=]== null/);
    }
  });

  it('un outil appelable ne porte aucun texte', () => {
    expect(raisonInappelable({ origin: 'mba', inappelable: null })).toBeNull();
  });
});

/**
 * 🔴 LE MOTEUR REFUSE CE QUE LA CAUSE DIT, ET RIEN DE PLUS (la condition de la consigne : « la même pour un scénario
 * dépublié si le moteur le refuserait aussi »). Les deux outils d'un agent IA sur le VRAI exécuteur, la VRAIE entrée de
 * lancement et les VRAIS gestes (`creerGestesEnvoiAgent`), la lecture du graphe publié étant celle du câblage du worker
 * (la ligne de l'espace, dans le Builder). Les mêmes états que les cas du banc : un graphe publié sans bloc, même avec un
 * brouillon (`scenario_non_publie`), un scénario inconnu, d'un autre rayon, d'un autre espace ou système
 * (`scenario_supprime`), refusés avant tout envoi ; un scénario publié part.
 */
describe('🔴 le moteur refuse exactement ce que la cause dit', () => {
  const BLOC = 'nod_t1_01HZX5Y6Z7A8B9C0D1E2F3G4H5';
  const PUBLIE: WorkflowGraph = {
    nodes: [{ id: 'q', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour', code: BLOC } }], edges: [],
  };
  const VIDE: WorkflowGraph = { nodes: [], edges: [] };
  type Ligne = Pick<WorkflowRow, 'graph' | 'draftGraph' | 'rayon'> & { systeme: string | null };
  /** Les lignes, par (espace, identifiant) : la clé du vrai `getById(id, espace)`. */
  const LIGNES = new Map<string, Ligne>([
    ['t1|publie', { graph: PUBLIE, draftGraph: null, rayon: 'general', systeme: null }],
    ['t1|vide', { graph: VIDE, draftGraph: PUBLIE, rayon: 'general', systeme: null }],
    ['t1|shopify', { graph: PUBLIE, draftGraph: null, rayon: 'shopify', systeme: null }],
    // Publié et dans le Builder, mais dans un AUTRE espace : la ligne existe, pas pour t1.
    ['t2|ailleurs', { graph: PUBLIE, draftGraph: null, rayon: 'general', systeme: null }],
    // Le scénario système de t1 (l'ancre des parcours du répondeur), publié et dans le Builder : jamais lu par identifiant.
    ['t1|systeme', { graph: PUBLIE, draftGraph: null, rayon: 'general', systeme: 'repondeur' }],
  ]);
  /** Ce que le banc doit voir refusé comme `scenario_supprime` : inconnu, d'un autre rayon, d'un autre espace, système. */
  const SUPPRIMES = ['supprime', 'shopify', 'ailleurs', 'systeme'];

  function moteur() {
    const envois: string[] = [];
    const crees: string[] = [];
    const lus: string[] = [];
    const deps: WorkflowExecutorDeps = {
      ...depsInertes,
      estDesabonne: jamaisDesabonne,
      aAccordMarketing: toujoursDAccord,
      runs: avecGardesDEtatInertes({
        start: async (_t: string, w: string) => { crees.push(w); return { id: 'r1' }; },
        findWaitingByWaId: async () => null,
        setState: async () => {},
        closeActiveByWaId: async () => [],
      }),
      getGraph: async () => null,
      applyTag: async () => true,
      setField: async () => {},
      removeTag: async () => {},
      clearField: async () => {},
      sendTemplate: async (_t, _w, nom) => { envois.push(`tpl:${nom}`); },
      sendQuickMessage: async (_t, _w, texte) => { envois.push(`qm:${texte}`); },
      sendFlow: async () => {},
      sendQuestion: async () => {},
    };
    const executor = new WorkflowExecutor(deps);
    // Le faux du VRAI `getById(id, espace)` (`PgWorkflowStore`) : la ligne de CET espace, hors scénario système (son filtre
    // `systeme is null`, relu au banc par `tests/integration/agent-catalog.integration.test.ts`). Il note l'espace lu.
    const getById = async (id: string, espace: string): Promise<Ligne | null> => {
      lus.push(espace);
      const l = LIGNES.get(`${espace}|${id}`);
      return l !== undefined && l.systeme === null ? l : null;
    };
    const lancements = creerLancements({
      executor, scenarios: { getById }, contacts: { findIdByWaId: async () => 'c1' }, offres: offresToutOuvert,
    });
    const gestes = creerGestesEnvoiAgent({
      // La lecture du câblage du worker (`graphePublie`) : la ligne de l'espace, dans le Builder, son graphe publié.
      graphePublie: async (t, id) => { const w = await getById(id, t); return w?.rayon === 'general' ? w.graph : null; },
      envoyerDepuisAgent: (t, w, i) => executor.envoyerBlocDepuisAgent(t, w, i),
      lancer: (d) => lancements.lancer(d),
      fenetreOuverte: async () => true,
      estDesabonne: jamaisDesabonne,
      offres: offresToutOuvert,
      sessions: { clore: async () => {} },
      parcours: { clore: async () => false },
      antiRejeu: verrousEnMemoire(),
      dernierMessageDuClient: async () => null,
    });
    return { gestes, envois, crees, lus };
  }

  const lancer = (workflowId: string, tenantId = 't1') => ({ tenantId, waId: '33611', runId: 'r-agent', sessionId: 's-agent', workflowId });
  const bloc = (workflowId: string) => ({ tenantId: 't1', waId: '33611', runId: 'r-agent', workflowId, code: BLOC });

  it('« Lancer un scénario » : vide (jamais publié), inconnu, d’un autre rayon, d’un autre espace ou système, refusé avant tout envoi', async () => {
    const m = moteur();
    expect(await m.gestes.lancerScenario(lancer('vide'))).toEqual({ ok: false, raison: 'le scénario est vide' });
    for (const id of SUPPRIMES) expect(await m.gestes.lancerScenario(lancer(id)), id).toEqual({ ok: false, raison: SCENARIO_INCONNU });
    expect(m.envois).toEqual([]);
    expect(m.crees).toEqual([]);
    // 🔴 Le moteur ne lit que l'espace de la demande : une lecture par appel, jamais un autre espace.
    expect(m.lus).toEqual(Array(1 + SUPPRIMES.length).fill('t1'));
  });

  it('« Envoyer un bloc » : les mêmes états, refusés avant tout envoi', async () => {
    const m = moteur();
    expect(await m.gestes.envoyerBloc(bloc('vide'))).toEqual({ ok: false, raison: BLOC_DISPARU });
    for (const id of SUPPRIMES) {
      expect(await m.gestes.envoyerBloc(bloc(id)), id).toEqual({ ok: false, raison: 'le scénario de ce bloc n’existe plus' });
    }
    expect(m.envois).toEqual([]);
    expect(m.lus.length).toBeGreaterThanOrEqual(1 + SUPPRIMES.length);
    expect(new Set(m.lus)).toEqual(new Set(['t1']));
  });

  it('un scénario publié du Builder, lui, part : la cause ne retire rien à un outil appelable', async () => {
    const m = moteur();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await m.gestes.lancerScenario(lancer('publie'))).toEqual({ ok: true });
    // Son bloc part (un message seul, sans attente : aucun parcours ne reste ouvert).
    expect(m.envois).toEqual(['qm:Bonjour']);
    // Le scénario d'un autre espace, demandé par SON espace, part aussi : c'est l'espace qui le refuse à t1, pas sa ligne.
    expect(await m.gestes.lancerScenario(lancer('ailleurs', 't2'))).toEqual({ ok: true });
    expect(m.envois).toEqual(['qm:Bonjour', 'qm:Bonjour']);
    expect(m.lus).toEqual(['t1', 't2']);
    vi.restoreAllMocks();
  });
});
