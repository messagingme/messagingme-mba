import type { PoolClient } from 'pg';

/** Une table qui désigne une identité, et ce qu'il faut en savoir pour l'y remplacer. */
export interface Suivante {
  /** Les colonnes qui, avec l'identité, y font une clé unique. */
  cle?: readonly string[];
  /** Le filtre d'espace d'une table sans `tenant_id` (`$1` est l'espace, `x` la table). */
  espace?: string;
}

/**
 * Fait passer d'une identité à une autre les lignes d'un espace qui la désignent par `colonne`, dans la transaction de l'appelant. Une ligne
 * que la nouvelle identité a déjà (même clé unique) l'emporte : celle de l'ancienne s'efface.
 * ⚠️ Les noms de tables et de colonnes entrent tels quels dans la requête : des constantes du code, jamais une valeur reçue.
 */
export async function faireSuivre(
  q: Pick<PoolClient, 'query'>, tenantId: string, colonne: 'contact_id' | 'wa_id', tables: Readonly<Record<string, Suivante>>, ancienne: string, nouvelle: string,
): Promise<void> {
  for (const [table, { cle = [], espace = 'x.tenant_id = $1' }] of Object.entries(tables)) {
    const deja = cle.length === 0 ? '' : ` and not exists (select 1 from ${table} y where y.${colonne} = $3 and ${cle.map((c) => `y.${c} = x.${c}`).join(' and ')})`;
    await q.query(`update ${table} x set ${colonne} = $3 where ${espace} and x.${colonne} = $2${deja}`, [tenantId, ancienne, nouvelle]);
    if (cle.length > 0) await q.query(`delete from ${table} x where ${espace} and x.${colonne} = $2`, [tenantId, ancienne]);
  }
}
