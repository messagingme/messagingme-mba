-- 0397 : une campagne peut etre en pause parce que la formule du compte ne couvre plus son numero (numero_gele),
-- docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md, plan docs/superpowers/plans/2026-12-29-plusieurs-numeros-lot-1.md.
--
-- Le CHECK des motifs de pause porte EXACTEMENT ceux du code (MOTIFS_DE_PAUSE, src/campaign/pause.ts ;
-- tests/numero-suspendu.test.ts tient la parite sur la DERNIERE migration qui le pose) : le motif et son CHECK partent
-- donc dans le meme commit. Meme nom de contrainte, relu en base le 2026-12-29 avant d etre remplace.
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : sans ce motif, la mise en pause d une campagne sur un numero gele
-- echouerait en pleine campagne. L ancien code n ecrit que les sept motifs d avant. campaigns compte 1 497 lignes en
-- production (releve du 2026-12-29) : la contrainte se revalide en un passage immediat. Au-dela de 5 s d attente du
-- verrou, la migration echoue et se rejoue.
-- RETOUR A UNE IMAGE D AVANT : sans effet tant qu aucune campagne n est en pause pour ce motif. Sinon, les lever d abord
--   (update campaigns set status = 'running', pause_reason = null where pause_reason = 'numero_gele').
set local lock_timeout = '5s';

alter table campaigns drop constraint if exists campaigns_pause_reason_check;
alter table campaigns add constraint campaigns_pause_reason_check
  check (pause_reason in ('debit', 'qualite', 'hors_horaires', 'numero_delie', 'numero_suspendu', 'credit_whatsapp_epuise',
                          'ligne_credit_inactive', 'numero_gele'));
