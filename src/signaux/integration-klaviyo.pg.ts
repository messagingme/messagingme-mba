import type { Pool } from 'pg';
import type { CauseRefusSignauxKlaviyo } from '../klaviyo/bornes';

/**
 * LE RÉGLAGE DE LA REMONTÉE VERS KLAVIYO (lot C, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-c-signaux.md`,
 * migration 0344), sur la ligne du branchement Klaviyo du lot B (`integration_klaviyo`), comme celui de Batch sur la sienne
 * (`integration-batch.pg.ts`). Le branchement lui-même (la clé, les segments) appartient au magasin du lot B
 * (`src/klaviyo/klaviyo.pg.ts`), qui lève aussi le refus d'ici quand une clé neuve arrive.
 *
 * 🔴 La clé ne sort jamais en clair : `reglage` la rend CHIFFRÉE, au seul worker qui pousse.
 * 🔴 L'OFFRE : la remontée ne vit qu'en Pro et au-delà (la carte, la fonction `console`). Un espace retombé en Free n'a plus la
 * carte pour l'éteindre : elle s'y éteint d'elle-même (`espacesActifs` et `reglage`, comme `dues` du lot B).
 * ⚠️ `maj_le` n'est pas touché ici : c'est le pouls de la synchronisation des segments (`synchroVivante`), qu'un geste
 * sur l'interrupteur ferait passer pour vivante.
 * 🔴 `tenant_id = $1` sur chaque requête qui sert un espace (le rôle de l'application contourne la RLS). UNE lecture
 * transverse, nommée : `espacesActifs`, qui alimente le cache de l'émetteur et exclut un espace dont la remontée est
 * suspendue.
 */

export type { CauseRefusSignauxKlaviyo };

/** Ce que le travail de la file relit à chaque job : l'espace a pu tout changer depuis l'émission. */
export interface ReglageSignauxKlaviyo {
  cleChiffree: string;
  actifs: boolean;
  resume: boolean;
  refus: CauseRefusSignauxKlaviyo | null;
}

export class PgSignauxKlaviyoStore {
  constructor(private readonly pool: Pool) {}

  async reglage(tenantId: string): Promise<ReglageSignauxKlaviyo | null> {
    const r = await this.pool.query<{ cle_chiffree: string; signaux: boolean; signaux_resume: boolean; signaux_refus: CauseRefusSignauxKlaviyo | null }>(
      `select cle_chiffree, signaux and offre_de_l_espace(tenant_id) <> 'base' as signaux, signaux_resume, signaux_refus
         from integration_klaviyo where tenant_id = $1`,
      [tenantId],
    );
    const l = r.rows[0];
    return l ? { cleChiffree: l.cle_chiffree, actifs: l.signaux, resume: l.signaux_resume, refus: l.signaux_refus } : null;
  }

  /**
   * Le geste du marchand : l'interrupteur et l'option du résumé. `false` : Klaviyo n'est pas branché, rien n'est écrit.
   * Ne lève pas une suspension : seule une clé neuve le fait (`PgKlaviyoStore.brancher`).
   */
  async regler(tenantId: string, r: { actifs: boolean; resume: boolean }): Promise<boolean> {
    const res = await this.pool.query(
      `update integration_klaviyo set signaux = $2, signaux_resume = $3 where tenant_id = $1`,
      [tenantId, r.actifs, r.resume],
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Klaviyo a refusé un événement en 401 ou 403 : la remontée s'arrête, une fois, jusqu'à une clé neuve. Seulement pour LA
   * clé refusée (comme `PgKlaviyoStore.refuserCle`) : une clé collée entre la lecture du réglage et le refus n'est pas
   * suspendue.
   */
  async suspendre(tenantId: string, cause: CauseRefusSignauxKlaviyo, cleChiffree: string): Promise<void> {
    await this.pool.query(
      `update integration_klaviyo set signaux_refus = $2, signaux_refus_le = now()
        where tenant_id = $1 and cle_chiffree = $3 and signaux_refus is null`,
      [tenantId, cause, cleChiffree],
    );
  }

  /** Les comptes d'un job allé jusqu'au bout : événements acceptés, signaux sans profil. Une date ne bouge qu'avec son compte. */
  async noter(tenantId: string, n: { envoyes: number; sansProfil: number }): Promise<void> {
    if (n.envoyes <= 0 && n.sansProfil <= 0) return;
    await this.pool.query(
      `update integration_klaviyo set
         signaux_envoyes = signaux_envoyes + $2,
         signaux_envoyes_le = case when $2 > 0 then now() else signaux_envoyes_le end,
         signaux_sans_profil = signaux_sans_profil + $3,
         signaux_sans_profil_le = case when $3 > 0 then now() else signaux_sans_profil_le end
       where tenant_id = $1`,
      [tenantId, Math.max(0, n.envoyes), Math.max(0, n.sansProfil)],
    );
  }

  /**
   * 🔴 LA RÈGLE D'IDENTITÉ DE KLAVIYO : le profil Klaviyo de la fiche, lu dans `klaviyo_profils` (relié par la
   * synchronisation des segments du lot B), le dernier vu s'il y en a plusieurs. `null` : la fiche n'a pas de profil connu,
   * et son signal ne part pas. Jamais un téléphone ni un e-mail : ils feraient créer un profil chez Klaviyo, qui facture au
   * profil actif.
   */
  async profilDeLaFiche(tenantId: string, contactId: string): Promise<string | null> {
    const r = await this.pool.query<{ profile_id: string }>(
      `select profile_id from klaviyo_profils where tenant_id = $1 and contact_id = $2 order by vu_le desc, profile_id limit 1`,
      [tenantId, contactId],
    );
    return r.rows[0]?.profile_id ?? null;
  }

  /** LA lecture transverse : les espaces dont la remontée est allumée, non suspendue, et que leur offre porte. */
  async espacesActifs(): Promise<Set<string>> {
    const r = await this.pool.query<{ tenant_id: string }>(
      `select tenant_id from integration_klaviyo where signaux and signaux_refus is null and offre_de_l_espace(tenant_id) <> 'base'`,
    );
    return new Set(r.rows.map((l) => l.tenant_id));
  }
}
