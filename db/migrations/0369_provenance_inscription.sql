-- 0369 : d'ou vient une inscription (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md).
--
-- `provenance` : « source | page d'entree », composee par la vitrine ou, sans elle, par la console (une campagne `utm`, le
-- site d'ou vient la visite, ou « direct »). Jamais une adresse complete ni un identifiant. NULL : inconnue (les espaces
-- d'avant, ceux qu'une agence cree). La demande d'inscription par e-mail la garde jusqu'au clic, puis l'espace la porte.
--
-- Partie AVANT le code qui l'ecrit et la lit (migration=avant) ; l'ancien code ignore les deux colonnes. Colonnes
-- nullables, sans defaut : aucune reecriture, et le check ne parcourt que deux petites tables.
set local lock_timeout = '5s';

alter table tenants add column if not exists provenance text
  check (provenance is null or char_length(provenance) between 1 and 200);
alter table inscriptions_attente add column if not exists provenance text
  check (provenance is null or char_length(provenance) between 1 and 200);
