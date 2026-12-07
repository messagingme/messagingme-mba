-- 0351 : le journal d'audit dit d'où et par où vient chaque geste (lot J1 du plan
-- docs/superpowers/plans/2026-12-07-journal-audit-complet.md).
-- Trois colonnes facultatives : les lignes d'avant n'en ont pas, et une ligne écrite hors d'une requête d'utilisateur
-- (worker, route publique) n'a pas d'IP. L'IP et le navigateur sont vidés au bout de AUDIT_ORIGINE_RETENTION_DAYS
-- (12 mois, PgAuditStore.effacerOrigine).
-- 🔴 POUSSÉE SEULE ET APPLIQUÉE AVANT LE CODE (migration=avant). Le code qui lit et écrit ces colonnes, déployé sans
-- elle, ne perd pas seulement des lignes : la lecture du journal (console et Claude) répond 500, et les écritures
-- attendues sans filet (webhooks sortants, groupes, clé du relais, modèles de bloc) font échouer le geste. L'inverse est
-- sans risque : l'ancien code n'écrit pas ces colonnes, ses lignes ont un canal vide.
-- Les contrôles restent NOT VALID : les colonnes sont neuves et toutes nulles, et toute ligne écrite ensuite est vérifiée.
-- Les valider ici ne prouverait rien de plus et balaierait la table sous le verrou exclusif de l'ajout de colonnes.
set local lock_timeout = '5s';

alter table audit_log
  add column if not exists ip inet,
  add column if not exists agent_utilisateur text,
  add column if not exists canal text;

alter table audit_log drop constraint if exists audit_log_agent_utilisateur_borne;
alter table audit_log add constraint audit_log_agent_utilisateur_borne
  check (agent_utilisateur is null or char_length(agent_utilisateur) <= 400) not valid;

alter table audit_log drop constraint if exists audit_log_canal_connu;
alter table audit_log add constraint audit_log_canal_connu
  check (canal is null or canal in ('console', 'api', 'mcp', 'ops', 'systeme')) not valid;
