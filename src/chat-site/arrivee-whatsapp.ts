import { CAUSE_EQUIPE_DU_LIVE_CHAT } from '../inbox/store.pg';
import type { ControleDuFil } from '../inbox/fil';
import { journaliser } from '../lib/journal';
import { extractInbound, type InboundMessage } from '../webhooks/inbound';
import type { EntrantRattache, EspaceDuNumero } from '../webhooks/rattachement';
import { empreinteJeton } from '../webhooks/test-token';
import { grapheDuRun, type StartOutcome } from '../workflow/executor';
import type { WorkflowGraph } from '../workflow/graph';
import type { DemandeSuiteDuSite } from '../workflow/lancements';
import type { PgWorkflowRunStore } from '../workflow/run-store.pg';
import { lireCodeDeSuite } from './suite';
import type { PgSuites, SuiteReliee } from './suite.pg';

/**
 * LE VISITEUR DU SITE QUI ÉCRIT SUR WHATSAPP AVEC SON CODE (`suite.ts`), dans la réception de WhatsApp (`handleWebhookJob`), en deux
 * temps : sa conversation est réunie à son numéro AVANT toute étape, puis, son message écrit, la question que le scénario lui posait sur
 * le site est reposée ici, où rien de ce que le panneau montrait ne se voit.
 * Le reste est la vie ordinaire d'un message WhatsApp : un agent IA y répond dans la même session, un scénario endormi se tait jusqu'à son
 * réveil, et sans parcours, « Qui répond » décide. Seuls un widget et un mot-clé ne le prennent pas : il ne dit rien d'autre que son code.
 */
export interface DepsArriveeSurWhatsapp {
  suites: Pick<PgSuites, 'relier'>;
  fil: Pick<ControleDuFil, 'reprendreLaMain' | 'reprendrePourLApp'>;
  runs: Pick<PgWorkflowRunStore, 'byId' | 'closeOrdinairesByWaId'>;
  /** Le graphe publié, pour un parcours qui n'a pas figé le sien. */
  graphePublie(tenantId: string, workflowId: string): Promise<WorkflowGraph | null>;
  lancer(demande: DemandeSuiteDuSite): Promise<StartOutcome>;
}

/** Ce que chaque message porteur d'un code a relié, par `messageId`. */
export type SuitesReliees = ReadonlyMap<string, SuiteReliee>;

/**
 * Réunit chaque visiteur qui vient d'envoyer son code à son numéro. 🔴 Avant la porte d'un espace plein, qui refuserait un numéro neuf alors
 * que sa fiche existe, et avant la lecture de la liste de l'agent de Meta : l'équipe ou le scénario qui tenait la conversation sur le site la
 * garde, et cet agent ne répond pas par-dessus. Ne lève jamais : sans réunion, le message suit son cours et le code vaut encore.
 */
export async function relierLesSuites(recu: unknown, espaceDe: EspaceDuNumero, deps: DepsArriveeSurWhatsapp): Promise<SuitesReliees> {
  const reliees = new Map<string, SuiteReliee>();
  for (const m of extractInbound(recu)) {
    // Le filtre du chemin chaud : un message sans code ne lit rien. `wa.me` ne prépare qu'un texte.
    const code = m.type === 'text' ? lireCodeDeSuite(m.body) : null;
    if (code === null) continue;
    try {
      const tenantId = await espaceDe(m.phoneNumberId);
      if (tenantId === null) continue;
      const suite = await deps.suites.relier(tenantId, code, { waId: m.waId, messageId: m.messageId });
      if (suite === null) {
        journaliser('warn', 'suite_du_site_inconnue', { tenantId, messageId: m.messageId, code: empreinteJeton(code) });
        continue;
      }
      reliees.set(m.messageId, suite);
      journaliser('info', 'suite_du_site_reliee', { tenantId, waId: m.waId, messageId: m.messageId, runId: suite.runId, equipe: suite.equipe });
      if (suite.equipe) await deps.fil.reprendreLaMain(tenantId, m.waId, { cause: CAUSE_EQUIPE_DU_LIVE_CHAT });
      else if (suite.runId !== null) await deps.fil.reprendrePourLApp(tenantId, m.waId, { saufOperateur: true });
    } catch (err) {
      journaliser('error', 'suite_du_site_impossible', { messageId: m.messageId, code: empreinteJeton(code), err });
    }
  }
  return reliees;
}

/**
 * Repose la question de chaque parcours qui attendait une réponse sur le site ; rend les messages qui l'ont demandée, qui n'y répondent pas.
 * 🔴 Refusée (contact désabonné, numéro suspendu, bloc disparu), le parcours s'arrête et le message va à qui répond : jamais muet, et
 * jamais « Je continue ici… » rangé comme la réponse à la question.
 */
export async function reposerLesQuestions(entrants: readonly EntrantRattache[], reliees: SuitesReliees, deps: DepsArriveeSurWhatsapp): Promise<ReadonlySet<string>> {
  const pris = new Set<string>();
  for (const { message: m, tenantId } of entrants) {
    const suite = reliees.get(m.messageId);
    if (suite === undefined || tenantId === null || suite.equipe || suite.runId === null) continue;
    let refus: unknown;
    try {
      const issue = await reposer(tenantId, m, suite.runId, deps);
      if (issue === 'rien') continue;
      if (issue === true) { pris.add(m.messageId); continue; }
      refus = issue;
    } catch (err) {
      refus = err;
    }
    journaliser(refus instanceof Error ? 'error' : 'warn', 'suite_du_site_non_reposee', { tenantId, waId: m.waId, runId: suite.runId, err: refus });
    await deps.runs.closeOrdinairesByWaId(tenantId, m.waId);
  }
  return pris;
}

/** `true` : la question est posée sur WhatsApp, à l'instant ou par un premier passage ; `rien` : rien n'est à reposer ; sinon, la raison du refus. */
async function reposer(tenantId: string, m: InboundMessage, runId: string, deps: DepsArriveeSurWhatsapp): Promise<StartOutcome | 'rien'> {
  const run = await deps.runs.byId(tenantId, runId);
  if (run === null || run.status === 'sleeping') return 'rien';
  // Clos : le premier passage de ce message, que Meta redélivre, l'a déjà remplacé.
  if (run.status !== 'waiting') return true;
  const graphe = await grapheDuRun(run, () => deps.graphePublie(tenantId, run.workflowId));
  const bloc = graphe?.nodes.find((n) => n.id === run.currentNode);
  if (!graphe || !bloc) return 'le bloc qui attendait n’existe plus dans le scénario';
  if (bloc.type === 'agent') return 'rien';
  return deps.lancer({
    type: 'suite_du_site', tenantId, workflowId: run.workflowId, waId: m.waId, graphe, noeudId: bloc.id, messageDeclencheur: m.messageId,
    exigeAccordMarketing: run.exigeAccordMarketing, evenement: run.evenement,
  });
}
