import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import { contexteDuGeste, creerClient, type DepsGestesAgence } from '../agences/gestes';
import type { PgAgencesStore } from '../agences/store.pg';
import { MODES_IA, vueDuClient } from '../agences/vue-client';
import { clientCreeV1, corpsClientV1, listeClientsV1 } from '../api/clients-v1';
import { refuser, type CodeApi } from '../api/erreurs';
import { messageDeForme } from '../api/forme';
import { cleIdDe, compterOuRefuser, type ApiUsageGuard } from '../api/usage-guard';
import type { AuditSink } from '../audit/journal';
import type { Guard } from '../auth/middleware';
import type { Refus } from '../lib/issue';

/**
 * LES CLIENTS D'UNE AGENCE PAR L'API : les lister et en créer un, sous le droit `clients:manage`. Les gestes sont ceux de l'onglet
 * « Clients » (`src/agences/gestes.ts`). Travailler CHEZ un client passe par l'en-tête `X-Client-Id` des autres routes
 * (`src/auth/api-key.ts`). 🔴 Rien d'ici ne change la facture de l'agence : un client naît en Free, sa formule se choisit à l'écran.
 */
export interface V1ClientsRouteDeps {
  usage: ApiUsageGuard;
  gestes: DepsGestesAgence & { agences: Pick<PgAgencesStore, 'marchands'> };
}

/** Les refus d'un geste d'agence, dans les mots de l'API. */
const CODES: Readonly<Record<string, CodeApi>> = { agence_suspendue: 'agency_suspended', plafond_free: 'client_limit_reached' };
const codeDe = (r: Refus): CodeApi => CODES[String(r.details?.code)] ?? 'invalid_body';
const PAS_UNE_AGENCE = 'cet espace n’est pas celui d’une agence : cette route appartient à l’espace de l’agence, sans X-Client-Id';

export function registerV1Clients(app: FastifyInstance, deps: V1ClientsRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  app.get('/v1/clients', opts, async (req, reply) => {
    if (!req.auth) return refuser(reply, 401, 'unauthorized', 'clé d’API requise');
    const { tenantId } = req.auth;
    if (!await compterOuRefuser(deps.usage, req, reply, 'clients.read')) return reply;
    const c = await contexteDuGeste(deps.gestes.agences, tenantId, undefined, false);
    if (!c.ok) return refuser(reply, 403, 'agency_required', PAS_UNE_AGENCE);
    const { id } = c.valeur.agence;
    const clients = (await deps.gestes.agences.marchands([id])).get(id) ?? [];
    return reply.send({ clients: clients.map(vueDuClient) } satisfies z.infer<typeof listeClientsV1>);
  });
  app.post('/v1/clients', opts, async (req, reply) => {
    if (!req.auth) return refuser(reply, 401, 'unauthorized', 'clé d’API requise');
    const { tenantId } = req.auth;
    if (!await compterOuRefuser(deps.usage, req, reply, 'clients.write')) return reply;
    const lu = corpsClientV1.safeParse(req.body);
    if (!lu.success) return refuser(reply, 400, 'invalid_body', messageDeForme(lu.error));
    const c = await contexteDuGeste(deps.gestes.agences, tenantId, undefined, true);
    if (!c.ok) return c.statut === 404 ? refuser(reply, 403, 'agency_required', PAS_UNE_AGENCE) : refuser(reply, c.statut, codeDe(c), c.erreur);
    // Une clé n'est pas un compte : l'acteur reste vide et la clé est dans le détail, comme `journalDeLApi`.
    const audit: AuditSink = (espace, acteur, action, cible, detail) => deps.gestes.audit(espace, acteur, action, cible, { ...detail, via: 'api', acces: cleIdDe(req) });
    const { name, ai_mode: mode, ai_budget_eur: euros } = lu.data;
    const r = await creerClient({ ...deps.gestes, audit }, c.valeur, {}, { nom: name, formule: 'base', ia: { mode: MODES_IA[mode], ...(euros === undefined ? {} : { euros }) } });
    if (!r.ok) return refuser(reply, r.statut, codeDe(r), r.erreur);
    return reply.code(201).send({ id: r.valeur.id, name: r.valeur.nom, plan: 'free' } satisfies z.infer<typeof clientCreeV1>);
  });
}
