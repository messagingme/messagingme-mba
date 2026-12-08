-- 0354 : le journal d'audit ne se retouche plus, et celui d'un espace supprimé est archivé un an (lot J3 du plan
-- docs/superpowers/plans/2026-12-07-journal-audit-complet.md, décision de Julien du 2026-12-07).
--
-- 1. audit_log_archive : les lignes du journal d'un espace supprimé, plus la ligne « espace supprimé, par qui » que la
--    suppression y écrit (src/ops/suppression-espace.pg.ts). AUCUNE clé étrangère : l'espace n'existe plus. Purgée un an
--    après l'archivage (archive_le, PgAuditStore.purgerArchive, AUDIT_ARCHIVE_RETENTION_DAYS) ; l'IP et le navigateur y
--    sont vidés au même terme que dans le journal (effacerOrigine).
-- 2. Un déclencheur sur audit_log et sur l'archive :
--    - UPDATE : refusé, sauf pour vider l'IP et le navigateur, le reste de la ligne identique (effacerOrigine) ;
--    - DELETE : refusé, sauf sous le drapeau de transaction mba.purge_journal (posé par les purges de rétention, local
--      à leur transaction), ou, sur audit_log seulement, quand l'espace de la ligne n'existe plus (la cascade de
--      `delete from tenants`) : la ligne est alors copiée dans l'archive avant de partir.
--    ⚠️ C'est une garde contre une écriture du code, pas contre le propriétaire de la table : le rôle de l'application
--    possède audit_log et peut désactiver un déclencheur. TRUNCATE n'est pas gardé (aucun chemin du code ne l'emploie).
--
-- 🔴 POUSSÉE AVEC SON CODE ET DÉPLOYÉE EN migration=avant (appliquée avant le démarrage de l'API et des workers) : la purge
-- quotidienne et la suppression d'un espace du code neuf nomment audit_log_archive. Seule, elle rendait la CI rouge (le test
-- de rétention de l'ancien code supprime sans le drapeau). Aucune suppression d'espace entre le push et le déploiement. L'ancien code survit à cette migration : sa purge de rétention ne vise que des
-- lignes de plus de deux ans (il n'y en a pas, le journal date de 2026), son effacement de l'origine est la seule
-- modification permise, et la cascade d'une suppression d'espace archive d'elle-même.
set local lock_timeout = '5s';

create table if not exists audit_log_archive (
  id                uuid primary key,
  tenant_id         uuid not null,
  at                timestamptz not null,
  actor_user_id     uuid,
  actor_email       text,
  action            text not null,
  target_kind       text not null,
  target_id         text not null,
  detail            jsonb not null default '{}'::jsonb,
  ip                inet,
  agent_utilisateur text,
  canal             text,
  archive_le        timestamptz not null default now()
);

create index if not exists audit_log_archive_tenant_idx on audit_log_archive (tenant_id, at desc);
create index if not exists audit_log_archive_purge_idx on audit_log_archive (archive_le);

create or replace function journal_audit_garde() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    -- Dans l'archive, la date d'archivage décide de la purge : la repousser garderait la ligne au-delà de son an.
    -- Deux `if` imbriqués, pas un `and` : PL/pgSQL prépare l'expression entière, et `new.archive_le` n'existe pas sur
    -- audit_log (l'erreur 42703 tomberait sur chaque modification du journal).
    if tg_table_name = 'audit_log_archive' then
      if new.archive_le is distinct from old.archive_le then
        raise exception 'journal d''audit : la date d''archivage ne se modifie pas' using errcode = '42501';
      end if;
    end if;
    -- Seule modification permise : vider l'origine (IP et navigateur), le reste de la ligne identique.
    if new.ip is null and new.agent_utilisateur is null
       and (new.id, new.tenant_id, new.at, new.actor_user_id, new.actor_email, new.action, new.target_kind,
            new.target_id, new.detail, new.canal)
           is not distinct from
           (old.id, old.tenant_id, old.at, old.actor_user_id, old.actor_email, old.action, old.target_kind,
            old.target_id, old.detail, old.canal) then
      return new;
    end if;
    raise exception 'journal d''audit : une ligne ne se modifie pas (seules l''IP et le navigateur s''effacent)'
      using errcode = '42501';
  end if;

  -- DELETE : une purge de rétention, sous son drapeau de transaction.
  if current_setting('mba.purge_journal', true) = 'on' then
    return old;
  end if;

  -- DELETE en cascade d'un espace supprimé : la ligne part dans l'archive. Pendant la cascade, l'espace est déjà
  -- invisible ; hors cascade, il existe, et la suppression est refusée.
  if tg_table_name = 'audit_log' and not exists (select 1 from tenants where id = old.tenant_id) then
    insert into audit_log_archive (id, tenant_id, at, actor_user_id, actor_email, action, target_kind, target_id,
                                   detail, ip, agent_utilisateur, canal)
    values (old.id, old.tenant_id, old.at, old.actor_user_id, old.actor_email, old.action, old.target_kind,
            old.target_id, old.detail, old.ip, old.agent_utilisateur, old.canal)
    on conflict (id) do nothing;
    return old;
  end if;

  raise exception 'journal d''audit : une ligne ne se supprime pas hors de sa purge' using errcode = '42501';
end;
$$;

drop trigger if exists audit_log_garde on audit_log;
create trigger audit_log_garde before update or delete on audit_log
  for each row execute function journal_audit_garde();

drop trigger if exists audit_log_archive_garde on audit_log_archive;
create trigger audit_log_archive_garde before update or delete on audit_log_archive
  for each row execute function journal_audit_garde();
