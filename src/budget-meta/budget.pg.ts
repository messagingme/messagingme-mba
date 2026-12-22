import type { Pool, PoolClient } from 'pg';
import type { CategorieMeta } from '../credit-whatsapp/grille';
import type { BudgetMeta } from './budget';

/**
 * LE MAGASIN DU BUDGET MENSUEL DES MESSAGES WHATSAPP (migration 0358, plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 2). Ses tables sont à lui : aucune requête de la ligne de crédit (`credit_whatsapp_provisions`) ne les lit.
 *
 * 🔴 LA RÉSERVATION EST UNE SEULE INSTRUCTION. Le compteur du mois et la réservation s'écrivent ensemble, et le montant ne
 * s'ajoute que s'il tient dans le budget (sous le verrou de ligne de l'`update`, deux envois simultanés ne passent pas sur le
 * même centime). Le compteur ne recule jamais d'un mois : une réservation d'un mois plus récent le remet à zéro, celle d'un
 * mois plus ancien (une horloge en retard au changement de mois) compte sur le mois courant du compteur.
 */
export interface ReservationBudget {
  tenantId: string;
  phoneNumberId: string;
  pays: string | null;
  categorie: CategorieMeta;
  montantMicroEur: number;
  /** Le mois de Paris de l'envoi ('AAAA-MM', `moisDeParis`). */
  mois: string;
}

export type IssueReservationBudget =
  | { ok: true; reservationId: string; avantMicroEur: number; apresMicroEur: number; montantBudgetMicroEur: number }
  | { ok: false; restantMicroEur: number }
  | { ok: false; sansBudget: true };

export interface ReservationLue {
  categorie: CategorieMeta;
  pays: string | null;
  montantMicroEur: number;
  etat: 'reserve' | 'rendu' | 'ajuste';
  mois: string;
}

/** Le consommé d'un compteur, vu depuis une réservation du mois `$2` : celui d'un mois passé ne compte plus. */
const CONSOMME_VU = `(case when mois >= $2::text then consomme_micro_eur else 0 end)`;

/**
 * Les messages de service comptés pour la franchise suivent un numéro que Meta rend sous un autre identifiant
 * (`linkTenant`), dans la transaction de l'appelant. Le prédicat est celui de l'index partiel.
 */
export async function suivreLeNumero(client: PoolClient, tenantId: string, ancien: string, neuf: string): Promise<void> {
  await client.query(
    `update budget_meta_reservations set phone_number_id = $3
      where tenant_id = $1 and phone_number_id = $2 and categorie = 'service' and etat <> 'rendu'`,
    [tenantId, ancien, neuf],
  );
}

export class PgBudgetMetaStore {
  constructor(private readonly pool: Pool) {}

  async lire(tenantId: string): Promise<BudgetMeta | null> {
    const { rows } = await this.pool.query<{ montant: string; pose_le: Date; mois: string; consomme: string }>(
      `select montant_micro_eur as montant, pose_le, mois, consomme_micro_eur as consomme
         from budgets_messages_meta where tenant_id = $1`,
      [tenantId],
    );
    const r = rows[0];
    return r === undefined
      ? null
      : { tenantId, montantMicroEur: Number(r.montant), poseLe: r.pose_le, mois: r.mois, consommeMicroEur: Number(r.consomme) };
  }

  /**
   * Pose ou change le budget. Posé, il compte à partir de maintenant, sur le mois donné, compteur à zéro ; changé, il garde
   * son compteur, son mois et sa date de pose (baisser le budget sous le consommé bloque aussitôt, le monter débloque).
   */
  async fixer(tenantId: string, montantMicroEur: number, par: string | null, mois: string): Promise<void> {
    await this.pool.query(
      `insert into budgets_messages_meta (tenant_id, montant_micro_eur, mois, modifie_par) values ($1, $2, $3, $4)
       on conflict (tenant_id) do update set montant_micro_eur = excluded.montant_micro_eur, modifie_par = excluded.modifie_par,
         modifie_le = now()`,
      [tenantId, montantMicroEur, mois, par],
    );
  }

  /** Retire le budget : sa ligne disparaît, le comportement d'avant revient. Ses réservations restent, pour l'historique. */
  async retirer(tenantId: string): Promise<void> {
    await this.pool.query('delete from budgets_messages_meta where tenant_id = $1', [tenantId]);
  }

  /**
   * Réserve un message. Un montant nul passe toujours, même budget dépassé : un message que Meta ne facture pas ne
   * dépense rien. Refusée, la réservation relit le restant par une instruction À PART (sous concurrence, l'instruction
   * refusée garde l'instantané d'avant le débit qui l'a fait refuser).
   */
  async reserver(r: ReservationBudget): Promise<IssueReservationBudget> {
    const { rows } = await this.pool.query<{ id: string; apres: string; budget: string }>(
      `with b as (
         update budgets_messages_meta
            set consomme_micro_eur = ${CONSOMME_VU} + $3::bigint, mois = greatest(mois, $2::text)
          where tenant_id = $1 and ($3::bigint = 0 or montant_micro_eur - ${CONSOMME_VU} - $3::bigint >= 0)
          returning consomme_micro_eur as apres, montant_micro_eur as budget, mois
       ), res as (
         insert into budget_meta_reservations (tenant_id, phone_number_id, pays, categorie, montant_micro_eur, mois)
         select $1, $4, $5, $6, $3::bigint, b.mois from b
         returning id
       )
       select res.id, b.apres, b.budget from res, b`,
      [r.tenantId, r.mois, r.montantMicroEur, r.phoneNumberId, r.pays, r.categorie],
    );
    const ok = rows[0];
    if (ok !== undefined) {
      const apres = Number(ok.apres);
      return { ok: true, reservationId: ok.id, avantMicroEur: apres - r.montantMicroEur, apresMicroEur: apres, montantBudgetMicroEur: Number(ok.budget) };
    }
    const b = await this.lire(r.tenantId);
    if (b === null) return { ok: false, sansBudget: true };
    return { ok: false, restantMicroEur: b.montantMicroEur - (b.mois >= r.mois ? b.consommeMicroEur : 0) };
  }

  /** Rattache le wamid rendu par Meta. Une réservation sans wamid reste comptée (la régularisation tranchera). */
  async rattacher(reservationId: string, wamid: string): Promise<void> {
    await this.pool.query('update budget_meta_reservations set wamid = $2 where id = $1 and wamid is null', [reservationId, wamid]);
  }

  /**
   * Rend une réservation (refus net de Meta), une seule fois. Le compteur ne bouge que s'il est encore sur son mois, et
   * jamais pour une réservation antérieure à la pose du budget (un budget retiré puis reposé dans le même mois repart de
   * zéro : la rendre ferait passer le nouveau compteur sous ce qu'il a compté). Même règle pour `rendreParWamid` et
   * `corrigerParWamid`.
   */
  async rendre(reservationId: string): Promise<void> {
    await this.pool.query(
      `with r as (
         update budget_meta_reservations set etat = 'rendu' where id = $1 and etat <> 'rendu'
         returning tenant_id, montant_micro_eur, mois, cree_le
       )
       update budgets_messages_meta b set consomme_micro_eur = b.consomme_micro_eur - r.montant_micro_eur
         from r where b.tenant_id = r.tenant_id and b.mois = r.mois and r.cree_le >= b.pose_le`,
      [reservationId],
    );
  }

  /** Rend la réservation d'un message par son wamid (accusé d'échec ou de gratuité), dans son espace, une seule fois. */
  async rendreParWamid(tenantId: string, wamid: string): Promise<void> {
    await this.pool.query(
      `with r as (
         update budget_meta_reservations set etat = 'rendu'
          where tenant_id = $1 and wamid = $2 and etat <> 'rendu'
          returning tenant_id, montant_micro_eur, mois, cree_le
       )
       update budgets_messages_meta b set consomme_micro_eur = b.consomme_micro_eur - r.montant_micro_eur
         from r where b.tenant_id = r.tenant_id and b.mois = r.mois and r.cree_le >= b.pose_le`,
      [tenantId, wamid],
    );
  }

  /**
   * Corrige une réservation que Meta a facturée dans une autre catégorie : le nouveau montant, et le compteur de l'écart.
   * Une seule fois : seule une réservation encore « réservée » se corrige.
   */
  async corrigerParWamid(tenantId: string, wamid: string, categorie: CategorieMeta, montantMicroEur: number): Promise<void> {
    await this.pool.query(
      `with ancienne as (
         select id, montant_micro_eur from budget_meta_reservations
          where tenant_id = $1 and wamid = $2 and etat = 'reserve' for update
       ), r as (
         update budget_meta_reservations q set categorie = $3, montant_micro_eur = $4, etat = 'ajuste'
           from ancienne a where q.id = a.id
         returning q.tenant_id, q.mois, q.cree_le, $4::bigint - a.montant_micro_eur as ecart
       )
       update budgets_messages_meta b set consomme_micro_eur = b.consomme_micro_eur + r.ecart
         from r where b.tenant_id = r.tenant_id and b.mois = r.mois and r.cree_le >= b.pose_le`,
      [tenantId, wamid, categorie, montantMicroEur],
    );
  }

  /** La réservation d'un message, par son wamid, dans son espace ; `null` si ce message n'a rien réservé. */
  async reservationDuWamid(tenantId: string, wamid: string): Promise<ReservationLue | null> {
    const { rows } = await this.pool.query<{ categorie: CategorieMeta; pays: string | null; montant: string; etat: ReservationLue['etat']; mois: string }>(
      `select categorie, pays, montant_micro_eur as montant, etat, mois from budget_meta_reservations
        where tenant_id = $1 and wamid = $2`,
      [tenantId, wamid],
    );
    const r = rows[0];
    return r === undefined ? null : { categorie: r.categorie, pays: r.pays, montantMicroEur: Number(r.montant), etat: r.etat, mois: r.mois };
  }

  /** L'instant où Meta a livré le message (sa facturation), une seule fois. */
  async marquerLivre(tenantId: string, wamid: string, livreLe: Date): Promise<void> {
    await this.pool.query(
      'update budget_meta_reservations set livre_le = $3 where tenant_id = $1 and wamid = $2 and livre_le is null',
      [tenantId, wamid, livreLe],
    );
  }

  /**
   * Les messages de service d'un numéro dans le mois (UTC, celui de la franchise de Meta), jusqu'à `plafond`. 🔴 Le `where`
   * reprend mot pour mot le prédicat de l'index partiel `budget_meta_reservations_service_idx` (tenu par un test).
   */
  async serviceDuMois(phoneNumberId: string, mois: string, plafond: number): Promise<number> {
    const { rows } = await this.pool.query<{ n: string }>(
      `select count(*) as n from (
         select 1 from budget_meta_reservations
          where phone_number_id = $1
            and cree_le >= ($2::date::timestamp at time zone 'UTC')
            and cree_le < (($2::date + interval '1 month')::timestamp at time zone 'UTC')
            and categorie = 'service' and etat <> 'rendu'
          limit $3
       ) s`,
      [phoneNumberId, `${mois}-01`, plafond],
    );
    return Number(rows[0]?.n ?? 0);
  }

  /** L'espace d'un numéro, seulement s'il a un budget ; `null` sinon (l'accusé n'a alors rien à ajuster). */
  async espaceDuNumero(phoneNumberId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ tenant_id: string }>(
      `select b.tenant_id from phone_numbers p join budgets_messages_meta b on b.tenant_id = p.tenant_id where p.id = $1`,
      [phoneNumberId],
    );
    return rows[0]?.tenant_id ?? null;
  }
}
