import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Guard } from '../auth/middleware';
import { corpsDuRefus } from '../lib/issue';
import type { PublicationMba } from '../mba/orchestration-publication';
import { GESTES_MAX, schemaGeste } from '../mba/publication';
import { espaceVerifie } from './scope';

/**
 * Le corps de « Envoyer à Meta » (lot 7 du CSM, livraison 7.5) : le plan que la console a montré et fait confirmer, que
 * la publication ne dépassera pas. Absent, celui d'une console d'avant : le plan recalculé part, comme avant.
 */
export const corpsPublicationMba = z.strictObject({ attendu: z.array(schemaGeste).max(GESTES_MAX).optional() });

/** La route ne reçoit que la façade métier ; le verrou, le plan et le contexte restent derrière elle. */
export function registerMbaPublication(app: FastifyInstance, publication: PublicationMba, garde: Guard): void {
  const opts = { preHandler: garde };
  const base = '/tenants/:tenantId/mba-publication';

  app.get(base, opts, async (req, reply) => {
    const resultat = await publication.apercevoir(espaceVerifie(req));
    return resultat.ok
      ? reply.code(200).send(resultat.valeur)
      : reply.code(resultat.statut).send(corpsDuRefus(resultat));
  });

  app.post(base, opts, async (req, reply) => {
    const corps = corpsPublicationMba.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'corps invalide : « attendu » porte les gestes que la console a montrés' });
    const resultat = await publication.publier(espaceVerifie(req), req.auth?.userId ?? null, {
      attendu: corps.data.attendu ?? null,
      avantChaqueGeste: null,
    });
    return resultat.ok
      ? reply.code(200).send(resultat.valeur)
      : reply.code(resultat.statut).send(corpsDuRefus(resultat));
  });
}
