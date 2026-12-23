-- migrate: no-transaction
-- 0376 : le chat sur le site, lot 1 (voir 0374). L'index de contacts.visiteur_id.
--
-- Deux roles : une seule fiche par visiteur dans un espace, et la recherche d'une fiche par l'adresse de son fil. Cette
-- recherche (matchWaIdPredicat, src/crm/contact-store.pg.ts) est un OU entre le numero, ses chiffres, le BSUID et cette
-- colonne : 🔴 sans index sur l'UNE des quatre, Postgres ne combine plus les trois autres et balaie contacts a chaque
-- message. Il doit donc etre VALIDE avant que le code qui nomme la colonne ne tourne.
--
-- PARTIEL, comme celui du BSUID (0001) : vide est l'etat de presque toutes les fiches.
--
-- HORS TRANSACTION (CONCURRENTLY), une seule instruction, idempotente. Un echec a mi-construction laisse un index INVALIDE, que
-- la migration rejouee SAUTERAIT :
--   select indisvalid from pg_index where indexrelid = 'contacts_tenant_visiteur_uidx'::regclass;
-- false : drop index concurrently contacts_tenant_visiteur_uidx, puis rejouer A LA MAIN l'instruction ci-dessous.
create unique index concurrently if not exists contacts_tenant_visiteur_uidx
  on contacts (tenant_id, visiteur_id) where visiteur_id is not null;
