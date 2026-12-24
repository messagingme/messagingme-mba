-- 0379 : le chat sur le site, lot 2 (plan docs/superpowers/plans/2026-12-23-live-chat-lot-2-discuter.md, tache 1).
--
-- widgets.ouvre : ce que la bulle ouvre, WhatsApp (toutes celles deja posees) ou le chat du site.
-- widgets.chat : le reglage du panneau (nom, accueil, phrases proposees, WhatsApp propose, lien de confidentialite). Vide : jamais
--   regle. Sa forme est tenue par le code, qui ramene a son defaut ce qu'il ne lit pas.
--
-- A APPLIQUER AVANT LE CODE QUI LES LIT (migration=avant), et avant qu'il n'arrive sur main : la liste des widgets d'un espace se
-- lit a chaque message texte recu. L'ancien code survit, il ne nomme pas ces colonnes : d'ou son depart avec le lot 1.
--
-- Une table de quelques lignes : defaut constant et CHECK, instantanes. RETOUR ARRIERE : aucun a faire.
set local lock_timeout = '5s';

alter table widgets add column if not exists ouvre text not null default 'whatsapp';
alter table widgets add column if not exists chat jsonb;

alter table widgets drop constraint if exists widgets_ouvre_chk;
alter table widgets add constraint widgets_ouvre_chk check (ouvre in ('whatsapp', 'site'));
