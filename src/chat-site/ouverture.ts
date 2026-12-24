import { actionOf, entryNode, etapeOffreUnChoix } from '../workflow/engine';
import type { WorkflowGraph } from '../workflow/graph';
import { contenuAvecReponses, contenuDeQuestion, type ContenuDuSite } from './contenu';

/**
 * Le premier message d'un scénario, quand le panneau peut le montrer AVANT que le visiteur n'ait rien dit : des boutons ou une
 * question, sans donnée d'une fiche qui n'existe pas encore ni fichier, dont l'adresse se signe pour un visiteur. Au premier
 * geste, le scénario part, écrit ce message dans le fil, et le geste en est la réponse (`src/chat-site/entrant.ts`).
 *
 * null : le panneau montre l'accueil du widget, et le scénario part au premier message, comme sur WhatsApp.
 */
export function ouvertureAffichable(graph: WorkflowGraph): ContenuDuSite | null {
  const id = entryNode(graph);
  const noeud = graph.nodes.find((n) => n.id === id);
  const a = noeud ? actionOf(noeud) : null;
  if (!etapeOffreUnChoix(a) || JSON.stringify(a).includes('{{')) return null;
  if (a?.kind === 'sendQuestion') return contenuDeQuestion(a.body, a.buttonLabel, a.rows);
  return a?.kind === 'sendQuickMessage' && !a.mediaUrl ? contenuAvecReponses(a.body, a.buttons) : null;
}
