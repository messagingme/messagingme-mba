import type { Pool } from 'pg';
import { DELAI_IMPAYE_AGENCE_JOURS } from './prix';

export type RaisonFinAgence = 'resiliation' | 'impaye';
/** Ce que l'agence paie : la formule de son premier client payant (au prix normal), et combien de suivants dans chacune. */
export interface Quantites { premier: 'solo' | 'pro' | null; solo: number; pro: number }

export interface AbonnementAgence extends Quantites {
  abonnementId: string;
  tenantId: string;
  livemode: boolean;
  statut: 'actif' | 'en_retard' | 'resilie';
  enRetardLe: Date | null;
  periodeFin: Date | null;
  finPrevueLe: Date | null;
  finiLe: Date | null;
  finRaison: RaisonFinAgence | null;
}

/** `fini` : déjà fini chez nous (un rejeu tardif) ; `doublon` : un AUTRE abonnement vivant tient l'espace. */
export type IssueEnregistrementAgence = { etat: 'enregistre'; tenantId: string; nouveau: boolean } | { etat: 'fini' } | { etat: 'doublon' };

/** Un abonnement dont les quantités de Stripe ne sont plus celles de la base, ou à relire. */
export interface AFacturer { abonnementId: string; tenantId: string; livemode: boolean; voulu: Quantites }

export interface AgenceAlignee { tenantId: string; nom: string; abonnementId: string }

interface Ligne {
  stripe_subscription_id: string; tenant_id: string; livemode: boolean; statut: AbonnementAgence['statut']; premier: Quantites['premier']; solo: number; pro: number;
  en_retard_le: Date | null; periode_fin: Date | null; fin_prevue_le: Date | null; fini_le: Date | null; fin_raison: RaisonFinAgence | null;
}
const COLONNES = 'stripe_subscription_id, tenant_id, livemode, statut, premier, solo, pro, en_retard_le, periode_fin, fin_prevue_le, fini_le, fin_raison';
const versAbonnement = (l: Ligne): AbonnementAgence => ({
  abonnementId: l.stripe_subscription_id, tenantId: l.tenant_id, livemode: l.livemode, statut: l.statut, premier: l.premier, solo: l.solo, pro: l.pro,
  enRetardLe: l.en_retard_le, periodeFin: l.periode_fin, finPrevueLe: l.fin_prevue_le, finiLe: l.fini_le, finRaison: l.fin_raison,
});

/** Un impayé garde l'agence ouverte quatorze jours, que Stripe relance encore ou qu'il ait déjà abandonné ; une résiliation, non. */
const A_JOUR_SQL = `exists (
  select 1 from abonnements_agence a
   where a.tenant_id = g.tenant_id
     and (a.fini_le is null or a.fin_raison = 'impaye')
     and (a.en_retard_le is null or a.en_retard_le > now() - interval '${DELAI_IMPAYE_AGENCE_JOURS} days'))`;
const DERNIER_SQL = `(select a.stripe_subscription_id from abonnements_agence a where a.tenant_id = g.tenant_id
                       order by a.fini_le is null desc, a.cree_le desc limit 1)`;

/**
 * L'ABONNEMENT D'UNE AGENCE (0380) : il l'ouvre, la suspend et la rouvre sans nous. 🔴 Rien ne compte à la main : les quantités
 * sont celles que Stripe a confirmées (`noter`), et l'état de l'agence se déduit de ses abonnements (`aligner`), que l'événement
 * de Stripe arrive en retard, deux fois ou dans le désordre.
 */
export class PgAbonnementsAgenceStore {
  constructor(private readonly pool: Pool) {}

  /** L'abonnement payé, avec les quantités relues chez Stripe. Rejoué : la fin de période ne recule pas, un abonnement fini le reste. */
  async enregistrer(a: Quantites & { tenantId: string; abonnementId: string; livemode: boolean; periodeFin: Date | null }): Promise<IssueEnregistrementAgence> {
    for (let essai = 0; ; essai += 1) {
      try {
        const res = await this.pool.query<{ tenant_id: string; fini_le: Date | null; nouveau: boolean }>(
          `insert into abonnements_agence as a (stripe_subscription_id, tenant_id, livemode, premier, solo, pro, periode_fin)
           values ($1, $2, $3, $4, $5, $6, $7)
           on conflict (stripe_subscription_id) do update
             set periode_fin = greatest(a.periode_fin, excluded.periode_fin), maj_le = now()
           returning tenant_id, fini_le, (xmax = 0) as nouveau`,
          [a.abonnementId, a.tenantId, a.livemode, a.premier, a.solo, a.pro, a.periodeFin],
        );
        const l = res.rows[0]!;
        // L'espace de la ligne, jamais celui de l'événement rejoué : un abonnement appartient à son premier espace.
        return l.fini_le !== null ? { etat: 'fini' } : { etat: 'enregistre', tenantId: l.tenant_id, nouveau: l.nouveau };
      } catch (err) {
        const e = err as { code?: unknown; constraint?: unknown };
        if (e.code !== '23505' || e.constraint !== 'abonnements_agence_un_vivant_par_espace') throw err;
        // La session et la première facture du MÊME abonnement arrivent ensemble : l'index d'espace peut refuser la seconde
        // avant que la clé primaire ne la voie. Cet abonnement est là : un seul nouvel essai, par la mise à jour.
        const deja = await this.pool.query('select 1 from abonnements_agence where stripe_subscription_id = $1', [a.abonnementId]);
        if (essai > 0 || deja.rowCount === 0) return { etat: 'doublon' };
      }
    }
  }

  /**
   * Une facture payée ou refusée. 🔴 `finFactureEchouee` : un échec dont la période est DÉJÀ payée est un rejeu arrivé après le
   * paiement, rien n'est écrit. `null` : inconnu, fini, ou un tel rejeu.
   */
  async majStatut(abonnementId: string, statut: 'actif' | 'en_retard', periodeFin: Date | null, finFactureEchouee: Date | null = null): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne>(
      `update abonnements_agence
          set statut = $2, periode_fin = greatest(periode_fin, $3),
              en_retard_le = case when $2 = 'en_retard' then coalesce(en_retard_le, now()) end, maj_le = now()
        where stripe_subscription_id = $1 and fini_le is null
          and not ($2 = 'en_retard' and $4::timestamptz is not null and periode_fin is not null and periode_fin >= $4::timestamptz)
        returning ${COLONNES}`,
      [abonnementId, statut, periodeFin, finFactureEchouee],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /** Ce que Stripe a rendu, RELU : les clients facturés et la fin prévue. */
  async noter(abonnementId: string, lu: Quantites & { finPrevueLe: Date | null }): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne>(
      `update abonnements_agence set premier = $2, solo = $3, pro = $4, fin_prevue_le = $5, verifie_le = now(), maj_le = now()
        where stripe_subscription_id = $1 and fini_le is null
        returning ${COLONNES}`,
      [abonnementId, lu.premier, lu.solo, lu.pro, lu.finPrevueLe],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /**
   * La fin annoncée par Stripe, datée et raisonnée UNE fois ; `null` : inconnu, ou déjà fini. 🔴 En retard de paiement, c'est un
   * impayé, quoi que dise l'événement : Stripe annonce aussi « annulé » celui qu'il abandonne, et l'agence garde ses quatorze jours.
   */
  async finir(abonnementId: string, raison: RaisonFinAgence, finiLe: Date): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne>(
      `update abonnements_agence
          set statut = 'resilie', fini_le = $3, fin_raison = case when en_retard_le is null then $2 else 'impaye' end,
              en_retard_le = case when $2 = 'impaye' then coalesce(en_retard_le, $3) else en_retard_le end, maj_le = now()
        where stripe_subscription_id = $1 and fini_le is null
        returning ${COLONNES}`,
      [abonnementId, raison, finiLe],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /** L'abonnement de l'espace : le vivant, sinon le dernier fini. */
  async deLEspace(tenantId: string): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne>(
      `select ${COLONNES} from abonnements_agence where tenant_id = $1 order by fini_le is null desc, cree_le desc limit 1`, [tenantId],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /** Ouvre l'agence de cet espace, à son nom, en libre-service. L'espace du client d'une agence n'en devient pas une. */
  async ouvrir(tenantId: string): Promise<'ouverte' | 'existante' | 'marchand'> {
    const res = await this.pool.query<{ marchand: boolean; ouverte: boolean }>(
      `with t as (select id, agence_id, coalesce(nullif(left(btrim(name), 100), ''), 'Agence') as nom from tenants where id = $1 for no key update),
            neuve as (insert into agences (tenant_id, nom, libre_service) select id, nom, true from t where agence_id is null on conflict (tenant_id) do nothing returning 1)
       select agence_id is not null as marchand, exists (select 1 from neuve) as ouverte from t`,
      [tenantId],
    );
    const l = res.rows[0];
    if (!l) return 'existante';
    return l.marchand ? 'marchand' : l.ouverte ? 'ouverte' : 'existante';
  }

  /**
   * L'état des agences suit leurs paiements : suspendre celles qui n'ont plus rien de payé, rouvrir celles que le paiement avait
   * suspendues. `null` : toutes. 🔴 Une agence sans aucun abonnement (ouverte dans `/ops`, ou pas encore de carte) n'est jamais
   * touchée, ni celle que nous avons suspendue.
   */
  async aligner(tenantId: string | null): Promise<{ suspendues: AgenceAlignee[]; reprises: AgenceAlignee[] }> {
    const lire = async (sql: string): Promise<AgenceAlignee[]> => {
      const res = await this.pool.query<{ tenant_id: string; nom: string; abonnement: string }>(
        `${sql} and ($1::uuid is null or g.tenant_id = $1::uuid) returning g.tenant_id, g.nom, ${DERNIER_SQL} as abonnement`, [tenantId],
      );
      return res.rows.map((r) => ({ tenantId: r.tenant_id, nom: r.nom, abonnementId: r.abonnement }));
    };
    const suspendues = await lire(
      `update agences g set suspendue_le = now(), suspendue_par = 'paiement'
        where g.suspendue_le is null and exists (select 1 from abonnements_agence a where a.tenant_id = g.tenant_id) and not ${A_JOUR_SQL}`,
    );
    const reprises = await lire(
      `update agences g set suspendue_le = null, suspendue_par = null
        where g.suspendue_le is not null and g.suspendue_par = 'paiement' and ${A_JOUR_SQL}`,
    );
    return { suspendues, reprises };
  }

  /**
   * Les abonnements à porter chez Stripe : les clients en Solo et en Pro dont le numéro est relié, quand ils diffèrent de ce que
   * Stripe a confirmé, et chaque abonnement une fois par jour. Ni en retard, ni d'une agence suspendue : rien ne s'ajoute à une
   * facture qui ne se paie pas. Le premier, au prix normal, est celui qui paie depuis le plus longtemps (son numéro relié ET sa
   * formule choisie) : un client ajouté ou qui change de formule passe donc toujours après les autres, au tarif agence.
   */
  async aFacturer(): Promise<AFacturer[]> {
    const res = await this.pool.query<{ id: string; tenant_id: string; livemode: boolean } & Quantites>(
      `select a.stripe_subscription_id as id, a.tenant_id, a.livemode, v.premier, v.solo, v.pro
         from abonnements_agence a
         join agences g on g.tenant_id = a.tenant_id
        cross join lateral (
          select max(c.formule) filter (where c.rang = 1) as premier,
                 count(*) filter (where c.rang > 1 and c.formule = 'solo')::int as solo,
                 count(*) filter (where c.rang > 1 and c.formule = 'pro')::int as pro
            from (select t.formule_agence as formule, row_number() over (order by greatest(min(p.created_at), t.formule_agence_le), t.id) as rang
                    from tenants t join phone_numbers p on p.tenant_id = t.id and p.delie_le is null
                   where t.agence_id = g.id and t.formule_agence in ('solo', 'pro')
                   group by t.id) c) v
        where a.fini_le is null and a.statut = 'actif' and g.suspendue_le is null
          and (a.premier is distinct from v.premier or a.solo <> v.solo or a.pro <> v.pro or a.verifie_le is null or a.verifie_le < now() - interval '1 day')
        order by a.verifie_le nulls first
        limit 200`,
    );
    return res.rows.map((r) => ({ abonnementId: r.id, tenantId: r.tenant_id, livemode: r.livemode, voulu: { premier: r.premier, solo: r.solo, pro: r.pro } }));
  }
}
