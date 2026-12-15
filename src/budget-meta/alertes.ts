import { journaliser } from '../lib/journal';
import type { EmetteurEmails } from '../emails-produit/emission';

/**
 * LES E-MAILS DU BUDGET MENSUEL DES MESSAGES WHATSAPP (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 2), branchés sur la garde (toute réservation et tout refus du régime budget y passent) :
 *  - le seuil : une réservation fait passer le consommé du mois à 80 % du budget ;
 *  - le budget atteint : un message facturé est refusé.
 * Chacun une fois par mois ET par montant de budget (l'occasion), pour que relever le budget réarme les deux. Aucune ne
 * lève : une alerte qui tombe ne doit pas faire tomber l'envoi qu'elle accompagne.
 */
type Emettre = EmetteurEmails['emettre'];

/**
 * L'espacement, par espace et par processus, des tentatives de l'alerte « atteint » : la garde la lance à CHAQUE refus,
 * et chaque tentative coûte quelques requêtes (la réservation de l'occasion, les admins) pour un seul e-mail par mois.
 */
export const ESPACEMENT_ALERTE_ATTEINT_MS = 10 * 60_000;

export interface AlertesBudgetMeta {
  surSeuil(tenantId: string, mois: string, montantBudgetMicroEur: number): Promise<void>;
  surAtteint(tenantId: string, mois: string, montantBudgetMicroEur: number): Promise<void>;
}

export function creerAlertesBudgetMeta(d: { emettre: Emettre; now?: () => Date }): AlertesBudgetMeta {
  const derniereTentative = new Map<string, number>();
  const emettre = async (
    cle: 'budget_messages_seuil' | 'budget_messages_atteint', quoi: string, tenantId: string, mois: string, montant: number,
  ): Promise<void> => {
    try {
      await d.emettre({ cle, tenantId, occasion: `${quoi}:${mois}:${montant}`, a: 'admins', valeurs: { budget: String(montant) } });
    } catch (err) {
      journaliser('error', `alerte_${cle}_impossible`, { err, tenantId });
    }
  };
  return {
    surSeuil: (tenantId, mois, montant) => emettre('budget_messages_seuil', 'seuil', tenantId, mois, montant),
    async surAtteint(tenantId, mois, montant) {
      const maintenant = (d.now ? d.now() : new Date()).getTime();
      const avant = derniereTentative.get(tenantId);
      if (avant !== undefined && maintenant - avant < ESPACEMENT_ALERTE_ATTEINT_MS) return;
      derniereTentative.set(tenantId, maintenant);
      await emettre('budget_messages_atteint', 'atteint', tenantId, mois, montant);
    },
  };
}
