-- 0352 : la regle « effacer les contacts sans message depuis X jours » du Business et de l'Entreprise (decision de Julien
-- du 2026-12-07, plan docs/superpowers/plans/2026-12-07-contacts-inactifs.md, livraison C0).
--
-- tenant_settings.contacts_inactifs_jours : X, regle par un administrateur dans Parametres ou par l'exploitation dans la
-- fiche d'offre de /ops. Nulle par defaut : la regle est eteinte et rien ne change pour personne. Reglee, le balayage
-- horaire du worker efface chaque contact dont aucune conversation n'a de message depuis X jours, et qui a ete cree il y
-- a plus de X jours (PgContactStore.purgerInactifs).
--
-- 🔴 BLOQUANTE, a appliquer AVANT le code (migration=avant), et poussee SEULE : le balayage du worker et la route de
-- Parametres la lisent, sans elle ils echoueraient en 42703. L'ancien code y survit : il ne la nomme pas, et l'insertion
-- d'une ligne de reglages la laisse nulle. Colonne nullable sans defaut : metadonnees seules, sous un verrou bref.
set local lock_timeout = '5s';

alter table tenant_settings add column if not exists contacts_inactifs_jours integer;

alter table tenant_settings drop constraint if exists tenant_settings_contacts_inactifs_jours_check;
alter table tenant_settings add constraint tenant_settings_contacts_inactifs_jours_check
  check (contacts_inactifs_jours between 1 and 3650);
