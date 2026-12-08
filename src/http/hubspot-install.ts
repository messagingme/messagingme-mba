import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { buildInstallUrl } from '../hubspot/install-link';
import { espaceVerifie } from './scope';
import { makeJournal, type AuditSink, type Journal } from '../audit/journal';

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
export const GRANTS_HUBSPOT = ['lists', 'agenda', 'devis'] as const;
export type GrantHubspot = (typeof GRANTS_HUBSPOT)[number];
const ALLOWED_GRANTS: ReadonlySet<string> = new Set(GRANTS_HUBSPOT);

/**
 * Le lien d'installation (ou de ré-autorisation), partagé par la route et par l'outil `connect_hubspot` (lot 7 du CSM,
 * livraison 7.8) : un jeton signé qui porte l'espace (jamais un `?tenant=` forgeable), et le journal de qui l'a demandé.
 * `null` quand l'origine publique du connecteur ou le secret manquent : rien n'est journalisé.
 */
export async function lienInstallationHubspot(
  deps: HubspotInstallRouteDeps, tenant: string, grant: GrantHubspot | undefined, demandeur: Parameters<Journal>[1],
): Promise<string | null> {
  const now = deps.now ?? (() => Date.now());
  const installUrl = buildInstallUrl(deps.connectorPublicUrl, deps.serviceSecret, now(), tenant, grant);
  if (!installUrl) return null;
  await makeJournal(deps.audit)(tenant, demandeur, 'hubspot.lien_installation', { kind: 'tenant', id: tenant }, grant === undefined ? {} : { portee: grant });
  return installUrl;
}

/** La phrase d'un lien impossible : le connecteur de cette instance n'est pas configuré. */
export const REFUS_LIEN_HUBSPOT = 'connecteur HubSpot non configuré (URL publique ou secret manquant)';

/** Une portée de la liste blanche : la route et `connect_hubspot` jugent par elle. */
export const estGrantHubspot = (x: unknown): x is GrantHubspot => typeof x === 'string' && ALLOWED_GRANTS.has(x);

/**
 * `POST /tenants/:tenantId/hubspot/install-link` (admin). Émet un lien d'installation HubSpot portant un jeton
 * signé : l'espace est dans la signature (jamais dans un `?tenant=` forgeable) et vient du JWT, jamais du corps.
 */
export function registerHubspotInstall(app: FastifyInstance, deps: HubspotInstallRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };

  app.post('/tenants/:tenantId/hubspot/install-link', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);

    const b = (req.body ?? {}) as { grant?: unknown };
    let grant: GrantHubspot | undefined;
    if (b.grant !== undefined) {
      if (!estGrantHubspot(b.grant)) return reply.code(400).send({ error: 'grant invalide' });
      grant = b.grant;
    }

    const installUrl = await lienInstallationHubspot(deps, tenant, grant, req);
    if (!installUrl) return reply.code(503).send({ error: REFUS_LIEN_HUBSPOT });
    return reply.code(200).send({ installUrl });
  });
}
