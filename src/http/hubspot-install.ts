import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { buildInstallUrl } from '../hubspot/install-link';
import { espaceVerifie } from './scope';
import { makeJournal, type AuditSink } from '../audit/journal';

export interface HubspotInstallRouteDeps {
  /** Origine publique du connecteur (HUBSPOT_CONNECTOR_PUBLIC_URL). Vide -> 503. */
  connectorPublicUrl: string;
  /** Secret partagé (HUBSPOT_SERVICE_SECRET == SERVICE_SECRET). Vide -> 503. */
  serviceSecret: string;
  /** now() injectable pour les tests. */
  now?: () => number;
  /** Le journal d'audit (lot J2) : qui a demandé le lien d'installation, et la portée facultative demandée. */
  audit: AuditSink;
}

/**
 * Grants optionnels autorisés (whitelist stricte : jamais un grant arbitraire venu du corps de la requête). `agenda` : la
 * lecture des pages de réservation des conseillers, pour l'action transaction (cadrage du 2026-10-29, décisions 4 et 10).
 * `devis` : la lecture des devis de la transaction, pour leurs deux calculés (cadrage « lien du devis » du 2026-11-02,
 * décision 4). Le connecteur redemande TOUTES les portées facultatives à chaque grant : un seul consentement les couvre.
 */
const ALLOWED_GRANTS = new Set(['lists', 'agenda', 'devis']);

/**
 * `POST /tenants/:tenantId/hubspot/install-link` (admin). Émet un lien d'installation HubSpot portant un jeton
 * signé : l'espace est dans la signature (jamais dans un `?tenant=` forgeable) et vient du JWT, jamais du corps.
 */
export function registerHubspotInstall(app: FastifyInstance, deps: HubspotInstallRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  const now = deps.now ?? (() => Date.now());
  const journal = makeJournal(deps.audit);

  app.post('/tenants/:tenantId/hubspot/install-link', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);

    const b = (req.body ?? {}) as { grant?: unknown };
    let grant: string | undefined;
    if (b.grant !== undefined) {
      if (typeof b.grant !== 'string' || !ALLOWED_GRANTS.has(b.grant)) {
        return reply.code(400).send({ error: 'grant invalide' });
      }
      grant = b.grant;
    }

    const installUrl = buildInstallUrl(deps.connectorPublicUrl, deps.serviceSecret, now(), tenant, grant);
    if (!installUrl) {
      return reply.code(503).send({ error: 'connecteur HubSpot non configuré (URL publique ou secret manquant)' });
    }
    await journal(tenant, req, 'hubspot.lien_installation', { kind: 'tenant', id: tenant }, grant === undefined ? {} : { portee: grant });
    return reply.code(200).send({ installUrl });
  });
}
