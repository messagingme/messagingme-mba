-- 0343_calendly.sql : l'integration Calendly, tache 1 du plan docs/superpowers/plans/2026-12-04-integration-calendly.md
-- (spec docs/superpowers/specs/2026-12-04-integration-calendly-design.md). Calquee sur 0342 (Klaviyo) et 0177 (Batch).
--
-- calendly_comptes : UN compte Calendly, c'est-a-dire une organisation (le jeton d'un administrateur, portee
--   organization) ou un utilisateur (portee user), designe par cible_uri. Partage par les espaces qui branchent le meme
--   compte : un seul abonnement chez Calendly, et l'identifiant de la fiche glisse dans le lien designe l'espace. La cle
--   de signature est CHIFFREE (src/crypto/secretbox.ts, ENCRYPTION_KEY) : Calendly ne la rend jamais apres la creation de
--   l'abonnement. Pas de tenant_id : un compte d'organisation sert plusieurs espaces. Un compte sans branchement (espace
--   supprime) est nettoye par la surveillance. rattrapage_depuis : un rattrapage demande, que la surveillance prend.
-- calendly_branchements : un espace et un compte. Le jeton personnel, CHIFFRE, est celui que l'admin de CET espace a
--   colle ; debrancher un espace ne coupe pas les autres. jeton_refuse_le : un 401 ou 403 de Calendly, la remontee de ce
--   branchement s'arrete jusqu'a un jeton neuf.
-- calendly_rdv : un invite Calendly par ligne (invite_uri), rattache a une fiche. La fiche se RECALCULE depuis ces lignes
--   (le prochain RDV actif) : l'ordre d'arrivee des livraisons ne compte pas, et rejouer un evenement reecrit la meme
--   ligne. remplace_par_uri : l'invite qui remplace celui-ci apres un report ; un remplace compte encore tant que son
--   remplacant n'est pas arrive, la fiche ne passe jamais par Non pendant un report.
--
-- Le CHECK de la source du journal des appels s'ouvre a calendly (jeton refuse, abonnement recree : la moitie systeme du
-- journal des erreurs). Liste egale a SOURCES_APPEL (src/agent/catalog.ts), lue par tests/sources-appel-parite.test.ts.
-- Pose NOT VALID : relacher ne rend fausse aucune ligne existante (elles satisfont toutes la liste plus courte), et la
-- validation parcourrait agent_tool_calls sous verrou exclusif.
--
-- BLOQUANTE : purgeMany (qui anonymise sans supprimer, la cascade ne joue donc pas) nommera calendly_rdv ; absente, toute
-- purge echouerait en 42P01. A appliquer SEULE, avant le code (migration=avant) : l'ancien code ne lit ni n'ecrit ces
-- tables, et n'ecrit jamais la source calendly. Les cles etrangeres prennent un verrou SHARE ROW EXCLUSIVE sur tenants,
-- users et contacts, lues et ecrites par le chemin chaud : un lock_timeout de 5 s, en set local.
set local lock_timeout = '5s';

create table if not exists calendly_comptes (
  id uuid primary key default gen_random_uuid(),
  portee text not null constraint calendly_comptes_portee_check check (portee in ('organization', 'user')),
  cible_uri text not null constraint calendly_comptes_cible_uri_check check (char_length(cible_uri) between 1 and 500),
  organisation_uri text not null
    constraint calendly_comptes_organisation_uri_check check (char_length(organisation_uri) between 1 and 500),
  nom text not null constraint calendly_comptes_nom_check check (char_length(nom) between 1 and 255),
  abonnement_uri text constraint calendly_comptes_abonnement_uri_check check (char_length(abonnement_uri) between 1 and 500),
  abonnement_etat text not null default 'aucun'
    constraint calendly_comptes_abonnement_etat_check check (abonnement_etat in ('aucun', 'actif', 'desactive')),
  cle_signature_chiffree text
    constraint calendly_comptes_cle_signature_check check (char_length(cle_signature_chiffree) between 1 and 2000),
  derniere_reception_le timestamptz,
  rattrapage_depuis timestamptz,
  cree_le timestamptz not null default now(),
  constraint calendly_comptes_cible_unique unique (portee, cible_uri)
);

create table if not exists calendly_branchements (
  tenant_id uuid not null references tenants(id) on delete cascade,
  compte_id uuid not null references calendly_comptes(id) on delete cascade,
  jeton_chiffre text not null constraint calendly_branchements_jeton_check check (char_length(jeton_chiffre) between 1 and 4000),
  branche_par uuid references users(id) on delete set null,
  branche_le timestamptz not null default now(),
  jeton_refuse_le timestamptz,
  primary key (tenant_id, compte_id)
);

-- La surveillance et la reception lisent les branchements d'un compte.
create index if not exists calendly_branchements_compte_idx on calendly_branchements (compte_id);

create table if not exists calendly_rdv (
  invite_uri text primary key constraint calendly_rdv_invite_uri_check check (char_length(invite_uri) between 1 and 500),
  tenant_id uuid not null references tenants(id) on delete cascade,
  contact_id uuid not null references contacts(id) on delete cascade,
  compte_id uuid not null references calendly_comptes(id) on delete cascade,
  invite_id text not null constraint calendly_rdv_invite_id_check check (char_length(invite_id) between 1 and 200),
  debut timestamptz not null,
  conseiller text constraint calendly_rdv_conseiller_check check (char_length(conseiller) <= 255),
  type_rdv text constraint calendly_rdv_type_rdv_check check (char_length(type_rdv) <= 255),
  actif boolean not null,
  remplace_par_uri text constraint calendly_rdv_remplace_par_check check (char_length(remplace_par_uri) between 1 and 500),
  recu_le timestamptz not null default now()
);

-- Le recalcul d'une fiche lit tous ses RDV ; la purge les efface par fiche.
create index if not exists calendly_rdv_fiche_idx on calendly_rdv (tenant_id, contact_id);
-- La suppression d'un compte (cascade) retrouve ses RDV sans parcourir la table.
create index if not exists calendly_rdv_compte_idx on calendly_rdv (compte_id);

alter table agent_tool_calls drop constraint if exists agent_tool_calls_source_check;
alter table agent_tool_calls add constraint agent_tool_calls_source_check
  check (source in ('agent', 'scenario', 'optout', 'mba', 'signaux', 'calendly')) not valid;
