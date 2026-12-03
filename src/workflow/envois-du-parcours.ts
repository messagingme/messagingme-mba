import type { WorkflowGraph, WorkflowNode } from './graph';
import { actionOf } from './engine';
import { blocDuCode, cibleDuSaut } from '../../web/lib/partage/ouverture-scenario';
import { sousActions } from '../../web/lib/partage/actions-bloc';

/**
 * CE QUE LE PARCOURS D'UN SCÉNARIO PEUT FAIRE PARTIR VERS UN CONTACT, LU DANS SON GRAPHE PUBLIÉ (lot 1 du CSM virtuel, B10,
 * livraison 9c, décision de Julien du 2026-12-02) : la page du oui d'une campagne de scénario le dit, pour qu'un
 * administrateur sache ce qu'il déclenche pour N personnes. Pur : aucune lecture en base.
 *
 * Chaque bloc par la MÊME lecture que le moteur (`actionOf`, et les règles de `walk` pour l'agent IA et l'« Aller à ») : un
 * bloc à moitié réglé n'envoie rien, et ne se dit pas. TOUS les blocs du graphe, joignables ou non depuis l'entrée, dans son
 * ordre, chaque envoi une fois : la page dit tout ce qui PEUT partir, jamais moins (une marche qui se tromperait de chemin
 * tairait un envoi). 🔴 Seul en est retiré le bloc que la page nomme À PART (`exclu` : le modèle d'ouverture, quand l'ouverture
 * est WhatsApp et lisible) ; un autre bloc qui renverrait le même modèle y reste. Une ouverture RCS ou illisible n'exclut
 * rien (relecture de la 9c) : le modèle qui part à la place d'un message RCS non joignable se dit comme les autres.
 *
 * Hors de WhatsApp (un e-mail, un appel API), c'est `ceQuiPart` qui nomme, avec ses lectures en base ; une étiquette, un
 * champ, une condition, une attente, une fonction JS ou une extraction n'envoient rien. 🔴 JAMAIS UN SILENCE : un bloc
 * qu'elle ne sait pas décrire (un type que ce code ne connaît pas, écrit par une version plus récente et relu après un
 * retour arrière) se dit comme tel, et un « Aller à » vers un autre scénario aussi, ce qu'il y envoie n'étant pas lu ici.
 */
export type EnvoiDuParcours =
  | { quoi: 'modele'; nom: string; langue: string }
  | { quoi: 'message'; texte: string; visuel: boolean; lien: boolean; choix: number }
  | { quoi: 'question'; texte: string; choix: number }
  | { quoi: 'formulaire'; nom: string }
  | { quoi: 'rcs'; texte: string }
  | { quoi: 'agent_ia'; nom: string }
  /** « Assigner à un agent » : le parcours s'arrête, la conversation passe à l'équipe. */
  | { quoi: 'equipe' }
  /** « Envoyer au MBA » : l'agent de Meta prend le contact et répond aussitôt ; éteint, la conversation va à l'équipe. */
  | { quoi: 'agent_meta' }
  | { quoi: 'accord'; valeur: 'opted_in' | 'opted_out' }
  | { quoi: 'autre_scenario'; cible: string }
  | { quoi: 'inconnu'; type: string };

/**
 * La conversion du moteur, `String(x ?? '')` puis `trim` (relecture de la 9c) : un graphe écrit par l'API peut porter un nombre
 * ou une liste où l'éditeur écrit un texte, et le moteur les lit ainsi ; les lire autrement tairait ce qu'il fait partir.
 */
const texte = (v: unknown): string => String(v ?? '').trim();

/** Ce qu'un bloc fait partir, ou rien. `inconnu` : un type que ce code ne connaît pas. */
function envoiDuBloc(graph: WorkflowGraph, n: WorkflowNode): EnvoiDuParcours[] {
  switch (n.type) {
    case 'template': {
      const a = actionOf(n);
      return a?.kind === 'sendTemplate' ? [{ quoi: 'modele', nom: a.templateName, langue: a.language }] : [];
    }
    case 'quick_message': {
      const a = actionOf(n);
      return a?.kind === 'sendQuickMessage'
        ? [{ quoi: 'message', texte: a.body, visuel: a.mediaUrl !== undefined, lien: a.lien !== undefined, choix: a.buttons.filter((b) => b.text.trim() !== '').length }]
        : [];
    }
    case 'question': {
      const a = actionOf(n);
      // Les choix libellés, comme la ligne du bloc dans la console (`summarize`).
      return a?.kind === 'sendQuestion' ? [{ quoi: 'question', texte: a.body, choix: a.rows.filter((r) => r.title !== '').length }] : [];
    }
    case 'flow': {
      const a = actionOf(n);
      return a?.kind === 'sendFlow' ? [{ quoi: 'formulaire', nom: a.flowName || a.flowId }] : [];
    }
    case 'rcs_message': {
      // Le texte fait foi, comme pour l'ouverture (`scanOpening`) : sans lui, le bloc n'a rien à envoyer.
      const t = texte(n.data.text);
      return t === '' ? [] : [{ quoi: 'rcs', texte: t }];
    }
    case 'agent': {
      // Sans agent choisi, le bloc est un passe-plat (`walk`) : il n'écrit rien.
      if (texte(n.data.agentId) === '') return [];
      return [{ quoi: 'agent_ia', nom: texte(n.data.agentLabel) || texte(n.data.label) || 'sans nom' }];
    }
    case 'inbox': return [{ quoi: 'equipe' }];
    case 'vers_mba': return [{ quoi: 'agent_meta' }];
    case 'action': {
      // Ce qu'un bloc Action change de l'accord de la fiche (`set_optin`, `set_optout`) : le reste (étiquettes, champs)
      // n'envoie rien.
      const accords: EnvoiDuParcours[] = [];
      for (const sa of sousActions(n.data)) {
        // La lecture du moteur (`actionsDeLaSousAction`) : `String(sa.actionKind ?? '')`, sans `trim`.
        const kind = String(sa.actionKind ?? '');
        if (kind === 'set_optin') accords.push({ quoi: 'accord', valeur: 'opted_in' });
        if (kind === 'set_optout') accords.push({ quoi: 'accord', valeur: 'opted_out' });
      }
      return accords;
    }
    case 'aller_a': {
      // Dans ce scénario, le parcours continue sur un bloc que cette liste lit déjà ; ailleurs, ce qui part n'est pas lu ici.
      const code = cibleDuSaut(n);
      if (code === '' || blocDuCode(graph, code) !== null) return [];
      return [{ quoi: 'autre_scenario', cible: texte(n.data.cibleLibelle) || code }];
    }
    // Hors de WhatsApp : `ceQuiPart`. Rien qui parte vers le contact.
    case 'email':
    case 'http':
    case 'tag':
    case 'field':
    case 'condition':
    case 'wait':
    case 'js':
    case 'extraire':
    // Retirés du produit, traversés en passe-plat par le moteur.
    case 'mba_handoff':
    case 'mba_disable':
      return [];
    default: {
      // Un type qu'aucune branche ne connaît : compilé, il ne passerait pas (`never`) ; lu en base, il se dit.
      const type: never = n.type;
      return [{ quoi: 'inconnu', type: String(type) }];
    }
  }
}

/**
 * Ce que le parcours peut faire partir : chaque envoi une fois, dans l'ordre du graphe, hors du bloc `exclu`, celui que la
 * page nomme à part (le modèle d'ouverture d'une ouverture WhatsApp lisible), `null` pour n'en exclure aucun.
 */
export function envoisDuParcours(graph: WorkflowGraph, exclu: string | null): EnvoiDuParcours[] {
  const vus = new Set<string>();
  const sortie: EnvoiDuParcours[] = [];
  for (const n of graph.nodes) {
    if (n.id === exclu) continue;
    for (const e of envoiDuBloc(graph, n)) {
      const cle = JSON.stringify(e);
      if (vus.has(cle)) continue;
      vus.add(cle);
      sortie.push(e);
    }
  }
  return sortie;
}
