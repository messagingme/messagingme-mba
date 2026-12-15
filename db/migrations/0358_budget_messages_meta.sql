-- 0358 : le budget mensuel des messages WhatsApp, lot 1 (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
-- spec docs/superpowers/specs/2026-12-15-budget-messages-meta-design.md).
--
-- Un espace dont Meta facture les messages sur sa carte fixe un budget mensuel en euros HT : la garde de la fabrique
-- d'envoi reserve chaque message au prix de la grille de Meta, sans commission, sur un compteur du mois de Paris, et
-- refuse ce qui le depasserait. Le budget a ses PROPRES tables : une douzaine de requetes de la ligne de credit lisent
-- `credit_whatsapp_provisions` sans filtre de regime, et aucune ne doit changer.
--
-- Des tables neuves que rien ne lit avant le code du lot 2 : l'ancien code survit a leur presence, le nouveau ne
-- survivrait pas a leur absence (la garde les lit a chaque envoi d'un numero a carte). D'ou migration=avant, poussee
-- seule. Aucune table existante n'est modifiee ; les cles etrangeres vers `tenants` prennent un verrou bref sur elle,
-- borne par le lock_timeout.
set local lock_timeout = '5s';

-- Le budget d'un espace. Pas de budget, pas de ligne : le retirer supprime la ligne, et le comportement d'avant revient.
-- `mois` est le mois de Paris ('AAAA-MM') auquel `consomme_micro_eur` se rapporte : la premiere reservation d'un mois
-- nouveau remet le compteur a zero dans la meme instruction. `pose_le` date le debut du comptage du premier mois (la
-- regularisation du lot 6 ne regarde que les jours entierement posterieurs). Les e-mails du seuil et du budget atteint
-- ne se comptent pas ici : l'emetteur des e-mails reserve deja chaque occasion (une par mois).
create table if not exists budgets_messages_meta (
  tenant_id            uuid primary key references tenants(id) on delete cascade,
  montant_micro_eur    bigint not null check (montant_micro_eur > 0),
  pose_le              timestamptz not null default now(),
  mois                 text not null check (mois ~ '^[0-9]{4}-[0-9]{2}$'),
  consomme_micro_eur   bigint not null default 0,
  modifie_le           timestamptz not null default now(),
  modifie_par          text
);

-- Une reservation par message parti sur un numero a carte d'un espace qui a un budget. `mois` est celui du compteur
-- qu'elle a consomme : la rendre ou la corriger plus tard ne touche ce compteur que s'il est encore celui du budget.
-- Comme la marque de la ligne de credit, elle survit au numero : aucune cle etrangere vers phone_numbers.
create table if not exists budget_meta_reservations (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references tenants(id) on delete cascade,
  phone_number_id    text not null,
  wamid              text,
  pays               text check (pays is null or pays ~ '^[A-Z]{2}$'),
  categorie          text not null check (categorie in ('marketing', 'utility', 'authentication', 'authentication_international', 'service')),
  montant_micro_eur  bigint not null check (montant_micro_eur >= 0),
  mois               text not null check (mois ~ '^[0-9]{4}-[0-9]{2}$'),
  etat               text not null default 'reserve' check (etat in ('reserve', 'rendu', 'ajuste')),
  cree_le            timestamptz not null default now(),
  livre_le           timestamptz
);

-- Un accuse de Meta retrouve sa reservation par son wamid, dans l'espace du numero.
create unique index if not exists budget_meta_reservations_wamid_uidx
  on budget_meta_reservations (tenant_id, wamid) where wamid is not null;

-- La franchise de service de Meta se compte par numero et par mois : le predicat reprend mot pour mot le `where` de
-- `serviceDuMois` (un index partiel est un contrat avec une requete).
create index if not exists budget_meta_reservations_service_idx
  on budget_meta_reservations (phone_number_id, cree_le) where categorie = 'service' and etat <> 'rendu';

-- Les envois d'un espace par date (la regularisation du lot 6, les lectures du reglage).
create index if not exists budget_meta_reservations_cree_idx
  on budget_meta_reservations (tenant_id, cree_le);
