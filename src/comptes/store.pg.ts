import type { Pool } from 'pg';
import { ESPACES_DU_COMPTE_SQL, RANG_DANS_LE_COMPTE_SQL } from './sql';

/**
 * LES COMPTES EN BASE (spec `docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md`, migration 0396) : ce que les
 * gardes lisent d'un espace dans son compte. Les écritures (ajouter un espace, en rattacher un) arrivent avec leurs gestes.
 */
export class PgComptesStore {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  /**
   * Le rang d'un espace dans son compte : 0 pour un principal, un espace seul ou inconnu ; pour un espace ajouté, sa place
   * parmi ceux du même principal, dans l'ordre de leur ajout puis de leur identifiant, à partir de 1. C'est lui que le gel
   * compare à la limite de numéros (`creerGelNumeros`). Servi par `tenants_compte_idx`.
   * Le texte est `RANG_DANS_LE_COMPTE_SQL`, que lisent aussi les espaces servis et le rang des personnes.
   */
  async rang(tenantId: string): Promise<number> {
    const r = await this.pool.query<{ rang: number }>(
      `select ${RANG_DANS_LE_COMPTE_SQL('t')}::int as rang from tenants t where t.id = $1`,
      [tenantId],
    );
    return r.rows[0]?.rang ?? 0;
  }

  /** Tous les espaces du compte d'un espace, gelés compris, lui-même pour un espace seul (ou inconnu). */
  async espacesDuCompte(tenantId: string): Promise<string[]> {
    const r = await this.pool.query<{ id: string }>(`select unnest(${ESPACES_DU_COMPTE_SQL('$1::uuid')}) as id`, [tenantId]);
    return r.rows.map((l) => l.id);
  }
}
