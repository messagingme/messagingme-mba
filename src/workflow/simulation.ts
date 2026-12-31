import type { EvalContext } from './conditions';
import type { WorkflowGraph, WorkflowNode } from './graph';
import {
  applyToWork, cibleDuClicLien, delaiSansReponseMs, entryNode, FENETRE_SERVICE_MS, nextNode, nextNodeByHandle, nextNodeSansHandle,
  questionRows, scanOpening, walk, type WorkflowAction,
} from './engine';
import { mentionDePiece, reglagesQuestion } from './question-piece';
import { SORTIE_FICHIER, type GenrePiece } from '../../web/lib/partage/question-piece';
import { SORTIE_ECHEC, SORTIE_HUMAIN, SORTIE_PLAFOND, SORTIE_SANS_SOURCE, SORTIE_TIMEOUT } from '../../web/lib/partage/sorties-agent';
import { SORTIE_FORMULAIRE_REMPLI } from '../../web/lib/partage/sorties-formulaire';
import { handleClicLien } from '../../web/lib/partage/sortie-clic-lien';

/**
 * SIMULER UN PARCOURS (lot 1 du CSM virtuel, B6, plan `docs/superpowers/plans/2026-11-25-csm-lot1-f-simulation-deroule.md`).
 *
 * Joue un graphe pour un contact FICTIF dont l'appelant écrit les réponses, et rend ce qui se passerait : les effets
 * prévus, chaque attente, la sortie prise par chaque réponse, l'état final.
 *
 * 🔴 PUR : la fonction ne reçoit aucune dépendance, donc elle ne PEUT ni envoyer, ni appeler un connecteur, ni écrire
 * sur un contact. La marche est celle de la production (`walk`) ; l'aiguillage d'une réponse reprend celui de
 * `WorkflowExecutor.advance` (un choix suit sa sortie, sinon la sortie libre ; une réponse écrite suit la sortie libre ;
 * un choix sans suite passe à l'équipe ; un texte sans suite rend la main au répondeur) et la reprise à l'échéance
 * (`reprendre` : la sortie `timeout`, sinon le répondeur). Depuis la 7g-7, le formulaire renvoyé (`advance` avec
 * `formulaire`) et le clic sur un bouton lien (`lienTraceClique`). Depuis la 7g-9, la sortie d'un agent IA, que la
 * simulation ne joue jamais (`sortirDuBlocAgent`) ; une Condition se joue, elle, sur la fiche fictive, par la marche de la
 * production. La parité de `tests/workflow-simulation.test.ts` joue
 * l'exécuteur réel sur les mêmes réponses et exige les mêmes effets : c'est elle qui tient l'égalité, pas cette phrase.
 */

/**
 * Une réponse du contact fictif : un choix (bouton, réponse rapide, ligne de menu) par son texte, un texte écrit, rien,
 * un formulaire renvoyé (ses réponses ne sont pas simulées), ou un clic sur un bouton lien d'un template, par son texte.
 * Devant un agent IA, jamais joué (7g-9) : la sortie par laquelle il rendrait la main (`sortie_agent`, le code d'une règle
 * d'arrêt, ou `humain`, `sans_source`, `plafond`, `echec`), ou `sans_reponse` pour son délai. Un fichier envoyé, par son
 * genre (`fichier`) : attendu par la Question, il prend « Fichier reçu » ; sinon il part comme une réponse écrite.
 */
export type ReponseSimulee =
  | { choix: string } | { texte: string } | { sans_reponse: true } | { formulaire_rempli: true } | { clic: string }
  | { sortie_agent: string } | { fichier: GenrePiece };

/** Un effet que le parcours produirait. Ce qui sort de l'espace (e-mail, appel API) et un agent IA sont nommés, jamais joués. */
export type EffetSimule =
  | { envoi: 'template'; nom: string; langue: string; boutons: string[]; document?: string }
  | { envoi: 'message'; texte: string; reponses: string[]; fichier?: string; lien?: { texte: string; url: string } }
  | { envoi: 'question'; texte: string; lignes: string[] }
  | { envoi: 'formulaire'; nom: string }
  | { etiquette: string }
  | { etiquette_retiree: string }
  | { champ: string; valeur: string }
  | { champ_vide: string }
  | { non_joue: string };

/**
 * Ce que le parcours attend après ses effets : une réponse (et son échéance), ou le temps d'un bloc Attente. `liens` : les
 * boutons lien du template envoyé, que `{ "clic": … }` vise (absent sans bouton lien). `fichiers` : les genres qu'une Question
 * attend (absent quand elle n'en attend pas).
 */
export type AttenteSimulee =
  | { reponse: { bloc: string; type: string; choix: string[]; liens?: string[]; sorties_agent?: string[]; fichiers?: GenrePiece[]; echeance_minutes: number | null } }
  | { sommeil_minutes: number };

export interface EtapeSimulee {
  /** La réponse fictive qui a fait repartir le parcours, la sortie qu'elle a prise, et ce que la Question en a rangé. */
  reponse?: { recue: ReponseSimulee; sortie: string; champ_range?: { champ: string; valeur: string } };
  effets: EffetSimule[];
  attente: AttenteSimulee | null;
}

export type FinSimulee =
  /** Plus rien à jouer : au message suivant, le répondeur de l'espace reprend. */
  | { etat: 'termine' }
  /** La conversation passe à l'équipe (À traiter) ; `raison` quand ce n'est pas le scénario qui l'y envoie. */
  | { etat: 'equipe'; raison?: string }
  | { etat: 'agent_ia' }
  | { etat: 'agent_de_meta' }
  /** Un « Aller à » vers un autre scénario : la simulation s'arrête au seuil. */
  | { etat: 'autre_scenario'; code: string }
  /** Une réponse que rien ne suit (une réponse écrite sans sortie libre, ou « pas de réponse » sans sa sortie) : le
   *  répondeur de l'espace reprend la main, comme en production. */
  | { etat: 'repondeur' }
  /** Les réponses fictives sont épuisées : le parcours attendrait le contact. */
  | { etat: 'attend_une_reponse' }
  /** Une réponse fictive que ce bloc ne peut pas recevoir : la simulation le dit au lieu d'inventer une branche. */
  | { etat: 'reponse_impossible'; raison: string }
  | { etat: 'non_simule'; raison: string };

export interface Simulation {
  etapes: EtapeSimulee[];
  fin: FinSimulee;
  /** Les réponses fictives que le parcours n'a pas lues (il s'est terminé avant). */
  reponses_non_utilisees: number;
}

export interface ContactFictif {
  champs?: Record<string, string>;
  etiquettes?: string[];
}

/** Au-delà, un parcours qui boucle (un « Aller à » vers un bloc déjà passé) est arrêté et dit. */
const MARCHES_MAX = 60;
/**
 * 🔴 LE BUDGET DE LA SORTIE, en caractères (effets et réponses de toutes les étapes) : au-delà, la simulation s'arrête et
 * le dit. Un parcours du pilote en produit quelques milliers ; un brouillon de blocs « Extraire du JSON » qui recopient
 * de longues valeurs, ou qui boucle, en produirait des centaines de millions et figerait la copie de l'API qui le joue
 * (relecture du lot F). Les entrées sont bornées comme une vraie fiche (`src/mcp/outils-scenarios.ts`).
 */
export const SORTIE_MAX = 100_000;

/**
 * Les sorties d'un agent qui ne prouvent pas qu'il a conversé avec le contact : une panne ou un plafond (le crédit, par
 * exemple) peuvent tomber avant tout échange. Elles ne rouvrent donc pas la fenêtre de 24 h (relecture de la 7g-9).
 */
const SORTIES_SANS_ECHANGE: readonly string[] = [SORTIE_ECHEC, SORTIE_PLAFOND];

/** Après la sortie `humain` d'un agent, l'escalade, hors du parcours, met la conversation dans « À traiter ». */
const RAISON_ESCALADE = 'l’agent passe la main : son escalade met la conversation dans « À traiter »';

/** Les envois qui exigent la fenêtre (comme `besoinsFenetre` de `reprendre`, sur WhatsApp) ; un template, non. */
const exigeLaFenetre = (a: WorkflowAction): boolean => a.kind === 'sendQuickMessage' || a.kind === 'sendQuestion' || a.kind === 'sendFlow';

const norme = (s: string): string => s.trim().toLocaleLowerCase('fr');

/** Une durée en minutes, au dixième : une pause de quelques secondes ne s'affiche pas « 0 minute ». */
const enMinutes = (ms: number): number => (ms > 0 ? Math.max(0.1, Math.round(ms / 6_000) / 10) : 0);

type Choix = { texte: string; complet?: string; sortie: string };

/**
 * Les réponses rapides d'un message telles que Meta les montre (`sendInteractive`, `src/meta/client.ts`) : les titres
 * vides retirés en gardant l'index d'origine (`btn:<i>`), trois au plus, coupés à 20 caractères. `complet` garde le
 * texte entier, qu'un appelant peut aussi donner.
 */
function reponsesRapides(textes: readonly string[]): Choix[] {
  return textes.map((t, i) => ({ texte: t.trim().slice(0, 20), complet: t.trim(), sortie: `btn:${i}` })).filter((c) => c.texte !== '').slice(0, 3);
}

/** Les boutons d'un bloc template, lus défensivement : `data` est du JSON libre. */
const boutonsDuTemplate = (n: WorkflowNode): Array<{ type?: unknown; text?: unknown }> =>
  (Array.isArray(n.data.templateButtons) ? (n.data.templateButtons as Array<{ type?: unknown; text?: unknown }>) : []);

/** Les choix qu'un bloc en attente propose, et la sortie que chacun prend (la même que le clic de Meta renvoie). */
function choixDu(n: WorkflowNode): Choix[] {
  if (n.type === 'question') return questionRows(n).map((r, i) => ({ texte: r.title, sortie: `row:${i}` })).filter((c) => c.texte !== '');
  if (n.type === 'template') {
    return boutonsDuTemplate(n).map((b, i) => ({ texte: String(b.text ?? ''), sortie: `btn:${i}`, rapide: b.type === 'QUICK_REPLY' }))
      .filter((c) => c.rapide && c.texte !== '').map(({ texte, sortie }) => ({ texte, sortie }));
  }
  if (n.type === 'quick_message') {
    return reponsesRapides(Array.isArray(n.data.quickReplies) ? (n.data.quickReplies as unknown[]).map((q) => String(q ?? '')) : []);
  }
  return [];
}

/** Les boutons LIEN d'un template, par leur texte et leur rang parmi tous ses boutons (celui de la sortie `clic:btn:<rang>`). */
function liensDu(n: WorkflowNode): Array<{ texte: string; rang: number }> {
  if (n.type !== 'template') return [];
  return boutonsDuTemplate(n).map((b, rang) => ({ texte: String(b.text ?? '').trim(), rang, lien: b.type === 'URL' }))
    .filter((b) => b.lien && b.texte !== '').map(({ texte, rang }) => ({ texte, rang }));
}

/** Le nom d'un envoi de session, pour dire qu'il a été retenu. */
function libelleDe(a: WorkflowAction): string {
  if (a.kind === 'sendQuestion') return `la question « ${a.body} »`;
  if (a.kind === 'sendQuickMessage') return `le message « ${a.body} »`;
  if (a.kind === 'sendFlow') return `le formulaire « ${a.flowName} »`;
  return `une action « ${a.kind} »`;
}

/**
 * Ce que la simulation rend à la place d'un e-mail, d'un appel API et d'une fonction JS (7g-8) : nommés, jamais joués. Rien ne
 * part, et le champ qu'un appel ou une fonction remplirait garde la valeur de départ du contact fictif. `bloc` : le bloc qui
 * porte l'action, dont l'appel API recopie le libellé (`requeteLabel`).
 */
function effetDe(a: WorkflowAction, bloc?: WorkflowNode): EffetSimule {
  switch (a.kind) {
    case 'sendTemplate':
      return {
        envoi: 'template', nom: a.templateName, langue: a.language, boutons: a.buttons.map((b) => b.text),
        // Le PDF choisi dans le bloc, à la place du fichier du template.
        ...(a.documentUrl !== undefined ? { document: a.documentUrl } : {}),
      };
    case 'sendQuickMessage':
      return {
        envoi: 'message', texte: a.body, reponses: reponsesRapides(a.buttons.map((b) => b.text)).map((c) => c.texte),
        ...(a.mediaUrl ? { fichier: a.mediaUrl } : {}),
        // Le bouton de lien (B6 du plan 2026-12-07) : montré tel que le bloc le porte, ses variables non remplacées.
        ...(a.lien ? { lien: { texte: a.lien.texte, url: a.lien.url } } : {}),
      };
    case 'sendQuestion': return { envoi: 'question', texte: a.body, lignes: a.rows.map((r) => r.title) };
    case 'sendFlow': return { envoi: 'formulaire', nom: a.flowName };
    case 'tag': return { etiquette: a.tag };
    case 'removeTag': return { etiquette_retiree: a.tag };
    case 'field': return { champ: a.key, valeur: a.value };
    case 'clearField': return { champ_vide: a.key };
    case 'appelHttp': {
      const libelle = String(bloc?.data.requeteLabel ?? '').trim() || a.requestId;
      return { non_joue: `appel API « ${libelle} » : jamais joué en simulation${a.champCible ? `, le champ « ${a.champCible} » garde sa valeur de départ` : ''}` };
    }
    case 'fonctionJs':
      return { non_joue: `fonction JS de « ${a.champSource} » vers « ${a.champCible} » : jamais jouée en simulation (test_js_function l’essaie), « ${a.champCible} » garde sa valeur de départ` };
    case 'sendEmail': {
      const vers = a.to.map((r) => (r.kind === 'literal' ? r.value.trim() : `le champ « ${r.field} »`)).join(', ');
      return { non_joue: `e-mail du modèle ${a.templateId} par la boîte ${a.emailAccountId}, vers ${vers} : jamais envoyé en simulation` };
    }
    case 'optIn': return { non_joue: `consentement : ${a.value}` };
    case 'googleSheets': {
      // La Sheet par son nom, recopié par la console au choix ; à défaut, son identifiant.
      const sheet = a.spreadsheetNom ?? a.spreadsheetId;
      return { non_joue: `écriture dans Google Sheets « ${sheet} », onglet « ${a.onglet} » (${a.colonnes.length} colonne${a.colonnes.length > 1 ? 's' : ''}) : jamais jouée en simulation` };
    }
    default: return { non_joue: `une action « ${(a as { kind: string }).kind} »` };
  }
}

/**
 * Joue `graphe` depuis son entrée pour un contact fictif, en consommant `reponses` dans l'ordre à chaque attente.
 * `maintenant` et `fuseau` servent aux Conditions de date ; les heures ouvrées sont vides (une Condition sur elles
 * prend sa branche « fermé », la simulation ne connaît pas celles de l'espace), le contact n'a jamais été analysé, et sa
 * conversation ne porte aucun statut.
 * Le contact vient d'écrire au départ, sauf devant un scénario qui s'ouvre par un template (ci-dessous), et chaque
 * réponse fictive rouvre la fenêtre de 24 h ; une Attente ou une
 * échéance la fait courir : à la reprise, si elle est close, les messages de session sont retenus et la conversation
 * passe à l'équipe, comme `reprendre` le fait. Une Attente ou une échéance fait aussi avancer l'horloge : une
 * Condition de date ou un champ « maintenant » placés après lisent l'heure de la reprise. Un clic sur un lien ne rouvre
 * PAS la fenêtre (il n'envoie rien à WhatsApp) et rien ne la vérifie à sa reprise (`advance`) : un message de session
 * qui la suit, fenêtre close, part et Meta le refuse (131047), et le parcours continue. La sortie `echec` ou `plafond`
 * d'un agent non plus (elle peut tomber avant tout échange) ; ses autres sorties suivent une conversation, et la rouvrent.
 */
export function simulerParcours(
  graphe: WorkflowGraph, reponses: readonly ReponseSimulee[], contact: ContactFictif = {},
  maintenant: Date = new Date(), fuseau = 'Europe/Paris',
): Simulation {
  const ctx: EvalContext = {
    fields: { ...(contact.champs ?? {}) }, tags: [...(contact.etiquettes ?? [])], optIn: 'opted_in', name: null, phone: null,
    bsuid: null, now: maintenant, timeZone: fuseau, businessHours: {}, derniereSaisie: null, analyse: null,
    // Un contact fictif n'a pas de conversation : aucun statut, donc « n'est pas En attente » est vrai.
    statutsConversation: [],
  };
  const parId = new Map(graphe.nodes.map((n) => [n.id, n]));
  const etapes: EtapeSimulee[] = [];
  let lues = 0;
  const finir = (fin: FinSimulee): Simulation => ({ etapes, fin, reponses_non_utilisees: reponses.length - lues });

  let courant = entryNode(graphe);
  if (courant === null) return finir({ etat: 'non_simule', raison: 'le scénario est vide' });
  let entree: EtapeSimulee['reponse'] | undefined;
  /**
   * Le temps écoulé depuis le dernier message du contact, et si la marche qui vient est une reprise (Attente, échéance).
   * 🔴 Un scénario qui s'ouvre par un message de session part vers un contact qui vient d'écrire ; un scénario qui s'ouvre
   * par un template part, le plus souvent, vers un contact qui n'a pas écrit (`/v1/sends`, une campagne) : la fenêtre y
   * est tenue pour CLOSE jusqu'à sa première réponse (relecture de la 7g-7). Template, clic, puis message : refusé par
   * Meta, le 131047 de la production.
   */
  const ouverture = scanOpening(graphe);
  let ecoule = !ouverture.sessionOpen && ouverture.firstTemplate !== null ? FENETRE_SERVICE_MS : 0;
  let reprise = false;
  /**
   * La marche qui vient suit un clic sur un lien, ou une sortie d'agent qui ne prouve aucun échange (`echec`, `plafond`) :
   * la fenêtre n'y est pas rouverte, et rien ne la vérifie (`advance`) ; la raison, dite à l'envoi que Meta refuserait.
   */
  let sansReouverture: string | null = null;
  /** La marche qui vient suit la sortie `humain` d'un agent : l'escalade passera le fil à l'équipe juste après elle. */
  let apresTransfert = false;
  /** Le temps simulé depuis le départ (Attentes, échéances), et la taille de la sortie déjà produite. */
  let horloge = 0;
  let poids = 0;
  for (let marche = 0; marche < MARCHES_MAX; marche += 1) {
    ctx.now = new Date(maintenant.getTime() + horloge);
    const r = walk(graphe, courant, ctx);
    const horsFenetre = reprise && ecoule >= FENETRE_SERVICE_MS
      && (r.actions.some((s) => exigeLaFenetre(s.action)) || r.rest.status === 'agent_turn');
    const refuseParMeta = sansReouverture !== null && ecoule >= FENETRE_SERVICE_MS;
    /** Ce qui est parti vers le contact : pas ce que Meta refuse, dont le contact n'a rien vu (ni choix, ni lien). */
    const parti = r.actions.filter((s) => !(refuseParMeta && exigeLaFenetre(s.action)));
    const effets: EffetSimule[] = [];
    for (const s of r.actions) {
      if (horsFenetre && exigeLaFenetre(s.action)) {
        effets.push({ non_joue: `${libelleDe(s.action)} hors de la fenêtre de 24 h : non envoyé` });
        continue;
      }
      if (refuseParMeta && exigeLaFenetre(s.action)) {
        effets.push({ non_joue: `${libelleDe(s.action)} hors de la fenêtre de 24 h (${sansReouverture}) : refusé par Meta` });
        continue;
      }
      applyToWork(ctx, s.action);
      // Une extraction se joue comme le moteur la joue sur sa copie de travail : depuis la valeur du champ source sur la
      // fiche fictive (une réponse d'appel API n'existe pas ici), chaque ligne rangeant sa valeur, vide comprise.
      if (s.action.kind === 'extraireJson') effets.push(...s.action.lignes.map((l) => ({ champ: l.champCible, valeur: String(ctx.fields[l.champCible] ?? '') })));
      else effets.push(effetDe(s.action, parId.get(s.nodeId)));
    }
    // Un agent IA n'est jamais joué (7g-9) : il est nommé, et la sortie par laquelle il rendrait la main se donne ensuite.
    const agent = r.rest.status === 'agent_turn' && !horsFenetre ? parId.get(r.rest.nodeId) : undefined;
    if (agent) effets.push({ non_joue: `agent IA « ${libelleAgent(agent)} » : jamais joué en simulation, il tiendrait la conversation ; sa sortie se donne par { "sortie_agent": … } ou { "sans_reponse": true }` });
    // Le budget, avant d'ajouter l'étape : la sortie rendue ne le dépasse jamais, quelle que soit la forme du graphe.
    poids += JSON.stringify(effets).length + (entree ? JSON.stringify(entree).length : 0);
    if (poids > SORTIE_MAX) {
      return finir({ etat: 'non_simule', raison: `la sortie dépasse ${SORTIE_MAX} caractères : le parcours produit trop (une boucle, ou de très longues valeurs)` });
    }
    const etape: EtapeSimulee = { ...(entree ? { reponse: entree } : {}), effets, attente: null };
    etapes.push(etape);
    entree = undefined;
    reprise = false;
    sansReouverture = null;
    const transfert = apresTransfert;
    apresTransfert = false;
    // Fenêtre close à la reprise : ce qui pouvait partir est parti, le parcours est clos et passe à l'équipe.
    if (horsFenetre) return finir({ etat: 'equipe', raison: 'la fenêtre de 24 h était close à la reprise' });
    const rest = r.rest;
    /**
     * 🔴 La suite de la sortie `humain` d'un agent (relecture de la 7g-9) : ses envois partent, puis l'escalade de l'agent
     * passe le fil à l'équipe (« À traiter »), aussi en mode agent de Meta depuis que la fin ne le lui rend plus avant
     * elle (`advance`). Le parcours ne va pas plus loin : une réponse du contact revient à l'équipe, et une Attente se
     * réveille sur un fil qui n'est plus au parcours (`reprendre` le clôt).
     */
    if (transfert && (rest.status === 'done' || rest.status === 'waiting' || rest.status === 'sleeping')) {
      return finir({ etat: 'equipe', raison: RAISON_ESCALADE });
    }
    if (rest.status === 'done') return finir({ etat: 'termine' });
    if (rest.status === 'inbox') return finir({ etat: 'equipe' });
    if (rest.status === 'agent_turn') {
      if (!agent) return finir({ etat: 'non_simule', raison: 'un bloc absent du graphe' });
      // L'agent tient la conversation : sans réponse fictive qui dise sa sortie, la simulation s'arrête là, comme avant.
      const sorties = sortiesDeLAgent(agent);
      etape.attente = { reponse: { bloc: codeDu(agent), type: 'agent', choix: [], sorties_agent: sorties, echeance_minutes: null } };
      const reponse = reponses[lues];
      if (reponse === undefined) return finir({ etat: 'agent_ia' });
      lues += 1;
      const a = aiguillerAgent(graphe, agent, sorties, reponse);
      const recue = { recue: reponse, sortie: a.sortie };
      if ('fin' in a) {
        if (a.fin.etat !== 'reponse_impossible') etapes.push({ reponse: recue, effets: [], attente: null });
        return finir(a.fin);
      }
      entree = recue;
      courant = a.suite;
      const code = a.sortie.startsWith('sortie:') ? a.sortie.slice('sortie:'.length) : '';
      apresTransfert = code === SORTIE_HUMAIN;
      // Son délai (« pas de réponse ») est une reprise, d'une durée réglée sur sa fiche, que la simulation ne connaît pas.
      // Une règle d'arrêt, `humain` ou `sans_source` suivent une conversation avec le contact, qui a donc écrit : la fenêtre
      // repart. Une panne ou un plafond peuvent tomber avant tout échange : elle ne repart pas, et rien ne la vérifie.
      if ('sans_reponse' in reponse) reprise = true;
      else if (SORTIES_SANS_ECHANGE.includes(code)) sansReouverture = `la sortie « ${code} » de l’agent ne la rouvre pas`;
      else ecoule = 0;
      continue;
    }
    if (rest.status === 'vers_mba') return finir({ etat: 'agent_de_meta' });
    if (rest.status === 'aller_a') return finir({ etat: 'autre_scenario', code: rest.cible });
    if (rest.status === 'rcs_send') return finir({ etat: 'non_simule', raison: 'un message RCS : sa suite dépend de la joignabilité du numéro' });
    if (rest.status === 'sleeping') {
      etape.attente = { sommeil_minutes: enMinutes(rest.resumeInMs) };
      // Au réveil, l'exécuteur repart du bloc d'après l'Attente (`reprendre`, hors échéance).
      const suite = nextNode(graphe, rest.nodeId);
      if (suite === null) return finir({ etat: 'termine' });
      ecoule += rest.resumeInMs;
      horloge += rest.resumeInMs;
      reprise = true;
      courant = suite;
      continue;
    }
    // En attente d'une réponse sur `rest.nodeId`.
    const bloc = parId.get(rest.nodeId);
    if (!bloc) return finir({ etat: 'non_simule', raison: 'un bloc absent du graphe' });
    // Un bloc qui attend sans avoir rien envoyé (un message sans texte, un template sans nom : un brouillon en cours) :
    // le contact n'a vu aucun choix, seule une réponse écrite peut arriver.
    const envoye = parti.some((s) => s.nodeId === rest.nodeId);
    const choix = envoye ? choixDu(bloc) : [];
    const liens = envoye ? liensDu(bloc) : [];
    const fichiers = bloc.type === 'question' ? reglagesQuestion(bloc).genres : null;
    etape.attente = {
      reponse: {
        bloc: typeof bloc.data.code === 'string' && bloc.data.code !== '' ? bloc.data.code : bloc.id, type: bloc.type,
        choix: choix.map((c) => c.texte), ...(liens.length > 0 ? { liens: liens.map((l) => l.texte) } : {}),
        ...(fichiers ? { fichiers } : {}), echeance_minutes: rest.timeoutInMs ? enMinutes(rest.timeoutInMs) : null,
      },
    };
    const reponse = reponses[lues];
    if (reponse === undefined) return finir({ etat: 'attend_une_reponse' });
    lues += 1;
    if (!envoye && ('choix' in reponse || 'clic' in reponse || 'formulaire_rempli' in reponse)) {
      return finir({ etat: 'reponse_impossible', raison: 'ce bloc n’a rien envoyé (son texte, son modèle ou son formulaire manque, ou Meta l’a refusé hors de la fenêtre de 24 h) : le contact n’a rien pu choisir, renvoyer ni cliquer' });
    }
    const a = aiguiller(graphe, bloc, choix, liens, reponse, ctx);
    const recue = { recue: reponse, sortie: a.sortie, ...(a.champ_range ? { champ_range: a.champ_range } : {}) };
    if ('fin' in a) {
      // La réponse a été lue (et rangée) même quand rien ne la suit : l'étape la montre. Une réponse impossible, non.
      if (a.fin.etat !== 'reponse_impossible') etapes.push({ reponse: recue, effets: [], attente: null });
      return finir(a.fin);
    }
    entree = recue;
    courant = a.suite;
    // Une réponse du contact rouvre la fenêtre ; une échéance la fait courir de son délai ; un clic ne la touche pas.
    if ('sans_reponse' in reponse) {
      ecoule += rest.timeoutInMs ?? 0;
      horloge += rest.timeoutInMs ?? 0;
      reprise = true;
    } else if ('clic' in reponse) {
      sansReouverture = 'un clic ne la rouvre pas';
    } else {
      ecoule = 0;
    }
  }
  return finir({ etat: 'non_simule', raison: `plus de ${MARCHES_MAX} reprises : le parcours boucle` });
}

type Aiguillage =
  | { suite: string; sortie: string; champ_range?: { champ: string; valeur: string } }
  | { fin: FinSimulee; sortie: string; champ_range?: { champ: string; valeur: string } };

/** Ce qu'un bloc nomme dans la sortie : son code public, sinon son identifiant. */
const codeDu = (n: WorkflowNode): string => (typeof n.data.code === 'string' && n.data.code !== '' ? n.data.code : n.id);

/** Le nom d'un agent IA, recopié dans son bloc. */
const libelleAgent = (n: WorkflowNode): string => String(n.data.agentLabel ?? '').trim() || String(n.data.agentId ?? '');

/**
 * Les sorties d'un bloc agent IA, comme son panneau les dessine : ses règles d'arrêt recopiées (`sorties`), puis celles de
 * la plateforme (le délai « pas de réponse » se joue par `{ "sans_reponse": true }`).
 */
function sortiesDeLAgent(n: WorkflowNode): string[] {
  const regles = (Array.isArray(n.data.sorties) ? n.data.sorties as Array<{ code?: unknown }> : []).map((s) => String(s?.code ?? '').trim()).filter((c) => c !== '');
  return [...new Set([...regles, SORTIE_HUMAIN, SORTIE_SANS_SOURCE, SORTIE_PLAFOND, SORTIE_ECHEC])];
}

/**
 * La sortie que prend un agent IA, que la simulation ne joue jamais (7g-9), comme l'exécuteur la prend : son délai par la
 * sortie « pas de réponse » seule (`reprendre`), sinon le répondeur reprend ; une sortie nommée (`sortirDuBlocAgent`, puis
 * `advance`) par sa flèche, sinon la suite libre, sinon l'équipe : l'escalade de l'agent pour `humain`, un trou de montage
 * pour les autres. Ce que le contact écrit revient à l'agent, et ne fait pas avancer le parcours.
 */
function aiguillerAgent(graphe: WorkflowGraph, agent: WorkflowNode, sorties: readonly string[], reponse: ReponseSimulee): Aiguillage {
  if ('sans_reponse' in reponse) {
    const suite = nextNodeByHandle(graphe, agent.id, SORTIE_TIMEOUT);
    return suite ? { suite, sortie: SORTIE_TIMEOUT } : { fin: { etat: 'repondeur' }, sortie: SORTIE_TIMEOUT };
  }
  if (!('sortie_agent' in reponse)) {
    return {
      fin: { etat: 'reponse_impossible', raison: 'l’agent IA tient la conversation : ce que le contact écrit lui revient, et il n’est jamais joué en simulation. Dites par quelle sortie il la rend ({ "sortie_agent": … }), ou { "sans_reponse": true }' },
      sortie: '',
    };
  }
  const code = reponse.sortie_agent.trim();
  if (!sorties.includes(code)) {
    return { fin: { etat: 'reponse_impossible', raison: `« ${code} » n’est pas une sortie de cet agent (${sorties.map((s) => `« ${s} »`).join(', ')})` }, sortie: '' };
  }
  const poignee = `sortie:${code}`;
  const suite = nextNodeByHandle(graphe, agent.id, poignee) ?? nextNodeSansHandle(graphe, agent.id);
  if (suite) return { suite, sortie: poignee };
  const raison = code === SORTIE_HUMAIN ? RAISON_ESCALADE : `la sortie « ${code} » de l’agent ne mène nulle part : la conversation passe à l’équipe`;
  return { fin: { etat: 'equipe', raison }, sortie: poignee };
}

/**
 * La sortie que prend une réponse sur un bloc qui l'attend, comme l'exécuteur la prend. La réponse rangée par une
 * Question l'est AVANT l'aiguillage (`rangerLaReponse`), donc une Condition qui suit la voit.
 */
function aiguiller(
  graphe: WorkflowGraph, bloc: WorkflowNode, choix: Choix[], liens: ReadonlyArray<{ texte: string; rang: number }>,
  reponse: ReponseSimulee, ctx: EvalContext,
): Aiguillage {
  if ('sans_reponse' in reponse) {
    if (delaiSansReponseMs(bloc) <= 0) {
      return { fin: { etat: 'reponse_impossible', raison: 'ce bloc attend sans échéance : « pas de réponse » n’arrive jamais' }, sortie: SORTIE_TIMEOUT };
    }
    const suite = nextNodeByHandle(graphe, bloc.id, SORTIE_TIMEOUT);
    return suite ? { suite, sortie: SORTIE_TIMEOUT } : { fin: { etat: 'repondeur' }, sortie: SORTIE_TIMEOUT };
  }
  // Le formulaire renvoyé (`advance`, `formulaire`) : la sortie « Formulaire rempli », sinon « Toute autre réponse » ; rien
  // ne la suit : le répondeur reprend. Ses réponses ne sont pas simulées : les champs qu'il range gardent leur valeur.
  if ('formulaire_rempli' in reponse) {
    if (bloc.type !== 'flow') return { fin: { etat: 'reponse_impossible', raison: 'ce bloc n’a pas envoyé de formulaire' }, sortie: '' };
    const suite = nextNodeByHandle(graphe, bloc.id, SORTIE_FORMULAIRE_REMPLI) ?? nextNodeSansHandle(graphe, bloc.id);
    return suite ? { suite, sortie: SORTIE_FORMULAIRE_REMPLI } : { fin: { etat: 'repondeur' }, sortie: SORTIE_FORMULAIRE_REMPLI };
  }
  // Le clic sur un bouton lien (`lienTraceClique`) : la sortie « A cliqué sur le lien » de CE bouton, et elle seule. Non
  // reliée, le clic ne réveille rien : le parcours attend toujours, ce que la simulation dit plutôt que d'inventer.
  if ('clic' in reponse) {
    const l = liens.find((x) => norme(x.texte) === norme(reponse.clic));
    if (!l) {
      return {
        fin: {
          etat: 'reponse_impossible',
          raison: liens.length === 0 ? 'ce bloc n’a envoyé aucun bouton lien' : `« ${reponse.clic} » n’est pas un bouton lien de ce bloc (${liens.map((x) => `« ${x.texte} »`).join(', ')})`,
        },
        sortie: '',
      };
    }
    const suite = cibleDuClicLien(graphe, bloc.id, null, l.rang);
    if (!suite) {
      return { fin: { etat: 'reponse_impossible', raison: `la sortie « A cliqué sur le lien » de « ${l.texte} » n’est reliée à rien : le clic ne réveille rien, le parcours attend toujours une réponse écrite` }, sortie: '' };
    }
    return { suite, sortie: handleClicLien(null, l.rang) };
  }
  if ('sortie_agent' in reponse) return { fin: { etat: 'reponse_impossible', raison: 'ce bloc n’est pas un agent IA : « sortie_agent » ne s’y donne pas' }, sortie: '' };
  const question = bloc.type === 'question' ? reglagesQuestion(bloc) : null;
  if ('choix' in reponse) {
    const c = choix.find((x) => norme(x.texte) === norme(reponse.choix) || (x.complet !== undefined && norme(x.complet) === norme(reponse.choix)));
    if (!c) {
      const raison = choix.length === 0
        ? 'ce bloc ne propose aucun choix : la réponse se donne par écrit ({ "texte": … })'
        : `« ${reponse.choix} » n’est pas un choix de ce bloc (${choix.map((x) => `« ${x.texte} »`).join(', ')})`;
      return { fin: { etat: 'reponse_impossible', raison }, sortie: '' };
    }
    const range = question?.champ && question.rangerLigne && c.sortie.startsWith('row:') ? { champ: question.champ, valeur: c.texte } : undefined;
    if (range) ctx.fields[range.champ] = range.valeur;
    const suite = nextNodeByHandle(graphe, bloc.id, c.sortie) ?? nextNodeSansHandle(graphe, bloc.id);
    // Un choix proposé qui ne mène nulle part est un trou de montage : l'exécuteur passe la conversation à l'équipe.
    return suite ? { suite, sortie: c.sortie, ...(range ? { champ_range: range } : {}) } : { fin: { etat: 'equipe' }, sortie: c.sortie, ...(range ? { champ_range: range } : {}) };
  }
  if ('fichier' in reponse) {
    // Un fichier d'un genre attendu : la mention dans le champ, puis « Fichier reçu », et rien d'autre (`advance`, `rangerLaReponse`).
    if (question?.genres?.includes(reponse.fichier)) {
      const mention = question.champ ? { champ: question.champ, valeur: mentionDePiece(ctx.now, ctx.timeZone, reponse.fichier) } : undefined;
      if (mention) ctx.fields[mention.champ] = mention.valeur;
      const suite = nextNodeByHandle(graphe, bloc.id, SORTIE_FICHIER);
      const range = mention ? { champ_range: mention } : {};
      return suite ? { suite, sortie: SORTIE_FICHIER, ...range } : { fin: { etat: 'equipe' }, sortie: SORTIE_FICHIER, ...range };
    }
    // Tout autre fichier ne touche pas au champ et suit la sortie libre, comme une réponse écrite.
    const suite = nextNodeSansHandle(graphe, bloc.id);
    return suite ? { suite, sortie: 'libre' } : { fin: { etat: 'repondeur' }, sortie: 'libre' };
  }
  const texte = reponse.texte;
  ctx.derniereSaisie = texte;
  const range = question?.champ && texte.trim() !== '' ? { champ: question.champ, valeur: texte } : undefined;
  if (range) ctx.fields[range.champ] = range.valeur;
  const suite = nextNodeSansHandle(graphe, bloc.id);
  // Une réponse écrite que le scénario n'a pas prévue : l'exécuteur clôt le parcours et rend la main au répondeur.
  return suite ? { suite, sortie: 'libre', ...(range ? { champ_range: range } : {}) } : { fin: { etat: 'repondeur' }, sortie: 'libre', ...(range ? { champ_range: range } : {}) };
}
