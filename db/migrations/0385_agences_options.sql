-- Les options d'une agence, au mois : le support prioritaire, et son nom sous le widget de ses clients
-- (`web/lib/partage/options-agence.ts`). Sur `agences`, celles qu'elle a prises ; sur `abonnements_agence`, celles que Stripe a
-- confirmées : arrêtée, une option déjà payée reste à elle jusqu'à la fin du mois.
-- AVANT le code, qui lit les deux colonnes. L'ancien code n'en écrit aucune : le défaut lui suffit.
set local lock_timeout = '5s';

alter table agences add column if not exists options text[] not null default '{}';
alter table abonnements_agence add column if not exists options text[] not null default '{}';
