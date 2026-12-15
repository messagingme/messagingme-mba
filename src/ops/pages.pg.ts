import type { Pool } from 'pg';

/**
 * LES PAGES INTERNES DE /ops (migration 0357, plan `docs/superpowers/plans/2026-12-15-villes-dans-ops.md`) : la ville
 * Scaleway et la poste des e-mails, des documents HTML chargés par une session d'exploitation. Le dépôt étant public,
 * elles vivent en base et nulle part ailleurs.
 */

export interface EtatPageOps {
  cle: string;
  octets: number;
  note: string;
  modifiePar: string;
  modifieLe: Date;
}

export class PgOpsPagesStore {
  constructor(private readonly pool: Pool) {}

  /** Les pages chargées, sans leur HTML. */
  async lister(): Promise<EtatPageOps[]> {
    const res = await this.pool.query<{ cle: string; octets: number; note: string; modifie_par: string; modifie_le: Date }>(
      `select cle, octet_length(html)::int as octets, note, modifie_par, modifie_le from ops_pages order by cle`,
    );
    return res.rows.map((r) => ({ cle: r.cle, octets: r.octets, note: r.note, modifiePar: r.modifie_par, modifieLe: r.modifie_le }));
  }

  /** Le HTML d'une page, `null` si elle n'a jamais été chargée. */
  async lire(cle: string): Promise<string | null> {
    const res = await this.pool.query<{ html: string }>(`select html from ops_pages where cle = $1`, [cle]);
    return res.rows[0]?.html ?? null;
  }

  /** Charge une version : elle remplace la précédente, qui ne se garde pas (l'artifact d'origine reste la source). */
  async ecrire(cle: string, html: string, note: string, par: string): Promise<void> {
    await this.pool.query(
      `insert into ops_pages (cle, html, note, modifie_par, modifie_le) values ($1, $2, $3, $4, now())
       on conflict (cle) do update set html = excluded.html, note = excluded.note, modifie_par = excluded.modifie_par, modifie_le = now()`,
      [cle, html, note, par],
    );
  }
}
