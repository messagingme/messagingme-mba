-- 0396 : le compte, plusieurs numeros sous une meme formule (docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md,
-- plan docs/superpowers/plans/2026-12-29-plusieurs-numeros-lot-1.md).
--
-- Un COMPTE est un espace principal et les espaces qu on lui ajoute, un par numero. Un espace seul est un compte d un numero.
-- tenants.compte_id : le principal d un espace ajoute ; vide pour un espace seul ou principal. Un seul etage : aucun magasin
--   n ecrit un espace ajoute a un espace lui-meme ajoute, et la fonction de l offre ne fait jamais qu un saut.
-- tenants.compte_ajoute_le : l instant de l ajout. Avec l id, il donne le RANG de l espace dans son compte ; le gel des numeros
--   au-dela de la formule se calcule de ce rang et ne s ecrit nulle part.
-- tenants.entreprise_numeros : le nombre de numeros regle dans /ops pour une Entreprise ; vide = sans limite.
-- users.membre_du_compte : l acces qu un membre du compte tient dans un espace ajoute (il n y occupe aucune place).
-- campaigns_pause_reason_check : un motif de plus, numero_gele. Meme nom, relu en base avant d etre remplace.
--
-- LES FONCTIONS. offre_propre_de_l_espace est le corps de offre_de_l_espace tel que la 0389 l a laisse, recopie sans y toucher.
-- offre_de_l_espace rend desormais l offre propre du PRINCIPAL : ce qu un espace ajoute a en propre (abonnement, essai, offre
-- posee a la main) ne compte pas. Meme signature, meme reponse pour tout espace existant, puisque compte_id est vide partout.
-- compte_de_l_espace rend le principal d un espace ajoute, sinon l espace lui-meme, et rien pour un espace inconnu.
--
-- CLE ETRANGERE en set null : supprimer un principal rend ses espaces ajoutes a eux-memes (des espaces seuls, en Free), sans
-- rien effacer d autre. La suppression d un espace depuis /ops ne rencontre donc aucun refus.
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : l ancien code ne lit aucune de ces colonnes et appelle offre_de_l_espace sous
-- la meme signature. Tables petites en production (releve du 2026-12-29 : tenants 107 lignes, users 148, campaigns 1 497) :
-- chaque instruction est immediate. L ordre va de la table la moins lue a la plus lue, pour ne jamais tenir tenants pendant
-- qu on attend un autre verrou. Au-dela de 5 s d attente d un verrou, la migration echoue et se rejoue.
-- RETOUR A UNE IMAGE D AVANT : sans effet tant qu aucun espace n a de compte_id. Sinon, vider d abord la colonne
--   (update tenants set compte_id = null, compte_ajoute_le = null) : chaque espace ajoute redevient un espace seul.
set local lock_timeout = '5s';

alter table campaigns drop constraint if exists campaigns_pause_reason_check;
alter table campaigns add constraint campaigns_pause_reason_check
  check (pause_reason in ('debit', 'qualite', 'hors_horaires', 'numero_delie', 'numero_suspendu', 'credit_whatsapp_epuise',
                          'ligne_credit_inactive', 'numero_gele'));

alter table users add column if not exists membre_du_compte boolean not null default false;

alter table tenants add column if not exists compte_id uuid constraint tenants_compte_fk references tenants(id) on delete set null;
alter table tenants add column if not exists compte_ajoute_le timestamptz;
alter table tenants add column if not exists entreprise_numeros integer;

alter table tenants drop constraint if exists tenants_compte_pas_soi_chk;
alter table tenants add constraint tenants_compte_pas_soi_chk check (compte_id is null or compte_id <> id);
alter table tenants drop constraint if exists tenants_entreprise_numeros_chk;
alter table tenants add constraint tenants_entreprise_numeros_chk check (entreprise_numeros is null or entreprise_numeros > 0);

-- Les espaces d un compte, dans l ordre de leur ajout : la seule lecture qui parte du principal.
create index if not exists tenants_compte_idx on tenants (compte_id, compte_ajoute_le, id) where compte_id is not null;

create or replace function offre_propre_de_l_espace(espace uuid) returns text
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

create or replace function compte_de_l_espace(espace uuid) returns uuid
language sql stable as $$
  select coalesce(t.compte_id, t.id) from tenants t where t.id = espace
$$;

-- Un saut, jamais plus : le principal d un espace ajoute, sinon l espace lui-meme (un espace inconnu reste en base).
create or replace function offre_de_l_espace(espace uuid) returns text
language sql stable as $$
  select offre_propre_de_l_espace(coalesce((select t.compte_id from tenants t where t.id = espace), espace))
$$;
