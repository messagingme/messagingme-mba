import type { Pool } from 'pg';
import { langueOuFrancais, type Langue } from '../../web/lib/partage/langues';

/** La langue des e-mails d'une personne de CET espace (`identities.langue`), français à défaut : pour un e-mail hors du catalogue. */
export async function langueDeLaPersonne(pool: Pool, tenantId: string, userId: string | null): Promise<Langue> {
  if (userId === null) return 'fr';
  const { rows } = await pool.query<{ langue: string }>(
    `select i.langue from users u join identities i on i.id = u.identity_id where u.id = $2::uuid and u.tenant_id = $1`, [tenantId, userId],
  );
  return langueOuFrancais(rows[0]?.langue);
}
