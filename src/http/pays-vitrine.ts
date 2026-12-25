import type { FastifyInstance } from 'fastify';
import type { PaysDesClients, PgPaysDesClients } from '../account/pays-des-clients.pg';
import { cacheCourt } from '../lib/cache-court';

export type PaysVitrineDeps = Pick<PgPaysDesClients, 'lire'>;

/** Le globe de la vitrine se relit toutes les minutes : la base n'a pas à répondre plus souvent. */
const FRAICHEUR_MS = 60_000;

/**
 * `GET /vitrine/pays` : les pays allumés sur le globe de la vitrine (`site/globe/globe.js`), classe `anonyme`.
 *
 * Une seule clé de cache, quoi que porte l'adresse : un visiteur ne fait lire la base qu'une fois par minute et par
 * copie. `access-control-allow-origin: *` sur CETTE route seule, comme `GET /openapi.json` : ni cookie, ni jeton, ni
 * donnée d'un client.
 */
export function registerPaysVitrine(app: FastifyInstance, deps: PaysVitrineDeps): void {
  const cache = cacheCourt<PaysDesClients>(FRAICHEUR_MS);
  app.get('/vitrine/pays', async (_req, reply) => {
    const vus = await cache.lire('pays', () => deps.lire());
    return reply.header('access-control-allow-origin', '*').header('cache-control', 'public, max-age=60').send(vus);
  });
}
