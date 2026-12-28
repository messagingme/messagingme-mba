-- 0395 : une IA connectee (ChatGPT) s abonne aux messages recus (docs/superpowers/plans/2026-12-28-evenements-mcp.md).
--
-- L abonnement est une ligne d adresses_evenements : meme secret chiffre, meme journal, memes reessais, meme coupure quand un
-- admin revoque l application. Trois colonnes le distinguent, posees ensemble ou pas du tout (adresses_evenements_ia_chk) :
-- ia_evenement : l evenement auquel l IA s est abonnee (events/subscribe). Vide : une adresse ordinaire, celle d une application.
-- ia_arguments : son filtre, tel que l IA l a donne ({} : toutes les conversations).
-- expire_le : la fin de l abonnement. L IA le renouvelle avant ; passe cette date, plus rien ne part.
--
-- L id d un abonnement est DERIVE (compte, adresse, evenement, filtre) : la cle primaire porte donc l unicite.
--
-- A APPLIQUER AVANT LE CODE (migration=avant) : la distribution de chaque message recu nomme ces colonnes. L ancien code les
-- ignore. Trois ajouts nullables sans defaut sur une petite table (quelques adresses par espace) ; le CHECK se verifie sur des
-- lignes toutes vides. Au-dela de 5 s d attente d un verrou, la migration echoue et se rejoue.
-- RETOUR A UNE IMAGE D AVANT : elle prendrait ces lignes pour des adresses ordinaires. Les eteindre d abord :
--   update adresses_evenements set active = false where ia_evenement is not null.
set local lock_timeout = '5s';

alter table adresses_evenements add column if not exists ia_evenement text;
alter table adresses_evenements add column if not exists ia_arguments jsonb;
alter table adresses_evenements add column if not exists expire_le timestamptz;

alter table adresses_evenements drop constraint if exists adresses_evenements_ia_chk;
alter table adresses_evenements add constraint adresses_evenements_ia_chk check (
  (ia_evenement is null and ia_arguments is null and expire_le is null)
  or (ia_evenement is not null and length(ia_evenement) between 1 and 64 and ia_arguments is not null
      and jsonb_typeof(ia_arguments) = 'object' and expire_le is not null)
);
