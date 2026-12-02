-- 0336 : valide les contraintes que 0334 et 0335 ont posées NOT VALID sur les deux tables chaudes (groupes de l'Inbox, lot 2).
--
-- Une transaction à PART de 0334 et 0335, et c'est tout l'intérêt : `VALIDATE CONSTRAINT` parcourt la table sous un verrou
-- SHARE UPDATE EXCLUSIVE, qui laisse passer lectures et écritures. Dans la transaction de 0334, le verrou fort pris par
-- l'`ADD` serait resté tenu pendant tout le parcours. Aucune ligne ne peut échouer : `assigned_group` et `groupe_id`
-- viennent d'être créées vides, et les types d'événement existants sont tous dans la liste.
--
-- Retour arrière : sans objet (une validation ne change aucune donnée).

set local lock_timeout = '5s';

alter table conversations validate constraint conversations_assigned_group_fkey;
alter table conversations validate constraint conversations_cible_unique_check;
alter table conversation_evenements validate constraint conversation_evenements_groupe_id_fkey;
alter table conversation_evenements validate constraint conversation_evenements_type_check;
