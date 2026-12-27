-- 0393 : l envie de Solo se garde sur la demande d inscription (demande de Julien du 2026-12-27).
--
-- inscriptions_attente.offre_solo : la demande vient du chemin Solo du tunnel de la vitrine (signup?offre=solo), comme
--   offre_pro pour le Pro (0279) et offre_agence pour les agences (0380). /ops la lit (« voulait le Solo »), la relance
--   la recopie, et l arrivee apres le clic la rend a la console.
--
-- Un troisieme booleen, et non une colonne de texte a la place des deux premiers : l ajout est le seul que l ancien
-- code ignore sans rien perdre. Une colonne de texte demanderait de reprendre les lignes gardees (trois ans), d ecrire
-- les deux formes le temps de la bascule, puis une seconde migration pour retirer les booleens ; et une image d avant,
-- remise en service entre les deux, ne lirait plus l envie de Pro des demandes ecrites depuis.
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : le code neuf nomme la colonne a chaque demande de lien, a chaque clic,
-- a chaque relance et dans /ops ; sans elle, l inscription par e-mail echoue (42703). L ancien code ne la nomme pas : ses
-- demandes prennent le defaut. La table est minuscule ; un lock_timeout de 5 s quand meme.
-- Retour arriere : une image d avant ignore la colonne, rien n est perdu que l envie de Solo, qu elle ne montre pas.
set local lock_timeout = '5s';

alter table inscriptions_attente add column if not exists offre_solo boolean not null default false;
