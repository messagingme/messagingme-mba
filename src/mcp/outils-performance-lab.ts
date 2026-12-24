import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { DepsMcp, OutilMcp, ProprieteEntree } from './outils';
import { RefusOutil, texteObligatoire } from './saisie';
import { ecriture, lecture, signataire } from './outils-agent';
import { ENTREE_PERIODE, lirePeriode } from './outils-chiffres';
import { LISTES } from './ecran';
import { estUuid } from '../http/scope';
import { STATS_TZ } from '../stats/range';
import { ACTIONS, INTENTS, SENTIMENTS } from '../analysis/schema';
import type { AnalyzedConversationRow, AnalyzedConversationsFilter } from '../stats/conversation-stats.pg';
import { NomDeTableauDejaPris, type MesureRetenue, type WorkflowReport } from '../workflow/reports.pg';
import type { WorkflowReportsRouteDeps } from '../http/workflow-reports';
import { DROITS } from '../offres/offres';
import { LimiteOffreError, corpsRefusLimite } from '../offres/refus';
import type { WorkflowGraph, WorkflowNode } from '../workflow/graph';
import type { WorkflowRow } from '../workflow/store.pg';
import type { NodeEventCount } from '../workflow/node-events.pg';
import type { CompteurClic } from '../links/mesures';
import { SORTIE_FICHIER } from '../../web/lib/partage/question-piece';
import { MESURE_STOP } from '../../web/lib/partage/mesure-stop';
import { SORTIE_FORMULAIRE_REMPLI } from '../../web/lib/partage/sorties-formulaire';

/**
 * LE PERFORMANCE LAB DEPUIS CLAUDE (lot 7 du CSM virtuel, livraison 7.12, plan
 * `docs/superpowers/plans/2026-12-09-csm-lot7-statistiques-et-tableaux.md`) : les lectures que
 * `get_conversation_insights` ne sert pas (la liste des conversations analysées, les compteurs d'un scénario bloc par
 * bloc) et les tableaux enregistrés d'Analytics > Mes tableaux. Mêmes fonctions que leurs routes (`fonctionDesStatistiques`,
 * et le module `workflowReports` monté sous `toutes('tableaux')`) : `performance_lab` (Entreprise) pour la liste des
 * conversations analysées, `tableaux` (Business et Entreprise) pour le reste.
 * - Les MÊMES lectures que la console : `listAnalyzed` et `getWorkflowNodeCounts` du câblage de la route des statistiques
 *   (`chiffres`), et le MÊME magasin des tableaux (`tableaux`, celui de leur route).
 * - Le scénario se lit par `getById` de l'éditeur, TOUS rayons, comme l'écran Mes tableaux (`listWorkflows(..., 'tous')`) :
 *   un identifiant inconnu est un refus, quand la route rendrait une liste vide.
 * - Un tableau garde une SÉLECTION (scénario, nom, clés de mesure), jamais des chiffres. Ses clés sont vérifiées contre le
 *   graphe PUBLIÉ, celui que l'écran dessine (`workflow.graph`) ; la route, elle, ne fait que les borner.
 */
export interface DepsPerformanceLabMcp {
  /** Le magasin des tableaux de Mes tableaux : le MÊME objet que leur route (`PgWorkflowReportStore`, passé entier : ses méthodes lisent `this`). */
  tableaux: WorkflowReportsRouteDeps;
}

/** Les conversations analysées rendues au plus : chacune porte un résumé, une justification et les informations extraites. */
export const MAX_CONVERSATIONS_ANALYSEES = 50;
const CONVERSATIONS_PAR_DEFAUT = 20;
/** Le sujet d'un filtre : la borne de la route (`topicValide`), celle du schéma de sortie de l'analyse. */
const MAX_SUJET = 120;
/** Le nom d'un tableau : la route le coupe à 120 caractères, l'outil refuse au-delà. */
export const MAX_NOM_TABLEAU = 120;
/** Les mesures d'un tableau : la route en garde 100 (`normaliserMesures`), l'outil refuse au-delà. */
export const MAX_MESURES_TABLEAU = 100;
/**
 * Une clé de mesure : la route coupe `cle` à 200 caractères (`normaliserMesures`), donc un tableau réenregistré depuis la
 * console perdrait une clé plus longue. L'outil refuse au-delà, et l'annonce.
 */
const MAX_CLE = 200;
/** L'identifiant d'un bloc tel que l'éditeur le pose (`ID_DE_BLOC`, `src/http/workflows.ts`). */
const BLOC_RE = /^[A-Za-z0-9_-]{1,100}$/;
/**
 * La forme d'un choix qui peut se compter, d'après ce que le moteur enregistre. Un bouton tapé porte le payload que Meta
 * renvoie, `btn:<i>`, `row:<i>` d'un menu ou `card:<c>:btn:<b>` d'un carousel (`executor.ts`, la mesure de la réponse), ou
 * `rempli` pour un formulaire renvoyé ; un clic de lien tracé porte `btn:<i>` ou `card:<c>:btn:<b>` (`handleDuBouton`), et
 * `lien:<i>` sur un bloc RCS (`src/links/mesures.ts`). Un autre choix resterait à zéro pour toujours : il est refusé.
 */
const CHOIX_BOUTON = /^(?:(?:btn|row):\d{1,3}|card:\d{1,3}:btn:\d{1,3})$/;
const CHOIX_LIEN = /^(?:(?:btn|lien):\d{1,3}|card:\d{1,3}:btn:\d{1,3})$/;

/**
 * Les blocs qui ENVOIENT, donc qui se mesurent : la liste de la console (`estMesurable`, `web/lib/mesures-scenario.ts`),
 * tenue égale à elle par `tests/mcp-performance-lab.test.ts`. Les autres blocs (étiquette, champ, condition, attente...)
 * ne produisent rien qu'un contact reçoive : une mesure y resterait à zéro pour toujours.
 */
export const BLOCS_QUI_ENVOIENT: ReadonlySet<string> = new Set(['template', 'quick_message', 'question', 'flow', 'rcs_message', 'email']);

/** Les natures d'une mesure : celles des événements de bloc (`NodeEventKind`) et le clic d'un lien tracé (`url_click`). */
export const NATURES = ['sent', 'failed', 'delivered', 'read', 'reply_text', 'reply_button', 'url_click'] as const;
type Nature = (typeof NATURES)[number];

const PERIODE: Record<string, ProprieteEntree> = { du: ENTREE_PERIODE.du!, au: ENTREE_PERIODE.au! };

const SCENARIO: ProprieteEntree = {
  type: 'string', format: 'uuid',
  description: 'The scenario id (list_scenarios; a Shopify or HubSpot automation scenario too).',
};

const NOM_TABLEAU: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: MAX_NOM_TABLEAU, pattern: '\\S',
  description: `The report name, unique in the workspace, ${MAX_NOM_TABLEAU} characters at most.`,
};

const MESURES: ProprieteEntree = {
  type: 'array', minItems: 1, maxItems: MAX_MESURES_TABLEAU,
  items: { type: 'string', minLength: 3, maxLength: MAX_CLE },
  description: `The measures kept, ${MAX_MESURES_TABLEAU} at most, each by its key as get_scenario_stats returns it `
    + `(${MAX_CLE} characters at most): "block|kind" or "block|kind|choice". block: the id of a block that sends (template, `
    + 'quick_message, question, flow, rcs_message, email) in the published version of the scenario. kind: sent, failed, '
    + 'delivered, read, reply_text, reply_button or url_click. choice: required by reply_button (btn:N, row:N for a menu '
    + `line, card:N:btn:N in a carousel, or "${SORTIE_FORMULAIRE_REMPLI}" for a form sent back) and by url_click (btn:N, `
    + `card:N:btn:N, or lien:N on an RCS block); for reply_text, only "${SORTIE_FICHIER}" (a file received by a question `
    + `that awaits one) or "${MESURE_STOP}" (replied STOP); none otherwise. An email block measures sent and failed only. `
    + 'A measure at zero counts: it can be kept before its first event.',
};

const TABLEAU: ProprieteEntree = {
  type: 'string', minLength: 1, maxLength: MAX_NOM_TABLEAU,
  description: 'The report: its id or its exact name (list_scenario_reports).',
};

/** Une clé de mesure, telle que la console l'enregistre (`mesuresDisponibles`) : `bloc|nature[|choix]`. */
const cleDe = (bloc: string, nature: string, choix: string | null): string => (choix === null ? `${bloc}|${nature}` : `${bloc}|${nature}|${choix}`);

/** Un argument facultatif d'une énumération fermée ; hors liste, un refus qui la cite. */
function choixParmi(args: Record<string, unknown>, cle: string, liste: readonly string[]): string | undefined {
  const v = args[cle];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || !liste.includes(v)) throw new RefusOutil(`paramètre « ${cle} » : ${liste.join(', ')}`, 'invalid_args');
  return v;
}

/** Une conversation analysée, sous les noms de l'outil. */
function vueConversation(r: AnalyzedConversationRow): Record<string, unknown> {
  return {
    conversation_id: r.conversationId, wa_id: r.waId, name: r.profileName,
    sentiment: r.sentiment, intent: r.intent, topic: r.topic, resolved: r.resolved, suggested_action: r.actionSuggestion,
    confidence: r.confidence, summary: r.summary, justification: r.justification, entities: r.entities,
    handled_by: r.handledBy, replied_by: r.origines, exchanges: r.exchangesCount, analyzed_at: r.analyzedAt,
  };
}

/** Le scénario désigné, de tout rayon, comme l'écran Mes tableaux ; inconnu de l'espace : un refus. */
async function scenarioDesigne(deps: DepsMcp, tenantId: string, ref: unknown): Promise<WorkflowRow> {
  if (typeof ref !== 'string' || !estUuid(ref)) throw new RefusOutil('paramètre « scenario » : l’identifiant du scénario (list_scenarios)', 'invalid_args');
  // Tous rayons (Mes tableaux mesure aussi les automations Shopify et HubSpot) : `tests/inventaire-rayon-scenarios.test.ts`.
  const wf = await deps.editeurScenarios.scenarios.getById(ref, tenantId);
  if (!wf) throw new RefusOutil('scénario introuvable dans cet espace (list_scenarios)', 'not_found');
  return wf;
}

/** Une mesure lue d'une clé, vérifiée contre le graphe publié ; refusée en le disant. */
function mesureDe(cle: string, blocs: ReadonlyMap<string, WorkflowNode>): MesureRetenue {
  const parties = cle.split('|');
  const [bloc = '', nature = '', choix] = parties;
  const refus = (pourquoi: string): never => { throw new RefusOutil(`mesure « ${cle} » : ${pourquoi}`, 'invalid_args'); };
  if (parties.length < 2 || parties.length > 3) refus('la forme est « bloc|nature » ou « bloc|nature|choix » (get_scenario_stats)');
  if (!BLOC_RE.test(bloc)) refus('identifiant de bloc mal formé');
  if (!(NATURES as readonly string[]).includes(nature)) refus(`nature inconnue, parmi ${NATURES.join(', ')}`);
  const noeud = blocs.get(bloc);
  if (noeud === undefined) refus('ce bloc n’est pas dans la version publiée du scénario (get_scenario)');
  const type = noeud!.type as string;
  if (!BLOCS_QUI_ENVOIENT.has(type)) refus('ce bloc n’envoie rien au contact : aucune mesure ne s’y compte');
  if (type === 'email' && nature !== 'sent' && nature !== 'failed') refus('un bloc e-mail ne mesure que sent et failed');
  if (nature === 'reply_button') {
    if (choix === undefined || !(CHOIX_BOUTON.test(choix) || choix === SORTIE_FORMULAIRE_REMPLI)) {
      refus(`reply_button demande son choix : btn:N, row:N, card:N:btn:N ou ${SORTIE_FORMULAIRE_REMPLI}`);
    }
  } else if (nature === 'url_click') {
    if (choix === undefined || !CHOIX_LIEN.test(choix)) refus('url_click demande son lien : btn:N, card:N:btn:N ou lien:N');
  } else if (nature === 'reply_text') {
    if (choix !== undefined && choix !== SORTIE_FICHIER && choix !== MESURE_STOP) refus(`reply_text ne prend que « ${SORTIE_FICHIER} » ou « ${MESURE_STOP} » pour choix`);
    // Comme la console (`attendFichier`) : la mesure n'existe que sur une question qui attend un fichier.
    if (choix === SORTIE_FICHIER && !(type === 'question' && noeud!.data?.attendreFichier === true)) {
      refus('un fichier reçu se mesure sur une question qui attend un fichier');
    }
  } else if (choix !== undefined) {
    refus(`${nature} ne prend pas de choix`);
  }
  // Le libellé enregistré ne fait pas autorité : la console le re-dérive de la clé à l'affichage (`groupesDuTableau`).
  // Recopier ses libellés ici les ferait diverger pour rien ; la clé dit déjà ce qu'est la mesure.
  return { cle: cleDe(bloc, nature as Nature, choix ?? null), label: cle, kind: nature, handle: choix ?? null };
}

/** Les mesures d'un tableau, dédupliquées dans l'ordre donné, chacune vérifiée contre le graphe publié du scénario. */
function mesuresDuTableau(v: unknown, wf: WorkflowRow): MesureRetenue[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_MESURES_TABLEAU || !v.every((c) => typeof c === 'string' && c.length <= MAX_CLE)) {
    throw new RefusOutil(`paramètre « measures » : une liste de 1 à ${MAX_MESURES_TABLEAU} clés de mesure de ${MAX_CLE} caractères au plus (get_scenario_stats)`, 'invalid_args');
  }
  const graphe: WorkflowGraph = wf.graph;
  if (graphe.nodes.length === 0) throw new RefusOutil('ce scénario n’a pas de version publiée : rien ne s’y mesure', 'invalid_args');
  const blocs = new Map(graphe.nodes.map((n) => [n.id, n]));
  const vues = new Set<string>();
  const out: MesureRetenue[] = [];
  for (const cle of v as string[]) {
    const m = mesureDe(cle.trim(), blocs);
    if (vues.has(m.cle)) continue;
    vues.add(m.cle);
    out.push(m);
  }
  return out;
}

/** Le tableau désigné par son identifiant ou son nom exact ; inconnu : un refus. */
async function tableauDesigne(deps: DepsMcp, tenantId: string, ref: unknown): Promise<WorkflowReport> {
  const r = typeof ref === 'string' ? ref.trim() : '';
  if (r === '') throw new RefusOutil('paramètre « report » requis : l’identifiant ou le nom d’un tableau (list_scenario_reports)', 'invalid_args');
  const tableaux = await deps.tableaux.list(tenantId);
  const t = tableaux.find((x) => x.id === r) ?? tableaux.find((x) => x.name === r);
  if (!t) throw new RefusOutil('tableau inconnu dans cet espace (list_scenario_reports)', 'not_found');
  return t;
}

/** Un tableau sous les noms de l'outil. */
const vueTableau = (t: WorkflowReport): Record<string, unknown> => ({
  id: t.id, name: t.name, scenario_id: t.workflowId,
  measures: t.mesures.map((m) => ({ key: m.cle, kind: m.kind, choice: m.handle })),
  updated_at: t.updatedAt,
});

/** L'écriture d'un tableau par le magasin de la route, ses refus traduits : un nom pris, un tableau disparu, la limite de l'offre. */
async function enregistrer(
  deps: DepsMcp, tenantId: string, input: { id?: string; workflowId: string; name: string; mesures: MesureRetenue[] },
): Promise<WorkflowReport> {
  try {
    const t = await deps.tableaux.save(tenantId, input);
    if (!t) throw new RefusOutil('tableau inconnu dans cet espace (list_scenario_reports)', 'not_found');
    return t;
  } catch (e) {
    if (e instanceof NomDeTableauDejaPris) throw new RefusOutil('un tableau porte déjà ce nom dans cet espace : choisissez-en un autre', 'conflict');
    if (e instanceof LimiteOffreError) {
      const l = corpsRefusLimite(e);
      throw new RefusOutil(l.error, 'plan_limit', { cause: l.code, action: l.upgradeUrl });
    }
    throw e;
  }
}

/** Le nom d'un tableau, borné comme le schéma l'annonce. */
const nomDuTableau = (args: Record<string, unknown>): string => texteObligatoire(args, 'name', MAX_NOM_TABLEAU);

/** Les compteurs d'un scénario, rangés par bloc dans l'ordre du graphe publié ; un bloc retiré depuis garde les siens. */
function blocsMesures(wf: WorkflowRow, compteurs: ReadonlyArray<NodeEventCount | CompteurClic>): Array<Record<string, unknown>> {
  const parBloc = new Map<string, Array<NodeEventCount | CompteurClic>>();
  for (const c of compteurs) parBloc.set(c.nodeId, [...(parBloc.get(c.nodeId) ?? []), c]);
  const ordre = [...wf.graph.nodes.map((n) => n.id).filter((id) => parBloc.has(id)), ...[...parBloc.keys()].filter((id) => !wf.graph.nodes.some((n) => n.id === id))];
  return ordre.map((id) => ({
    block_id: id,
    type: wf.graph.nodes.find((n) => n.id === id)?.type ?? null,
    measures: (parBloc.get(id) ?? []).map((c) => ({
      key: cleDe(c.nodeId, c.kind, c.handle ?? null), kind: c.kind, choice: c.handle ?? null, count: c.count, people: c.contacts,
    })),
  }));
}

export const OUTILS_PERFORMANCE_LAB: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_analyzed_conversations'),
    fonction: 'performance_lab',
    description: 'The conversations the analysis read over the period, one by one, most recent first, as the list of the '
      + 'Analysis screen shows them: the contact (wa_id, name), sentiment, intent, topic, resolved, suggested_action, '
      + 'confidence, summary (what was said; null for an old analysis), justification, entities (what the analysis '
      + 'extracted: product, budget, quantity...), handled_by, replied_by (who answered: a member, a scenario, an AI '
      + 'agent, the Meta agent, the API) and analyzed_at. Filters: sentiment, intent, suggested action, and topic as the '
      + 'analysis wrote it (get_conversation_insights lists the most frequent topics). get_conversation reads the '
      + `conversation itself. ${CONVERSATIONS_PAR_DEFAUT} by default, ${MAX_CONVERSATIONS_ANALYSEES} at most; test `
      + 'conversations are left out.',
    annotations: lecture('List analyzed conversations'),
    entree: {
      type: 'object',
      properties: {
        ...PERIODE,
        sentiment: { type: 'string', enum: [...SENTIMENTS], description: 'Only the conversations with this sentiment.' },
        intent: { type: 'string', enum: [...INTENTS], description: 'Only the conversations with this intent.' },
        action: { type: 'string', enum: [...ACTIONS], description: 'Only the conversations with this suggested action.' },
        topic: {
          type: 'string', minLength: 1, maxLength: MAX_SUJET, pattern: '\\S',
          description: `Only this topic, as the analysis wrote it, case and outer spaces ignored; ${MAX_SUJET} characters at most.`,
        },
        limit: {
          type: 'integer', minimum: 1, maximum: MAX_CONVERSATIONS_ANALYSEES,
          description: `How many conversations, ${CONVERSATIONS_PAR_DEFAUT} by default, ${MAX_CONVERSATIONS_ANALYSEES} at most.`,
        },
      },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const { range } = lirePeriode(args);
      const sentiment = choixParmi(args, 'sentiment', SENTIMENTS);
      const intent = choixParmi(args, 'intent', INTENTS);
      const action = choixParmi(args, 'action', ACTIONS);
      let topic: string | undefined;
      if (args.topic !== undefined && args.topic !== null) {
        if (typeof args.topic !== 'string' || args.topic.trim() === '' || args.topic.trim().length > MAX_SUJET) {
          throw new RefusOutil(`paramètre « topic » : un sujet de ${MAX_SUJET} caractères au plus`, 'invalid_args');
        }
        topic = args.topic.trim();
      }
      let limit = CONVERSATIONS_PAR_DEFAUT;
      if (args.limit !== undefined && args.limit !== null) {
        if (typeof args.limit !== 'number' || !Number.isInteger(args.limit) || args.limit < 1 || args.limit > MAX_CONVERSATIONS_ANALYSEES) {
          throw new RefusOutil(`paramètre « limit » : un entier de 1 à ${MAX_CONVERSATIONS_ANALYSEES}`, 'invalid_args');
        }
        limit = args.limit;
      }
      const filtres: AnalyzedConversationsFilter = {
        ...(sentiment === undefined ? {} : { sentiment }),
        ...(intent === undefined ? {} : { intent }),
        ...(action === undefined ? {} : { action }),
        ...(topic === undefined ? {} : { topic }),
        limit,
      };
      const lignes = await deps.chiffres.conversationStats.listAnalyzed(tenantId, range, filtres);
      return {
        period: { from: range.from, to: range.to, time_zone: STATS_TZ },
        conversations: lignes.map(vueConversation),
        // Une page pleine ne dit pas qu'il n'y a rien après : le dire évite de lire une liste coupée comme un total.
        more_possible: lignes.length >= limit,
      };
    },
  },
  {
    ...ficheOutilMcp('get_scenario_stats'),
    fonction: 'tableaux',
    description: 'The counters of a scenario over the period, block by block, as Analytics > My reports reads them: for '
      + 'each block that recorded something (block_id, type), its measures: kind (sent, failed, delivered, read, '
      + 'reply_text: a written answer, reply_button: a button tapped, url_click: a traced link clicked), choice (the button '
      + 'or the link; for reply_text, a file received or STOP), count (the events) and people (the distinct contacts; null '
      + 'for a link click, which carries no identity). key: what create_scenario_report and update_scenario_report take to '
      + 'keep the measure. A traced link appears even at zero click; a block with no event does not appear. A period '
      + 'before the measures were put in place has no counter, which is right. Blocks follow the order of the published '
      + 'scenario; a block removed since keeps its counters, with type null.',
    annotations: lecture('Read the counters of a scenario'),
    entree: {
      type: 'object',
      properties: { scenario: SCENARIO, ...PERIODE },
      required: ['scenario'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      const { range } = lirePeriode(args);
      const wf = await scenarioDesigne(deps, tenantId, args.scenario);
      const compteurs = await deps.chiffres.route.getWorkflowNodeCounts(tenantId, wf.id, range);
      return {
        scenario: { id: wf.id, name: wf.name },
        period: { from: range.from, to: range.to, time_zone: STATS_TZ },
        blocks: blocsMesures(wf, compteurs),
      };
    },
  },
  {
    ...ficheOutilMcp('list_scenario_reports'),
    fonction: 'tableaux',
    description: 'The saved reports of Analytics > My reports, the most recently changed first: each with its id, name, '
      + 'scenario_id and the measures it keeps (key, kind, choice), never figures: get_scenario_stats reads the counters '
      + 'of its scenario over any period, and the keys say which ones the report shows.',
    annotations: lecture('List saved reports'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId) {
      return { reports: (await deps.tableaux.list(tenantId)).map(vueTableau) };
    },
  },
  {
    ...ficheOutilMcp('create_scenario_report'),
    fonction: 'tableaux',
    description: 'Saves a report in Analytics > My reports, as Save does there: a scenario, a name unique in the '
      + 'workspace, and the measures to show, by their keys (get_scenario_stats). The whole team sees it in the console, '
      + 'which draws the bars over the period it chooses. It keeps a selection, never figures, and changes nothing in the '
      + `scenario. A Business workspace keeps ${DROITS.business.limites.tableaux} reports at most: beyond, delete one first (delete_scenario_report) or change `
      + 'one (update_scenario_report).',
    // Un tableau de plus à chaque appel, ou le refus du nom déjà pris : pas idempotente. Rien ne sort de l'espace.
    annotations: ecriture('Save a report', false, false),
    entree: {
      type: 'object',
      properties: { scenario: SCENARIO, name: NOM_TABLEAU, measures: MESURES },
      required: ['scenario', 'name', 'measures'],
      additionalProperties: false,
    },
    ecran: () => LISTES.tableaux,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const name = nomDuTableau(args);
      const wf = await scenarioDesigne(deps, tenantId, args.scenario);
      const mesures = mesuresDuTableau(args.measures, wf);
      return vueTableau(await enregistrer(deps, tenantId, { workflowId: wf.id, name, mesures }));
    },
  },
  {
    ...ficheOutilMcp('update_scenario_report'),
    fonction: 'tableaux',
    description: 'Changes a saved report of Analytics > My reports. Only the fields provided change: name renames; '
      + 'measures replace ALL the measures of the report (list_scenario_reports shows the current keys); scenario moves '
      + 'the report to another scenario and needs its measures, since keys name blocks of one scenario. Same checks as '
      + 'create_scenario_report. Keeps a selection, never figures, and changes nothing in the scenario.',
    // Renommer ou remplacer par la même sélection ne change rien de plus ; rien ne sort de l'espace.
    annotations: ecriture('Update a saved report', true, false),
    entree: {
      type: 'object',
      properties: {
        report: TABLEAU,
        name: { ...NOM_TABLEAU, description: `${NOM_TABLEAU.description} Omitted: the name stays.` },
        scenario: { ...SCENARIO, description: `${SCENARIO.description} Omitted: the scenario stays. Given: measures too.` },
        measures: { ...MESURES, description: `${MESURES.description} Omitted: the measures stay.` },
      },
      required: ['report'],
      additionalProperties: false,
    },
    ecran: () => LISTES.tableaux,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const donne = (k: string): boolean => args[k] !== undefined && args[k] !== null;
      if (!donne('name') && !donne('measures') && !donne('scenario')) {
        throw new RefusOutil('rien à modifier : name, measures, ou scenario avec ses measures', 'invalid_args');
      }
      if (donne('scenario') && !donne('measures')) {
        throw new RefusOutil('un autre scénario demande ses mesures : les clés désignent des blocs d’un seul scénario', 'invalid_args');
      }
      const t = await tableauDesigne(deps, tenantId, args.report);
      const name = donne('name') ? nomDuTableau(args) : t.name;
      let workflowId = t.workflowId;
      let mesures = t.mesures;
      if (donne('measures')) {
        const wf = await scenarioDesigne(deps, tenantId, donne('scenario') ? args.scenario : t.workflowId);
        workflowId = wf.id;
        mesures = mesuresDuTableau(args.measures, wf);
      }
      return vueTableau(await enregistrer(deps, tenantId, { id: t.id, workflowId, name, mesures }));
    },
  },
  {
    ...ficheOutilMcp('delete_scenario_report'),
    fonction: 'tableaux',
    description: 'Deletes a saved report of Analytics > My reports for the whole team. Only the selection goes: a report '
      + 'keeps no figures, and the scenario and its counters stay. It cannot be undone.',
    // Supprimer deux fois ne supprime rien de plus (le second appel ne trouve plus le tableau) ; rien ne sort de l'espace.
    annotations: ecriture('Delete a saved report', true, false),
    entree: { type: 'object', properties: { report: TABLEAU }, required: ['report'], additionalProperties: false },
    ecran: () => LISTES.tableaux,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const t = await tableauDesigne(deps, tenantId, args.report);
      if (!(await deps.tableaux.remove(tenantId, t.id))) throw new RefusOutil('tableau inconnu dans cet espace (list_scenario_reports)', 'not_found');
      return { deleted: true, id: t.id, name: t.name };
    },
  },
];
