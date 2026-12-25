-- 0392 : la devise des abonnements d'un espace (plan docs/superpowers/plans/2026-12-25-prix-par-devise.md, lot 1).
--
-- POURQUOI. Nos prix s'affichent et se prelevent dans la monnaie du client (euro, dollar, livre sterling, real, livre
-- turque). Stripe refuse deux devises d'abonnement chez un meme client : l'espace en retient donc une.
--
-- NULL se lit « euro » (src/offres/devise.pg.ts). Aucun espace n'est rempli ici : les abonnes d'avant paient en euros.
--
-- A APPLIQUER AVANT LE CODE (migration=avant). L'ancien code y survit : il ignore la colonne.
-- tenants est lue a chaque requete (chemin chaud) : un lock_timeout de 5 s. La colonne est nulle et sans defaut (aucune
-- reecriture), et la table est petite : le CHECK s'y valide dans la meme transaction.
set local lock_timeout = '5s';

alter table tenants add column if not exists devise text;
alter table tenants drop constraint if exists tenants_devise_chk;
alter table tenants add constraint tenants_devise_chk check (devise in ('eur', 'usd', 'gbp', 'brl', 'try'));
