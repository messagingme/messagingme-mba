import type { Pool } from 'pg';
import type { FormulePayee } from './offres';
import type { EssaiEspace } from './essai';

interface LigneEssai { essai_formule: FormulePayee; essai_debut_le: Date; essai_fin_le: Date }
const versEssai = (l: LigneEssai): EssaiEspace => ({ formule: l.essai_formule, debutLe: l.essai_debut_le, finLe: l.essai_fin_le });

/** Un essai échu à traiter, ou proche de sa fin à rappeler, avec ce que l'e-mail dit. */
export interface EssaiATraiter { tenantId: string; formule: FormulePayee; finLe: Date }

/**
 * L'ESSAI SANS CARTE EN BASE (migration 0363, `tenants.essai_*`). Les colonnes vivent sur l'espace : `offre_de_l_espace`
 * les lit, et c'est ce qui fait l'offre pendant l'essai. Ici, les écritures : le poser une fois, le terminer au paiement, et
 * les deux réclamations du worker (la fin traitée, le rappel de J-2), chacune posée par un seul `update` qui sert de verrou.
 */
export class PgEssaisStore {
  constructor(private readonly pool: Pool) {}

  /**
   * Pose l'essai si l'espace n'en a jamais eu (`essai_formule is null`), en UN `update` : deux clics simultanés n'en posent
   * qu'un, et un essai pris n'est jamais repoussé. Rend l'essai de l'espace, posé ou existant ; un espace inconnu lève.
   */
  async demarrer(tenantId: string, formule: FormulePayee, jours: number): Promise<{ pose: boolean; essai: EssaiEspace }> {
    const pose = await this.pool.query<LigneEssai>(
      `update tenants set essai_formule = $2, essai_debut_le = now(), essai_fin_le = now() + make_interval(days => $3::int),
              essai_rappel_le = null, essai_fin_traitee_le = null
        where id = $1::uuid and essai_formule is null
        returning essai_formule, essai_debut_le, essai_fin_le`,
      [tenantId, formule, jours],
    );
    if (pose.rows[0]) return { pose: true, essai: versEssai(pose.rows[0]) };
    const existant = await this.essaiDe(tenantId);
    if (!existant) throw new Error(`essai : espace inconnu ${tenantId}`);
    return { pose: false, essai: existant };
  }

  /** L'essai de l'espace, en cours ou fini ; `null` s'il n'en a jamais eu. */
  async essaiDe(tenantId: string): Promise<EssaiEspace | null> {
    const r = await this.pool.query<LigneEssai>(
      `select essai_formule, essai_debut_le, essai_fin_le from tenants where id = $1::uuid and essai_formule is not null`,
      [tenantId],
    );
    return r.rows[0] ? versEssai(r.rows[0]) : null;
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
