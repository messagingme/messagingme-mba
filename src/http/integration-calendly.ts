import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { makeJournal, type AuditSink } from '../audit/journal';
import { espaceVerifie } from './scope';
import {
  brancherCalendly, calendlyBranchable, debrancherCalendly, demanderRattrapageCalendly, type DepsBranchementCalendly, type IssueCalendly,
} from '../calendly/branchement';
import { FENETRE_RESUME_MS, type PgRelancesCalendlyStore } from '../calendly/relances.pg';
import { journaliser } from '../lib/journal';

/**
 * Tools > Intégrations > Calendly (tâche 3 du plan `2026-12-04-integration-calendly.md`) : brancher un compte par son
 * jeton personnel, relire l'historique, débrancher. Pro et au-delà par la fonction `console` (décision de Julien du
 * 2026-12-04, comme Klaviyo).
 * 🔴 Réservé aux admins, lecture comprise (monté sous `g.admin`) : un jeton Calendly ouvre l'agenda du client.
 * 🔴 Le jeton ne revient jamais, ni dans une réponse ni dans l'audit ; il est chiffré au câblage.
 * Chaque réponse porte aussi le résumé des relances des invités sans RDV (pilote Calendly du CSM, lot E), le même que
 * `get_calendly_state` : la carte le montre, et un geste ne le fait pas disparaître.
 */
export interface IntegrationCalendlyRouteDeps {
  branchement: DepsBranchementCalendly;
  /** L'instance sait-elle chiffrer un secret ? Sinon 503 et une phrase, plutôt qu'un 500. */
  chiffrementPret: boolean;
  audit: AuditSink;
  /** Les relances des invités sans RDV : le magasin ENTIER, ses méthodes lisent `this`. */
  relances: Pick<PgRelancesCalendlyStore, 'resume'>;
}

const corpsJeton = z.object({ jeton: z.string().trim().min(1).max(2000) }).strict();
const corpsRattrapage = z.object({ depuis: z.string().trim().min(10).max(40) }).strict();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** La cible du journal : l'outil se nomme (comme Klaviyo et Salesforce), jamais son jeton. */
const CIBLE = { kind: 'integration', id: 'calendly' };

export function registerIntegrationCalendly(
  app: FastifyInstance, deps: IntegrationCalendlyRouteDeps, garde: Guard, limiteCouteuse?: PreHandler,
): void {
  const opts = { preHandler: garde };
  // Brancher et relire appellent Calendly plusieurs fois : sous le plafond des routes coûteuses, comme Klaviyo.
  const optsLourds = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);
  const disponible = calendlyBranchable(deps.chiffrementPret, deps.branchement.baseApi);
  const maintenant = deps.branchement.maintenant ?? (() => new Date());
  /**
   * Le résumé se lit AU MIEUX (relecture du lot E) : une base lente ne fait tomber ni la carte (« état inconnu »), ni le
   * menu de l'écran Automation (qui lit cette route pour savoir si un compte est branché), ni un branchement réussi.
   * `null` se lit côté console « rien à montrer ».
   */
  const resumeAuMieux = (tenant: string) =>
    deps.relances.resume(tenant, new Date(maintenant().getTime() - FENETRE_RESUME_MS)).catch((err: unknown) => {
      journaliser('error', 'calendly_resume_relances_illisible', { tenantId: tenant, err });
      return null;
    });
  const vue = async (tenant: string, comptes: unknown) => ({ disponible, comptes, relances: await resumeAuMieux(tenant) });
  const repondre = async <T>(reply: { code(n: number): { send(b: unknown): unknown } }, tenant: string, r: IssueCalendly<T>) =>
    (r.ok ? reply.code(200).send(await vue(tenant, r.valeur)) : reply.code(r.statut).send({ error: r.message }));
  const compteDe = (params: unknown): string | null => {
    const id = (params as { compteId?: unknown } | null)?.compteId;
    return typeof id === 'string' && UUID.test(id) ? id : null;
  };

  app.get('/tenants/:tenantId/integrations/calendly', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send(await vue(tenant, await deps.branchement.magasin.branchementsDeLEspace(tenant)));
  });

  app.post('/tenants/:tenantId/integrations/calendly', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsJeton.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'jeton : un jeton personnel Calendly est requis.' });
    if (!deps.chiffrementPret) {
      return reply.code(503).send({ error: 'Le chiffrement des secrets n’est pas configuré sur cette instance : impossible d’enregistrer un jeton.' });
    }
    const r = await brancherCalendly(deps.branchement, tenant, corps.data.jeton, req.auth?.userId ?? null);
    if (r.ok) await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'compte_branche' });
    return repondre(reply, tenant, r);
  });

  app.post('/tenants/:tenantId/integrations/calendly/:compteId/rattrapage', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const compteId = compteDe(req.params);
    if (!compteId) return reply.code(404).send({ error: 'Ce compte Calendly n’est pas branché sur cet espace.' });
    const corps = corpsRattrapage.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: 'depuis : une date est requise.' });
    const r = await demanderRattrapageCalendly(deps.branchement, tenant, compteId, new Date(corps.data.depuis));
    if (r.ok) await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'historique_relu' });
    return repondre(reply, tenant, r);
  });

  app.delete('/tenants/:tenantId/integrations/calendly/:compteId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const compteId = compteDe(req.params);
    if (!compteId) return reply.code(404).send({ error: 'Ce compte Calendly n’est pas branché sur cet espace.' });
    const r = await debrancherCalendly(deps.branchement, tenant, compteId);
    if (r.ok) await journal(tenant, req, 'integration.debranchee', CIBLE, { quoi: 'compte_debranche' });
    return repondre(reply, tenant, r);
  });
}
