-- 0348_woocommerce_automations.sql : l'integration WooCommerce, lot 2 (les messages de commande), tache 1 du plan
-- docs/superpowers/plans/2026-12-06-woocommerce-lot-2-messages-de-commande.md. Calquee sur 0246 (shopify_evenements),
-- 0299 (shopify_lignes), 0293 (rayons) et 0309 (nee_de).
--
-- woocommerce_lignes : par espace et par automation (commande_payee, commande_expediee), le scenario du rayon
--   woocommerce et son interrupteur. La ligne nait ETEINTE.
-- woocommerce_evenements : la reservation d'un evenement par sa cle metier (woocommerce:<adresse>:<automation>:<id>), avec
--   un bail (maj_le) et son issue ; un webhook rejoue, un order.updated de plus ou la relecture ne servent qu'une fois.
-- woocommerce_boutiques.relue_jusqua : la marque de la relecture de surete (les commandes modifiees depuis), et
--   dernier_evenement_le.
-- Les CHECK workflows_rayon_chk, automations_rayon_chk et contacts_nee_de_check recoivent woocommerce. Reposes NOT VALID :
--   relacher ne rend fausse aucune ligne existante, et la validation parcourrait contacts sous verrou exclusif.
--
-- A appliquer SEULE, avant le code (migration=avant) : le code neuf ecrit le rayon et l'origine woocommerce et lit les
-- tables neuves ; l'ancien code ne les nomme pas, et les CHECK relaches acceptent tout ce qu'il ecrit. Aucune de ces
-- tables ne designe une fiche : la purge RGPD ne les nomme pas. Les cles etrangeres et les CHECK prennent des verrous sur
-- tenants, workflows, automations et contacts, lues et ecrites par le chemin chaud : un lock_timeout de 5 s, en set local.
set local lock_timeout = '5s';

create table if not exists woocommerce_lignes (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  evenement   text not null constraint woocommerce_lignes_evenement_check check (evenement in ('commande_payee', 'commande_expediee')),
  workflow_id uuid not null references workflows(id) on delete cascade,
  actif       boolean not null default false,
  modifie_par uuid,
  modifie_le  timestamptz not null default now(),
  primary key (tenant_id, evenement)
);

create index if not exists woocommerce_lignes_workflow_idx on woocommerce_lignes (workflow_id);

create table if not exists woocommerce_evenements (
  tenant_id uuid not null references tenants(id) on delete cascade,
  cle       text not null constraint woocommerce_evenements_cle_check check (char_length(cle) between 1 and 400),
  evenement text not null constraint woocommerce_evenements_evenement_check check (evenement in ('commande_payee', 'commande_expediee')),
  issue     text constraint woocommerce_evenements_issue_check check (char_length(issue) between 1 and 60),
  recu_le   timestamptz not null default now(),
  maj_le    timestamptz not null default now(),
  primary key (tenant_id, cle)
);

create index if not exists woocommerce_evenements_recu_le_idx on woocommerce_evenements (tenant_id, recu_le);

alter table woocommerce_boutiques add column if not exists relue_jusqua timestamptz;
alter table woocommerce_boutiques add column if not exists dernier_evenement_le timestamptz;

alter table workflows drop constraint if exists workflows_rayon_chk;
alter table workflows add constraint workflows_rayon_chk check (rayon in ('general', 'shopify', 'hubspot', 'woocommerce')) not valid;

alter table automations drop constraint if exists automations_rayon_chk;
alter table automations add constraint automations_rayon_chk check (rayon in ('general', 'shopify', 'hubspot', 'woocommerce')) not valid;

alter table contacts drop constraint if exists contacts_nee_de_check;
alter table contacts add constraint contacts_nee_de_check check (nee_de in ('shopify', 'woocommerce')) not valid;
