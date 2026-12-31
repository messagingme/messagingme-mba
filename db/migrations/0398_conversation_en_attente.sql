-- 0398 : une conversation peut être « En attente » (plan docs/superpowers/plans/2026-12-31-team-performance-en-attente.md, lot A).
--
-- `conversations.en_attente_le` : un collaborateur a répondu et attend le client. La conversation sort de « À traiter »,
-- entre dans son propre dossier, et un vrai message du contact efface le statut dans l'écriture qui enregistre ce
-- message (`upsertConversationByWaId`), comme pour « Traité ».
--
-- Nullable SANS défaut : null = pas en attente, l'état de TOUTES les conversations existantes, donc aucune ne change de
-- dossier au déploiement et rien n'est réécrit. AUCUN index, comme `traitee_le` (0160) : le dossier est filtré par
-- espace, et un index partiel se pose avec la requête qui le demande.
--
-- 🔴 AVANT le code : l'écriture de chaque message reçu nommera cette colonne. L'ancien code ne la lit ni ne l'écrit.
-- Seule dans sa transaction : 0399 verrouille `conversation_evenements`, et un message entrant écrit l'une puis l'autre.
--
-- Retour arrière : le code d'avant ignore la colonne.

set local lock_timeout = '5s';

alter table conversations add column if not exists en_attente_le timestamptz;
