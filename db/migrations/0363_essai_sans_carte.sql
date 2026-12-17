-- 0363 : l'essai gratuit sans carte, Solo et Pro (spec docs/superpowers/specs/2026-12-17-essai-sans-carte-design.md,
-- plan docs/superpowers/plans/2026-12-17-essai-sans-carte.md, tache A1).
--
-- POURQUOI. Essayer le Pro ouvrait la page de Stripe et demandait une carte ; le Solo n'avait pas d'essai. Julien,
-- 2026-12-17 : « sans carte, sans ecran Stripe, une semaine pour le Solo, deux semaines pour le Pro ». L'essai vit donc
-- sur l'espace : la formule essayee, son debut, sa fin. offre_de_l_espace le lit APRES les abonnements vivants (un
-- abonnement paye gagne toujours) : a la date de fin, l'espace redevient Free sans que rien ne le bascule.
--
-- essai_rappel_le et essai_fin_traitee_le sont les marques du worker (l'e-mail de J-2 parti, la fin traitee) : rejouee,
-- une tache n'envoie rien deux fois.
--
-- A APPLIQUER AVANT LE UP (migration=avant). L'ancien code y survit : il ignore les colonnes, toutes nulles, et la
-- fonction rend pour chaque espace ce qu'elle rendait (aucun essai pose). Aucun espace ne change d'offre.
--
-- tenants est lue a chaque requete (chemin chaud) : un lock_timeout de 5 s, en set local. Les colonnes sont nulles et
-- sans defaut (aucune reecriture), et la table ne compte que quelques dizaines de lignes : le CHECK s'y valide dans la
-- meme transaction, en quelques millisecondes.
set local lock_timeout = '5s';

alter table tenants add column if not exists essai_formule text;
alter table tenants add column if not exists essai_debut_le timestamptz;
alter table tenants add column if not exists essai_fin_le timestamptz;
alter table tenants add column if not exists essai_rappel_le timestamptz;
alter table tenants add column if not exists essai_fin_traitee_le timestamptz;

alter table tenants drop constraint if exists tenants_essai_chk;
alter table tenants add constraint tenants_essai_chk check (
  (essai_formule is null and essai_debut_le is null and essai_fin_le is null)
  or (essai_formule in ('solo', 'pro') and essai_debut_le is not null and essai_fin_le is not null and essai_fin_le > essai_debut_le)
);

create or replace function offre_de_l_espace(espace uuid) returns text
language sql stable as $$
  select case
    when coalesce((select t.offre_entreprise from tenants t where t.id = espace), false) then 'entreprise'
    when coalesce((select t.offre_business from tenants t where t.id = espace), false) then 'business'
    when exists (select 1 from abonnements_offre a where a.tenant_id = espace and a.fini_le is null and a.formule = 'solo')
      then 'solo'
    when exists (select 1 from abonnements_offre a where a.tenant_id = espace and a.fini_le is null) then 'pro'
    -- L'essai sans carte (0363) : apres tout abonnement vivant, tant que sa fin est a venir.
    when (select t.essai_fin_le > now() from tenants t where t.id = espace)
      then (select t.essai_formule from tenants t where t.id = espace)
    else 'base'
  end
$$;
