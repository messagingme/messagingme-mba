-- 0367 : les agences et leurs espaces marchands.
--
-- POURQUOI. Une agence ouvre les espaces de ses marchands, y entre et choisit leur formule, qu'elle regle elle-meme.
-- Rien n'existait au-dessus de l'espace.
--
-- agences : une ligne par agence, sur SON espace. suspendue_le nul = a jour. plafond_free : ses espaces en Free, au plus.
-- tenants.agence_id, formule_agence, formule_agence_le : l'espace marchand, la formule choisie par l'agence et sa date
--   (la grace de la conservation des messages se compte depuis elle). Les trois ensemble, ou aucune.
-- users.membre_agence : un compte que l'agence tient chez un marchand, hors des places de l'offre.
-- offre_de_l_espace : deux cas de plus, APRES l'Entreprise et le Business poses a la main, AVANT les abonnements :
--   l'espace marchand suit la formule de son agence tant qu'elle est a jour, sinon Free, et rien d'autre ne compte ;
--   l'espace d'une agence a jour est en Pro. Le reste est celui de la 0363, mot pour mot.
--
-- A APPLIQUER AVANT LE CODE (migration=avant), et SEULE : la purge des conversations lira ces colonnes. L'ancien code
-- y survit : table vide, colonnes nulles ou a faux, et la fonction rend pour chaque espace ce qu'elle rendait.
--
-- tenants.agence_id est sans on delete : une agence qui a encore des marchands ne se supprime pas, et le controle en fin
-- d'instruction laisse partir ensemble l'agence et ses marchands.
--
-- tenants et users sont lues a chaque requete (chemin chaud) : un lock_timeout de 5 s, en set local. Les colonnes sont
-- nulles, ou d'un defaut constant (aucune reecriture), et les deux tables sont petites. Les deux verrous se prennent
-- d'emblee, users d'abord, dans l'ordre ou chaque requete authentifiee les lit : pris l'un apres l'autre en cours de
-- route, dans l'autre sens, ils croiseraient une connexion en vol (interblocage).
set local lock_timeout = '5s';
lock table users, tenants in access exclusive mode;

create table if not exists agences (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null constraint agences_tenant_unique unique references tenants(id) on delete cascade,
  nom          text not null constraint agences_nom_chk check (char_length(btrim(nom)) between 1 and 100),
  plafond_free integer not null default 20 constraint agences_plafond_free_chk check (plafond_free >= 0),
  suspendue_le timestamptz,
  cree_le      timestamptz not null default now()
);

alter table tenants add column if not exists agence_id uuid constraint tenants_agence_fk references agences(id);
alter table tenants add column if not exists formule_agence text;
alter table tenants add column if not exists formule_agence_le timestamptz;

alter table tenants drop constraint if exists tenants_formule_agence_chk;
alter table tenants add constraint tenants_formule_agence_chk check (
  (agence_id is null and formule_agence is null and formule_agence_le is null)
  or (agence_id is not null and formule_agence is not null and formule_agence in ('base', 'solo', 'pro')
      and formule_agence_le is not null)
);

create index if not exists tenants_agence_idx on tenants (agence_id) where agence_id is not null;

alter table users add column if not exists membre_agence boolean not null default false;

create or replace function offre_de_l_espace(espace uuid) returns text
language sql stable as $$
  select case
    when coalesce((select t.offre_entreprise from tenants t where t.id = espace), false) then 'entreprise'
    when coalesce((select t.offre_business from tenants t where t.id = espace), false) then 'business'
    -- L'espace marchand (0367) : son agence decide seule, un abonnement ou un essai a lui n'y changerait rien.
    when (select t.agence_id from tenants t where t.id = espace) is not null
      then coalesce((select t.formule_agence from tenants t join agences g on g.id = t.agence_id
                      where t.id = espace and g.suspendue_le is null), 'base')
    when exists (select 1 from agences g where g.tenant_id = espace and g.suspendue_le is null) then 'pro'
    when exists (select 1 from abonnements_offre a where a.tenant_id = espace and a.fini_le is null and a.formule = 'solo')
      then 'solo'
    when exists (select 1 from abonnements_offre a where a.tenant_id = espace and a.fini_le is null) then 'pro'
    -- L'essai sans carte (0363) : apres tout abonnement vivant, tant que sa fin est a venir.
    when (select t.essai_fin_le > now() from tenants t where t.id = espace)
      then (select t.essai_formule from tenants t where t.id = espace)
    else 'base'
  end
$$;
