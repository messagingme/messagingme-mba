import { z } from 'zod';
import { API_VERSION_SHOPIFY } from './connexion';
import { fetchPublic } from '../lib/connexion-publique';
import { lireCorpsBorne } from '../lib/corps-borne';

const schemaDomaine = z.object({
  data: z.object({ shop: z.object({ primaryDomain: z.object({ url: z.string() }).nullish() }) }).nullish(),
});

/**
 * L'ADRESSE PUBLIQUE DE LA BOUTIQUE (`shop.primaryDomain.url`), celle que ses clients visitent, et non le domaine
 * `*.myshopify.com` de l'admin : le mode Simple de l'agent IA la propose d'office comme base de connaissance (plan
 * `2026-12-21-agent-ia-mode-simple.md`, tâche 2). Le parcours d'un site reste dans l'origine de son adresse de départ,
 * donc partir du domaine myshopify, qui redirige, ne lirait rien de la boutique.
 *
 * `null` sur TOUT échec (refus, statut, corps illisible, adresse non https) : l'appelant retombe sur le domaine myshopify.
 * Même appel que la lecture des droits de l'app (`commandes-lues.ts`).
 */
export async function lireDomainePublic(
  acces: { domaine: string; jeton: string }, appeler: typeof fetch = fetchPublic,
): Promise<string | null> {
  try {
    const res = await appeler(`https://${acces.domaine}/admin/api/${API_VERSION_SHOPIFY}/graphql.json`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-shopify-access-token': acces.jeton },
      body: JSON.stringify({ query: '{ shop { primaryDomain { url } } }' }),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status !== 200) return null;
    const corps = await lireCorpsBorne(res, 20_000);
    if (corps.trop_gros || corps.casse) return null;
    const lu = schemaDomaine.safeParse(JSON.parse(corps.texte));
    const url = lu.success ? lu.data.data?.shop.primaryDomain?.url : undefined;
    return url !== undefined && /^https:\/\/[^\s/]+/.test(url) ? url : null;
  } catch {
    return null;
  }
}
