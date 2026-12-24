import type { Pool } from 'pg';
import { ETAPES_FENETRE } from '../../web/lib/partage/parcours-connexion';
import { matchWaIdPredicat } from '../crm/contact-store.pg';
import { formesDuNumero } from '../mba/liste';
import { TAG_AIDE, type AidesConnexion, type SuiviAide } from './aide-connexion';

/**
 * Les numéros laissés pour l'aide WhatsApp à la connexion (migration 0370), tant qu'il en reste : plus rien n'y écrit depuis
 * le 2026-12-24 (`src/application/aide-connexion.ts`). `effacerNumeros` parcourt tous les espaces, comme toute purge.
 */
export class PgAidesConnexion implements AidesConnexion {
  constructor(private readonly pool: Pool) {}

  async suivi(espaceAide: string, waId: string): Promise<SuiviAide | null> {
    // Le tag de la fiche dit qu'on lui a écrit, et reste ; la file des premiers messages dit pour quel espace, trente jours.
    // 🔴 Sous toutes les formes du numéro : WhatsApp normalise un mobile brésilien ou mexicain, sa réponse n'arrive pas sous
    // le numéro qu'il nous a laissé, et l'agent se tairait devant quelqu'un que nous aidons.
    const r = await this.pool.query<{ reference: string | null; etape: string | null; ecran: string | null; code: string | null; at: Date | null }>(
      `select p.reference, e.action as etape, e.ecran, e.code, e.at
         from (select 1 from contacts c
                where c.tenant_id = $1::uuid and c.deleted_at is null and c.tags @> array[$3::text]
                  and exists (select 1 from unnest($2::text[]) f where ${matchWaIdPredicat('c.', 'f')}) limit 1) c
         left join lateral (select reference from application_premiers_messages
                             where tenant_id = $1::uuid and wa_id = any($2::text[]) and origine = 'aide_connexion' order by cree_le desc limit 1) p on true
         left join lateral (select action, detail->>'ecran' as ecran, detail->>'code' as code, at from audit_log
                             where tenant_id = p.reference::uuid and action = any($4::text[]) order by at desc limit 1) e on true`,
      [espaceAide, formesDuNumero(waId), TAG_AIDE, [...ETAPES_FENETRE]],
    );
    const l = r.rows[0];
    return l === undefined ? null : { tenantId: l.reference, etape: l.etape, ecran: l.ecran, code: l.code, at: l.at };
  }

  async effacerNumeros(jours: number): Promise<number> {
    // Une ligne encore en attente (aucune fenêtre ouverte depuis) s'efface entière.
    const attente = await this.pool.query(
      `delete from aides_connexion where etat = 'attente' and laisse_le < now() - make_interval(days => $1)`, [jours],
    );
    const r = await this.pool.query(
      `update aides_connexion set wa_id = null where wa_id is not null and laisse_le < now() - make_interval(days => $1)`, [jours],
    );
    return (attente.rowCount ?? 0) + (r.rowCount ?? 0);
  }
}
