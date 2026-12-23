import type { Pool } from 'pg';

/**
 * L'ACCÈS AU CRÉDIT IA D'UN ESPACE (plan de l'Entreprise illimitée, lot B ; décision de Julien du 2026-11-02) : le point
 * de passage UNIQUE de la question « cet espace peut-il consommer de l'IA ? ». Prépayé (Free, formule Pro, Business) :
 * un solde positif. Entreprise : illimitée, facturée au contrat, sous un plafond de sécurité par mois (100 € par défaut,
 * réglable par espace dans `/ops`), qui arrête un agent qui boucle avant qu'il ne nous coûte sans limite.
 *
 * 🔴 LA RÈGLE VIT EN SQL, `acces_credit_ia` (migration 0268) : la vectorisation la lit dans sa requête, le code ici. Une
 * seconde définition en TypeScript finirait par diverger de celle de la requête (même raison que `offre_de_l_espace`).
 * `tests/credit-ia-acces-inventaire.test.ts` refuse une lecture du solde qui décide ailleurs.
 */

/**
 * `ok` ; `epuise` : prépayé, solde nul ou négatif ; `plafond` : Entreprise, plafond de sécurité du mois atteint ; `agence` :
 * un marchand (0373) dont l'agence n'a pas ouvert l'IA, dont le budget est consommé, ou dont l'agence n'a plus de crédit. Il
 * n'a rien à recharger et aucun e-mail à recevoir : on lui dit de voir avec elle. La base, elle, rend `epuise`.
 */
export type AccesCreditIa = 'ok' | 'epuise' | 'plafond' | 'agence';

/** Ce que l'agence a choisi pour un marchand (0373) ; jamais choisi se lit `aucune`. */
export const MODES_IA_AGENCE = ['aucune', 'budget', 'illimite'] as const;
export type ModeIaAgence = (typeof MODES_IA_AGENCE)[number];

/** L'IA d'un marchand telle qu'il la voit : JAMAIS un montant (décision de Julien, 2026-12-23), une part avec un budget. */
export interface IaParAgence { nom: string; mode: ModeIaAgence; pourcentUtilise: number | null }

/** La part consommée d'un budget, de 0 à 100 ; 100 seulement quand il n'en reste rien, puisqu'à 100 l'IA est arrêtée. */
export function pourcentDuBudget(donneMicroEur: number, resteMicroEur: number): number {
  if (resteMicroEur <= 0 || donneMicroEur <= 0) return 100;
  return Math.min(99, Math.max(0, Math.floor(((donneMicroEur - resteMicroEur) / donneMicroEur) * 100)));
}

/** Ce que montrent l'onglet Crédit IA, la page des agents et Claude. Montants en micro-euros, au prix client. */
export interface EtatCreditIa {
  acces: AccesCreditIa;
  /** Une Entreprise : illimitée, son solde ne bouge pas et ne dit rien. */
  illimite: boolean;
  soldeMicroEur: number;
  /** Ce que l'IA a consommé ce mois de Paris (débits illimités) ; 0 hors Entreprise. */
  consommationDuMoisMicroEur: number;
  /** Le plafond de sécurité du mois, celui de l'espace ou le défaut ; `null` hors Entreprise. */
  plafondMicroEur: number | null;
  /** Un marchand : son IA vient de son agence. Son solde vaut 0 et ne dit rien. `null` pour tout autre espace. */
  agence: IaParAgence | null;
}

/**
 * Un accès lu est gardé dix secondes, et seulement pour une Entreprise : sa consommation du mois se recalcule sur ses
 * débits, et un plafond de sécurité peut mordre dix secondes plus tard sans dommage. Un prépayé se relit à chaque fois :
 * son solde est la limite de ce qu'il a payé, au centime près.
 */
const CACHE_ENTREPRISE_MS = 10_000;

/** Le refus d'un marchand porte le nom de sa cause : son agence (la base ne rend que `ok` ou `epuise` pour lui). */
const duMarchand = (acces: AccesCreditIa, marchand: boolean): AccesCreditIa => (marchand && acces !== 'ok' ? 'agence' : acces);

export class PgAccesCreditIaStore {
  private readonly cache = new Map<string, { lu: number; acces: AccesCreditIa }>();

  constructor(
    private readonly pool: Pick<Pool, 'query'>,
    /** Le plafond par défaut d'une Entreprise, en micro-euros (`ENTREPRISE_PLAFOND_IA_EUROS_MOIS`). */
    private readonly plafondParDefautMicroEur: number,
    private readonly maintenant: () => number = () => Date.now(),
  ) {}

  /** Cet espace peut-il consommer de l'IA ? Lu avant chaque appel à un modèle qui se paie sur son crédit. */
  async acces(tenantId: string): Promise<AccesCreditIa> {
    const t = this.maintenant();
    const c = this.cache.get(tenantId);
    if (c !== undefined && t - c.lu < CACHE_ENTREPRISE_MS) return c.acces;
    const { rows } = await this.pool.query<{ acces: AccesCreditIa; illimite: boolean; marchand: boolean }>(
      `select acces_credit_ia($1::uuid, $2::bigint) as acces, offre_de_l_espace($1::uuid) = 'entreprise' as illimite,
              payeur_ia($1::uuid) <> $1::uuid as marchand`,
      [tenantId, this.plafondParDefautMicroEur],
    );
    const l = rows[0];
    // Un espace inconnu n'a rien à dépenser : un accès implicite ferait payer une consommation que personne n'a autorisée.
    const acces: AccesCreditIa = duMarchand(l?.acces ?? 'epuise', l?.marchand === true);
    if (l?.illimite === true && !l.marchand) this.cache.set(tenantId, { lu: t, acces });
    else this.cache.delete(tenantId);
    return acces;
  }

  /** L'espace est-il illimité (une Entreprise) ? Lu sans cache : un écran, un achat, une alerte. */
  async illimite(tenantId: string): Promise<boolean> {
    const { rows } = await this.pool.query<{ illimite: boolean }>(
      `select offre_de_l_espace($1::uuid) = 'entreprise' and payeur_ia($1::uuid) = $1::uuid as illimite`,
      [tenantId],
    );
    return rows[0]?.illimite === true;
  }

  /** Tout ce qu'un écran montre, en une lecture, sans cache. */
  async etat(tenantId: string): Promise<EtatCreditIa> {
    const { rows } = await this.pool.query<{
      acces: AccesCreditIa; illimite: boolean; solde: string; conso: string; plafond: string | null;
      agence_nom: string | null; ia_agence: ModeIaAgence | null; donne: string | null; reste: string | null;
    }>(
      `select acces_credit_ia($1::uuid, $2::bigint) as acces,
              offre_de_l_espace($1::uuid) = 'entreprise' as illimite,
              coalesce((select c.solde_micro_eur from agent_credits c where c.tenant_id = $1::uuid), 0) as solde,
              case when offre_de_l_espace($1::uuid) = 'entreprise' then consommation_ia_du_mois($1::uuid) else 0 end as conso,
              case when offre_de_l_espace($1::uuid) = 'entreprise'
                   then coalesce((select t.entreprise_plafond_ia_micro_eur from tenants t where t.id = $1::uuid), $2::bigint)
              end as plafond,
              a.nom as agence_nom, a.ia_agence, a.ia_agence_donne_micro_eur as donne, a.ia_agence_reste_micro_eur as reste
         from (select 1) un
         left join (select g.nom, t.ia_agence, t.ia_agence_donne_micro_eur, t.ia_agence_reste_micro_eur
                      from tenants t join agences g on g.id = t.agence_id where t.id = $1::uuid) a on true`,
      [tenantId, this.plafondParDefautMicroEur],
    );
    const l = rows[0];
    if (l != null && l.agence_nom !== null) {
      const mode = l.ia_agence ?? 'aucune';
      return {
        acces: duMarchand(l.acces, true), illimite: false, soldeMicroEur: 0, consommationDuMoisMicroEur: 0, plafondMicroEur: null,
        agence: { nom: l.agence_nom, mode, pourcentUtilise: mode === 'budget' ? pourcentDuBudget(Number(l.donne), Number(l.reste)) : null },
      };
    }
    return {
      acces: l?.acces ?? 'epuise',
      illimite: l?.illimite === true,
      soldeMicroEur: Number(l?.solde ?? 0),
      consommationDuMoisMicroEur: Number(l?.conso ?? 0),
      plafondMicroEur: l?.plafond == null ? null : Number(l.plafond),
      agence: null,
    };
  }

  /**
   * La marge que la clé Vercel d'un espace garde au-dessus de ce qu'il a consommé : le plafond du mois pour une
   * Entreprise (sa clé ne doit jamais couper avant notre plafond), zéro pour un prépayé (sa clé suit ce qu'il a payé).
   * Un marchand (0373) : ce qu'il peut encore consommer, la poche de son agence, bornée par le reste de son budget.
   */
  async margeDeCle(tenantId: string): Promise<number> {
    const { rows } = await this.pool.query<{ agence: string; a_jour: boolean; mode: ModeIaAgence | null; reste: string }>(
      `select g.tenant_id as agence, g.suspendue_le is null as a_jour, t.ia_agence as mode, t.ia_agence_reste_micro_eur as reste
         from tenants t join agences g on g.id = t.agence_id where t.id = $1::uuid`,
      [tenantId],
    );
    const m = rows[0];
    if (m) {
      if (!m.a_jour || m.mode === null || m.mode === 'aucune') return 0;
      const a = await this.etat(m.agence);
      const poche = Math.max(0, a.illimite ? (a.plafondMicroEur ?? this.plafondParDefautMicroEur) : a.soldeMicroEur);
      return m.mode === 'illimite' ? poche : Math.min(poche, Math.max(0, Number(m.reste)));
    }
    const e = await this.etat(tenantId);
    return e.illimite ? (e.plafondMicroEur ?? this.plafondParDefautMicroEur) : 0;
  }

  /**
   * Les Entreprises, leur consommation du mois, leur plafond, et si elles ont une clé de modèle : le balayage horaire des
   * alertes et des clés, et la veille du budget d'équipe Vercel (la somme des plafonds des Entreprises à clé).
   */
  async entreprises(): Promise<Array<{ tenantId: string; nom: string; consommationDuMoisMicroEur: number; plafondMicroEur: number; cle: boolean }>> {
    const { rows } = await this.pool.query<{ id: string; name: string; conso: string; plafond: string; cle: boolean }>(
      `select t.id, t.name, consommation_ia_du_mois(t.id) as conso,
              coalesce(t.entreprise_plafond_ia_micro_eur, $1::bigint) as plafond,
              exists (select 1 from agent_gateway_keys k where k.tenant_id = t.id) as cle
         from tenants t
        where offre_de_l_espace(t.id) = 'entreprise'
        order by t.id`,
      [this.plafondParDefautMicroEur],
    );
    return rows.map((r) => ({
      tenantId: r.id, nom: r.name, consommationDuMoisMicroEur: Number(r.conso), plafondMicroEur: Number(r.plafond), cle: r.cle,
    }));
  }

  /**
   * Les marchands qui ont une clé de modèle et une IA ouverte (0373), ceux d'UNE agence (son espace) ou tous : leur plafond
   * suit le crédit de l'agence, donc se remonte quand elle recharge, et au balayage horaire.
   */
  async marchandsACle(espaceAgence: string | null): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      `select t.id from tenants t join agences g on g.id = t.agence_id join agent_gateway_keys k on k.tenant_id = t.id
        where g.suspendue_le is null and t.ia_agence in ('budget', 'illimite') and ($1::uuid is null or g.tenant_id = $1::uuid)
        order by t.id`,
      [espaceAgence],
    );
    return rows.map((r) => r.id);
  }

  /**
   * Marque l'alerte d'un seuil pour le mois de Paris en cours : `true` la première fois seulement (une alerte par espace,
   * par mois et par seuil). La clé primaire tranche entre deux copies du balayage.
   */
  async marquerAlerte(tenantId: string, seuil: 80 | 100): Promise<boolean> {
    const r = await this.pool.query(
      `insert into alertes_plafond_ia (tenant_id, mois, seuil)
       values ($1, date_trunc('month', now() at time zone 'Europe/Paris')::date, $2)
       on conflict do nothing`,
      [tenantId, seuil],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * Réarme les deux alertes du mois d'un espace (relecture du lot B) : quand Julien relève un plafond dans `/ops`, 80 % et
   * 100 % du NOUVEAU plafond doivent se dire, comme la jauge Vercel se réarme sur un budget relevé.
   */
  async oublierAlertesDuMois(tenantId: string): Promise<void> {
    await this.pool.query(
      `delete from alertes_plafond_ia
        where tenant_id = $1 and mois = date_trunc('month', now() at time zone 'Europe/Paris')::date`,
      [tenantId],
    );
  }

  /** Retire la marque d'une alerte que Telegram n'a pas prise : le balayage suivant la retente. */
  async oublierAlerte(tenantId: string, seuil: 80 | 100): Promise<void> {
    await this.pool.query(
      `delete from alertes_plafond_ia
        where tenant_id = $1 and mois = date_trunc('month', now() at time zone 'Europe/Paris')::date and seuil = $2`,
      [tenantId, seuil],
    );
  }
}
