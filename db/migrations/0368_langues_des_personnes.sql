-- La console parle sept langues (web/lib/partage/langues.ts) : la langue d'une personne, celle de la demande qui cree son
-- espace, et celle dans laquelle un message recu lui est traduit acceptent les memes. `pt` est le portugais du Bresil.
-- A jouer AVANT le code qui les ecrit : l'ancien code n'ecrit que fr et en, il survit. Relachees seulement, donc aucune
-- ligne existante ne peut les refuser. emails_produit_textes reste en fr et en : /ops ne reecrit que ces deux textes.
-- Noms lus en base le 2026-12-22. lock_timeout : conversation_messages est sur le chemin de chaque message.
set local lock_timeout = '5s';

alter table identities drop constraint if exists identities_langue_check;
alter table identities add constraint identities_langue_check
  check (langue in ('fr', 'en', 'es', 'pt', 'de', 'it', 'tr'));

alter table inscriptions_attente drop constraint if exists inscriptions_attente_langue_check;
alter table inscriptions_attente add constraint inscriptions_attente_langue_check
  check (langue in ('fr', 'en', 'es', 'pt', 'de', 'it', 'tr'));

alter table conversation_messages drop constraint if exists conversation_messages_traduction_langue_check;
alter table conversation_messages add constraint conversation_messages_traduction_langue_check
  check (traduction_langue is null or traduction_langue in ('fr', 'en', 'es', 'pt', 'de', 'it', 'tr'));
