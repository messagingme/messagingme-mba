import Fastify, { type FastifyRequest } from 'fastify';
import type { SourceOffres } from '../../src/offres/offre.pg';
import { modulesDeRoutes } from '../../src/server';
import { GardeUsageMemoire } from './usage';
import { gardesOuvertes } from '../gardes';

/** Un bouchon qui répond à tout : les modules se montent sans leurs vraies dépendances, seules leurs étapes de route jouent. */
export const bouchon = (): unknown => new Proxy(function () {} as never, {
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
  apply: () => bouchon(),
});
const toutBouchonne = new Proxy({}, { get: (_c, p) => (typeof p === 'symbol' ? undefined : bouchon()) }) as never;
const session = async (req: FastifyRequest): Promise<void> => { (req as { auth?: unknown }).auth = { tenantId: 't1', userId: 'u1', role: 'admin' }; };

/**
 * Chaque route de chaque module d'espace du VRAI registre, appelée une fois, et celles qu'une étape de route refuse en 409
 * avec ce `code` : la preuve qu'une règle d'achat tient par les routes réellement montées, pas par une liste recopiée.
 */
export async function releverLesRefus(offres: SourceOffres, code: string): Promise<{ routes: string[]; refusees: string[]; phrases: string[] }> {
  const routes: string[] = [];
  const refusees: string[] = [];
  const phrases = new Set<string>();
  for (const m of modulesDeRoutes(toutBouchonne, new GardeUsageMemoire(120, 0, () => Date.now(), 0))) {
    if (m.acces !== 'tenant') continue;
    const app = Fastify({ logger: false });
    const duModule: Array<{ methode: string; chemin: string }> = [];
    app.addHook('onRoute', (r) => { for (const methode of [r.method].flat()) if (methode !== 'HEAD' && r.path.includes(':tenantId')) duModule.push({ methode, chemin: r.path }); });
    m.monte(app, { ...gardesOuvertes, auth: session, admin: session, encadrement: session, adminOuLien: session, offres });
    await app.ready();
    for (const r of duModule) {
      const cle = `${m.nom} ${r.methode} ${r.chemin.replace('/tenants/:tenantId', '')}`;
      routes.push(cle);
      const res = await app.inject({
        method: r.methode as never, url: r.chemin.replace(':tenantId', 't1').replace(/:[A-Za-z_]+/g, 'x').replace('*', 'x'),
        ...(r.methode === 'GET' || r.methode === 'DELETE' ? {} : { payload: {} }),
      });
      const corps = res.headers['content-type']?.toString().includes('json') ? res.json<{ code?: string; error?: string } | null>() : null;
      if (res.statusCode === 409 && corps?.code === code) { refusees.push(cle); phrases.add(corps.error!); }
    }
    await app.close();
  }
  return { routes, refusees, phrases: [...phrases] };
}
