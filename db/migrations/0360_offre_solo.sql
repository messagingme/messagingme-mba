-- 0360 : l'offre Solo, payee par Stripe (spec docs/superpowers/specs/2026-12-16-offre-solo-design.md, plan
-- docs/superpowers/plans/2026-12-16-offre-solo-lot-1.md, tache A1).
--
-- POURQUOI. Le Solo (15 EUR HT par mois) et le Pro sont le MEME abonnement Stripe a deux prix : monter ou descendre change
-- le prix, jamais l'abonnement. abonnements_offre ne disait pas QUELLE formule est payee (tout abonnement vivant valait
-- Pro) : la colonne formule le dit, ecrite par le webhook depuis le prix de l'abonnement, et offre_de_l_espace rend
-- 'solo' pour un abonnement vivant a cette formule.
--
-- Aucune autre colonne ne stocke un nom d'offre sous un CHECK (releve dans db/migrations le 2026-12-16) : rien d'autre
-- a elargir.
--
-- A APPLIQUER AVANT LE UP (migration=avant). L'ancien code y survit : il ignore la colonne, n'ecrit jamais formule, et
-- le defaut 'pro' range chaque abonnement existant la ou l'ancienne fonction le rangeait. Aucun espace ne change d'offre.
--
-- abonnements_offre est lue a chaque calcul de l'offre (chemin chaud) : un lock_timeout de 5 s, en set local.
set local lock_timeout = '5s';

alter table abonnements_offre add column if not exists formule text not null default 'pro';
alter table abonnements_offre drop constraint if exists abonnements_offre_formule_chk;
alter table abonnements_offre add constraint abonnements_offre_formule_chk check (formule in ('pro', 'solo'));

create or replace function offre_de_l_espace(espace uuid) returns text
language sql stable as $$
  select case
    when coalesce((select t.offre_entreprise from tenants t where t.id = espace), false) then 'entreprise'
    when coalesce((select t.offre_business from tenants t where t.id = espace), false) then 'business'
    when exists (select 1 from abonnements_offre a where a.tenant_id = espace and a.fini_le is null and a.formule = 'solo')
      then 'solo'
    when exists (select 1 from abonnements_offre a where a.tenant_id = espace and a.fini_le is null) then 'pro'
    else 'base'
  end
$$;
