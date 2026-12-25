import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Guard } from '../auth/middleware';
import type { ComptesAuthDep } from '../auth/comptes';
import { makeJournal } from '../audit/journal';
import { clientDeLAutorisation } from '../oauth/clients';
import { autoriser, DEMANDE_EXPIREE, lireDemande, PAYS_DU_VISITEUR, type DepsAutoriser } from '../oauth/autoriser';
import type { AdressesOauth } from '../oauth/metadonnees';
import type { PgOauthStore } from '../oauth/store.pg';
import { tracerDemandeRatee, type TracesRefus } from '../oauth/traces-refus';
import { espaceVerifie, estUuid } from './scope';

/**
 * L'OAUTH VU DE LA CONSOLE, classe `tenant`, monté sur `g.admin` : autoriser Claude avec la session de la console,
 * lister les autorisations de l'espace (« Applications autorisées ») et en révoquer une.
 *
 * Admin, lecture comprise, comme les clés d'API : seul un admin autorise (décision du 2026-10-03), et la liste dit
 * qui a ouvert l'espace à Claude. `autoriser` relit malgré tout le rôle en base : la garde de montage ne remplace
 * pas la règle de la fonction partagée avec la porte Google (`src/http/oauth.ts`).
 */
export interface OauthConsentementRouteDeps extends DepsAutoriser {
  store: Pick<PgOauthStore, 'creerAutorisation' | 'lister' | 'revoquer'>;
  /** `getSessionUser` donne l'adresse du compte de la session, `getByEmail` la relit dans `autoriser`. */
  comptes: Required<Pick<ComptesAuthDep, 'getByEmail' | 'getSessionUser'>>;
  /** `AUTH_SECRET`, pour relire la demande signée par `/oauth/authorize`. */
  secret: string;
}

export function registerOauthConsentement(
  app: FastifyInstance, deps: OauthConsentementRouteDeps, garde: Guard, adresses: AdressesOauth | null, traces: TracesRefus,
): void {
  const opts = { preHandler: garde };
  const journal = makeJournal(deps.audit);

  /**
   * « Autoriser dans <espace> » pour une personne déjà connectée à la console : l'espace est celui de la session,
   * vérifié par l'étape d'espace. Sans `PUBLIC_API_URL`, aucune demande n'a pu être émise : 404, comme le reste de
   * l'OAuth.
   */
  app.post('/tenants/:tenantId/oauth/autoriser', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    if (adresses === null) return reply.code(404).send({ error: 'la connexion d’une IA n’est pas configurée sur cette instance' });
    const lu = z.object({ demande: z.string().min(1), pays: PAYS_DU_VISITEUR }).safeParse(req.body);
    if (!lu.success) return reply.code(400).send({ error: 'demande requise' });
    const lue = await lireDemande(adresses, lu.data.demande, deps.secret);
    if (!lue) {
      void tracerDemandeRatee(traces, req.routeOptions.url, lu.data.demande, deps.secret);
      return reply.code(400).send(DEMANDE_EXPIREE);
    }
    const moi = req.auth ? await deps.comptes.getSessionUser(req.auth.userId) : null;
    if (!moi) return reply.code(403).send({ error: 'compte introuvable' });
    const r = await autoriser(deps, lue.emetteur, { email: moi.email }, tenant, lue.demande, lu.data.pays);
    return r.ok ? reply.code(200).send({ adresse: r.adresse }) : reply.code(403).send({ error: r.erreur });
  });

  // Ni empreinte ni échéance de jeton : le client (nommé), la personne, la date, le dernier usage, et ce que
  // l'application a créé (lot D de l'audit), que la boîte de révocation nomme.
  app.get('/tenants/:tenantId/oauth/autorisations', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    // Lot 15 : un client non épinglé porte son nom, sa marque (`domaine`, `declaree`) et son hôte de retour.
    const autorisations = (await deps.store.lister(tenant)).map((a) => {
      const c = clientDeLAutorisation(a);
      return { ...a, client: c.nom, marque: c.marque };
    });
    return reply.code(200).send({ autorisations });
  });

  /**
   * L'appel suivant de Claude échoue en 401, et il redemande une connexion. Ce que l'application a créé sous cette
   * autorisation (clés d'API, adresses de webhook) est coupé dans la même transaction (lot D de l'audit) ; le journal
   * en garde les identifiants.
   */
  app.delete('/tenants/:tenantId/oauth/autorisations/:id', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const { id } = req.params as { id?: unknown };
    // Un identifiant mal formé ferait lever Postgres (`22P02`) : 404, comme une autorisation inconnue.
    const inconnue = { error: 'autorisation inconnue ou déjà révoquée' };
    if (!estUuid(id)) return reply.code(404).send(inconnue);
    const coupees = await deps.store.revoquer(tenant, id);
    if (coupees === null) return reply.code(404).send(inconnue);
    // Après le succès : une révocation refusée n'a rien révoqué.
    await journal(tenant, req, 'oauth.revoque', { kind: 'oauth_autorisation', id }, {
      cles: coupees.cles.map((c) => c.id), adresses: coupees.adresses.map((a) => a.id),
    });
    return reply.code(200).send({ id, revoked: true });
  });
}
