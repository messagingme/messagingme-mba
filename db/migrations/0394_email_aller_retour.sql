-- 0394 : l e-mail aller-retour du Business (docs/superpowers/plans/2026-12-27-email-aller-retour.md, tache 1).
--
-- email_accounts.reponses_dans_inbox : l interrupteur « Recevoir les reponses dans l Inbox ». Faux sur toutes les boites en place :
--   la reponse d un client part toujours dans la boite de l entreprise.
-- conversations.email_a_traiter_le : le dernier e-mail recu qui attend quelqu un. Il range la conversation dans « A traiter » meme si
--   un scenario la tient ; une reponse de l equipe, « Traite » ou l archivage l efface.
-- conversations.email_dernier_le : l instant du dernier e-mail, pose avec last_message_at dans la meme instruction. Egal a
--   last_message_at, il dit que le dernier « message » est un e-mail : HubSpot lit alors le dernier message WhatsApp dans conversation_messages.
-- email_fils : un jeton par e-mail envoye, dans son adresse de reponse. Il designe l espace, la conversation et la boite.
--   dernier_recu_id, chaine : le Message-ID du dernier e-mail recu et sa chaine de references, pour repondre dans le meme fil.
-- conversation_emails : les e-mails d une conversation, A PART de conversation_messages. C est ce qui les rend invisibles a la fenetre
--   de 24 heures, a l agent IA, a l analyse, aux statistiques et a HubSpot, qui lisent tous conversation_messages (comme
--   messages_repris, 0365). body : le texte neuf ; texte_entier : le message complet, seulement quand on en a coupe une partie.
--   pieces : [{ nom, type, mime, media }] ou [{ nom, refus }], le fichier vit dans documents_contact.
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : l Inbox et l envoi d e-mail nomment ces colonnes. L ancien code les ignore.
-- Ajouts instantanes (defaut constant, colonne nullable). Les cles etrangeres verrouillent un instant : lock_timeout de 5 s.
-- RETOUR ARRIERE, une fois le code retire : drop des deux tables. Les trois colonnes peuvent rester.
set local lock_timeout = '5s';

alter table email_accounts add column if not exists reponses_dans_inbox boolean not null default false;
alter table conversations add column if not exists email_a_traiter_le timestamptz;
alter table conversations add column if not exists email_dernier_le timestamptz;

create table if not exists email_fils (
  jeton            text constraint email_fils_pk primary key,
  tenant_id        uuid not null constraint email_fils_tenant_fk references tenants(id) on delete cascade,
  conversation_id  uuid not null constraint email_fils_conversation_fk references conversations(id) on delete cascade,
  email_account_id uuid not null constraint email_fils_boite_fk references email_accounts(id) on delete cascade,
  sujet            text not null,
  dernier_recu_id  text,
  chaine           text,
  cree_le          timestamptz not null default now()
);
create index if not exists email_fils_conversation_idx on email_fils (conversation_id);
-- Les cles etrangeres en cascade : sans index, supprimer un espace ou une boite balaierait la table.
create index if not exists email_fils_tenant_idx on email_fils (tenant_id);
create index if not exists email_fils_boite_idx on email_fils (email_account_id);

create table if not exists conversation_emails (
  id                uuid primary key default gen_random_uuid(),
  conversation_id   uuid not null constraint conversation_emails_conversation_fk references conversations(id) on delete cascade,
  jeton             text not null constraint conversation_emails_fil_fk references email_fils(jeton) on delete cascade,
  direction         text not null constraint conversation_emails_direction_check check (direction in ('in', 'out')),
  sujet             text not null,
  body              text not null,
  texte_entier      text,
  expediteur        text,
  cle_recue         text,
  origine           text,
  sender_user_id    uuid constraint conversation_emails_auteur_fk references users(id) on delete set null,
  redaction_origine text,
  pieces            jsonb not null default '[]'::jsonb,
  created_at        timestamptz not null default now(),
  constraint conversation_emails_recu_unique unique (jeton, cle_recue)
);
create index if not exists conversation_emails_fil_idx on conversation_emails (conversation_id, created_at, id);
create index if not exists conversation_emails_auteur_idx on conversation_emails (sender_user_id) where sender_user_id is not null;
