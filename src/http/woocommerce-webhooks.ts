import type { FastifyInstance, FastifyRequest } from 'fastify';
import { estPingWoo, verifierSignatureWoo } from '../woocommerce/signature';
import type { EtatBoutiqueWoo } from '../woocommerce/store.pg';

/**
 * LES WEBHOOKS DES BOUTIQUES WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 5), classe `signature-service` du registre.
 *
 * `POST /woocommerce/webhooks/:reception` : le chemin de réception opaque (32 caractères hexadécimaux, tiré au hasard
 * par boutique) trouve la boutique et son secret AVANT toute lecture du corps ; le HMAC du corps brut est vérifié
 * (`X-WC-Webhook-Signature`), sinon 401. Deux exceptions qui répondent 200 sans rien faire :
 *   - 🔴 le PING de création (un formulaire `webhook_id=<n>`, sans signature) : sans 2xx, WooCommerce refuse de créer le
 *     webhook (cas 1 de « À surveiller ») ; un analyseur de formulaire est posé pour cette seule route ;
 *   - une boutique coupée : ses webhooks restés chez elle ne doivent pas se faire désactiver en boucle.
 * Au lot 1, un événement signé est accusé et ignoré : le lot 2 le traite.
 */

type AvecCorpsBrut = FastifyRequest & { rawBody?: Buffer };

export interface WooWebhooksRouteDeps {
  boutiques: { parReception(reception: string): Promise<{ tenantId: string; etat: EtatBoutiqueWoo; secret: string } | null> };
  /** Durée de vie d'une entrée du cache des secrets. */
  cacheMs?: number;
  maintenant?: () => number;
}

const CACHE_MS = 60_000;
/** Au-delà, le cache se vide : des chemins inventés ne doivent pas remplir la mémoire. */
const CACHE_MAX = 10_000;
const RECEPTION = /^[a-f0-9]{32}$/;

export function registerWooWebhooks(app: FastifyInstance, deps: WooWebhooksRouteDeps): void {
  const maintenant = deps.maintenant ?? Date.now;
  const duree = deps.cacheMs ?? CACHE_MS;
  type Connue = { tenantId: string; etat: EtatBoutiqueWoo; secret: string } | null;
  const cache = new Map<string, { b: Connue; expire: number }>();
  const enCache = async (reception: string): Promise<Connue> => {
    const t = maintenant();
    const e = cache.get(reception);
    if (e && e.expire > t) return e.b;
    const b = await deps.boutiques.parReception(reception);
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(reception, { b, expire: t + duree });
    return b;
  };
  const refus = { error: 'signature invalide' };

  void app.register(async (portee) => {
    // Le ping de création arrive en formulaire : le corps est gardé brut, jamais interprété.
    portee.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'buffer', bodyLimit: 1024 }, (req, corps, fait) => {
      (req as AvecCorpsBrut).rawBody = corps as Buffer;
      fait(null, {});
    });

    portee.post('/woocommerce/webhooks/:reception', async (req, reply) => {
      const reception = (req.params as { reception?: unknown }).reception;
      const brut = (req as AvecCorpsBrut).rawBody;
      if (typeof reception !== 'string' || !RECEPTION.test(reception) || !brut) return reply.code(401).send(refus);
      const type = req.headers['content-type'];
      if (estPingWoo(brut, typeof type === 'string' ? type : undefined)) return reply.code(200).send({ recu: true });
      const entete = req.headers['x-wc-webhook-signature'];
      const connue = await enCache(reception);
      if (connue === null || !verifierSignatureWoo(brut, typeof entete === 'string' ? entete : undefined, connue.secret)) {
        return reply.code(401).send(refus);
      }
      // Relue sans cache : un rebranchement sur une autre adresse change le secret, et l'ancien ne doit pas passer pendant
      // la minute du cache (même règle que Shopify).
      const b = await deps.boutiques.parReception(reception);
      if (b === null || b.secret !== connue.secret || b.tenantId !== connue.tenantId) {
        cache.delete(reception);
        return reply.code(401).send(refus);
      }
      return reply.code(200).send({ recu: true });
    });
  });
}
