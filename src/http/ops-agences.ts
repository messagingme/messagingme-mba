import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PgMarquesStore } from '../agences/marque.pg';
import type { PgAgencesStore } from '../agences/store.pg';
import { makeTraceOps, type AuditSink } from '../audit/journal';
import { auteurOps, type PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { MIN_NOTE } from './ops';
import { estUuid } from './scope';

/**
 * LES AGENCES, DANS `/ops` (0367) : les lire toutes avec leurs espaces, en ouvrir une sur un espace existant, la régler, la
 * suspendre (tous ses espaces passent en Free) et la reprendre (chacun retrouve sa formule). Même autorité, même note
 * obligatoire et même ligne de journal signée que l'offre d'un espace (`src/http/ops-offre.ts`). Leur marque (0377), que
 * chaque agence publie seule, s'y lit et s'y retire ; pour empêcher une agence de la republier, on la suspend.
 */
export interface OpsAgencesDeps {
  agences: Pick<PgAgencesStore, 'toutes' | 'marchands' | 'regler'>;
  marques: Pick<PgMarquesStore, 'deAgences' | 'retirer'>;
  /** Le domaine des adresses d'agence (`DOMAINE_AGENCES`), `''` : aucun. */
  domaineAgences: string;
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

const corpsRetrait = z.object({ note: z.string().trim().min(MIN_NOTE).max(1000) }).strict();

export function registerOpsAgences(app: FastifyInstance, deps: OpsAgencesDeps, garde: PreHandler): void {
  const opts = { preHandler: garde };
  const tracer = makeTraceOps(deps.audit);

  app.get('/ops/agences', opts, async (_req, reply) => {
    const agences = await deps.agences.toutes();
    const ids = agences.map((a) => a.id);
    const [marchands, marques] = await Promise.all([deps.agences.marchands(ids), deps.marques.deAgences(ids)]);
    return reply.code(200).send({
      domaine: deps.domaineAgences || null,
      agences: agences.map((a) => ({ ...a, clients: marchands.get(a.id) ?? [], marque: marques.get(a.id) ?? null })),
    });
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
    if (r === 'compte') return reply.code(409).send({ error: 'cet espace fait partie d’un compte à plusieurs numéros : il ne peut pas devenir une agence', code: 'espace_en_compte' });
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
      avertissement: r.abonnementVivant ? 'Cet espace paie aussi sa propre formule : il la garde, à part de son agence.' : null,
    });
  });

  const SANS_AGENCE = { error: 'cet espace n’est pas celui d’une agence' };

  app.post('/ops/agences/:tenantId/marque/retrait', opts, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    if (!estUuid(tenantId)) return reply.code(404).send(SANS_AGENCE);
    const lu = corpsRetrait.safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: `note (${MIN_NOTE} caractères au moins) requise` });
    if (await deps.marques.retirer(tenantId) === 'inconnu') return reply.code(404).send(SANS_AGENCE);
    const par = auteurOps(req);
    journaliser('warn', 'ops_marque_retiree', { tenantId, par, note: lu.data.note, at: new Date().toISOString() });
    await tracer(tenantId, par, 'ops.marque_retiree', {});
    return reply.code(200).send({ ok: true });
  });
}
