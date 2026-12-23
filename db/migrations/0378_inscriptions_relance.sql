-- 0378 : garder et relancer les adresses laissees a l inscription (demande de Julien du 2026-12-23).
--
-- inscriptions_attente.relance : null pour une demande de la personne ; 1 ou 2 pour une relance, une ligne copiee de sa
--   derniere demande, avec un lien neuf. expire_le ne dit plus que la vie du LIEN : une demande echue reste, le temps
--   que la politique de confidentialite annonce pour un prospect (src/user/inscriptions-sans-suite.pg.ts).
-- L index unique est la reservation d une relance : deux par adresse au plus, quel que soit le nombre de workers.
--
-- A appliquer AVANT le code : une colonne nullable que l ancien code ne lit pas ; le code neuf, lui, la lit a chaque
-- clic sur un lien d inscription. La table est minuscule. Retour arriere : l ancienne image efface de nouveau toute
-- demande echue, donc les adresses gardees (DEPLOY.md).
set local lock_timeout = '5s';

alter table inscriptions_attente
  add column if not exists relance smallint check (relance between 1 and 2);

create unique index if not exists inscriptions_attente_relance_idx
  on inscriptions_attente (lower(email), relance) where relance is not null;
