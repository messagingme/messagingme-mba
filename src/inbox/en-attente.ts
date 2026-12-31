import type { ControleDuFil } from './fil';
import type { PgInboxStore, RefusEnAttente } from './store.pg';
import type { AuteurDuChangement } from './evenements';

/**
 * METTRE UNE CONVERSATION « EN ATTENTE » (0398, cadrage du 2026-12-31) : le geste complet, le seul point d'entrée de la
 * console et de Claude. L'équipe a répondu et attend le client ; quand il écrit, la conversation doit lui revenir, donc
 * aucun robot ne doit pouvoir répondre avant elle.
 *
 * 🔴 LA PRISE A LIEU MÊME SI NOTRE COLONNE DIT DÉJÀ « ÉQUIPE », comme la route « Reprendre la main » : un opérateur qui
 * répond dans un fil de l'agent de Meta prend la colonne sans retirer le contact de la liste de cet agent
 * (`prisEnEcrivant`), et un modèle envoyé pendant l'attente rend le fil à cet agent chez Meta. La réponse du client lui
 * arriverait. Un contact absent de la liste ne coûte qu'une lecture, et la colonne ne bouge pas.
 *
 * Meta d'abord, l'écriture ensuite : un refus de Meta ne pose rien. L'écriture revérifie le détenteur (`mettreEnAttente`),
 * et un scénario qui a repris le fil entre les deux se dit comme une prise refusée : c'en est une.
 *
 * `vuJusqua` : jusqu'où l'appelant a lu la conversation (le `curseur` ou le `lastMessageAt` de la liste, l'instant du
 * dernier message affiché). Le contact a écrit depuis : `client_a_ecrit`. 🔴 Jugé AVANT la prise, puis de nouveau dans
 * l'écriture : on ne prend pas un fil pour refuser ensuite, et un message peut arriver pendant l'appel à Meta.
 */
export interface DepsPoserEnAttente {
  conversations: Pick<PgInboxStore, 'avantMiseEnAttente' | 'mettreEnAttente'>;
  fil: Pick<ControleDuFil, 'reprendreLaMain'>;
}

/** `conversationId` est un uuid, vérifié par l'appelant : mal formé, il ferait lever la base. */
export async function poserEnAttente(
  deps: DepsPoserEnAttente, tenantId: string, conversationId: string, par: AuteurDuChangement, vuJusqua?: string,
): Promise<'fait' | 'inconnue' | 'prise_refusee' | RefusEnAttente> {
  const ctx = await deps.conversations.avantMiseEnAttente(tenantId, conversationId, vuJusqua);
  if (ctx === null) return 'inconnue';
  if (ctx.refus !== null) return ctx.refus;
  if ((await deps.fil.reprendreLaMain(tenantId, ctx.waId, par)) === 'refuse') return 'prise_refusee';
  const issue = await deps.conversations.mettreEnAttente(tenantId, conversationId, true, par, vuJusqua);
  return issue === 'pas_a_l_equipe' ? 'prise_refusee' : issue;
}
