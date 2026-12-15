-- 0357 : les pages internes de /ops (plan docs/superpowers/plans/2026-12-15-villes-dans-ops.md) : la ville Scaleway et la
-- poste des e-mails, deux jouets de simulation en HTML.
--
-- Le depot est public : ces pages portent la facture, des couts, des noms de clients et le recit des incidents, elles ne
-- peuvent donc vivre ni dans le depot ni dans la console. Elles vivent ici, chargees par une session d'exploitation, et
-- l'API ne les rend qu'a une session d'exploitation (src/http/ops-pages.ts). La liste des cles permises est dans le code
-- (PAGES_OPS) ; la base ne borne que leur forme.
--
-- Une table neuve que rien ne lit avant le code du lot : l'ancien code survit a sa presence, le nouveau ne survivrait pas
-- a son absence. D'ou migration=avant. Aucune table existante n'est touchee.
create table if not exists ops_pages (
  cle         text primary key check (cle ~ '^[a-z0-9-]{1,40}$'),
  html        text not null check (octet_length(html) between 1 and 3000000),
  note        text not null check (char_length(note) between 1 and 500),
  modifie_par text not null check (char_length(modifie_par) between 1 and 320),
  modifie_le  timestamptz not null default now()
);
