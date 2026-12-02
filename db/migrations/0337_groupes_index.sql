-- migrate: no-transaction
-- 0337 : l'index des conversations laissées au niveau d'un groupe (groupes de l'Inbox, lot 2).
--
-- Hors transaction, parce que `CREATE INDEX CONCURRENTLY` ne s'y joue pas : il construit l'index sans bloquer les
-- écritures de `conversations`, la table la plus chaude. Une seule instruction, idempotente (`if not exists`) : sans
-- transaction, un échec n'annule rien et la migration se rejoue depuis le début. Un échec à mi-construction laisse un
-- index INVALIDE : `drop index concurrently if exists conversations_assigned_group_idx`, puis rejouer.
--
-- Le prédicat est un contrat avec les requêtes du lot 3 (la colonne « groupes » de l'Inbox et ses compteurs) : elles
-- reprennent `assigned_group is not null` mot pour mot, sinon l'index ne les sert pas.

create index concurrently if not exists conversations_assigned_group_idx
  on conversations (tenant_id, assigned_group) where assigned_group is not null;
