import type { Pool } from 'pg';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import type { AuditAction } from '../audit/store.pg';
import { LIGNE_SERVIE_SQL } from './ligne';
import { DELAI_IMPAYE_AGENCE_JOURS, PRIX_AGENCE_HT_CENTIMES } from './prix';

export type RaisonFinAgence = 'resiliation' | 'impaye';
/**
 * Ce que l'agence paie : la formule de son premier client payant (au prix normal), combien de suivants dans chacune, combien de lignes
 * de crédit, et ses options.
 */
export interface Quantites { premier: 'solo' | 'pro' | null; solo: number; pro: number; lignes: number; options: OptionAgence[] }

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
export interface AFacturer {
  abonnementId: string; tenantId: string; livemode: boolean;
  /** Ce que porte la prochaine facture. */
  voulu: Quantites;
  /** Les lignes de crédit qui servent encore, celles arrêtées ce mois-ci comprises : chacune doit ce mois. */
  lignesDuMois: number;
}

/** Un client payant de l'agence, son numéro relié : `premier` au prix normal, facturé depuis `depuis` ; `ligne` : sa ligne de crédit en plus, ce mois-ci, même arrêtée. */
export interface ClientFacture { id: string; nom: string; formule: 'solo' | 'pro'; premier: boolean; depuis: Date; ligne: boolean }

export interface AgenceAlignee { tenantId: string; nom: string; abonnementId: string }

interface Ligne {
  stripe_subscription_id: string; tenant_id: string; livemode: boolean; statut: AbonnementAgence['statut']; premier: Quantites['premier']; solo: number; pro: number; lignes: number; options: OptionAgence[];
  en_retard_le: Date | null; periode_fin: Date | null; fin_prevue_le: Date | null; fini_le: Date | null; fin_raison: RaisonFinAgence | null;
}
const COLONNES = 'stripe_subscription_id, tenant_id, livemode, statut, premier, solo, pro, lignes, options, en_retard_le, periode_fin, fin_prevue_le, fini_le, fin_raison';
const versAbonnement = (l: Ligne): AbonnementAgence => ({
  abonnementId: l.stripe_subscription_id, tenantId: l.tenant_id, livemode: l.livemode, statut: l.statut, premier: l.premier, solo: l.solo, pro: l.pro, lignes: l.lignes, options: l.options,
  enRetardLe: l.en_retard_le, periodeFin: l.periode_fin, finPrevueLe: l.fin_prevue_le, finiLe: l.fini_le, finRaison: l.fin_raison,
});

/** Un impayé garde l'agence ouverte quatorze jours, que Stripe relance encore ou qu'il ait déjà abandonné ; une résiliation, non. */
const A_JOUR_SQL = `exists (
  select 1 from abonnements_agence a
   where a.tenant_id = g.tenant_id
     and (a.fini_le is null or a.fin_raison = 'impaye')
     and (a.en_retard_le is null or a.en_retard_le > now() - interval '${DELAI_IMPAYE_AGENCE_JOURS} days'))`;
/**
 * Les clients que l'agence `g` paie : en Solo ou en Pro, leur numéro relié. Le premier, au prix normal, est celui qui paie depuis le
 * plus longtemps (son numéro relié ET sa formule choisie) : un client ajouté ou qui change de formule passe donc toujours après les
 * autres, au tarif agence.
 */
const CLIENTS_FACTURES_SQL = `select c.*, row_number() over (order by c.depuis, c.id) as rang
  from (select t.id, t.name as nom, t.formule_agence as formule, greatest(min(p.created_at), t.formule_agence_le) as depuis,
               t.formule_agence = 'pro' and coalesce(t.agence_ligne_jusqu_au > now(), false) and ${LIGNE_SERVIE_SQL('t')} as ligne,
               coalesce(t.agence_ligne_jusqu_au = 'infinity', false) as ligne_gardee
          from tenants t join phone_numbers p on p.tenant_id = t.id and p.delie_le is null
         where t.agence_id = g.id and t.formule_agence in ('solo', 'pro')
         group by t.id) c`;
/** Une ligne du journal de l'agence, écrite par le système dans la requête qui la justifie : l'un ne va pas sans l'autre. */
const tracer = (action: AuditAction, detail: string, depuis: string): string =>
  `insert into audit_log (tenant_id, action, target_kind, target_id, detail, canal)
   select tenant_id, '${action}', 'tenant', tenant_id::text, ${detail}, 'systeme' from ${depuis}`;
/** Le total du mois en centimes, aux prix du jour : la ligne du journal garde le montant d'alors. */
const CENTIMES_SQL = (a: string): string => `case ${a}.premier when 'solo' then ${PRIX_AGENCE_HT_CENTIMES.premier.solo} when 'pro' then ${PRIX_AGENCE_HT_CENTIMES.premier.pro} else 0 end
  + ${a}.solo * ${PRIX_AGENCE_HT_CENTIMES.solo} + ${a}.pro * ${PRIX_AGENCE_HT_CENTIMES.pro} + ${a}.lignes * ${PRIX_AGENCE_HT_CENTIMES.ligne}
  + ${OPTIONS_AGENCE.map((o) => `case when '${o}' = any(${a}.options) then ${PRIX_AGENCE_HT_CENTIMES.options[o]} else 0 end`).join(' + ')}`;
const DERNIER_SQL = `(select a.stripe_subscription_id from abonnements_agence a where a.tenant_id = g.tenant_id
                       order by a.fini_le is null desc, a.cree_le desc limit 1)`;

/**
 * L'ABONNEMENT D'UNE AGENCE (0380) : il l'ouvre, la suspend et la rouvre sans nous. 🔴 Rien ne compte à la main : les quantités
 * sont celles que Stripe a confirmées (`noter`), et l'état de l'agence se déduit de ses abonnements (`aligner`), que l'événement
 * de Stripe arrive en retard, deux fois ou dans le désordre. Chaque changement laisse sa ligne au journal de l'agence.
 */
export class PgAbonnementsAgenceStore {
  constructor(private readonly pool: Pool) {}

  /** L'abonnement payé, avec les quantités relues chez Stripe. Rejoué : la fin de période ne recule pas, un abonnement fini le reste. */
  async enregistrer(a: Quantites & { tenantId: string; abonnementId: string; livemode: boolean; periodeFin: Date | null }): Promise<IssueEnregistrementAgence> {
    for (let essai = 0; ; essai += 1) {
      try {
        const res = await this.pool.query<{ tenant_id: string; fini_le: Date | null; nouveau: boolean }>(
          `with a as (
             insert into abonnements_agence as a (stripe_subscription_id, tenant_id, livemode, premier, solo, pro, periode_fin, options, lignes)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             on conflict (stripe_subscription_id) do update
               set periode_fin = greatest(a.periode_fin, excluded.periode_fin), maj_le = now()
             returning tenant_id, fini_le, (xmax = 0) as nouveau),
           trace as (${tracer('agence.carte_enregistree', `'{}'::jsonb`, 'a where nouveau')})
           select * from a`,
          [a.abonnementId, a.tenantId, a.livemode, a.premier, a.solo, a.pro, a.periodeFin, a.options, a.lignes],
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
      `with avant as (select statut from abonnements_agence where stripe_subscription_id = $1),
            a as (
              update abonnements_agence
                 set statut = $2, periode_fin = greatest(periode_fin, $3),
                     en_retard_le = case when $2 = 'en_retard' then coalesce(en_retard_le, now()) end, maj_le = now()
               where stripe_subscription_id = $1 and fini_le is null
                 and not ($2 = 'en_retard' and $4::timestamptz is not null and periode_fin is not null and periode_fin >= $4::timestamptz)
               returning ${COLONNES}),
            trace as (${tracer('agence.paiement_refuse', `'{}'::jsonb`, `a where a.statut = 'en_retard' and (select statut from avant) = 'actif'`)})
       select * from a`,
      [abonnementId, statut, periodeFin, finFactureEchouee],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /** Ce que Stripe a rendu, RELU : les clients facturés et la fin prévue. */
  async noter(abonnementId: string, lu: Quantites & { finPrevueLe: Date | null }): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne>(
      `with avant as (select premier, solo, pro, lignes, options, fin_prevue_le from abonnements_agence where stripe_subscription_id = $1),
            a as (
              update abonnements_agence set premier = $2, solo = $3, pro = $4, fin_prevue_le = $5, options = $6, lignes = $7, verifie_le = now(), maj_le = now()
               where stripe_subscription_id = $1 and fini_le is null
               returning ${COLONNES}),
            trace as (${tracer('agence.abonnement_change',
              `jsonb_build_object('premier', a.premier, 'solo', a.solo, 'pro', a.pro, 'centimes', ${CENTIMES_SQL('a')}, 'centimesAvant', ${CENTIMES_SQL('v')})`,
              'a, avant v where (a.premier, a.solo, a.pro, a.lignes, a.options) is distinct from (v.premier, v.solo, v.pro, v.lignes, v.options)')}),
            fin as (${tracer('agence.resiliation_prevue', `jsonb_build_object('le', a.fin_prevue_le)`,
              'a, avant v where a.fin_prevue_le is not null and v.fin_prevue_le is null')}),
            reprise as (${tracer('agence.resiliation_retiree', `'{}'::jsonb`, 'a, avant v where a.fin_prevue_le is null and v.fin_prevue_le is not null')})
       select * from a`,
      [abonnementId, lu.premier, lu.solo, lu.pro, lu.finPrevueLe, lu.options, lu.lignes],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /**
   * La fin annoncée par Stripe, datée et raisonnée UNE fois ; `null` : inconnu, ou déjà fini. 🔴 En retard de paiement, c'est un
   * impayé, quoi que dise l'événement : Stripe annonce aussi « annulé » celui qu'il abandonne, et l'agence garde ses quatorze jours.
   * 🔴 Ses options finissent avec lui : gardées, la carte reposée des mois plus tard les facturerait sans que l'agence les ait reprises.
   */
  async finir(abonnementId: string, raison: RaisonFinAgence, finiLe: Date): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne>(
      `with a as (
         update abonnements_agence
            set statut = 'resilie', fini_le = $3, fin_raison = case when en_retard_le is null then $2 else 'impaye' end,
                en_retard_le = case when $2 = 'impaye' then coalesce(en_retard_le, $3) else en_retard_le end, maj_le = now()
          where stripe_subscription_id = $1 and fini_le is null
          returning ${COLONNES}),
       options as (update agences g set options = '{}' from a where g.tenant_id = a.tenant_id and g.options <> '{}'),
       trace as (${tracer('agence.abonnement_fini', `jsonb_build_object('raison', fin_raison)`, 'a')})
       select * from a`,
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

  /** Une facture d'abonnement payée, au journal de l'agence, une seule fois : Stripe redit parfois le même événement. TTC, en centimes. */
  async facturePayee(tenantId: string, facture: { id: string; centimes: number }): Promise<void> {
    await this.pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, detail, canal)
       select t.id, 'agence.facture_payee', 'facture', $2::text, jsonb_build_object('centimes', $3::int), 'systeme' from tenants t
        where t.id = $1 and not exists (
          select 1 from audit_log j where j.tenant_id = t.id and j.target_kind = 'facture' and j.target_id = $2::text and j.action = 'agence.facture_payee')`,
      [tenantId, facture.id, facture.centimes],
    );
  }

  /** Les clients que cette agence paie en ce moment, le premier d'abord. */
  async clientsFactures(tenantId: string): Promise<ClientFacture[]> {
    const { rows } = await this.pool.query<{ id: string; nom: string; formule: 'solo' | 'pro'; rang: string; depuis: Date; ligne: boolean }>(
      `select c.id, c.nom, c.formule, c.rang, c.depuis, c.ligne from agences g cross join lateral (${CLIENTS_FACTURES_SQL}) c where g.tenant_id = $1 order by c.rang`,
      [tenantId],
    );
    return rows.map((r) => ({ id: r.id, nom: r.nom, formule: r.formule, premier: Number(r.rang) === 1, depuis: r.depuis, ligne: r.ligne }));
  }

  /**
   * Prend ou arrête une option de l'agence : `false` quand rien ne change, ou qu'elle est suspendue. Rangées dans l'ordre d'`OPTIONS_AGENCE`,
   * celui que `noter` écrit : l'écart avec Stripe est une simple différence de tableaux.
   */
  async choisirOption(tenantId: string, option: OptionAgence, prise: boolean): Promise<boolean> {
    const res = await this.pool.query(
      `update agences set options = array(select o from unnest($4::text[]) with ordinality c(o, rang)
                                          where case when o = $2 then $3::boolean else o = any(options) end order by rang)
        where tenant_id = $1 and suspendue_le is null and ($2::text = any(options)) <> $3::boolean`,
      [tenantId, option, prise, OPTIONS_AGENCE],
    );
    return res.rowCount === 1;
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
    const lire = async (action: AuditAction, sql: string): Promise<AgenceAlignee[]> => {
      const res = await this.pool.query<{ tenant_id: string; nom: string; abonnement: string }>(
        `with a as (${sql} and ($1::uuid is null or g.tenant_id = $1::uuid) returning g.tenant_id, g.nom, ${DERNIER_SQL} as abonnement),
              trace as (${tracer(action, `'{}'::jsonb`, 'a')})
         select * from a`, [tenantId],
      );
      return res.rows.map((r) => ({ tenantId: r.tenant_id, nom: r.nom, abonnementId: r.abonnement }));
    };
    const suspendues = await lire('agence.suspendue',
      `update agences g set suspendue_le = now(), suspendue_par = 'paiement'
        where g.suspendue_le is null and exists (select 1 from abonnements_agence a where a.tenant_id = g.tenant_id) and not ${A_JOUR_SQL}`,
    );
    const reprises = await lire('agence.rouverte',
      `update agences g set suspendue_le = null, suspendue_par = null
        where g.suspendue_le is not null and g.suspendue_par = 'paiement' and ${A_JOUR_SQL}`,
    );
    return { suspendues, reprises };
  }

  /**
   * Les abonnements à porter chez Stripe : les clients en Solo et en Pro dont le numéro est relié, leurs lignes de crédit, et les options, quand ils diffèrent
   * de ce que Stripe a confirmé, et chaque abonnement une fois par jour. Ni en retard, ni d'une agence suspendue : rien ne s'ajoute à une
   * facture qui ne se paie pas.
   */
  async aFacturer(): Promise<AFacturer[]> {
    const res = await this.pool.query<{ id: string; tenant_id: string; livemode: boolean; lignes_du_mois: number } & Quantites>(
      `select a.stripe_subscription_id as id, a.tenant_id, a.livemode, v.premier, v.solo, v.pro, v.lignes, v.lignes_du_mois, g.options
         from abonnements_agence a
         join agences g on g.tenant_id = a.tenant_id
        cross join lateral (
          select max(c.formule) filter (where c.rang = 1) as premier,
                 count(*) filter (where c.rang > 1 and c.formule = 'solo')::int as solo,
                 count(*) filter (where c.rang > 1 and c.formule = 'pro')::int as pro,
                 count(*) filter (where c.ligne and c.ligne_gardee)::int as lignes,
                 count(*) filter (where c.ligne)::int as lignes_du_mois
            from (${CLIENTS_FACTURES_SQL}) c) v
        where a.fini_le is null and a.statut = 'actif' and g.suspendue_le is null
          and (a.premier is distinct from v.premier or a.solo <> v.solo or a.pro <> v.pro or a.lignes <> v.lignes or a.lignes < v.lignes_du_mois or a.options <> g.options or a.verifie_le is null or a.verifie_le < now() - interval '1 day')
        order by a.verifie_le nulls first
        limit 200`,
    );
    return res.rows.map((r) => ({ abonnementId: r.id, tenantId: r.tenant_id, livemode: r.livemode, lignesDuMois: r.lignes_du_mois, voulu: { premier: r.premier, solo: r.solo, pro: r.pro, lignes: r.lignes, options: r.options } }));
  }
}
