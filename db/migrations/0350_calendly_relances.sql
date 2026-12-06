-- 0350_calendly_relances.sql : la relance des invites qui n'ont pas reserve (pilote Calendly du CSM, lot A ; plan
-- docs/superpowers/plans/2026-12-06-relance-calendly-sans-rdv.md, spec du meme jour).
--
-- calendly_relances : UNE ligne par invitation decidee, pour une automation `calendly_sans_rdv`. L'invitation est l'envoi
--   d'un bloc designe d'un scenario (sa mesure `sent` dans workflow_node_events, dont invitation_id est l'identifiant ;
--   pas de cle etrangere : cette table s'anonymise sans supprimer, et une relance doit survivre a sa mesure). La ligne
--   dit ce que le balayage a decide et pourquoi (motif), visible par Claude (get_calendly_state) et bientot la console :
--     publiee    : la relance est partie dans la file des automations, son issue n'est pas encore connue ;
--     relancee   : le scenario de relance a demarre ;
--     non_partie : le lanceur commun ne l'a pas demarre (anti-rebond, condition, plafond, fil tenu) ;
--     ignoree    : une regle l'a ecartee (fiche inconnue, contact bloque, desabonne, a reserve, RDV en cours, deja
--                  relance par cette automation sans RDV depuis) ;
--     suspendue  : l'etat de l'agenda n'etait pas fiable (motif : la cause) ; reevaluee a chaque passe ;
--     abandonnee : toujours suspendue au-dela de sa borne (son delai, entre une heure et 24 h apres l'echeance).
--   Un etat final ne bouge plus (gardes dans src/calendly/relances.pg.ts). La cle primaire est le claim : deux passes
--   simultanees ne publient qu'une fois, et la relance s'enfile dans la transaction de sa decision.
-- Aucun numero ni nom : la fiche (contact_id) suffit, le numero se relit sur la mesure de l'invitation.
--
-- BLOQUANTE : purgeMany (qui anonymise sans supprimer, la cascade ne joue donc pas) nommera calendly_relances ; absente,
-- toute purge echouerait en 42P01. A appliquer SEULE, avant le code (migration=avant) : l'ancien code ne lit ni n'ecrit
-- cette table. Les cles etrangeres prennent un verrou SHARE ROW EXCLUSIVE sur tenants, automations et contacts, lues et
-- ecrites par le chemin chaud : un lock_timeout de 5 s, en set local.
set local lock_timeout = '5s';

create table if not exists calendly_relances (
  automation_id uuid not null references automations(id) on delete cascade,
  invitation_id uuid not null,
  tenant_id uuid not null references tenants(id) on delete cascade,
  contact_id uuid references contacts(id) on delete cascade,
  invitation_le timestamptz not null,
  echeance_le timestamptz not null,
  etat text not null constraint calendly_relances_etat_check
    check (etat in ('publiee', 'relancee', 'non_partie', 'ignoree', 'suspendue', 'abandonnee')),
  motif text constraint calendly_relances_motif_check check (char_length(motif) between 1 and 40),
  tentatives integer not null default 1 constraint calendly_relances_tentatives_check check (tentatives >= 1),
  decide_le timestamptz not null default now(),
  primary key (automation_id, invitation_id)
);

-- Le balayage relit les suspendues de chaque automation, a chaque passe : index partiel, vide dans l'etat normal.
create index if not exists calendly_relances_suspendues_idx on calendly_relances (automation_id) where etat = 'suspendue';
-- Par fiche SEULE en tete : la cascade d'une fiche supprimee (un espace supprime en supprime des milliers), la purge, et
-- « deja relance par cette automation ».
create index if not exists calendly_relances_fiche_idx on calendly_relances (contact_id);
-- Le resume de get_calendly_state : les decisions de l'espace sur sept jours.
create index if not exists calendly_relances_espace_idx on calendly_relances (tenant_id, decide_le);
