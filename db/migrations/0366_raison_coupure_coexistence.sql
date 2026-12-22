-- 0366 : la raison d une coupure de la coexistence, telle que Meta la donne (webhook account_update,
-- disconnection_info.reason : PRIMARY_INACTIVITY, BUSINESS_DOWNGRADE...).
--
-- phone_numbers.coexistence_coupure_raison : ecrite avec coexistence_coupee_le, effacee avec elle. Nulle tant que la
--   coexistence tient, quand Meta ne dit rien, et pour une coupure d avant cette colonne : les textes restent neutres.
--
-- A appliquer AVANT le code : la coupure l ecrit et la lecture du numero de l espace (getPhoneNumber) la nomme ;
-- l ancien code l ignore et survit. Nullable et sans defaut : l ajout est instantane. phone_numbers est lue par le
-- chemin chaud : un lock_timeout de 5 s, en set local.
set local lock_timeout = '5s';

alter table phone_numbers add column if not exists coexistence_coupure_raison text;
