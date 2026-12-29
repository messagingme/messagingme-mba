import type { Pool } from 'pg';
import { AJOUTE_AU_COMPTE_SQL } from './sql';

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
   * Un ajout sans date (aucun magasin n'en écrit) passe avant les autres, pour que le rang reste total.
   */
  async rang(tenantId: string): Promise<number> {
    const r = await this.pool.query<{ rang: number }>(
      `select (select count(*) from tenants v
                where ${AJOUTE_AU_COMPTE_SQL('v', 't.compte_id')}
                  and (coalesce(v.compte_ajoute_le, '-infinity'), v.id) <= (coalesce(t.compte_ajoute_le, '-infinity'), t.id))::int as rang
         from tenants t
        where t.id = $1 and t.compte_id is not null`,
      [tenantId],
    );
    return r.rows[0]?.rang ?? 0;
  }
}
