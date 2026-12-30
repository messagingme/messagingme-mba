import type { FastifyInstance } from 'fastify';
import type { PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import { lireLesAppels, type LecteurDesAppelsDeps } from '../ops/appels';

/**
 * L'ONGLET « APPELS » DE `/ops` (demande de Julien du 2026-12-27) : par espace, les appels à l'API, au MCP et aux webhooks entrants d'aujourd'hui,
 * leur moyenne par jour, leur pic sur une heure, et les jours et les heures où l'espace a atteint son plafond
 * (`src/ops/appels.ts`). Lecture seule, sous la garde d'exploitation nominative, dans un module à part : sans son lecteur
 * des noms, la route n'est pas montée et l'écran dit qu'elle n'existe pas encore (404).
 */
export type OpsAppelsDeps = LecteurDesAppelsDeps;

export function registerOpsAppels(app: FastifyInstance, deps: OpsAppelsDeps, garde: PreHandler): void {
  app.get('/ops/appels', { preHandler: garde }, async (_req, reply) => {
    try {
      return reply.code(200).send(await lireLesAppels(deps));
    } catch (err) {
      // Le compteur muet, les noms illisibles : l'écran le dit. Jamais une liste vide, qui se lirait « personne n'appelle ».
      journaliser('error', 'ops_appels_illisibles', { err: messageDe(err) });
      return reply.code(503).send({ error: 'appels illisibles pour le moment' });
    }
  });
}
