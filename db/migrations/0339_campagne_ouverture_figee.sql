-- 0339_campagne_ouverture_figee.sql : la campagne de scenario figee sur son modele d ouverture (CSM virtuel, B10,
-- livraison 9d, decision de Julien du 2026-12-03 ; plan docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md).
--
-- campaigns.ouverture_figee : l ouverture du scenario d une campagne de scenario, posee a sa creation sur le graphe que la
-- preparation a juge (`ouvertureFigee`, src/workflow/ouverture-api.ts), en jsonb { ouverture, modele, langue } : par quoi
-- il ouvre (whatsapp_template, rcs) et le modele qui recoit les variables de la campagne. Le moteur la compare, au depart
-- de chaque contact, a l ouverture du graphe publie qui va jouer : differente, ce contact ne recoit rien et son envoi est
-- refuse avec la raison. null = une campagne de modele, une campagne de bloc, ou une campagne de scenario creee avant
-- cette colonne, qui part comme avant. Une colonne a part plutot que template_name et template_language : une vingtaine de
-- lectures (le moteur, les statistiques, le chiffre d affaires attribue, les erreurs, l historique d un contact, le suivi
-- d un envoi de l API, l ecran) y lisent  campagne de modele  quand ils sont remplis : une campagne de scenario y
-- compterait ses envois deux fois, et son scenario supprime, le moteur enverrait le modele seul.
--
-- A appliquer AVANT le code, et poussee SEULE : le code neuf la nomme sur le chemin chaud (la creation de chaque campagne,
-- `insertCampaignRow`, et la lecture de chaque run, `getCampaign`) ; deploye avant elle, il tomberait en 42703 a chaque
-- campagne. L ancien code y survit : il ne la nomme pas.
--
-- Nullable, sans defaut : metadonnee seule, sans reecrire la table. Table chaude : au-dela de 5 s d attente d un verrou,
-- la migration echoue et se rejoue (idempotente).
set local lock_timeout = '5s';

alter table campaigns add column if not exists ouverture_figee jsonb;
