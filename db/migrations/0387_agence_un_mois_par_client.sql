-- UN ABONNEMENT PAR CHOSE VENDUE A UNE AGENCE (2026-12-25, decision de Julien : un client ajoute le 10 avril est paye jusqu'au 10 mai,
-- comme un Solo ou un Pro). La ligne `agence`, a 0 EUR, porte la carte ; chaque client, chaque ligne de credit et chaque option a la
-- sienne, a sa date. Les colonnes `premier`, `solo`, `pro`, `lignes` et `options`, un total par agence, ne sont plus lues.
-- `client_id` sans cle etrangere : un client supprime garde l'abonnement que la passe arrete.
-- offre_de_l_espace : un client que son agence descend garde la formule de son mois paye, jusqu'a sa fin, comme un abonne direct. Le reste
-- est celui de la 0384, mot pour mot.
--
-- A appliquer AVANT le code (migration=avant), qui nomme les colonnes ; l'ancien y survit, l'offre n'est pas en vente et la table est vide.
set local lock_timeout = '5s';

alter table abonnements_agence add column if not exists objet text not null default 'agence';
alter table abonnements_agence add column if not exists client_id uuid;
alter table abonnements_agence add column if not exists formule text;
alter table abonnements_agence add column if not exists prix_normal boolean not null default false;

alter table abonnements_agence drop constraint if exists abonnements_agence_objet_chk;
alter table abonnements_agence add constraint abonnements_agence_objet_chk check (
  (objet = 'client') = (formule is not null)
  and (objet in ('client', 'ligne')) = (client_id is not null)
  and (formule is null or formule in ('solo', 'pro'))
  and (objet = 'client' or not prix_normal)
);

drop index if exists abonnements_agence_un_vivant_par_espace;
create unique index if not exists abonnements_agence_un_vivant_par_objet
  on abonnements_agence (tenant_id, objet, (coalesce(client_id, tenant_id))) where fini_le is null;

create or replace function offre_de_l_espace(espace uuid) returns text
language sql stable as $$
  select case
    when coalesce((select t.offre_entreprise from tenants t where t.id = espace), false) then 'entreprise'
    when coalesce((select t.offre_business from tenants t where t.id = espace), false) then 'business'
    -- L'espace marchand (0367) : son agence decide seule, un abonnement ou un essai a lui n'y changerait rien.
    when (select t.agence_id from tenants t where t.id = espace) is not null
      then coalesce((select case when t.formule_agence = 'pro' or p.pro then 'pro' when t.formule_agence = 'solo' or p.solo then 'solo' else 'base' end
                       from tenants t join agences g on g.id = t.agence_id
                      cross join lateral (
                        select coalesce(bool_or(a.formule = 'pro'), false) as pro, coalesce(bool_or(a.formule = 'solo'), false) as solo
                          from abonnements_agence a
                         where a.tenant_id = g.tenant_id and a.objet = 'client' and a.client_id = t.id and a.fini_le is null) p
                      where t.id = espace and g.suspendue_le is null), 'base')
    when exists (select 1 from abonnements_offre a where a.tenant_id = espace and a.fini_le is null and a.formule = 'solo')
      then 'solo'
    when exists (select 1 from abonnements_offre a where a.tenant_id = espace and a.fini_le is null) then 'pro'
    -- L'essai sans carte (0363) : apres tout abonnement vivant, tant que sa fin est a venir.
    when (select t.essai_fin_le > now() from tenants t where t.id = espace)
      then (select t.essai_formule from tenants t where t.id = espace)
    else 'base'
  end
$$;
