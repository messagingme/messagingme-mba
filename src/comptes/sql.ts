import { DROITS, ORDRE_DES_OFFRES } from '../offres/offres';

/**
 * LE COMPTE, EN SQL (spec `docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md`). Un compte est un espace principal
 * et les espaces qu'on lui a ajoutés (`tenants.compte_id`), un par numéro ; un espace seul est un compte d'un numéro.
 *
 * 🔴 LES SEULS FRAGMENTS QUI DISENT LE COMPTE : toute lecture « du compte » les importe, pour qu'il n'y ait qu'une
 * définition, celle de la migration 0396 (la fonction `compte_de_l_espace`, l'index `tenants_compte_idx`).
 */

/** Le principal du compte d'un espace : lui-même s'il est seul, principal ou inconnu. `espace` : une expression SQL d'uuid. */
export const COMPTE_DE_SQL = (espace: string): string => `coalesce(compte_de_l_espace(${espace}), ${espace})`;

/** L'espace `t` (alias de `tenants`) fait-il partie d'un compte à plusieurs numéros : ajouté, ou premier numéro d'un autre ? */
export const DANS_UN_COMPTE_SQL = (t: string): string =>
  `(${t}.compte_id is not null or exists (select 1 from tenants cv where cv.compte_id = ${t}.id))`;

/** L'espace `t` (alias de `tenants`) est-il AJOUTÉ au principal ? `principal` : une expression SQL d'uuid. Servi par l'index. */
export const AJOUTE_AU_COMPTE_SQL = (t: string, principal: string): string => `${t}.compte_id = ${principal}`;

/**
 * L'accès `u` (alias de `users`) est-il TENU PAR UN COMPTE ? `membre_du_compte` dit d'où vient l'accès ; il ne lie que tant que
 * son espace est ajouté à un compte. Détaché (ou son principal supprimé), l'espace redevient seul : ces accès y restent,
 * désactivés, et son administrateur en dispose comme des autres. Rattaché de nouveau, le compte les reprend.
 */
export const TENU_PAR_LE_COMPTE_SQL = (u: string): string =>
  `(${u}.membre_du_compte and exists (select 1 from tenants ct where ct.id = ${u}.tenant_id and ct.compte_id is not null))`;

/**
 * L'ordre des espaces ajoutés d'un compte : celui de leur ajout, puis de leur identifiant. Un ajout sans date (aucun magasin
 * n'en écrit) passe avant les autres, pour que l'ordre reste total. `v` est un alias de `tenants`. Le seul texte : le rang
 * (`PgComptesStore.rang`) et les espaces servis le lisent, un écart gèlerait un numéro que les comptages tiennent pour servi.
 */
export const ORDRE_D_AJOUT_SQL = (v: string): string => `coalesce(${v}.compte_ajoute_le, '-infinity'), ${v}.id`;

/**
 * Le rang d'un espace dans son compte : 0 pour un principal ou un espace seul ; pour un espace ajouté, sa place parmi ceux
 * du même principal dans l'ordre d'`ORDRE_D_AJOUT_SQL`, à partir de 1. `e` est un alias de `tenants`. C'est lui que le gel
 * compare à la limite de numéros (`creerGelNumeros`), et lui qui range les personnes d'un compte (`PERSONNES_COMPTEES_SQL`).
 */
export const RANG_DANS_LE_COMPTE_SQL = (e: string): string => `(case when ${e}.compte_id is null then 0 else
    (select count(*) from tenants w where ${AJOUTE_AU_COMPTE_SQL('w', `${e}.compte_id`)} and (${ORDRE_D_AJOUT_SQL('w')}) <= (${ORDRE_D_AJOUT_SQL(e)})) end)`;

/**
 * La limite de numéros d'une offre, en SQL, DÉRIVÉE de la grille (`DROITS`) : la même que lit le gel en TypeScript
 * (`creerGelNumeros`, `src/comptes/gel.ts`). `null` = aucun numéro n'est gelé : en Business et en Entreprise, où la limite
 * ne bloque que les ajouts, et pour une offre que la grille ne connaît pas. `offre` : une expression SQL de texte.
 */
export const NUMEROS_DE_L_OFFRE_SQL = (offre: string): string => {
  const branches = ORDRE_DES_OFFRES
    .filter((o) => o !== 'business' && o !== 'entreprise' && DROITS[o].limites.numeros !== null)
    .map((o) => `when '${o}' then ${DROITS[o].limites.numeros}`);
  return `(case ${offre} ${branches.join(' ')} else null end)`;
};

/**
 * 🔴 LES NUMÉROS SERVIS DU COMPTE D'UN ESPACE (lot 2) : son principal, puis ses espaces ajoutés dans l'ordre de leur ajout,
 * tant que la formule du compte les couvre. Les autres sont gelés (`src/comptes/gel.ts`), et un numéro gelé sort de tous
 * les comptages. `espace` : une expression SQL d'uuid.
 *
 * 🔴 UN TABLEAU D'UUID, À LIRE PAR `tenant_id = any(...)`, JAMAIS PAR `in (select ...)`. Mesuré en production le
 * 2026-12-30 sur le comptage des contacts du plus gros espace : derrière un `in`, le planificateur joint par hachage et
 * balaie TOUTE la table (34 ms, et la durée suit la taille de la table) ; derrière `= any(array(...))`, le tableau se
 * calcule une fois et l'index de l'espace sert, comme pour `tenant_id = $1` (le même plan, un quart de milliseconde de plus).
 *
 * Pour un espace seul, c'est lui-même, au prix d'une lecture de sa ligne et d'un passage à vide dans l'index partiel
 * `tenants_compte_idx` : l'offre du principal n'est lue (une fois, sous-select scalaire) que s'il a des espaces ajoutés.
 */
export const ESPACES_SERVIS_SQL = (espace: string): string => `array(
    with cpt as (select ${COMPTE_DE_SQL(espace)} as principal)
    select cpt.principal as id from cpt
    union all
    select r.id
      from (select v.id, row_number() over (order by ${ORDRE_D_AJOUT_SQL('v')}) as rang
              from tenants v, cpt where ${AJOUTE_AU_COMPTE_SQL('v', 'cpt.principal')}) r
     where coalesce(r.rang < (select ${NUMEROS_DE_L_OFFRE_SQL('offre_de_l_espace(cpt.principal)')} from cpt), true))`;

/**
 * 🔴 CE QUE COMPTE UN ESPACE (lot 2) : les numéros servis de son compte, et lui-même s'il est gelé. La population de TOUT
 * comptage d'une limite de la formule (`tests/comptes-limites-inventaire.test.ts`). Un numéro gelé ne prend donc la place
 * d'aucun numéro servi, et ne crée rien tant qu'il dépasse avec eux. Un tableau d'uuid, derrière `= any(...)` (l'espace
 * y figure deux fois quand il est servi, sans effet sur un prédicat).
 */
export const ESPACES_COMPTES_SQL = (espace: string): string => `(${ESPACES_SERVIS_SQL(espace)} || ${espace})`;

/** Tous les espaces du compte d'un espace, gelés compris, en tableau d'uuid : pour ce qui touche le compte entier (un geste d'exploitation). */
export const ESPACES_DU_COMPTE_SQL = (espace: string): string => `array(
    select ${COMPTE_DE_SQL(espace)}
    union
    select v.id from tenants v where ${AJOUTE_AU_COMPTE_SQL('v', COMPTE_DE_SQL(espace))})`;
