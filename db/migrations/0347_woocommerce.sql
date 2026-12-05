-- 0347_woocommerce.sql : l'integration WooCommerce, lot 1 (le branchement), tache 1 du plan
-- docs/superpowers/plans/2026-12-05-woocommerce-lot-1-branchement.md (spec docs/superpowers/specs/
-- 2026-12-04-integration-woocommerce-design.md). Calquee sur 0246 (shopify_boutiques) et 0305 (shopify_attestations).
--
-- woocommerce_boutiques : UNE boutique par espace, et une boutique dans un seul espace (adresse unique). adresse est
--   canonique (https, hote en minuscules, sous-dossier garde, sans barre finale). Les cles REST (consumer key et secret)
--   et le secret de nos webhooks sont CHIFFRES (src/crypto/secretbox.ts, ENCRYPTION_KEY) ; cles_chiffrees est effacee a
--   la coupure (rebrancher redemande « Approuver »). reception : l'identifiant opaque du chemin de nos webhooks
--   (/woocommerce/webhooks/<reception>), tire au hasard, qui trouve la boutique et son secret AVANT la lecture du corps.
--   webhooks : les identifiants de nos webhooks chez la boutique. avis_envoye_le : l'e-mail de securite envoye a
--   l'adresse de la boutique apres le branchement (une fois par branchement).
-- woocommerce_autorisations : une demande de branchement. Le jeton (passe a WooCommerce en user_id) n'est garde que par
--   son EMPREINTE SHA-256 ; il vaut 30 minutes et ne sert qu'une fois (recue_le pose par une seule mise a jour
--   conditionnelle). Les cles recues attendent, chiffrees, que la finalisation les eprouve contre l'adresse de la
--   demande ; elles sont effacees ensuite, reussite ou echec (echec : la raison lisible).
-- woocommerce_attestations : l'attestation du consentement des clients, historisee en AJOUT SEUL comme
--   shopify_attestations ; l'etat en vigueur est la derniere ligne de l'espace.
--
-- A appliquer SEULE, avant le code (migration=avant) : le code neuf de connecterShopify lit woocommerce_boutiques (une
-- plateforme par espace) ; absente, brancher une boutique Shopify echouerait en 42P01. L'ancien code ne nomme aucune de
-- ces tables. Aucune ne designe une fiche : la purge RGPD ne les nomme pas, la suppression d'un espace les emporte par
-- la cascade. Les cles etrangeres prennent un verrou SHARE ROW EXCLUSIVE sur tenants, lue par le chemin chaud : un
-- lock_timeout de 5 s, en set local.
set local lock_timeout = '5s';

create table if not exists woocommerce_boutiques (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  adresse text not null
    constraint woocommerce_boutiques_adresse_check check (adresse ~ '^https://[^/?#]+(/[^?#]*[^/?#])?$' and char_length(adresse) <= 300),
  cles_chiffrees text constraint woocommerce_boutiques_cles_check check (char_length(cles_chiffrees) between 1 and 4000),
  secret_webhooks_chiffre text not null
    constraint woocommerce_boutiques_secret_check check (char_length(secret_webhooks_chiffre) between 1 and 2000),
  reception text not null constraint woocommerce_boutiques_reception_check check (reception ~ '^[a-f0-9]+$' and char_length(reception) = 32),
  webhooks bigint[] not null default '{}',
  nom text constraint woocommerce_boutiques_nom_check check (char_length(nom) <= 255),
  devise text constraint woocommerce_boutiques_devise_check check (devise ~ '^[A-Z]+$' and char_length(devise) = 3),
  email text constraint woocommerce_boutiques_email_check check (char_length(email) <= 320),
  etat text not null default 'connectee' constraint woocommerce_boutiques_etat_check check (etat in ('connectee', 'coupee')),
  motif_coupure text constraint woocommerce_boutiques_motif_check check (char_length(motif_coupure) <= 200),
  coupee_le timestamptz,
  origine text not null constraint woocommerce_boutiques_origine_check check (origine in ('console', 'claude_code')),
  branchee_par uuid,
  branchee_le timestamptz not null default now(),
  commandes_depuis timestamptz not null default now(),
  avis_envoye_le timestamptz,
  constraint woocommerce_boutiques_adresse_unique unique (adresse),
  constraint woocommerce_boutiques_reception_unique unique (reception)
);

create table if not exists woocommerce_autorisations (
  empreinte text primary key constraint woocommerce_autorisations_empreinte_check check (empreinte ~ '^[a-f0-9]+$' and char_length(empreinte) = 64),
  tenant_id uuid not null references tenants(id) on delete cascade,
  adresse text not null constraint woocommerce_autorisations_adresse_check check (char_length(adresse) between 9 and 300),
  origine text not null constraint woocommerce_autorisations_origine_check check (origine in ('console', 'claude_code')),
  par uuid,
  cree_le timestamptz not null default now(),
  expire_le timestamptz not null,
  recue_le timestamptz,
  cles_chiffrees text constraint woocommerce_autorisations_cles_check check (char_length(cles_chiffrees) between 1 and 4000),
  finie_le timestamptz,
  echec text constraint woocommerce_autorisations_echec_check check (char_length(echec) between 1 and 500)
);

create index if not exists woocommerce_autorisations_espace_idx on woocommerce_autorisations (tenant_id, cree_le desc);

create table if not exists woocommerce_attestations (
  id        bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  adresse   text not null,
  coche     boolean not null,
  texte     text not null constraint woocommerce_attestations_texte_check check (char_length(texte) between 1 and 1000),
  par       uuid,
  email     text,
  origine   text not null constraint woocommerce_attestations_origine_check check (origine in ('console', 'claude_code')),
  le        timestamptz not null default now()
);

create index if not exists woocommerce_attestations_espace_idx on woocommerce_attestations (tenant_id, le desc, id desc);
