import type { WorkflowGraph, WorkflowNode, WorkflowNodeType } from '../../workflow/graph';
import { mintNodeCodes } from '../../workflow/node-codes';
import { famillesDeCondition } from '../../workflow/conditions';
import { emailRecipientsOf, sourceDuBlocJs } from '../../workflow/engine';
import { reglagesQuestion } from '../../workflow/question-piece';
import { nomDuBloc } from '../../workflow/aller-a';
import { tagsInGraph } from '../../workflow/tags-du-graphe';
import { parseParamHints } from '../../crm/template';
import { isSystemFieldKey } from '../../crm/fields';
import { sousActions, champsAVider } from '../../../web/lib/partage/actions-bloc';
import { reglageSheets } from '../../../web/lib/partage/action-sheets';
import { lignesDuBloc } from '../../../web/lib/partage/extraire-json';

/**
 * LA COPIE D'UN GRAPHE VERS UN AUTRE ESPACE (duplication depuis /ops, lot 1 ; spec
 * `docs/superpowers/specs/2026-11-16-duplication-scenario-entre-espaces-design.md`, « Ce que devient chaque bloc »).
 * Pur : aucune IO.
 *
 * Trois sorts possibles pour un bloc :
 *  - DÉBRANCHÉ : il pointe un objet de l'espace source (un bloc d'un scénario, un membre, un agent, un appel de la
 *    bibliothèque, une boîte et un modèle d'e-mail, un Flow de la WABA). Ses références sont vidées, le bloc reste, et
 *    il est listé pour le récapitulatif. Un bloc vide se joue en passe-plat (`actionOf` rend null), et « assigner »
 *    sans personne envoie la conversation au pot commun.
 *  - COLLECTÉ : il nomme ce qui se recrée dans la destination par son NOM (clés de champ, tags, templates). Le bloc
 *    passe tel quel ; le plan (`plan.ts`) décide de créer, de réutiliser ou de bloquer.
 *  - RECOPIÉ : il ne porte rien de propre à l'espace.
 *
 * 🔴 LE `switch` EST EXHAUSTIF SUR `WorkflowNodeType` : un type de bloc ajouté plus tard ne compile pas tant qu'on n'a pas
 * décidé de son sort ici. Sans cette garde, un bloc neuf qui pointe un objet de l'espace partirait branché sur la source.
 */

/** `template` (lot 3) : un template absent de la destination, ni coché ni recréable ; son nom est vidé. */
export type RaisonDebranche = 'aller_a' | 'assignation' | 'agent' | 'appel_api' | 'email' | 'flow' | 'template' | 'google_sheets';

export interface BlocDebranche { nodeId: string; nom: string; type: WorkflowNodeType; raison: RaisonDebranche }

export interface GrapheCopie {
  graphe: WorkflowGraph;
  debranches: BlocDebranche[];
  /** Clés de champ nommées par le graphe, hors clés système, sans doublon. */
  clesDeChamp: string[];
  /** Tags que le graphe pose (`tagsInGraph`), à déclarer dans la destination. */
  tags: string[];
  /** Templates nommés par le graphe, une fois chacun. */
  templates: Array<{ nom: string; langue: string }>;
  /**
   * L'ancien code public de chaque bloc vers le nouveau (lot 2) : un outil d'agent copié qui visait un bloc du scénario
   * copié vise le même bloc de la copie.
   */
  codes: ReadonlyMap<string, string>;
  /** Les images des messages rapides et RCS hébergées par l'espace source (`/m/`) : elles meurent avec lui. */
  imagesSource: string[];
}

/** Ce qu'un bloc du graphe désigne dans l'espace source et qui peut être dupliqué avec lui (lot 2 ; `flow`, lot 3). */
export type SorteDependance = 'agent' | 'requete' | 'modele_email' | 'flow';
export interface ReferenceDependance { nodeId: string; sorte: SorteDependance; id: string }

/** Les copies d'une duplication, de l'id source vers la copie. */
export interface Rebranchements {
  agents: ReadonlyMap<string, { id: string; nom: string }>;
  requetes: ReadonlyMap<string, { id: string; nom: string }>;
  modelesEmail: ReadonlyMap<string, string>;
  /** Les Flows recréés dans la WABA de destination (lot 3), de l'id Meta de la source vers celui de la copie. */
  flows?: ReadonlyMap<string, { id: string; nom: string }>;
}

interface SortDuBloc {
  data: Record<string, unknown>;
  raison: RaisonDebranche | null;
  champs: string[];
  template?: { nom: string; langue: string };
}

const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const recopie = (data: Record<string, unknown>, champs: string[] = []): SortDuBloc => ({ data, raison: null, champs });

/** Vide les références du bloc. Il n'est listé que s'il pointait quelque chose : un bloc déjà vide n'est pas débranché. */
function debrancher(data: Record<string, unknown>, cles: readonly string[], raison: RaisonDebranche, champs: string[] = []): SortDuBloc {
  const pointait = cles.some((k) => texte(data[k]) !== '');
  const vide: Record<string, unknown> = { ...data };
  for (const k of cles) vide[k] = '';
  return { data: vide, raison: pointait ? raison : null, champs };
}

/**
 * Les clés des clauses `field` et `datetime` d'un groupe, lues défensivement (`data` est opaque). Sert aussi aux
 * conditions des déclencheurs (`declencheurs.ts`), qui ont la même forme.
 */
export function clesDesClauses(clauses: readonly unknown[]): string[] {
  return clauses.flatMap((c) => {
    const o = c !== null && typeof c === 'object' ? (c as Record<string, unknown>) : {};
    return (o.kind === 'field' || o.kind === 'datetime') ? [texte(o.key)] : [];
  });
}

function sortDuBloc(n: WorkflowNode): SortDuBloc {
  const d = n.data;
  switch (n.type) {
    case 'aller_a': return debrancher(d, ['cible', 'cibleLibelle'], 'aller_a');
    // Le membre comme le groupe sont de l'espace d'origine : le bloc arrive au pot commun dans l'autre.
    case 'inbox': return debrancher(d, ['assigneA', 'assigneNom', 'groupeA', 'groupeNom'], 'assignation');
    case 'agent': return debrancher(d, ['agentId', 'agentLabel'], 'agent');
    case 'http': return debrancher(d, ['requestId', 'requeteLabel'], 'appel_api', [texte(d.champCible)]);
    case 'email': {
      const champs = (emailRecipientsOf(d.to) ?? []).flatMap((r) => (r.kind === 'field' ? [r.field] : []));
      return debrancher(d, ['emailAccountId', 'templateId'], 'email', champs);
    }
    case 'flow': return debrancher(d, ['flowId', 'flowName'], 'flow');
    case 'template': {
      const nom = texte(d.templateName);
      const variables: unknown[] = Array.isArray(d.variables) ? d.variables : [];
      const champs = variables.flatMap((v) => parseParamHints([v]) ?? []).flatMap((h) => (h.source.type === 'field' ? [h.source.key] : []));
      // Même repli de langue que l'envoi (`actionOf`).
      return { ...recopie(d, champs), ...(nom !== '' ? { template: { nom, langue: String(d.language ?? 'fr') } } : {}) };
    }
    case 'question': return recopie(d, [reglagesQuestion(n).champ ?? '']);
    case 'action': {
      const sas = sousActions(d);
      const champs = sas.flatMap((sa) => {
        if (sa.actionKind === 'set_field') return [texte(sa.fieldKey ?? sa.key)];
        if (sa.actionKind === 'clear_field') return champsAVider(sa).map((c) => c.key);
        if (sa.actionKind === 'google_sheets') return (reglageSheets(sa)?.colonnes ?? []).flatMap((c) => (c.source.type === 'champ' ? [c.source.cle] : []));
        return [];
      });
      // Une Sheet est choisie par l'espace d'origine, avec SON compte Google : l'écriture arrive à régler (sans Sheet),
      // son onglet et ses colonnes gardés pour la Sheet que l'autre espace choisira.
      const pointait = sas.some((sa) => sa.actionKind === 'google_sheets' && texte(sa.spreadsheetId) !== '');
      const sansSheet = (sa: Record<string, unknown>): Record<string, unknown> => (sa.actionKind === 'google_sheets' ? { ...sa, spreadsheetId: '', spreadsheetNom: '' } : sa);
      const data = Array.isArray(d.suite)
        ? { ...sansSheet(d), suite: d.suite.map((x: unknown) => (x !== null && typeof x === 'object' && !Array.isArray(x) ? sansSheet(x as Record<string, unknown>) : x)) }
        : sansSheet(d);
      return { data, raison: pointait ? 'google_sheets' : null, champs };
    }
    case 'field': return recopie(d, [texte(d.fieldKey ?? d.key)]);
    case 'condition': return recopie(d, famillesDeCondition(d).flatMap((f) => clesDesClauses(f.groupe.clauses)));
    // La source d'un bloc JS ancien vit encore dans `data.code`, que la copie refait : elle passe dans `data.js` avant.
    case 'js': return recopie({ ...d, js: sourceDuBlocJs(d) }, [texte(d.champSource), texte(d.champCible)]);
    case 'extraire': return recopie(d, [texte(d.champSource), ...lignesDuBloc(d).map((l) => l.champCible)]);
    case 'tag':
    case 'quick_message':
    case 'rcs_message':
    case 'wait':
    case 'vers_mba':
    case 'mba_handoff':
    case 'mba_disable':
      return recopie(d);
    default: {
      const jamais: never = n.type;
      throw new Error(`bloc sans règle de copie : ${String(jamais)}`);
    }
  }
}

/**
 * Copie un graphe (le brouillon de la source, lu par le store) pour l'espace de destination. Ids, positions, types et
 * arêtes sont gardés : les déclencheurs visent un `node.id`, et les sorties d'un agent passent par ses arêtes. Chaque
 * code public est refait au code client de la destination (`mintNodeCodes`, après avoir retiré celui de la source).
 */
export function copierGraphe(source: WorkflowGraph, codeClientDestination: string): GrapheCopie {
  const debranches: BlocDebranche[] = [];
  const cles = new Set<string>();
  const templates = new Map<string, { nom: string; langue: string }>();
  const imagesSource: string[] = [];
  const nodes = source.nodes.map((n): WorkflowNode => {
    const sort = sortDuBloc(n);
    if (sort.raison !== null) debranches.push({ nodeId: n.id, nom: nomDuBloc(n), type: n.type, raison: sort.raison });
    for (const c of sort.champs) if (c !== '' && !isSystemFieldKey(c)) cles.add(c);
    if (sort.template) templates.set(`${sort.template.nom}\u0000${sort.template.langue}`, sort.template);
    if ((n.type === 'quick_message' || n.type === 'rcs_message') && estImageDeLEspace(n.data.imageUrl)) imagesSource.push(texte(n.data.imageUrl));
    // Le PDF d'en-tête choisi dans un bloc « Envoi template » : un fichier de la médiathèque de l'espace source, lui aussi.
    if (n.type === 'template' && estImageDeLEspace(n.data.documentUrl)) imagesSource.push(texte(n.data.documentUrl));
    return { ...n, data: { ...sort.data, code: undefined } };
  });
  const graphe = mintNodeCodes({ nodes, edges: source.edges }, codeClientDestination);
  const codes = new Map<string, string>();
  for (const n of source.nodes) {
    const ancien = texte(n.data.code);
    const nouveau = graphe.nodes.find((x) => x.id === n.id)?.data.code;
    if (ancien !== '' && typeof nouveau === 'string') codes.set(ancien, nouveau);
  }
  return {
    graphe, debranches, clesDeChamp: [...cles], tags: tagsInGraph(graphe), templates: [...templates.values()], codes, imagesSource,
  };
}

/**
 * Un fichier de la médiathèque de l'espace (`src/http/rcs-media.ts`) : `/m/<code de 26 caractères>.<extension>`. La
 * forme exacte du code, et pas un simple chemin en `/m/`, qu'une adresse d'un autre site peut porter (relecture du lot 2).
 */
const FICHIER_DE_L_ESPACE = /^\/m\/[0-9a-hjkmnp-tv-z]{26}\.[a-z]+$/i;
function estImageDeLEspace(v: unknown): boolean {
  const u = texte(v);
  if (u === '') return false;
  try { return FICHIER_DE_L_ESPACE.test(new URL(u).pathname); } catch { return FICHIER_DE_L_ESPACE.test(u); }
}

/** Ce que le graphe désigne et qui peut partir avec lui (lots 2 et 3) : les mêmes clés que `copierGraphe` vide. */
export function referencesDuGraphe(graphe: WorkflowGraph): ReferenceDependance[] {
  return graphe.nodes.flatMap((n): ReferenceDependance[] => {
    const ref = (sorte: SorteDependance, v: unknown): ReferenceDependance[] => (texte(v) === '' ? [] : [{ nodeId: n.id, sorte, id: texte(v) }]);
    if (n.type === 'agent') return ref('agent', n.data.agentId);
    if (n.type === 'http') return ref('requete', n.data.requestId);
    if (n.type === 'email') return ref('modele_email', n.data.templateId);
    if (n.type === 'flow') return ref('flow', n.data.flowId);
    return [];
  });
}

/**
 * Pose les copies sur les blocs qui désignaient leur original. Un agent, une requête ou un Flow rebranchés sortent des
 * blocs débranchés ; un e-mail y reste, sa boîte d'envoi ne suit jamais. Pur : la copie d'origine n'est pas modifiée.
 */
export function rebrancher(copie: GrapheCopie, references: readonly ReferenceDependance[], r: Rebranchements): GrapheCopie {
  const rebranches = new Set<string>();
  const nodes = copie.graphe.nodes.map((n): WorkflowNode => {
    let data = n.data;
    for (const ref of references.filter((x) => x.nodeId === n.id)) {
      if (ref.sorte === 'agent') {
        const a = r.agents.get(ref.id);
        if (a) { data = { ...data, agentId: a.id, agentLabel: a.nom }; rebranches.add(n.id); }
      } else if (ref.sorte === 'requete') {
        const q = r.requetes.get(ref.id);
        if (q) { data = { ...data, requestId: q.id, requeteLabel: q.nom }; rebranches.add(n.id); }
      } else if (ref.sorte === 'flow') {
        const f = r.flows?.get(ref.id);
        if (f) { data = { ...data, flowId: f.id, flowName: f.nom }; rebranches.add(n.id); }
      } else {
        const m = r.modelesEmail.get(ref.id);
        if (m) data = { ...data, templateId: m };
      }
    }
    return data === n.data ? n : { ...n, data };
  });
  return {
    ...copie,
    graphe: { nodes, edges: copie.graphe.edges },
    debranches: copie.debranches.filter((d) => !rebranches.has(d.nodeId)),
  };
}

/**
 * Débranche les blocs template dont le template ne suit pas (lot 3) : absent de la destination, et ni coché ni
 * recréable. Son nom est vidé (un bloc sans template se joue en passe-plat, comme les autres blocs débranchés), et il
 * entre dans les blocs débranchés. Pur.
 */
export function debrancherTemplates(copie: GrapheCopie, nodeIds: ReadonlySet<string>): GrapheCopie {
  if (nodeIds.size === 0) return copie;
  const debranches = [...copie.debranches];
  const nodes = copie.graphe.nodes.map((n): WorkflowNode => {
    if (!nodeIds.has(n.id) || n.type !== 'template' || texte(n.data.templateName) === '') return n;
    debranches.push({ nodeId: n.id, nom: nomDuBloc(n), type: n.type, raison: 'template' });
    return { ...n, data: { ...n.data, templateName: '' } };
  });
  return { ...copie, graphe: { nodes, edges: copie.graphe.edges }, debranches };
}
