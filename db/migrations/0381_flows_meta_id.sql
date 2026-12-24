-- 0381 : un formulaire ne sans WhatsApp (plan docs/superpowers/plans/2026-12-24-live-chat-sans-whatsapp.md, tache A1).
--
-- flows.meta_id : l'identifiant chez Meta d'un formulaire dont la cle est la notre (`site_` et 32 caracteres). Vide : il n'y est pas.
--   Tous les autres gardent l'identifiant de Meta en cle, et cette colonne vide. Rempli veut toujours dire publie chez Meta.
-- L'index : un bouton de modele et « Rafraichir » le designent par l'identifiant de Meta, et un formulaire de Meta n'en vaut qu'un ici.
--
-- A APPLIQUER AVANT LE CODE QUI LA LIT (migration=avant) : la liste des formulaires la nomme. L'ancien code survit, il ne la nomme pas.
--
-- Une table de quelques lignes : instantane. RETOUR ARRIERE : aucun a faire tant qu'aucun formulaire `site_` n'existe (le chat du site est
-- ferme) ; ensuite, l'image d'avant enverrait notre identifiant a Meta, qui refuserait ce formulaire-la et lui seul.
set local lock_timeout = '5s';

alter table flows add column if not exists meta_id text;
create unique index if not exists flows_meta_id_unique on flows (meta_id) where meta_id is not null;
