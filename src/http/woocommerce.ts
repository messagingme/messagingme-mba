import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { makeJournal, type AuditSink } from '../audit/journal';
import { espaceVerifie } from './scope';
import { attesterWoo, couperWoo, demanderBranchement, etatWoo, type DepsGestionWoo, type IssueWoo } from '../woocommerce/gestion';

/**
 * TOOLS > INTÉGRATIONS > WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 5) : l'état, la demande de branchement, le
 * débranchement et l'attestation. Sous la garde admin (monté par le registre, classe `tenant`), l'espace lu par
 * `espaceVerifie`, chaque corps en Zod strict. Aucune réponse ne porte une clé ni un secret : `etatWoo` n'en lit aucun.
 */

export interface WooRouteDeps {
  gestion: DepsGestionWoo;
  audit: AuditSink;
}

const corpsDemande = z.object({ adresse: z.string().max(400) }).strict();
const corpsAttestation = z.object({ coche: z.boolean(), langue: z.enum(['fr', 'en']).optional() }).strict();

const CIBLE = { kind: 'integration', id: 'woocommerce' };

export function registerWoo(app: FastifyInstance, deps: WooRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const opts = { preHandler: garde };
  // La demande sonde la boutique du marchand : sous le plafond des routes coûteuses, comme le branchement Shopify.
  const optsLourds = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);
  const repondre = <T>(reply: { code(n: number): { send(b: unknown): unknown } }, r: IssueWoo<T>) =>
    (r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send({ error: r.message }));

  app.get('/tenants/:tenantId/integrations/woocommerce', opts, async (req, reply) => {
    return reply.code(200).send(await etatWoo(deps.gestion, espaceVerifie(req)));
  });

  app.post('/tenants/:tenantId/integrations/woocommerce', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsDemande.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'adresse : l’adresse de la boutique est requise.' });
    const r = await demanderBranchement(deps.gestion, tenant, { adresse: corps.data.adresse }, req.auth?.userId ?? null, 'console');
    if (r.ok) await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'branchement_demande' });
    return repondre(reply, r);
  });

  app.delete('/tenants/:tenantId/integrations/woocommerce', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const r = await couperWoo(deps.gestion, tenant);
    if (r.ok) await journal(tenant, req, 'integration.debranchee', CIBLE, { quoi: 'boutique_debranchee' });
    return repondre(reply, r);
  });

  app.post('/tenants/:tenantId/integrations/woocommerce/attestation', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsAttestation.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'coche : vrai pour attester, faux pour retirer l’attestation.' });
    const r = await attesterWoo(deps.gestion, tenant, { coche: corps.data.coche, langue: corps.data.langue ?? 'fr', origine: 'console' }, req.auth?.userId ?? null);
    if (r.ok) await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'attestation', coche: corps.data.coche });
    return repondre(reply, r);
  });
}
