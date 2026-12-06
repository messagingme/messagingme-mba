import type { FastifyInstance, FastifyRequest } from 'fastify';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import { estPingWoo, verifierSignatureWoo } from '../woocommerce/signature';
import { lireCommandeWoo, type CommandeWoo } from '../woocommerce/commande';
import type { ServiceWoo } from '../woocommerce/traitement';
import type { BoutiqueDeReception } from '../woocommerce/store.pg';

/**
 * LES WEBHOOKS DES BOUTIQUES WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 5), classe `signature-service` du registre.
 *
 * `POST /woocommerce/webhooks/:reception` : le chemin de réception opaque (32 caractères hexadécimaux, tiré au hasard
 * par boutique) trouve la boutique et son secret AVANT toute lecture du corps ; le HMAC du corps brut est vérifié
 * (`X-WC-Webhook-Signature`), sinon 401. Deux exceptions qui répondent 200 sans rien faire :
 *   - 🔴 le PING de création (un formulaire `webhook_id=<n>`, sans signature) : sans 2xx, WooCommerce refuse de créer le
 *     webhook (cas 1 de « À surveiller ») ; un analyseur de formulaire est posé pour cette seule route ;
 *   - une boutique coupée : ses webhooks restés chez elle ne doivent pas se faire désactiver en boucle.
 *
 * Lot 2 : un `order.created` ou `order.updated` signé est TRAITÉ DANS LA REQUÊTE (`traiterCommandeWoo`), comme chez
 * Shopify : l'envoi public n'existe que dans le processus de l'API. 🔴 LA RÉPONSE EST TOUJOURS 200 une fois la signature
 * vérifiée : WooCommerce ne réessaie jamais une livraison refusée, il la compte, et désactive le webhook après cinq refus
 * de suite. Un 503 ne ferait donc rien rejouer et finirait par couper la boutique ; ce qui n'a pas pu être servi (une
 * panne, une réservation tenue ailleurs) est repris par la relecture de sûreté, toutes les 15 minutes.
 */

type AvecCorpsBrut = FastifyRequest & { rawBody?: Buffer };

export interface WooWebhooksRouteDeps {
  boutiques: { parReception(reception: string): Promise<BoutiqueDeReception | null> };
  /** Le traitement d'une commande (`traiterCommandeWoo` lié à ses magasins par le câblage). */
  traiter(b: BoutiqueDeReception, commande: CommandeWoo): Promise<ServiceWoo[]>;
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
  type Connue = BoutiqueDeReception | null;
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
      const sujet = req.headers['x-wc-webhook-topic'];
      if (b.etat !== 'connectee' || (sujet !== 'order.created' && sujet !== 'order.updated')) return reply.code(200).send({ recu: true });
      let corps: unknown = null;
      try {
        corps = JSON.parse(brut.toString('utf8'));
      } catch {
        corps = null;
      }
      const commande = lireCommandeWoo(corps);
      if (commande === null) {
        // Un corps signé illisible : une trace, jamais un refus (cinq refus de suite désactiveraient le webhook).
        journaliser('warn', 'woocommerce_commande_illisible', { tenantId: b.tenantId, sujet });
        return reply.code(200).send({ recu: true });
      }
      try {
        const issues = await deps.traiter(b, commande);
        if (issues.some((i) => i.issue === 'a_reessayer')) journaliser('info', 'woocommerce_commande_a_reprendre', { tenantId: b.tenantId, sujet });
      } catch (err) {
        // Une panne (la base) : 200 quand même, la relecture reprendra la commande (cinq refus désactiveraient le webhook).
        journaliser('error', 'woocommerce_commande_en_panne', { tenantId: b.tenantId, sujet, erreur: messageDe(err) });
      }
      return reply.code(200).send({ recu: true });
    });
  });
}
