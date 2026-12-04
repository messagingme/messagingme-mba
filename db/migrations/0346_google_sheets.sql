-- 0346_google_sheets.sql : l'integration Google Sheets, tache 1 du plan
-- docs/superpowers/plans/2026-12-04-integration-google-sheets.md (spec docs/superpowers/specs/2026-12-04-integration-google-sheets-design.md).
-- Calquee sur 0343 (Calendly).
--
-- google_connexions : le compte Google d'UN espace (tenant_id en cle primaire), son adresse, le membre qui l'a connecte
--   (le seul a ouvrir le selecteur de Google : le jeton d'acces du selecteur ne part que vers lui), le jeton de
--   rafraichissement CHIFFRE (src/crypto/secretbox.ts, ENCRYPTION_KEY), jamais rendu. etat : valide, ou refuse (un
--   invalid_grant de Google : acces retire, mot de passe change) ; refuse_le date le refus, une connexion neuve le leve.
-- google_sheets : les Sheets choisies par l'espace dans son Drive (droit drive.file : seuls ces fichiers s'ouvrent), leur
--   nom relu chez Google au choix. Une Sheet n'existe pas sans la connexion de son espace : la cle etrangere sur
--   google_connexions l'emporte au debranchement.
--
-- Aucune donnee d'un contact : la purge ne nomme ni l'une ni l'autre ; la suppression d'un espace les emporte (cascade).
-- Le chemin chaud des scenarios les lira : a appliquer SEULE, avant le code (migration=avant). L'ancien code ne les lit
-- ni ne les ecrit. Les cles etrangeres prennent un verrou SHARE ROW EXCLUSIVE sur tenants et users, lues et ecrites par le
-- chemin chaud : un lock_timeout de 5 s, en set local. Les longueurs se bornent par char_length : Postgres refuse une
-- repetition {m,n} au-dela de 255, et seulement a l'evaluation.
set local lock_timeout = '5s';

create table if not exists google_connexions (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  email text not null constraint google_connexions_email_check check (char_length(email) between 3 and 320),
  connecte_par uuid references users(id) on delete set null,
  jeton_chiffre text not null constraint google_connexions_jeton_check check (char_length(jeton_chiffre) between 1 and 4000),
  etat text not null default 'valide' constraint google_connexions_etat_check check (etat in ('valide', 'refuse')),
  connecte_le timestamptz not null default now(),
  refuse_le timestamptz,
  constraint google_connexions_refus_date check ((etat = 'refuse') = (refuse_le is not null))
);

create table if not exists google_sheets (
  tenant_id uuid not null references google_connexions(tenant_id) on delete cascade,
  spreadsheet_id text not null
    constraint google_sheets_spreadsheet_id_check check (char_length(spreadsheet_id) between 10 and 200 and spreadsheet_id ~ '^[A-Za-z0-9_-]+$'),
  nom text not null constraint google_sheets_nom_check check (char_length(nom) between 1 and 500),
  choisie_le timestamptz not null default now(),
  primary key (tenant_id, spreadsheet_id)
);
