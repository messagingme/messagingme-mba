-- L indonesien (id) et l arabe (ar) rejoignent les langues d une personne (web/lib/partage/langues.ts) : les quatre
-- contraintes qui portent la liste, celles de 0368 et celle de 0370, acceptent les memes neuf valeurs.
-- A jouer AVANT le code qui les ecrit : l ancien code n ecrit que les sept, il survit. Relachees seulement, donc aucune
-- ligne existante ne peut les refuser. lock_timeout : conversation_messages est sur le chemin de chaque message.
set local lock_timeout = '5s';

alter table identities drop constraint if exists identities_langue_check;
alter table identities add constraint identities_langue_check
  check (langue in ('fr', 'en', 'es', 'pt', 'de', 'it', 'tr', 'id', 'ar'));

alter table inscriptions_attente drop constraint if exists inscriptions_attente_langue_check;
alter table inscriptions_attente add constraint inscriptions_attente_langue_check
  check (langue in ('fr', 'en', 'es', 'pt', 'de', 'it', 'tr', 'id', 'ar'));

alter table aides_connexion drop constraint if exists aides_connexion_langue_check;
alter table aides_connexion add constraint aides_connexion_langue_check
  check (langue in ('fr', 'en', 'es', 'pt', 'de', 'it', 'tr', 'id', 'ar'));

alter table conversation_messages drop constraint if exists conversation_messages_traduction_langue_check;
alter table conversation_messages add constraint conversation_messages_traduction_langue_check
  check (traduction_langue is null or traduction_langue in ('fr', 'en', 'es', 'pt', 'de', 'it', 'tr', 'id', 'ar'));
