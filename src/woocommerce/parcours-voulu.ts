import { estAutomationWoo, type AutomationWoo } from '../../web/lib/partage/woocommerce-messages';

/**
 * « LE PARCOURS EST-IL ENCORE VOULU ? » POUR UN PARCOURS WOOCOMMERCE (lot 2, tâche 5), lue par l'exécuteur à chaque reprise
 * et à chaque réponse : faux, le parcours se clôt sans rien envoyer. Plus voulu : la boutique absente, débranchée ou
 * rebranchée sur une autre adresse ; la ligne de l'automation éteinte ou absente.
 *
 * 🔴 L'ORIGINE PORTE UNE ADRESSE, DONC DES « : » (`woocommerce:https://b.fr:commande_payee:57`) : elle se lit par son motif
 * entier, jamais par un découpage aux deux-points. Une origine illisible reste voulue sans rien lire, comme chez Shopify.
 */

export interface LecturesParcoursWoo {
  etatPourParcours(tenantId: string, automation: AutomationWoo): Promise<{ adresse: string | null; branchee: boolean; ligneActive: boolean }>;
}

const MOTIF = /^woocommerce:(https:\/\/[^\s]+):([a-z_]+):(\d+)$/;

export async function parcoursWooEncoreVoulu(store: LecturesParcoursWoo, tenantId: string, origine: string): Promise<boolean> {
  const m = MOTIF.exec(origine);
  if (m === null || !estAutomationWoo(m[2])) return true;
  const etat = await store.etatPourParcours(tenantId, m[2]);
  return etat.branchee && etat.adresse === m[1] && etat.ligneActive;
}
