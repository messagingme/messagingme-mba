-- 0377 : la marque d'une agence (nom, logo, couleur, e-mail de support, sous-domaine).
--
-- POURQUOI. La console d'un marchand portera la marque de son agence. L'agence la propose, l'exploitation la valide dans
-- /ops : seule la version validee est servie.
--
-- Deux lignes par agence au plus : `proposee`, ce que l'agence a ecrit en dernier, et `validee`, ce qui est servi. Modifier
-- la proposition ne touche pas l'autre. version : change a chaque proposition, la validation la nomme.
-- par : l'exploitant qui a valide.
-- logo : PNG ou JPEG, jamais un SVG, qui porterait du script. logo_code : son adresse publique, une fois valide.
--
-- A APPLIQUER AVANT LE CODE (migration=avant). Table neuve, vide : l'ancien code ne la lit pas. La cle etrangere verrouille
-- agences un instant, une table de quelques lignes : lock_timeout de 5 s.
set local lock_timeout = '5s';

create table if not exists agences_marques (
  agence_id     uuid not null constraint agences_marques_agence_fk references agences(id) on delete cascade,
  etat          text not null constraint agences_marques_etat_chk check (etat in ('proposee', 'validee')),
  nom           text not null constraint agences_marques_nom_chk check (char_length(btrim(nom)) between 1 and 60),
  couleur       text not null constraint agences_marques_couleur_chk check (couleur ~ '^#[0-9a-f]{6}$'),
  email_support text not null constraint agences_marques_email_chk check (char_length(email_support) between 3 and 254),
  sous_domaine  text not null constraint agences_marques_sous_domaine_chk check (sous_domaine ~ '^[a-z0-9]([a-z0-9-]{1,38})[a-z0-9]$'),
  logo          bytea constraint agences_marques_logo_poids_chk check (octet_length(logo) between 1 and 524288),
  logo_mime     text constraint agences_marques_logo_mime_chk check (logo_mime in ('image/png', 'image/jpeg')),
  logo_code     text,
  version       uuid not null default gen_random_uuid(),
  le            timestamptz not null default now(),
  par           text,
  constraint agences_marques_pk primary key (agence_id, etat),
  constraint agences_marques_logo_entier_chk check ((logo is null) = (logo_mime is null) and (logo is null) = (logo_code is null))
);

create unique index if not exists agences_marques_sous_domaine_idx on agences_marques (sous_domaine) where etat = 'validee';
create unique index if not exists agences_marques_logo_code_idx on agences_marques (logo_code) where etat = 'validee' and logo_code is not null;
