import type { Pool } from 'pg';
import { enTransaction } from '../db/transaction';
import type { ContactFilters } from '../../web/lib/partage/contact-filters';

/**
 * LES SEGMENTS ENREGISTRÉS DU MINI CRM (migration 0333, spec du 2026-12-01) : un jeu de filtres `ContactFilters` gardé
 * sous un nom, partagé par l'espace. Jamais une liste de contacts : le segment se réévalue à chaque application.
 *
 * Le store ne juge pas les filtres : il rend `filtres` brut (`unknown`), et la route les revalide à la lecture comme à
 * l'écriture. Un critère retiré depuis rend le segment illisible là-bas, jamais appliqué à vide.
 *
 * 🔴 CHAQUE REQUÊTE PORTE `tenant_id = $1` : le rôle de l'application contourne la RLS, ce filtre est le seul contrôle.
 */

export const MAX_SEGMENTS_PAR_ESPACE = 200;
export const MAX_NOM_SEGMENT = 80;

export interface SegmentEnregistre {
  id: string;
  nom: string;
  filtres: unknown;
  creePar: string | null;
  modifieLe: Date;
}

/** Un autre segment de l'espace porte déjà ce nom (sans tenir compte de la casse). */
export class NomDeSegmentPris extends Error {
  constructor() { super('nom de segment déjà pris'); }
}

/** L'espace a atteint `MAX_SEGMENTS_PAR_ESPACE`. */
export class TropDeSegments extends Error {
  constructor() { super('trop de segments'); }
}

interface Ligne { id: string; nom: string; filtres: unknown; cree_par: string | null; modifie_le: Date }

const COLONNES = 'id, nom, filtres, cree_par, modifie_le';
const versSegment = (r: Ligne): SegmentEnregistre => ({ id: r.id, nom: r.nom, filtres: r.filtres, creePar: r.cree_par, modifieLe: r.modifie_le });

/** L'index unique `segments_enregistres_nom_idx` (tenant, lower(nom)) traduit en refus lisible. */
function nomPris(err: unknown): boolean {
  const e = err as { code?: string; constraint?: string } | null;
  return e?.code === '23505' && e.constraint === 'segments_enregistres_nom_idx';
}

/** Le verrou par espace sous lequel le plafond se compte : deux créations simultanées ne le dépassent pas. */
const VERROU_ESPACE_SQL = `select pg_advisory_xact_lock(hashtext('segments-enregistres:' || $1::text))`;

export class PgSegmentsEnregistresStore {
  constructor(private readonly pool: Pool) {}

  /** Les segments de l'espace, par nom. */
  async lister(tenantId: string): Promise<SegmentEnregistre[]> {
    const res = await this.pool.query<Ligne>(
      `select ${COLONNES} from segments_enregistres where tenant_id = $1 order by lower(nom), id`, [tenantId],
    );
    return res.rows.map(versSegment);
  }

  /** Crée un segment ; `nom` est rangé sans ses espaces de bord. Lève `NomDeSegmentPris` ou `TropDeSegments`. */
  async creer(tenantId: string, nom: string, filtres: ContactFilters, par: string | null): Promise<SegmentEnregistre> {
    try {
      return await enTransaction(this.pool, async (client) => {
        await client.query(VERROU_ESPACE_SQL, [tenantId]);
        const n = await client.query<{ n: string }>('select count(*) as n from segments_enregistres where tenant_id = $1', [tenantId]);
        if (Number(n.rows[0]?.n ?? 0) >= MAX_SEGMENTS_PAR_ESPACE) throw new TropDeSegments();
        const res = await client.query<Ligne>(
          `insert into segments_enregistres (tenant_id, nom, filtres, cree_par) values ($1, $2, $3::jsonb, $4)
           returning ${COLONNES}`,
          [tenantId, nom.trim(), JSON.stringify(filtres), par],
        );
        return versSegment(res.rows[0]!);
      });
    } catch (err) {
      if (nomPris(err)) throw new NomDeSegmentPris();
      throw err;
    }
  }

  /** Renomme et/ou remplace les filtres ; `null` si le segment n'est pas de cet espace. Lève `NomDeSegmentPris`. */
  async modifier(tenantId: string, id: string, patch: { nom?: string; filtres?: ContactFilters }): Promise<SegmentEnregistre | null> {
    try {
      const res = await this.pool.query<Ligne>(
        `update segments_enregistres
            set nom = coalesce($3, nom), filtres = coalesce($4::jsonb, filtres), modifie_le = now()
          where tenant_id = $1 and id = $2
         returning ${COLONNES}`,
        [tenantId, id, patch.nom?.trim() ?? null, patch.filtres === undefined ? null : JSON.stringify(patch.filtres)],
      );
      return res.rows[0] ? versSegment(res.rows[0]) : null;
    } catch (err) {
      if (nomPris(err)) throw new NomDeSegmentPris();
      throw err;
    }
  }

  /** Supprime ; `false` si le segment n'est pas de cet espace. */
  async supprimer(tenantId: string, id: string): Promise<boolean> {
    const res = await this.pool.query('delete from segments_enregistres where tenant_id = $1 and id = $2', [tenantId, id]);
    return (res.rowCount ?? 0) > 0;
  }
}
