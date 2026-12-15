import type { DepsGardeCredit, GardeCreditWhatsapp } from '../src/credit-whatsapp/garde';
import type { DepsAjustementCredit } from '../src/credit-whatsapp/ajustement';

/**
 * Aucun espace n'a de budget mensuel des messages WhatsApp : le régime budget de la garde ne réserve rien. Les tests de la
 * garde qui ne parlent pas du budget prennent CE magasin, et le DISENT.
 */
export const sansBudgetMeta: DepsGardeCredit['budget'] = {
  lire: async () => null,
  reserver: async () => ({ ok: false, sansBudget: true }),
  rattacher: async () => undefined,
  rendre: async () => undefined,
  serviceDuMois: async () => 0,
};

/**
 * Aucun numéro sur la ligne de crédit : la garde du Crédit WhatsApp ne provisionne rien et laisse tout partir. Les tests
 * qui construisent la fabrique d'envoi sans parler du Crédit WhatsApp prennent CETTE garde, et le DISENT (comme
 * `jamaisDelie` ou `modelesIllimites`).
 */
export const sansLigneDeCredit: GardeCreditWhatsapp = {
  avant: async () => ({ provisionId: null }),
  apres: async () => undefined,
  surEchec: async () => undefined,
  refusAvantEffets: async () => null,
  refusPourMessage: async () => null,
  bloque: async () => false,
};

/** Aucun espace n'a de budget : l'ajustement à l'accusé ne lit aucune réservation hors de la ligne. */
export const sansBudgetAjustement: DepsAjustementCredit['budget'] = {
  espaceDuNumero: async () => null,
  reservationDuWamid: async () => null,
  rendreParWamid: async () => undefined,
  corrigerParWamid: async () => undefined,
  marquerLivre: async () => undefined,
};
