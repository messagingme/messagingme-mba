import type { WorkflowGraph, WorkflowNode } from './graph';
import { canonique } from '../campaign/confirmation';

/**
 * 🔴 LE LIEN D'ESSAI NE FAIT RIEN PARTIR VERS UN TIERS QUE LA VERSION PUBLIÉE NE FASSE DÉJÀ (relecture de la 7g-8).
 *
 * Un parcours `lien_de_test` joue le brouillon, figé à son départ ; et son mot de test circule (`get_scenario_test_link`,
 * une réponse dans une conversation ouverte) : chaque envoi du mot rejouerait l'e-mail ou l'appel d'un brouillon que
 * personne n'a publié, ni vu nommé sur la page de mise en ligne (une boîte du marchand qui écrit où l'on veut, un appel
 * qui part avec la clé de son système). Seul un bloc « Envoi de mail » ou « Appel API » présent À L'IDENTIQUE dans la
 * version publiée (même id, même type, mêmes données) joue donc dans un essai. Les autres sont vidés de ce qui les ferait
 * partir (sans boîte ni modèle, sans appel : le moteur les traverse comme un bloc à moitié réglé, `actionOf`) et nommés :
 * `retenus` les rend au lanceur, qui les écrit au journal, et le bloc garde dans `nonJoueEnEssai` la raison de son silence.
 * Le reste du brouillon (messages, questions, fonctions JS, qui ne sortent pas de l'espace) joue comme avant.
 */
export const RAISON_NON_JOUE = 'nommé, jamais joué par le lien d’essai : ce bloc n’est pas publié à l’identique';

/** Les blocs qui font partir quelque chose hors de WhatsApp, vers un tiers. */
const VERS_UN_TIERS: ReadonlySet<WorkflowNode['type']> = new Set<WorkflowNode['type']>(['email', 'http']);

export function sansTiersNonPublies(joue: WorkflowGraph, publie: WorkflowGraph): { graphe: WorkflowGraph; retenus: WorkflowNode[] } {
  const publies = new Map(publie.nodes.map((n) => [n.id, n]));
  const retenus: WorkflowNode[] = [];
  const nodes = joue.nodes.map((n) => {
    if (!VERS_UN_TIERS.has(n.type)) return n;
    const p = publies.get(n.id);
    if (p !== undefined && p.type === n.type && canonique(p.data) === canonique(n.data)) return n;
    retenus.push(n);
    const vide = n.type === 'email' ? { emailAccountId: '', templateId: '' } : { requestId: '' };
    return { ...n, data: { ...n.data, ...vide, nonJoueEnEssai: RAISON_NON_JOUE } };
  });
  return { graphe: retenus.length === 0 ? joue : { ...joue, nodes }, retenus };
}
