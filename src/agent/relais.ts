import type { Queue } from '../queue/queue';
import type { EntreeDuContact } from '../inbox/fil';
import { TOUR_EN_COURS_MAX_S } from './session-store';
import { AGENT_TURN_QUEUE, type AgentTurnJob } from './turn-job';

/**
 * LE MESSAGE ARRIVÉ PENDANT UN TOUR (plan `docs/superpowers/plans/2026-12-28-un-tour-a-la-fois.md`).
 *
 * Un seul tour est en cours par conversation : `prendreLeTour` refuse celui d'un message arrivé pendant que l'agent
 * prépare sa réponse. 🔴 C'est le tour en cours qui le rattrape, tout de suite, en relisant à sa fin le dernier message du
 * contact (`runTurn`). S'il meurt avant (worker tué), un filet rejoue le tour refusé (`garder`). Ce module dit comment
 * lire ce message, et à qui le passer.
 */

/** Le dernier message reçu du contact, hors réactions (`PgInboxStore.dernierRecuDuClient`). */
export interface DernierRecu {
  id: string;
  /** L'identifiant chez Meta : le parcours qui naît de ce message l'inscrit comme reçu. `null` : inconnu. */
  metaId: string | null;
  texte: string | null;
  /** Son instant (ISO), comparable à celui des entrées de la mémoire (`EntreeDeMemoire.at`). */
  le: string;
}

export interface RelaisDuTour {
  dernierRecu(tenantId: string, waId: string): Promise<DernierRecu | null>;
  /** Le tour vient d'être refusé, un autre est en cours : le garder, au cas où cet autre mourrait. */
  garder(job: AgentTurnJob): Promise<void>;
  /** La session vit toujours : le tour suivant, tout de suite. */
  redemander(job: AgentTurnJob): Promise<void>;
  /** Le tour a clos la session : le message est traité comme s'il arrivait à l'instant. */
  confier(tenantId: string, waId: string, message: DernierRecu): Promise<void>;
}

export function creerRelaisDuTour(deps: {
  inbox: { dernierRecuDuClient(tenantId: string, waId: string): Promise<DernierRecu | null> };
  queue: Pick<Queue, 'enqueue'>;
  /** La remise « personne ne suit », avec ses gardes : un scénario qui attend ou l'équipe gardent la conversation. */
  remettre(tenantId: string, waId: string, contenu: string, entree: EntreeDuContact): Promise<void>;
  maintenant?: () => number;
}): RelaisDuTour {
  return {
    dernierRecu: (tenantId, waId) => deps.inbox.dernierRecuDuClient(tenantId, waId),
    // Quelques secondes après la borne, pour que la marque d'un tour mort l'ait passée. Pris au sondage suivant de la
    // file, donc jusqu'à une minute plus tard : c'est un filet, le chemin normal est `redemander`.
    garder: (job) => deps.queue.enqueue(AGENT_TURN_QUEUE, { ...job, filet: true } satisfies AgentTurnJob, {
      groupId: job.tenantId, startAfter: new Date((deps.maintenant ?? Date.now)() + (TOUR_EN_COURS_MAX_S + 5) * 1000),
    }),
    // 🔴 Jamais de `startAfter` : `agent-turn` est réveillée par notification, un job différé n'en émet pas, et il
    // attendrait le filet de sondage (60 s, `SONDAGE_FILET_NOTIFIE`).
    redemander: (job) => deps.queue.enqueue(AGENT_TURN_QUEUE, job, { groupId: job.tenantId }),
    confier: (tenantId, waId, message) =>
      deps.remettre(tenantId, waId, message.texte ?? '', { rouverte: false, messageDeclencheur: message.metaId }),
  };
}
