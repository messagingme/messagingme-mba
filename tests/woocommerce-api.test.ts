import { describe, it, expect } from 'vitest';
import { AdresseInterdite } from '../src/lib/connexion-publique';
import {
  creerWebhook, lienAutorisation, lireReglages, listerNosWebhooks, reactiverWebhook, sonderBoutique, supprimerWebhook, type ClesWoo,
} from '../src/woocommerce/api';

/**
 * Le client de l'API REST d'une boutique WooCommerce (plan 2026-12-05, lot 1, tâche 2 ; cas 4 et 5 de « À surveiller »),
 * éprouvé sur un faux `fetch` : chaque appel est noté, chaque réponse est écrite par le test.
 */
const ADRESSE = 'https://boutique.exemple.fr';
const CLES: ClesWoo = { cle: 'ck_1234', secret: 'cs_5678' };

type Appel = { url: string; init: RequestInit };
function fauxFetch(repondre: (url: URL, init: RequestInit, n: number) => Response | Promise<Response>) {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    return repondre(new URL(String(url)), init ?? {}, appels.length);
  }) as typeof fetch;
  return { f, appels };
}
const json = (corps: unknown, status = 200, entetes: Record<string, string> = {}) =>
  new Response(JSON.stringify(corps), { status, headers: { 'content-type': 'application/json', ...entetes } });
const INDEX = { name: 'Ma boutique', namespaces: ['wp/v2', 'wc/v3', 'wc-analytics'] };

describe('sonderBoutique', () => {
  it('rend le nom du site quand l’index annonce wc/v3, sans aucune clé', async () => {
    const { f, appels } = fauxFetch(() => json(INDEX));
    expect(await sonderBoutique(ADRESSE, f)).toEqual({ ok: true, adresse: ADRESSE, nom: 'Ma boutique' });
    expect(appels[0]!.url).toBe(`${ADRESSE}/wp-json/?_fields=name,namespaces`);
    expect(appels[0]!.init.redirect).toBe('manual');
    expect(new Headers(appels[0]!.init.headers).get('authorization')).toBeNull();
  });

  it('suit UNE redirection vers l’adresse canonique, et c’est elle qui est rendue', async () => {
    const { f, appels } = fauxFetch((u) => (u.hostname === 'boutique.exemple.fr'
      ? new Response(null, { status: 301, headers: { location: 'https://www.boutique.exemple.fr/wp-json/' } })
      : json(INDEX)));
    expect(await sonderBoutique(ADRESSE, f)).toEqual({ ok: true, adresse: 'https://www.boutique.exemple.fr', nom: 'Ma boutique' });
    expect(appels).toHaveLength(2);
  });

  it('🔴 une redirection vers un hôte interne n’est jamais suivie', async () => {
    const { f, appels } = fauxFetch(() => new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/wp-json/' } }));
    const r = await sonderBoutique(ADRESSE, f);
    expect(r.ok).toBe(false);
    expect(appels).toHaveLength(1);
  });

  it('🔴 un refus d’adresse interne à la connexion rend « interdite », sans lever', async () => {
    const { f } = fauxFetch(() => { throw new TypeError('fetch failed', { cause: new AdresseInterdite() }); });
    expect(await sonderBoutique(ADRESSE, f)).toMatchObject({ ok: false, cause: 'interdite' });
  });

  it('🔴 un index entier de plus de 1 Mo (une boutique qui ignore _fields) est lu ; au-delà de 8 Mo, refusé sans lever', async () => {
    const routes = Object.fromEntries(Array.from({ length: 15_000 }, (_, k) => [`/wc/v3/route-${k}`, { methods: ['GET'], args: { contexte: { type: 'string' } } }]));
    const gros = JSON.stringify({ ...INDEX, routes });
    expect(gros.length).toBeGreaterThan(1_000_000);
    expect(await sonderBoutique(ADRESSE, fauxFetch(() => new Response(gros, { status: 200 })).f)).toMatchObject({ ok: true, nom: 'Ma boutique' });
    const enorme = new Response(`{"namespaces":["wc/v3"],"x":"${'a'.repeat(9_000_000)}"}`, { status: 200 });
    expect(await sonderBoutique(ADRESSE, fauxFetch(() => enorme).f)).toMatchObject({ ok: false });
  });

  it('une API fermée aux visiteurs (401 ou 403 avant toute clé) le dit, sans parler d’une clé', async () => {
    for (const statut of [401, 403]) {
      const r = await sonderBoutique(ADRESSE, fauxFetch(() => json({ code: 'rest_forbidden' }, statut)).f);
      expect(r).toMatchObject({ ok: false, cause: 'permaliens' });
      expect(r.ok ? '' : r.message).toContain('refuse les visiteurs');
    }
  });

  it('dit quoi faire : pas d’API WordPress (permaliens), WordPress sans WooCommerce, panne', async () => {
    expect(await sonderBoutique(ADRESSE, fauxFetch(() => new Response('<html>', { status: 404 })).f)).toMatchObject({ ok: false, cause: 'permaliens' });
    expect(await sonderBoutique(ADRESSE, fauxFetch(() => json({ name: 'Blog', namespaces: ['wp/v2'] })).f)).toMatchObject({ ok: false, cause: 'absente' });
    expect(await sonderBoutique(ADRESSE, fauxFetch(() => new Response('<html>', { status: 200 })).f)).toMatchObject({ ok: false, cause: 'permaliens' });
    expect(await sonderBoutique(ADRESSE, fauxFetch(() => json({}, 503)).f)).toMatchObject({ ok: false, cause: 'panne' });
  });
});

describe('lireReglages', () => {
  it('lit la devise et l’e-mail de la boutique, avec la clé en en-tête basique', async () => {
    const { f, appels } = fauxFetch((u) => json({ value: u.pathname.endsWith('woocommerce_currency') ? 'EUR' : 'contact@boutique.exemple.fr' }));
    expect(await lireReglages(ADRESSE, CLES, f)).toEqual({ ok: true, devise: 'EUR', email: 'contact@boutique.exemple.fr' });
    expect(appels[0]!.url).toBe(`${ADRESSE}/wp-json/wc/v3/settings/general/woocommerce_currency`);
    expect(new Headers(appels[0]!.init.headers).get('authorization')).toBe(`Basic ${Buffer.from('ck_1234:cs_5678').toString('base64')}`);
  });

  it('🔴 un hébergeur qui retire l’en-tête : le second essai passe la clé en paramètres, en HTTPS', async () => {
    const { f, appels } = fauxFetch((u) => (u.searchParams.has('consumer_key')
      ? json({ value: u.pathname.endsWith('woocommerce_currency') ? 'EUR' : 'x@y.fr' })
      : json({ code: 'woocommerce_rest_cannot_view', message: 'Désolé' }, 401)));
    expect(await lireReglages(ADRESSE, CLES, f)).toMatchObject({ ok: true, devise: 'EUR' });
    const second = new URL(appels[1]!.url);
    expect(second.protocol).toBe('https:');
    expect(second.searchParams.get('consumer_key')).toBe('ck_1234');
    expect(second.searchParams.get('consumer_secret')).toBe('cs_5678');
    expect(new Headers(appels[1]!.init.headers).get('authorization')).toBeNull();
  });

  it('🔴 une clé fausse n’est essayée qu’une fois : WooCommerce l’a dit, rien en paramètres', async () => {
    const { f, appels } = fauxFetch(() => json({ code: 'woocommerce_rest_authentication_error' }, 401));
    expect(await lireReglages(ADRESSE, CLES, f)).toMatchObject({ ok: false, cause: 'cles' });
    expect(appels).toHaveLength(1);
  });

  it('403, 404 et un corps trop gros sont typés, jamais levés', async () => {
    expect(await lireReglages(ADRESSE, CLES, fauxFetch(() => json({ code: 'x' }, 403)).f)).toMatchObject({ ok: false, cause: 'droits' });
    expect(await lireReglages(ADRESSE, CLES, fauxFetch(() => json({ code: 'rest_no_route' }, 404)).f)).toMatchObject({ ok: false, cause: 'absente' });
    const enorme = new Response(`{"value":"${'a'.repeat(2_000_000)}"}`, { status: 200 });
    expect(await lireReglages(ADRESSE, CLES, fauxFetch(() => enorme).f)).toMatchObject({ ok: false, cause: 'panne' });
  });

  it('l’e-mail est facultatif, une devise mal formée devient nulle', async () => {
    const { f } = fauxFetch((u) => (u.pathname.endsWith('woocommerce_currency') ? json({ value: 'euro' }) : json({ code: 'x' }, 404)));
    expect(await lireReglages(ADRESSE, CLES, f)).toEqual({ ok: true, devise: null, email: null });
  });
});

describe('les webhooks', () => {
  const URL_NOTRE = 'https://api.messagingme.app/woocommerce/webhooks/' + 'a'.repeat(32);

  it('ne liste que les webhooks qui livrent à NOTRE adresse', async () => {
    const { f } = fauxFetch(() => json([
      { id: 1, topic: 'order.created', status: 'active', delivery_url: URL_NOTRE },
      { id: 2, topic: 'order.created', status: 'active', delivery_url: 'https://autre.exemple.com/hook' },
      { id: 3, topic: 'order.updated', status: 'disabled', delivery_url: URL_NOTRE },
      { pas: 'un webhook' },
    ]));
    expect(await listerNosWebhooks(ADRESSE, CLES, URL_NOTRE, f)).toEqual({
      ok: true, webhooks: [{ id: 1, topic: 'order.created', status: 'active' }, { id: 3, topic: 'order.updated', status: 'disabled' }],
    });
  });

  it('crée un webhook actif avec notre secret, et rend son identifiant', async () => {
    const { f, appels } = fauxFetch(() => json({ id: 42 }, 201));
    expect(await creerWebhook(ADRESSE, CLES, { nom: 'Messaging Me', topic: 'order.created', url: URL_NOTRE, secret: 's' }, f)).toEqual({ ok: true, id: 42 });
    expect(appels[0]!.init.method).toBe('POST');
    expect(JSON.parse(String(appels[0]!.init.body))).toEqual({ name: 'Messaging Me', topic: 'order.created', delivery_url: URL_NOTRE, secret: 's', status: 'active' });
  });

  it('réactive un webhook par un PUT de son statut', async () => {
    const { f, appels } = fauxFetch(() => json({ id: 7, status: 'active' }));
    expect(await reactiverWebhook(ADRESSE, CLES, 7, f)).toEqual({ ok: true });
    expect(appels[0]!.init.method).toBe('PUT');
    expect(JSON.parse(String(appels[0]!.init.body))).toEqual({ status: 'active' });
  });

  it('supprime de force ; un webhook déjà parti (404) est un succès', async () => {
    const { f, appels } = fauxFetch((_u, _i, n) => (n === 1 ? json({ id: 7 }) : json({ code: 'woocommerce_rest_webhook_invalid_id' }, 404)));
    expect(await supprimerWebhook(ADRESSE, CLES, 7, f)).toEqual({ ok: true });
    expect(await supprimerWebhook(ADRESSE, CLES, 7, f)).toEqual({ ok: true });
    expect(appels[0]!.url).toBe(`${ADRESSE}/wp-json/wc/v3/webhooks/7?force=true`);
    expect(appels[0]!.init.method).toBe('DELETE');
  });
});

describe('lienAutorisation', () => {
  it('mène à l’écran « Approuver » en lecture et écriture, le jeton en user_id', () => {
    const lien = new URL(lienAutorisation({
      adresse: 'https://exemple.fr/boutique', nomApp: 'Messaging Me, espace « Démo »', jeton: 'jeton123',
      retour: 'https://api.messagingme.app/woocommerce/retour', rappel: 'https://api.messagingme.app/woocommerce/autorisation',
    }));
    expect(`${lien.origin}${lien.pathname}`).toBe('https://exemple.fr/boutique/wc-auth/v1/authorize');
    expect(lien.searchParams.get('scope')).toBe('read_write');
    expect(lien.searchParams.get('user_id')).toBe('jeton123');
    expect(lien.searchParams.get('app_name')).toBe('Messaging Me, espace « Démo »');
    expect(lien.searchParams.get('callback_url')).toBe('https://api.messagingme.app/woocommerce/autorisation');
  });
});
