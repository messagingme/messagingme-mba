-- 0340_mba_test_runs.sql : garder les essais de l'onglet « Tester » de l'agent de Meta (spec et plan du 2026-12-04,
-- docs/superpowers/specs/2026-12-04-historique-essais-agent-meta-design.md).
--
-- Julien, 2026-12-04 : l'onglet ne garde rien, revenir dessus le trouve vide. Regler un agent, c'est reposer la meme
-- question apres un changement de consigne et comparer : sans trace, on compare de memoire. Meme besoin, memes regles
-- que les essais de l'agent IA (0119) : les 20 derniers a l'ecran, 14 jours, purges par le balayage de retention.
--
-- Des essais, pas des conversations de clients : le bac a sable de Meta ne parle a personne. Ni contact ni wa_id,
-- seulement ce que l'administrateur a tape et ce que l'agent a repondu, d'ou une retention courte hors purge RGPD.
-- conversation_id : celui de Meta, qui regroupe les tours d'une meme conversation a l'ecran (nul s'il n'en rend pas).
-- raison_passage et raison_sans_reponse : handoff_reason et no_response_reason, que l'ecran rejoue comme deux notes.
--
-- Table neuve que l'ancien code ne lit pas : migration=avant, puisque le balayage de retention et l'ecriture la
-- nomment. La suppression d'un espace passe par la cascade. La cle etrangere prend un verrou SHARE ROW EXCLUSIVE sur
-- tenants : 5 s au plus.
set local lock_timeout = '5s';

create table if not exists mba_test_runs (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references tenants(id) on delete cascade,
  phone_number_id     text not null,
  conversation_id     text,
  message             text not null,
  reponse             text,
  raison_passage      text,
  raison_sans_reponse text,
  created_at          timestamptz not null default now()
);

-- L'ecran lit « les derniers essais de CE numero de CET espace » ; le balayage lit « les vieux » et balaie de toute facon.
create index if not exists mba_test_runs_numero_idx
  on mba_test_runs (tenant_id, phone_number_id, created_at desc);
