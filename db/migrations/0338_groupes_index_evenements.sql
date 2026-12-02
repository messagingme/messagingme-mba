-- migrate: no-transaction
-- 0338 : l'index de `conversation_evenements.groupe_id` (groupes de l'Inbox, lot 2, relecture).
--
-- Sans lui, supprimer un groupe (`on delete set null`, 0335) parcourt TOUTE la table des événements pour vider les lignes
-- qui le nomment, et la purge d'un espace le fait pour chacun de ses groupes. Partiel : seules les lignes d'un envoi à
-- un groupe portent la colonne. Hors transaction pour `CONCURRENTLY` (aucun blocage des écritures), une seule instruction,
-- idempotente ; un échec à mi-construction laisse un index INVALIDE : `drop index concurrently if exists
-- conversation_evenements_groupe_idx`, puis rejouer.

create index concurrently if not exists conversation_evenements_groupe_idx
  on conversation_evenements (groupe_id) where groupe_id is not null;
