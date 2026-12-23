-- 0370 : l aide WhatsApp a la connexion du numero (plan valide par Julien le 2026-12-22).
--
-- aides_connexion : le numero WhatsApp qu un client laisse, s il le veut, avant d ouvrir la fenetre de Meta, pour etre
--   aide si ca bloque. Une ligne par espace, donc une aide par espace. wa_id : ses chiffres, effaces a 30 jours (la
--   ligne reste, elle dit que l espace a deja ete aide). langue : celle de la console, pour le message. laisse_le :
--   quand il l a laisse, c est la trace de son accord. etat : attente (rien n est encore parti), en_file (le message est
--   en file), envoyee, par_email (WhatsApp n a pas pu, l e-mail d aide est parti a la place), reliee (le numero s est
--   relie avant). motif : pourquoi l e-mail est parti a la place.
-- application_premiers_messages.origine accepte aide_connexion : le seul message que la filiere application ecrit en
--   premier, depuis le seul espace d aide.
--
-- A appliquer AVANT le code : une table que l ancien code ne lit pas et un CHECK elargi, l ancien code survit ; le code
-- neuf, lui, lit la table a chaque ouverture de la page de connexion. La cle etrangere prend un verrou sur tenants, que
-- lit le chemin chaud : un lock_timeout de 5 s, en set local.
set local lock_timeout = '5s';

create table if not exists aides_connexion (
  tenant_id  uuid primary key references tenants(id) on delete cascade,
  wa_id      text check (wa_id ~ '^[0-9]{8,15}$'),
  langue     text not null check (langue in ('fr', 'en', 'es', 'pt', 'de', 'it', 'tr')),
  laisse_le  timestamptz not null default now(),
  etat       text not null default 'attente' check (etat in ('attente', 'en_file', 'envoyee', 'par_email', 'reliee')),
  motif      text check (motif is null or char_length(motif) <= 40),
  traite_le  timestamptz
);

-- Le CHECK de l origine, cree en ligne par 0252 : retire par ce qu il contient, jamais par un nom devine.
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'application_premiers_messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%shopify_commande%'
  loop
    execute format('alter table application_premiers_messages drop constraint %I', c);
  end loop;
end
$$;

alter table application_premiers_messages
  add constraint application_premiers_messages_origine_check
  check (origine in ('shopify_commande', 'shopify_panier', 'mcp', 'api', 'reponse', 'aide_connexion'));
