-- 0401 : la plage de l'agent IA repondeur (spec docs/superpowers/specs/2026-12-31-shopify-agent-ia-sur-place-design.md,
-- section 4).
--
-- « Qui repond au client », en mode agent, gagne une plage : toujours (le comportement d'avant, et le defaut), ou ferme :
-- l'agent ne repond que hors des heures d'ouverture de l'espace, et un message recu pendant l'ouverture va a l'equipe.
-- La ligne Shopify « Agent IA sur les messages entrants » et la carte de l'Accueil ecrivent toutes deux cette colonne.
--
--  - repondeur_agent_plage : text not null default 'toujours'. Un defaut constant : aucune reecriture de la table.
--  - tenant_settings_repondeur_agent_plage_chk : les valeurs de PLAGES_AGENT (web/lib/partage/repondeur-modes.ts).
--    tenant_settings porte une ligne par espace : le parcours du CHECK est immediat.
--  Aucun CHECK ne lie la plage au mode : l'ancien setRepondeur ne la remettrait pas a 'toujours' en quittant le mode
--  agent, et un retour arriere d'image ferait echouer chaque changement de repondeur. Le code la remet lui-meme.
--
-- ORDRE : AVANT le code. L'ancien code ignore la colonne, et son defaut est exactement ce qu'il fait ; le neuf la lit
-- sur chaque message entrant sans suite, et l'ecrit.
--
-- RETOUR ARRIERE vers une image anterieure : sans geste. L'ancien code repond a toute heure, la colonne reste.
set local lock_timeout = '5s';

alter table tenant_settings add column if not exists repondeur_agent_plage text not null default 'toujours';

alter table tenant_settings drop constraint if exists tenant_settings_repondeur_agent_plage_chk;
alter table tenant_settings add constraint tenant_settings_repondeur_agent_plage_chk
  check (repondeur_agent_plage in ('toujours', 'ferme'));
