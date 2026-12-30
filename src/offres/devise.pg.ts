import type { Pool } from 'pg';
import type { Devise } from '../../web/lib/partage/devises';

/** Un abonnement Stripe vit : Stripe refuserait une autre devise au même client (éprouvé le 2026-12-25). */
export const ABONNE = `(exists (select 1 from abonnements_offre a where a.tenant_id = t.id and a.fini_le is null)
  or exists (select 1 from abonnements_numero n where n.tenant_id = t.id and n.statut <> 'resilie')
  or exists (select 1 from options_credit_whatsapp o where o.tenant_id = t.id and o.fini_le is null)
  or exists (select 1 from packs_contacts_business p where p.tenant_id = t.id and p.fini_le is null))`;
/** Une agence, ou l'espace d'un de ses clients : leur crédit prépayé est tenu en euros. */
export const EN_AGENCE = `(t.agence_id is not null or exists (select 1 from agences g where g.tenant_id = t.id))`;

export interface DeviseDeLEspace {
  /** La devise où l'espace lit ses prix et paie ses abonnements. */
  devise: Devise;
  /** Elle ne se change plus : un abonnement vit, ou l'espace relève d'une agence. */
  figee: boolean;
}

/**
 * LA DEVISE DES ABONNEMENTS D'UN ESPACE (migration 0392, `tenants.devise`). Le pays du premier visiteur la propose, la
 * personne peut en changer, et un abonnement vivant la fige. `null` en base se lit « euro » : les abonnés d'avant paient en
 * euros. Les recharges n'en dépendent pas : elles restent en euros.
 */
export class PgDevisesStore {
  /** `enVente` : `DEVISES_EN_VENTE`. Une devise retirée de la vente ne sert plus qu'à ceux qui y sont abonnés. */
  constructor(private readonly pool: Pool, readonly enVente: readonly Devise[]) {}

  async lire(tenantId: string): Promise<DeviseDeLEspace> {
    const r = await this.pool.query<{ devise: Devise | null; abonne: boolean; en_agence: boolean }>(
      `select t.devise, ${ABONNE} as abonne, ${EN_AGENCE} as en_agence from tenants t where t.id = $1::uuid`, [tenantId],
    );
    const l = r.rows[0];
    if (l?.abonne) return { devise: l.devise ?? 'eur', figee: true };
    if (!l || l.en_agence) return { devise: 'eur', figee: true };
    return { devise: l.devise !== null && this.enVente.includes(l.devise) ? l.devise : 'eur', figee: false };
  }

  /**
   * Retient une devise en vente, sauf si elle est figée. Proposée (`choisie` faux), elle ne remplit qu'un vide, et jamais chez
   * un espace qui a déjà vu ses prix en euros : un essai pris, un client Stripe, une offre posée dans `/ops`. Choisie, elle remplace. L'appelant a
   * vérifié qu'elle est en vente. `changee` : cet appel l'a écrite.
   */
  async retenir(tenantId: string, devise: Devise, choisie: boolean): Promise<DeviseDeLEspace & { changee: boolean }> {
    const r = await this.pool.query(
      `update tenants t set devise = $2
        where t.id = $1::uuid and t.devise is distinct from $2 and not ${ABONNE} and not ${EN_AGENCE}
          and ($3::boolean or (t.devise is null and t.essai_formule is null and not t.offre_business and not t.offre_entreprise
            and not exists (select 1 from stripe_clients c where c.tenant_id = t.id)))`,
      [tenantId, devise, choisie],
    );
    return { ...await this.lire(tenantId), changee: (r.rowCount ?? 0) > 0 };
  }

  /**
   * 🔴 La devise de l'abonnement que Stripe confirme l'emporte : une page ouverte en dollars, puis payée après un changement
   * de choix, laisserait sinon un espace en euros avec un abonnement en dollars.
   */
  async suivre(tenantId: string, devise: Devise): Promise<void> {
    await this.pool.query('update tenants set devise = $2 where id = $1::uuid and devise is distinct from $2', [tenantId, devise]);
  }
}
