-- 0356 : la seance du CSM de la console et l'enveloppe offerte par espace (lot 4 du CSM virtuel, livraison 4.2 ; plan
-- docs/superpowers/plans/2026-12-09-csm-lot4-agent-dans-la-console.md, decisions de Julien du 2026-12-09).
--
-- Deux tables neuves, que rien ne lit avant le code de la 4.2 : l'ancien code survit a leur presence, et le nouveau ne
-- survivrait pas a leur absence. D'ou migration=avant. Aucune table existante n'est touchee, aucun verrou long.
--
-- csm_seances : une seance par admin et par espace (l'index partiel unique sur les seances ouvertes). Son fil est le tableau
-- des messages tels que le modele les relit (ceux de la personne, du CSM et les resultats d'outils, les anciens reduits a
-- une ligne), sa fiche est la fiche de besoin (src/csm/fiche-besoin.ts). Le bail (jeton et echeance) fait qu'un seul pas
-- tourne a la fois sur une seance, comme le verrou d'un run de campagne (src/campaign/run-lock.ts). Effacee apres 30 jours
-- sans activite par le balayage de retention du worker (maj_le, son index) ; l'effacement d'un espace ou d'un utilisateur
-- l'emporte.
--
-- csm_enveloppes : ce que l'accompagnement a depense sur NOTRE cle pour un espace, une fois pour toutes (10 euros offerts
-- par defaut, CSM_ENVELOPPE_EUROS) ; au-dela, la seance passe au credit IA de l'espace, au prix client.
create table if not exists csm_seances (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants(id) on delete cascade,
  user_id            uuid not null references users(id) on delete cascade,
  ouverte            boolean not null default true,
  fil                jsonb not null default '[]'::jsonb,
  fiche              jsonb,
  pas_depuis_message integer not null default 0,
  bail_jeton         uuid,
  bail_jusqua        timestamptz,
  cree_le            timestamptz not null default now(),
  maj_le             timestamptz not null default now(),
  constraint csm_seances_fil_tableau check (jsonb_typeof(fil) = 'array')
);

create unique index if not exists csm_seances_une_ouverte on csm_seances (tenant_id, user_id) where ouverte;
create index if not exists csm_seances_maj_le on csm_seances (maj_le);

create table if not exists csm_enveloppes (
  tenant_id   uuid primary key references tenants(id) on delete cascade,
  micro_euros bigint not null default 0,
  constraint csm_enveloppes_positif check (micro_euros >= 0)
);
