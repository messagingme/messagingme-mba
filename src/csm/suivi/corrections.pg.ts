import type { Pool } from 'pg';
import { ADMIN_ACTIF } from '../../mise-en-ligne/store.pg';
import type { Jalon } from './controle';
import { TENTATIVES_MAX, type ConstatDuJ1, type ConstatReclame, type FinDeCorrection, type MagasinDesCorrections } from './correction';

/**
 * La correction du suivi après séance en base (CSM virtuel, lot 6, livraison 6.2, migration 0362). 🔴 Chaque requête d'un
 * constat filtre son espace ; seuls la reprise et la liste des constats à corriger balaient tous les espaces, et la liste ne
 * rend que des identifiants. Chaque transition est UNE requête conditionnelle : la réclamation (`a_corriger` vers
 * `en_correction`, sous un jeton neuf), la marque, la conclusion sous le jeton.
 */

/** L'index qui tient une seule correction en cours par espace (migration 0362) : la réclamation qui le heurte n'a rien pris. */
const UNE_CORRECTION_PAR_ESPACE = 'csm_suivis_une_correction_par_espace';

/** Les constats corrigés relus au plus par réclamation : de quoi ne pas corriger deux fois un objet, pas un historique. */
const CORRIGES_LUS = 100;

function heurteLIndexDeLEspace(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === '23505'
    && 'constraint' in err && err.constraint === UNE_CORRECTION_PAR_ESPACE;
}

export class PgCorrectionsSuivi implements MagasinDesCorrections {
  constructor(private readonly pool: Pool) {}

  /**
   * Les séances coupées : un constat `en_correction` depuis avant `avant` revient à `a_corriger` s'il lui reste une
   * tentative et qu'aucune proposition n'a pu partir (la marque `proposition_le` absente), sinon il finit `interrompue`.
   * Le prédicat reprend celui de l'index unique partiel (`where etat = 'en_correction'`).
   */
  async reprendre(avant: Date): Promise<number> {
    const r = await this.pool.query(
      `update csm_suivis
          set etat = case when proposition_le is null and tentatives < $2::int then 'a_corriger' else 'sans_correction' end,
              cause = case when proposition_le is null and tentatives < $2::int then null else 'interrompue' end,
              jeton = null, en_correction_depuis = null
        where etat = 'en_correction' and en_correction_depuis < $1`,
      [avant, TENTATIVES_MAX],
    );
    return r.rowCount ?? 0;
  }

  /**
   * Les constats à corriger, tous espaces, les plus anciens d'abord : une plage de l'index partiel `csm_suivis_a_corriger`,
   * dont le prédicat est repris MOT POUR MOT (CLAUDE.md, un index partiel est un contrat avec une requête). Un espace qui a
   * déjà une correction en cours est sauté : sa réclamation buterait sur l'index unique.
   */
  async aCorriger(limite: number): Promise<Array<{ tenantId: string; id: string }>> {
    const r = await this.pool.query<{ tenant_id: string; id: string }>(
      `select s.tenant_id, s.id
         from csm_suivis s
        where etat = 'a_corriger'
          and not exists (select 1 from csm_suivis e where e.tenant_id = s.tenant_id and e.etat = 'en_correction')
        order by s.constate_le
        limit $1`,
      [limite],
    );
    return r.rows.map((x) => ({ tenantId: x.tenant_id, id: x.id }));
  }

  /**
   * La réclamation, en UNE requête dans l'espace : `a_corriger` vers `en_correction`, un jeton neuf, une tentative de plus.
   * Elle relit au même instant la mise en ligne (sa fin) et l'administrateur qui l'avait cliquée, s'il l'est encore.
   * Une seconde correction du même espace bute sur l'index unique partiel : `null`, rien n'est pris.
   */
  async reclamer(tenantId: string, id: string): Promise<ConstatReclame | null> {
    try {
      const r = await this.pool.query<{
        id: string; jeton: string; mise_en_ligne_id: string; jalon: Jalon; defauts: unknown; terminee_le: Date | null; admin: string | null;
      }>(
        `update csm_suivis s
            set etat = 'en_correction', en_correction_depuis = now(), jeton = gen_random_uuid(), tentatives = s.tentatives + 1
           from mises_en_ligne m
          where s.id = $2 and s.tenant_id = $1 and s.etat = 'a_corriger'
            and m.id = s.mise_en_ligne_id and m.tenant_id = $1
          returning s.id, s.jeton, s.mise_en_ligne_id, s.jalon, s.defauts, m.terminee_le,
                    case when ${ADMIN_ACTIF('m.acceptee_par')} then m.acceptee_par end as admin`,
        [tenantId, id],
      );
      const l = r.rows[0];
      if (!l) return null;
      return {
        id: l.id, tenantId, jeton: l.jeton, miseEnLigneId: l.mise_en_ligne_id, jalon: l.jalon, defauts: l.defauts,
        admin: l.admin, termineeLe: l.terminee_le,
      };
    } catch (err) {
      if (heurteLIndexDeLEspace(err)) return null;
      throw err;
    }
  }

  /** Les constats corrigés de l'espace depuis cette date, les plus récents d'abord. */
  async corrigesDepuis(tenantId: string, depuis: Date): Promise<Array<{ miseEnLigneId: string; defauts: unknown }>> {
    const r = await this.pool.query<{ mise_en_ligne_id: string; defauts: unknown }>(
      `select mise_en_ligne_id, defauts from csm_suivis
        where tenant_id = $1 and etat = 'corrige' and corrige_le >= $2
        order by corrige_le desc
        limit ${CORRIGES_LUS}`,
      [tenantId, depuis],
    );
    return r.rows.map((x) => ({ miseEnLigneId: x.mise_en_ligne_id, defauts: x.defauts }));
  }

  /** La marque d'avant `propose_go_live`, posée une fois, sous le jeton. */
  async marquerLaProposition(tenantId: string, id: string, jeton: string): Promise<boolean> {
    const r = await this.pool.query(
      `update csm_suivis set proposition_le = coalesce(proposition_le, now())
        where id = $2 and tenant_id = $1 and jeton = $3 and etat = 'en_correction'`,
      [tenantId, id, jeton],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * La fin, sous le jeton : `corrige` avec la page du oui proposée (une mise en ligne de l'espace, relue ici), ou
   * `sans_correction` avec sa cause. Le jeton et le début de la séance s'effacent.
   */
  async conclure(tenantId: string, id: string, jeton: string, fin: FinDeCorrection): Promise<boolean> {
    const correction = fin.etat === 'corrige' ? fin.correctionId : null;
    const r = await this.pool.query(
      `update csm_suivis
          set etat = $4::text, cause = $5::text, correction_id = $6::uuid,
              corrige_le = case when $4::text = 'corrige' then now() end,
              jeton = null, en_correction_depuis = null
        where id = $2 and tenant_id = $1 and jeton = $3 and etat = 'en_correction'
          and ($6::uuid is null or exists (select 1 from mises_en_ligne m where m.id = $6::uuid and m.tenant_id = $1))`,
      [tenantId, id, jeton, fin.etat, fin.etat === 'sans_correction' ? fin.cause : null, correction],
    );
    return (r.rowCount ?? 0) > 0;
  }

  /**
   * Le constat J+1 de la mise en ligne, dans l'espace (6.3 : ce que l'e-mail du J+1 a pu dire, que celui du J+7 ne redit
   * pas). La clé unique `csm_suivis_un_par_jalon` (mise en ligne, jalon) la sert.
   */
  async constatDuJ1(tenantId: string, miseEnLigneId: string): Promise<ConstatDuJ1 | null> {
    const r = await this.pool.query<{ etat: string; cause: string | null; defauts: unknown }>(
      `select etat, cause, defauts from csm_suivis where tenant_id = $1 and mise_en_ligne_id = $2 and jalon = 'j1'`,
      [tenantId, miseEnLigneId],
    );
    const l = r.rows[0];
    return l ? { etat: l.etat, cause: l.cause, defauts: l.defauts } : null;
  }
}
