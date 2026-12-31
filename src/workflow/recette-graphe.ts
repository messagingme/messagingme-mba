import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { WorkflowEdge, WorkflowGraph, WorkflowNode } from './graph';
import { MAX_NODES } from './graph';
import { parseParamHints, type ParamSource } from '../crm/template';
import { entreeDuGraphe } from '../../web/lib/partage/ouverture-scenario';
import { SORTIE_HUMAIN, SORTIE_TIMEOUT } from '../../web/lib/partage/sorties-agent';
import { champsAVider, etiquettesARetirer, sousActions } from '../../web/lib/partage/actions-bloc';
import { reglageSheets, type SourceColonne } from '../../web/lib/partage/action-sheets';
import {
  ATTRIBUTS_RECETTE, type Attente, type Branche, type DestinataireEmail, type Echeance, type Etape, type EtapeAction,
  type EtapeAppelApi, type EtapeAttente, type EtapeEmail, type EtapeExtraire, type EtapeFonctionJs, type EtapeFormulaire,
  type EtapeMessage, type EtapeQuestion, type EtapeRcs, type EtapeTemplate, type LigneMenu, type Lu, type Operation, type RefusRecette,
  lireContenuRcs,
  type SourceRecette, type UniteAttente, ATTENTE_MAX_JOURS, CHAMPS_SANS_ADRESSE, empreinteRecette, lireRecette, OPERATIONS_MAX,
  SOURCE_MAINTENANT, VALEUR_CHAMP_RECETTE_MAX, FICHIER_RECETTE, LIEN_RECETTE,
  type ClauseCondition, type EtapeAgent, type EtapeCondition, type FamilleCondition, ATTRIBUTS_CONDITION, CHAMP_DERNIER_MESSAGE,
  CHAMP_LANGUE, CHAMP_PAYS, CHAMP_STATUT, CLAUSES_FAMILLE_MAX, OPERATEURS_DATE, OPERATEURS_JSON, OPERATEURS_NOMBRE, OPERATEURS_OUI_NON,
  OPERATEURS_TEXTE, SORTIES_RESERVEES_AGENT,
} from './recette';
import { delaiSansReponseMs, emailRecipientsOf, QUESTION_UNITS, questionRows, sourceDuBlocJs, UNIT_MS, WAIT_MAX_MS, waitMode } from './engine';
import { CODE_PREMIERE_FAMILLE, famillesDeCondition, parseInstant, poigneeDeFamille, SORTIE_SINON, sortiesDeCondition } from './conditions';
import { estCleFiltrable, lireFiltreFiche } from '../crm/filtre-fiche';
import { reglagesQuestion } from './question-piece';
import { SORTIE_FICHIER } from '../../web/lib/partage/question-piece';
import { SORTIE_NON_LIVRE } from '../../web/lib/partage/sortie-non-livre';
import { estSortieClicLien, handleClicLien } from '../../web/lib/partage/sortie-clic-lien';
import { SORTIE_FORMULAIRE_REMPLI } from '../../web/lib/partage/sorties-formulaire';
import { rangementDuBloc } from '../../web/lib/partage/rangement-formulaire';
import { lignesDuBloc } from '../../web/lib/partage/extraire-json';

/**
 * COMPILER UNE RECETTE EN GRAPHE, ET L'INVERSE (spec `docs/superpowers/specs/2026-11-02-scenarios-api-design.md`).
 *
 * Pur : ce que la recette nomme (templates chez Meta, agents, champs, formulaires) a été lu avant (`ReferencesResolues`).
 *
 * 🔴 LE GRAPHE PRODUIT EST CELUI QUE LA CONSOLE ÉCRIT, champ pour champ : `templateButtons` recopiés du template
 * approuvé, branches `btn:<index du bouton>`, sorties de l'agent recopiées dans le bloc (`data.sorties`), arête libre
 * pour la réponse écrite. Le moteur ne connaît que cette forme ; une forme voisine y deviendrait un passe-plat muet.
 * Depuis la 7g-7 : l'Attente (`waitMode`, `delay`, `unit`, `waitDate`), le Formulaire (`flowId`, `flowName`, `body`, `cta`,
 * sortie `rempli`), « Extraire du JSON » (`champSource`, `lignes`), le champ rempli par la date ou la dernière saisie
 * (`valueKind`) et la sortie « A cliqué sur le lien » d'un template (`clic:btn:<rang>`). Depuis la 7g-8 : l'E-mail
 * (`emailAccountId`, `templateId`, `to`), l'Appel API (`requestId`, `requeteLabel`, `champCible`) et la Fonction JS (`js`,
 * `champSource`, `champCible`). Depuis la 7g-9 : la Condition (`match` et `clauses`, ou `familles` ; sorties `true`,
 * `famille:<code>` et `false`) et les suites des sorties d'un agent (`sortie:<code>`, `sortie:humain`, `timeout`,
 * `sortie:sans_source`, `sortie:plafond`, `sortie:echec`).
 *
 * 🔴 L'IDENTIFIANT D'UN BLOC SE DÉRIVE DE SON CHEMIN DANS L'ARBRE (l'entrée, puis le texte de chaque bouton suivi), DE
 * SON TYPE ET DE LA SIGNATURE DE SES SORTIES (les boutons du template, les réponses rapides dans leur ordre). Un clic
 * revient par POSITION (`btn:<i>`) : un bloc dont les sorties ont bougé change donc d'id, et le contact qui attendait
 * sur l'ancien tombe dans le cas d'un bloc retiré au lieu de suivre la branche qui occupe désormais sa position. Un bloc
 * inchangé garde son id, et le contact reprend au bon endroit (`grapheDuRun` lit le graphe publié). Le code public
 * `nod_` (visé par `/v1/sends` et les « Aller à ») se reprend, lui, par le CHEMIN seul : il suit l'étape, pas ses sorties.
 * Une Attente, un Formulaire et un « Extraire du JSON » ont des sorties fixes : leur signature est vide, et changer leur
 * durée, leur formulaire ou leurs lignes AU MÊME CHEMIN garde leur id.
 *
 * 🔴 UN BLOC QUI PEUT RETENIR UN CONTACT (`retientUnContact`) S'APPARIE D'ABORD PAR SA SOUS-RECETTE, PUIS PAR SON CHEMIN
 * (relecture de la 7g-7). Une étape insérée ou retirée au-dessus d'une Attente la déplace dans l'arbre : par le chemin
 * seul, elle prenait un id neuf (ses contacts se réveillaient sur un bloc absent et sortaient du parcours sans trace), ou
 * l'id de l'Attente voisine (ses contacts sautaient la durée). Retrouvé ailleurs avec la même sous-recette relue, le
 * même type et la même signature, il garde son id et son code (`apparier`) ; modifié ET déplacé, ou retiré, il en perd
 * l'id, et le récapitulatif de mise en ligne le dit (`blocsQuiRetiennentPerdus`). Un id neuf ne reprend jamais celui
 * d'un bloc remplacé.
 */

export type TemplateResolu =
  | {
    etat: 'approuve'; boutons: ReadonlyArray<{ type: string; text: string } & Record<string, unknown>>; variables: number;
    indices: ReadonlyArray<{ position: number; source: ParamSource }>;
    /** Pourquoi ce template n'envoie pas un PDF choisi dans le bloc (`document`), ou `null` s'il l'envoie. */
    refusDocument: string | null;
  }
  | { etat: 'absent' }
  | { etat: 'non_approuve'; statut: string }
  | { etat: 'non_envoyable'; raison: string };
export interface AgentResolu { actif: boolean; label: string; sorties: ReadonlyArray<{ code: string; label: string }> }
/** Un formulaire WhatsApp PUBLIÉ de l'espace : son nom, que le bloc recopie. */
export interface FormulaireResolu { nom: string }
export interface ReferencesResolues {
  templates: ReadonlyMap<string, TemplateResolu>;
  agents: ReadonlyMap<string, AgentResolu>;
  champs: ReadonlySet<string>;
  /**
   * Les champs de type JSON de l'espace (7g-7) : la seule source qu'un « Extraire du JSON » lit (le panneau ne propose
   * qu'eux), et jamais la cible d'un champ rempli par la date ou une saisie (le panneau les retire de sa liste).
   */
  champsJson: ReadonlySet<string>;
  /** Les formulaires WhatsApp PUBLIÉS de l'espace, par identifiant (7g-7) : seul un formulaire publié part vers un contact. */
  formulaires: ReadonlyMap<string, FormulaireResolu>;
  /**
   * L'instant de l'écriture et le fuseau de l'espace (relecture de la 7g-7) : une Attente datée se juge contre eux, et
   * sans eux elle est refusée. Lus seulement pour une recette qui en porte une (`referencesDe`).
   */
  horloge?: { maintenant: number; fuseau: string };
  /**
   * Les membres actifs de l'espace (identifiant vers nom affichable) et ses groupes (Business et Entreprise), lus seulement
   * pour une recette dont un passage à l'équipe les nomme : le bloc « Assigner » recopie le nom, comme son panneau.
   */
  membres?: ReadonlyMap<string, string>;
  groupes?: ReadonlyMap<string, string>;
  /**
   * Les Sheets choisies dans l'espace (identifiant vers nom, intégration Google Sheets), lues seulement pour une recette
   * qui en écrit une : une Action n'écrit que dans l'une d'elles, et le bloc recopie le nom, comme son panneau.
   */
  sheets?: ReadonlyMap<string, string>;
  /** Les boîtes d'envoi de l'espace, par identifiant (7g-8) : un bloc E-mail n'envoie que par l'une d'elles. */
  boitesEmail: ReadonlySet<string>;
  /** Les modèles d'e-mail de l'espace, par identifiant (7g-8). */
  modelesEmail: ReadonlySet<string>;
  /** Les appels déclarés dans Connecteurs API, par identifiant (7g-8), et le libellé que le bloc recopie. */
  appels: ReadonlyMap<string, { label: string }>;
  /**
   * Le type de chaque champ de l'espace, socle compris (7g-9) : il décide des opérateurs qu'une Condition propose sur lui,
   * et de la forme que le panneau pose (`datetime` pour une date, `valueType: 'number'` pour un nombre). Lu avec les
   * champs ; absent, une condition sur un champ est refusée, comme une Attente datée sans `horloge`.
   */
  typesChamps?: ReadonlyMap<string, string>;
}

export const cleTemplateRecette = (nom: string, langue: string): string => `${nom}|${langue}`;

/** Le nom du bloc qui clôt les sorties d'un agent : le même rôle que `BLOC_FIN` du répondeur, lisible dans la console. */
const NOM_FIN = 'Fin du parcours';
const PAS_X = 340;
const PAS_Y = 160;

const refus = (chemin: string, message: string, code: RefusRecette['code']): RefusRecette =>
  ({ ok: false, code, message: `${chemin} : ${message}`, chemin });

/** Un chemin dans l'arbre : des segments, sérialisés en JSON pour qu'aucun texte de bouton ne se confonde avec un autre. */
type Chemin = readonly string[];
const cle = (c: Chemin): string => JSON.stringify(c);
const idDe = (c: Chemin, type: string, signature: string): string =>
  `n_${createHash('sha256').update(JSON.stringify([c, type, signature])).digest('hex').slice(0, 16)}`;

const versSource = (s: SourceRecette): ParamSource =>
  'champ' in s ? { type: 'field', key: s.champ } : 'texte' in s ? { type: 'literal', value: s.texte } : { type: 'attribute', key: s.attribut };

const citeTextes = (textes: readonly string[]): string =>
  textes.length === 0 ? 'ce template n’a aucune réponse rapide' : `les réponses rapides du template sont ${textes.map((t) => `« ${t} »`).join(', ')}`;
const citeLiens = (textes: readonly string[]): string =>
  textes.length === 0 ? 'ce template n’a aucun bouton lien' : `les boutons lien du template sont ${textes.map((t) => `« ${t} »`).join(', ')}`;

/** Ce que le graphe remplacé lègue au nouveau (`apparier`). */
interface Appariement {
  /**
   * Les blocs du graphe remplacé, par chemin : leur code `nod_` se reprend à type égal, leur id et leur place à type et
   * signature égaux (`signatureDe`), sauf s'ils sont promis à une reprise ailleurs.
   */
  precedents: ReadonlyMap<string, WorkflowNode>;
  /** Par chemin neuf, le bloc remplacé qui peut retenir un contact et qu'il continue (même sous-recette relue). */
  reprises: ReadonlyMap<string, { avant: WorkflowNode; memeChemin: boolean }>;
  /** Les ids des blocs remplacés promis à une reprise : leur ancien chemin ne les reprend plus. */
  promis: ReadonlySet<string>;
  /** Par chemin neuf, le code `nod_` qu'il reprend d'un bloc remplacé de même type et même sous-recette (`apparier`). */
  codes: ReadonlyMap<string, string>;
  /** Les ids des blocs remplacés dont le code est ainsi repris : leur ancien chemin ne le redonne pas. */
  codesPris: ReadonlySet<string>;
  /** Les ids qu'un bloc neuf ne prend jamais : ceux du graphe remplacé. */
  interdits: ReadonlySet<string>;
}

const SANS_PRECEDENT: Appariement = {
  precedents: new Map(), reprises: new Map(), promis: new Set(), codes: new Map(), codesPris: new Set(), interdits: new Set(),
};

/** Le code public `nod_` d'un bloc, s'il en a un. */
const codeDe = (n: WorkflowNode): string | null => (typeof n.data.code === 'string' && n.data.code !== '' ? n.data.code : null);

interface Chantier extends Omit<Appariement, 'interdits'> {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  rang: number;
  /** Les ids déjà posés, et ceux du graphe remplacé. */
  pris: Set<string>;
}

/**
 * Un bloc où un contact peut rester (le moteur le pose en `waiting` ou en `sleeping` dessus, `walk`) : une Attente, une
 * Question, un template, un Formulaire, un agent IA, un message à réponses rapides (pas celui à bouton de lien, dont le
 * moteur vide les réponses). Son id est l'adresse de ce contact.
 */
export function retientUnContact(n: WorkflowNode): boolean {
  // Un bloc RCS (livraison 7.7) attend la remise du message ou le clic d'un bouton Réponse (`runEnAttenteSur`).
  if (n.type === 'wait' || n.type === 'question' || n.type === 'template' || n.type === 'flow' || n.type === 'agent' || n.type === 'rcs_message') return true;
  return n.type === 'quick_message' && n.data.lienActif !== true
    && Array.isArray(n.data.quickReplies) && n.data.quickReplies.some((q) => String(q ?? '').trim() !== '');
}

/**
 * Les blocs du graphe en ligne où un contact peut attendre et que le graphe qui le remplace n'a plus sous le même id : un
 * contact qui y attend au moment de la publication sort du parcours à son réveil ou à sa réponse (`reprendre`, `advance`).
 */
export function blocsQuiRetiennentPerdus(enLigne: WorkflowGraph, remplacant: WorkflowGraph): WorkflowNode[] {
  const restent = new Set(remplacant.nodes.map((n) => n.id));
  return enLigne.nodes.filter((n) => retientUnContact(n) && !restent.has(n.id));
}

/**
 * La signature qu'aurait un bloc du graphe remplacé une fois compilé : la même que celle que `poser` reçoit pour son
 * type (le template et ses boutons, les réponses rapides, l'agent et ses sorties, les lignes et l'échéance d'une
 * Question, rien pour l'équipe, la fin, l'Action, l'Attente, le Formulaire, « Extraire du JSON », l'E-mail, l'Appel API, la
 * Fonction JS et la Condition, qui ne retient aucun contact). À
 * chemin, type et signature égaux, c'est le même bloc, et il garde son id : un contact qui attend dessus reprend là.
 * 🔴 Sans elle, seul le code `nod_` était repris, et un scénario dessiné dans la console, dont les blocs portent des UUID,
 * changeait l'id de CHACUN à sa réécriture par Claude : publiée, elle faisait perdre leur bloc à tous les parcours en
 * cours (relecture du lot D du CSM, B4). `tests/workflow-recette-graphe.test.ts` tient la parité avec `poser`.
 */
function signatureDe(n: WorkflowNode): string {
  if (n.type === 'template') {
    const boutons = Array.isArray(n.data.templateButtons) ? (n.data.templateButtons as Array<{ type?: unknown; text?: unknown }>) : [];
    return JSON.stringify([String(n.data.templateName ?? '').trim(), String(n.data.language ?? 'fr'), boutons.map((b) => [b.type, b.text])]);
  }
  if (n.type === 'quick_message') {
    const textes = Array.isArray(n.data.quickReplies) ? (n.data.quickReplies as unknown[]).map((q) => String(q ?? '').trim()) : [];
    return JSON.stringify(textes);
  }
  if (n.type === 'rcs_message') return JSON.stringify(reponsesRcsDuBloc(n));
  if (n.type === 'agent') return JSON.stringify([String(n.data.agentId ?? '').trim(), codesDuBloc(n)]);
  if (n.type === 'question') return signatureQuestion(questionRows(n).map((r) => r.title), delaiSansReponseMs(n) > 0, reglagesQuestion(n).genres !== null);
  return '';
}

/** Les sorties d'une Question : le titre de chaque ligne (un choix revient par position, `row:<i>`), l'échéance et le fichier attendu. */
const signatureQuestion = (titres: readonly string[], echeance: boolean, fichier: boolean): string => JSON.stringify([titres, echeance, fichier]);

/** Le texte des boutons Réponse d'un bloc RCS, dans l'ordre où le contact les voit : le rang de chacun est sa sortie `btn:<i>`. */
function reponsesRcsDuBloc(n: WorkflowNode): string[] {
  const boutons = Array.isArray(n.data.suggestions) ? (n.data.suggestions as Array<{ kind?: unknown; text?: unknown }>) : [];
  return boutons.filter((b) => b?.kind === 'reply').map((b) => String(b.text ?? '').trim());
}

/** Les codes des règles d'arrêt recopiées dans un bloc agent, tels quels et dans leur ordre : ceux de sa signature. */
function codesDuBloc(n: WorkflowNode): unknown[] {
  return Array.isArray(n.data.sorties) ? (n.data.sorties as Array<{ code?: unknown }>).map((s) => s.code) : [];
}

/**
 * 🔴 LA COPIE FIGÉE DES RÈGLES D'UN AGENT (relecture de la 7g-9, R1, défaut d'avant en production). Le bloc agent garde la
 * copie des règles d'arrêt prise quand l'agent a été choisi (le panneau le signale : « Les règles d’arrêt de cet agent ont
 * changé »), et sa relecture « à l'identique » se juge sur elle, alors que la compilation relie les règles ACTUELLES de la
 * fiche. Une règle ajoutée depuis, qui ne mène nulle part et passe donc à l'équipe, se serait mise à finir en silence à la
 * première réécriture de `{ agent }`, et le bloc aurait changé d'identifiant (sa signature) : les contacts en conversation
 * avec l'agent perdaient leur place. Le bloc du graphe remplacé qui porte cet agent sous une autre copie que la fiche se
 * cherche partout, pas seulement au même chemin : une étape insérée au-dessus de l'agent le déplace, et le même dommage
 * passerait par là. La réécriture est REFUSÉE (`compilerAgent`), plutôt que compilée sur la copie figée : `{ agent }`
 * garde un seul sens, celui que Claude et l'API lisent (les règles actuelles de l'agent vers la fin), au lieu de dépendre
 * d'une copie que ni la recette ni sa relecture ne montrent ; et le refus dit les deux issues.
 */
function blocDeCopieFigee(chantier: Chantier, agentId: string, signature: string): WorkflowNode | undefined {
  return [...chantier.precedents.values()].find((n) => n.type === 'agent' && String(n.data.agentId ?? '').trim() === agentId && signatureDe(n) !== signature);
}

/**
 * Compile une recette déjà lue (`lireRecette`). `precedent` : le graphe qu'elle remplace (le publié, ou le brouillon en
 * cours pour une écriture en brouillon), dont les blocs se reprennent (`apparier`), ids, codes `nod_` et places. Les
 * blocs sans code en reçoivent un ensuite (`mintNodeCodes`, par l'appelant). Avec un `precedent`, la recette se compile
 * deux fois : la première, sans lui, donne la sous-recette relue de chaque bloc neuf, que l'appariement compare.
 */
export function compilerRecette(entree: Etape, refs: ReferencesResolues, precedent: WorkflowGraph | null): Lu<WorkflowGraph> {
  const neuf = compilerAvec(entree, refs, SANS_PRECEDENT);
  if (!neuf.ok || !precedent) return neuf;
  return compilerAvec(entree, refs, apparier(precedent, neuf.valeur));
}

function compilerAvec(entree: Etape, refs: ReferencesResolues, a: Appariement): Lu<WorkflowGraph> {
  const chantier: Chantier = {
    nodes: [], edges: [], rang: 0, precedents: a.precedents, reprises: a.reprises, promis: a.promis, codes: a.codes, codesPris: a.codesPris,
    pris: new Set(a.interdits),
  };
  const r = compilerEtape(entree, 'entree', ['e'], 0, refs, chantier);
  if (!r.ok) return r;
  if (chantier.nodes.length > MAX_NODES) return refus('entree', `${MAX_NODES} blocs au plus une fois compilé`, 'invalid_body');
  return { ok: true, valeur: { nodes: chantier.nodes, edges: chantier.edges } };
}

/**
 * 🔴 L'APPARIEMENT DES BLOCS QUI PEUVENT RETENIR UN CONTACT, PAR SOUS-RECETTE D'ABORD (relecture de la 7g-7). Chaque
 * bloc neuf qui retient un contact reprend le bloc remplacé de même type, même signature et même sous-recette relue
 * (`decompiler`, son empreinte à chaque chemin), pas encore promis : au même chemin d'abord (le chemin départage deux
 * sous-recettes égales), puis ailleurs, dans l'ordre de l'arbre. Les autres blocs gardent la règle du chemin. Un graphe
 * remplacé que la recette ne décrit pas ne lègue rien (l'écriture le refuse de toute façon, `remplacerScenario`).
 *
 * 🔴 LE CODE `nod_` DE TOUT BLOC SUIT AUSSI SA SOUS-RECETTE (relecture de la 7g-9). C'est l'adresse publique d'un bloc :
 * un « Aller à » depuis un autre scénario, ou un `/v1/sends`, la vise. À la règle du chemin seule, réordonner deux familles
 * d'une Condition (leurs suites ont pour chemin leur rang) échangeait les codes de leurs suites, et en insérer une
 * au-dessus donnait à la nouvelle celui de l'ancienne première : le contact visé partait sur une autre branche. Un bloc
 * codé lègue donc son code au bloc neuf de même type et même sous-recette, au même chemin d'abord, puis ailleurs ; un bloc
 * repris le prend du bloc qu'il continue ; un code ne se donne qu'une fois, et un bloc retouché garde celui de son chemin
 * s'il n'est parti nulle part ailleurs.
 */
function apparier(precedent: WorkflowGraph, neuf: WorkflowGraph): Appariement {
  const avant = decompiler(precedent, true);
  const apres = decompiler(neuf, true);
  if (!avant.lu.ok || !apres.lu.ok) return { ...SANS_PRECEDENT, precedents: avant.chemins };
  const reprises = new Map<string, { avant: WorkflowNode; memeChemin: boolean }>();
  const promis = new Set<string>();
  const candidats = [...apres.chemins].filter(([, n]) => retientUnContact(n));
  const memeBloc = (a: WorkflowNode, cheminAvant: string, n: WorkflowNode, cheminNeuf: string): boolean =>
    !promis.has(a.id) && a.type === n.type && signatureDe(a) === signatureDe(n)
    && avant.empreintes.get(cheminAvant) !== undefined && avant.empreintes.get(cheminAvant) === apres.empreintes.get(cheminNeuf);
  for (const [c, n] of candidats) {
    const a = avant.chemins.get(c);
    if (a && memeBloc(a, c, n, c)) {
      reprises.set(c, { avant: a, memeChemin: true });
      promis.add(a.id);
    }
  }
  for (const [c, n] of candidats) {
    if (reprises.has(c)) continue;
    const trouve = [...avant.chemins].find(([ca, a]) => memeBloc(a, ca, n, c));
    if (trouve) {
      reprises.set(c, { avant: trouve[1], memeChemin: false });
      promis.add(trouve[1].id);
    }
  }
  const codes = new Map<string, string>();
  const codesPris = new Set<string>();
  const donner = (c: string, a: WorkflowNode): void => {
    const code = codeDe(a);
    if (code === null) return;
    codes.set(c, code);
    codesPris.add(a.id);
  };
  for (const [c, r] of reprises) donner(c, r.avant);
  const memeContenu = (a: WorkflowNode, cheminAvant: string, n: WorkflowNode, cheminNeuf: string): boolean =>
    !codesPris.has(a.id) && codeDe(a) !== null && a.type === n.type
    && avant.empreintes.get(cheminAvant) !== undefined && avant.empreintes.get(cheminAvant) === apres.empreintes.get(cheminNeuf);
  for (const [c, n] of apres.chemins) {
    const a = avant.chemins.get(c);
    if (!codes.has(c) && a && memeContenu(a, c, n, c)) donner(c, a);
  }
  for (const [c, n] of apres.chemins) {
    if (codes.has(c)) continue;
    const trouve = [...avant.chemins].find(([ca, a]) => memeContenu(a, ca, n, c));
    if (trouve) donner(c, trouve[1]);
  }
  return { precedents: avant.chemins, reprises, promis, codes, codesPris, interdits: new Set(precedent.nodes.map((n) => n.id)) };
}

function poser(
  chantier: Chantier, chemin: Chemin, type: WorkflowNode['type'], profondeur: number, data: Record<string, unknown>, signature = '',
): string {
  const reprise = chantier.reprises.get(cle(chemin));
  const auChemin = chantier.precedents.get(cle(chemin));
  // Le bloc qu'il continue : celui de même sous-recette (`apparier`), sinon celui de son chemin s'il n'est promis à personne.
  const avant = reprise?.avant ?? (auChemin !== undefined && !chantier.promis.has(auChemin.id) ? auChemin : undefined);
  const meme = avant !== undefined && (reprise !== undefined || (avant.type === type && signatureDe(avant) === signature));
  const id = meme ? avant.id : idNeuf(chantier, chemin, type, signature);
  chantier.pris.add(id);
  // Le code suit la sous-recette (`apparier`), sinon le chemin, s'il n'est pas déjà parti avec son contenu ailleurs.
  const code = chantier.codes.get(cle(chemin))
    ?? (avant?.type === type && !chantier.codesPris.has(avant.id) ? codeDe(avant) : null);
  // Un bloc déplacé reprend son id, pas sa place : elle est celle d'un autre étage de l'arbre.
  const garderPlace = meme && avant.position !== undefined && reprise?.memeChemin !== false;
  const position = garderPlace ? { x: avant.position.x, y: avant.position.y } : { x: profondeur * PAS_X, y: chantier.rang * PAS_Y };
  chantier.nodes.push({ id, type, position, data: code ? { ...data, code } : data });
  chantier.rang += 1;
  return id;
}

/**
 * L'id d'un bloc neuf : celui de son chemin, sauf s'il est déjà pris, par un bloc posé ou par un bloc du graphe remplacé
 * (repris ailleurs, ou retiré) : un contact qui attendait sur ce bloc-là ne doit pas se réveiller sur celui-ci.
 */
function idNeuf(chantier: Chantier, chemin: Chemin, type: string, signature: string): string {
  let id = idDe(chemin, type, signature);
  for (let n = 1; chantier.pris.has(id); n += 1) id = idDe(chemin, type, `${signature}#${n}`);
  return id;
}

function relier(chantier: Chantier, source: string, cible: string, handle?: string): void {
  chantier.edges.push({ id: `${source}>${handle ?? 'libre'}`, source, target: cible, ...(handle ? { sourceHandle: handle } : {}) });
}

/** Compile une étape et rend l'id de son bloc. */
function compilerEtape(e: Etape, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  if ('humain' in e) {
    // Les clés du panneau (`web/lib/cible-du-bloc.ts`) : l'identifiant et le nom recopié, un membre OU un groupe.
    const { membre, groupe } = e.humain;
    if (membre !== undefined) {
      const nom = refs.membres?.get(membre);
      if (nom === undefined) return refus(`${chemin}.humain.membre`, 'aucun membre actif de cet espace ne porte cet identifiant (list_members)', 'invalid_body');
      return { ok: true, valeur: poser(chantier, cheminArbre, 'inbox', profondeur, { assigneA: membre, assigneNom: nom }) };
    }
    if (groupe !== undefined) {
      const nom = refs.groupes?.get(groupe);
      if (nom === undefined) return refus(`${chemin}.humain.groupe`, 'aucun groupe de cet espace ne porte cet identifiant (list_groups)', 'invalid_body');
      return { ok: true, valeur: poser(chantier, cheminArbre, 'inbox', profondeur, { groupeA: groupe, groupeNom: nom }) };
    }
    return { ok: true, valeur: poser(chantier, cheminArbre, 'inbox', profondeur, {}) };
  }
  // Le bloc « Envoyer au MBA » (livraison 7.5) : aucun réglage, aucune sortie, comme la console le pose.
  if ('vers_mba' in e) return { ok: true, valeur: poser(chantier, cheminArbre, 'vers_mba', profondeur, {}) };

  if ('agent' in e) return compilerAgent(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('condition' in e) return compilerCondition(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('question' in e) return compilerQuestion(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('action' in e) return compilerAction(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('attente' in e) return compilerAttente(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('formulaire' in e) return compilerFormulaire(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('extraire' in e) return compilerExtraire(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('email' in e) return compilerEmail(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('appel_api' in e) return compilerAppelApi(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('fonction_js' in e) return compilerFonctionJs(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('template' in e) return compilerTemplate(e, chemin, cheminArbre, profondeur, refs, chantier);
  if ('rcs' in e) return compilerRcs(e, chemin, cheminArbre, profondeur, refs, chantier);
  return compilerMessage(e, chemin, cheminArbre, profondeur, refs, chantier);
}

/** Le segment de chemin de la suite d'une sortie de la plateforme d'un agent IA (7g-9). */
const SEGMENT_RESERVEE: Readonly<Record<(typeof SORTIES_RESERVEES_AGENT)[number]['cle'], string>> = {
  si_humain: 'h', sans_reponse: 't', sans_source: 'z', si_plafond: 'p', si_echec: 'e',
};

/**
 * Un agent IA : le bloc que la console pose (`agentId`, `agentLabel` et `sorties` recopiés de la fiche de l'agent). Sans
 * `sorties` dans la recette, comme le répondeur (`grapheDuRepondeur`) et comme avant la 7g-9 : chaque règle d'arrêt,
 * l'escalade et le délai mènent à une fin silencieuse, `echec`, `plafond` et `sans_source` restent sans arête et remontent
 * à l'équipe. Avec `sorties` (7g-9), le câblage du panneau : chaque sortie donnée mène à sa suite (une règle d'arrêt de
 * l'agent seulement), les autres à rien, et aucune fin n'est posée.
 */
function compilerAgent(e: EtapeAgent, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const agent = refs.agents.get(e.agent.agent_id);
  if (!agent || !agent.actif) return refus(`${chemin}.agent.agent_id`, 'aucun agent IA actif de cet espace ne porte cet identifiant (list_agents)', 'agent_unavailable');
  const signature = JSON.stringify([e.agent.agent_id, agent.sorties.map((s) => s.code)]);
  if (e.sorties === undefined) {
    const fige = blocDeCopieFigee(chantier, e.agent.agent_id, signature);
    if (fige) {
      const liste = (codes: readonly unknown[]): string => (codes.length === 0 ? 'aucune' : codes.map((c) => `« ${String(c)} »`).join(', '));
      return refus(
        `${chemin}.agent`,
        `les règles d’arrêt de l’agent « ${agent.label} » ont changé depuis que son bloc a été posé (le bloc : ${liste(codesDuBloc(fige))} ; l’agent : ${liste(agent.sorties.map((s) => s.code))}) : réécrit sans « sorties », le bloc relierait les règles actuelles à la fin du parcours et changerait d’identifiant (une règle qui passe aujourd’hui à l’équipe finirait en silence, un contact en conversation avec l’agent perdrait sa place). Donnez « sorties » (la suite de chaque sortie à suivre), ou mettez d’abord à jour les sorties du bloc dans la console (« Mettre à jour les sorties du bloc »)`,
        'invalid_body',
      );
    }
  }
  const id = poser(chantier, cheminArbre, 'agent', profondeur, {
    agentId: e.agent.agent_id, agentLabel: agent.label, sorties: agent.sorties.map((s) => ({ code: s.code, label: s.label })),
  }, signature);
  if (e.sorties === undefined) {
    const fin = poser(chantier, [...cheminArbre, 'fin'], 'action', profondeur + 1, { name: NOM_FIN });
    const handles = new Set([...agent.sorties.map((s) => `sortie:${s.code}`), `sortie:${SORTIE_HUMAIN}`, SORTIE_TIMEOUT]);
    for (const h of handles) relier(chantier, id, fin, h);
    return { ok: true, valeur: id };
  }
  for (const [i, s] of e.sorties.entries()) {
    if (!agent.sorties.some((r) => r.code === s.code)) {
      const regles = agent.sorties.length === 0 ? 'il n’en a aucune' : `ses règles sont ${agent.sorties.map((r) => `« ${r.code} »`).join(', ')}`;
      return refus(`${chemin}.sorties[${i}].code`, `l’agent « ${agent.label} » n’a pas de règle d’arrêt « ${s.code} » : ${regles} (get_agent)`, 'invalid_body');
    }
    const suite = compilerEtape(s.suite, `${chemin}.sorties[${i}].suite`, [...cheminArbre, 'o', s.code], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur, `sortie:${s.code}`);
  }
  for (const r of SORTIES_RESERVEES_AGENT) {
    const etape = e[r.cle];
    if (!etape) continue;
    const suite = compilerEtape(etape, `${chemin}.${r.cle}`, [...cheminArbre, SEGMENT_RESERVEE[r.cle]], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur, r.poignee);
  }
  return { ok: true, valeur: id };
}

/** Les opérateurs que le panneau propose sur un champ de ce type (`ClauseOperands`) ; une adresse web est un texte. */
function operateursDuType(type: string): readonly string[] {
  if (type === 'number') return OPERATEURS_NOMBRE;
  if (type === 'boolean') return OPERATEURS_OUI_NON;
  if (type === 'json') return OPERATEURS_JSON;
  if (type === 'date' || type === 'datetime') return OPERATEURS_DATE;
  return OPERATEURS_TEXTE;
}

/** Une condition de date, sur un champ ou sur le dernier message reçu : la forme que le panneau pose. */
function clauseDeDate(kind: 'datetime' | 'dernier_message_recu', cle: string | null, c: Extract<ClauseCondition, { champ: string }>): Record<string, unknown> {
  const base = { kind, ...(cle !== null ? { key: cle } : {}), op: c.operateur };
  if (c.operateur === 'before' || c.operateur === 'after') return { ...base, value: c.valeur };
  if (c.operateur === 'older_than' || c.operateur === 'newer_than') return { ...base, amount: c.duree!.valeur, unit: c.duree!.unite };
  return base;
}

/** La forme sous laquelle le moteur compare un champ : en nombre, en date, ou en texte (oui ou non et JSON compris). */
type FormeClause = 'nombre' | 'date' | 'texte';
const formeDuType = (type: string): FormeClause => (type === 'number' ? 'nombre' : type === 'date' || type === 'datetime' ? 'date' : 'texte');
const COMPARE: Readonly<Record<FormeClause, string>> = { nombre: 'en nombre', date: 'en date', texte: 'en texte' };

/**
 * Les formes que posait, par champ, une Condition remplacée (relecture de la 7g-9) : une clause `datetime` en date ; une
 * clause « champ » en nombre si elle porte `valueType` ou un opérateur que le moteur ne lit qu'en nombre, sinon en texte.
 * La dernière analyse n'en a pas : elle se lit toujours par la lecture des filtres d'analyse.
 */
function formesPosees(n: WorkflowNode): Map<string, Set<FormeClause>> {
  const formes = new Map<string, Set<FormeClause>>();
  for (const f of famillesDeCondition(n.data)) {
    for (const brute of f.groupe.clauses as unknown[]) {
      if (brute === null || typeof brute !== 'object') continue;
      const c = brute as Record<string, unknown>;
      const cle = typeof c.key === 'string' ? c.key : '';
      if (cle === '' || (c.kind !== 'datetime' && c.kind !== 'field') || (c.kind === 'field' && estCleFiltrable(cle))) continue;
      const op = String(c.op ?? '');
      const enNombre = c.valueType === 'number' || ((OPERATEURS_NOMBRE as readonly string[]).includes(op) && !(OPERATEURS_TEXTE as readonly string[]).includes(op));
      formes.set(cle, new Set([...(formes.get(cle) ?? []), c.kind === 'datetime' ? 'date' : enNombre ? 'nombre' : 'texte']));
    }
  }
  return formes;
}

/**
 * Une condition en clause du moteur (`src/workflow/conditions.ts`), comme le panneau la pose. 🔴 Un champ lu est un champ
 * de l'espace (ou un attribut que le panneau propose) ; son type décide des opérateurs permis et de la forme posée.
 * 🔴 `posees` : les formes de la Condition remplacée au même chemin (relecture de la 7g-9). La relecture d'une clause ne
 * dit pas le type sous lequel elle a été posée ; recompilée au type ACTUEL d'un champ qui en a changé, `eq "018"` posé en
 * nombre deviendrait une égalité de texte, et la fiche « 18 » changerait de branche. Une forme qui n'est plus celle du
 * type actuel est refusée, jamais retypée en silence.
 */
function clauseDuMoteur(
  c: ClauseCondition, chemin: string, refs: ReferencesResolues, posees: ReadonlyMap<string, ReadonlySet<FormeClause>>,
): Lu<Record<string, unknown>> {
  const ok = (valeur: Record<string, unknown>): Lu<Record<string, unknown>> => ({ ok: true, valeur });
  if ('etiquette' in c) return ok({ kind: 'tag', op: c.operateur, tag: c.etiquette });
  if ('jour' in c) return ok({ kind: 'weekday', op: c.jour, ...(c.jour === 'is_one_of' ? { days: c.jours } : {}) });
  if ('heures_ouvrees' in c) return ok({ kind: 'business_hours', op: c.heures_ouvrees });
  if ('heure' in c) return ok({ kind: 'time_of_day', op: c.operateur, time: c.heure });
  if ('coordonnees' in c) return ok({ kind: 'identity', op: c.coordonnees });
  // La dernière analyse : la clause « champ » que la rubrique du panneau pose, sa valeur toujours écrite (vide comprise).
  if ('analyse' in c) return ok({ kind: 'field', key: c.analyse, op: c.operateur, value: c.valeur ?? '' });
  if (c.champ === CHAMP_DERNIER_MESSAGE) return ok(clauseDeDate('dernier_message_recu', null, c));
  if (c.champ === CHAMP_LANGUE) return ok({ kind: 'langue_detectee', op: c.operateur, ...(c.valeur !== undefined ? { value: c.valeur } : {}) });
  if (c.champ === CHAMP_PAYS) return ok({ kind: 'pays', op: 'is_one_of', values: c.valeurs });
  if (c.champ === CHAMP_STATUT) return ok({ kind: 'statut_conversation', op: c.operateur, value: c.valeur });
  const attribut = (ATTRIBUTS_CONDITION as readonly string[]).includes(c.champ);
  if (!attribut && !refs.champs.has(c.champ)) return refus(`${chemin}.champ`, `aucun champ « ${c.champ} » dans cet espace (list_fields)`, 'field_unknown');
  if (!refs.typesChamps) return refus(`${chemin}.champ`, 'le type des champs de l’espace est inconnu : une condition sur un champ ne se juge pas', 'invalid_body');
  const type = attribut ? 'text' : (refs.typesChamps.get(c.champ) ?? 'text');
  const permis = operateursDuType(type);
  if (!permis.includes(c.operateur)) {
    return refus(`${chemin}.operateur`, `« ${c.operateur} » ne vaut pas pour le champ « ${c.champ} », de type ${type} : ${permis.join(', ')}`, 'invalid_body');
  }
  const forme = formeDuType(type);
  const autre = [...(posees.get(c.champ) ?? [])].find((f) => f !== forme);
  if (autre !== undefined) {
    return refus(
      `${chemin}.champ`,
      `la condition remplacée comparait le champ « ${c.champ} » ${COMPARE[autre]}, et il est aujourd’hui de type ${type} : réécrite, elle le comparerait ${COMPARE[forme]}, et une fiche pourrait changer de branche. Reposez cette condition dans la console, au type actuel du champ`,
      'invalid_body',
    );
  }
  if (type === 'date' || type === 'datetime') return ok(clauseDeDate('datetime', c.champ, c));
  if (type === 'number') {
    if (c.valeur !== undefined && !Number.isFinite(Number(c.valeur))) return refus(`${chemin}.valeur`, `un nombre attendu : le champ « ${c.champ} » est un nombre`, 'invalid_body');
    return ok({ kind: 'field', key: c.champ, op: c.operateur, ...(c.valeur !== undefined ? { value: c.valeur } : {}), valueType: 'number' });
  }
  return ok({ kind: 'field', key: c.champ, op: c.operateur, ...(c.valeur !== undefined ? { value: c.valeur } : {}) });
}

/**
 * Une Condition (7g-9) : le bloc que la console pose (`ecrireFamilles`). Une seule famille sans nom s'écrit sous la forme
 * d'avant les familles (`match`, `clauses`), sa sortie `true` ; sinon `familles`, chacune son code (la première `true`,
 * les suivantes `f<rang>`, stables pour une recette donnée) et sa poignée (`poigneeDeFamille`), puis « Sinon » (`false`).
 * Une condition ne retient aucun contact : son id suit la règle du chemin, et les suites de ses familles ont pour chemin
 * leur rang (un bloc qui retient un contact s'apparie de toute façon par sa sous-recette, `apparier`).
 */
function compilerCondition(e: EtapeCondition, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const familles: Array<{ code: string; nom: string; groupe: { match: 'all' | 'any'; clauses: Array<Record<string, unknown>> } }> = [];
  const remplacee = chantier.precedents.get(cle(cheminArbre));
  const posees = remplacee?.type === 'condition' ? formesPosees(remplacee) : new Map<string, Set<FormeClause>>();
  for (const [i, f] of e.condition.entries()) {
    const clauses: Array<Record<string, unknown>> = [];
    for (const [j, c] of f.clauses.entries()) {
      const r = clauseDuMoteur(c, `${chemin}.condition[${i}].clauses[${j}]`, refs, posees);
      if (!r.ok) return r;
      clauses.push(r.valeur);
    }
    familles.push({ code: i === 0 ? CODE_PREMIERE_FAMILLE : `f${i + 1}`, nom: f.nom ?? '', groupe: { match: f.combiner === 'any' ? 'any' : 'all', clauses } });
  }
  const seule = familles.length === 1 && familles[0]!.nom === '' ? familles[0]! : null;
  const id = poser(chantier, cheminArbre, 'condition', profondeur, seule ? { match: seule.groupe.match, clauses: seule.groupe.clauses } : { familles });
  for (const [i, f] of e.condition.entries()) {
    if (!f.suite) continue;
    const suite = compilerEtape(f.suite, `${chemin}.condition[${i}].suite`, [...cheminArbre, 'k', String(i)], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur, poigneeDeFamille(familles[i]!.code));
  }
  if (e.sinon) {
    const sinon = compilerEtape(e.sinon, `${chemin}.sinon`, [...cheminArbre, 'n'], profondeur + 1, refs, chantier);
    if (!sinon.ok) return sinon;
    relier(chantier, id, sinon.valeur, SORTIE_SINON);
  }
  return { ok: true, valeur: id };
}

/** La suite libre d'un bloc à sortie unique (`suite`, chemin `s`), quand la recette la donne ; rend l'id du bloc. */
function compilerSuite(
  id: string, suite: Etape | undefined, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier,
): Lu<string> {
  if (suite) {
    const s = compilerEtape(suite, `${chemin}.suite`, [...cheminArbre, 's'], profondeur + 1, refs, chantier);
    if (!s.ok) return s;
    relier(chantier, id, s.valeur);
  }
  return { ok: true, valeur: id };
}

function compilerBranches(
  source: string, branches: readonly Branche[], indexDe: (texte: string) => number, prefixe: string,
  chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier,
): Lu<null> {
  for (const [i, b] of branches.entries()) {
    const suite = compilerEtape(b.suite, `${chemin}.${prefixe}[${i}].suite`, [...cheminArbre, prefixe === 'boutons' ? 'b' : 'r', b.texte], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, source, suite.valeur, `btn:${indexDe(b.texte)}`);
  }
  return { ok: true, valeur: null };
}

function compilerTemplate(e: EtapeTemplate, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const { nom, langue } = e.template;
  const t = refs.templates.get(cleTemplateRecette(nom, langue)) ?? { etat: 'absent' as const };
  if (t.etat === 'absent') return refus(`${chemin}.template`, `aucun template « ${nom} » en langue « ${langue} » dans cet espace`, 'template_not_found');
  if (t.etat === 'non_approuve') return refus(`${chemin}.template`, `le template « ${nom} » (${langue}) n’est pas approuvé par Meta (statut ${t.statut}) : réessayez après son approbation`, 'template_not_approved');
  if (t.etat === 'non_envoyable') return refus(`${chemin}.template`, `le template « ${nom} » ne peut pas partir d’un scénario : ${t.raison}`, 'unsendable_target');

  // Les variables : celles de la recette, sinon les associations de la console, RECOPIÉES dans le bloc pour que
  // l'empreinte couvre ce qui partira.
  let sources: Array<{ position: number; source: ParamSource }>;
  if (e.template.variables) {
    sources = [];
    for (const [cle, s] of Object.entries(e.template.variables)) {
      const position = Number(cle);
      if (position > t.variables) return refus(`${chemin}.template.variables.${cle}`, `le template n’a que ${t.variables} variable(s)`, 'invalid_body');
      if ('champ' in s && !refs.champs.has(s.champ)) return refus(`${chemin}.template.variables.${cle}`, `aucun champ « ${s.champ} » dans cet espace (list_fields)`, 'field_unknown');
      sources.push({ position, source: versSource(s) });
    }
  } else {
    sources = t.indices.filter((i) => i.position <= t.variables).map((i) => ({ position: i.position, source: i.source }));
  }
  sources.sort((a, b) => a.position - b.position);
  // À l'entrée, `/v1/sends` remplit les variables par ses `params` ; plus loin, rien ne le ferait.
  const manquante = Array.from({ length: t.variables }, (_, k) => k + 1).find((p) => !sources.some((s) => s.position === p));
  if (manquante !== undefined && cheminArbre.length > 1) {
    return refus(`${chemin}.template.variables`, `la variable {{${manquante}}} n’a pas de source : donnez-la dans « variables »`, 'invalid_body');
  }

  // Un PDF que l'envoi ignorerait ou refuserait (`visuelsPourEnvoi`) se refuse à l'écriture : le contact recevrait autre chose.
  if (e.template.document && t.refusDocument !== null) return refus(`${chemin}.template.document`, `le template « ${nom} » n’envoie pas ce PDF : ${t.refusDocument}`, 'invalid_body');

  const reponses = t.boutons.map((b, index) => ({ texte: b.text.trim(), index, rapide: b.type === 'QUICK_REPLY' })).filter((b) => b.rapide);
  // Les boutons LIEN, à leur rang parmi TOUS les boutons (celui de Meta, donc celui de `tracked_links` et de la poignée
  // `clic:btn:<rang>`, `sortiesDeClicLien` de la console).
  const liens = t.boutons.map((b, index) => ({ texte: b.text.trim(), index, lien: b.type === 'URL' })).filter((b) => b.lien);
  const branches = e.boutons ?? [];
  for (const [i, b] of branches.entries()) {
    if (!reponses.some((r) => r.texte === b.texte)) {
      return refus(`${chemin}.boutons[${i}].texte`, `« ${b.texte} » n’est pas une réponse rapide du template ; ${citeTextes(reponses.map((r) => r.texte))}`, 'template_button_unknown');
    }
  }
  const clics = e.si_clic ?? [];
  for (const [i, c] of clics.entries()) {
    if (!liens.some((l) => l.texte === c.texte)) {
      return refus(`${chemin}.si_clic[${i}].texte`, `« ${c.texte} » n’est pas un bouton lien du template ; ${citeLiens(liens.map((l) => l.texte))}`, 'template_button_unknown');
    }
  }
  /**
   * Le template attend une réponse dès qu'un de ses boutons porte un libellé, lien compris (`etapeOffreUnChoix`, moteur) :
   * la réponse écrite d'un template à boutons lien seuls suit alors l'arête libre, « Toute autre réponse » dans la console
   * (`sortieEcriteANommer`, 2026-11-30). Sans aucun bouton, il termine le parcours.
   */
  const attend = t.boutons.some((b) => b.text.trim() !== '');
  if (reponses.length === 0 && !attend && e.autre_reponse) {
    return refus(`${chemin}.autre_reponse`, 'un template sans bouton termine le parcours : la réponse du contact va au répondeur de l’espace', 'invalid_body');
  }
  const orpheline = reponses.find((r) => !branches.some((b) => b.texte === r.texte));
  if (orpheline) {
    return refus(`${chemin}.boutons`, `la réponse rapide « ${orpheline.texte} » n’a pas de suite ; chaque réponse rapide en demande une, au besoin { "humain": {} }`, 'quick_reply_unwired');
  }

  const id = poser(chantier, cheminArbre, 'template', profondeur, {
    templateName: nom, language: langue, templateButtons: t.boutons.map((b) => ({ ...b })), variables: sources,
    ...(e.template.document ? { documentUrl: e.template.document.url } : {}),
  }, JSON.stringify([nom, langue, t.boutons.map((b) => [b.type, b.text])]));
  const indexDe = (texte: string): number => reponses.find((r) => r.texte === texte)!.index;
  const b = compilerBranches(id, branches, indexDe, 'boutons', chemin, cheminArbre, profondeur, refs, chantier);
  if (!b.ok) return b;
  if (e.autre_reponse) {
    const autre = compilerEtape(e.autre_reponse, `${chemin}.autre_reponse`, [...cheminArbre, 'a'], profondeur + 1, refs, chantier);
    if (!autre.ok) return autre;
    relier(chantier, id, autre.valeur);
  }
  if (e.si_echec) {
    const echec = compilerEtape(e.si_echec, `${chemin}.si_echec`, [...cheminArbre, 'e'], profondeur + 1, refs, chantier);
    if (!echec.ok) return echec;
    relier(chantier, id, echec.valeur, SORTIE_NON_LIVRE);
  }
  for (const [i, c] of clics.entries()) {
    const suite = compilerEtape(c.suite, `${chemin}.si_clic[${i}].suite`, [...cheminArbre, 'c', c.texte], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur, handleClicLien(null, liens.find((l) => l.texte === c.texte)!.index));
  }
  return { ok: true, valeur: id };
}

/**
 * Un message RCS (livraison 7.7) : le bloc que la console pose en « Composer ici » (`rcsSource: 'libre'`, `text`,
 * `imageUrl`, `suggestions`, sans `postbackData` : l'envoi le pose), et ses sorties `btn:<i>` (le rang parmi les boutons
 * Réponse), `unreachable` (« Non joignable en RCS ») et `sent` (« Envoyé »).
 */
function compilerRcs(e: EtapeRcs, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const boutons = e.rcs.boutons ?? [];
  const reponses = boutons.flatMap((b) => (b.kind === 'reply' ? [b.text.trim()] : []));
  const id = poser(chantier, cheminArbre, 'rcs_message', profondeur, {
    rcsSource: 'libre', text: e.rcs.texte, ...(e.rcs.image ? { imageUrl: e.rcs.image } : {}), ...(boutons.length > 0 ? { suggestions: boutons } : {}),
  }, JSON.stringify(reponses));
  const b = compilerBranches(id, e.reponses ?? [], (texte) => reponses.indexOf(texte), 'reponses', chemin, cheminArbre, profondeur, refs, chantier);
  if (!b.ok) return b;
  for (const [champ, poignee, pas] of [['si_injoignable', 'unreachable', 'u'], ['suite', 'sent', 's']] as const) {
    const etape = e[champ];
    if (!etape) continue;
    const suite = compilerEtape(etape, `${chemin}.${champ}`, [...cheminArbre, pas], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur, poignee);
  }
  return { ok: true, valeur: id };
}

function compilerMessage(e: EtapeMessage, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const reponses = e.reponses ?? [];
  // Le bouton de lien : les trois clés que la console pose quand on coche sa case, et que le moteur lit (`actionOf`).
  // Sans réponses rapides (la lecture les a refusées à côté), la signature reste celle d'un message simple, « [] ».
  const lien = e.message.lien;
  const id = poser(chantier, cheminArbre, 'quick_message', profondeur, {
    body: e.message.texte, quickReplies: reponses.map((r) => r.texte), ...(e.message.fichier ? { imageUrl: e.message.fichier.url } : {}),
    ...(lien ? { lienActif: true, lienTexte: lien.texte, lienUrl: lien.url } : {}),
  }, JSON.stringify(reponses.map((r) => r.texte)));
  const b = compilerBranches(id, reponses, (texte) => reponses.findIndex((r) => r.texte === texte), 'reponses', chemin, cheminArbre, profondeur, refs, chantier);
  if (!b.ok) return b;
  const libre = e.autre_reponse ?? e.suite;
  if (libre) {
    const champ = e.autre_reponse ? 'autre_reponse' : 'suite';
    const suite = compilerEtape(libre, `${chemin}.${champ}`, [...cheminArbre, e.autre_reponse ? 'a' : 's'], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur);
  }
  return { ok: true, valeur: id };
}

/**
 * Une Question (B5) : le bloc que la console pose, champ pour champ (`body`, `rows`, `buttonLabel`, `champReponse`,
 * `rangerLigne`, `attendreFichier`, `genresFichier`, `timeoutValue`, `timeoutUnit`), et ses sorties `row:<i>`, `fichier`, libre
 * (la réponse écrite) et `timeout`.
 */
function compilerQuestion(e: EtapeQuestion, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const q = e.question;
  if (q.champ && !refs.champs.has(q.champ)) return refus(`${chemin}.question.champ`, `aucun champ « ${q.champ} » dans cet espace (list_fields)`, 'field_unknown');
  const lignes = e.menu ?? [];
  const id = poser(chantier, cheminArbre, 'question', profondeur, {
    body: q.texte,
    ...(lignes.length > 0 ? {
      rows: lignes.map((l) => (l.description ? { title: l.titre, description: l.description } : { title: l.titre })),
      buttonLabel: q.bouton ?? '',
    } : {}),
    ...(q.champ ? { champReponse: q.champ, champReponseLabel: q.champ } : {}),
    ...(q.ranger_choix ? { rangerLigne: true } : {}),
    ...(q.fichiers_attendus ? { attendreFichier: true, genresFichier: [...q.fichiers_attendus] } : {}),
    ...(q.sans_reponse_apres ? { timeoutValue: q.sans_reponse_apres.valeur, timeoutUnit: q.sans_reponse_apres.unite } : {}),
  }, signatureQuestion(lignes.map((l) => l.titre), q.sans_reponse_apres !== undefined, q.fichiers_attendus !== undefined));
  for (const [i, l] of lignes.entries()) {
    const suite = compilerEtape(l.suite, `${chemin}.menu[${i}].suite`, [...cheminArbre, 'm', l.titre], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur, `row:${i}`);
  }
  if (e.fichier_recu) {
    const suite = compilerEtape(e.fichier_recu, `${chemin}.fichier_recu`, [...cheminArbre, 'f'], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur, SORTIE_FICHIER);
  }
  const libre = e.autre_reponse ?? e.suite;
  if (libre) {
    const champ = e.autre_reponse ? 'autre_reponse' : 'suite';
    const suite = compilerEtape(libre, `${chemin}.${champ}`, [...cheminArbre, e.autre_reponse ? 'a' : 's'], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur);
  }
  if (e.sans_reponse) {
    const suite = compilerEtape(e.sans_reponse, `${chemin}.sans_reponse`, [...cheminArbre, 't'], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur, SORTIE_TIMEOUT);
  }
  return { ok: true, valeur: id };
}

/**
 * Une Action (B5) : la première opération à plat dans `data`, les suivantes dans `data.suite`
 * (`web/lib/partage/actions-bloc.ts`), comme la console les range ; une seule sortie, libre. Un champ rempli par la date
 * ou la dernière saisie (7g-7) porte la nature que le panneau pose (`valueKind` : `now`, `derniere_saisie`), jamais sur
 * un champ JSON, que le panneau ne propose pas.
 */
function compilerAction(e: EtapeAction, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const sous: Array<Record<string, unknown>> = [];
  for (const [i, o] of e.action.entries()) {
    if ('etiquette' in o) {
      sous.push({ actionKind: 'add_tag', tag: o.etiquette });
    } else if ('retirer_etiquettes' in o) {
      sous.push({ actionKind: 'remove_tag', tags: o.retirer_etiquettes });
    } else if ('champ' in o) {
      if (!refs.champs.has(o.champ)) return refus(`${chemin}.action[${i}].champ`, `aucun champ « ${o.champ} » dans cet espace (list_fields)`, 'field_unknown');
      if ('remplir_avec' in o) {
        if (refs.champsJson.has(o.champ)) {
          return refus(`${chemin}.action[${i}].champ`, `le champ « ${o.champ} » est de type JSON : il ne se remplit ni de la date ni d’une saisie`, 'invalid_body');
        }
        sous.push({ actionKind: 'set_field', fieldKey: o.champ, fieldLabel: o.champ, valueKind: o.remplir_avec === 'maintenant' ? 'now' : 'derniere_saisie' });
      } else {
        sous.push({ actionKind: 'set_field', fieldKey: o.champ, fieldLabel: o.champ, value: o.valeur });
      }
    } else if ('ecrire_sheet' in o) {
      const s = o.ecrire_sheet;
      const ici = `${chemin}.action[${i}].ecrire_sheet`;
      const nom = refs.sheets?.get(s.sheet);
      if (nom === undefined) {
        return refus(`${ici}.sheet`, `aucune Sheet « ${s.sheet} » n’est choisie dans cet espace (get_google_sheets_state)`, 'unsendable_target');
      }
      for (const [j, c] of s.colonnes.entries()) {
        if (!('champ' in c)) continue;
        if (!refs.champs.has(c.champ)) return refus(`${ici}.colonnes[${j}].champ`, `aucun champ « ${c.champ} » dans cet espace (list_fields)`, 'field_unknown');
        if (refs.champsJson.has(c.champ)) {
          return refus(`${ici}.colonnes[${j}].champ`, `le champ « ${c.champ} » est de type JSON : il ne s’écrit pas dans une cellule`, 'invalid_body');
        }
      }
      // Les colonnes du téléphone et de l'espace sont écrites par le moteur lui-même (`ecritureSheetPropre`) : il en faut d'autres.
      if (s.colonnes.length === 0) {
        return refus(`${ici}.colonnes`, 'aucune colonne à écrire en dehors de celles du téléphone et de l’espace, que le moteur écrit toujours', 'invalid_body');
      }
      sous.push({
        actionKind: 'google_sheets', spreadsheetId: s.sheet, spreadsheetNom: nom, onglet: s.onglet, mode: s.mode,
        colonneTelephone: s.colonne_telephone, ...(s.colonne_espace !== undefined ? { colonneEspace: s.colonne_espace } : {}),
        colonnes: s.colonnes.map((c): { entete: string; source: SourceColonne } => ({
          entete: c.entete,
          source: 'champ' in c ? { type: 'champ', cle: c.champ } : 'valeur_calculee' in c ? { type: 'calcul', valeur: c.valeur_calculee } : { type: 'texte', valeur: c.texte },
        })),
      });
    } else {
      const inconnu = o.vider_champs.find((c) => !refs.champs.has(c));
      if (inconnu !== undefined) return refus(`${chemin}.action[${i}].vider_champs`, `aucun champ « ${inconnu} » dans cet espace (list_fields)`, 'field_unknown');
      sous.push({ actionKind: 'clear_field', champs: o.vider_champs.map((key) => ({ key })) });
    }
  }
  const [premiere, ...suivantes] = sous;
  const id = poser(chantier, cheminArbre, 'action', profondeur, { ...premiere, ...(suivantes.length > 0 ? { suite: suivantes } : {}) });
  if (e.suite) {
    const suite = compilerEtape(e.suite, `${chemin}.suite`, [...cheminArbre, 's'], profondeur + 1, refs, chantier);
    if (!suite.ok) return suite;
    relier(chantier, id, suite.valeur);
  }
  return { ok: true, valeur: id };
}

/**
 * Une Attente (7g-7) : le bloc que la console pose (`waitMode`, puis `delay` et `unit`, ou `waitDate`), une seule sortie,
 * libre. 🔴 Sa signature est vide : changer sa durée au même chemin ne change pas son id, et les contacts qui y dorment se
 * réveillent sur lui, puis repartent du bloc suivant (`reprendre`) ; déplacée sans être modifiée, elle garde aussi son id
 * (`apparier`).
 */
function compilerAttente(e: EtapeAttente, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const a = e.attente;
  /**
   * 🔴 Une date au-delà de 30 jours serait acceptée puis plafonnée en silence par le moteur (`waitResumeInMs`, réveil au
   * bout de 30 jours) : refusée ici, contre l'heure de l'écriture dans le fuseau de l'espace. Un contact arrive au plus
   * tôt maintenant : il n'attend donc jamais plus que 30 jours. `lireRecette` ne juge pas cela, elle ne dépend d'aucune heure.
   */
  if ('date' in a) {
    if (!refs.horloge) return refus(`${chemin}.attente.date`, 'l’heure de l’espace est inconnue : une Attente datée ne se juge pas', 'invalid_body');
    if (parseInstant(a.date, refs.horloge.fuseau).getTime() - refs.horloge.maintenant > WAIT_MAX_MS) {
      return refus(`${chemin}.attente.date`, `« ${a.date} » est à plus de ${ATTENTE_MAX_JOURS} jours d’aujourd’hui (fuseau ${refs.horloge.fuseau}) : `
        + `une Attente dure ${ATTENTE_MAX_JOURS} jours au plus, le moteur réveillerait le contact avant la date`, 'invalid_body');
    }
  }
  const data = 'valeur' in a ? { waitMode: 'delai', delay: a.valeur, unit: a.unite }
    : 'date' in a ? { waitMode: 'date', waitDate: a.date }
      : { waitMode: 'heures_ouvrees' };
  return compilerSuite(poser(chantier, cheminArbre, 'wait', profondeur, data), e.suite, chemin, cheminArbre, profondeur, refs, chantier);
}

/**
 * Un Formulaire (7g-7) : le bloc que la console pose (`flowId`, `flowName` recopié du formulaire, `body`, `cta`), et ses
 * deux sorties, `rempli` et l'arête libre. 🔴 Seul un formulaire PUBLIÉ part vers un contact (le panneau ne propose
 * qu'eux, `references.formulaires` aussi) : un brouillon ou un identifiant d'un autre espace est refusé. Le rangement propre au bloc n'est pas dans la
 * recette : les réponses se rangent comme le formulaire le dit, consentement compris.
 */
function compilerFormulaire(e: EtapeFormulaire, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const { formulaire_id: flowId, texte, bouton } = e.formulaire;
  const f = refs.formulaires.get(flowId);
  if (!f) {
    return refus(`${chemin}.formulaire.formulaire_id`, `aucun formulaire publié de cet espace ne porte l’identifiant « ${flowId} » : `
      + 'list_whatsapp_forms donne leurs identifiants, et un brouillon se publie par publish_whatsapp_form', 'unsendable_target');
  }
  const id = poser(chantier, cheminArbre, 'flow', profondeur, { flowId, flowName: f.nom, ...(texte ? { body: texte } : {}), ...(bouton ? { cta: bouton } : {}) });
  if (e.si_rempli) {
    const rempli = compilerEtape(e.si_rempli, `${chemin}.si_rempli`, [...cheminArbre, 'f'], profondeur + 1, refs, chantier);
    if (!rempli.ok) return rempli;
    relier(chantier, id, rempli.valeur, SORTIE_FORMULAIRE_REMPLI);
  }
  if (e.autre_reponse) {
    const autre = compilerEtape(e.autre_reponse, `${chemin}.autre_reponse`, [...cheminArbre, 'a'], profondeur + 1, refs, chantier);
    if (!autre.ok) return autre;
    relier(chantier, id, autre.valeur);
  }
  return { ok: true, valeur: id };
}

/**
 * « Extraire du JSON » (7g-7) : le bloc que la console pose (`champSource`, `lignes` de `chemin`, `mesure`, `champCible`),
 * une seule sortie, libre. La source est un champ JSON de l'espace (le panneau ne propose qu'eux), chaque cible un champ
 * existant.
 */
function compilerExtraire(e: EtapeExtraire, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const { source, lignes } = e.extraire;
  if (!refs.champs.has(source)) return refus(`${chemin}.extraire.source`, `aucun champ « ${source} » dans cet espace (list_fields)`, 'field_unknown');
  if (!refs.champsJson.has(source)) {
    return refus(`${chemin}.extraire.source`, `le champ « ${source} » n’est pas de type JSON : le bloc lit un champ JSON, celui où un Appel API range sa réponse`, 'invalid_body');
  }
  for (const [i, l] of lignes.entries()) {
    if (!refs.champs.has(l.champ)) return refus(`${chemin}.extraire.lignes[${i}].champ`, `aucun champ « ${l.champ} » dans cet espace (list_fields)`, 'field_unknown');
  }
  const id = poser(chantier, cheminArbre, 'extraire', profondeur, {
    champSource: source, lignes: lignes.map((l) => ({ chemin: l.chemin, mesure: l.prendre ?? 'valeur', champCible: l.champ })),
  });
  return compilerSuite(id, e.suite, chemin, cheminArbre, profondeur, refs, chantier);
}

/**
 * Un E-mail (7g-8) : le bloc que la console pose (`emailAccountId`, `templateId`, `to` en liste), une seule sortie, libre.
 * Les gardes du panneau : une boîte et un modèle de l'espace, un destinataire « variable » qui est un champ de l'espace
 * capable de porter une adresse (jamais le nom ni le numéro, `emailResolvableFields`).
 */
function compilerEmail(e: EtapeEmail, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const { boite, modele, destinataires } = e.email;
  if (!refs.boitesEmail.has(boite)) {
    return refus(`${chemin}.email.boite`, `aucune boîte d’envoi de cet espace ne porte l’identifiant « ${boite} » (list_email_accounts)`, 'unsendable_target');
  }
  if (!refs.modelesEmail.has(modele)) {
    return refus(`${chemin}.email.modele`, `aucun modèle d’e-mail de cet espace ne porte l’identifiant « ${modele} » (list_email_templates)`, 'unsendable_target');
  }
  for (const [i, d] of destinataires.entries()) {
    if (!('champ' in d)) continue;
    if ((CHAMPS_SANS_ADRESSE as readonly string[]).includes(d.champ)) {
      return refus(`${chemin}.email.destinataires[${i}].champ`, `le champ « ${d.champ} » ne porte jamais d’adresse e-mail`, 'invalid_body');
    }
    if (!refs.champs.has(d.champ)) return refus(`${chemin}.email.destinataires[${i}].champ`, `aucun champ « ${d.champ} » dans cet espace (list_fields)`, 'field_unknown');
  }
  const to = destinataires.map((d) => ('adresse' in d ? { kind: 'literal', value: d.adresse } : { kind: 'field', field: d.champ }));
  return compilerSuite(poser(chantier, cheminArbre, 'email', profondeur, { emailAccountId: boite, templateId: modele, to }), e.suite, chemin, cheminArbre, profondeur, refs, chantier);
}

/**
 * Un Appel API (7g-8) : le bloc que la console pose (`requestId`, `requeteLabel` recopié de Connecteurs API, `champCible`
 * facultatif), une seule sortie, libre. 🔴 Il DÉSIGNE un appel déclaré, il n'en décrit aucun : aucune adresse ne se saisit
 * ici, donc aucune voie neuve vers le réseau. L'appel part par `creerAppelConnecteur`, ses gardes et son connecteur.
 */
function compilerAppelApi(e: EtapeAppelApi, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const { appel_id: requestId, champ } = e.appel_api;
  const appel = refs.appels.get(requestId);
  if (!appel) {
    return refus(`${chemin}.appel_api.appel_id`, `aucun appel déclaré de cet espace ne porte l’identifiant « ${requestId} » (list_connector_calls)`, 'unsendable_target');
  }
  if (champ !== undefined && !refs.champs.has(champ)) return refus(`${chemin}.appel_api.champ`, `aucun champ « ${champ} » dans cet espace (list_fields)`, 'field_unknown');
  const id = poser(chantier, cheminArbre, 'http', profondeur, { requestId, requeteLabel: appel.label, ...(champ !== undefined ? { champCible: champ } : {}) });
  return compilerSuite(id, e.suite, chemin, cheminArbre, profondeur, refs, chantier);
}

/**
 * Une Fonction JS (7g-8) : le bloc que la console pose (`js`, jamais `code`, qui porte le code public du bloc ; `champSource`,
 * `champCible`), une seule sortie, libre. La source est un champ de l'espace ou `now`, l'instant du passage ; la cible un
 * champ de l'espace, JSON compris, comme le panneau.
 */
function compilerFonctionJs(e: EtapeFonctionJs, chemin: string, cheminArbre: Chemin, profondeur: number, refs: ReferencesResolues, chantier: Chantier): Lu<string> {
  const { code, source, champ } = e.fonction_js;
  if (source !== SOURCE_MAINTENANT && !refs.champs.has(source)) {
    return refus(`${chemin}.fonction_js.source`, `aucun champ « ${source} » dans cet espace (list_fields), ni ${SOURCE_MAINTENANT}`, 'field_unknown');
  }
  if (!refs.champs.has(champ)) return refus(`${chemin}.fonction_js.champ`, `aucun champ « ${champ} » dans cet espace (list_fields)`, 'field_unknown');
  return compilerSuite(poser(chantier, cheminArbre, 'js', profondeur, { js: code, champSource: source, champCible: champ }), e.suite, chemin, cheminArbre, profondeur, refs, chantier);
}

// ─── Décompiler ────────────────────────────────────────────────────────────────────────────────────────────────

const indescriptible = (raison: string): RefusRecette => ({
  ok: false, code: 'scenario_not_describable', chemin: 'graphe',
  message: `ce scénario ne se décrit plus par une recette (${raison}) : il a été modifié dans la console, et seule la console peut le modifier`,
});

const versRecette = (s: ParamSource): SourceRecette | null => {
  if (s.type === 'field') return { champ: s.key };
  if (s.type === 'literal') return { texte: s.value };
  if (s.type === 'attribute' && (ATTRIBUTS_RECETTE as readonly string[]).includes(s.key)) return { attribut: s.key as 'name' | 'phone' };
  return null;
};

/**
 * L'échéance d'une Question en recette : `null` sans échéance, `illisible` quand la recette ne sait pas la dire (un
 * nombre non entier, une unité de la console que la recette n'a pas, plus de 30 jours).
 */
function echeanceDe(n: WorkflowNode): Echeance | null | 'illisible' {
  if (delaiSansReponseMs(n) <= 0) return null;
  const valeur = Number(n.data.timeoutValue);
  const unite = String(n.data.timeoutUnit ?? 'hours');
  if (!Number.isInteger(valeur) || !(QUESTION_UNITS as readonly string[]).includes(unite)) return 'illisible';
  const u = unite as Echeance['unite'];
  return valeur * UNIT_MS[u] > WAIT_MAX_MS ? 'illisible' : { valeur, unite: u };
}

/**
 * L'Attente d'un bloc en recette, lue comme le moteur la lit (`waitMode` : un mode inconnu est un délai ; `delay`, sinon
 * l'ancien `value`). Ce que la recette refuse (une durée nulle ou non entière, une unité inconnue, une date illisible,
 * plus de 30 jours) se juge à la relecture (`relueValide`) : il reste à la console.
 */
function attenteDe(n: WorkflowNode): Attente {
  const mode = waitMode(n);
  if (mode === 'date') return { date: String(n.data.waitDate ?? '').trim() };
  if (mode === 'heures_ouvrees') return { heures_ouvrees: true };
  return { valeur: Number(n.data.delay ?? n.data.value ?? 0), unite: String(n.data.unit ?? 'hours') as UniteAttente };
}

/** Une opération d'un bloc Action en recette, ou la raison de ne pas savoir la dire. */
function operationDe(sa: Record<string, unknown>): Operation | string {
  const kind = String(sa.actionKind ?? '');
  if (kind === 'add_tag') {
    const tag = String(sa.tag ?? '').trim();
    return tag === '' ? 'une étiquette vide' : { etiquette: tag };
  }
  if (kind === 'remove_tag') {
    const tags = etiquettesARetirer(sa);
    return tags.length === 0 ? 'une étiquette à retirer vide' : { retirer_etiquettes: tags };
  }
  if (kind === 'set_field') {
    const cle = String(sa.fieldKey ?? sa.key ?? '').trim();
    // La date ou la dernière saisie (7g-7) : la valeur écrite qui resterait dans `value` n'est pas lue par le moteur.
    if (sa.valueKind === 'now' || sa.valueKind === 'derniere_saisie') {
      return cle === '' ? 'un champ sans clé' : { champ: cle, remplir_avec: sa.valueKind === 'now' ? 'maintenant' : 'derniere_saisie' };
    }
    const valeur = String(sa.value ?? '');
    if (cle === '' || valeur === '') return 'un champ sans clé ou sans valeur';
    return valeur.length > VALEUR_CHAMP_RECETTE_MAX ? 'une valeur de champ trop longue' : { champ: cle, valeur };
  }
  if (kind === 'clear_field') {
    const champs = champsAVider(sa).map((c) => c.key);
    return champs.length === 0 ? 'un champ à vider vide' : { vider_champs: champs };
  }
  if (kind === 'google_sheets') {
    // La lecture du moteur et de la console : une écriture à moitié réglée ne fait rien, et ne se dit pas en recette.
    const r = reglageSheets(sa);
    if (r === null) return 'une écriture dans Google Sheets incomplète';
    const reperes = new Set([r.colonneTelephone, ...(r.colonneEspace !== null ? [r.colonneEspace] : [])]);
    const colonnes = r.colonnes.filter((c) => !reperes.has(c.entete));
    if (colonnes.length === 0) return 'une écriture dans Google Sheets sans colonne en dehors du téléphone et de l’espace';
    return {
      ecrire_sheet: {
        sheet: r.spreadsheetId, onglet: r.onglet, mode: r.mode, colonne_telephone: r.colonneTelephone,
        ...(r.colonneEspace !== null ? { colonne_espace: r.colonneEspace } : {}),
        colonnes: colonnes.map((c) => (c.source.type === 'champ' ? { entete: c.entete, champ: c.source.cle }
          : c.source.type === 'calcul' ? { entete: c.entete, valeur_calculee: c.source.valeur } : { entete: c.entete, texte: c.source.valeur })),
      },
    };
  }
  return kind === '' ? 'une action vide' : `une action « ${kind} »`;
}

/**
 * Relit la recette d'un graphe : pour `GET /v1/scenarios/:id` et pour l'empreinte qui garde un remplacement. Refuse
 * (`scenario_not_describable`) tout ce que la recette ne sait pas dire : un type de bloc qu'elle n'a pas, des branches
 * qui se rejoignent, un bloc que l'entrée n'atteint pas, une réponse rapide sans suite. 🔴 Et ce qu'elle rend repasse
 * `lireRecette` : une recette relue que l'écriture refuserait (deux lignes de menu au même titre, une étiquette ou un
 * libellé trop longs, réglés dans la console) laisserait `get_scenario` rendre ce que `update_scenario` refuse.
 */
export function decompilerGraphe(g: WorkflowGraph): Lu<Etape> {
  return decompiler(g).lu;
}

/**
 * La recette d'un graphe, chacun de ses blocs par son chemin (celui que `compilerRecette` lui donnerait) et, si
 * `avecEmpreintes`, l'empreinte de la sous-recette relue à chaque chemin (`apparier`).
 */
function decompiler(g: WorkflowGraph, avecEmpreintes = false): { lu: Lu<Etape>; chemins: Map<string, WorkflowNode>; empreintes: Map<string, string> } {
  const chemins = new Map<string, WorkflowNode>();
  const empreintes = new Map<string, string>();
  const brut = lireGraphe(g, chemins, avecEmpreintes ? empreintes : null);
  const lu = brut.ok ? relueValide(brut.valeur) : brut;
  return lu.ok ? { lu, chemins, empreintes } : { lu, chemins: new Map(), empreintes: new Map() };
}

/** La recette relue, si l'écriture l'accepterait telle quelle (`lireRecette`) ; sinon elle reste à la console. */
function relueValide(e: Etape): Lu<Etape> {
  const r = lireRecette({ nom: 'relecture', entree: e });
  return r.ok ? { ok: true, valeur: e } : indescriptible(`un réglage que la recette refuse (${r.message})`);
}

function lireGraphe(g: WorkflowGraph, chemins: Map<string, WorkflowNode>, empreintes: Map<string, string> | null): Lu<Etape> {
  const entree = entreeDuGraphe(g);
  if (!entree) return indescriptible('aucun bloc');
  const parId = new Map(g.nodes.map((n) => [n.id, n]));
  const sortantes = new Map<string, WorkflowEdge[]>();
  for (const e of g.edges) sortantes.set(e.source, [...(sortantes.get(e.source) ?? []), e]);
  const vus = new Set<string>();

  /** Le bloc relu, et l'empreinte de sa sous-recette à son chemin quand on la demande. */
  const lire = (id: string, ici: Chemin): Lu<Etape> => {
    const r = lireBloc(id, ici);
    if (r.ok && empreintes) empreintes.set(cle(ici), empreinteRecette(r.valeur));
    return r;
  };

  const lireBloc = (id: string, ici: Chemin): Lu<Etape> => {
    const n = parId.get(id);
    if (!n) return indescriptible('une branche mène à un bloc absent');
    if (vus.has(id)) return indescriptible('deux branches mènent au même bloc');
    vus.add(id);
    chemins.set(cle(ici), n);
    const aretes = sortantes.get(id) ?? [];
    const libre = aretes.filter((a) => a.sourceHandle === undefined);
    if (libre.length > 1) return indescriptible('deux suites libres sur un même bloc');
    /** La suite libre d'un bloc à sortie unique (Attente, « Extraire du JSON »), lue au chemin `s`. */
    const suiteLibre = (): Lu<Etape | undefined> => (libre[0] ? lire(libre[0].target, [...ici, 's']) : { ok: true, valeur: undefined });

    if (n.type === 'inbox') {
      if (aretes.length > 0) return indescriptible('un passage à l’équipe avec une suite');
      // Un membre ou un groupe (lot 4 du CSM des groupes) : la recette les relit, tant que c'est un identifiant qu'elle sait
      // reposer ; l'un ET l'autre, ou une valeur qui n'en est pas un, restent à l'éditeur.
      const lu = (v: unknown): string | null | undefined => (typeof v !== 'string' || v.trim() === '' ? null : z.uuid().safeParse(v.trim()).success ? v.trim() : undefined);
      const membre = lu(n.data.assigneA);
      const groupe = lu(n.data.groupeA);
      if (membre === undefined || groupe === undefined) return indescriptible('un passage à l’équipe qui vise une personne ou un groupe illisible');
      if (membre !== null && groupe !== null) return indescriptible('un passage à l’équipe qui vise à la fois une personne et un groupe');
      if (groupe !== null) return { ok: true, valeur: { humain: { groupe } } };
      if (membre !== null) return { ok: true, valeur: { humain: { membre } } };
      return { ok: true, valeur: { humain: {} } };
    }

    // Le bloc « Envoyer au MBA » (livraison 7.5) : terminal, sans réglage ; ce que la console range dans ses données
    // (un libellé) ne change rien à ce qu'il fait.
    if (n.type === 'vers_mba') {
      if (aretes.length > 0) return indescriptible('un envoi à l’agent de Meta avec une suite');
      return { ok: true, valeur: { vers_mba: {} } };
    }

    if (n.type === 'agent') return lireAgentDuGraphe(n, aretes, ici);
    if (n.type === 'condition') return lireConditionDuGraphe(n, aretes, ici);

    if (n.type === 'template') {
      const nom = String(n.data.templateName ?? '').trim();
      const boutons = Array.isArray(n.data.templateButtons) ? (n.data.templateButtons as Array<{ type?: unknown; text?: unknown }>) : [];
      const variables = parseParamHints(n.data.variables);
      if (nom === '' || variables === null) return indescriptible('un template incomplet');
      // Un délai « pas de réponse » ne se règle que dans la console (menu « Scénario », lot 2, décision 26) : la recette
      // ne sait pas le dire, et la recompiler l'effacerait en silence.
      if (delaiSansReponseMs(n) > 0) return indescriptible('un template qui attend une réponse avec un délai');
      const etape: EtapeTemplate = { template: { nom, langue: String(n.data.language ?? 'fr') } };
      const pdf = typeof n.data.documentUrl === 'string' ? n.data.documentUrl.trim() : '';
      if (pdf !== '') {
        // Une adresse que la recette refuserait ne se décrit pas : l'écrire l'effacerait, et le fichier d'exemple partirait.
        const document = FICHIER_RECETTE.safeParse({ url: pdf });
        if (!document.success) return indescriptible('un template dont le PDF d’en-tête n’a pas une adresse https');
        etape.template.document = document.data;
      }
      if (variables.length > 0) {
        const parPosition: Record<string, SourceRecette> = {};
        for (const v of variables) {
          const s = versRecette(v.source);
          if (!s) return indescriptible('une variable de template d’une source que la recette ne connaît pas');
          parPosition[String(v.position)] = s;
        }
        etape.template.variables = parPosition;
      }
      const rapides = boutons.map((b, i) => ({ i, texte: String(b.text ?? '').trim(), rapide: b.type === 'QUICK_REPLY' })).filter((b) => b.rapide);
      const liens = boutons.map((b, i) => ({ i, texte: String(b.text ?? '').trim(), lien: b.type === 'URL' })).filter((b) => b.lien);
      const branches: Branche[] = [];
      for (const r of rapides) {
        const a = aretes.find((x) => x.sourceHandle === `btn:${r.i}`);
        if (!a) return indescriptible('une réponse rapide sans suite');
        const suite = lire(a.target, [...ici, 'b', r.texte]);
        if (!suite.ok) return suite;
        branches.push({ texte: r.texte, suite: suite.valeur });
      }
      /**
       * La sortie « A cliqué sur le lien » (2026-11-30) se dit depuis la 7g-7 (`si_clic`) : seulement celle d'un bouton
       * LIEN du template, à son rang (`clic:btn:<rang>`). Une autre (une carte de carrousel, un rang qui n'est pas un lien)
       * reste à la console, et se nomme dans le refus.
       */
      const estUnLien = (h: string | undefined): boolean => liens.some((l) => h === handleClicLien(null, l.i));
      if (aretes.some((a) => a.sourceHandle !== undefined && a.sourceHandle !== SORTIE_NON_LIVRE && !rapides.some((r) => a.sourceHandle === `btn:${r.i}`) && !estUnLien(a.sourceHandle))) {
        return indescriptible(aretes.some((a) => estSortieClicLien(a.sourceHandle) && !estUnLien(a.sourceHandle))
          ? 'une sortie « A cliqué sur le lien » qu’aucun bouton lien du template ne porte, qui se règle dans la console'
          : 'une sortie de template inconnue');
      }
      if (branches.length > 0) etape.boutons = branches;
      if (libre[0]) {
        // La réponse écrite suit l'arête libre dès qu'un bouton porte un libellé, lien compris (`etapeOffreUnChoix`).
        if (rapides.length === 0 && !boutons.some((b) => String(b.text ?? '').trim() !== '')) return indescriptible('un template sans bouton suivi d’une étape');
        const autre = lire(libre[0].target, [...ici, 'a']);
        if (!autre.ok) return autre;
        etape.autre_reponse = autre.valeur;
      }
      // La sortie « En cas d'échec », puis les clics : la recette rendue garde l'ordre de ses clés (boutons, autre_reponse,
      // si_echec, si_clic), celui que la lecture rend.
      const echec = aretes.find((a) => a.sourceHandle === SORTIE_NON_LIVRE);
      if (echec) {
        const repli = lire(echec.target, [...ici, 'e']);
        if (!repli.ok) return repli;
        etape.si_echec = repli.valeur;
      }
      const clics: Branche[] = [];
      for (const l of liens) {
        const a = aretes.find((x) => x.sourceHandle === handleClicLien(null, l.i));
        if (!a) continue;
        const suite = lire(a.target, [...ici, 'c', l.texte]);
        if (!suite.ok) return suite;
        clics.push({ texte: l.texte, suite: suite.valeur });
      }
      if (clics.length > 0) etape.si_clic = clics;
      return { ok: true, valeur: etape };
    }

    // Le bloc RCS (livraison 7.7) : son contenu relu par la MÊME lecture que l'écriture (`lireContenuRcs`), donc jamais une
    // forme qu'elle refuserait ; un bloc « Message enregistré » se relit comme le sien, son contenu étant une copie.
    if (n.type === 'rcs_message') {
      const image = String(n.data.imageUrl ?? '').trim();
      const contenu = lireContenuRcs({
        texte: String(n.data.text ?? ''), ...(image !== '' ? { image } : {}),
        ...(Array.isArray(n.data.suggestions) && n.data.suggestions.length > 0 ? { boutons: n.data.suggestions } : {}),
      }, 'rcs');
      if (!contenu.ok) return indescriptible(`un message RCS que la recette refuserait (${contenu.message})`);
      if (libre.length > 0) return indescriptible('un message RCS dont une sortie n’est ni « Envoyé », ni « Non joignable », ni un bouton Réponse');
      if (aretes.some((a) => a.sourceHandle !== 'sent' && a.sourceHandle !== 'unreachable' && !/^btn:\d+$/.test(a.sourceHandle ?? ''))) {
        return indescriptible('une sortie de message RCS inconnue');
      }
      const etape: EtapeRcs = { rcs: contenu.valeur };
      const textes = (contenu.valeur.boutons ?? []).flatMap((b) => (b.kind === 'reply' ? [b.text.trim()] : []));
      const branches: Branche[] = [];
      for (const [i, texte] of textes.entries()) {
        const a = aretes.find((x) => x.sourceHandle === `btn:${i}`);
        if (!a) return indescriptible('un bouton Réponse RCS sans suite');
        const suite = lire(a.target, [...ici, 'r', texte]);
        if (!suite.ok) return suite;
        branches.push({ texte, suite: suite.valeur });
      }
      if (aretes.some((a) => /^btn:\d+$/.test(a.sourceHandle ?? '') && Number(a.sourceHandle!.slice(4)) >= textes.length)) {
        return indescriptible('une sortie RCS pour un bouton Réponse qui n’existe plus');
      }
      if (branches.length > 0) etape.reponses = branches;
      for (const [champ, poignee, pas] of [['si_injoignable', 'unreachable', 'u'], ['suite', 'sent', 's']] as const) {
        const a = aretes.find((x) => x.sourceHandle === poignee);
        if (!a) continue;
        const suite = lire(a.target, [...ici, pas]);
        if (!suite.ok) return suite;
        etape[champ] = suite.valeur;
      }
      return { ok: true, valeur: etape };
    }

    if (n.type === 'quick_message') {
      const textes = Array.isArray(n.data.quickReplies) ? (n.data.quickReplies as unknown[]).map((q) => String(q ?? '').trim()) : [];
      const fichier = String(n.data.imageUrl ?? '').trim();
      if (n.data.lienActif === true) {
        // Le bouton de lien (2026-12-07) : le moteur vide les réponses rapides d'un tel bloc, donc une réponse ou une
        // sortie `btn:` à côté ne se décrit pas ; un libellé ou une adresse que la recette refuserait non plus, jugés par
        // le MÊME schéma (`LIEN_RECETTE`), dont une adresse à variable `{{champ}}`, qui reste à la console.
        const lien = { texte: String(n.data.lienTexte ?? '').trim(), url: String(n.data.lienUrl ?? '').trim() };
        if (textes.some((t) => t !== '') || aretes.some((a) => a.sourceHandle !== undefined)) return indescriptible('un bouton de lien à côté de réponses rapides');
        if (!LIEN_RECETTE.safeParse(lien).success) {
          return indescriptible('un bouton de lien que la recette refuserait (libellé, ou adresse http ou https écrite en entier)');
        }
        const etape: EtapeMessage = { message: { texte: String(n.data.body ?? ''), ...(fichier !== '' ? { fichier: { url: fichier } } : {}), lien } };
        if (libre[0]) {
          const suite = lire(libre[0].target, [...ici, 's']);
          if (!suite.ok) return suite;
          etape.suite = suite.valeur;
        }
        return { ok: true, valeur: etape };
      }
      if (textes.some((t) => t === '')) return indescriptible('une réponse rapide vide');
      const etape: EtapeMessage = { message: { texte: String(n.data.body ?? ''), ...(fichier !== '' ? { fichier: { url: fichier } } : {}) } };
      const branches: Branche[] = [];
      for (const [i, texte] of textes.entries()) {
        const a = aretes.find((x) => x.sourceHandle === `btn:${i}`);
        if (!a) return indescriptible('une réponse rapide sans suite');
        const suite = lire(a.target, [...ici, 'r', texte]);
        if (!suite.ok) return suite;
        branches.push({ texte, suite: suite.valeur });
      }
      if (aretes.some((a) => a.sourceHandle !== undefined && !/^btn:\d+$/.test(a.sourceHandle))) return indescriptible('une sortie de message inconnue');
      if (branches.length > 0) etape.reponses = branches;
      if (libre[0]) {
        const suite = lire(libre[0].target, [...ici, branches.length > 0 ? 'a' : 's']);
        if (!suite.ok) return suite;
        if (branches.length > 0) etape.autre_reponse = suite.valeur;
        else etape.suite = suite.valeur;
      }
      return { ok: true, valeur: etape };
    }

    if (n.type === 'question') return lireQuestionDuGraphe(n, aretes, libre, ici);
    if (n.type === 'action') {
      const operations: Operation[] = [];
      if (sousActions(n.data).length > OPERATIONS_MAX) return indescriptible(`une action de plus de ${OPERATIONS_MAX} opérations`);
      for (const sa of sousActions(n.data)) {
        const o = operationDe(sa);
        if (typeof o === 'string') return indescriptible(o);
        operations.push(o);
      }
      if (aretes.some((a) => a.sourceHandle !== undefined)) return indescriptible('une sortie d’action inconnue');
      const etape: EtapeAction = { action: operations };
      if (libre[0]) {
        const suite = lire(libre[0].target, [...ici, 's']);
        if (!suite.ok) return suite;
        etape.suite = suite.valeur;
      }
      return { ok: true, valeur: etape };
    }

    if (n.type === 'wait') {
      if (aretes.some((a) => a.sourceHandle !== undefined)) return indescriptible('une sortie d’attente inconnue');
      const etape: EtapeAttente = { attente: attenteDe(n) };
      const suite = suiteLibre();
      if (!suite.ok) return suite;
      if (suite.valeur) etape.suite = suite.valeur;
      return { ok: true, valeur: etape };
    }

    if (n.type === 'flow') {
      const flowId = String(n.data.flowId ?? '').trim();
      if (flowId === '') return indescriptible('un formulaire sans formulaire choisi');
      /**
       * 🔴 Le rangement propre au bloc (2026-11-10) : où chaque réponse s'enregistre POUR CE SCÉNARIO. La recette ne le dit
       * pas, la recompiler l'effacerait en silence, et il peut retirer une case de consentement au rangement du formulaire,
       * ce qu'une recette ne décide jamais. Il reste à la console.
       */
      if (Object.keys(rangementDuBloc(n.data)).length > 0) return indescriptible('un formulaire dont les réponses se rangent autrement pour ce scénario, ce qui se règle dans la console');
      if (aretes.some((a) => a.sourceHandle !== undefined && a.sourceHandle !== SORTIE_FORMULAIRE_REMPLI)) return indescriptible('une sortie de formulaire inconnue');
      const texte = String(n.data.body ?? '').trim();
      const bouton = String(n.data.cta ?? '').trim();
      const etape: EtapeFormulaire = { formulaire: { formulaire_id: flowId, ...(texte !== '' ? { texte } : {}), ...(bouton !== '' ? { bouton } : {}) } };
      const rempli = aretes.find((a) => a.sourceHandle === SORTIE_FORMULAIRE_REMPLI);
      if (rempli) {
        const suite = lire(rempli.target, [...ici, 'f']);
        if (!suite.ok) return suite;
        etape.si_rempli = suite.valeur;
      }
      if (libre[0]) {
        const suite = lire(libre[0].target, [...ici, 'a']);
        if (!suite.ok) return suite;
        etape.autre_reponse = suite.valeur;
      }
      return { ok: true, valeur: etape };
    }

    if (n.type === 'extraire') {
      // Une ligne que le moteur écarte (sans cible, chemin illisible, au-delà de vingt) : la recompiler l'effacerait.
      const brutes = Array.isArray(n.data.lignes) ? n.data.lignes : [];
      const lignes = lignesDuBloc(n.data);
      if (lignes.length !== brutes.length) return indescriptible('une ligne d’extraction incomplète, ou au-delà de vingt');
      if (aretes.some((a) => a.sourceHandle !== undefined)) return indescriptible('une sortie d’extraction inconnue');
      const etape: EtapeExtraire = {
        extraire: {
          source: String(n.data.champSource ?? '').trim(),
          lignes: lignes.map((l) => ({ chemin: l.chemin, champ: l.champCible, ...(l.mesure === 'nombre' ? { prendre: 'nombre' as const } : {}) })),
        },
      };
      const suite = suiteLibre();
      if (!suite.ok) return suite;
      if (suite.valeur) etape.suite = suite.valeur;
      return { ok: true, valeur: etape };
    }

    /**
     * Les trois blocs de la 7g-8, lus comme le moteur les lit (`actionOf`). Ce que le moteur écarte (un destinataire vide ou
     * d'une forme inconnue, au-delà de trois ; un bloc sans boîte, sans modèle, sans appel, sans code ou sans champ) reste à
     * la console : la recompiler l'effacerait, ou ferait jouer un bloc qui ne jouait rien.
     */
    if (n.type === 'email') {
      const boite = String(n.data.emailAccountId ?? '').trim();
      const modele = String(n.data.templateId ?? '').trim();
      if (boite === '' || modele === '') return indescriptible('un e-mail sans boîte d’envoi ou sans modèle');
      const bruts = Array.isArray(n.data.to) ? n.data.to : [n.data.to];
      const lus = emailRecipientsOf(n.data.to) ?? [];
      if (lus.length !== bruts.length) return indescriptible('un destinataire d’e-mail incomplet, ou au-delà de trois');
      if (aretes.some((a) => a.sourceHandle !== undefined)) return indescriptible('une sortie d’e-mail inconnue');
      const destinataires: DestinataireEmail[] = lus.map((r) => (r.kind === 'literal' ? { adresse: r.value.trim() } : { champ: r.field.trim() }));
      const etape: EtapeEmail = { email: { boite, modele, destinataires } };
      const suite = suiteLibre();
      if (!suite.ok) return suite;
      if (suite.valeur) etape.suite = suite.valeur;
      return { ok: true, valeur: etape };
    }

    if (n.type === 'http') {
      const requestId = String(n.data.requestId ?? '').trim();
      if (requestId === '') return indescriptible('un appel API sans appel choisi');
      if (aretes.some((a) => a.sourceHandle !== undefined)) return indescriptible('une sortie d’appel API inconnue');
      const champ = String(n.data.champCible ?? '').trim();
      const etape: EtapeAppelApi = { appel_api: { appel_id: requestId, ...(champ !== '' ? { champ } : {}) } };
      const suite = suiteLibre();
      if (!suite.ok) return suite;
      if (suite.valeur) etape.suite = suite.valeur;
      return { ok: true, valeur: etape };
    }

    if (n.type === 'js') {
      const code = sourceDuBlocJs(n.data);
      const source = String(n.data.champSource ?? '').trim();
      const champ = String(n.data.champCible ?? '').trim();
      if (code.trim() === '' || source === '' || champ === '') return indescriptible('une fonction JS sans code, sans champ lu ou sans champ qui reçoit');
      if (aretes.some((a) => a.sourceHandle !== undefined)) return indescriptible('une sortie de fonction JS inconnue');
      const etape: EtapeFonctionJs = { fonction_js: { code, source, champ } };
      const suite = suiteLibre();
      if (!suite.ok) return suite;
      if (suite.valeur) etape.suite = suite.valeur;
      return { ok: true, valeur: etape };
    }

    return indescriptible(`un bloc de type « ${n.type} »`);
  };

  /**
   * Une Question relue : ce que `compilerQuestion` pose, et rien d'autre. Une attente de fichier ou une échéance sans sa
   * sortie (ou l'inverse), une ligne sans suite restent à la console.
   */
  const lireQuestionDuGraphe = (n: WorkflowNode, aretes: WorkflowEdge[], libre: WorkflowEdge[], ici: Chemin): Lu<Etape> => {
    const texte = String(n.data.body ?? '');
    if (texte.trim() === '') return indescriptible('une question sans texte');
    const reglages = reglagesQuestion(n);
    const fichier = aretes.find((a) => a.sourceHandle === SORTIE_FICHIER);
    if ((reglages.genres === null) !== (fichier === undefined)) return indescriptible('une attente de fichier sans sa sortie « Fichier reçu », ou l’inverse');
    const lignes = questionRows(n);
    if (lignes.some((l) => l.title === '')) return indescriptible('une ligne de menu sans titre');
    const echeance = echeanceDe(n);
    if (echeance === 'illisible') return indescriptible('une échéance qui n’est pas un nombre entier de minutes, d’heures ou de jours');
    const timeout = aretes.find((a) => a.sourceHandle === SORTIE_TIMEOUT);
    if ((echeance === null) !== (timeout === undefined)) return indescriptible('une échéance sans sa sortie « pas de réponse », ou l’inverse');
    if (aretes.some((a) => a.sourceHandle !== undefined && a.sourceHandle !== SORTIE_TIMEOUT && a.sourceHandle !== SORTIE_FICHIER && !lignes.some((_, i) => a.sourceHandle === `row:${i}`))) {
      return indescriptible('une sortie de question inconnue');
    }
    const bouton = String(n.data.buttonLabel ?? '').trim();
    const etape: EtapeQuestion = {
      question: {
        texte,
        ...(reglages.champ ? { champ: reglages.champ } : {}),
        ...(lignes.length > 0 && bouton !== '' ? { bouton } : {}),
        ...(lignes.length > 0 && reglages.champ && reglages.rangerLigne ? { ranger_choix: true as const } : {}),
        ...(reglages.genres ? { fichiers_attendus: reglages.genres } : {}),
        ...(echeance ? { sans_reponse_apres: echeance } : {}),
      },
    };
    const menu: LigneMenu[] = [];
    for (const [i, l] of lignes.entries()) {
      const a = aretes.find((x) => x.sourceHandle === `row:${i}`);
      if (!a) return indescriptible('une ligne de menu sans suite');
      const suite = lire(a.target, [...ici, 'm', l.title]);
      if (!suite.ok) return suite;
      menu.push({ titre: l.title, ...(l.description ? { description: l.description } : {}), suite: suite.valeur });
    }
    if (menu.length > 0) etape.menu = menu;
    if (fichier) {
      const suite = lire(fichier.target, [...ici, 'f']);
      if (!suite.ok) return suite;
      etape.fichier_recu = suite.valeur;
    }
    if (libre[0]) {
      const suite = lire(libre[0].target, [...ici, menu.length > 0 ? 'a' : 's']);
      if (!suite.ok) return suite;
      if (menu.length > 0) etape.autre_reponse = suite.valeur;
      else etape.suite = suite.valeur;
    }
    if (timeout) {
      const suite = lire(timeout.target, [...ici, 't']);
      if (!suite.ok) return suite;
      etape.sans_reponse = suite.valeur;
    }
    return { ok: true, valeur: etape };
  };

  /**
   * Un agent IA relu (7g-9) : tel que la recette le compile, et rien d'autre. Ses sorties vers une seule fin silencieuse,
   * exactement celles de la recette d'avant (ses règles d'arrêt, l'escalade, le délai), se relisent `{ agent }` ; sans fin,
   * chaque sortie reliée se relit avec sa suite, sous `sorties` (même vide : une sortie non reliée ne mène nulle part).
   * 🔴 Avant la 7g-9, un agent sans aucune arête, ou dont seules certaines sorties menaient à la fin, se relisait `{ agent }`
   * et se recompilait avec TOUTES vers la fin : une règle qui passait à l'équipe finissait en silence. Il ne se relit plus
   * qu'à l'identique.
   */
  const lireAgentDuGraphe = (n: WorkflowNode, aretes: WorkflowEdge[], ici: Chemin): Lu<Etape> => {
    const agentId = String(n.data.agentId ?? '').trim();
    if (agentId === '') return indescriptible('un agent IA sans agent choisi');
    // Les règles d'arrêt recopiées dans le bloc, celles que son panneau dessine (`sortiesDuBloc`) ; une règle au code d'une
    // sortie de la plateforme partage sa poignée, et se lit par elle.
    const regles = [...new Set((Array.isArray(n.data.sorties) ? n.data.sorties as Array<{ code?: unknown }> : []).map((s) => String(s?.code ?? '').trim()).filter((c) => c !== ''))];
    const poignees = new Set([...regles.map((c) => `sortie:${c}`), ...SORTIES_RESERVEES_AGENT.map((r) => r.poignee)]);
    // Une suite libre n'est pas qu'un dessin : `advance` y envoie toute sortie non reliée. La recette ne la dit pas.
    if (aretes.some((a) => a.sourceHandle === undefined || !poignees.has(a.sourceHandle))) return indescriptible('une sortie d’agent IA inconnue, ou une suite libre sur un agent');
    const estFin = (id: string): boolean => {
      const b = parId.get(id);
      return b !== undefined && b.type === 'action' && !sousActions(b.data).some((sa) => sa.actionKind !== undefined) && (sortantes.get(id) ?? []).length === 0;
    };
    if (aretes.some((a) => estFin(a.target))) {
      const fins = new Set(aretes.map((a) => a.target));
      const attendues = new Set([...regles.map((c) => `sortie:${c}`), `sortie:${SORTIE_HUMAIN}`, SORTIE_TIMEOUT]);
      const reliees = new Set(aretes.map((a) => a.sourceHandle!));
      if (fins.size !== 1 || reliees.size !== attendues.size || [...attendues].some((h) => !reliees.has(h))) {
        return indescriptible('un agent IA dont les sorties mêlent la fin du parcours et des suites, ou finissent autrement que la recette ne l’écrit');
      }
      const fin = [...fins][0]!;
      if (vus.has(fin)) return indescriptible('deux branches mènent au même bloc');
      vus.add(fin);
      chemins.set(cle([...ici, 'fin']), parId.get(fin)!);
      return { ok: true, valeur: { agent: { agent_id: agentId } } };
    }
    const etape: EtapeAgent = { agent: { agent_id: agentId }, sorties: [] };
    for (const code of regles) {
      if (SORTIES_RESERVEES_AGENT.some((r) => r.code === code)) continue;
      const a = aretes.find((x) => x.sourceHandle === `sortie:${code}`);
      if (!a) continue;
      const suite = lire(a.target, [...ici, 'o', code]);
      if (!suite.ok) return suite;
      etape.sorties!.push({ code, suite: suite.valeur });
    }
    for (const r of SORTIES_RESERVEES_AGENT) {
      const a = aretes.find((x) => x.sourceHandle === r.poignee);
      if (!a) continue;
      const suite = lire(a.target, [...ici, SEGMENT_RESERVEE[r.cle]]);
      if (!suite.ok) return suite;
      etape[r.cle] = suite.valeur;
    }
    return { ok: true, valeur: etape };
  };

  /**
   * Une Condition relue (7g-9) : ses familles telles que le moteur les lit (`famillesDeCondition`), chacune avec la suite de
   * sa poignée, puis « Sinon ». Ce que le moteur écarte (une famille au-delà de dix ou au code illisible), une sortie qu'il
   * ne prend pas, une condition que la recette ne dit pas (le consentement) restent à la console.
   */
  const lireConditionDuGraphe = (n: WorkflowNode, aretes: WorkflowEdge[], ici: Chemin): Lu<Etape> => {
    const familles = famillesDeCondition(n.data);
    if (Array.isArray(n.data.familles) && familles.length !== n.data.familles.length) return indescriptible('une famille de condition que le moteur écarte (au-delà de dix, ou d’un code illisible)');
    if (familles.length === 0) return indescriptible('une condition sans famille');
    const sorties = sortiesDeCondition(n);
    if (aretes.some((a) => a.sourceHandle === undefined || !sorties.includes(a.sourceHandle))) return indescriptible('une sortie de condition inconnue, ou une suite libre sur une condition');
    const etape: EtapeCondition = { condition: [] };
    for (const [i, f] of familles.entries()) {
      if (f.groupe.clauses.length > CLAUSES_FAMILLE_MAX) return indescriptible(`une famille de plus de ${CLAUSES_FAMILLE_MAX} conditions`);
      const famille: FamilleCondition = { ...(f.nom !== '' ? { nom: f.nom } : {}), ...(f.groupe.match === 'any' ? { combiner: 'any' as const } : {}), clauses: [] };
      for (const brute of f.groupe.clauses as unknown[]) {
        const c = clauseDeRecette(brute);
        if (typeof c === 'string') return indescriptible(c);
        famille.clauses.push(c);
      }
      const a = aretes.find((x) => x.sourceHandle === poigneeDeFamille(f.code));
      if (a) {
        const suite = lire(a.target, [...ici, 'k', String(i)]);
        if (!suite.ok) return suite;
        famille.suite = suite.valeur;
      }
      etape.condition.push(famille);
    }
    const sinon = aretes.find((x) => x.sourceHandle === SORTIE_SINON);
    if (sinon) {
      const suite = lire(sinon.target, [...ici, 'n']);
      if (!suite.ok) return suite;
      etape.sinon = suite.valeur;
    }
    return { ok: true, valeur: etape };
  };

  const r = lire(entree.id, ['e']);
  if (!r.ok) return r;
  if (vus.size !== g.nodes.length) return indescriptible('un bloc que l’entrée n’atteint pas');
  return r;
}

/**
 * Une clause du moteur en condition de recette (7g-9), ou la raison de ne pas savoir la dire. Lue comme le moteur la lit
 * (`evaluateClause`) : une valeur qui n'est pas un texte n'est jamais vraie, une date « maintenant » s'écrit `now` ou se
 * tait. Ce que la recette refuse ensuite (une valeur vide, une date qui n'existe pas) se juge à la relecture (`relueValide`).
 */
function clauseDeRecette(brute: unknown): ClauseCondition | string {
  if (brute === null || typeof brute !== 'object' || Array.isArray(brute)) return 'une condition illisible';
  const c = brute as Record<string, unknown>;
  const op = typeof c.op === 'string' ? c.op : '';
  const texte = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  const sansValeur = op === 'empty' || op === 'not_empty' || op === 'is_true' || op === 'is_false';
  /** Une condition de date : `now` (ou rien) pour l'instant du passage, une date écrite, une durée en minutes par défaut. */
  const date = (champ: string): ClauseCondition | string => {
    if (op === 'before' || op === 'after') {
      if (c.value === undefined || c.value === '' || c.value === 'now') return { champ, operateur: op, valeur: 'now' };
      const v = texte(c.value);
      return v === null ? 'une date de condition illisible' : { champ, operateur: op, valeur: v };
    }
    if (op === 'older_than' || op === 'newer_than') {
      const valeur = Number(c.amount);
      const unite = c.unit === undefined ? 'minutes' : c.unit;
      if (!Number.isInteger(valeur) || (unite !== 'minutes' && unite !== 'hours' && unite !== 'days')) return 'une durée de condition illisible';
      return { champ, operateur: op, duree: { valeur, unite } };
    }
    return op === 'empty' || op === 'not_empty' ? { champ, operateur: op } : `une condition de date « ${op} »`;
  };
  switch (c.kind) {
    case 'optin': return 'une condition sur le consentement, qui reste à la console : le consentement n’entre jamais dans une recette';
    case 'tag': {
      const tag = texte(c.tag);
      return tag === null || (op !== 'has' && op !== 'not_has') ? 'une condition d’étiquette illisible' : { etiquette: tag, operateur: op };
    }
    case 'weekday': {
      if (op === 'is_weekday' || op === 'is_weekend') return { jour: op };
      if (op !== 'is_one_of' || !Array.isArray(c.days)) return 'une condition de jour illisible';
      return { jour: op, jours: c.days as number[] };
    }
    case 'business_hours': return op === 'within' || op === 'outside' ? { heures_ouvrees: op } : 'une condition d’heures ouvrées illisible';
    case 'time_of_day': {
      const heure = texte(c.time);
      return heure === null || (op !== 'before' && op !== 'after') ? 'une condition d’heure illisible' : { heure, operateur: op };
    }
    case 'identity': return op === 'has_phone' || op === 'has_email' || op === 'has_bsuid' ? { coordonnees: op } : 'une condition de coordonnées illisible';
    case 'datetime': {
      const cle = texte(c.key);
      return cle === null || cle.trim() === '' ? 'une condition de date sans champ' : date(cle);
    }
    case 'dernier_message_recu': return date(CHAMP_DERNIER_MESSAGE);
    case 'langue_detectee': {
      if (op === 'empty' || op === 'not_empty') return { champ: CHAMP_LANGUE, operateur: op };
      const v = texte(c.value);
      return v === null || (op !== 'is' && op !== 'is_not') ? 'une condition de langue illisible' : { champ: CHAMP_LANGUE, operateur: op, valeur: v };
    }
    case 'pays': return op === 'is_one_of' && Array.isArray(c.values) ? { champ: CHAMP_PAYS, operateur: op, valeurs: c.values as string[] } : 'une condition de pays illisible';
    case 'statut_conversation': {
      const v = texte(c.value);
      return v === null || (op !== 'is' && op !== 'is_not') ? 'une condition de statut illisible' : { champ: CHAMP_STATUT, operateur: op, valeur: v };
    }
    case 'field': {
      const cle = texte(c.key);
      if (cle === null || cle.trim() === '') return 'une condition sur un champ sans champ';
      // La dernière analyse : lue par la même lecture que le moteur, sa valeur rendue est la sienne.
      if (estCleFiltrable(cle)) {
        const f = lireFiltreFiche(cle, op, c.value ?? '');
        if (!f.ok) return `une condition sur la dernière analyse illisible (${f.raison})`;
        return { analyse: f.filtre.cle, operateur: f.filtre.op, ...(f.filtre.valeur !== '' ? { valeur: f.filtre.valeur } : {}) };
      }
      // Un nombre se compare en nombre (`valueType`) : ses opérateurs sont ceux du panneau pour un champ nombre. Un opérateur
      // de date n'est jamais vrai sur une clause « champ » (le panneau pose `datetime`) : recompilé, il deviendrait vrai.
      if (c.valueType === 'number' && !(OPERATEURS_NOMBRE as readonly string[]).includes(op)) return `une condition « ${op} » sur un nombre`;
      if (op === 'before' || op === 'after' || op === 'older_than' || op === 'newer_than') return `une condition de date « ${op} » posée sur un champ`;
      if (sansValeur) return { champ: cle, operateur: op };
      const v = texte(c.value ?? '');
      return v === null ? 'une valeur de condition qui n’est pas un texte' : { champ: cle, operateur: op, valeur: v };
    }
    default: return `une condition « ${String(c.kind)} »`;
  }
}
