import { LIBELLES_AUTOMATIONS_WOO, type AutomationWoo } from '../../web/lib/partage/woocommerce-messages';

/**
 * LES NOMS D'UNE LIGNE WOOCOMMERCE (lot 2) : le nom de son scénario, et l'origine de ses événements, qui est à la fois la
 * clé de réservation, la clé d'idempotence de l'envoi et l'origine du parcours qui naît (`woocommerce:<adresse>:<automation>:<id>`).
 */

/** Le nom du scénario d'une ligne : le libellé français de l'automation. */
export const NOM_DU_SCENARIO_WOO: Readonly<Record<AutomationWoo, string>> = {
  commande_payee: LIBELLES_AUTOMATIONS_WOO.commande_payee[0],
  commande_expediee: LIBELLES_AUTOMATIONS_WOO.commande_expediee[0],
};

/** Le préfixe des origines d'une boutique, ou d'une de ses automations : ce que l'arrêt des parcours vise. */
export function prefixeWoo(adresse: string, automation?: AutomationWoo): string {
  return automation === undefined ? `woocommerce:${adresse}:` : `woocommerce:${adresse}:${automation}:`;
}

/** L'origine d'un événement : la commande WooCommerce, par son identifiant. */
export function origineWoo(adresse: string, automation: AutomationWoo, commandeId: number): string {
  return `${prefixeWoo(adresse, automation)}${commandeId}`;
}

/** Le nom d'une ligne de Campagnes : « WooCommerce · commande payée · #57 ». Son préfixe est reconnu comme une automation. */
export const PREFIXE_LIGNE_WOO = 'WooCommerce · ';
export const nomDansCampagnesWoo = (automation: AutomationWoo, numero: string): string =>
  `${PREFIXE_LIGNE_WOO}${LIBELLES_AUTOMATIONS_WOO[automation][0].toLowerCase()} · ${numero}`;
