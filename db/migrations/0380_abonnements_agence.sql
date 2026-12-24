-- 0380 : l'abonnement d'une agence, qui l'ouvre, la suspend et la rouvre sans nous.
--
-- abonnements_agence : l'abonnement Stripe a part d'une agence (150 euros HT par mois, plus une ligne par client en Solo ou en
--   Pro dont le numero est relie), ecrit par le webhook signe et par la passe des quantites du worker. solo et pro sont les
--   quantites que Stripe a confirmees, jamais un compteur ; verifie_le, la derniere relecture chez Stripe. en_retard_le fait
--   courir les quatorze jours d'un impaye. Vivant tant que Stripe n'en a pas annonce la fin ; un seul par espace.
-- agences.suspendue_par : qui a suspendu, nous (/ops) ou le paiement. Un paiement ne rouvre jamais une agence que nous avons
--   suspendue. Nul (une suspension d'avant, ou de l'ancien code) se lit comme /ops.
--
-- A appliquer AVANT le code (migration=avant), qui nomme la table et la colonne. L'ancien code y survit : il ne les nomme pas.
-- La cle etrangere prend un verrou sur tenants, et agences est lue par offre_de_l_espace a chaque requete : un lock_timeout de
-- 5 s, en set local (au-dela, la migration echoue et se rejoue, tout est idempotent). agences est minuscule.
set local lock_timeout = '5s';

create table if not exists abonnements_agence (
  stripe_subscription_id text primary key,
  tenant_id              uuid not null references tenants (id) on delete cascade,
  livemode               boolean not null,
  statut                 text not null default 'actif',
  solo                   integer not null default 0,
  pro                    integer not null default 0,
  verifie_le             timestamptz,
  en_retard_le           timestamptz,
  periode_fin            timestamptz,
  fin_prevue_le          timestamptz,
  fini_le                timestamptz,
  fin_raison             text,
  cree_le                timestamptz not null default now(),
  maj_le                 timestamptz not null default now(),
  constraint abonnements_agence_id_chk check (stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  constraint abonnements_agence_statut_chk check (statut in ('actif', 'en_retard', 'resilie')),
  constraint abonnements_agence_quantites_chk check (solo >= 0 and pro >= 0),
  constraint abonnements_agence_retard_chk check (statut <> 'en_retard' or en_retard_le is not null),
  constraint abonnements_agence_fin_chk check (
    (fini_le is null and fin_raison is null)
    or (fini_le is not null and (fin_raison = 'resiliation' or (fin_raison = 'impaye' and en_retard_le is not null)))
  )
);

create unique index if not exists abonnements_agence_un_vivant_par_espace on abonnements_agence (tenant_id) where fini_le is null;
create index if not exists abonnements_agence_espace_idx on abonnements_agence (tenant_id);

alter table agences add column if not exists suspendue_par text;
alter table agences drop constraint if exists agences_suspendue_par_chk;
alter table agences add constraint agences_suspendue_par_chk check (suspendue_par in ('ops', 'paiement'));

-- L'inscription venue de la page des agences (`signup?offre=agence`) : après le clic, la personne arrive sur le paiement de
-- l'abonnement d'agence, comme `offre_pro` mène à celui du Pro.
alter table inscriptions_attente add column if not exists offre_agence boolean not null default false;
