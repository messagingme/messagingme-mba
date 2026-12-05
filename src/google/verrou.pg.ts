import type { Pool } from 'pg';

/**
 * LE VERROU D'UNE SHEET (intégration Google Sheets, tâche 6 du plan `2026-12-04-integration-google-sheets.md`) : un verrou
 * consultatif par Sheet, TOUS ESPACES CONFONDUS (la clé ne nomme que la Sheet), tenu le temps de lire la colonne de
 * repérage puis d'écrire. Il se PREND sans attendre (`pg_try_advisory_lock`) : déjà tenu, l'appelant reporte son travail,
 * plutôt que d'attendre en tenant une connexion du pool. Aucune requête ne passe par le pool pendant qu'il est tenu.
 */
export function verrouDeSheet(pool: Pool) {
  return async <T>(spreadsheetId: string, fn: () => Promise<T>): Promise<{ pris: true; valeur: T } | { pris: false }> => {
    const cle = `google-sheets:${spreadsheetId}`;
    const client = await pool.connect();
    try {
      const r = await client.query<{ pris: boolean }>('select pg_try_advisory_lock(hashtext($1)) as pris', [cle]);
      if (r.rows[0]?.pris !== true) return { pris: false };
      try {
        return { pris: true, valeur: await fn() };
      } finally {
        await client.query('select pg_advisory_unlock(hashtext($1))', [cle]);
      }
    } finally {
      client.release();
    }
  };
}
