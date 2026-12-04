import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { makeJournal, type AuditSink } from '../audit/journal';
import { espaceVerifie } from './scope';
import { MOTIF_ID_KLAVIYO } from '../klaviyo/bornes';
import {
  brancherKlaviyo, debrancherKlaviyo, lireKlaviyo, suivreSegmentsKlaviyo, synchroniserKlaviyo, type DepsSynchroKlaviyo,
  type IssueKlaviyo,
} from '../klaviyo/synchro';

/**
 * TOOLS > INTÉGRATIONS > KLAVIYO (lot B, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-b-segments.md`, tâche 5) : la
 * clé privée du marchand, l'attestation du consentement de ses profils, les segments suivis, « Synchroniser maintenant »,
 * le débranchement. La console (Pro et au-delà) les appelle ; l'outil de Claude (lot B2) passe par les mêmes fonctions.
 *
 * 🔴 RÉSERVÉ AUX ADMINS, LECTURE COMPRISE (monté sous `g.admin`) : brancher Klaviyo fait entrer des profils dans l'espace,
 * consentants sur la foi de l'attestation, c'est une décision de la marque.
 * 🔴 LA CLÉ NE REVIENT JAMAIS, ni dans une réponse ni dans le journal ; elle est essayée chez Klaviyo AVANT d'être gardée,
 * puis chiffrée (`chiffrer` du câblage).
 * 🔴 UN REFUS NE SORT JAMAIS EN 401 (la console viderait la session) ni, pour une panne de Klaviyo, en 5xx (Cloudflare en
 * remplacerait la phrase) : 400, 409, 422 ; seul le chiffrement absent de l'instance sort en 503 lisible.
 */
export interface KlaviyoRouteDeps {
  synchro: DepsSynchroKlaviyo;
  audit: AuditSink;
}

/** Le corps du branchement, lu comme une entrée externe. `.strict()` : une clé inconnue est une faute, pas un ajout. */
export const corpsCleKlaviyo = z.object({
  cle: z.string().min(1).max(300),
  attestation: z.boolean(),
  langue: z.enum(['fr', 'en']).default('fr'),
}).strict();

/** Le choix des segments : des identifiants Klaviyo ; au-delà de 20, la fonction refuse avec sa phrase. */
export const corpsSegmentsKlaviyo = z.object({
  suivis: z.array(z.string().regex(new RegExp(MOTIF_ID_KLAVIYO))).max(200),
}).strict();

const raisonCorps = (e: z.ZodError): string => {
  const i = e.issues[0];
  return `${i && i.path.length > 0 ? i.path.join('.') : 'corps'} : ${i?.message ?? 'invalide'}`;
};

/** La cible du journal : l'outil se nomme (comme Salesforce), jamais sa clé. */
const CIBLE = { kind: 'integration', id: 'klaviyo' };

export function registerKlaviyo(app: FastifyInstance, deps: KlaviyoRouteDeps, garde: Guard, limiteCouteuse?: PreHandler): void {
  const opts = { preHandler: garde };
  // Une synchronisation lit Klaviyo et écrit des fiches : sous le plafond des routes coûteuses, comme un import.
  const optsLourds = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);
  const repondre = <T>(reply: { code(n: number): { send(b: unknown): unknown } }, r: IssueKlaviyo<T>) =>
    (r.ok ? reply.code(200).send(r.valeur) : reply.code(r.statut).send({ error: r.message }));

  app.get('/tenants/:tenantId/integrations/klaviyo', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send(await lireKlaviyo(deps.synchro, tenant));
  });

  app.put('/tenants/:tenantId/integrations/klaviyo/cle', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsCleKlaviyo.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: raisonCorps(corps.error) });
    const avant = await deps.synchro.magasin.etat(tenant);
    const r = await brancherKlaviyo(deps.synchro, tenant, { ...corps.data, par: req.auth?.userId ?? null, origine: 'console' });
    // Le libellé générique « Réglage d’un outil modifié » : « Outil branché sur les signaux » est celui de Batch.
    if (r.ok) await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: avant === null ? 'branchement' : 'cle_remplacee' });
    return repondre(reply, r);
  });

  app.delete('/tenants/:tenantId/integrations/klaviyo', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (!(await debrancherKlaviyo(deps.synchro, tenant))) return reply.code(404).send({ error: 'Klaviyo n’est pas branché sur cet espace.' });
    await journal(tenant, req, 'integration.debranchee', CIBLE);
    return reply.code(200).send(await lireKlaviyo(deps.synchro, tenant));
  });

  app.put('/tenants/:tenantId/integrations/klaviyo/segments', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsSegmentsKlaviyo.safeParse(req.body ?? {});
    if (!corps.success) return reply.code(400).send({ error: raisonCorps(corps.error) });
    return repondre(reply, await suivreSegmentsKlaviyo(deps.synchro, tenant, corps.data.suivis));
  });

  app.post('/tenants/:tenantId/integrations/klaviyo/synchroniser', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return repondre(reply, await synchroniserKlaviyo(deps.synchro, tenant));
  });
}
