-- 0362 : la correction du suivi apres seance (CSM virtuel, lot 6, livraison 6.2 ; plan
-- docs/superpowers/plans/2026-12-16-csm-lot6-2-correction.md).
--
-- Pour un constat a_corriger, une seance du CSM sans personne prepare la correction et la propose sur la page du oui.
-- Le constat finit corrige (correction_id : la mise en ligne proposee ; corrige_le) ou sans_correction (cause, liste
-- fermee). Pendant la seance il est en_correction, sous un jeton (jeton, en_correction_depuis) : une seule correction
-- en cours par espace (l'index unique partiel), une seance coupee par un deploiement se reprend une fois (tentatives),
-- et jamais apres la marque posee avant propose_go_live (proposition_le) : une correction par constat.
--
-- Les constats a_corriger deja ecrits passent sans_correction, cause anterieur : la 6.2 ne corrige que les constats
-- d'apres son deploiement. Reversible tant qu'aucune correction n'a ete reprise : update csm_suivis set etat =
-- 'a_corriger', cause = null where cause = 'anterieur'.
--
-- csm_suivis est petite (la 6.1 l'ecrit depuis le 2026-12-16) : ses CHECK et ses index se posent directement, dans la
-- transaction. La cle etrangere vers mises_en_ligne y prend un verrou bref, borne par le lock_timeout.
--
-- Des colonnes que l'ancien code n'ecrit ni ne lit : il survit a leur presence (la 6.1 n'insere que des etats sans
-- cause). Le nouveau ne survivrait pas a leur absence (le controle du worker lit correction_id). D'ou migration=avant.
set local lock_timeout = '5s';

alter table csm_suivis
  add column if not exists cause                 text,
  add column if not exists correction_id         uuid references mises_en_ligne(id) on delete set null,
  add column if not exists corrige_le            timestamptz,
  add column if not exists en_correction_depuis  timestamptz,
  add column if not exists jeton                 uuid,
  add column if not exists tentatives            smallint not null default 0,
  add column if not exists proposition_le        timestamptz;

update csm_suivis set etat = 'sans_correction', cause = 'anterieur' where etat = 'a_corriger';

-- La liste fermee des causes : celle de CAUSES_SANS_CORRECTION (src/csm/suivi/correction.ts), tenue par un test.
alter table csm_suivis drop constraint if exists csm_suivis_cause_check;
alter table csm_suivis add constraint csm_suivis_cause_check check (cause in (
  'budget_credit', 'budget_plafond', 'pas', 'sans_proposition', 'modele', 'duree', 'admin_perdu', 'offre', 'hors_portee',
  'interrompue', 'anterieur', 'deja_corrige'));

-- Une cause dit pourquoi il n'y a pas de correction : un constat sans correction en a une, aucun autre.
alter table csm_suivis drop constraint if exists csm_suivis_cause_etat_check;
alter table csm_suivis add constraint csm_suivis_cause_etat_check check ((etat = 'sans_correction') = (cause is not null));

-- Une correction en cours porte son jeton et son debut ; un constat corrige, sa date.
alter table csm_suivis drop constraint if exists csm_suivis_en_correction_check;
alter table csm_suivis add constraint csm_suivis_en_correction_check
  check (etat <> 'en_correction' or (jeton is not null and en_correction_depuis is not null));
alter table csm_suivis drop constraint if exists csm_suivis_corrige_check;
alter table csm_suivis add constraint csm_suivis_corrige_check check (etat <> 'corrige' or corrige_le is not null);

-- Une seule correction en cours par espace : la reclamation d'un second constat du meme espace bute dessus (23505).
create unique index if not exists csm_suivis_une_correction_par_espace on csm_suivis (tenant_id) where etat = 'en_correction';

-- Une mise en ligne qui est une correction : le controle de la 6.1 ne la suit pas, et l'effacement d'une mise en ligne
-- retrouve le constat qu'elle corrigeait (on delete set null).
create index if not exists csm_suivis_corrections on csm_suivis (correction_id) where correction_id is not null;
