import type { Pool } from 'pg';
import { ESPACES_COMPTES_SQL } from '../comptes/sql';
import type { SourceOffres } from '../offres/offre.pg';
import type { Offre } from '../offres/offres';
import { LimiteOffreError } from '../offres/refus';

/**
 * Les tableaux enregistrés d'Analytics > Mes tableaux. Un tableau est une sélection (scénario, nom, mesures),
 * jamais des chiffres : les compteurs se recalculent à la lecture, donc restent justes sur une autre période.
 */
export interface MesureRetenue {
  cle: string;
  label: string;
  kind: string;
  handle: string | null;
}

export interface WorkflowReport {
  id: string;
  workflowId: string;
  name: string;
  mesures: MesureRetenue[];
  updatedAt: string;
}

/** Nom déjà pris dans cet espace : l'appelant le traduit en 409, pas en 500. */
export class NomDeTableauDejaPris extends Error {
  constructor() {
    super('un tableau porte déjà ce nom');
    this.name = 'NomDeTableauDejaPris';
  }
}

export class PgWorkflowReportStore {
  /** @param offres l'offre de l'espace, dont la limite de tableaux garde la création. Requise : un câblage qui l'oublie ne compile pas. */
  constructor(private readonly pool: Pool, private readonly offres: SourceOffres) {}

  async list(tenantId: string): Promise<WorkflowReport[]> {
    const res = await this.pool.query<Ligne>(
      `select id, workflow_id, name, mesures, updated_at
         from workflow_reports where tenant_id = $1 order by updated_at desc limit 200`,
      [tenantId],
    );
    return res.rows.map(versReport);
  }

  /**
   * Crée un tableau, ou met à jour celui dont l'`id` est fourni (un seul chemin d'écriture, pour ne pas diverger
   * sur la validation ou le scope tenant). `id` inconnu ou d'un autre espace -> null, jamais une création sous
   * un id imposé par l'appelant.
   *
   * 🔴 La limite de l'offre (`Limites.tableaux`, 4 en Business) se tient ICI, sur la création seule : l'écran, l'outil MCP et
   * le CSM y passent tous. Atteinte, elle lève `LimiteOffreError` (402). Un espace au-dessus garde ses tableaux et les
   * modifie. ⚠️ Comptée dans l'insertion, sans verrou : deux créations simultanées à la dernière place peuvent passer
   * toutes les deux, ce qu'une limite commerciale tolère (comme `verifierPlaceAutomation`).
   */
  async save(
    tenantId: string,
    input: { id?: string; workflowId: string; name: string; mesures: MesureRetenue[] },
  ): Promise<WorkflowReport | null> {
    const params = [tenantId, input.workflowId, input.name, JSON.stringify(input.mesures)];
    const limite = input.id ? null : await this.limite(tenantId);
    try {
      const res = input.id
        ? await this.pool.query<Ligne>(
            `update workflow_reports set workflow_id = $2, name = $3, mesures = $4::jsonb, updated_at = now()
              where tenant_id = $1 and id = $5
              returning id, workflow_id, name, mesures, updated_at`,
            [...params, input.id],
          )
        : await this.pool.query<Ligne>(
            `insert into workflow_reports (tenant_id, workflow_id, name, mesures)
             select $1::uuid, $2::uuid, $3::text, $4::jsonb
              where $5::int is null or (select count(*) from workflow_reports where tenant_id = any(${ESPACES_COMPTES_SQL('$1::uuid')})) < $5::int
             returning id, workflow_id, name, mesures, updated_at`,
            [...params, limite?.max ?? null],
          );
      const r = res.rows[0];
      if (!r && limite !== null) throw new LimiteOffreError(tenantId, 'tableaux', limite.max, { offre: limite.offre });
      return r ? versReport(r) : null;
    } catch (err) {
      // 23505 = unicité (tenant_id, name) : une erreur de saisie, pas une panne. En 500, Cloudflare remplacerait
      // le message par sa page d'erreur.
      if ((err as { code?: string }).code === '23505') throw new NomDeTableauDejaPris();
      throw err;
    }
  }

  /** La limite de tableaux de l'offre de l'espace ; `null` sans limite. */
  private async limite(tenantId: string): Promise<{ max: number; offre: Offre } | null> {
    const { offre, droits } = await this.offres.offreDe(tenantId);
    return droits.limites.tableaux === null ? null : { max: droits.limites.tableaux, offre };
  }

  /** Renvoie true si un tableau a bien été supprimé (false = inconnu ou hors de cet espace). */
  async remove(tenantId: string, id: string): Promise<boolean> {
    const res = await this.pool.query('delete from workflow_reports where tenant_id = $1 and id = $2', [tenantId, id]);
    return (res.rowCount ?? 0) > 0;
  }
}

interface Ligne {
  id: string;
  workflow_id: string;
  name: string;
  mesures: MesureRetenue[] | null;
  updated_at: Date;
}

const versReport = (r: Ligne): WorkflowReport => ({
  id: r.id,
  workflowId: r.workflow_id,
  name: r.name,
  mesures: Array.isArray(r.mesures) ? r.mesures : [],
  updatedAt: r.updated_at.toISOString(),
});
