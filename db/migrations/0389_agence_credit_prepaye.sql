-- LE CREDIT PREPAYE D'UNE AGENCE (2026-12-25, decision de Julien) : elle charge ce qu'elle veut, et le mois de chaque client, de chaque
-- ligne de credit et de chaque option se deduit de son solde (agent_credits de son espace, celui qui paie deja l'IA de ses clients).
-- agences_mois : un mois paye par chose vendue, prolonge a chaque renouvellement. debut_le est l'ancre (pris le 10 avril, paye jusqu'au
--   10 mai), mois le nombre de mois payes depuis elle. client_id sans cle etrangere : un client supprime garde le mois que la passe finit.
-- tenants.agence_sans_credit : son agence n'a plus de quoi payer sa formule, il est en Free ; la formule choisie est gardee, et revient a
--   la recharge. agence_ligne_sans_credit : la meme chose pour sa ligne de credit.
-- offre_de_l_espace : un client garde la formule de son mois paye, sinon celle que son agence a choisie, sauf sans credit. Le reste est
--   celui de la 0387, mot pour mot.
--
-- A appliquer AVANT le code (migration=avant), qui nomme la table et les colonnes ; l'ancien y survit : il lit abonnements_agence, qui
-- reste (vide, l'offre n'a jamais ete en vente) et se supprime dans une migration suivante. Deux colonnes a defaut constant, sans
-- reecriture ; tenants est lue a chaque requete, d'ou le lock_timeout.
set local lock_timeout = '5s';

alter table tenants add column if not exists agence_sans_credit boolean not null default false;
alter table tenants add column if not exists agence_ligne_sans_credit boolean not null default false;

create table if not exists agences_mois (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants (id) on delete cascade,
  objet         text not null,
  client_id     uuid,
  formule       text,
  prix_normal   boolean not null default false,
  debut_le      timestamptz not null default now(),
  mois          integer not null default 1,
  paye_jusqu_au timestamptz not null,
  fini_le       timestamptz,
  fin_raison    text,
  constraint agences_mois_objet_chk check (
    objet in ('client', 'ligne', 'support', 'widget')
    and (objet = 'client') = (formule is not null)
    and (objet in ('client', 'ligne')) = (client_id is not null)
    and (formule is null or formule in ('solo', 'pro'))
    and (objet = 'client' or not prix_normal)
  ),
  constraint agences_mois_mois_chk check (mois >= 1),
  constraint agences_mois_fin_chk check ((fini_le is null) = (fin_raison is null) and (fin_raison is null or fin_raison in ('arret', 'credit')))
);
create unique index if not exists agences_mois_un_vivant_par_objet
  on agences_mois (tenant_id, objet, (coalesce(client_id, tenant_id))) where fini_le is null;

create or replace function offre_de_l_espace(espace uuid) returns text
language sql stable as $$
  select case
    when coalesce((select t.offre_entreprise from tenants t where t.id = espace), false) then 'entreprise'
    when coalesce((select t.offre_business from tenants t where t.id = espace), false) then 'business'
    -- L'espace marchand (0367) : son agence decide seule, un abonnement ou un essai a lui n'y changerait rien.
    when (select t.agence_id from tenants t where t.id = espace) is not null
      then coalesce((select case when choisie.formule = 'pro' or p.pro then 'pro' when choisie.formule = 'solo' or p.solo then 'solo' else 'base' end
                       from tenants t join agences g on g.id = t.agence_id
                      cross join lateral (select case when not t.agence_sans_credit then t.formule_agence end as formule) choisie
                      cross join lateral (
                        select coalesce(bool_or(m.formule = 'pro'), false) as pro, coalesce(bool_or(m.formule = 'solo'), false) as solo
                          from agences_mois m
                         where m.tenant_id = g.tenant_id and m.objet = 'client' and m.client_id = t.id and m.fini_le is null) p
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
