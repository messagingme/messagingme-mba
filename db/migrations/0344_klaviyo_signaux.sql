-- 0344_klaviyo_signaux.sql : l'integration Klaviyo, lot C (les signaux WhatsApp remontent dans Klaviyo), plan
-- docs/superpowers/plans/2026-12-04-klaviyo-lot-c-signaux.md. Le reglage de la remontee vit sur la ligne du branchement
-- (integration_klaviyo, 0342), comme celui de Batch sur la sienne (integration_batch, 0177).
--
-- signaux : l'interrupteur « Envoyer les evenements WhatsApp a Klaviyo », eteint par defaut.
-- signaux_resume : joindre le resume de la conversation (des propos du client), decoche par defaut, comme pour Batch.
-- signaux_refus et signaux_refus_le : Klaviyo a refuse un evenement en 401 (cle) ou en 403 (droits : la cle n'a pas
--   events:write). La remontee s'arrete jusqu'a une cle neuve ; les segments du lot B continuent. Poses ensemble, ou ni
--   l'un ni l'autre (integration_klaviyo_signaux_refus_ensemble) : une cause sans date s'afficherait au 1er janvier 1970.
-- signaux_envoyes, signaux_sans_profil et leurs dates : les comptes que la carte montre (evenements acceptes par Klaviyo ;
--   signaux d'une fiche sans profil Klaviyo connu, donc jamais pousses).
--
-- Des colonnes a defaut constant (aucune reecriture de la table), qu'aucun ancien code ne lit ni n'ecrit : l'ancien code
-- survit a cette migration. BLOQUANTE dans l'autre sens : le code du lot C (l'emetteur des signaux sur le chemin chaud, la
-- carte Klaviyo du lot B) nomme ces colonnes. Poussee SEULE (livraison C0), appliquee (migration=avant) avant que ce code
-- n'arrive sur main. La table est petite et froide ; le delai de verrou par principe.
set local lock_timeout = '5s';

alter table integration_klaviyo
  add column if not exists signaux boolean not null default false,
  add column if not exists signaux_resume boolean not null default false,
  add column if not exists signaux_refus text constraint integration_klaviyo_signaux_refus_check check (signaux_refus in ('cle', 'droits')),
  add column if not exists signaux_refus_le timestamptz,
  add column if not exists signaux_envoyes bigint not null default 0
    constraint integration_klaviyo_signaux_envoyes_check check (signaux_envoyes >= 0),
  add column if not exists signaux_envoyes_le timestamptz,
  add column if not exists signaux_sans_profil bigint not null default 0
    constraint integration_klaviyo_signaux_sans_profil_check check (signaux_sans_profil >= 0),
  add column if not exists signaux_sans_profil_le timestamptz;

alter table integration_klaviyo
  add constraint integration_klaviyo_signaux_refus_ensemble check ((signaux_refus is null) = (signaux_refus_le is null));
