-- 0359 : le suivi après séance (CSM virtuel, lot 6, livraison 6.1 ; plan
-- docs/superpowers/plans/2026-12-16-csm-lot6-suivi-apres-seance.md, decisions de Julien des 15 et 16 decembre 2026).
--
-- csm_suivis : a J+1 puis a J+7 de chaque mise en ligne faite par la page du oui, le controle du worker (sans IA,
-- src/csm/suivi/) ecrit ce qu'il a trouve sur les objets mis en ligne : rien (sans_defaut), ou des defauts a corriger
-- (a_corriger), ou que le controle a echoue (non_controle, terminal : il n'est pas rejoue a chaque passe). Une ligne par
-- mise en ligne et par jalon : la cle unique est la reclamation, deux passes simultanees n'ecrivent qu'une fois. Les
-- defauts ne portent ni nom ni numero de contact. Les etats de la correction (6.2) sont deja dans le CHECK : la livraison
-- suivante ne touche pas a la contrainte. Effacee avec sa mise en ligne, et avec l'espace.
--
-- L'index partiel sur les mises en ligne faites sert le balayage, qui lit tous les espaces par date de fin (il ne rend
-- que des identifiants) : sans lui, chaque passe parcourrait toute la table.
--
-- Rien ne lit la table avant le code de la 6.1 : l'ancien code survit a sa presence, le nouveau ne survivrait pas a son
-- absence. D'ou migration=avant.
set local lock_timeout = '5s';

create table if not exists csm_suivis (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  mise_en_ligne_id  uuid not null references mises_en_ligne(id) on delete cascade,
  jalon             text not null constraint csm_suivis_jalon_check check (jalon in ('j1', 'j7')),
  etat              text not null constraint csm_suivis_etat_check
                    check (etat in ('sans_defaut', 'a_corriger', 'non_controle', 'en_correction', 'corrige', 'sans_correction')),
  defauts           jsonb not null default '[]'::jsonb constraint csm_suivis_defauts_check check (jsonb_typeof(defauts) = 'array'),
  constate_le       timestamptz not null default now(),
  constraint csm_suivis_un_par_jalon unique (mise_en_ligne_id, jalon)
);

create index if not exists csm_suivis_a_corriger on csm_suivis (constate_le) where etat = 'a_corriger';

create index if not exists mises_en_ligne_faites on mises_en_ligne (terminee_le) where etat = 'faite';
