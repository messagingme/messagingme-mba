-- 0334 : les groupes de l'Inbox (plan docs/superpowers/plans/2026-12-02-groupes-affectation.md, lot 2).
--
-- Des groupes de membres, créés et composés par les admins (Business et Entreprise), qui reçoivent les conversations
-- et les distribuent selon leur règle : `aucune` (le manager répartit), `hasard` (tirage pondéré par le poids de chaque
-- agent), `tour_de_role` (l'agent qui attend sa prochaine conversation depuis le plus longtemps). Une conversation va
-- à une personne OU à un groupe OU à personne, jamais aux deux (`conversations_cible_unique_check`). Et les six règles
-- d'affectation et de visibilité de l'espace, dont les défauts reproduisent le comportement d'avant.
--
-- 🔴 AVANT LE UP (migration=avant), et ADDITIVE : l'ancien code ignore tout ce qui est ajouté ici. Le code du lot 2 ne
-- lit et n'écrit que `groupes` et `groupe_membres` ; `conversations.assigned_group` sera écrite par le lot 3.
--
-- ⚠️ LES VERROUS. `conversations` et `conversation_evenements` sont les tables les plus chaudes (chaque message entrant
-- les écrit), et rien ici ne les parcourt :
--  - une colonne nullable sans défaut s'ajoute sans réécriture ;
--  - les clés étrangères et les CHECK y sont posés NOT VALID, sans parcours ; 0336 les valide dans une transaction à
--    part (SHARE UPDATE EXCLUSIVE : lectures et écritures continuent pendant le parcours) ;
--  - `conversation_evenements` est altérée par 0335, dans SA transaction : jamais deux verrous forts tenus ensemble sur
--    les deux tables chaudes, qu'un message entrant écrit l'une après l'autre (relecture du lot 2) ;
--  - les index partiels sont construits CONCURRENTLY par 0337 et 0338, hors transaction.
-- Un CHECK posé NOT VALID s'applique déjà à toute ligne écrite après lui : seul le passé attend 0336.
-- `lock_timeout` court : derrière une transaction longue, la migration échoue vite et se rejoue, elle ne fait pas la
-- queue en bloquant tout ce qui arrive après elle. Lire `pg_stat_activity` avant de l'appliquer (CLAUDE.md du dépôt).
--
-- Retour arrière : le code d'avant ignore les tables et les colonnes neuves ; rien à défaire.

set local lock_timeout = '5s';

create table if not exists groupes (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants (id) on delete cascade,
  nom         text not null constraint groupes_nom_check check (char_length(btrim(nom)) between 1 and 60),
  regle       text not null default 'aucune'
                constraint groupes_regle_check check (regle in ('aucune', 'hasard', 'tour_de_role')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Deux groupes d'un même espace ne portent pas le même nom, à la casse et aux blancs près : la carte de Compte & équipe
-- et les outils de Claude les désignent par leur nom à l'écran.
create unique index if not exists groupes_nom_unique on groupes (tenant_id, lower(btrim(nom)));

-- Un membre est dans un groupe ou non. `tenant_id` répète celui du groupe et du membre : le magasin n'insère qu'un
-- membre et un groupe du MÊME espace, dans la même requête (`src/inbox/groupes.pg.ts`), et chaque lecture filtre dessus.
-- `poids` ne sert qu'au tirage au hasard, et ne compte que pour un agent. `derniere_reception_le` est la date de la
-- dernière conversation que la distribution du groupe lui a donnée : le tour de rôle sert d'abord qui n'a jamais reçu,
-- puis la réception la plus ancienne.
create table if not exists groupe_membres (
  groupe_id              uuid not null references groupes (id) on delete cascade,
  user_id                uuid not null references users (id) on delete cascade,
  tenant_id              uuid not null references tenants (id) on delete cascade,
  poids                  smallint not null default 100
                           constraint groupe_membres_poids_check check (poids between 0 and 100),
  derniere_reception_le  timestamptz,
  entre_le               timestamptz not null default now(),
  primary key (groupe_id, user_id)
);

-- « Mes groupes » et « mes collègues » se lisent par membre, à chaque requête de l'Inbox.
create index if not exists groupe_membres_user_idx on groupe_membres (user_id);

-- La conversation laissée au niveau d'un groupe. Supprimer le groupe la rend au pot commun (`on delete set null`).
alter table conversations add column if not exists assigned_group uuid;
alter table conversations add constraint conversations_assigned_group_fkey
  foreign key (assigned_group) references groupes (id) on delete set null not valid;
alter table conversations add constraint conversations_cible_unique_check
  check (assigned_to is null or assigned_group is null) not valid;

-- Les règles de l'espace, réglées par un admin (Paramètres > Général). Défauts = le comportement d'avant : un agent
-- ne réaffecte pas, un manager affecte à tout le monde, et chacun voit toute l'entreprise et les non affectées.
-- `tenant_settings` est petite (une ligne par espace) : ses CHECK se valident tout de suite.
alter table tenant_settings
  add column if not exists agents_peuvent_reaffecter boolean not null default false,
  add column if not exists managers_hors_groupes boolean not null default true,
  add column if not exists visibilite_agents text not null default 'entreprise',
  add column if not exists visibilite_agents_non_affectees boolean not null default true,
  add column if not exists visibilite_managers text not null default 'entreprise',
  add column if not exists visibilite_managers_non_affectees boolean not null default true;
alter table tenant_settings add constraint tenant_settings_visibilite_agents_check
  check (visibilite_agents in ('siennes', 'groupes', 'collegues', 'entreprise'));
alter table tenant_settings add constraint tenant_settings_visibilite_managers_check
  check (visibilite_managers in ('groupes', 'entreprise'));
