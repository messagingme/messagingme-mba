import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import type { Guard } from '../auth/middleware';
import { RateLimiter } from '../auth/rate-limit';
import { espaceVerifie } from './scope';
import { objetOuNull } from '../webhooks/json';
import { texteDe } from '../lib/erreur';
import { makeJournal, type AuditSink } from '../audit/journal';
import { CORPS_MAX_OCTETS, EXTENSION, TYPE_MIME, corpsConnexion, lireCapture, texteConnexion } from './support-connexion';

/** Une capture jointe à une demande : son nom fabriqué par le serveur, son type lu à ses premiers octets, ses octets. */
export interface PieceJointe { nom: string; type: string; contenu: Buffer }

export interface SupportRouteDeps {
  /** false si le support n'est pas configuré (clé Resend ou destinataire manquant) -> 503. */
  enabled: boolean;
  /** Envoie le message. Lève sur erreur réseau/Resend (mappée en 422 par la route, pas de 500 nu). */
  sendSupport(input: {
    tenantId: string; userId: string | null; email: string | null; subject: string; message: string;
    /** Les captures de « Écrivez-nous » pendant la connexion du numéro (lot 4 du tunnel) ; absentes du formulaire ordinaire. */
    piecesJointes?: readonly PieceJointe[];
  }): Promise<void>;
  /**
   * Email du compte authentifié, résolu en base depuis `req.auth.userId`, qui sert de reply-to.
   * `null` -> pas de reply-to, jamais une adresse venue du client.
   */
  getUserEmail(userId: string): Promise<string | null>;
  /**
   * La demande est-elle prioritaire (spec Business : le support d'un espace Business est prioritaire) ? Le sujet le dit à
   * l'équipe. Une lecture qui lève n'empêche jamais l'envoi : la demande part telle quelle.
   */
  prioritaire(tenantId: string): Promise<'Business' | 'Agence' | null>;
  /**
   * « Écrivez-nous » pendant la connexion du numéro (`POST …/support/connexion`, lot 4 du tunnel, 2026-12-18). Ce que le
   * SERVEUR lit lui-même pour l'équipe, jamais pris du corps : le nom de l'espace (le sujet), son état (l'offre et la
   * connexion du numéro, la part de `get_setup_state` qui concerne ce blocage) et l'historique de sa connexion (les
   * étapes de l'onglet Connexions de `/ops`, trente jours). Une lecture qui lève n'empêche jamais la demande de partir.
   */
  nomDeLEspace(tenantId: string): Promise<string | null>;
  etatDeLEspace(tenantId: string): Promise<string>;
  historiqueDeConnexion(tenantId: string): Promise<string[]>;
  /** Le numéro WhatsApp de notre assistant, prêt à lire, à montrer à cet espace ; `null` : rien (`numeroMontre`). */
  numeroWhatsApp(tenantId: string): Promise<string | null>;
  /** Le journal : `numero.support_ecrit`, pour que la frise de `/ops` montre la demande. Absent, rien ne se trace. */
  audit?: AuditSink;
}

/** Les bornes du formulaire, les mêmes pour l'outil MCP `contact_support` (lot 1 du CSM virtuel, B7). */
export const SUBJECT_MAX = 200;
export const MESSAGE_MAX = 5000;

/**
 * Le corps du formulaire (B10, livraison 8c-1, lu par son schéma, exporté pour la parité des champs) : un sujet et un
 * message, sans leurs blancs, jamais vides. Pas de borne haute : la route coupe au-delà de `SUBJECT_MAX` et de
 * `MESSAGE_MAX` plutôt que de refuser (l'outil `contact_support`, lui, refuse au-delà, et le dit).
 */
export const corpsSupport = z.object({ subject: z.string().trim().min(1), message: z.string().trim().min(1) });

/** Formulaire de support : POST le sujet + message, envoyé par email (Resend) à l'équipe. Auth requise ;
 *  le tenant + l'user (authentifiés) sont inclus, l'email du compte sert de reply-to. */
export function registerSupport(app: FastifyInstance, deps: SupportRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };

  // Limiteur propre à cet endpoint, cinq demandes par minute. Clé = userId, pas req.ip : sans `trustProxy`, derrière
  // le frontal, `req.ip` est le même pour tous (un plafond global qu'un seul épuiserait).
  const limiter = new RateLimiter(5, 60_000);

  /** Le numéro WhatsApp de notre assistant, montré dans le panneau d'aide. Ici et pas dans `aide`, que l'offre ferme en Free. */
  app.get('/tenants/:tenantId/support/whatsapp', opts, async (req, reply) => reply.code(200).send({ numero: await deps.numeroWhatsApp(espaceVerifie(req)) }));

  app.post('/tenants/:tenantId/support', opts, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const userId = req.auth?.userId ?? null;
    // Le 403 tenant reste prioritaire (il ne coûte rien et ne doit pas consommer de quota). Sans identité,
    // on retombe sur l'IP : moins bon, mais mieux que pas de plafond du tout.
    if (!limiter.take(userId ?? req.ip)) {
      return reply.code(429).send({ error: 'trop de tentatives, réessaie plus tard' });
    }
    if (!deps.enabled) return reply.code(503).send({ error: 'support indisponible (non configuré)' });

    const lu = corpsSupport.safeParse(objetOuNull(req.body) ?? {});
    // Le sujet d'abord, puis le message, comme avant.
    if (!lu.success) return reply.code(400).send({ error: lu.error.issues.some((i) => i.path[0] === 'subject') ? 'sujet requis' : 'message requis' });

    // Reply-to résolu en base depuis le compte authentifié, jamais lu dans le corps (sinon n'importe qui ferait
    // répondre l'équipe à l'adresse de son choix). Une panne de lookup prive seulement l'envoi de son reply-to.
    const email = userId ? await deps.getUserEmail(userId).catch(() => null) : null;
    const prioritaire = await deps.prioritaire(tenant).catch(() => null);
    const sujet = lu.data.subject.slice(0, SUBJECT_MAX);

    try {
      await deps.sendSupport({
        tenantId: tenant,
        userId,
        email,
        subject: prioritaire ? `[Prioritaire, ${prioritaire}] ${sujet}` : sujet,
        message: lu.data.message.slice(0, MESSAGE_MAX),
      });
      return reply.code(200).send({ ok: true });
    } catch (err) {
      // Journaliser avant de masquer : sinon une panne Resend et un bug rendent le même « réessaie plus tard ».
      // `console.error` et non `req.log` : Fastify est construit en `logger: false`.
      // eslint-disable-next-line no-console
      console.error(JSON.stringify({
        lvl: 'error',
        msg: 'support_send_failed',
        tenant,
        userId,
        err: texteDe(err),
        stack: err instanceof Error ? err.stack : undefined,
      }));
      // 422 et pas 502 : l'écran affiche ce message tel quel, et Cloudflare remplace le corps de toute 5xx.
      return reply.code(422).send({ error: 'envoi impossible pour le moment, réessaie plus tard' });
    }
  });

  /**
   * « ÉCRIVEZ-NOUS » PENDANT LA CONNEXION DU NUMÉRO (lot 4 du tunnel, spec § 10). Le même plafond que le formulaire (cinq
   * demandes par minute et par personne, les deux routes ensemble), une limite de corps à elle (les captures).
   * 🔴 `{ ...opts, bodyLimit }` : la garde reste posée (`tests/scope-tenant.test.ts`).
   */
  const journal = makeJournal(deps.audit);
  app.post('/tenants/:tenantId/support/connexion', { ...opts, bodyLimit: CORPS_MAX_OCTETS }, async (req, reply) => {
    const tenant = espaceVerifie(req);
    const userId = req.auth?.userId ?? null;
    if (!limiter.take(userId ?? req.ip)) return reply.code(429).send({ error: 'trop de demandes, réessayez dans une minute' });
    if (!deps.enabled) return reply.code(503).send({ error: 'support indisponible (non configuré)' });

    const lu = corpsConnexion.safeParse(objetOuNull(req.body) ?? {});
    if (!lu.success) {
      const champ = lu.error.issues[0]?.path[0];
      return reply.code(400).send({
        error: champ === 'message' ? 'message requis, 5 000 caractères au plus'
          : champ === 'captures' ? 'trois captures au plus, de 2 Mo chacune' : 'demande illisible',
      });
    }
    // Chaque capture se juge à ses premiers octets ; une seule refusée, et rien ne part.
    const piecesJointes: PieceJointe[] = [];
    for (const [i, c] of lu.data.captures.entries()) {
      const r = lireCapture(c.donnees);
      if (r === 'trop_grosse') return reply.code(422).send({ error: `la capture ${i + 1} dépasse 2 Mo` });
      if (r === 'pas_une_image') return reply.code(422).send({ error: `la capture ${i + 1} n’est pas une image PNG, JPEG ou WebP` });
      piecesJointes.push({ nom: `capture-${i + 1}.${EXTENSION[r.type]}`, type: TYPE_MIME[r.type], contenu: r.octets });
    }

    // Tout ce qui suit est lu par le serveur. Une lecture en panne ne retient pas la demande : l'équipe sait ce qui manque.
    const [email, prioritaire, nom, etat, historique] = await Promise.all([
      userId ? deps.getUserEmail(userId).catch(() => null) : null,
      deps.prioritaire(tenant).catch(() => null),
      deps.nomDeLEspace(tenant).catch(() => null),
      deps.etatDeLEspace(tenant).catch(() => 'indisponible (la lecture de l’état a échoué)'),
      deps.historiqueDeConnexion(tenant).catch(() => null),
    ]);
    // Le nom de l'espace est saisi par le client : coupé, pour qu'un nom sans fin ne fasse pas un sujet sans fin.
    const sujet = `[Connexion du numéro] ${(nom ?? tenant).slice(0, 120)}`;
    try {
      await deps.sendSupport({
        tenantId: tenant,
        userId,
        email,
        subject: prioritaire ? `[Prioritaire, ${prioritaire}] ${sujet}` : sujet,
        message: texteConnexion({ message: lu.data.message, contexte: lu.data.contexte, captures: piecesJointes.length, etat, historique }),
        piecesJointes,
      });
    } catch (err) {
      // Journalisé avant d'être masqué, sans le message ni les images du client.
      // eslint-disable-next-line no-console
      console.error(JSON.stringify({
        lvl: 'error', msg: 'support_connexion_send_failed', tenant, userId, captures: piecesJointes.length,
        err: texteDe(err), stack: err instanceof Error ? err.stack : undefined,
      }));
      return reply.code(422).send({ error: 'envoi impossible pour le moment, réessayez plus tard' });
    }
    // La frise de `/ops` (Connexions) le montre : le nombre de captures, jamais le message.
    await journal(tenant, req, 'numero.support_ecrit', { kind: 'tenant', id: tenant }, { captures: piecesJointes.length });
    return reply.code(200).send({ ok: true, reponseA: email });
  });
}
