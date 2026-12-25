import type { Pool } from 'pg';
import { OPTIONS_AGENCE, type OptionAgence } from '../../web/lib/partage/options-agence';
import type { AuditAction } from '../audit/store.pg';
import { LIGNE_SERVIE_SQL } from './ligne';
import { DELAI_IMPAYE_AGENCE_JOURS, PRIX_AGENCE_HT_CENTIMES } from './prix';

export type RaisonFinAgence = 'resiliation' | 'impaye';
/** Ce qu'UN abonnement vend à une agence : un client en Solo ou en Pro (`premier` : au prix normal), la ligne de crédit d'un client, une option. */
export type Vendu =
  | { objet: 'client'; clientId: string; formule: 'solo' | 'pro'; premier: boolean }
  | { objet: 'ligne'; clientId: string }
  | { objet: OptionAgence };

export interface AbonnementAgence {
  abonnementId: string;
  tenantId: string;
  livemode: boolean;
  /** `null` : la ligne à 0 € qui porte la carte de l'agence. */
  vendu: Vendu | null;
  statut: 'actif' | 'en_retard' | 'resilie';
  enRetardLe: Date | null;
  /** La fin du mois payé. */
  periodeFin: Date | null;
  finPrevueLe: Date | null;
  finiLe: Date | null;
  finRaison: RaisonFinAgence | null;
}

/** Un abonnement vivant qui vend quelque chose. `nom` : son client, `null` pour une option ou un client supprimé. */
export type AbonnementVendu = Pick<AbonnementAgence, 'abonnementId' | 'livemode' | 'periodeFin' | 'finPrevueLe'> & { vendu: Vendu; nom: string | null };

/** `fini` : déjà fini chez nous (un rejeu tardif) ; `doublon` : un AUTRE abonnement vivant vend déjà la même chose. */
export type IssueEnregistrementAgence = { etat: 'enregistre'; tenantId: string; nouveau: boolean } | { etat: 'fini' } | { etat: 'doublon' };

/** Un client payant de l'agence, son numéro relié depuis `depuis` ; `ligne` : ses messages passent par une ligne de crédit que l'agence garde. */
export interface ClientFacture { id: string; nom: string; formule: 'solo' | 'pro'; depuis: Date; ligne: boolean }

/** Le compte d'une agence : ce qu'elle a, et ce qu'elle paie. `maitre` : l'abonnement qui porte sa carte, vivant. */
export interface EtatDuCompte {
  tenantId: string;
  suspendue: boolean;
  options: OptionAgence[];
  /** Le plus ancien d'abord. */
  clients: ClientFacture[];
  maitre: AbonnementAgence | null;
  vivants: AbonnementVendu[];
  /** Un de ses abonnements n'a pas été relu chez Stripe depuis un jour ; `carteNeuve` : celui de sa carte ne l'a jamais été. */
  aRelire: boolean;
  carteNeuve: boolean;
}

export interface AgenceAlignee { tenantId: string; nom: string; abonnementId: string }

interface Ligne {
  stripe_subscription_id: string; tenant_id: string; livemode: boolean; objet: 'agence' | Vendu['objet']; client_id: string | null; formule: 'solo' | 'pro' | null; prix_normal: boolean;
  statut: AbonnementAgence['statut']; en_retard_le: Date | null; periode_fin: Date | null; fin_prevue_le: Date | null; fini_le: Date | null; fin_raison: RaisonFinAgence | null;
}
const COLONNES = 'stripe_subscription_id, tenant_id, livemode, objet, client_id, formule, prix_normal, statut, en_retard_le, periode_fin, fin_prevue_le, fini_le, fin_raison';
/** La contrainte `abonnements_agence_objet_chk` tient ce que ces `!` supposent. */
const versVendu = (l: Pick<Ligne, 'objet' | 'client_id' | 'formule' | 'prix_normal'>): Vendu | null => (l.objet === 'agence' ? null
  : l.objet === 'client' ? { objet: 'client', clientId: l.client_id!, formule: l.formule!, premier: l.prix_normal }
    : l.objet === 'ligne' ? { objet: 'ligne', clientId: l.client_id! } : { objet: l.objet });
const versAbonnement = (l: Ligne): AbonnementAgence => ({
  abonnementId: l.stripe_subscription_id, tenantId: l.tenant_id, livemode: l.livemode, vendu: versVendu(l), statut: l.statut,
  enRetardLe: l.en_retard_le, periodeFin: l.periode_fin, finPrevueLe: l.fin_prevue_le, finiLe: l.fini_le, finRaison: l.fin_raison,
});
/** objet, client_id, formule, prix_normal. */
const colonnesDe = (v: Vendu | null): [string, string | null, string | null, boolean] => (v === null ? ['agence', null, null, false]
  : [v.objet, 'clientId' in v ? v.clientId : null, v.objet === 'client' ? v.formule : null, v.objet === 'client' && v.premier]);

/** Un impayé garde l'agence ouverte quatorze jours, que Stripe relance encore ou qu'il ait déjà abandonné ; une résiliation, non. */
const A_JOUR_SQL = `exists (
  select 1 from abonnements_agence a
   where a.tenant_id = g.tenant_id and a.objet = 'agence'
     and (a.fini_le is null or a.fin_raison = 'impaye')
     and (a.en_retard_le is null or a.en_retard_le > now() - interval '${DELAI_IMPAYE_AGENCE_JOURS} days'))`;
/** Les clients que l'agence `g` paie : en Solo ou en Pro, leur numéro relié. `depuis` : son numéro relié ET sa formule choisie. */
const CLIENTS_FACTURES_SQL = `select t.id, t.name as nom, t.formule_agence as formule, greatest(min(p.created_at), t.formule_agence_le) as depuis,
               t.formule_agence = 'pro' and coalesce(t.agence_ligne_jusqu_au = 'infinity', false) and ${LIGNE_SERVIE_SQL('t')} as ligne
          from tenants t join phone_numbers p on p.tenant_id = t.id and p.delie_le is null
         where t.agence_id = g.id and t.formule_agence in ('solo', 'pro')
         group by t.id`;
/**
 * Une ligne du journal de l'agence, écrite par le système dans la requête qui la justifie : l'un ne va pas sans l'autre. `depuis` porte
 * l'alias `a` ; la cible est le client que l'abonnement paie, sinon l'agence.
 */
const tracer = (action: AuditAction, detail: string, depuis: string, cible = 'a.tenant_id'): string =>
  `insert into audit_log (tenant_id, action, target_kind, target_id, detail, canal)
   select a.tenant_id, '${action}', 'tenant', ${cible}::text, ${detail}, 'systeme' from ${depuis}`;
const CIBLE_SQL = 'coalesce(a.client_id, a.tenant_id)';
/** Le prix par mois en centimes, au tarif du jour : la ligne du journal garde le montant d'alors. */
const CENTIMES_SQL = (a: string): string => `case ${a}.objet
  when 'client' then case ${a}.formule when 'solo' then case when ${a}.prix_normal then ${PRIX_AGENCE_HT_CENTIMES.premier.solo} else ${PRIX_AGENCE_HT_CENTIMES.solo} end
                                       else case when ${a}.prix_normal then ${PRIX_AGENCE_HT_CENTIMES.premier.pro} else ${PRIX_AGENCE_HT_CENTIMES.pro} end end
  when 'ligne' then ${PRIX_AGENCE_HT_CENTIMES.ligne}
  ${OPTIONS_AGENCE.map((o) => `when '${o}' then ${PRIX_AGENCE_HT_CENTIMES.options[o]}`).join(' ')} else 0 end`;
const QUOI_SQL = (a: string): string => `jsonb_strip_nulls(jsonb_build_object('objet', ${a}.objet, 'formule', ${a}.formule))`;
/** Le client perd la formule qui était payée : la grâce de la conservation de ses messages court d'aujourd'hui (`src/inbox/retention.ts`). */
const DESCENTE_SQL = (depuis: string): string => `update tenants t set formule_agence_le = now() from ${depuis} a.objet = 'client' and t.id = a.client_id`;
const DERNIER_SQL = `(select a.stripe_subscription_id from abonnements_agence a where a.tenant_id = g.tenant_id and a.objet = 'agence'
                       order by a.fini_le is null desc, a.cree_le desc limit 1)`;

/**
 * LES ABONNEMENTS D'UNE AGENCE (0380, un par chose vendue depuis la 0387) : celui de sa carte, à 0 €, puis un par client, par ligne de
 * crédit et par option, chacun à sa date. 🔴 Rien ne compte à la main : chacun est ce que Stripe a confirmé (`noter`), et l'état de
 * l'agence se déduit de celui de sa carte (`aligner`), que l'événement de Stripe arrive en retard, deux fois ou dans le désordre.
 * 🔴 Un seul retard met toute l'agence en retard : l'abonnement de sa carte en porte la date, celle du premier impayé, jusqu'à ce que
 * plus rien ne le soit. Chaque changement laisse sa ligne au journal de l'agence.
 */
export class PgAbonnementsAgenceStore {
  constructor(private readonly pool: Pool) {}

  /** Un abonnement neuf, tel que Stripe le dit. Rejoué : la fin de période ne recule pas, un abonnement fini le reste. */
  async enregistrer(a: Pick<AbonnementAgence, 'tenantId' | 'abonnementId' | 'livemode' | 'vendu' | 'periodeFin' | 'finPrevueLe'>): Promise<IssueEnregistrementAgence> {
    for (let essai = 0; ; essai += 1) {
      try {
        const res = await this.pool.query<{ tenant_id: string; fini_le: Date | null; nouveau: boolean }>(
          `with a as (
             insert into abonnements_agence as a (stripe_subscription_id, tenant_id, livemode, objet, client_id, formule, prix_normal, periode_fin, fin_prevue_le, verifie_le)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, case when $4 <> 'agence' then now() end)
             on conflict (stripe_subscription_id) do update
               set periode_fin = greatest(a.periode_fin, excluded.periode_fin), maj_le = now()
             returning *, (xmax = 0) as nouveau),
           trace as (${tracer('agence.carte_enregistree', `'{}'::jsonb`, `a where nouveau and objet = 'agence'`)}),
           pris as (${tracer('agence.abonnement_pris', `${QUOI_SQL('a')} || jsonb_build_object('centimes', ${CENTIMES_SQL('a')})`, `a where nouveau and objet <> 'agence'`, CIBLE_SQL)})
           select tenant_id, fini_le, nouveau from a`,
          [a.abonnementId, a.tenantId, a.livemode, ...colonnesDe(a.vendu), a.periodeFin, a.finPrevueLe],
        );
        const l = res.rows[0]!;
        // L'espace de la ligne, jamais celui de l'événement rejoué : un abonnement appartient à son premier espace.
        return l.fini_le !== null ? { etat: 'fini' } : { etat: 'enregistre', tenantId: l.tenant_id, nouveau: l.nouveau };
      } catch (err) {
        const e = err as { code?: unknown; constraint?: unknown };
        if (e.code !== '23505' || e.constraint !== 'abonnements_agence_un_vivant_par_objet') throw err;
        // La session et la première facture du MÊME abonnement arrivent ensemble : l'index d'espace peut refuser la seconde
        // avant que la clé primaire ne la voie. Cet abonnement est là : un seul nouvel essai, par la mise à jour.
        const deja = await this.pool.query('select 1 from abonnements_agence where stripe_subscription_id = $1', [a.abonnementId]);
        if (essai > 0 || deja.rowCount === 0) return { etat: 'doublon' };
      }
    }
  }

  /**
   * Une facture payée ou refusée. 🔴 `finFactureEchouee` : un échec dont la période est DÉJÀ payée est un rejeu arrivé après le
   * paiement, rien n'est écrit. `null` : inconnu, fini, ou un tel rejeu. `enRetardLe` rendu : celui de l'AGENCE, depuis son premier impayé.
   */
  async majStatut(abonnementId: string, statut: 'actif' | 'en_retard', periodeFin: Date | null, finFactureEchouee: Date | null = null): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne & { retard_de_l_agence: Date | null }>(
      `with avant as (select statut from abonnements_agence where stripe_subscription_id = $1),
            autres as (select min(x.en_retard_le) as le from abonnements_agence b join abonnements_agence x on x.tenant_id = b.tenant_id
                        where b.stripe_subscription_id = $1 and x.stripe_subscription_id <> $1 and x.objet <> 'agence' and x.fini_le is null),
            a as (
              update abonnements_agence b
                 set statut = case when $2 = 'en_retard' or (b.objet = 'agence' and autres.le is not null) then 'en_retard' else 'actif' end,
                     periode_fin = greatest(b.periode_fin, $3),
                     en_retard_le = case when $2 = 'en_retard' then coalesce(b.en_retard_le, now()) when b.objet = 'agence' then autres.le end, maj_le = now()
                from autres
               where b.stripe_subscription_id = $1 and b.fini_le is null
                 and not ($2 = 'en_retard' and $4::timestamptz is not null and b.periode_fin is not null and b.periode_fin >= $4::timestamptz)
               returning ${COLONNES}),
            carte as (
              update abonnements_agence m set statut = case when r.le is null then 'actif' else 'en_retard' end, en_retard_le = r.le, maj_le = now()
                from (select a.tenant_id, least(a.en_retard_le, autres.le) as le from a, autres where a.objet <> 'agence') r
               where m.tenant_id = r.tenant_id and m.objet = 'agence' and m.fini_le is null
              returning m.en_retard_le),
            trace as (${tracer('agence.paiement_refuse', QUOI_SQL('a'), `a where a.statut = 'en_retard' and $2 = 'en_retard' and (select statut from avant) = 'actif'`, CIBLE_SQL)})
       select a.*, (select en_retard_le from carte) as retard_de_l_agence from a`,
      [abonnementId, statut, periodeFin, finFactureEchouee],
    );
    const l = res.rows[0];
    return l ? { ...versAbonnement(l), enRetardLe: l.retard_de_l_agence ?? l.en_retard_le } : null;
  }

  /**
   * Ce que Stripe a rendu, RELU : ce que l'abonnement vend, et sa fin prévue. 🔴 `verifie_le` vide dit une carte pas encore posée par défaut
   * chez Stripe (`carteNeuve`) : seul `cartePosee` le remplit, sinon un événement arrivé avant la passe laisserait tous les clients sur l'ancienne.
   */
  async noter(abonnementId: string, lu: Pick<AbonnementAgence, 'vendu' | 'finPrevueLe'>, cartePosee = false): Promise<AbonnementAgence | null> {
    const [, , formule, premier] = colonnesDe(lu.vendu);
    const res = await this.pool.query<Ligne>(
      `with v as (select * from abonnements_agence where stripe_subscription_id = $1),
            a as (
              update abonnements_agence set formule = $2, prix_normal = $3, fin_prevue_le = $4,
                     verifie_le = case when objet <> 'agence' or verifie_le is not null or $5::boolean then now() end, maj_le = now()
               where stripe_subscription_id = $1 and fini_le is null
               returning ${COLONNES}),
            trace as (${tracer('agence.abonnement_change',
              `${QUOI_SQL('a')} || jsonb_build_object('centimes', ${CENTIMES_SQL('a')}, 'centimesAvant', ${CENTIMES_SQL('v')})`,
              'a, v where (a.formule, a.prix_normal) is distinct from (v.formule, v.prix_normal)', CIBLE_SQL)}),
            fin as (${tracer('agence.resiliation_prevue', `${QUOI_SQL('a')} || jsonb_build_object('le', a.fin_prevue_le)`,
              'a, v where a.fin_prevue_le is not null and v.fin_prevue_le is null', CIBLE_SQL)}),
            reprise as (${tracer('agence.resiliation_retiree', QUOI_SQL('a'), 'a, v where a.fin_prevue_le is null and v.fin_prevue_le is not null', CIBLE_SQL)}),
            descente as (${DESCENTE_SQL("a, v where v.formule = 'pro' and a.formule = 'solo' and")})
       select * from a`,
      [abonnementId, formule, premier, lu.finPrevueLe, cartePosee],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /**
   * La fin annoncée par Stripe, datée et raisonnée UNE fois ; `null` : inconnu, ou déjà fini. 🔴 En retard de paiement, c'est un
   * impayé, quoi que dise l'événement : Stripe annonce aussi « annulé » celui qu'il abandonne, et l'agence garde ses quatorze jours.
   * 🔴 Les options de l'agence finissent avec l'abonnement de sa carte : gardées, une carte reposée des mois plus tard les facturerait sans
   * qu'elle les ait reprises.
   */
  async finir(abonnementId: string, raison: RaisonFinAgence, finiLe: Date): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne>(
      `with a as (
         update abonnements_agence
            set statut = 'resilie', fini_le = $3, fin_raison = case when en_retard_le is null then $2 else 'impaye' end,
                en_retard_le = case when $2 = 'impaye' then coalesce(en_retard_le, $3) else en_retard_le end, maj_le = now()
          where stripe_subscription_id = $1 and fini_le is null
          returning ${COLONNES}),
       options as (update agences g set options = '{}' from a where a.objet = 'agence' and g.tenant_id = a.tenant_id and g.options <> '{}'),
       trace as (${tracer('agence.abonnement_fini', `${QUOI_SQL('a')} || jsonb_build_object('raison', a.fin_raison)`, 'a', CIBLE_SQL)}),
       descente as (${DESCENTE_SQL('a where t.formule_agence <> a.formule and')})
       select * from a`,
      [abonnementId, raison, finiLe],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /** L'abonnement qui porte la carte de l'agence : le vivant, sinon le dernier fini. */
  async deLEspace(tenantId: string): Promise<AbonnementAgence | null> {
    const res = await this.pool.query<Ligne>(
      `select ${COLONNES} from abonnements_agence where tenant_id = $1 and objet = 'agence' order by fini_le is null desc, cree_le desc limit 1`, [tenantId],
    );
    return res.rows[0] ? versAbonnement(res.rows[0]) : null;
  }

  /** Une facture d'abonnement payée, au journal de l'agence, une seule fois : Stripe redit parfois le même événement. TTC, en centimes. */
  async facturePayee(tenantId: string, facture: { id: string; centimes: number; objet: string | null; clientId: string | null; formule: string | null }): Promise<void> {
    await this.pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, detail, canal)
       select t.id, 'agence.facture_payee', 'facture', $2::text, jsonb_strip_nulls(jsonb_build_object('centimes', $3::int, 'objet', $4::text, 'clientId', $5::text, 'formule', $6::text)), 'systeme' from tenants t
        where t.id = $1 and not exists (
          select 1 from audit_log j where j.tenant_id = t.id and j.target_kind = 'facture' and j.target_id = $2::text and j.action = 'agence.facture_payee')`,
      [tenantId, facture.id, facture.centimes, facture.objet, facture.clientId, facture.formule],
    );
  }

  /** Le compte d'une agence ; `null` : toutes celles qui ont un abonnement vivant, une agence suspendue comprise (ce qu'elle paie encore s'arrête). */
  async comptes(tenantId: string | null): Promise<EtatDuCompte[]> {
    const { rows } = await this.pool.query<{ tenant_id: string; suspendue: boolean; options: OptionAgence[] }>(
      `select g.tenant_id, g.suspendue_le is not null as suspendue, g.options from agences g
        where g.tenant_id = $1::uuid or ($1::uuid is null and exists (select 1 from abonnements_agence a where a.tenant_id = g.tenant_id and a.fini_le is null))`,
      [tenantId],
    );
    const ids = rows.map((r) => r.tenant_id);
    const clients = (await this.pool.query<{ agence: string } & ClientFacture>(
      `select g.tenant_id as agence, c.* from agences g cross join lateral (${CLIENTS_FACTURES_SQL}) c where g.tenant_id = any($1::uuid[]) order by c.depuis, c.id`, [ids],
    )).rows;
    const vivants = (await this.pool.query<Ligne & { nom: string | null; jamais_lu: boolean; a_relire: boolean }>(
      `select a.*, t.name as nom, a.verifie_le is null as jamais_lu, coalesce(a.verifie_le < now() - interval '1 day', true) as a_relire
         from abonnements_agence a left join tenants t on t.id = a.client_id where a.tenant_id = any($1::uuid[]) and a.fini_le is null order by a.cree_le`, [ids],
    )).rows;
    return rows.map((r) => {
      const siens = vivants.filter((a) => a.tenant_id === r.tenant_id);
      const carte = siens.find((a) => a.objet === 'agence');
      return {
        tenantId: r.tenant_id, suspendue: r.suspendue, options: r.options,
        clients: clients.filter((c) => c.agence === r.tenant_id).map(({ agence: _agence, ...c }) => c),
        maitre: carte ? versAbonnement(carte) : null, carteNeuve: carte?.jamais_lu === true, aRelire: siens.some((a) => a.a_relire),
        vivants: siens.flatMap((l): AbonnementVendu[] => {
          const a = versAbonnement(l);
          return a.vendu === null ? [] : [{ abonnementId: a.abonnementId, livemode: a.livemode, vendu: a.vendu, periodeFin: a.periodeFin, finPrevueLe: a.finPrevueLe, nom: l.nom }];
        }),
      };
    });
  }

  /**
   * Prend ou arrête une option de l'agence : `false` quand rien ne change, ou qu'elle est suspendue. Rangées dans l'ordre d'`OPTIONS_AGENCE`.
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
   * 🔴 Le retard de la carte se recalcule d'abord sur ses abonnements : deux paiements reçus au même instant se lisent l'un l'autre encore en
   * retard (`majStatut`), et l'agence à jour serait suspendue. Un impayé abandonné depuis cette carte compte encore : elle doit finir avec lui.
   */
  async aligner(tenantId: string | null): Promise<{ suspendues: AgenceAlignee[]; reprises: AgenceAlignee[] }> {
    await this.pool.query(
      `update abonnements_agence m set statut = case when r.le is null then 'actif' else 'en_retard' end, en_retard_le = r.le, maj_le = now()
         from (select c.stripe_subscription_id as id, min(x.en_retard_le) as le
                 from abonnements_agence c left join abonnements_agence x on x.tenant_id = c.tenant_id and x.objet <> 'agence'
                  and (x.fini_le is null or (x.fin_raison = 'impaye' and x.fini_le >= c.cree_le))
                where c.objet = 'agence' and c.fini_le is null and ($1::uuid is null or c.tenant_id = $1::uuid) group by 1) r
        where m.stripe_subscription_id = r.id and m.fini_le is null and m.en_retard_le is distinct from r.le`, [tenantId],
    );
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
}
