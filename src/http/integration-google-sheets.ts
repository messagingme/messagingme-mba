import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { gardeEtendue, type Guard, type PreHandler } from '../auth/middleware';
import { makeJournal, type AuditSink } from '../audit/journal';
import { espaceVerifie } from './scope';
import type { HttpGoogle } from '../google/http';
import {
  ConnexionGoogleRefusee, DROIT_DRIVE_FILE, echangerCode, revoquerGoogle, type ConfigOauthGoogle, type JetonsGoogle,
  type RefusEchangeGoogle,
} from '../google/oauth';
import { JetonGoogleExpire, MOTIF_ID_SHEET, SheetInaccessible, lireEntetesDesOnglets, lireOnglets } from '../google/sheets';
import type { PgConnexionsGoogle } from '../google/connexions.pg';

/**
 * Tools > Intégrations > Google Sheets (tâche 3 du plan `2026-12-04-integration-google-sheets.md`) : connecter le compte
 * Google de l'espace (flux « code » du client JavaScript de Google), choisir ses Sheets, lire leurs onglets et leurs
 * en-têtes pour le panneau de l'action. Pro et au-delà par la fonction `console`, comme Klaviyo et Calendly.
 *
 * 🔴 Réservé aux admins, lecture comprise (monté sous `g.admin`) : une connexion ouvre des fichiers du Drive du client.
 * 🔴 Le jeton de rafraîchissement ne revient jamais ; le jeton d'accès du sélecteur ne part que vers le membre qui a
 * connecté le compte (le sélecteur montre SON Drive).
 * 🔴 Débrancher ne révoque chez Google que si aucun autre espace ne se sert du même compte : la révocation retire l'accès
 * de l'app à tout le compte, et couperait les autres campus d'un même client.
 */
export interface IntegrationGoogleSheetsRouteDeps {
  magasin: Pick<PgConnexionsGoogle,
    | 'vue' | 'connexion' | 'ranger' | 'refuser' | 'supprimer' | 'autresEspacesDuCompte' | 'sheets' | 'sheet' | 'choisirSheet'
    | 'retirerSheet'>;
  oauth: ConfigOauthGoogle;
  /** Les jetons d'accès de CE processus, le même cache que les écritures du worker n'ont pas : un par processus. */
  jetons: JetonsGoogle;
  http: HttpGoogle;
  chiffrer(clair: string): string;
  dechiffrer(chiffre: string): string;
  /** L'instance sait-elle chiffrer un secret ? */
  chiffrementPret: boolean;
  /** Les valeurs publiques du sélecteur de Google : la clé d'API restreinte et le numéro du projet. */
  selecteur: { cleApi: string; numeroProjet: string };
  /** Les origines de la console (`CORS_ORIGINS` et `APP_URL`) : la seule origine qu'un échange de code peut nommer. */
  originesConsole: readonly string[];
  audit: AuditSink;
}

const corpsCode = z.object({ code: z.string().trim().min(1).max(2000), origine: z.string().trim().max(200).optional() }).strict();
const corpsSheet = z.object({ spreadsheetId: z.string().trim().regex(MOTIF_ID_SHEET) }).strict();
/** Les onglets lus pour le panneau de l'action : au-delà, une Sheet n'est plus un fichier de suivi. */
export const ONGLETS_MAX = 50;

/** La cible du journal : l'outil se nomme, jamais son jeton ni l'adresse du compte. */
const CIBLE = { kind: 'integration', id: 'google-sheets' };

const MESSAGES_REFUS: Record<RefusEchangeGoogle, [number, string]> = {
  code: [400, 'La connexion à Google n’a pas abouti (le code a expiré) : recommencez.'],
  sans_jeton: [400, 'Google n’a pas donné d’accès durable : dans votre compte Google (Sécurité, Applications tierces), retirez l’accès de Messaging Me, puis recommencez.'],
  droit: [400, 'L’accès à vos fichiers Google Drive a été décoché : recommencez en le laissant coché.'],
  identite: [400, 'Google n’a pas confirmé l’adresse de ce compte : recommencez avec un compte dont l’adresse est vérifiée.'],
  panne: [502, 'Google ne répond pas : réessayez dans un instant.'],
};

type Issue<T> = { ok: true; valeur: T } | { ok: false; statut: number; message: string };

export function registerIntegrationGoogleSheets(
  app: FastifyInstance, deps: IntegrationGoogleSheetsRouteDeps, garde: Guard, limiteCouteuse?: PreHandler,
): void {
  const opts = { preHandler: garde };
  // Chaque appel à Google passe sous le plafond des routes coûteuses, comme Klaviyo et Calendly.
  const optsLourds = gardeEtendue(garde, limiteCouteuse);
  const journal = makeJournal(deps.audit);
  const disponible = deps.chiffrementPret && deps.oauth.clientId !== '' && deps.oauth.clientSecret !== ''
    && deps.selecteur.cleApi !== '' && deps.selecteur.numeroProjet !== '';

  const vue = async (tenant: string, req: FastifyRequest) => {
    const connexion = await deps.magasin.vue(tenant);
    return {
      disponible,
      connexion: connexion ? { ...connexion, estMoi: connexion.connectePar !== null && connexion.connectePar === req.auth?.userId } : null,
      sheets: connexion ? await deps.magasin.sheets(tenant) : [],
      selecteur: disponible
        ? { clientId: deps.oauth.clientId, cleApi: deps.selecteur.cleApi, numeroProjet: deps.selecteur.numeroProjet, droit: DROIT_DRIVE_FILE }
        : null,
    };
  };
  const refuser = (reply: FastifyReply, statut: number, message: string) => reply.code(statut).send({ error: message });

  /**
   * Un geste qui appelle Google avec le jeton de la connexion de l'espace. Un jeton d'accès qui ne vaut plus s'oublie et
   * se redemande une fois ; un refus du jeton de rafraîchissement marque la connexion refusée.
   */
  const avecJeton = async <T>(tenant: string, geste: (jeton: string) => Promise<T>): Promise<Issue<T>> => {
    const connexion = await deps.magasin.connexion(tenant);
    if (!connexion) return { ok: false, statut: 409, message: 'Aucun compte Google n’est connecté à cet espace.' };
    if (connexion.etat === 'refuse') return { ok: false, statut: 409, message: 'Google a retiré l’accès de ce compte : reconnectez-le.' };
    const clair = deps.dechiffrer(connexion.jetonChiffre);
    try {
      try {
        return { ok: true, valeur: await geste(await deps.jetons.jetonAcces(clair)) };
      } catch (e) {
        if (!(e instanceof JetonGoogleExpire)) throw e;
        deps.jetons.oublier(clair);
        return { ok: true, valeur: await geste(await deps.jetons.jetonAcces(clair)) };
      }
    } catch (e) {
      if (e instanceof ConnexionGoogleRefusee) {
        await deps.magasin.refuser(tenant, connexion.jetonChiffre);
        return { ok: false, statut: 409, message: 'Google a retiré l’accès de ce compte : reconnectez-le.' };
      }
      if (e instanceof SheetInaccessible) {
        return { ok: false, statut: 404, message: 'Cette Sheet n’est pas accessible avec ce compte Google : choisissez-la dans le sélecteur.' };
      }
      return { ok: false, statut: 502, message: 'Google ne répond pas : réessayez dans un instant.' };
    }
  };

  app.get('/tenants/:tenantId/integrations/google-sheets', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    return reply.code(200).send(await vue(tenant, req));
  });

  app.post('/tenants/:tenantId/integrations/google-sheets/connexion', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsCode.safeParse(req.body ?? {});
    if (!corps.success) return refuser(reply, 400, 'code : le code de la fenêtre de connexion Google est requis.');
    if (!disponible) return refuser(reply, 503, 'La connexion à Google n’est pas configurée sur cette instance.');
    // L'origine de la page n'est reprise que si c'est une page de la console : jamais une adresse de retour choisie ailleurs.
    const origine = corps.data.origine !== undefined && deps.originesConsole.includes(corps.data.origine) ? corps.data.origine : null;
    const r = await echangerCode(deps.oauth, corps.data.code, origine);
    if (!r.ok) return refuser(reply, ...MESSAGES_REFUS[r.cause]);
    const { sheetsRetirees } = await deps.magasin.ranger(tenant, {
      email: r.email, connectePar: req.auth?.userId ?? null, jetonChiffre: deps.chiffrer(r.jetonRafraichissement),
    });
    await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'compte_google_connecte', sheetsRetirees });
    return reply.code(200).send(await vue(tenant, req));
  });

  app.delete('/tenants/:tenantId/integrations/google-sheets/connexion', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const parti = await deps.magasin.supprimer(tenant);
    if (parti) {
      const clair = deps.dechiffrer(parti.jetonChiffre);
      deps.jetons.oublier(clair);
      // Au mieux : un échec chez Google n'empêche pas d'avoir oublié la connexion chez nous.
      const revoque = (await deps.magasin.autresEspacesDuCompte(tenant, parti.email)) === 0 ? await revoquerGoogle(deps.oauth, clair) : false;
      await journal(tenant, req, 'integration.debranchee', CIBLE, { quoi: 'compte_google_deconnecte', revoque });
    }
    return reply.code(200).send(await vue(tenant, req));
  });

  app.get('/tenants/:tenantId/integrations/google-sheets/jeton-selecteur', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const connexion = await deps.magasin.connexion(tenant);
    if (connexion && (connexion.connectePar === null || connexion.connectePar !== req.auth?.userId)) {
      return refuser(reply, 403, 'Seul le membre qui a connecté le compte Google peut parcourir ses fichiers.');
    }
    const r = await avecJeton(tenant, async (jeton) => jeton);
    return r.ok ? reply.code(200).send({ jeton: r.valeur }) : refuser(reply, r.statut, r.message);
  });

  app.post('/tenants/:tenantId/integrations/google-sheets/sheets', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const corps = corpsSheet.safeParse(req.body ?? {});
    if (!corps.success) return refuser(reply, 400, 'spreadsheetId : l’identifiant d’une Sheet choisie dans le sélecteur est requis.');
    const id = corps.data.spreadsheetId;
    const r = await avecJeton(tenant, (jeton) => lireOnglets(deps.http, jeton, id, deps.oauth.retry));
    if (!r.ok) return refuser(reply, r.statut, r.message);
    const nom = r.valeur.titre.trim().slice(0, 500) || id;
    await deps.magasin.choisirSheet(tenant, id, nom);
    await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'sheet_ajoutee' });
    return reply.code(200).send(await vue(tenant, req));
  });

  app.delete('/tenants/:tenantId/integrations/google-sheets/sheets/:spreadsheetId', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const id = (req.params as { spreadsheetId?: unknown }).spreadsheetId;
    if (typeof id !== 'string' || !MOTIF_ID_SHEET.test(id) || !(await deps.magasin.retirerSheet(tenant, id))) {
      return refuser(reply, 404, 'Cette Sheet n’est pas choisie dans cet espace.');
    }
    await journal(tenant, req, 'integration.modifiee', CIBLE, { quoi: 'sheet_retiree' });
    return reply.code(200).send(await vue(tenant, req));
  });

  app.get('/tenants/:tenantId/integrations/google-sheets/sheets/:spreadsheetId/onglets', optsLourds, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const id = (req.params as { spreadsheetId?: unknown }).spreadsheetId;
    // Seule une Sheet choisie dans CET espace se lit : l'identifiant d'une Sheet d'un autre espace ne mène à rien.
    if (typeof id !== 'string' || !MOTIF_ID_SHEET.test(id) || !(await deps.magasin.sheet(tenant, id))) {
      return refuser(reply, 404, 'Cette Sheet n’est pas choisie dans cet espace.');
    }
    const r = await avecJeton(tenant, async (jeton) => {
      const { onglets } = await lireOnglets(deps.http, jeton, id, deps.oauth.retry);
      return lireEntetesDesOnglets(deps.http, jeton, id, onglets.slice(0, ONGLETS_MAX), deps.oauth.retry);
    });
    return r.ok ? reply.code(200).send({ onglets: r.valeur }) : refuser(reply, r.statut, r.message);
  });
}
