-- 0342_klaviyo_segments.sql : l'integration Klaviyo, lot B (les segments Klaviyo deviennent des audiences), plan
-- docs/superpowers/plans/2026-12-04-klaviyo-lot-b-segments.md. Calquee sur 0319 et 0327 (etiquettes et segments Shopify)
-- et sur 0305 (attestations Shopify).
--
-- integration_klaviyo : le branchement d'un espace et l'etat de sa synchronisation, une ligne. La cle privee du marchand,
--   chiffree par ENCRYPTION_KEY (comme integration_batch), jamais relue en clair hors de l'appel a Klaviyo. etat : branchee,
--   ou cle_refusee (un 401 ou 403 de Klaviyo : la synchronisation s'arrete jusqu'a une cle neuve, rien n'est efface).
--   demandee_le, en_cours_depuis, bail_jusqua et jeton font l'unicite d'une synchronisation A L'EXECUTION (modele
--   src/campaign/run-lock.ts) : aucune file ne deduplique. issue, message et les comptes : la derniere synchronisation.
-- klaviyo_attestations : l'attestation du consentement des profils, par historique jamais reecrit (comme
--   shopify_attestations) : sans attestation en vigueur, aucun segment ne se lit.
-- klaviyo_segments : les segments lus a la derniere lecture de la liste, dont le marchand suit 20 au plus ; les colonnes de
--   shopify_segments sans requete, plus les profils comptes et jamais gardes de la derniere lecture complete (sans
--   mobile utilisable, hors de la limite de contacts de l'offre).
-- klaviyo_segment_membres : les fiches de chaque segment, ecrites page par page (vu_le), remplacees a la fin d'une lecture
--   complete, jamais avant.
-- klaviyo_profils : le profil Klaviyo de chaque fiche. Le lot C ne remontera un signal que vers un profil connu ici, et
--   ne creera jamais de profil chez Klaviyo (le marchand y paie au profil actif).
--
-- BLOQUANTE : purgeMany (qui anonymise sans supprimer, la cascade ne joue donc pas) et le debranchement nommeront ces
-- tables ; absentes, toute purge echouerait en 42P01. A appliquer SEULE, avant le code (migration=avant). Leurs cles
-- etrangeres prennent un verrou SHARE ROW EXCLUSIVE sur tenants et contacts, lues et ecrites par le chemin chaud : un
-- lock_timeout de 5 s, en set local.
set local lock_timeout = '5s';

create table if not exists integration_klaviyo (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  cle_chiffree text not null constraint integration_klaviyo_cle_chiffree_check check (char_length(cle_chiffree) between 1 and 2000),
  compte text constraint integration_klaviyo_compte_check check (char_length(compte) between 1 and 255),
  etat text not null default 'branchee' constraint integration_klaviyo_etat_check check (etat in ('branchee', 'cle_refusee')),
  refus_cle_le timestamptz,
  branchee_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  synchro_le timestamptz,
  demandee_le timestamptz,
  en_cours_depuis timestamptz,
  bail_jusqua timestamptz,
  jeton uuid,
  issue text constraint integration_klaviyo_issue_check check (issue in ('lue', 'cle_refusee', 'sans_attestation', 'erreur')),
  issue_le timestamptz,
  message text constraint integration_klaviyo_message_check check (char_length(message) between 1 and 500),
  profils_lus integer not null default 0 constraint integration_klaviyo_profils_lus_check check (profils_lus >= 0),
  fiches_creees integer not null default 0 constraint integration_klaviyo_fiches_creees_check check (fiches_creees >= 0)
);

create table if not exists klaviyo_attestations (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  coche boolean not null,
  texte text not null constraint klaviyo_attestations_texte_check check (char_length(texte) between 1 and 1000),
  par uuid,
  email text,
  origine text not null constraint klaviyo_attestations_origine_check check (origine in ('console', 'claude_code')),
  le timestamptz not null default now()
);

create index if not exists klaviyo_attestations_espace_idx on klaviyo_attestations (tenant_id, le desc, id desc);

create table if not exists klaviyo_segments (
  tenant_id uuid not null references tenants(id) on delete cascade,
  segment_id text not null constraint klaviyo_segments_segment_id_check check (segment_id ~ '^[A-Za-z0-9]{1,64}$'),
  nom text not null constraint klaviyo_segments_nom_check check (char_length(nom) between 1 and 255),
  suivi boolean not null default false,
  vu_le timestamptz not null default now(),
  absent_le timestamptz,
  lu_le timestamptz,
  partiel boolean not null default false,
  membres integer not null default 0 constraint klaviyo_segments_membres_check check (membres >= 0),
  fiches integer not null default 0 constraint klaviyo_segments_fiches_check check (fiches >= 0),
  sans_mobile integer not null default 0 constraint klaviyo_segments_sans_mobile_check check (sans_mobile >= 0),
  hors_limite integer not null default 0 constraint klaviyo_segments_hors_limite_check check (hors_limite >= 0),
  lecture_debut timestamptz,
  curseur text constraint klaviyo_segments_curseur_check check (char_length(curseur) between 1 and 2000),
  lecture_membres integer not null default 0 constraint klaviyo_segments_lecture_membres_check check (lecture_membres >= 0),
  primary key (tenant_id, segment_id)
);

create table if not exists klaviyo_segment_membres (
  tenant_id uuid not null,
  segment_id text not null,
  contact_id uuid not null constraint klaviyo_segment_membres_contact_id_fkey references contacts(id) on delete cascade,
  vu_le timestamptz not null default now(),
  primary key (tenant_id, segment_id, contact_id),
  constraint klaviyo_segment_membres_segment_fkey foreign key (tenant_id, segment_id)
    references klaviyo_segments (tenant_id, segment_id) on delete cascade
);

create index if not exists klaviyo_segment_membres_contact on klaviyo_segment_membres (contact_id);

create table if not exists klaviyo_profils (
  tenant_id uuid not null references tenants(id) on delete cascade,
  profile_id text not null constraint klaviyo_profils_profile_id_check check (profile_id ~ '^[A-Za-z0-9]{1,64}$'),
  contact_id uuid not null constraint klaviyo_profils_contact_id_fkey references contacts(id) on delete cascade,
  vu_le timestamptz not null default now(),
  primary key (tenant_id, profile_id)
);

create index if not exists klaviyo_profils_contact on klaviyo_profils (contact_id);
