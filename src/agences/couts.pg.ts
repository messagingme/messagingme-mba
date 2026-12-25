import type { Pool } from 'pg';
import type { FamilleCout, LigneCoutAgence } from '../../web/lib/partage/couts-agence';
import { natureDuMouvement } from '../agent/natures-credit';

/**
 * CE QUE COÛTE UNE AGENCE, PAR CLIENT ET PAR DÉPENSE, sur une période, relu là où chaque débit s'écrit déjà : les mois à son journal
 * (`agence.mois_debite`, écrit dans la transaction du débit), l'IA dans les mouvements dont elle est le PAYEUR et dans ceux de son propre
 * espace, les messages dans ce que la ligne de crédit de ses clients a provisionné, régularisé ensuite.
 *
 * 🔴 `$1` est l'espace de l'agence : ses clients se trouvent par `tenants.agence_id`, jamais par un identifiant reçu, et un nom ne sort que
 * pour un client qu'elle a encore. Un espace qui n'est pas une agence ne lit rien. Le regroupement par note est borné : les notes
 * viennent de `src/agent/natures-credit.ts`. Deux ans au plus, ce que garde le journal : au-delà, l'IA resterait seule. Une régularisation
 * compte au jour (de Paris) des messages qu'elle corrige, jamais à celui où elle s'écrit : un mois exporté ne bouge plus de lui-même.
 */
export async function coutsDeLAgence(pool: Pool, tenantId: string, p: { depuis?: Date; jusqua?: Date }): Promise<LigneCoutAgence[]> {
  const { rows } = await pool.query<{ famille: FamilleCout; poste: string; note: string | null; client_id: string | null; client: string | null; micro: string }>(
    `with g as (select id, tenant_id from agences where tenant_id = $1::uuid),
          p as (select greatest($2::timestamptz, now() - interval '2 years') as depuis, coalesce($3::timestamptz, 'infinity') as jusqua),
          x as (
            select 'mois' as famille, case when j.detail->>'objet' = 'client' then j.detail->>'formule' else j.detail->>'objet' end as poste, null::text as note,
                   nullif(j.target_id, g.tenant_id::text) as client_id, (j.detail->>'centimes')::bigint * 10000 as micro
              from g cross join p join audit_log j on j.tenant_id = g.tenant_id
             where j.action = 'agence.mois_debite' and j.at >= p.depuis and j.at < p.jusqua
            union all
            select 'ia', m.raison, m.note, m.tenant_id::text, -m.delta_micro_eur
              from g cross join p join agent_credit_mouvements m on m.payeur_tenant_id = g.tenant_id
             where m.raison in ('conso', 'traduction') and m.at >= p.depuis and m.at < p.jusqua
            union all
            select 'ia', m.raison, m.note, null, -m.delta_micro_eur
              from g cross join p join agent_credit_mouvements m on m.tenant_id = g.tenant_id
             where m.payeur_tenant_id is null and m.raison in ('conso', 'traduction') and m.at >= p.depuis and m.at < p.jusqua
            union all
            select 'messages', 'messages', null, c.id::text, v.montant_micro_eur
              from g cross join p join tenants c on c.agence_id = g.id join credit_whatsapp_provisions v on v.tenant_id = c.id
             where v.etat <> 'rendu' and v.cree_le >= p.depuis and v.cree_le < p.jusqua
            union all
            select 'messages', 'messages', null, c.id::text, -m.delta_micro_eur
              from g cross join p join tenants c on c.agence_id = g.id join credit_whatsapp_mouvements m on m.tenant_id = c.id
             where m.raison = 'regularisation' and m.jour::timestamp at time zone 'Europe/Paris' >= p.depuis and m.jour::timestamp at time zone 'Europe/Paris' < p.jusqua)
     select x.famille, x.poste, x.note, x.client_id, t.name as client, sum(x.micro)::text as micro
       from x left join tenants t on t.id::text = x.client_id and t.agence_id = (select id from g)
      group by 1, 2, 3, 4, 5`,
    [tenantId, p.depuis ?? null, p.jusqua ?? null],
  );
  const lignes = new Map<string, LigneCoutAgence>();
  for (const r of rows) {
    const poste = r.famille === 'ia' ? natureDuMouvement(r.poste, r.note) ?? 'autre' : r.poste;
    const cle = `${r.client_id ?? ''}:${r.famille}:${poste}`;
    const ligne = lignes.get(cle) ?? { client: r.client_id === null ? null : { id: r.client_id, nom: r.client }, famille: r.famille, poste, microEur: 0 };
    ligne.microEur += Number(r.micro);
    lignes.set(cle, ligne);
  }
  return [...lignes.values()].filter((l) => l.microEur !== 0);
}
