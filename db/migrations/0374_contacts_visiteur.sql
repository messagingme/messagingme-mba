-- 0374 : le chat sur le site, lot 1 (conception docs/superpowers/specs/2026-12-23-live-chat-site-design.md, plan
-- docs/superpowers/plans/2026-12-23-live-chat-lot-1-canal.md, tache 1). Trois fichiers : 0374, 0375, 0376.
--
-- contacts.visiteur_id : l'identifiant d'un visiteur du site (site_ et 32 caracteres), troisieme adresse d'une fiche apres le
--   numero et le BSUID. Vide pour toute autre fiche : aucune ligne n'est reecrite.
-- contacts_identity_present accepte une fiche qui n'a que lui. Repose NOT VALID : relacher ne rend fausse aucune ligne, et la
--   validation parcourrait contacts sous un verrou exclusif.
--
-- A APPLIQUER AVANT LE CODE (migration=avant), POUSSEE SEULE. L'ancien code y survit, il ne nomme pas la colonne. Le nouveau ne
-- survit PAS sans elle : la regle qui relie un message a sa fiche et la purge RGPD la nomment.
--
-- contacts est sur le chemin de chaque message : un lock_timeout de 5 s. conversation_messages a son propre fichier (0375),
-- pour ne jamais tenir les deux verrous exclusifs a la fois.
--
-- RETOUR ARRIERE : aucun a faire, l'ancien code ignore la colonne. Reposer l'ancienne contrainte n'est possible que tant
-- qu'aucune fiche ne vit par son seul visiteur_id.
set local lock_timeout = '5s';

alter table contacts add column if not exists visiteur_id text;

alter table contacts drop constraint if exists contacts_identity_present;
alter table contacts add constraint contacts_identity_present
  check (phone_e164 is not null or bsuid is not null or visiteur_id is not null) not valid;
