-- 0349_email_gmail.sql : les boites Gmail de Tools > SMTP email, tache 1 du plan
-- docs/superpowers/plans/2026-12-06-gmail-smtp-email.md (conception docs/superpowers/specs/2026-12-06-gmail-smtp-email-design.md).
--
-- fournisseur : 'smtp' (toutes les boites existantes, par le defaut) ou 'gmail' (connectee par OAuth, envoi par l'API
--   Gmail). Une boite Gmail garde les colonnes NOT NULL d'une boite SMTP : host = gmail.googleapis.com, port 443,
--   secure, username et from_address = l'adresse du compte, password_enc = le jeton de rafraichissement CHIFFRE
--   (src/crypto/secretbox.ts, ENCRYPTION_KEY). Aucune contrainte relachee.
-- acces_retire_le : Google a refuse le jeton (invalid_grant, droit retire) ; une reconnexion l'efface.
--
-- migration=avant : getDecrypted (chemin chaud du bloc « Envoi de mail ») lira ces colonnes, donc elle part SEULE et
-- s'applique avant le code. L'ancien code ne les lit pas et survit. Les deux ajouts sont instantanes (defaut constant,
-- colonne nullable) ; le CHECK se verifie sur une petite table. Retour arriere d'image apres une boite Gmail : l'ancien
-- code la traite en SMTP vers gmail.googleapis.com:443, l'envoi echoue avec un message, sans fuite.
-- Aucune donnee d'un contact : la purge ne la nomme pas.
set local lock_timeout = '5s';

alter table email_accounts
  add column if not exists fournisseur text not null default 'smtp'
    constraint email_accounts_fournisseur_check check (fournisseur in ('smtp', 'gmail')),
  add column if not exists acces_retire_le timestamptz;
