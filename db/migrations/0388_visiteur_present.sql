-- 0388 : le Live Chat, lot 4 (docs/superpowers/plans/2026-12-25-live-chat-lot-4-equipe-en-direct.md).
--
-- conversations.visiteur_vu_le : quand le panneau de ce visiteur a relu son fil pour la derniere fois, ouvert ou ferme.
-- conversations.visiteur_page  : la page du site ou il est, sans ce qui suit le point d interrogation.
--   L'Inbox en dit « en ligne » ou « parti il y a 4 min ». Nulles pour WhatsApp et le RCS.
--
-- A APPLIQUER AVANT LE CODE (migration=avant). Seules les requetes qui portent sur le fil d'un VISITEUR les nomment : sans elles,
-- aucun chemin de WhatsApp ne tombe. Un lock_timeout de 5 s : la table est ecrite a chaque message.
set local lock_timeout = '5s';

alter table conversations
  add column if not exists visiteur_vu_le timestamptz,
  add column if not exists visiteur_page text;
