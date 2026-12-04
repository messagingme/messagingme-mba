-- 0341 : un systeme connecte (connecteur HTTP) se connecte aussi par un client et son secret (OAuth,
-- grant_type=client_credentials : Salesforce, Zoho CRM, Sellsy), le mode oauth_client (plan
-- docs/superpowers/plans/2026-12-04-connecteur-oauth-client.md). Sa configuration vit dans auth_oauth comme celle du mode
-- par mot de passe (adresse du jeton, client_id, scope), sans identifiant ; le secret du client est dans auth_secret_enc,
-- chiffre comme les autres.
--
-- Les deux CHECK sont recrees sous les memes noms (agent_tool_sources_auth_kind_check, recree par 0325 ;
-- agent_tool_sources_auth_chk, recree par 0331), sur-ensembles des anciens : toutes les lignes y entrent. Retires SANS
-- if exists : un nom faux fait echouer la migration au lieu de laisser l ancien en place.
--
-- A appliquer AVANT le code (migration=avant) : le code neuf peut ecrire le mode neuf. L ancien code y survit : il ne
-- l ecrit ni ne le lit jamais. Table petite (quelques lignes par espace) ; au-dela de 5 s d attente du verrou, la
-- migration echoue et se rejoue (transaction).
--
-- Retour arriere : recreer les anciennes contraintes echoue tant qu un systeme oauth_client existe ; le supprimer d abord
-- (select id from agent_tool_sources where auth_kind = 'oauth_client').
set local lock_timeout = '5s';

alter table agent_tool_sources drop constraint agent_tool_sources_auth_kind_check;
alter table agent_tool_sources add constraint agent_tool_sources_auth_kind_check
  check (auth_kind in ('none', 'bearer', 'header', 'oauth_password', 'oauth_client'));

alter table agent_tool_sources drop constraint agent_tool_sources_auth_chk;
alter table agent_tool_sources add constraint agent_tool_sources_auth_chk
  check ((auth_kind = 'none' and auth_secret_enc is null)
      or (auth_kind = 'bearer' and (auth_secret_enc is not null or status <> 'active'))
      or (auth_kind = 'header' and auth_header_name is not null and (auth_secret_enc is not null or status <> 'active'))
      or (auth_kind in ('oauth_password', 'oauth_client') and auth_oauth is not null
          and (auth_secret_enc is not null or status <> 'active')));
