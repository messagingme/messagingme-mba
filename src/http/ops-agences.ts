import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PgAgencesStore } from '../agences/store.pg';
import { makeTraceOps, type AuditSink } from '../audit/journal';
import { auteurOps, type PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { MIN_NOTE } from './ops';
import { estUuid } from './scope';

/**
 * LES AGENCES, DANS `/ops` (0367) : les lire toutes avec leurs espaces, en ouvrir une sur un espace existant, la régler, la
 * suspendre (tous ses espaces passent en Free) et la reprendre (chacun retrouve sa formule). Même autorité, même note
 * obligatoire et même ligne de journal signée que l'offre d'un espace (`src/http/ops-offre.ts`).
 */
export interface OpsAgencesDeps {
  agences: Pick<PgAgencesStore, 'toutes' | 'marchands' | 'regler'>;
  /** Le cache de l'offre de CETTE copie : la suspension y vaut tout de suite, en moins de 30 s ailleurs. */
  invaliderOffre(tenantId: string): void;
  audit: AuditSink;
}

/** Tout est requis : un réglage oublié ne doit ni remettre un plafond, ni reprendre une agence suspendue. */
const corpsSchema = z.object({
  nom: z.string().trim().min(1).max(100),
  plafondFree: z.number().int().min(0).max(100_000),
  suspendue: z.boolean(),
  note: z.string().trim().min(MIN_NOTE).max(1000),
}).strict();

export function registerOpsAgences(app: FastifyInstance, deps: OpsAgencesDeps, garde: PreHandler): void {
  const opts = { preHandler: garde };
  const tracer = makeTraceOps(deps.audit);

  app.get('/ops/agences', opts, async (_req, reply) => {
    const agences = await deps.agences.toutes();
    const marchands = await deps.agences.marchands(agences.map((a) => a.id));
    return reply.code(200).send({ agences: agences.map((a) => ({ ...a, clients: marchands.get(a.id) ?? [] })) });
  });

  app.put('/ops/agences/:tenantId', opts, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    if (!estUuid(tenantId)) return reply.code(404).send({ error: 'espace inconnu' });
    const lu = corpsSchema.safeParse(req.body);
    if (!lu.success) {
      return reply.code(400).send({ error: `nom (1 à 100 caractères), plafondFree (entier positif ou nul), suspendue (true ou false) et note (${MIN_NOTE} caractères au moins) requis` });
    }
    const { nom, plafondFree, suspendue, note } = lu.data;
    const r = await deps.agences.regler(tenantId, { nom, plafondFree, suspendue });
    if (r === 'inconnu') return reply.code(404).send({ error: 'espace inconnu' });
    if (r === 'marchand') return reply.code(409).send({ error: 'cet espace est celui d’un marchand : il ne peut pas devenir une agence', code: 'espace_marchand' });
    // La formule de tous ses espaces dépend de la suspension, et le leur nomme l'agence.
    const clients = (await deps.agences.marchands([r.apres.id])).get(r.apres.id) ?? [];
    for (const espace of [tenantId, ...clients.map((c) => c.id)]) deps.invaliderOffre(espace);
    const par = auteurOps(req);
    journaliser('warn', 'ops_agence', { tenantId, avant: r.avant, apres: r.apres, par, note, at: new Date().toISOString() });
    await tracer(tenantId, par, 'ops.agence_reglee', {
      ouverte: r.avant === null, plafondFree, suspendue, plafondFreeAvant: r.avant?.plafondFree ?? null, suspendueAvant: r.avant !== null && r.avant.suspendueLe !== null,
    });
    return reply.code(200).send({
      ...r.apres, clients,
      avertissement: r.abonnementVivant ? 'Cet espace a un abonnement payé encore vivant chez Stripe : résiliez-le, sa formule vient maintenant de l’agence.' : null,
    });
  });
}
