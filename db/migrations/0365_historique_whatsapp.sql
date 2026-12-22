-- 0365 : l'import de l'historique WhatsApp a la connexion en coexistence, lot 1 (spec
-- docs/superpowers/specs/2026-12-22-import-historique-whatsapp-design.md, plan
-- docs/superpowers/plans/2026-12-22-import-historique-whatsapp-lot-1.md, tache 1).
--
-- POURQUOI. Un client qui garde son application WhatsApp Business trouve une Inbox vide. Meta donne ses conversations des
-- 180 derniers jours, une seule fois, dans les 24 heures de la connexion.
--
-- whatsapp_historiques : UNE demande par numero, et son etat. Liee au NUMERO en cascade : deconnecte, sa demande et son
--   tampon partent avec lui.
-- whatsapp_historique_recus : le tampon des morceaux bruts, vide a la fin de l'ecriture (contenu personnel).
-- messages_repris : les messages d'avant la connexion, a part de conversation_messages. C'est ce qui les rend invisibles a
--   l'agent IA, a l'analyse, aux statistiques et a la fenetre de 24 heures, qui lisent tous conversation_messages.
-- contacts_nee_de_check recoit whatsapp_historique : la marque des fiches que l'import a creees.
--
-- A APPLIQUER AVANT LE UP (migration=avant), POUSSEE SEULE. L'ancien code y survit : il ne nomme aucune de ces tables, et
-- le CHECK relache accepte tout ce qu'il ecrit. Le nouveau code ne survit PAS sans elle : la connexion d'un numero et le
-- receveur des webhooks la nomment.
--
-- Les cles etrangeres et le CHECK prennent des verrous sur tenants, phone_numbers, conversations et contacts (chemin
-- chaud) : un lock_timeout de 5 s, en set local. Le CHECK est repose NOT VALID : relacher ne rend fausse aucune ligne.
--
-- RETOUR ARRIERE, une fois le code retire : drop des trois tables. Le CHECK peut rester relache.
set local lock_timeout = '5s';

create table if not exists whatsapp_historiques (
  phone_number_id    text primary key references phone_numbers(id) on delete cascade,
  tenant_id          uuid not null references tenants(id) on delete cascade,
  connecte_le        timestamptz not null default now(),
  etat               text not null default 'attente' constraint whatsapp_historiques_etat_check
                       check (etat in ('attente', 'demandee', 'ecriture', 'finie', 'refusee', 'expiree', 'echouee')),
  demandee_le        timestamptz,
  dernier_morceau_le timestamptz,
  progression        smallint constraint whatsapp_historiques_progression_check check (progression between 0 and 100),
  bail_jusqu_a       timestamptz,
  finie_le           timestamptz,
  code_erreur        text constraint whatsapp_historiques_code_erreur_check check (char_length(code_erreur) between 1 and 60),
  -- Des nombres seulement : conversations, messages, laisses de cote.
  bilan              jsonb
);

create index if not exists whatsapp_historiques_tenant_idx on whatsapp_historiques (tenant_id);

create table if not exists whatsapp_historique_recus (
  id              bigint generated always as identity primary key,
  phone_number_id text not null references whatsapp_historiques(phone_number_id) on delete cascade,
  champ           text not null constraint whatsapp_historique_recus_champ_check check (champ in ('history', 'smb_app_state_sync')),
  valeur          jsonb not null,
  recu_le         timestamptz not null default now()
);

create index if not exists whatsapp_historique_recus_numero_idx on whatsapp_historique_recus (phone_number_id, id);

create table if not exists messages_repris (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  direction       text not null constraint messages_repris_direction_check check (direction in ('in', 'out')),
  type            text not null,
  body            text not null,
  meta_message_id text not null,
  envoye_le       timestamptz not null,
  constraint messages_repris_unique unique (conversation_id, meta_message_id)
);

create index if not exists messages_repris_fil_idx on messages_repris (conversation_id, envoye_le);

alter table contacts drop constraint if exists contacts_nee_de_check;
alter table contacts add constraint contacts_nee_de_check
  check (nee_de in ('shopify', 'woocommerce', 'whatsapp_historique')) not valid;
