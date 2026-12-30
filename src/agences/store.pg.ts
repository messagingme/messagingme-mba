import type { Pool, PoolClient } from 'pg';
import type { OptionAgence } from '../../web/lib/partage/options-agence';
import type { ModeIaAgence } from '../agent/acces-credit';
import { enTransaction } from '../db/transaction';
import { LIGNE_PAYEE_SQL } from './ligne';
import { lireComptes, manquePour, reglerLeCompte, verrouillerLeCredit } from './mois.pg';
import { coutDuChoix, PRIX_AGENCE_HT_CENTIMES } from './prix';
import { codeDEspace } from '../ids/code';
import { OCCUPE_UNE_PLACE_SQL, roleAdminEffectifSql } from '../offres/membres';
import { insererEspace } from '../user/store.pg';
import { alignerMembres, MEME_PERSONNE } from './membres.pg';
import { DANS_UN_COMPTE_SQL } from '../comptes/sql';

/** Les formules qu'une agence donne à un marchand, sous leur nom interne (`base` est la Free). */
export const FORMULES_AGENCE = ['base', 'solo', 'pro'] as const;
export type FormuleAgence = (typeof FORMULES_AGENCE)[number];

export interface Agence { id: string; tenantId: string; nom: string; plafondFree: number; suspendueLe: string | null;
  /** Celles qu'elle a prises (0385) ; une option arrêtée, encore payée, se lit sur son mois. */
  options: OptionAgence[];
}

/** L'état du numéro d'un marchand, tel que notre base le connaît (Meta n'est pas appelé). `null` = aucun numéro. */
export interface NumeroDuMarchand { numero: string | null; etat: 'relie' | 'delie' | 'coupe'; statutMeta: string | null }

/** Ce que l'agence choisit pour l'IA d'un marchand (0373). Le budget est DONNÉ : il s'ajoute à un budget en cours. */
export type ReglageIa = { mode: 'aucune' | 'illimite' } | { mode: 'budget'; montantMicroEur: number };

/** L'IA d'un marchand, vue par son agence : son réglage, son budget, et ce qu'elle lui a coûté ce mois de Paris. */
export interface IaDuMarchand { mode: ModeIaAgence; donneMicroEur: number; resteMicroEur: number; coutDuMoisMicroEur: number }

export interface EspaceMarchand {
  id: string;
  code: string;
  nom: string;
  /** Celle que l'agence a choisie : agence suspendue, l'espace est en Free sans la perdre. */
  formule: FormuleAgence;
  /** Une formule plus haute que l'agence a arrêtée : il la garde jusqu'à la fin du mois payé. */
  formulePayee: { formule: 'solo' | 'pro'; jusquAu: string } | null;
  /** Le crédit de l'agence ne paie plus sa formule : il est en Free, et la retrouve à la recharge. */
  sansCredit: boolean;
  numero: NumeroDuMarchand | null;
  ia: IaDuMarchand;
  creditMessagesMicroEur: number;
  /** Sa ligne de crédit (0386) : prise, ou arrêtée et payée jusqu'à `jusquAu` ; `numeroDessus` : son numéro y est, ou s'y connecte ; `sansCredit` : le crédit de l'agence ne la paie plus. */
  ligne: { etat: 'prise' | 'arretee' | null; jusquAu: string | null; numeroDessus: boolean; sansCredit: boolean };
  /** Les utilisateurs du marchand, sans les gens de l'agence : ce que son offre compte. */
  utilisateurs: number;
}

export interface AgencePourOps extends Agence { espace: string; abonnementVivant: boolean }

/** L'espace `t` paie-t-il encore une formule chez Stripe ? */
const ABONNEMENT_VIVANT_SQL = 'exists (select 1 from abonnements_offre a where a.tenant_id = t.id and a.fini_le is null)';

/** `ligne` : une ligne de crédit court encore, la formule ne descend pas sous Pro ; `pas_pro` : elle ne se prend qu'en Pro. */
export type RefusAgence = 'suspendue' | 'plafond_free' | 'inconnu' | 'ligne' | 'pas_pro';
/** Le crédit de l'agence ne suffit pas : ce qu'il manque, en centimes. Rien n'est écrit. */
export interface ManqueCredit { manque: number }

interface LigneAgence { id: string; tenant_id: string; nom: string; plafond_free: number; suspendue_le: Date | null; options: OptionAgence[] }
const LIGNE = 'id, tenant_id, nom, plafond_free, suspendue_le, options';
const versAgence = (r: LigneAgence): Agence => ({
  id: r.id, tenantId: r.tenant_id, nom: r.nom, plafondFree: r.plafond_free, suspendueLe: r.suspendue_le?.toISOString() ?? null, options: r.options,
});

/**
 * LES AGENCES ET LEURS ESPACES MARCHANDS (0367). 🔴 Isolation : un espace marchand ne se lit ni ne s'écrit que par
 * `agence_id`, celui de l'agence de la session. Les écritures verrouillent la ligne de l'agence d'abord, ce qui sérialise le
 * plafond de Free, la suspension et l'alignement des membres.
 */
export class PgAgencesStore {
  constructor(private readonly pool: Pool) {}

  /** L'agence dont `tenantId` est l'espace (`null` : aucune), et si `clientId` est un de ses marchands. */
  async contexte(tenantId: string, clientId: string | null): Promise<{ agence: Agence; estClient: boolean } | null> {
    const r = await this.pool.query<LigneAgence & { est_client: boolean }>(
      `select g.id, g.tenant_id, g.nom, g.plafond_free, g.suspendue_le, g.options,
              exists (select 1 from tenants t where t.id = $2::uuid and t.agence_id = g.id) as est_client
         from agences g where g.tenant_id = $1`,
      [tenantId, clientId],
    );
    return r.rows[0] ? { agence: versAgence(r.rows[0]), estClient: r.rows[0].est_client } : null;
  }

  /** L'agence de cet espace et son nom chez elle ; `null` : un client direct. */
  async agenceDuClient(clientId: string): Promise<{ tenantId: string; client: string } | null> {
    const { rows } = await this.pool.query<{ tenant_id: string; client: string }>(
      'select g.tenant_id, t.name as client from tenants t join agences g on g.id = t.agence_id where t.id = $1', [clientId],
    );
    return rows[0] ? { tenantId: rows[0].tenant_id, client: rows[0].client } : null;
  }

  /**
   * Le compte d'administrateur que `userId`, membre de l'espace `tenantId`, a chez ce client de SON agence (`alignerMembres` le pose) ;
   * `null` : pas un de ses clients, espace suspendu, ou plus d'accès. 🔴 L'isolation de Claude chez les clients d'une agence tient dans
   * cette seule requête (`src/mcp/agence.ts`) : l'agence, le client et la personne s'y vérifient ensemble, à chaque appel.
   */
  async entrer(tenantId: string, clientId: string, userId: string): Promise<{ id: string; nom: string; userId: string } | null> {
    const { rows } = await this.pool.query<{ id: string; nom: string; user_id: string }>(
      `select t.id, t.name as nom, c.id as user_id
         from agences g
         join tenants t on t.agence_id = g.id and t.id = $2::uuid and t.status <> 'locked'
         join users m on m.tenant_id = g.tenant_id and m.id = $3::uuid and m.disabled_at is null and not m.invitation_en_attente
         join users c on c.tenant_id = t.id and ${MEME_PERSONNE('c', 'm')}
          and c.disabled_at is null and not c.invitation_en_attente and ${roleAdminEffectifSql('c')}
        where g.tenant_id = $1
        order by c.membre_agence desc, c.id limit 1`,
      [tenantId, clientId, userId],
    );
    return rows[0] ? { id: rows[0].id, nom: rows[0].nom, userId: rows[0].user_id } : null;
  }

  /**
   * L'état de l'espace `clientId` s'il est un client de l'agence de l'espace `tenantId`, `null` sinon. 🔴 L'isolation de la clé d'API d'une
   * agence chez ses clients (`X-Client-Id`, `src/auth/api-key.ts`) tient dans cette requête, faite à chaque appel.
   */
  async statutDuClient(tenantId: string, clientId: string): Promise<string | null> {
    return (await this.pool.query<{ status: string }>(
      'select t.status from agences g join tenants t on t.agence_id = g.id and t.id = $2 where g.tenant_id = $1', [tenantId, clientId],
    )).rows[0]?.status ?? null;
  }

  /** Le domaine propre de l'agence (0383), ou `null`. */
  async domainePropre(agenceId: string): Promise<string | null> {
    return (await this.pool.query<{ domaine_propre: string | null }>('select domaine_propre from agences where id = $1', [agenceId])).rows[0]?.domaine_propre ?? null;
  }

  /** Ce domaine est-il celui d'une AUTRE agence ? À lire avant de toucher à son renvoi chez Vercel. */
  async domainePris(agenceId: string, domaine: string): Promise<boolean> {
    return ((await this.pool.query('select 1 from agences where domaine_propre = $2 and id <> $1', [agenceId, domaine])).rowCount ?? 0) > 0;
  }

  /** L'écrit, DÉJÀ vérifié par l'appelant, ou le retire. `pris` : c'est celui d'une autre agence. Rend celui d'avant. */
  async poserDomainePropre(agenceId: string, domaine: string | null): Promise<{ avant: string | null } | 'pris'> {
    try {
      return await enTransaction(this.pool, async (client) => {
        const avant = (await client.query<{ domaine_propre: string | null }>('select domaine_propre from agences where id = $1 for update', [agenceId])).rows[0];
        await client.query('update agences set domaine_propre = $2 where id = $1', [agenceId, domaine]);
        return { avant: avant?.domaine_propre ?? null };
      });
    } catch (err) {
      if ((err as { constraint?: string }).constraint === 'agences_domaine_propre_idx') return 'pris';
      throw err;
    }
  }

  /** Les espaces marchands de ces agences, par nom, rangés par agence. UNE requête, quel que soit leur nombre. */
  async marchands(agenceIds: readonly string[]): Promise<Map<string, EspaceMarchand[]>> {
    const { rows } = await this.pool.query<{
      agence_id: string; id: string; name: string; public_code: string | null; formule_agence: FormuleAgence;
      ia_agence: ModeIaAgence | null; ia_donne: string; ia_reste: string; ia_mois: string; credit_messages: string; utilisateurs: number;
      a_un_numero: boolean; display_phone_number: string | null; status: string | null; delie: boolean; coupe: boolean;
      ligne: 'prise' | 'arretee' | null; ligne_jusqu_au: Date | null; sur_la_ligne: boolean; formule_payee: 'solo' | 'pro' | null; payee_jusqu_au: Date | null; sans_credit: boolean; ligne_sans_credit: boolean;
    }>(
      `select t.agence_id, t.id, t.name, t.public_code, t.formule_agence,
              t.ia_agence, t.ia_agence_donne_micro_eur as ia_donne, t.ia_agence_reste_micro_eur as ia_reste,
              (select coalesce(-sum(m.delta_micro_eur), 0) from agent_credit_mouvements m
                where m.tenant_id = t.id and m.payeur_tenant_id is not null
                  and m.at >= (date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris')) as ia_mois,
              coalesce(wa.solde_micro_eur, 0) as credit_messages,
              (select count(*) from users u where u.tenant_id = t.id and ${OCCUPE_UNE_PLACE_SQL('u')})::int as utilisateurs,
              pn.id is not null as a_un_numero, pn.display_phone_number, pn.status, pn.delie_le is not null as delie,
              coalesce(pn.coexistence and pn.coexistence_coupee_le is not null, false) as coupe,
              case when t.agence_ligne_jusqu_au = 'infinity' then 'prise' when t.agence_ligne_jusqu_au > now() then 'arretee' end as ligne,
              case when isfinite(t.agence_ligne_jusqu_au) and t.agence_ligne_jusqu_au > now() then t.agence_ligne_jusqu_au end as ligne_jusqu_au,
              coalesce(pn.par_la_ligne_le is not null, false) or exists (
                select 1 from lignes_credit_whatsapp l where l.tenant_id = t.id and l.retiree_le is null) as sur_la_ligne,
              paye.formule as formule_payee, paye.paye_jusqu_au as payee_jusqu_au,
              t.agence_sans_credit as sans_credit, t.agence_ligne_sans_credit as ligne_sans_credit
         from tenants t
         left join lateral (select a.formule, a.paye_jusqu_au from agences_mois a
                             where a.tenant_id = (select g.tenant_id from agences g where g.id = t.agence_id) and a.client_id = t.id and a.objet = 'client' and a.fini_le is null
                               and (t.formule_agence = 'base' or (t.formule_agence = 'solo' and a.formule = 'pro')) limit 1) paye on true
         left join credits_whatsapp wa on wa.tenant_id = t.id
         left join lateral (select p.id, p.display_phone_number, p.status, p.delie_le, p.coexistence, p.coexistence_coupee_le, p.par_la_ligne_le
                              from phone_numbers p where p.tenant_id = t.id order by p.created_at limit 1) pn on true
        where t.agence_id = any($1::uuid[])
        order by lower(t.name), t.id`,
      [[...agenceIds]],
    );
    const parAgence = new Map<string, EspaceMarchand[]>(agenceIds.map((id) => [id, []]));
    for (const r of rows) {
      parAgence.get(r.agence_id)!.push({
        id: r.id, code: codeDEspace(r.id, r.public_code), nom: r.name, formule: r.formule_agence,
        formulePayee: r.formule_payee && { formule: r.formule_payee, jusquAu: r.payee_jusqu_au!.toISOString() }, sansCredit: r.sans_credit,
        numero: r.a_un_numero ? { numero: r.display_phone_number, etat: r.delie ? 'delie' : r.coupe ? 'coupe' : 'relie', statutMeta: r.status } : null,
        ia: { mode: r.ia_agence ?? 'aucune', donneMicroEur: Number(r.ia_donne), resteMicroEur: Number(r.ia_reste), coutDuMoisMicroEur: Number(r.ia_mois) },
        creditMessagesMicroEur: Number(r.credit_messages), utilisateurs: r.utilisateurs,
        ligne: { etat: r.ligne, jusquAu: r.ligne_jusqu_au?.toISOString() ?? null, numeroDessus: r.sur_la_ligne, sansCredit: r.ligne_sans_credit },
      });
    }
    return parAgence;
  }

  /** Toutes les agences, pour `/ops` : leur espace, et un abonnement payé encore vivant chez Stripe. */
  async toutes(): Promise<AgencePourOps[]> {
    const { rows } = await this.pool.query<LigneAgence & { espace: string; abonnement_vivant: boolean }>(
      `select g.id, g.tenant_id, g.nom, g.plafond_free, g.suspendue_le, g.options, t.name as espace, ${ABONNEMENT_VIVANT_SQL} as abonnement_vivant
         from agences g join tenants t on t.id = g.tenant_id order by lower(g.nom), g.id`,
    );
    return rows.map((r) => ({ ...versAgence(r), espace: r.espace, abonnementVivant: r.abonnement_vivant }));
  }

  /**
   * Ouvre une agence sur un espace existant, ou la règle : son nom, son plafond de Free, sa suspension. Une agence déjà
   * suspendue garde sa date, qui fait courir la grâce de la conservation. L'espace d'un marchand n'en devient pas une.
   */
  async regler(tenantId: string, r: { nom: string; plafondFree: number; suspendue: boolean }): Promise<
    { avant: Agence | null; apres: Agence; abonnementVivant: boolean } | 'inconnu' | 'marchand' | 'compte'
  > {
    return enTransaction(this.pool, async (client) => {
      const t = (await client.query<{ agence_id: string | null; abonnement_vivant: boolean }>(
        `select t.agence_id, ${ABONNEMENT_VIVANT_SQL} as abonnement_vivant from tenants t where t.id = $1 for update of t`, [tenantId],
      )).rows[0];
      if (!t) return 'inconnu';
      if (t.agence_id !== null) return 'marchand';
      // Un compte à plusieurs numéros et une agence sont deux offres : le premier numéro comme le numéro ajouté sont refusés.
      // Lu APRÈS le verrou, dans sa propre requête : un rattachement validé pendant l'attente doit se voir.
      const compte = await client.query(`select 1 from tenants t where t.id = $1 and ${DANS_UN_COMPTE_SQL('t')}`, [tenantId]);
      if ((compte.rowCount ?? 0) > 0) return 'compte';
      const avant = (await client.query<LigneAgence>(
        `select ${LIGNE} from agences where tenant_id = $1 for update`, [tenantId],
      )).rows[0];
      const apres = (await client.query<LigneAgence>(
        `insert into agences (tenant_id, nom, plafond_free, suspendue_le)
         values ($1, $2, $3, case when $4::boolean then now() end)
         on conflict (tenant_id) do update set nom = excluded.nom, plafond_free = excluded.plafond_free,
           suspendue_le = case when $4::boolean then coalesce(agences.suspendue_le, now()) end
         returning ${LIGNE}`,
        [tenantId, r.nom, r.plafondFree, r.suspendue],
      )).rows[0]!;
      return { avant: avant ? versAgence(avant) : null, apres: versAgence(apres), abonnementVivant: t.abonnement_vivant };
    });
  }

  /** L'agence, sa ligne verrouillée jusqu'à la fin de la transaction ; un refus si elle est suspendue. */
  private async verrouiller(client: PoolClient, agenceId: string): Promise<LigneAgence | RefusAgence> {
    const g = (await client.query<LigneAgence>(
      `select ${LIGNE} from agences where id = $1 for update`, [agenceId],
    )).rows[0];
    if (!g) return 'inconnu';
    return g.suspendue_le === null ? g : 'suspendue';
  }

  /** Le plafond de Free est-il atteint ? À lire sous le verrou de l'agence : deux gestes simultanés s'y suivent. */
  private async freeAuPlafond(client: PoolClient, g: LigneAgence): Promise<boolean> {
    const n = await client.query<{ n: number }>(
      `select count(*)::int as n from tenants where agence_id = $1 and formule_agence = 'base'`, [g.id],
    );
    return n.rows[0]!.n >= g.plafond_free;
  }

  /** Ce qu'il manque au crédit de l'agence pour donner cette formule à ce client, en centimes. Verrouille le crédit, avant tout client. */
  private async manqueDuChoix(client: PoolClient, g: LigneAgence, clientId: string | null, formule: FormuleAgence): Promise<number> {
    const solde = await verrouillerLeCredit(client, g.tenant_id);
    if (formule === 'base') return 0;
    return manquePour(coutDuChoix((await lireComptes(client, g.tenant_id))[0]!, clientId, formule, new Date()), solde);
  }

  /** Ouvre l'espace d'un marchand et y met les gens de l'agence, en une transaction. Sans numéro encore, rien ne se débite. */
  async creerMarchand(agenceId: string, nom: string, formule: FormuleAgence, ia: ReglageIa): Promise<{ id: string } | RefusAgence | ManqueCredit> {
    return enTransaction(this.pool, async (client) => {
      const g = await this.verrouiller(client, agenceId);
      if (typeof g === 'string') return g;
      if (formule === 'base' && await this.freeAuPlafond(client, g)) return 'plafond_free';
      const manque = await this.manqueDuChoix(client, g, null, formule);
      if (manque > 0) return { manque };
      const { tenantId } = await insererEspace(client, nom, 'console', null);
      await client.query('update tenants set agence_id = $2, formule_agence = $3, formule_agence_le = now() where id = $1', [tenantId, g.id, formule]);
      await this.ecrireIa(client, g.id, tenantId, ia);
      await alignerMembres(client, g.id);
      return { id: tenantId };
    });
  }

  /**
   * Une instruction, sans lecture préalable : un débit peut faire baisser le reste au même moment. Un budget redonné à qui
   * en a un S'AJOUTE (le dépassement d'un dernier tour compris) ; donné à qui n'en avait pas, il repart de zéro.
   */
  private async ecrireIa(client: PoolClient, agenceId: string, clientId: string, ia: ReglageIa): Promise<void> {
    await client.query(
      `update tenants
          set ia_agence = $3,
              ia_agence_donne_micro_eur = case when $3 <> 'budget' then 0 when ia_agence = 'budget' then ia_agence_donne_micro_eur + $4::bigint else $4::bigint end,
              ia_agence_reste_micro_eur = case when $3 <> 'budget' then 0 when ia_agence = 'budget' then ia_agence_reste_micro_eur + $4::bigint else $4::bigint end
        where id = $1 and agence_id = $2`,
      [clientId, agenceId, ia.mode, ia.mode === 'budget' ? ia.montantMicroEur : 0],
    );
  }

  /** Règle l'IA d'un marchand et rend l'ancien réglage. */
  async reglerIa(agenceId: string, clientId: string, ia: ReglageIa): Promise<{ avant: ModeIaAgence } | RefusAgence> {
    return enTransaction(this.pool, async (client) => {
      const g = await this.verrouiller(client, agenceId);
      if (typeof g === 'string') return g;
      const t = (await client.query<{ ia_agence: ModeIaAgence | null }>(
        'select ia_agence from tenants where id = $1 and agence_id = $2 for no key update', [clientId, g.id],
      )).rows[0];
      if (!t) return 'inconnu';
      await this.ecrireIa(client, g.id, clientId, ia);
      return { avant: t.ia_agence ?? 'aucune' };
    });
  }

  /**
   * Change la formule d'un marchand et rend l'ancienne. Ce qu'elle coûte se débite dans la même transaction : son premier mois, ou la
   * différence de Solo à Pro. Descendre ne rend rien : il garde le mois payé.
   * 🔴 La même formule redemandée n'écrit rien : sa date fait courir la grâce de la conservation, un second clic la repousserait.
   */
  async changerFormule(agenceId: string, clientId: string, formule: FormuleAgence): Promise<{ avant: FormuleAgence } | RefusAgence | ManqueCredit> {
    return enTransaction(this.pool, async (client) => {
      const g = await this.verrouiller(client, agenceId);
      if (typeof g === 'string') return g;
      const manque = await this.manqueDuChoix(client, g, clientId, formule);
      const t = (await client.query<{ formule_agence: FormuleAgence; ligne: boolean }>(
        'select formule_agence, coalesce(agence_ligne_jusqu_au > now(), false) as ligne from tenants where id = $1 and agence_id = $2 for update', [clientId, g.id],
      )).rows[0];
      if (!t) return 'inconnu';
      if (t.formule_agence === formule) return { avant: formule };
      // 🔴 La ligne ne va qu'avec Pro : descendre couperait les envois d'un numéro que Meta ne facture plus par une carte.
      if (t.ligne && formule !== 'pro') return 'ligne';
      if (formule === 'base' && await this.freeAuPlafond(client, g)) return 'plafond_free';
      if (manque > 0) return { manque };
      await client.query(
        'update tenants set formule_agence = $3, formule_agence_le = now(), agence_sans_credit = false where id = $1 and agence_id = $2', [clientId, g.id, formule],
      );
      await reglerLeCompte(client, g.tenant_id);
      return { avant: t.formule_agence };
    });
  }

  /**
   * Prend ou arrête la ligne de crédit d'un client (0386). Prise, son premier mois se débite dès que le numéro du client passe par elle.
   * Arrêtée, elle court jusqu'à la fin du mois payé, tout de suite s'il n'y en a pas. Rend l'échéance (`null` : aucune, prise ou finie).
   */
  async choisirLigne(agenceId: string, clientId: string, prise: boolean): Promise<{ change: boolean; jusquAu: Date | null } | RefusAgence | ManqueCredit> {
    return enTransaction(this.pool, async (client) => {
      const g = await this.verrouiller(client, agenceId);
      if (typeof g === 'string') return g;
      const solde = await verrouillerLeCredit(client, g.tenant_id);
      const t = (await client.query<{ formule_agence: FormuleAgence; prise: boolean; jusqu_au: Date | null; payee: Date | null }>(
        `select t.formule_agence, coalesce(t.agence_ligne_jusqu_au = 'infinity', false) as prise,
                case when isfinite(t.agence_ligne_jusqu_au) then t.agence_ligne_jusqu_au end as jusqu_au,
                (select m.paye_jusqu_au from agences_mois m
                  where m.tenant_id = $3 and m.objet = 'ligne' and m.client_id = t.id and m.fini_le is null and m.paye_jusqu_au > now()) as payee
           from tenants t where t.id = $1 and t.agence_id = $2 for update of t`,
        [clientId, g.id, g.tenant_id],
      )).rows[0];
      if (!t) return 'inconnu';
      if (t.prise === prise) return { change: false, jusquAu: t.jusqu_au };
      if (prise && t.formule_agence !== 'pro') return 'pas_pro';
      const manque = prise && t.payee === null ? manquePour(PRIX_AGENCE_HT_CENTIMES.ligne, solde) : 0;
      if (manque > 0) return { manque };
      const jusquAu = prise ? null : t.payee;
      await client.query(
        `update tenants set agence_ligne_jusqu_au = case when $3::boolean then 'infinity'::timestamptz else $4::timestamptz end, agence_ligne_sans_credit = false
          where id = $1 and agence_id = $2`,
        [clientId, g.id, prise, jusquAu],
      );
      await reglerLeCompte(client, g.tenant_id);
      return { change: true, jusquAu };
    });
  }

  /**
   * Les clients dont les lignes ne suivent plus ce que leur agence paie : à arrêter (la ligne finie, l'agence suspendue) ou à relancer
   * (reprise, agence rouverte). Lu par la passe de l'API, qui seule tient l'attache du partenaire.
   */
  async lignesAAligner(max: number): Promise<Array<{ tenantId: string; payee: boolean }>> {
    const { rows } = await this.pool.query<{ id: string; payee: boolean }>(
      `select x.id, x.payee
         from (select t.id, ${LIGNE_PAYEE_SQL('t', 'g')} as payee from tenants t join agences g on g.id = t.agence_id) x
        where exists (select 1 from lignes_credit_whatsapp l
                       where l.tenant_id = x.id and l.origine = 'option' and l.retiree_le is null and (l.arretee_le is null) <> x.payee)
        order by x.id limit $1`,
      [max],
    );
    return rows.map((r) => ({ tenantId: r.id, payee: r.payee }));
  }
}
