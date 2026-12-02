-- 0335 : le journal des conversations apprend les groupes (groupes de l'Inbox, lot 2).
--
-- À part de 0334, dans sa propre transaction : 0334 tient un verrou fort sur `conversations`, celle-ci sur
-- `conversation_evenements`, et un message entrant écrit l'une puis l'autre. Les tenir ensemble ouvrirait une fenêtre
-- d'interblocage avec le chemin le plus chaud du produit (relecture du lot 2). Rien n'est parcouru ici : colonne nullable
-- sans défaut, clé et CHECK posés NOT VALID, validés par 0336.
--
-- Retour arrière : le code d'avant ignore la colonne et le type neufs.

set local lock_timeout = '5s';

-- La frise du panneau Détail : la conversation envoyée à un groupe (`affectee_groupe`, le groupe dans `groupe_id`, que
-- la suppression du groupe vide : l'écran dit alors « groupe supprimé »). Les dix-neuf types de 0232, plus celui-ci.
alter table conversation_evenements add column if not exists groupe_id uuid;
alter table conversation_evenements add constraint conversation_evenements_groupe_id_fkey
  foreign key (groupe_id) references groupes (id) on delete set null not valid;
alter table conversation_evenements drop constraint if exists conversation_evenements_type_check;
alter table conversation_evenements add constraint conversation_evenements_type_check check (type in (
  'assignee', 'desassignee', 'prise_mba', 'rendue_mba', 'passee_par_mba',
  'traitee', 'non_traitee', 'archivee', 'desarchivee', 'signalee', 'designalee', 'rouverte',
  'escaladee', 'rendue_scenario', 'sortie_agent', 'urgente', 'urgence_levee', 'mba_indisponible', 'action_agent',
  'affectee_groupe'
)) not valid;
