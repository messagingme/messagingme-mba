-- 0364 : le PDF propre a un destinataire, donne par l'API publique (plan
-- docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md, lot A).
--
-- POURQUOI. Un modele a en-tete Document partait par POST /v1/sends avec le fichier du modele, le meme pour tous : un
-- client qui joint un bon de reservation par dossier n'avait aucun moyen de nous le donner. L'appel portera l'adresse
-- du PDF, recopie pendant l'appel (documents_contact, 0291) ; seul son code `doc_...` voyage ensuite, sur le
-- destinataire, jusqu'au worker qui envoie et jusqu'a un renvoi. Pas dans `variables` : une cle reservee dans un JSON
-- serait un invariant invisible.
--
-- A APPLIQUER AVANT LE UP (migration=avant), POUSSEE SEULE. L'ancien code y survit : il ignore la colonne, nulle
-- partout. Le nouveau code ne survit PAS sans elle : l'insertion des destinataires d'un envoi la nomme (chemin chaud).
--
-- campaign_recipients est ecrite a chaque envoi : un lock_timeout de 5 s, en set local. La colonne est nulle et sans
-- defaut, donc aucune reecriture de la table ; pas d'index (elle n'est lue qu'avec sa ligne).
--
-- RETOUR ARRIERE : `alter table campaign_recipients drop column document_code`, une fois le code qui la lit retire.
set local lock_timeout = '5s';

alter table campaign_recipients add column if not exists document_code text;
