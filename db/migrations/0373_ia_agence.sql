-- 0373 : le Credit IA d'une agence et de ses marchands, un seul pot.
--
-- POURQUOI. L'agence recharge SON Credit IA, et l'IA de ses marchands s'y debite. Pour chacun elle choisit : pas d'IA, un
-- budget (en euros, donne une fois, qu'elle rajoute a la main), ou illimite. Son credit vide arrete l'IA de tous.
--
-- tenants.ia_agence : ce choix (nul = jamais fait, lu comme aucune). ia_agence_donne_micro_eur et ia_agence_reste_micro_eur :
--   le budget donne, et ce qu'il en reste (il peut finir un peu sous zero : un tour parti se paie, comme pour un prepaye).
-- agent_credit_mouvements.payeur_tenant_id : l'espace dont le solde a paye, quand ce n'est pas celui de la ligne.
-- payeur_ia(espace) : qui paie, l'espace de l'agence pour un marchand, l'espace lui-meme sinon.
-- consommation_ia_du_mois : compte aussi les debits illimites payes POUR un autre (l'agence en Entreprise).
-- acces_credit_ia : un marchand suit le reglage de son agence, puis l'acces de l'agence elle-meme. Le reste est celui de la
--   0268, mot pour mot : la reponse ne change pour aucun espace sans agence.
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : il ecrit ces colonnes. L'ancien code y survit : colonnes nulles ou d'un defaut
-- constant, et un marchand reste a 'epuise', ce qu'il rendait deja (solde a zero).
--
-- Les deux tables sont ecrites ou lues en continu, et petites : un lock_timeout de 5 s, et les deux verrous d'emblee, dans
-- l'ordre ou un debit les prend : son instruction ouvre d'abord le journal, puis lit l'offre dans tenants par une fonction.
set local lock_timeout = '5s';
lock table agent_credit_mouvements, tenants in access exclusive mode;

alter table tenants add column if not exists ia_agence text;
alter table tenants add column if not exists ia_agence_donne_micro_eur bigint not null default 0;
alter table tenants add column if not exists ia_agence_reste_micro_eur bigint not null default 0;
alter table tenants drop constraint if exists tenants_ia_agence_chk;
alter table tenants add constraint tenants_ia_agence_chk check (
  ia_agence is null or (agence_id is not null and ia_agence in ('aucune', 'budget', 'illimite'))
);

alter table agent_credit_mouvements add column if not exists payeur_tenant_id uuid
  constraint agent_credit_mouvements_payeur_fk references tenants(id) on delete set null;
create index if not exists agent_credit_mouvements_payeur_idx
  on agent_credit_mouvements (payeur_tenant_id, at desc) where payeur_tenant_id is not null;

create or replace function payeur_ia(espace uuid) returns uuid
language sql stable as $$
  select coalesce((select g.tenant_id from tenants t join agences g on g.id = t.agence_id where t.id = espace), espace)
$$;

create or replace function consommation_ia_du_mois(espace uuid) returns bigint
language sql stable as $$
  select (
    coalesce((select -sum(m.delta_micro_eur) from agent_credit_mouvements m
               where m.tenant_id = espace and m.payeur_tenant_id is null and m.illimite
                 and m.at >= (date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris')), 0)
    + coalesce((select -sum(m.delta_micro_eur) from agent_credit_mouvements m
               where m.payeur_tenant_id = espace and m.illimite
                 and m.at >= (date_trunc('month', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris')), 0)
  )::bigint
$$;

create or replace function acces_credit_ia(espace uuid, plafond_defaut_micro_eur bigint) returns text
language sql stable as $$
  select case
    -- Un marchand : son agence a jour, son reglage ouvert, puis l'acces de l'agence (qui n'est jamais un marchand).
    when payeur_ia(espace) <> espace then
      case when (select g.suspendue_le is null
                    and (t.ia_agence = 'illimite' or (t.ia_agence = 'budget' and t.ia_agence_reste_micro_eur > 0))
                   from tenants t join agences g on g.id = t.agence_id where t.id = espace)
                and acces_credit_ia(payeur_ia(espace), plafond_defaut_micro_eur) = 'ok'
           then 'ok' else 'epuise' end
    when offre_de_l_espace(espace) = 'entreprise' then
      case when consommation_ia_du_mois(espace)
                < coalesce((select t.entreprise_plafond_ia_micro_eur from tenants t where t.id = espace), plafond_defaut_micro_eur)
           then 'ok' else 'plafond' end
    when coalesce((select c.solde_micro_eur from agent_credits c where c.tenant_id = espace), 0) > 0 then 'ok'
    else 'epuise'
  end
$$;
