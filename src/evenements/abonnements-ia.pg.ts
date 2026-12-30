import type { Pool } from 'pg';
import { enTransaction } from '../db/transaction';
import { verrouillerAutorisationVivante } from '../oauth/store.pg';
import { serviSql } from './store.pg';
import { ESPACES_COMPTES_SQL } from '../comptes/sql';

/**
 * Les abonnements d'une IA connectée (`adresses_evenements`, colonnes de 0395). `tenant_id` sur chaque requête : c'est le seul
 * contrôle d'isolation. Ce qui les distribue et les envoie vit dans `store.pg.ts`, avec les adresses ordinaires ; ce qui les
 * écrit vit ici.
 */
export interface AbonnementAPoser {
  /** Dérivé du compte, de l'adresse, de l'événement et du filtre : le même abonnement redemandé retombe sur sa ligne. */
  id: string;
  autorisationId: string;
  url: string;
  evenement: string;
  filtre: Readonly<Record<string, unknown>>;
  secretChiffre: string;
  /** L'ancien secret, qui signe encore un moment : seulement quand le secret vient de changer. */
  precedent: { secretChiffre: string; jusqua: Date } | null;
  expireLe: Date;
}

export class PgAbonnementsIaStore {
  constructor(private readonly pool: Pool) {}

  /** Le secret en place, chiffré ; `null` : cet abonnement n'existe pas dans cet espace. */
  async lire(tenantId: string, id: string): Promise<{ secretChiffre: string } | null> {
    const res = await this.pool.query<{ secret_chiffre: string }>(
      `select secret_chiffre from adresses_evenements where tenant_id = $1 and id = $2 and ia_evenement is not null`,
      [tenantId, id],
    );
    return res.rows[0] ? { secretChiffre: res.rows[0].secret_chiffre } : null;
  }

  /** Les abonnements servis du COMPTE de l'espace (`ESPACES_COMPTES_SQL`), `sauf` à part (celui qu'on renouvelle ne se compte pas lui-même). */
  async compter(tenantId: string, sauf: string): Promise<number> {
    const res = await this.pool.query<{ n: number }>(
      `select count(*)::int as n from adresses_evenements a
        where a.tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')}) and a.ia_evenement is not null and a.id <> $2 and ${serviSql('a')}`,
      [tenantId, sauf],
    );
    return res.rows[0]?.n ?? 0;
  }

  /**
   * Pose ou renouvelle un abonnement. 🔴 L'autorisation se verrouille dans la transaction (`verrouillerAutorisationVivante`,
   * comme une adresse créée par une application) : `false` dit qu'elle vient d'être révoquée, rien n'est écrit. Une
   * personne qui a reconnecté son IA garde sa ligne, rattachée à la nouvelle autorisation.
   */
  async poser(tenantId: string, a: AbonnementAPoser): Promise<boolean> {
    return enTransaction(this.pool, async (client) => {
      if (!(await verrouillerAutorisationVivante(client, tenantId, a.autorisationId))) return false;
      const res = await client.query(
        `insert into adresses_evenements (id, tenant_id, url, types, secret_chiffre, oauth_autorisation_id, ia_evenement, ia_arguments, expire_le)
         values ($1, $2, $3, array[$4::text], $5, $6, $4, $7::jsonb, $8)
         on conflict (id) do update set
           secret_chiffre = excluded.secret_chiffre,
           secret_precedent_chiffre = coalesce($9::text, adresses_evenements.secret_precedent_chiffre),
           secret_precedent_jusqua = coalesce($10::timestamptz, adresses_evenements.secret_precedent_jusqua),
           oauth_autorisation_id = excluded.oauth_autorisation_id, expire_le = excluded.expire_le, active = true, maj_le = now()
         where adresses_evenements.tenant_id = $2 and adresses_evenements.ia_evenement is not null`,
        [
          a.id, tenantId, a.url, a.evenement, a.secretChiffre, a.autorisationId, JSON.stringify(a.filtre), a.expireLe,
          a.precedent?.secretChiffre ?? null, a.precedent?.jusqua ?? null,
        ],
      );
      return (res.rowCount ?? 0) > 0;
    });
  }

  /** Résilier emporte le journal de l'abonnement (cascade) : ses envois en attente deviennent périmés. */
  async retirer(tenantId: string, id: string): Promise<boolean> {
    const res = await this.pool.query(
      `delete from adresses_evenements where tenant_id = $1 and id = $2 and ia_evenement is not null`, [tenantId, id],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /** La purge (worker) : échus depuis une semaine, ou dont l'autorisation n'existe plus. Leur journal part avec eux. */
  async purger(): Promise<number> {
    const res = await this.pool.query(
      `delete from adresses_evenements where ia_evenement is not null
         and (expire_le < now() - interval '7 days' or oauth_autorisation_id is null)`,
    );
    return res.rowCount ?? 0;
  }
}
