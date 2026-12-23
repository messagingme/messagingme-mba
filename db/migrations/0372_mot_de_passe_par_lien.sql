-- 0372_mot_de_passe_par_lien.sql : le mot de passe d une identite, choisi par un lien d invitation copie (0301), ne prouve
-- pas la boite. Marque, il tombe des que la personne prouve son adresse par Google ; une reinitialisation leve la marque.
--
-- AVANT le code (migration=avant) : le code neuf ecrit et lit la colonne, l ancien l ignore. Un defaut constant ne
-- reecrit pas la table : verrou bref.
set local lock_timeout = '5s';
alter table identities add column if not exists mot_de_passe_par_lien boolean not null default false;

-- Reprise : les identites qui ont consomme un lien copie, et qu aucune reinitialisation n a suivie. Un lien copie annule
-- par un autre est aussi consomme : marquer trop ne coute qu un mot de passe, a une prochaine entree par Google.
update identities i set mot_de_passe_par_lien = true
 where i.password_hash is not null
   and exists (select 1 from auth_tokens a join users u on u.id = a.user_id
                where u.identity_id = i.id and a.purpose = 'invite' and a.partage and a.used_at is not null
                  and not exists (select 1 from auth_tokens r join users v on v.id = r.user_id
                                   where v.identity_id = i.id and r.purpose = 'reset' and r.used_at > a.used_at));
