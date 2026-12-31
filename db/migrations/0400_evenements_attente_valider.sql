-- 0400 : valide le CHECK des types de la frise que 0399 a posé NOT VALID (même plan, lot A).
--
-- Une transaction à PART de 0399, et c'est tout l'intérêt : `VALIDATE CONSTRAINT` parcourt la table sous un verrou
-- SHARE UPDATE EXCLUSIVE, qui laisse passer lectures et écritures. Dans la transaction de 0399, le verrou fort pris par
-- l'`ADD` serait resté tenu pendant tout le parcours. Aucune ligne ne peut échouer : les types existants sont tous
-- dans la liste, qui n'a fait que s'allonger.
--
-- Retour arrière : sans objet (une validation ne change aucune donnée).

set local lock_timeout = '5s';

alter table conversation_evenements validate constraint conversation_evenements_type_check;
