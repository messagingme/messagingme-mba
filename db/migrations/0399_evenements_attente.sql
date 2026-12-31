-- 0399 : le journal des conversations apprend « En attente » (même plan, lot A).
--
-- Deux types de plus dans la frise du panneau Détail : `mise_en_attente` (un collaborateur met la conversation en
-- attente) et `attente_levee` (elle en sort : le contact a écrit, elle est marquée « Traité » ou archivée, quelqu'un
-- retire le statut, ou le fil quitte l'équipe). Les vingt types de 0335, plus ces deux-là.
--
-- À part de 0398, dans sa propre transaction (la leçon de 0334 et 0335) : un verrou fort sur `conversations` et un
-- autre sur `conversation_evenements` dans la même transaction ouvriraient une fenêtre d'interblocage avec l'écriture
-- d'un message entrant. Rien n'est parcouru ici : le CHECK est posé NOT VALID, validé par 0400.
--
-- 🔴 AVANT le code qui écrit ces types : sans elle, poser « En attente » échouerait sur le CHECK, et avec lui le
-- changement que l'événement décrit (même requête).
--
-- Retour arrière : le code d'avant n'écrit aucun de ces deux types.

set local lock_timeout = '5s';

alter table conversation_evenements drop constraint if exists conversation_evenements_type_check;
alter table conversation_evenements add constraint conversation_evenements_type_check check (type in (
  'assignee', 'desassignee', 'prise_mba', 'rendue_mba', 'passee_par_mba',
  'traitee', 'non_traitee', 'archivee', 'desarchivee', 'signalee', 'designalee', 'rouverte',
  'escaladee', 'rendue_scenario', 'sortie_agent', 'urgente', 'urgence_levee', 'mba_indisponible', 'action_agent',
  'affectee_groupe',
  'mise_en_attente', 'attente_levee'
)) not valid;
