import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { creerAgentSimple, terminerAgentSimple, type DepsAgentSimple } from '../agent/simple';
import { corpsDuRefus } from '../lib/issue';
import { makeJournal } from '../audit/journal';
import { espaceVerifie } from './scope';

export type AgentSimpleRouteDeps = DepsAgentSimple;

/**
 * Les deux routes du mode Simple de l'agent IA (plan `2026-12-21-agent-ia-mode-simple.md`) : créer au premier clic,
 * terminer à la fin du chat. Réservées aux administrateurs, comme les autres routes d'agent. La logique vit dans
 * `src/agent/simple.ts` ; la route ne fait que traduire l'issue en statut.
 */
export function registerAgentSimple(app: FastifyInstance, deps: AgentSimpleRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  const journal = makeJournal(deps.audit);

  app.post('/tenants/:tenantId/agents/simple', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await creerAgentSimple(deps, tenant, { userId: req.auth?.userId ?? null, origine: 'formulaire' }, req.body);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    // La même ligne de journal qu'une création par le formulaire.
    await journal(tenant, req, 'agent.cree', { kind: 'agent', id: r.valeur.agent.id }, { libelle: r.valeur.agent.label });
    return reply.code(201).send(r.valeur);
  });

  app.post('/tenants/:tenantId/agents/:agentId/simple/terminer', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { agentId } = req.params as { agentId: string };
    const r = await terminerAgentSimple(deps, tenant, agentId, req.body, { userId: req.auth?.userId ?? null, origine: 'formulaire' });
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send({ agent: r.valeur });
  });
}
