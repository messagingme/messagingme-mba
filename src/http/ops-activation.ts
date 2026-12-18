import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import {
  CODE_FIL_RE, COHORTE_PAR_DEFAUT, COHORTES_JOURS, estCohorteJours, type CohorteJours, type VueActivation, type VueFil,
} from '../../web/lib/partage/activation';

/**
 * L'ONGLET « ACTIVATION » DE `/ops` (lot 0 du CSM virtuel) : où les espaces s'arrêtent dans la mise en service, et
 * l'état de leur essai Pro. Lecture seule, sous la garde d'exploitation nominative, dans un module à part : sans son
 * lecteur, la route n'est pas montée et l'écran dit qu'elle n'existe pas encore (404).
 */
export interface OpsActivationDeps {
  lecteur: {
    lire(jours: CohorteJours): Promise<VueActivation>;
    /** Le fil d'un espace (plan 2026-12-18) ; `null` : aucun espace ne porte ce code. */
    fil(code: string): Promise<VueFil | null>;
  };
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

  // Le fil d'un espace : ses actions et ses e-mails du produit, dans l'ordre (plan 2026-12-18-fil-d-un-espace-ops).
  app.get('/ops/activation/:code/fil', { preHandler: garde }, async (req, reply) => {
    const code = (req.params as { code?: unknown }).code;
    if (typeof code !== 'string' || !CODE_FIL_RE.test(code)) {
      return reply.code(400).send({ error: 'code d’espace invalide' });
    }
    try {
      const vue = await deps.lecteur.fil(code);
      if (!vue) return reply.code(404).send({ error: 'aucun espace ne porte ce code' });
      return reply.code(200).send(vue);
    } catch (err) {
      journaliser('error', 'ops_fil_illisible', { err: messageDe(err) });
      return reply.code(503).send({ error: 'fil illisible pour le moment' });
    }
  });
}
