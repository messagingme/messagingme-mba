-- 0361 : la descente du Pro au Solo, programmee (spec docs/superpowers/specs/2026-12-16-offre-solo-design.md, plan
-- docs/superpowers/plans/2026-12-16-offre-solo-lot-1.md, lot 1b).
--
-- POURQUOI. Decision de Julien du 2026-12-16 : un Pro qui descend en Solo est RESILIE a l'echeance (le chemin existant,
-- numero fourni compris), puis un abonnement Solo est cree tout seul sur la meme carte. Ce drapeau dit, au moment ou le
-- webhook voit la fin du Pro, qu'il faut creer ce Solo. Il tombe des que la resiliation est retiree (le webhook l'efface
-- avec la fin prevue).
--
-- A APPLIQUER AVANT LE UP (migration=avant). L'ancien code y survit : il ignore la colonne, et le defaut ne change rien
-- a aucun abonnement.
set local lock_timeout = '5s';

alter table abonnements_offre add column if not exists descente_solo boolean not null default false;
