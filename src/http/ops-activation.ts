import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import { COHORTE_PAR_DEFAUT, COHORTES_JOURS, estCohorteJours, type CohorteJours, type VueActivation } from '../../web/lib/partage/activation';

/**
 * L'ONGLET « ACTIVATION » DE `/ops` (lot 0 du CSM virtuel) : où les espaces s'arrêtent dans la mise en service, et
 * l'état de leur essai Pro. Lecture seule, sous la garde d'exploitation nominative, dans un module à part : sans son
 * lecteur, la route n'est pas montée et l'écran dit qu'elle n'existe pas encore (404).
 */
export interface OpsActivationDeps {
  lecteur: { lire(jours: CohorteJours): Promise<VueActivation> };
}

const Requete = z.object({
  jours: z.string().optional().transform((v, ctx) => {
    if (v === undefined) return COHORTE_PAR_DEFAUT;
    const n = Number(v);
    if (!estCohorteJours(n)) {
      ctx.addIssue({ code: 'custom', message: `jours : ${COHORTES_JOURS.join(', ')}` });
      return z.NEVER;
    }
    return n;
  }),
});

export function registerOpsActivation(app: FastifyInstance, deps: OpsActivationDeps, garde: PreHandler): void {
  app.get('/ops/activation', { preHandler: garde }, async (req, reply) => {
    const requete = Requete.safeParse(req.query ?? {});
    if (!requete.success) {
      return reply.code(400).send({ error: `paramètre invalide (jours : ${COHORTES_JOURS.join(', ')})` });
    }
    try {
      return reply.code(200).send(await deps.lecteur.lire(requete.data.jours));
    } catch (err) {
      // Le délai de la lecture (20 s) ou une base qui ne répond pas : l'écran le dit, sans détail de la requête.
      journaliser('error', 'ops_activation_illisible', { err: messageDe(err) });
      return reply.code(503).send({ error: 'activation illisible pour le moment' });
    }
  });
}
