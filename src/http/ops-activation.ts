import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { auteurOps, type PreHandler } from '../auth/middleware';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import {
  CODE_FIL_RE, COHORTE_PAR_DEFAUT, COHORTES_JOURS, estCohorteJours, type CohorteJours, type VueActivation, type VueFil,
} from '../../web/lib/partage/activation';
import type { VueAdressesSansSuite } from '../../web/lib/partage/inscription';

/**
 * L'ONGLET « ACTIVATION » DE `/ops` (lot 0 du CSM virtuel) : où les espaces s'arrêtent dans la mise en service, et
 * l'état de leur essai Pro. Lecture seule, sous la garde d'exploitation nominative, dans un module à part : sans son
 * lecteur, la route n'est pas montée et l'écran dit qu'elle n'existe pas encore (404).
 */
export interface OpsActivationDeps {
  lecteur: {
    lire(jours: CohorteJours): Promise<VueActivation>;
    /** Le fil d'un espace (plan 2026-12-18) ; `null` : aucun espace ne porte ce code. */
    fil(code: string): Promise<VueFil | null>;
    /** Les identifiants des espaces où cette adresse a un compte. */
    espacesDe(adresse: string): Promise<string[]>;
  };
  /** Les adresses laissées à l'inscription, sans compte (2026-12-23). */
  inscriptions: { lister(): Promise<VueAdressesSansSuite> };
}

const Requete = z.object({
  jours: z.string().optional().transform((v, ctx) => {
    if (v === undefined) return COHORTE_PAR_DEFAUT;
    const n = Number(v);
    if (!estCohorteJours(n)) {
      ctx.addIssue({ code: 'custom', message: `jours : ${COHORTES_JOURS.join(', ')}` });
      return z.NEVER;
    }
    return n;
  }),
});

export function registerOpsActivation(app: FastifyInstance, deps: OpsActivationDeps, garde: PreHandler): void {
  app.get('/ops/activation', { preHandler: garde }, async (req, reply) => {
    const requete = Requete.safeParse(req.query ?? {});
    if (!requete.success) {
      return reply.code(400).send({ error: `paramètre invalide (jours : ${COHORTES_JOURS.join(', ')})` });
    }
    try {
      return reply.code(200).send(await deps.lecteur.lire(requete.data.jours));
    } catch (err) {
      // Le délai de la lecture (20 s) ou une base qui ne répond pas : l'écran le dit, sans détail de la requête.
      journaliser('error', 'ops_activation_illisible', { err: messageDe(err) });
      return reply.code(503).send({ error: 'activation illisible pour le moment' });
    }
  });

  // Les espaces de l'exploitant connecté (son adresse vient de la session, jamais de la requête) : les onglets Clients,
  // Activation et Connexions les distinguent des autres.
  app.get('/ops/mes-espaces', { preHandler: garde }, async (req, reply) => {
    const adresse = auteurOps(req);
    try {
      return reply.code(200).send({ adresse, espaces: await deps.lecteur.espacesDe(adresse) });
    } catch (err) {
      journaliser('error', 'ops_mes_espaces_illisible', { err: messageDe(err) });
      return reply.code(503).send({ error: 'espaces illisibles pour le moment' });
    }
  });

  // Ceux qui ont laissé leur e-mail sans créer d'espace, et leurs relances (plan 2026-12-23-relance-des-inscriptions).
  app.get('/ops/inscriptions-sans-suite', { preHandler: garde }, async (_req, reply) => {
    try {
      return reply.code(200).send(await deps.inscriptions.lister());
    } catch (err) {
      journaliser('error', 'ops_inscriptions_illisibles', { err: messageDe(err) });
      return reply.code(503).send({ error: 'adresses illisibles pour le moment' });
    }
  });

  // Le fil d'un espace : ses actions et ses e-mails du produit, dans l'ordre (plan 2026-12-18-fil-d-un-espace-ops).
  app.get('/ops/activation/:code/fil', { preHandler: garde }, async (req, reply) => {
    const code = (req.params as { code?: unknown }).code;
    if (typeof code !== 'string' || !CODE_FIL_RE.test(code)) {
      return reply.code(400).send({ error: 'code d’espace invalide' });
    }
    try {
      const vue = await deps.lecteur.fil(code);
      if (!vue) return reply.code(404).send({ error: 'aucun espace ne porte ce code' });
      return reply.code(200).send(vue);
    } catch (err) {
      journaliser('error', 'ops_fil_illisible', { err: messageDe(err) });
      return reply.code(503).send({ error: 'fil illisible pour le moment' });
    }
  });
}
