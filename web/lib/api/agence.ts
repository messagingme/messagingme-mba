'use client';

import { request } from '../http';

/** DEVENIR UNE AGENCE (0380) : la page `/agence`. Les montants sont en centimes, hors taxe, et viennent du serveur. */
export interface AbonnementAgence {
  statut: 'actif' | 'en_retard' | 'resilie';
  /** Les clients facturés : leur numéro est relié. */
  solo: number;
  pro: number;
  totalCentimes: number;
  periodeFin: string | null;
  finPrevueLe: string | null;
  /** Le jour où ses clients passeront en Free, tant qu'un impayé court. */
  coupureLe: string | null;
}
export interface VueAgence {
  enVente: boolean;
  prix: { agence: number; solo: number; pro: number };
  /** `parNous` : suspendue par nous, un paiement ne la rouvre pas. */
  agence: { nom: string; suspendue: boolean; parNous: boolean } | null;
  abonnement: AbonnementAgence | null;
  /** Pourquoi cet espace ne peut pas payer l'abonnement d'agence. */
  refus: { error: string; code?: string } | null;
}

export const lireAgence = (tenantId: string): Promise<VueAgence> => request<VueAgence>(`/tenants/${tenantId}/agence`);
export const payerAgence = (tenantId: string): Promise<{ url: string }> => request(`/tenants/${tenantId}/agence/paiement`, { method: 'POST', body: '{}' });
export const portailAgence = (tenantId: string): Promise<{ url: string }> => request(`/tenants/${tenantId}/agence/portail`, { method: 'POST', body: '{}' });
