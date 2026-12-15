import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import {
  JOURS_PARCOURS, estJoursParcours, type EspaceParcours, type EtapeParcours, type JoursParcours,
} from '../../web/lib/partage/parcours-connexion';

/**
 * L'ONGLET « CONNEXIONS » DE `/ops` (lot 2 du plan `docs/superpowers/plans/2026-12-15-parcours-connexion-disseque.md`) :
 * les espaces qui ont commencé à connecter leur numéro, et la frise de l'un d'eux, étape par étape, avec par où chacune
 * est passée. Lecture seule, sous la garde d'exploitation nominative, dans un module à part, comme l'activation : sans
 * son lecteur, la route n'est pas montée et l'écran dit qu'elle n'existe pas encore (404).
 */
export interface OpsParcoursDeps {
  lecteur: {
    espaces(jours: JoursParcours): Promise<{ espaces: EspaceParcours[]; tronquee: boolean }>;
    frise(tenantId: string): Promise<{ etapes: EtapeParcours[]; tronquee: boolean }>;
  };
}

const Requete = z.object({
  jours: z.string().optional().transform((v, ctx) => {
    if (v === undefined) return 7 as JoursParcours;
    const n = Number(v);
    if (!estJoursParcours(n)) {
      ctx.addIssue({ code: 'custom', message: `jours : ${JOURS_PARCOURS.join(', ')}` });
      return z.NEVER;
    }
    return n;
  }),
});

const Espace = z.object({ tenantId: z.string().uuid() });

export function registerOpsParcours(app: FastifyInstance, deps: OpsParcoursDeps, garde: PreHandler): void {
  app.get('/ops/parcours-connexion', { preHandler: garde }, async (req, reply) => {
    const requete = Requete.safeParse(req.query ?? {});
    if (!requete.success) return reply.code(400).send({ error: `paramètre invalide (jours : ${JOURS_PARCOURS.join(', ')})` });
    try {
      return reply.code(200).send(await deps.lecteur.espaces(requete.data.jours));
    } catch (err) {
      journaliser('error', 'ops_parcours_illisible', { err: messageDe(err) });
      return reply.code(503).send({ error: 'parcours illisibles pour le moment' });
    }
  });

  // `session-ops` porte délibérément des `:tenantId` : l'exploitation est cross-espace.
  app.get('/ops/parcours-connexion/:tenantId', { preHandler: garde }, async (req, reply) => {
    const p = Espace.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: 'identifiant d’espace invalide' });
    try {
      return reply.code(200).send(await deps.lecteur.frise(p.data.tenantId));
    } catch (err) {
      journaliser('error', 'ops_frise_illisible', { tenantId: p.data.tenantId, err: messageDe(err) });
      return reply.code(503).send({ error: 'parcours illisible pour le moment' });
    }
  });
}
