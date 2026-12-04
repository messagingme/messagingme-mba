-- 0345_calendly_ignores.sql : les reservations Calendly ignorees, comptees par compte (plan
-- docs/superpowers/plans/2026-12-04-integration-calendly.md, jaune 8 de la relecture du serveur).
--
-- Une reservation recue sans la marque de Messaging Me (le lien Calendly n'est pas parti d'un bouton de la console), ou
-- dont la fiche n'est dans aucun espace branche au compte, est ignoree. La carte de Tools > Integrations le dit, pour
-- qu'un client comprenne pourquoi un rendez-vous ne remonte pas. Par compte et non par espace : une reservation ignoree
-- n'appartient a aucun espace.
--
-- Deux colonnes, un defaut constant : instantane, sur une table de quelques lignes. AVANT le code (migration=avant) : le
-- code neuf les ecrit, l'ancien les ignore. Aucune donnee personnelle : la purge ne la nomme pas.
set local lock_timeout = '5s';

alter table calendly_comptes
  add column if not exists ignores_total integer not null default 0,
  add column if not exists dernier_ignore_le timestamptz;
