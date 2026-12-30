import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { PHRASE_DU_REFUS } from '../../web/lib/partage/comptes';
import { makeTraceOps, type AuditSink } from '../audit/journal';
import { auteurOps, type PreHandler } from '../auth/middleware';
import type { PgGestionDesComptes } from '../comptes/gestion.pg';
import { journaliser } from '../lib/journal';
import { MIN_NOTE } from './ops';
import { estUuid } from './scope';

/**
 * LES COMPTES À PLUSIEURS NUMÉROS, DANS `/ops` (spec du 2026-12-29, lot 2, livraison C) : les lire, voir ce que deviendrait
 * un compte avant de réunir deux espaces, rattacher, détacher. Même autorité, même note obligatoire et même ligne de journal
 * signée que les agences (`src/http/ops-agences.ts`). L'aperçu d'un geste refusé répond 200 avec sa phrase : c'est une
 * lecture, et le refus est ce que l'exploitant vient chercher. Le geste, lui, répond 409 avec le même code.
 */
export interface OpsComptesDeps {
  comptes: Pick<PgGestionDesComptes, 'tous' | 'apercu' | 'rattacher' | 'detacher'>;
  /** Le cache de l'offre de CETTE copie : la formule du compte y vaut tout de suite, en moins de 30 s ailleurs. */
  invaliderOffre(tenantId: string): void;
  audit: AuditSink;
}

const corpsNote = z.object({ note: z.string().trim().min(MIN_NOTE).max(1000) }).strict();
const INCONNU = { error: PHRASE_DU_REFUS.inconnu };

export function registerOpsComptes(app: FastifyInstance, deps: OpsComptesDeps, garde: PreHandler): void {
  const opts = { preHandler: garde };
  const tracer = makeTraceOps(deps.audit);
  const NOTE_REQUISE = { error: `note (${MIN_NOTE} caractères au moins) requise` };

  app.get('/ops/comptes', opts, async (_req, reply) => reply.code(200).send({ comptes: await deps.comptes.tous() }));

  app.get('/ops/comptes/:tenantId/rattachement', opts, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    const { espace } = req.query as { espace?: unknown };
    if (!estUuid(tenantId) || typeof espace !== 'string' || !estUuid(espace)) return reply.code(404).send(INCONNU);
    const r = await deps.comptes.apercu(tenantId, espace);
    if (r.refus === 'inconnu') return reply.code(404).send(INCONNU);
    return reply.code(200).send(r.refus === null ? r : { refus: r.refus, message: PHRASE_DU_REFUS[r.refus] });
  });

  /** Les deux espaces du geste, sa note, son auteur : la même entrée pour rattacher et pour détacher. */
  const geste = (req: { params: unknown; body: unknown }): { tenantId: string; espaceId: string; note: string } | 404 | 400 => {
    const { tenantId, espaceId } = req.params as { tenantId: string; espaceId: string };
    if (!estUuid(tenantId) || !estUuid(espaceId)) return 404;
    const lu = corpsNote.safeParse(req.body);
    return lu.success ? { tenantId, espaceId, note: lu.data.note } : 400;
  };

  app.put('/ops/comptes/:tenantId/espaces/:espaceId', opts, async (req, reply) => {
    const g = geste(req);
    if (g === 404) return reply.code(404).send(INCONNU);
    if (g === 400) return reply.code(400).send(NOTE_REQUISE);
    const r = await deps.comptes.rattacher(g.tenantId, g.espaceId);
    if (r.refus === 'inconnu') return reply.code(404).send(INCONNU);
    if (r.refus !== null) return reply.code(409).send({ error: PHRASE_DU_REFUS[r.refus], code: r.refus });
    // L'espace rattaché prend la formule du compte, et le compte un numéro de plus.
    for (const espace of [g.tenantId, g.espaceId]) deps.invaliderOffre(espace);
    const par = auteurOps(req);
    journaliser('warn', 'ops_compte', { tenantId: g.tenantId, espace: g.espaceId, geste: 'rattache', par, note: g.note, at: new Date().toISOString() });
    await tracer(g.tenantId, par, 'ops.compte_rattache', { espace: g.espaceId, numeros: r.apercu.numeros.apres, geles: r.apercu.numeros.geles });
    await tracer(g.espaceId, par, 'ops.compte_rattache', { premierNumero: g.tenantId });
    return reply.code(200).send({ apercu: r.apercu });
  });

  app.delete('/ops/comptes/:tenantId/espaces/:espaceId', opts, async (req, reply) => {
    const g = geste(req);
    if (g === 404) return reply.code(404).send(INCONNU);
    if (g === 400) return reply.code(400).send(NOTE_REQUISE);
    const r = await deps.comptes.detacher(g.tenantId, g.espaceId);
    if (r.refus === 'inconnu') return reply.code(404).send(INCONNU);
    if (r.refus !== null) return reply.code(409).send({ error: PHRASE_DU_REFUS[r.refus], code: r.refus });
    for (const espace of [g.tenantId, g.espaceId]) deps.invaliderOffre(espace);
    const par = auteurOps(req);
    journaliser('warn', 'ops_compte', { tenantId: g.tenantId, espace: g.espaceId, geste: 'detache', par, note: g.note, at: new Date().toISOString() });
    await tracer(g.tenantId, par, 'ops.compte_detache', { espace: g.espaceId });
    await tracer(g.espaceId, par, 'ops.compte_detache', { premierNumero: g.tenantId });
    return reply.code(200).send({ ok: true });
  });
}
