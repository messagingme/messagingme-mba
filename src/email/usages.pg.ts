import type { Pool } from 'pg';

/**
 * LES SCÉNARIOS QUI ENVOIENT PAR UNE BOÎTE OU PAR UN MODÈLE D'E-MAIL (lot 1 du CSM virtuel, B10, livraison 7b) : ceux dont
 * un graphe porte un bloc « Envoi de mail » qui les désigne, les scénarios système mis à part. 🔴 Les TROIS graphes
 * comptent : celui en ligne (`graph`), celui qu'une publication programmée met en ligne à son heure sans nouveau clic
 * (`programmed_graph`), et le brouillon (`draft_graph`), dont la page de publication ne montre pas le contenu du modèle
 * (relecture de la livraison 7b). Leurs noms, triés, pour la page du oui. 🔴 `tenant_id` d'abord : le même identifiant
 * ailleurs ne compte jamais.
 */
export async function scenariosQuiEnvoient(
  pool: Pool, tenantId: string, cible: { emailAccountId: string } | { templateId: string },
): Promise<string[]> {
  const motif = JSON.stringify([{ type: 'email', data: cible }]);
  const r = await pool.query<{ name: string }>(
    `select name from workflows
      where tenant_id = $1 and systeme is null
        and (graph->'nodes' @> $2::jsonb or programmed_graph->'nodes' @> $2::jsonb or draft_graph->'nodes' @> $2::jsonb)
      order by lower(name), id`,
    [tenantId, motif],
  );
  return r.rows.map((l) => l.name);
}
