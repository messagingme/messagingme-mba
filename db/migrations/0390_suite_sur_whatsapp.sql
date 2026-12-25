-- 0390 : le Live Chat, lot 5 (docs/superpowers/plans/2026-12-25-live-chat-lot-5-continuer-sur-whatsapp.md).
--
-- chat_site_suites : le code a usage unique qui fait continuer sur WhatsApp la conversation d un visiteur du site.
--   code            : huit caracteres au hasard, dans le message que le visiteur envoie ; unique dans l espace.
--   expire_le       : au dela, il ne vaut plus rien.
--   utilise_le      : depuis cet instant la conversation continue sur WhatsApp, et le site ne montre plus rien.
--   message_id      : le message WhatsApp qui l a utilise. Le meme, redelivre, retrouve ce qu il a fait ; un autre ne trouve rien.
--   run_id          : le parcours du site qui etait en cours, passe avec elle. Sans cle etrangere : un parcours purge n y change rien.
--   conversation_id : la conversation du visiteur, puis celle de WhatsApp. La ligne vit autant qu elle : la purge, la retention
--                     et l effacement d un contact l emportent avec elle.
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : une table neuve et vide, que l ancien code ignore. Les cles etrangeres
-- verrouillent tenants et conversations un instant : lock_timeout de 5 s.
set local lock_timeout = '5s';

create table if not exists chat_site_suites (
  tenant_id       uuid not null constraint chat_site_suites_tenant_fk references tenants(id) on delete cascade,
  visiteur_id     text not null,
  code            text not null,
  expire_le       timestamptz not null,
  utilise_le      timestamptz,
  message_id      text,
  run_id          uuid,
  conversation_id uuid not null constraint chat_site_suites_conversation_fk references conversations(id) on delete cascade,
  constraint chat_site_suites_pk primary key (tenant_id, visiteur_id),
  constraint chat_site_suites_code_uniq unique (tenant_id, code),
  constraint chat_site_suites_usage_chk check ((utilise_le is null) = (message_id is null))
);

create index if not exists chat_site_suites_conversation_idx on chat_site_suites (conversation_id);
