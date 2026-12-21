-- Les nouvelles lignes portent la décision du suivi CSM au moment de l'écriture.
-- NULL garde les lignes antérieures sur la classification par texte.
alter table workflow_advance_failures
  add column motif text check (motif in ('refus_normal', 'panne_passagere', 'meta_normal', 'defaut'));
