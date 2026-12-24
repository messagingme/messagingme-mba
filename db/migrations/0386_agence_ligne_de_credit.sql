-- La ligne de crédit qu'une agence paie pour un client, au mois : les messages du client passent par elle, sans carte chez Meta.
-- tenants.agence_ligne_jusqu_au : `infinity`, elle la paie ; une date, elle l'a arrêtée et le mois payé court jusque-là ; nul, jamais
--   prise, ou finie. Un seul champ : « le client a-t-il la ligne ? » se lit `> now()`.
-- abonnements_agence.lignes : combien Stripe en a confirmé, comme solo et pro.
-- AVANT le code, qui lit les deux colonnes. L'ancien code n'en écrit aucune : le défaut lui suffit. Deux colonnes sans défaut volatil,
-- donc sans réécriture ; tenants est lue à chaque requête, d'où le lock_timeout.
set local lock_timeout = '5s';

alter table tenants add column if not exists agence_ligne_jusqu_au timestamptz;
alter table abonnements_agence add column if not exists lignes integer not null default 0;
