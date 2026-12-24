-- 0384 : l'espace d'une agence est gratuit, elle paie ses clients.
--
-- agences.libre_service : l'agence s'est ouverte seule, sans payer. Tant qu'elle n'a pas pose sa carte (aucun abonnement
--   vivant), elle n'invite aucun client et ne donne ni Solo ni Pro. Fausse pour une agence ouverte par nous (/ops).
-- abonnements_agence.premier : la formule de son PREMIER client payant, au prix normal ; solo et pro comptent les suivants, au
--   tarif agence. Comme eux, ce que Stripe a confirme. Nul : aucun client payant.
-- offre_de_l_espace : l'espace d'une agence n'est plus en Pro d'office. Il a l'offre qu'il paie, comme tout espace, sinon la
--   Free ; sans quoi un compte agence gratuit donnerait le Pro a qui n'a aucun client. Le reste est celui de la 0367, mot pour mot.
--
-- A appliquer AVANT le code (migration=avant), qui nomme les deux colonnes. L'ancien code y survit : il ne les nomme pas, et
-- l'espace d'une agence y passe en Free quelques minutes (sa liste de clients se lit, elle ne s'ecrit pas).
-- agences est lue par offre_de_l_espace a chaque requete : lock_timeout de 5 s, tout est rejouable, les deux tables sont minuscules.
set local lock_timeout = '5s';

alter table agences add column if not exists libre_service boolean not null default false;

alter table abonnements_agence add column if not exists premier text;
alter table abonnements_agence drop constraint if exists abonnements_agence_premier_chk;
alter table abonnements_agence add constraint abonnements_agence_premier_chk check (premier in ('solo', 'pro'));

create or replace function offre_de_l_espace(espace uuid) returns text
language sql stable as $$
  select case
    when coalesce((select t.offre_entreprise from tenants t where t.id = espace), false) then 'entreprise'
    when coalesce((select t.offre_business from tenants t where t.id = espace), false) then 'business'
    -- L'espace marchand (0367) : son agence decide seule, un abonnement ou un essai a lui n'y changerait rien.
    when (select t.agence_id from tenants t where t.id = espace) is not null
      then coalesce((select t.formule_agence from tenants t join agences g on g.id = t.agence_id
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
