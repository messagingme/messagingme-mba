import type { Pool } from 'pg';
import type { CurseurJournal } from '../audit/store.pg';
import {
  ACTIONS_DE_L_AGENCE, ACTIONS_DE_LA_LIGNE, ACTIONS_DU_CLIENT, ACTIONS_DU_CREDIT, PAGE_HISTORIQUE_AGENCE, type LigneHistoriqueAgence, type PageHistoriqueAgence,
} from '../../web/lib/partage/historique-agence';

export interface PeriodeHistoriqueAgence { depuis?: Date; jusqua?: Date; avant?: CurseurJournal }

/**
 * L'HISTORIQUE DU COMPTE D'UNE AGENCE, relu là où chaque chose s'écrit déjà : son journal, celui de ses clients pour leur numéro, et
 * les entrées de son Crédit IA et des lignes de crédit de ses clients. Rien n'est recopié, donc rien ne peut diverger. 🔴 `$1` est l'espace de l'agence : ses clients se
 * trouvent par `tenants.agence_id`, jamais par un identifiant reçu. L'adresse d'un membre de notre équipe ne sort pas. L'heure est à
 * la milliseconde : c'est celle que porte la page suivante, une heure plus fine y sauterait une ligne.
 */
export async function historiqueDeLAgence(pool: Pool, tenantId: string, p: PeriodeHistoriqueAgence): Promise<PageHistoriqueAgence> {
  const { rows } = await pool.query<{
    id: string; le: Date; action: string; client_id: string | null; client: string | null; detail: Record<string, unknown>; micro: string | null; par: string | null;
  }>(
    `with g as (select id, tenant_id from agences where tenant_id = $1),
          x as (
            select j.id, date_trunc('milliseconds', j.at) as le, j.action,
                   case when j.target_kind = 'tenant' then nullif(j.target_id, $1::text) else j.detail->>'clientId' end as client_id, j.detail, null::bigint as micro,
                   case when j.canal is distinct from 'ops' then j.actor_email end as par
              from g join audit_log j on j.tenant_id = g.tenant_id
             where j.action = any($2::text[])
            union all
            select j.id, date_trunc('milliseconds', j.at), j.action, c.id::text, '{}'::jsonb, null, case when j.canal is distinct from 'ops' then j.actor_email end
              from g join tenants c on c.agence_id = g.id join audit_log j on j.tenant_id = c.id
             where j.action = any($3::text[])
            union all
            select m.id, date_trunc('milliseconds', m.at), 'credit.' || m.raison, null, '{}'::jsonb, m.delta_micro_eur, null
              from g join agent_credit_mouvements m on m.tenant_id = g.tenant_id
             where 'credit.' || m.raison = any($4::text[])
            union all
            select m.id, date_trunc('milliseconds', m.le), 'ligne.' || m.raison, c.id::text, '{}'::jsonb, m.delta_micro_eur, null
              from g join tenants c on c.agence_id = g.id join credit_whatsapp_mouvements m on m.tenant_id = c.id
             where 'ligne.' || m.raison = any($10::text[]))
     select x.id, x.le, x.action, x.client_id, t.name as client, x.detail, x.micro, x.par
       from x left join tenants t on t.id::text = x.client_id and t.agence_id = (select id from g)
      where ($5::timestamptz is null or x.le >= $5) and ($6::timestamptz is null or x.le < $6)
        and ($7::timestamptz is null or (x.le, x.id) < ($7, $8::uuid))
      order by x.le desc, x.id desc
      limit $9`,
    [tenantId, ACTIONS_DE_L_AGENCE, ACTIONS_DU_CLIENT, ACTIONS_DU_CREDIT, p.depuis ?? null, p.jusqua ?? null, p.avant?.at ?? null, p.avant?.id ?? null, PAGE_HISTORIQUE_AGENCE + 1,
      ACTIONS_DE_LA_LIGNE],
  );
  const entries = rows.slice(0, PAGE_HISTORIQUE_AGENCE).map((r): LigneHistoriqueAgence => ({
    id: r.id, at: r.le.toISOString(), action: r.action, client: r.client_id === null ? null : { id: r.client_id, nom: r.client },
    detail: r.detail, microEur: r.micro === null ? null : Number(r.micro), par: r.par,
  }));
  const derniere = entries.at(-1);
  return { entries, suite: rows.length > PAGE_HISTORIQUE_AGENCE && derniere ? { at: derniere.at, id: derniere.id } : null };
}
