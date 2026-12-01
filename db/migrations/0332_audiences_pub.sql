-- 0332_audiences_pub.sql : les audiences personnalisees de Meta construites depuis un segment de contacts (lot 1 du plan
-- docs/superpowers/plans/2026-12-01-audiences-meta-depuis-segment.md). Une ligne par audience creee chez Meta pour un
-- espace : le segment qui la definit, ou en est la poussee des empreintes, et ce que Meta a repondu.
--
-- audience_id : l identifiant chez Meta. compte_pub_id : le compte publicitaire au moment de la creation, garde pour que
--   la suite de la poussee ne depende pas d une connexion qui aurait change de compte entre-temps.
-- filtres : les criteres du segment, tels que la route les a valides (memes criteres que le mini-CRM). Gardes pour que le
--   lot 2 puisse reprendre le MEME segment, et pour que l ecran dise de quoi l audience est faite.
-- curseur : l identifiant du dernier contact pousse, l ordre de poussee etant celui des identifiants. 🔴 AUCUNE cle
--   etrangere vers contacts, deliberement : c est une POSITION de lecture (`id > curseur`), pas une relation. Une cle
--   etrangere ferait entrer cette table dans la purge RGPD et dans l effacement d un contact, alors qu un contact
--   supprime doit juste ne plus etre lu, et qu un curseur qui ne pointe sur rien est inoffensif.
-- recus, invalides : ce que Meta a compte (`num_received`, `num_invalid_entries`), pas ce qu on a envoye. Mesure du
--   2026-12-01 : un 200 n implique pas que les lignes sont entrees, et le compte de l audience chez Meta est un plancher
--   d affichage (1000) qui ne dit RIEN de la correspondance reelle.
-- statut : `en_cours` tant qu il reste des contacts a pousser, `a_jour` quand le segment est epuise, `echec` quand Meta a
--   refuse definitivement. Le CHECK est sur une table NEUVE : aucun ancien code n y ecrit, il ne peut donc rien casser.
--
-- A appliquer AVANT le code (migration=avant) : le code neuf l ecrit, l ancien l ignore. Une table neuve ; sa cle
-- etrangere vers tenants prend un verrou SHARE ROW EXCLUSIVE sur une table lue par le chemin chaud, d ou le lock_timeout.
--
-- Retour arriere : `drop table audiences_pub`. Les audiences deja creees chez Meta RESTENT chez Meta (elles vivent dans le
-- compte publicitaire du client, pas ici) ; les supprimer est un geste a faire dans le Gestionnaire de publicites.
set local lock_timeout = '5s';

create table if not exists audiences_pub (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  audience_id    text not null constraint audiences_pub_audience_id_check check (audience_id ~ '^[0-9]{1,30}$'),
  compte_pub_id  text not null constraint audiences_pub_compte_check check (compte_pub_id ~ '^[0-9]{1,30}$'),
  nom            text not null constraint audiences_pub_nom_check check (char_length(nom) between 1 and 200),
  filtres        jsonb not null,
  statut         text not null default 'en_cours'
                   constraint audiences_pub_statut_check check (statut in ('en_cours', 'a_jour', 'echec')),
  curseur        uuid,
  pousses        integer not null default 0 constraint audiences_pub_pousses_check check (pousses >= 0),
  recus          integer not null default 0 constraint audiences_pub_recus_check check (recus >= 0),
  invalides      integer not null default 0 constraint audiences_pub_invalides_check check (invalides >= 0),
  erreur         text constraint audiences_pub_erreur_check check (char_length(erreur) <= 2000),
  cree_par       uuid references users(id) on delete set null,
  cree_le        timestamptz not null default now(),
  maj_le         timestamptz not null default now()
);

-- Une audience de Meta n est portee qu une fois par espace : la poussee d un meme segment reprend sa ligne.
create unique index if not exists audiences_pub_tenant_audience_idx on audiences_pub (tenant_id, audience_id);

-- L ecran liste les audiences d un espace, la plus recente d abord.
create index if not exists audiences_pub_tenant_cree_idx on audiences_pub (tenant_id, cree_le desc);

-- Le balayage du lot 2 ne lit que ce qui reste a pousser. Index PARTIEL : son predicat reprend MOT POUR MOT le `where`
-- de `aReprendre` (`statut = 'en_cours'`), et elargir l un sans l autre ne produirait qu un balayage, sans erreur.
create index if not exists audiences_pub_a_reprendre_idx on audiences_pub (maj_le) where statut = 'en_cours';
