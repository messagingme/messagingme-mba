import type { WorkflowGraph, WorkflowNode, WorkflowNodeType } from './graph';
import { parseParamHints, type ParamSource } from '../crm/template';
import { delaiSansReponseMs, emailRecipientsOf, questionRows, sourceDuBlocJs, waitMode } from './engine';
import { famillesDeCondition, poigneeDeFamille, SORTIE_SINON } from './conditions';
import { reglagesQuestion } from './question-piece';
import { CODE_BLOC_RE, summarize } from './node-list';
import { entreeDuGraphe } from '../../web/lib/partage/ouverture-scenario';
import { champsAVider, etiquettesARetirer, sousActions } from '../../web/lib/partage/actions-bloc';
import { reglageSheets } from '../../web/lib/partage/action-sheets';
import { lignesDuBloc } from '../../web/lib/partage/extraire-json';
import { rangementDuBloc } from '../../web/lib/partage/rangement-formulaire';

/**
 * LA VUE D'UN GRAPHE EN LECTURE (lot 1 du CSM virtuel, B10, livraison 7g-6) : ce que `get_scenario` rend d'une version
 * que la recette ne sait pas dire (un bloc laissé à l'éditeur, des branches qui se rejoignent...), au lieu de la refuser.
 * Chaque bloc : son type, ce qu'il fait, lu par les MÊMES lectures que le moteur et l'éditeur (`questionRows`,
 * `emailRecipientsOf`, `famillesDeCondition`, `summarize`...), en clés anglaises, et ses sorties avec le bloc où elles
 * mènent.
 *
 * 🔴 Une lecture, jamais une recette : rien ne s'y réécrit, une réécriture reste à l'éditeur, ce que `not_describable`
 * dit avec la raison de la recette. Et une LISTE BLANCHE par type : `data` ne passe jamais brut, un champ que cette vue
 * ne connaît pas n'en sort pas (rien de secret, rien d'interne). Pur : aucune lecture en base.
 */

export interface SortieVue {
  /** La sortie telle que l'éditeur l'enregistre (`btn:0`, `row:1`, `timeout`...), `next` pour la sortie libre. */
  output: string;
  /** Ce qu'elle porte à l'écran quand la vue sait le dire (le texte d'un bouton, d'une ligne, une famille), sinon `null`. */
  label: string | null;
  /** L'identifiant du bloc où elle mène. */
  to: string;
}

export interface BlocVu {
  id: string;
  /** Le code public `nod_` du bloc, `null` s'il n'en a pas encore. */
  code: string | null;
  type: WorkflowNodeType;
  /** Le nom donné au bloc dans l'éditeur, `null` sans nom. */
  name: string | null;
  /** Sa ligne dans la console (`summarize`, « Contenu > Blocs »), en français. */
  summary: string;
  content: Record<string, unknown>;
  outputs: SortieVue[];
}

export interface VueDuGraphe {
  /** Pourquoi la recette ne le dit pas, et qu'une réécriture reste à l'éditeur (le refus de `decompilerGraphe`). */
  not_describable: string;
  /** L'identifiant du bloc d'entrée (`entreeDuGraphe`), `null` pour un graphe vide. */
  entry: string | null;
  blocks: BlocVu[];
}

const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const ouNull = (v: unknown): string | null => { const t = texte(v); return t === '' ? null : t; };
const liste = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const objet = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Une valeur simple (texte, nombre, oui ou non, ou leur liste), sinon rien : la vue ne recopie aucun objet d'une clause. */
const simple = (v: unknown): unknown => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v
  : Array.isArray(v) ? v.filter((x) => typeof x === 'string' || typeof x === 'number') : undefined);
/** Les clés d'une condition que le moteur lit (`Clause`) : `coerceConditionGroup` rend les clauses telles qu'enregistrées. */
const CLES_DE_CONDITION = ['kind', 'op', 'tag', 'key', 'value', 'valueType', 'amount', 'unit', 'days', 'time', 'values'] as const;
const clause = (c: unknown): Record<string, unknown> => {
  const o = objet(c);
  return Object.fromEntries(CLES_DE_CONDITION.map((k) => [k, simple(o[k])]).filter(([, v]) => v !== undefined));
};

/** Une source de variable de template, sous les noms de la vue. */
function source(s: ParamSource): Record<string, unknown> {
  switch (s.type) {
    case 'field': return { field: s.key };
    case 'attribute': return { attribute: s.key };
    case 'literal': return { text: s.value };
    case 'variable': return { variable: s.key };
    case 'now': return { now: true };
  }
}

/** Le délai « pas de réponse » d'un template ou d'une Question, tel qu'il est réglé, `null` sans délai. */
function sansReponse(n: WorkflowNode): { value: number; unit: string } | null {
  return delaiSansReponseMs(n) > 0 ? { value: Number(n.data.timeoutValue), unit: texte(n.data.timeoutUnit) || 'hours' } : null;
}

/** Une opération d'un bloc Action, par la lecture du moteur (`sousActions`). */
function operation(sa: Record<string, unknown>): Record<string, unknown> {
  const kind = texte(sa.actionKind);
  const champ = ouNull(sa.fieldKey ?? sa.key);
  switch (kind) {
    case 'add_tag': return { kind, tag: ouNull(sa.tag) };
    case 'remove_tag': return { kind, tags: etiquettesARetirer(sa) };
    case 'clear_field': return { kind, fields: Array.isArray(sa.champs) ? champsAVider(sa).map((c) => c.key) : champ === null ? [] : [champ] };
    case 'set_field': {
      const special = sa.valueKind === 'now' || sa.valueKind === 'derniere_saisie' ? texte(sa.valueKind) : null;
      return { kind, field: champ, ...(special === null ? { value: texte(sa.value) } : { value_from: special }) };
    }
    case 'google_sheets': {
      // Une écriture à moitié réglée se dit telle quelle : Claude voit ce qui manque.
      const r = reglageSheets(sa);
      if (r === null) return { kind, incomplete: true, spreadsheet_id: ouNull(sa.spreadsheetId), tab: ouNull(sa.onglet) };
      return {
        kind, spreadsheet_id: r.spreadsheetId, spreadsheet_name: r.spreadsheetNom, tab: r.onglet, mode: r.mode,
        phone_column: r.colonneTelephone, workspace_column: r.colonneEspace,
        columns: r.colonnes.map((c) => ({
          header: c.entete,
          ...(c.source.type === 'champ' ? { field: c.source.cle } : c.source.type === 'calcul' ? { computed: c.source.valeur } : { text: c.source.valeur }),
        })),
      };
    }
    default: return { kind };
  }
}

/** Ce que fait un bloc, sous les noms de la vue (liste blanche par type). */
function contenu(n: WorkflowNode): Record<string, unknown> {
  const d = n.data;
  switch (n.type) {
    case 'template':
      return {
        template: ouNull(d.templateName), language: ouNull(d.language),
        variables: (parseParamHints(d.variables, { accepterVariables: true }) ?? []).map((v) => ({ position: v.position, ...source(v.source) })),
        buttons: liste(d.templateButtons).map((b) => ({ type: ouNull(objet(b).type), text: texte(objet(b).text) })),
        // Un carrousel n'a aucun bouton de premier niveau : ceux de ses cartes, par leur carte, leur type et leur texte,
        // jamais un lien ni un média (relecture de la 7g-6).
        cards: liste(d.templateCards).map(objet).map((c) => ({ card: carteDe(texte(c.handle)), type: ouNull(c.type), text: texte(c.text) })),
        // Le PDF d'en-tête choisi dans le bloc, à la place du fichier du template ; null = celui du template.
        document: ouNull(d.documentUrl),
        no_answer_after: sansReponse(n),
      };
    case 'quick_message':
      return {
        text: texte(d.body), file: ouNull(d.imageUrl), quick_replies: liste(d.quickReplies).map(texte),
        link: d.lienActif === true ? { text: ouNull(d.lienTexte), url: ouNull(d.lienUrl) } : null,
      };
    case 'question': {
      const r = reglagesQuestion(n);
      return {
        text: texte(d.body), rows: questionRows(n).map((l) => ({ title: l.title, description: l.description ?? null })),
        button: ouNull(d.buttonLabel), field: r.champ, stores_row_title: r.rangerLigne, expects_file: r.genres, no_answer_after: sansReponse(n),
      };
    }
    case 'rcs_message':
      return { text: texte(d.text), image: ouNull(d.imageUrl), suggestions: liste(d.suggestions).map((s) => texte(objet(s).text)) };
    case 'flow':
      return { form_id: ouNull(d.flowId), form: ouNull(d.flowName), text: ouNull(d.body), button: ouNull(d.cta), answers_to_fields: rangementDuBloc(d) };
    case 'action': return { operations: sousActions(d).map(operation) };
    case 'tag': return { tag: ouNull(d.tag) };
    case 'field': return { field: ouNull(d.fieldKey ?? d.key), value: texte(d.value) };
    case 'wait': {
      const mode = waitMode(n);
      if (mode === 'date') return { mode: 'date', until: ouNull(d.waitDate) };
      if (mode === 'heures_ouvrees') return { mode: 'business_hours' };
      return { mode: 'delay', delay: Number(d.delay ?? 0), unit: texte(d.unit) || 'hours' };
    }
    case 'condition':
      return {
        families: famillesDeCondition(d).map((f) => ({ name: f.nom === '' ? null : f.nom, match: f.groupe.match, conditions: f.groupe.clauses.map(clause) })),
      };
    case 'agent':
      return {
        agent_id: ouNull(d.agentId), agent: ouNull(d.agentLabel),
        outputs: liste(d.sorties).map((s) => ({ code: texte(objet(s).code), label: texte(objet(s).label) })),
      };
    case 'email':
      return {
        account_id: ouNull(d.emailAccountId), template_id: ouNull(d.templateId),
        to: (emailRecipientsOf(d.to) ?? []).map((r) => (r.kind === 'literal' ? { address: r.value } : { field: r.field })),
      };
    case 'http': return { call_id: ouNull(d.requestId), call: ouNull(d.requeteLabel), field: ouNull(d.champCible) };
    case 'js': return { code: sourceDuBlocJs(d), source: ouNull(d.champSource), field: ouNull(d.champCible) };
    case 'extraire':
      return { source: ouNull(d.champSource), lines: lignesDuBloc(d).map((l) => ({ path: l.chemin, take: l.mesure, field: l.champCible })) };
    case 'aller_a': return { target_code: ouNull(d.cible), target: ouNull(d.cibleLibelle) };
    case 'inbox': {
      // Le groupe (lot 3 des groupes) l'emporte sur le membre, comme dans le moteur (`walk`) : la vue dit ce qui se fera.
      const groupe = ouNull(d.groupeA);
      return groupe !== null ? { assigned_to: null, assigned_group: groupe } : { assigned_to: ouNull(d.assigneA) };
    }
    case 'vers_mba':
    case 'mba_handoff':
    case 'mba_disable':
      return {};
  }
}

/** Le numéro (à partir de 1) de la carte d'un bouton de carrousel, lu sur sa poignée (`card:<i>:btn:<j>`), sinon `null`. */
function carteDe(poignee: string): number | null {
  const m = /^card:(\d+):btn:\d+$/.exec(poignee);
  return m ? Number(m[1]) + 1 : null;
}

/** Ce qu'une sortie porte à l'écran, quand la vue sait le dire : le texte d'un bouton, d'une ligne, une famille. */
function libelle(n: WorkflowNode, handle: string): string | null {
  const rang = (re: RegExp): number | null => { const m = re.exec(handle); return m ? Number(m[1]) : null; };
  // Un bouton d'une carte de carrousel, réponse ou clic d'un lien : sa carte et son texte (`templateCards`), sinon son rang.
  const carte = /^(?:clic:)?card:(\d+):btn:(\d+)$/.exec(handle);
  if (carte !== null && n.type === 'template') {
    const poignee = `card:${carte[1]}:btn:${carte[2]}`;
    const texteDuBouton = ouNull(liste(n.data.templateCards).map(objet).find((c) => texte(c.handle) === poignee)?.text);
    return `carte ${Number(carte[1]) + 1}${texteDuBouton === null ? `, bouton ${Number(carte[2]) + 1}` : ` : ${texteDuBouton}`}`;
  }
  const bouton = rang(/^(?:clic:)?btn:(\d+)$/);
  if (bouton !== null) {
    if (n.type === 'template') return ouNull(objet(liste(n.data.templateButtons)[bouton]).text);
    if (n.type === 'quick_message') return ouNull(liste(n.data.quickReplies)[bouton]);
  }
  const ligne = rang(/^row:(\d+)$/);
  if (ligne !== null && n.type === 'question') return questionRows(n)[ligne]?.title ?? null;
  if (n.type === 'condition') {
    if (handle === SORTIE_SINON) return 'Sinon';
    const f = famillesDeCondition(n.data).find((x) => poigneeDeFamille(x.code) === handle);
    return f === undefined || f.nom === '' ? null : f.nom;
  }
  if (n.type === 'agent' && handle.startsWith('sortie:')) {
    const code = handle.slice('sortie:'.length);
    return ouNull(liste(n.data.sorties).map(objet).find((s) => texte(s.code) === code)?.label);
  }
  return null;
}

/** La vue d'un graphe que la recette ne dit pas : `raison`, le message du refus de `decompilerGraphe`. */
export function vueDuGraphe(g: WorkflowGraph, raison: string): VueDuGraphe {
  return {
    not_describable: raison,
    entry: entreeDuGraphe(g)?.id ?? null,
    blocks: g.nodes.map((n) => ({
      id: n.id,
      // Seul un code `nod_` est le code d'un bloc : une ancienne Fonction JS garde son source dans `data.code`
      // (`sourceDuBlocJs`), qui n'en est pas un (relecture de la 7g-6). Comme `collectNodes`.
      code: CODE_BLOC_RE.test(texte(n.data.code)) ? texte(n.data.code) : null,
      type: n.type,
      name: ouNull(n.data.name),
      summary: summarize(n.type, n.data),
      content: contenu(n),
      outputs: g.edges.filter((e) => e.source === n.id).map((e) => {
        const output = e.sourceHandle ?? 'next';
        return { output, label: e.sourceHandle === undefined ? null : libelle(n, e.sourceHandle), to: e.target };
      }),
    })),
  };
}
