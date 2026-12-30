import type { Pool } from 'pg';
import type { FormulePayee } from './offres';
import type { EssaiEspace } from './essai';

interface LigneEssai { essai_formule: FormulePayee; essai_debut_le: Date; essai_fin_le: Date | null }
const versEssai = (l: LigneEssai): EssaiEspace => ({ formule: l.essai_formule, debutLe: l.essai_debut_le, finLe: l.essai_fin_le });
/**
 * Un essai EN ATTENTE du numéro a pour fin `'infinity'` (Julien, 2026-12-18 : « l'essai démarre quand il a branché un
 * numéro ») : `offre_de_l_espace` le voit en cours, et les réclamations de fin et de rappel ne l'atteignent jamais. Elle
 * sort d'ici en `null` (`nullif`) : le pilote `pg` la lirait en nombre, pas en date.
 */
const COLONNES = `essai_formule, essai_debut_le, nullif(essai_fin_le, 'infinity') as essai_fin_le`;
/** L'espace a-t-il un numéro rattaché (`phone_numbers`, délié compris, la règle de l'Accueil) ? */
const A_SON_NUMERO = `exists (select 1 from phone_numbers p where p.tenant_id = tenants.id)`;
/**
 * Ce qui lance l'essai (2026-12-24, « des clients n'auront pas branché WhatsApp ») : le numéro, ou un premier visiteur du chat du
 * site, dont la fiche naît au premier message. Servi par l'index partiel de 0376.
 */
const A_UN_CANAL = `(${A_SON_NUMERO} or exists (select 1 from contacts c where c.tenant_id = tenants.id and c.visiteur_id is not null))`;
/**
 * 🔴 La ligne de crédit vivante de l'espace, prise pendant un essai Pro EN ATTENTE (relecture du 2026-12-18) : elle demande
 * la formule Pro, et `finisAvecOption` ne la retrouve qu'à la fin d'un essai PRO. Changer l'essai de formule ou revenir en
 * Free la laisserait payée sans droit, sans que rien ne la termine : tant qu'elle vit, l'essai en attente ne bouge plus.
 */
const SANS_LIGNE = `not exists (select 1 from options_credit_whatsapp o where o.tenant_id = tenants.id and o.fini_le is null)`;

/** Un essai échu à traiter, ou proche de sa fin à rappeler, avec ce que l'e-mail dit. `parLeChat` : lancé sans aucun numéro, par un visiteur du site. */
export interface EssaiATraiter { tenantId: string; formule: FormulePayee; finLe: Date; parLeChat?: true }

/**
 * L'ESSAI SANS CARTE EN BASE (migration 0363, `tenants.essai_*`). Les colonnes vivent sur l'espace : `offre_de_l_espace`
 * les lit, et c'est ce qui fait l'offre pendant l'essai. Ici, les écritures : le poser une fois, le terminer au paiement, et
 * les deux réclamations du worker (la fin traitée, le rappel de J-2), chacune posée par un seul `update` qui sert de verrou.
 */
export class PgEssaisStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Pose l'essai si l'espace n'en a jamais eu, ou change la formule d'un essai EN ATTENTE, en UN `update` : deux clics
   * simultanés n'en posent qu'un, et un essai lancé n'est jamais repoussé. Lancé tout de suite si l'espace a déjà un
   * canal (`A_UN_CANAL`) ; sinon en attente (fin `'infinity'`), lancé par le worker (`lancerEnAttente`). Rend l'essai de
   * l'espace, posé ou existant ; un espace inconnu lève. 🔴 Jamais dans l'espace d'un marchand, dont l'agence tient la formule
   * (0367), ni dans un numéro ajouté à un compte, dont la formule est celle du principal (0396) : la route et l'outil l'ont
   * déjà refusé, celui qui arriverait ici lève.
   */
  async demarrer(tenantId: string, formule: FormulePayee, jours: number): Promise<{ pose: boolean; essai: EssaiEspace; ligne?: true }> {
    const pose = await this.pool.query<LigneEssai>(
      `update tenants set essai_formule = $2, essai_debut_le = now(),
              essai_fin_le = case when ${A_UN_CANAL} then now() + make_interval(days => $3::int) else 'infinity'::timestamptz end,
              essai_rappel_le = null, essai_fin_traitee_le = null
        where id = $1::uuid and agence_id is null and compte_id is null
          and (essai_formule is null or (essai_fin_le = 'infinity' and essai_formule <> $2 and ${SANS_LIGNE}))
        returning ${COLONNES}`,
      [tenantId, formule, jours],
    );
    if (pose.rows[0]) return { pose: true, essai: versEssai(pose.rows[0]) };
    const existant = await this.essaiDe(tenantId);
    if (!existant) throw new Error(`essai : espace inconnu ${tenantId}`);
    if (existant.finLe === null && existant.formule !== formule && await this.aUneLigne(tenantId)) return { pose: false, essai: existant, ligne: true };
    return { pose: false, essai: existant };
  }

  /** L'essai de l'espace, en cours ou fini ; `null` s'il n'en a jamais eu. */
  async essaiDe(tenantId: string): Promise<EssaiEspace | null> {
    const r = await this.pool.query<LigneEssai>(
      `select ${COLONNES} from tenants where id = $1::uuid and essai_formule is not null`,
      [tenantId],
    );
    return r.rows[0] ? versEssai(r.rows[0]) : null;
  }

  /** Efface un essai EN ATTENTE (le retour en Free dans le tunnel) ; sinon dit s'il est lancé ou absent. */
  async abandonner(tenantId: string): Promise<'abandonne' | 'lance' | 'aucun' | 'ligne'> {
    const r = await this.pool.query(
      `update tenants set essai_formule = null, essai_debut_le = null, essai_fin_le = null, essai_rappel_le = null, essai_fin_traitee_le = null
        where id = $1::uuid and essai_fin_le = 'infinity' and ${SANS_LIGNE}`,
      [tenantId],
    );
    if ((r.rowCount ?? 0) > 0) return 'abandonne';
    const e = await this.essaiDe(tenantId);
    if (e === null) return 'aucun';
    return e.finLe === null ? 'ligne' : 'lance';
  }

  private async aUneLigne(tenantId: string): Promise<boolean> {
    const r = await this.pool.query(`select 1 from options_credit_whatsapp where tenant_id = $1::uuid and fini_le is null`, [tenantId]);
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * Lance les essais EN ATTENTE dont l'espace a désormais un canal : début maintenant, fin dans les jours de sa formule.
   * Appelé par la tâche du worker chaque minute : un seul endroit pour tous les chemins de connexion (fenêtre de Meta, du
   * partenaire, rattachement par code) et pour le chat du site. Un `update` : deux workers ne lancent pas deux fois.
   */
  async lancerEnAttente(jours: Readonly<Record<FormulePayee, number>>): Promise<EssaiATraiter[]> {
    const r = await this.pool.query<{ id: string; essai_formule: FormulePayee; essai_fin_le: Date; a_son_numero: boolean }>(
      `update tenants set essai_debut_le = now(),
              essai_fin_le = now() + make_interval(days => case when essai_formule = 'solo' then $1::int else $2::int end)
        where essai_fin_le = 'infinity' and agence_id is null and ${A_UN_CANAL}
        returning id, essai_formule, essai_fin_le, ${A_SON_NUMERO} as a_son_numero`,
      [jours.solo, jours.pro],
    );
    return r.rows.map((l) => ({
      tenantId: l.id, formule: l.essai_formule, finLe: l.essai_fin_le, ...(l.a_son_numero ? {} : { parLeChat: true as const }),
    }));
  }

  /**
   * Termine l'essai en cours parce qu'une formule vient d'être payée : la fin ramenée à maintenant, et la fin marquée
   * traitée (le worker n'enverra pas « vous êtes revenu en Free » à un client qui vient de payer). Sans effet hors essai.
   */
  async terminer(tenantId: string): Promise<boolean> {
    const r = await this.pool.query(
      // La fin reste APRÈS le début (le CHECK de 0363), au plus près : un essai payé dans sa première seconde ne « court » plus.
      `update tenants set essai_fin_le = greatest(essai_debut_le + interval '1 microsecond', now()),
              essai_fin_traitee_le = coalesce(essai_fin_traitee_le, now())
        where id = $1::uuid and essai_fin_le > now()`,
      [tenantId],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * Réclame UN essai échu pas encore traité, en le marquant traité dans le même `update` (`skip locked` : deux workers ne
   * prennent jamais le même). Le worker relit ensuite l'offre : un espace qui a payé entre-temps ne reçoit rien.
   */
  async reclamerUneFin(): Promise<EssaiATraiter | null> {
    const r = await this.pool.query<{ id: string; essai_formule: FormulePayee; essai_fin_le: Date }>(
      `update tenants set essai_fin_traitee_le = now()
        where id = (select id from tenants
                     where essai_fin_le <= now() and essai_fin_traitee_le is null
                     order by essai_fin_le limit 1 for update skip locked)
        returning id, essai_formule, essai_fin_le`,
    );
    const l = r.rows[0];
    return l ? { tenantId: l.id, formule: l.essai_formule, finLe: l.essai_fin_le } : null;
  }

  /**
   * Les espaces sortis d'un essai PRO sans carte dont l'option Ligne de crédit, prise PENDANT l'essai, vit encore alors
   * que plus aucune offre n'y donne droit (2026-12-18, `finirLesOptionsDesEssais`). Trois bornes, chacune voulue :
   * - l'offre se lit par `offre_de_l_espace`, et les trois qui donnent droit à l'option sont celles de `aDroit` (le
   *   câblage de la fin de droit) : un espace qui a payé la formule Pro, ou qu'on a passé en Business, garde son option ;
   * - l'option née APRÈS la fin de l'essai n'est pas d'ici : c'est une option payée sans droit, dont la fin a son propre
   *   cas (`payee_sans_droit` : un e-mail aux administrateurs et un remboursement à décider), que ce passage lui volerait ;
   * - le Solo n'a pas de ligne de crédit, donc seul un essai Pro a pu en prendre une.
   */
  async finisAvecOption(max: number): Promise<string[]> {
    const r = await this.pool.query<{ id: string }>(
      `select t.id from tenants t
        where t.essai_formule = 'pro' and t.essai_fin_le <= now()
          and offre_de_l_espace(t.id) not in ('pro', 'business', 'entreprise')
          and exists (select 1 from options_credit_whatsapp o
                       where o.tenant_id = t.id and o.fini_le is null and o.cree_le <= t.essai_fin_le)
        order by t.essai_fin_le limit $1`,
      [max],
    );
    return r.rows.map((l) => l.id);
  }

  /** Réclame UN essai qui finit dans moins de 48 h et dont le rappel n'est pas parti, marqué dans le même `update`. */
  async reclamerUnRappel(): Promise<EssaiATraiter | null> {
    const r = await this.pool.query<{ id: string; essai_formule: FormulePayee; essai_fin_le: Date }>(
      `update tenants set essai_rappel_le = now()
        where id = (select id from tenants
                     where essai_fin_le > now() and essai_fin_le <= now() + interval '48 hours'
                       and essai_rappel_le is null and essai_fin_traitee_le is null
                     order by essai_fin_le limit 1 for update skip locked)
        returning id, essai_formule, essai_fin_le`,
    );
    const l = r.rows[0];
    return l ? { tenantId: l.id, formule: l.essai_formule, finLe: l.essai_fin_le } : null;
  }
}
