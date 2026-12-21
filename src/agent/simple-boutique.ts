import type { BoutiqueSimple } from './simple';

/**
 * LA BOUTIQUE PROPOSÉE D'OFFICE au mode Simple de l'agent IA (plan `2026-12-21-agent-ia-mode-simple.md`, tâche 2).
 *
 * Shopify d'abord, par son adresse PUBLIQUE (`lireDomainePublic`), avec repli sur le domaine myshopify quand Shopify ne la
 * rend pas ; puis WooCommerce, dont l'adresse enregistrée EST le site. Une boutique coupée n'est pas proposée : sa
 * connexion ne dit plus rien de sûr. Chaque lecture est au mieux, et c'est l'appelant qui décide d'un repli global.
 */
export interface DepsBoutiqueSimple {
  shopify: { acces(tenantId: string): Promise<{ domaine: string; clientId: string; secret: string; etat: 'connectee' | 'coupee' } | null> };
  /** `demanderJeton` (`src/shopify/connexion.ts`) : le jeton `client_credentials` de l'app, demandé à chaque usage. */
  jeton(domaine: string, clientId: string, secret: string): Promise<{ ok: true; jeton: string } | { ok: false }>;
  /** `lireDomainePublic` (`src/shopify/domaine-public.ts`). */
  domainePublic(acces: { domaine: string; jeton: string }): Promise<string | null>;
  woo: { lire(tenantId: string): Promise<{ adresse: string; etat: 'connectee' | 'coupee' } | null> };
}

export async function boutiqueDeLEspace(deps: DepsBoutiqueSimple, tenantId: string): Promise<BoutiqueSimple | null> {
  const shopify = await deps.shopify.acces(tenantId);
  if (shopify !== null && shopify.etat !== 'coupee') {
    const jeton = await deps.jeton(shopify.domaine, shopify.clientId, shopify.secret).catch(() => ({ ok: false as const }));
    const publique = jeton.ok ? await deps.domainePublic({ domaine: shopify.domaine, jeton: jeton.jeton }).catch(() => null) : null;
    return { plateforme: 'shopify', adresse: publique ?? `https://${shopify.domaine}` };
  }
  const woo = await deps.woo.lire(tenantId);
  if (woo !== null && woo.etat !== 'coupee') return { plateforme: 'woocommerce', adresse: woo.adresse };
  return null;
}
