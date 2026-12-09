-- 0355 : le numero de lot d'un effacement (plan docs/superpowers/plans/2026-12-09-certificat-effacement.md, decision de
-- Julien du 2026-12-09). Chaque purge de fiches (purgerDans) tire un identifiant de lot, l'ecrit a cote de l'empreinte de
-- chaque numero efface, et le rend a l'appelant, qui l'inscrit dans la ligne du journal d'audit. Le certificat
-- d'effacement relie ainsi un numero (son empreinte) a la ligne du journal qui l'a efface.
--
-- `lot` reste NULL pour les effacements d'avant cette migration : leur date est connue, pas leur ligne de journal.
--
-- BLOQUANTE : la purge ecrira cette colonne dans SA transaction ; absente, TOUTE purge echouerait en 42703. Poussee SEULE,
-- appliquee AVANT le code qui l'ecrit (migration=avant). L'ancien code ne la nomme pas et survit a sa presence. Colonne
-- nullable sans defaut : aucune reecriture de la table, un verrou bref ; 5 s d'attente au plus.
set local lock_timeout = '5s';

alter table numeros_effaces add column if not exists lot uuid;
