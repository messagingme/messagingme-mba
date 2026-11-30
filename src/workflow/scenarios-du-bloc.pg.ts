import type { Pool } from 'pg';

/**
 * LES SCÉNARIOS DONT UN GRAPHE PORTE UN BLOC (lot 1 du CSM virtuel, B10, livraisons 7b et 7c) : un bloc d'un type donné
 * dont les données contiennent celles données (`@>`), les scénarios système mis à part. 🔴 Les TROIS graphes comptent :
 * celui en ligne (`graph`), celui qu'une publication programmée met en ligne à son heure sans nouveau clic
 * (`programmed_graph`), et le brouillon (`draft_graph`), dont la page de publication ne montre pas le contenu de ce que
 * le bloc désigne (relecture de la livraison 7b). Leurs noms, triés, pour la page du oui. 🔴 `tenant_id` d'abord : le même
 * identifiant ailleurs ne compte jamais. Sert le bloc « Envoi de mail » (`src/email/usages.pg.ts`) et le bloc
 * « Formulaire » (`PgFlowStore.scenariosQuiEnvoient`).
 */
export async function scenariosQuiPortent(
  pool: Pick<Pool, 'query'>, tenantId: string, bloc: { type: string; data: Readonly<Record<string, string>> },
): Promise<string[]> {
  const motif = JSON.stringify([bloc]);
  const r = await pool.query<{ name: string }>(
    `select name from workflows
      where tenant_id = $1 and systeme is null
        and (graph->'nodes' @> $2::jsonb or programmed_graph->'nodes' @> $2::jsonb or draft_graph->'nodes' @> $2::jsonb)
      order by lower(name), id`,
    [tenantId, motif],
  );
  return r.rows.map((l) => l.name);
}
