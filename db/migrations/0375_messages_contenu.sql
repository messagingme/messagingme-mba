-- 0375 : le chat sur le site, lot 1 (voir 0374).
--
-- conversation_messages.contenu : ce qu'un message envoye sur le site affiche de plus que son texte (boutons, liste, cartes,
--   fichier). body garde le texte, que lisent l'agent IA, l'Inbox et l'analyse. Vide pour WhatsApp et le RCS : c'est Meta ou
--   l'operateur qui affiche leurs messages.
--
-- A APPLIQUER AVANT LE CODE (migration=avant), POUSSEE SEULE : le chemin de chaque message nomme la colonne. L'ancien code y
-- survit, il ne la nomme pas. Un lock_timeout de 5 s : la table est ecrite a chaque message.
set local lock_timeout = '5s';

alter table conversation_messages add column if not exists contenu jsonb;
