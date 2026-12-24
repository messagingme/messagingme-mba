-- 0383 : la console des clients d'une agence sous SON domaine (`app.son-agence.fr`), en plus de son adresse neutre.
--
-- domaine_propre : ecrit seulement une fois son DNS verifie, donc jamais une simple intention. Un domaine, une agence.
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : le nouveau code lit cette colonne. L'ancien ne la nomme pas. agences est minuscule,
-- mais offre_de_l_espace la lit a chaque requete : lock_timeout de 5 s, tout est rejouable.
set local lock_timeout = '5s';

alter table agences
  add column if not exists domaine_propre text constraint agences_domaine_propre_chk check (domaine_propre = lower(domaine_propre) and char_length(domaine_propre) between 5 and 253);

create unique index if not exists agences_domaine_propre_idx on agences (domaine_propre) where domaine_propre is not null;
