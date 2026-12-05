import type { FastifyInstance } from 'fastify';
import { recevoirRetour, type DepsRetourWoo } from '../woocommerce/gestion';

/**
 * LES DEUX ADRESSES PUBLIQUES DU BRANCHEMENT WOOCOMMERCE (plan 2026-12-05, lot 1, tâche 5), classe `anonyme` du registre :
 *   - `POST /woocommerce/autorisation` : le retour de WooCommerce, qui y poste les clés après le clic « Approuver ».
 *     🔴 L'AUTORITÉ EST LE JETON À USAGE UNIQUE du corps (`user_id`), lié à un espace et à une adresse : sans lui, rien
 *     n'est gardé (`recevoirRetour`). Aucune session : c'est le serveur de la boutique qui appelle, pas un navigateur.
 *   - `GET /woocommerce/retour` : la page où WordPress ramène le marchand venu de Claude Code (une Free n'a pas de
 *     console). STATIQUE : elle ne lit que `success`, jamais le jeton, et ne dit rien d'un espace.
 */

export interface WooPubliquesRouteDeps {
  retour: DepsRetourWoo;
}

const PAGE = (titre: string, texte: string): string => `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${titre}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#111;line-height:1.5}h1{font-size:1.4rem}</style>
</head><body><h1>${titre}</h1><p>${texte}</p></body></html>`;

export const PAGE_REUSSIE = PAGE(
  'Votre boutique est branchée',
  'WordPress a donné l’accès à Messaging Me. Revenez à Claude Code : il vérifie le branchement et vous dit la suite.',
);
export const PAGE_ECHOUEE = PAGE(
  'Le branchement n’a pas abouti',
  'L’accès n’a pas été donné, ou le lien avait expiré. Revenez à Claude Code et demandez un nouveau lien.',
);

export function registerWooPubliques(app: FastifyInstance, deps: WooPubliquesRouteDeps): void {
  app.post('/woocommerce/autorisation', async (req, reply) => {
    const statut = await recevoirRetour(deps.retour, req.body);
    return reply.code(statut).send(statut === 200 ? { recu: true } : { error: 'autorisation refusée' });
  });

  app.get('/woocommerce/retour', async (req, reply) => {
    const succes = (req.query as { success?: unknown } | null)?.success === '1';
    return reply
      .code(200)
      .header('content-type', 'text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .send(succes ? PAGE_REUSSIE : PAGE_ECHOUEE);
  });
}
