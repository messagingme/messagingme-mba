/**
 * LE COMPTE, EN SQL (spec `docs/superpowers/specs/2026-12-29-plusieurs-numeros-design.md`). Un compte est un espace principal
 * et les espaces qu'on lui a ajoutés (`tenants.compte_id`), un par numéro ; un espace seul est un compte d'un numéro.
 *
 * 🔴 LES SEULS FRAGMENTS QUI DISENT LE COMPTE : toute lecture « du compte » les importe, pour qu'il n'y ait qu'une
 * définition, celle de la migration 0396 (la fonction `compte_de_l_espace`, l'index `tenants_compte_idx`).
 */

/** Le principal du compte d'un espace : lui-même s'il est seul, principal ou inconnu. `espace` : une expression SQL d'uuid. */
export const COMPTE_DE_SQL = (espace: string): string => `coalesce(compte_de_l_espace(${espace}), ${espace})`;

/** L'espace `t` (alias de `tenants`) est-il AJOUTÉ au principal ? `principal` : une expression SQL d'uuid. Servi par l'index. */
export const AJOUTE_AU_COMPTE_SQL = (t: string, principal: string): string => `${t}.compte_id = ${principal}`;
