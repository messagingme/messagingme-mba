-- 0371 : les pages de proposition (plan docs/superpowers/plans/2026-12-22-pages-devis.md). L equipe les remplit dans /ops,
-- un prospect les ouvre sur la vitrine avec un mot de passe, et elles portent leur devis Pennylane.
--
-- propositions : une ligne par page. reglages = ce que l equipe a rempli (forme et bornes : src/propositions/reglages.ts) ;
--   mot_de_passe_chiffre = AES-256-GCM, que l equipe relit pour le redonner ; hypotheses = ce que le prospect avait change
--   au dernier devis. devis, anciens_devis, devis_a_jour, logo_cle et logo_type servent la seconde livraison
--   (lots 5 et 6), creees ici pour qu elle parte sans migration.
-- proposition_documents : les PDF de securite, communs a toutes les pages. Leurs octets vivent au stockage objet.
--
-- Deux tables neuves : l ancien code survit a leur presence, et le nouveau ne les nomme que dans des routes que personne
-- n appelle encore. D ou migration=avant. Aucune table existante n est touchee ; elles n appartiennent a aucun espace, donc
-- ni la purge RGPD ni la suppression d un espace ne les concernent.
create table if not exists propositions (
  id                   uuid primary key default gen_random_uuid(),
  nom                  text not null constraint propositions_nom_key unique
                         constraint propositions_nom_check check (char_length(nom) between 2 and 40 and nom ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  entreprise           text not null constraint propositions_entreprise_check check (char_length(entreprise) between 1 and 120),
  siren                text constraint propositions_siren_check check (siren ~ '^[0-9]{9}$'),
  site                 text constraint propositions_site_check check (char_length(site) between 1 and 400),
  statut               text not null default 'brouillon' constraint propositions_statut_check check (statut in ('brouillon', 'en_ligne', 'archivee')),
  version              integer not null default 1 constraint propositions_version_check check (version > 0),
  reglages             jsonb not null constraint propositions_reglages_check check (jsonb_typeof(reglages) = 'object'),
  hypotheses           jsonb constraint propositions_hypotheses_check check (jsonb_typeof(hypotheses) = 'object'),
  mot_de_passe_chiffre text,
  devis                jsonb constraint propositions_devis_check check (jsonb_typeof(devis) = 'object'),
  anciens_devis        jsonb not null default '[]' constraint propositions_anciens_devis_check check (jsonb_typeof(anciens_devis) = 'array'),
  devis_a_jour         boolean not null default true,
  logo_cle             text,
  logo_type            text,
  cree_par             text not null constraint propositions_cree_par_check check (char_length(cree_par) between 1 and 320),
  cree_le              timestamptz not null default now(),
  modifie_par          text not null constraint propositions_modifie_par_check check (char_length(modifie_par) between 1 and 320),
  modifie_le           timestamptz not null default now(),
  -- Une page en ligne sans mot de passe n ouvrirait a personne, et son client ne saurait pas pourquoi.
  constraint propositions_en_ligne_check check (statut <> 'en_ligne' or mot_de_passe_chiffre is not null)
);

create table if not exists proposition_documents (
  id         uuid primary key default gen_random_uuid(),
  titre      text not null constraint proposition_documents_titre_check check (char_length(titre) between 1 and 160),
  groupe     text not null default '' constraint proposition_documents_groupe_check check (char_length(groupe) <= 80),
  rang       integer not null default 0,
  octets     integer not null constraint proposition_documents_octets_check check (octets between 1 and 10485760),
  cle_objet  text not null constraint proposition_documents_cle_objet_key unique,
  ajoute_par text not null constraint proposition_documents_ajoute_par_check check (char_length(ajoute_par) between 1 and 320),
  ajoute_le  timestamptz not null default now()
);
