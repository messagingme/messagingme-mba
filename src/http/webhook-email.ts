import type { FastifyInstance, FastifyRequest } from 'fastify';
import { traiterEmailEntrant, type DepsEmailEntrant, type IssueEmailEntrant } from '../email/entrant';
import { jetonDeLAdresse } from '../email/fils.pg';
import { TAILLE_EMAIL_MAX, verifierPorteEmail, verifierSignatureEmail } from '../email/reception-signature';
import { journaliser } from '../lib/journal';

/**
 * LA PORTE DES E-MAILS REÇUS, classe `signature-service` : le Worker de Cloudflare (`ops/cloudflare/reception-email/`) y poste le message
 * brut d'un client qui répond. Rien ne passe par une file : un 5xx fait réessayer le Worker, puis l'expéditeur est prévenu.
 *
 * 🔴 LA SIGNATURE, SUR LE CORPS BRUT, AVANT DE LIRE QUOI QUE CE SOIT. Secret vide : tout est refusé.
 */
export interface EmailEntrantRouteDeps extends DepsEmailEntrant {
  /** `EMAIL_ENTRANT_SECRET`, partagé avec le Worker. */
  secret: string;
  now?: () => number;
}

/** 410 : le Worker refuse le message, l'expéditeur reçoit « adresse inconnue ». 503 : il réessaie. */
const STATUT: Record<IssueEmailEntrant, number> = { range: 200, deja: 200, ignore: 200, inconnue: 410, plein: 503 };

const entete = (req: FastifyRequest, nom: string): string | undefined => {
  const v = req.headers[nom];
  return Array.isArray(v) ? v[0] : v;
};

export function registerEmailEntrant(app: FastifyInstance, deps: EmailEntrantRouteDeps): void {
  const maintenant = deps.now ?? Date.now;
  // L'analyseur du message brut vit dans CETTE portée : déclaré sur l'application, il vaudrait pour toutes les routes.
  void app.register(async (portee) => {
    portee.addContentTypeParser('message/rfc822', { parseAs: 'buffer', bodyLimit: TAILLE_EMAIL_MAX }, (_req, corps, fait) => { fait(null, corps); });
    // 🔴 Avant le corps : sans la clé de la porte, que seul notre Worker sait signer, l'API ne lit pas un octet du message. Et une
    // adresse que nous n'avons pas donnée (ou dont la conversation est effacée) se refuse ici, sans rien lire non plus.
    portee.addHook('onRequest', async (req, reply) => {
      const destinataire = verifierPorteEmail(
        { instant: entete(req, 'x-mm-instant'), destinataire: entete(req, 'x-mm-destinataire'), porte: entete(req, 'x-mm-porte') }, deps.secret, maintenant(),
      );
      if (destinataire === null) return reply.code(401).send({ error: 'signature invalide' });
      const jeton = jetonDeLAdresse(destinataire);
      if (jeton === null || (await deps.fils.fil(jeton)) === null) {
        journaliser('info', 'email_entrant', { issue: 'inconnue', octets: 0 });
        return reply.code(STATUT.inconnue).send({ issue: 'inconnue' });
      }
    });
    portee.post('/webhooks/email-entrant', { bodyLimit: TAILLE_EMAIL_MAX }, async (req, reply) => {
      const brut = Buffer.isBuffer(req.body) ? req.body : null;
      const enveloppe = brut === null ? null : verifierSignatureEmail(brut, {
        instant: entete(req, 'x-mm-instant'), destinataire: entete(req, 'x-mm-destinataire'),
        expediteur: entete(req, 'x-mm-expediteur'), signature: entete(req, 'x-mm-signature'),
      }, deps.secret, maintenant());
      if (brut === null || enveloppe === null) return reply.code(401).send({ error: 'signature invalide' });
      const issue = await traiterEmailEntrant(deps, enveloppe, brut);
      // Sans l'adresse ni l'expéditeur : la première ouvre une conversation, le second est une personne.
      journaliser('info', 'email_entrant', { issue, octets: brut.length });
      return reply.code(STATUT[issue]).send({ issue });
    });
  });
}
