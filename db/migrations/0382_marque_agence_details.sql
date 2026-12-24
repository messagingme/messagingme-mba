-- 0382 : ce qu'une agence personnalise en plus de sa marque (0377).
--
-- icone : l'icone de l'onglet du navigateur, PNG ou JPEG, jamais un SVG. icone_code : son adresse publique, comme logo_code.
-- accueil : la phrase de la page de connexion de ses clients. invitation : son mot, dans l'e-mail qui les invite.
-- menu_fonce : le menu de gauche a la couleur de l'agence au lieu de blanc. lien_aide : sa page d'aide, ouverte par « Aide ».
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : le nouveau code lit ces colonnes. L'ancien ne les nomme pas. Une table de
-- quelques lignes, colonnes sans reecriture : lock_timeout de 5 s.
set local lock_timeout = '5s';

alter table agences_marques
  add column if not exists icone       bytea constraint agences_marques_icone_poids_chk check (octet_length(icone) between 1 and 131072),
  add column if not exists icone_mime  text constraint agences_marques_icone_mime_chk check (icone_mime in ('image/png', 'image/jpeg')),
  add column if not exists icone_code  text,
  add column if not exists accueil     text constraint agences_marques_accueil_chk check (char_length(accueil) between 1 and 160),
  add column if not exists invitation  text constraint agences_marques_invitation_chk check (char_length(invitation) between 1 and 400),
  add column if not exists menu_fonce  boolean not null default false,
  add column if not exists lien_aide   text constraint agences_marques_lien_aide_chk check (lien_aide like 'https://%' and char_length(lien_aide) <= 500);

alter table agences_marques drop constraint if exists agences_marques_icone_entiere_chk;
alter table agences_marques add constraint agences_marques_icone_entiere_chk
  check ((icone is null) = (icone_mime is null) and (icone is null) = (icone_code is null));

create unique index if not exists agences_marques_icone_code_idx on agences_marques (icone_code) where etat = 'validee' and icone_code is not null;
