import { describe, it, expect } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
import { buildServer } from '../src/server';
import { FakeQueue } from './fake-queue';
import type { WooPubliquesRouteDeps } from '../src/http/woocommerce-publiques';
import type { WooWebhooksRouteDeps } from '../src/http/woocommerce-webhooks';
import type { IssueReception } from '../src/woocommerce/store.pg';

/**
 * Les adresses publiques du branchement WooCommerce (plan 2026-12-05, lot 1, tâche 5) : le retour de WooCommerce, la page
 * de retour de Claude Code, et la réception des webhooks (cas 1 de « À surveiller » : le ping de création).
 */
const T = '11111111-1111-4111-8111-111111111111';
const RECEPTION = 'a'.repeat(32);
const SECRET = 'secret-des-webhooks';
const JETON = 'J'.repeat(43);

function monter(o: { issue?: IssueReception; etat?: 'connectee' | 'coupee'; secrets?: string[]; traitementLeve?: boolean; traitementPanne?: boolean } = {}) {
  const journal = { recues: [] as string[], enfiles: [] as unknown[], lectures: 0, traitees: [] as Array<{ tenantId: string; adresse: string; id: number }> };
  const publiques: WooPubliquesRouteDeps = {
    retour: {
      store: {
        recevoirAutorisation: async (empreinte) => { journal.recues.push(empreinte); return o.issue ?? { issue: 'recue', tenantId: T }; },
        finirAutorisation: async () => {},
      },
      enfiler: async (job) => { journal.enfiles.push(job); },
    },
  };
  const webhooks: WooWebhooksRouteDeps = {
    boutiques: {
      parReception: async (r) => {
        journal.lectures += 1;
        const secret = o.secrets ? o.secrets[Math.min(journal.lectures - 1, o.secrets.length - 1)]! : SECRET;
        return r === RECEPTION
          ? { tenantId: T, adresse: 'https://boutique.exemple.fr', etat: o.etat ?? 'connectee', secret, commandesDepuis: 0 }
          : null;
      },
    },
    traiter: async (b, commande) => {
      journal.traitees.push({ tenantId: b.tenantId, adresse: b.adresse, id: commande.id });
      if (o.traitementLeve) return [{ automation: 'commande_payee', issue: 'a_reessayer' }];
      if (o.traitementPanne) throw new Error('base indisponible');
      return [];
    },
  };
  const app = buildServer({ queue: new FakeQueue(), woocommercePubliques: publiques, woocommerceWebhooks: webhooks });
  return { app, journal };
}

const signer = (corps: string, secret = SECRET) => createHmac('sha256', secret).update(corps).digest('base64');
const COMMANDE = JSON.stringify({ id: 1234, status: 'processing', total: '42.00', billing: { phone: '+33612345678' } });

describe('POST /woocommerce/webhooks/:reception', () => {
  it('🔴 le ping de création : un formulaire sans signature reçoit 200, sans rien lire en base', async () => {
    const { app, journal } = monter();
    const r = await app.inject({
      method: 'POST', url: `/woocommerce/webhooks/${RECEPTION}`, payload: 'webhook_id=17',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(r.statusCode).toBe(200);
    expect(journal.lectures).toBe(0);
  });

  it('un événement signé avec le secret de la boutique : 200 ; une boutique coupée aussi, sans rien traiter', async () => {
    for (const etat of ['connectee', 'coupee'] as const) {
      const { app, journal } = monter({ etat });
      const r = await app.inject({
        method: 'POST', url: `/woocommerce/webhooks/${RECEPTION}`, payload: COMMANDE,
        headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': signer(COMMANDE), 'x-wc-webhook-topic': 'order.updated' },
      });
      expect(r.statusCode).toBe(200);
      expect(journal.traitees, etat).toEqual(etat === 'connectee' ? [{ tenantId: T, adresse: 'https://boutique.exemple.fr', id: 1234 }] : []);
    }
  });

  it('🔴 lot 2 : seuls order.created et order.updated se traitent ; un corps illisible ou une panne répondent quand même 200', async () => {
    const envoyer = (app: Awaited<ReturnType<typeof monter>>['app'], sujet: string, corps = COMMANDE) => app.inject({
      method: 'POST', url: `/woocommerce/webhooks/${RECEPTION}`, payload: corps,
      headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': signer(corps), 'x-wc-webhook-topic': sujet },
    });
    const { app, journal } = monter();
    for (const sujet of ['order.created', 'order.updated', 'order.deleted', 'product.updated']) {
      expect((await envoyer(app, sujet)).statusCode, sujet).toBe(200);
    }
    expect(journal.traitees.map((t) => t.id)).toEqual([1234, 1234]);
    expect((await envoyer(app, 'order.updated', JSON.stringify({ id: 'x' }))).statusCode).toBe(200);
    expect((await envoyer(app, 'order.updated', '{pas du json')).statusCode).toBe(200);
    expect(journal.traitees).toHaveLength(2);
    // WooCommerce ne réessaie pas : un 503 ne rejouerait rien et compterait vers la désactivation du webhook.
    const panne = monter({ traitementLeve: true });
    expect((await envoyer(panne.app, 'order.updated')).statusCode).toBe(200);
    // Une panne qui lève (la base) aussi : la relecture reprendra la commande.
    const leve = monter({ traitementPanne: true });
    expect((await envoyer(leve.app, 'order.updated')).statusCode).toBe(200);
  });

  it('🔴 401 : signature absente ou fausse, chemin inconnu ou mal formé, formulaire qui n’est pas un ping', async () => {
    const { app } = monter();
    const cas = [
      { url: `/woocommerce/webhooks/${RECEPTION}`, headers: { 'content-type': 'application/json' }, payload: COMMANDE },
      { url: `/woocommerce/webhooks/${RECEPTION}`, headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': signer(COMMANDE, 'autre') }, payload: COMMANDE },
      { url: `/woocommerce/webhooks/${'b'.repeat(32)}`, headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': signer(COMMANDE) }, payload: COMMANDE },
      { url: '/woocommerce/webhooks/court', headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': signer(COMMANDE) }, payload: COMMANDE },
      { url: `/woocommerce/webhooks/${RECEPTION}`, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: 'webhook_id=17&x=1' },
    ];
    for (const c of cas) {
      expect((await app.inject({ method: 'POST', ...c })).statusCode, c.url).toBe(401);
    }
  });

  it('🔴 un secret changé depuis (rebranchement sur une autre adresse) : l’ancien ne passe pas, même pendant le cache', async () => {
    // La première lecture (celle qui remplit le cache) rend l'ancien secret, qui vérifie ; la relecture sans cache rend le
    // nouveau : c'est elle qui refuse.
    const { app, journal } = monter({ secrets: [SECRET, 'nouveau'] });
    const r = await app.inject({
      method: 'POST', url: `/woocommerce/webhooks/${RECEPTION}`, payload: COMMANDE,
      headers: { 'content-type': 'application/json', 'x-wc-webhook-signature': signer(COMMANDE) },
    });
    expect(r.statusCode).toBe(401);
    expect(journal.lectures).toBe(2);
  });
});

describe('POST /woocommerce/autorisation', () => {
  const corps = { key_id: 1, user_id: JETON, consumer_key: 'ck_x', consumer_secret: 'cs_x', key_permissions: 'read_write' };

  it('🔴 un jeton vivant : 200 et la finalisation en file ; un jeton servi : 401, rien en file', async () => {
    const ok = monter();
    expect((await ok.app.inject({ method: 'POST', url: '/woocommerce/autorisation', payload: corps })).statusCode).toBe(200);
    expect(ok.journal.recues).toEqual([createHash('sha256').update(JETON).digest('hex')]);
    expect(ok.journal.enfiles).toEqual([{ tenantId: T, empreinte: createHash('sha256').update(JETON).digest('hex') }]);
    const deja = monter({ issue: { issue: 'deja' } });
    expect((await deja.app.inject({ method: 'POST', url: '/woocommerce/autorisation', payload: corps })).statusCode).toBe(401);
    expect(deja.journal.enfiles).toEqual([]);
  });

  it('un corps illisible : 400', async () => {
    const { app } = monter();
    expect((await app.inject({ method: 'POST', url: '/woocommerce/autorisation', payload: { user_id: JETON } })).statusCode).toBe(400);
  });
});

describe('GET /woocommerce/retour', () => {
  it('une page statique selon success, jamais le jeton, jamais en cache', async () => {
    const { app } = monter();
    const ok = await app.inject({ method: 'GET', url: `/woocommerce/retour?success=1&user_id=${JETON}` });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['content-type']).toContain('text/html');
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.body).toContain('Votre boutique est branchée');
    expect(ok.body).not.toContain(JETON);
    const non = await app.inject({ method: 'GET', url: '/woocommerce/retour?success=0' });
    expect(non.body).toContain('Le branchement n’a pas abouti');
  });
});
