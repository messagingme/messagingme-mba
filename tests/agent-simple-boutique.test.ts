import { describe, it, expect } from 'vitest';
import { boutiqueDeLEspace, type DepsBoutiqueSimple } from '../src/agent/simple-boutique';
import { lireDomainePublic } from '../src/shopify/domaine-public';

/** La boutique proposée d'office au mode Simple, et son adresse publique chez Shopify (plan du 2026-12-21, tâche 2). */
const SHOP: { domaine: string; clientId: string; secret: string; etat: 'connectee' | 'coupee' } = { domaine: 'lumiere.myshopify.com', clientId: 'c', secret: 's', etat: 'connectee' };

function deps(o: Partial<{ shopify: typeof SHOP | null; jetonOk: boolean; publique: string | null; woo: { adresse: string; etat: 'connectee' | 'coupee' } | null }> = {}): DepsBoutiqueSimple {
  return {
    shopify: { acces: async () => (o.shopify === undefined ? SHOP : o.shopify) },
    jeton: async () => (o.jetonOk === false ? { ok: false } : { ok: true, jeton: 'j' }),
    domainePublic: async () => (o.publique === undefined ? 'https://lumiere.example' : o.publique),
    woo: { lire: async () => (o.woo === undefined ? null : o.woo) },
  };
}

describe('la boutique du mode Simple', () => {
  it('Shopify : son adresse publique', async () => {
    expect(await boutiqueDeLEspace(deps(), 't1')).toEqual({ plateforme: 'shopify', adresse: 'https://lumiere.example' });
  });

  it('Shopify : retombe sur le domaine myshopify quand l’adresse publique ne se lit pas, ou que le jeton est refusé', async () => {
    const attendu = { plateforme: 'shopify', adresse: 'https://lumiere.myshopify.com' };
    expect(await boutiqueDeLEspace(deps({ publique: null }), 't1')).toEqual(attendu);
    expect(await boutiqueDeLEspace(deps({ jetonOk: false }), 't1')).toEqual(attendu);
  });

  it('une boutique Shopify coupée laisse passer WooCommerce ; une WooCommerce coupée, rien', async () => {
    const coupee = { ...SHOP, etat: 'coupee' as const };
    expect(await boutiqueDeLEspace(deps({ shopify: coupee, woo: { adresse: 'https://woo.example', etat: 'connectee' } }), 't1'))
      .toEqual({ plateforme: 'woocommerce', adresse: 'https://woo.example' });
    expect(await boutiqueDeLEspace(deps({ shopify: null, woo: { adresse: 'https://woo.example', etat: 'coupee' } }), 't1')).toBeNull();
    expect(await boutiqueDeLEspace(deps({ shopify: null }), 't1')).toBeNull();
  });
});

describe('l’adresse publique d’une boutique Shopify', () => {
  const ACCES = { domaine: 'lumiere.myshopify.com', jeton: 'j' };
  const repondre = (statut: number, corps: unknown): typeof fetch =>
    (async () => new Response(typeof corps === 'string' ? corps : JSON.stringify(corps), { status: statut })) as typeof fetch;

  it('rend primaryDomain.url', async () => {
    expect(await lireDomainePublic(ACCES, repondre(200, { data: { shop: { primaryDomain: { url: 'https://lumiere.example' } } } })))
      .toBe('https://lumiere.example');
  });

  it('rend null sur un refus, un corps illisible, une adresse absente ou non https, une panne réseau', async () => {
    expect(await lireDomainePublic(ACCES, repondre(401, {}))).toBeNull();
    expect(await lireDomainePublic(ACCES, repondre(200, '{pas du json'))).toBeNull();
    expect(await lireDomainePublic(ACCES, repondre(200, { data: { shop: { primaryDomain: null } } }))).toBeNull();
    expect(await lireDomainePublic(ACCES, repondre(200, { data: { shop: { primaryDomain: { url: 'http://lumiere.example' } } } }))).toBeNull();
    expect(await lireDomainePublic(ACCES, (async () => { throw new Error('réseau'); }) as typeof fetch)).toBeNull();
  });
});
