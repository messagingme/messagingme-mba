-- 0333_segments_enregistres.sql : les segments enregistres du mini CRM (spec et plan du 2026-12-01,
-- docs/superpowers/specs/2026-12-01-segments-enregistres-design.md). Un jeu de filtres du mini CRM (l'objet
-- ContactFilters, en JSON) garde sous un nom, partage par l'espace, reapplique dans le mini CRM et a l'audience d'une
-- campagne. Jamais une liste de contacts : le segment se reevalue a chaque application.
--
-- filtres : la forme recue par l'API, revalidee par le code a l'ecriture ET a la lecture (un critere retire rend le
--   segment illisible, jamais applique a vide). nom : unique par espace sans tenir compte de la casse.
--
-- Table neuve, que l'ancien code ne lit pas : migration=avant, sans risque pour lui. Ni la purge RGPD ni la suppression
-- d'un espace ne la nomment : la suppression d'un espace passe par la cascade, l'effacement d'un utilisateur par le set
-- null de cree_par. Les cles etrangeres prennent un verrou SHARE ROW EXCLUSIVE sur tenants et users : 5 s au plus.
set local lock_timeout = '5s';

create table if not exists segments_enregistres (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  nom text not null constraint segments_enregistres_nom_check check (char_length(nom) between 1 and 80),
  filtres jsonb not null constraint segments_enregistres_filtres_check check (jsonb_typeof(filtres) = 'object'),
  cree_par uuid references users(id) on delete set null,
  cree_le timestamptz not null default now(),
  modifie_le timestamptz not null default now()
);

create unique index if not exists segments_enregistres_nom_idx on segments_enregistres (tenant_id, lower(nom));
