'use client';

import { request } from '../http';

/** DEVENIR UNE AGENCE (0380) : la page `/agence`. Les montants sont en centimes, hors taxe, et viennent du serveur. */
export interface AbonnementAgence {
  statut: 'actif' | 'en_retard' | 'resilie';
  /** Les clients facturés, leur numéro relié : la formule du premier, au prix normal, puis les suivants, au tarif agence. */
  premier: 'solo' | 'pro' | null;
  solo: number;
  pro: number;
  totalCentimes: number;
  periodeFin: string | null;
  finPrevueLe: string | null;
  /** Le jour où ses clients passeront en Free, tant qu'un impayé court. */
  coupureLe: string | null;
}
/** `premier` : le prix normal, celui du premier client payant ; `solo` et `pro`, ceux des suivants. */
export interface PrixAgence { solo: number; pro: number; premier: { solo: number; pro: number } }
export interface VueAgence {
  enVente: boolean;
  prix: PrixAgence;
  /** `parNous` : suspendue par nous, un paiement ne la rouvre pas. `carteRequise` : ouverte, sans carte encore. */
  agence: { nom: string; suspendue: boolean; parNous: boolean; carteRequise: boolean } | null;
  abonnement: AbonnementAgence | null;
  /** Pourquoi cet espace ne peut pas être une agence. */
  refus: { error: string; code?: string } | null;
}

export const lireAgence = (tenantId: string): Promise<VueAgence> => request<VueAgence>(`/tenants/${tenantId}/agence`);
export const ouvrirAgence = (tenantId: string): Promise<unknown> => request(`/tenants/${tenantId}/agence/ouvrir`, { method: 'POST', body: '{}' });
/** La page de Stripe où l'agence pose sa carte : 0 € ce jour-là. */
export const payerAgence = (tenantId: string): Promise<{ url: string }> => request(`/tenants/${tenantId}/agence/paiement`, { method: 'POST', body: '{}' });
export const portailAgence = (tenantId: string): Promise<{ url: string }> => request(`/tenants/${tenantId}/agence/portail`, { method: 'POST', body: '{}' });
