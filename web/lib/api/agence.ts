'use client';

import { request } from '../http';
import type { PageHistoriqueAgence } from '../partage/historique-agence';
import type { OptionAgence } from '../partage/options-agence';

/** DEVENIR UNE AGENCE (0380) : la page `/agence`. Les montants sont en centimes, hors taxe, et viennent du serveur. */
export interface AbonnementAgence {
  statut: 'actif' | 'en_retard' | 'resilie';
  /** Les clients facturés, leur numéro relié : la formule du premier, au prix normal, puis les suivants, au tarif agence. */
  premier: 'solo' | 'pro' | null;
  solo: number;
  pro: number;
  /** Le mois en cours tel qu'il se facture ; `libreCentimes`, la part payée que plus aucun client n'occupe. Absente d'une API plus ancienne. */
  totalCentimes: number;
  libreCentimes?: number;
  /** Les lignes de crédit arrêtées, payées jusqu'à la prochaine facture. Absente d'une API plus ancienne. */
  lignesFiniesCentimes?: number;
  periodeFin: string | null;
  finPrevueLe: string | null;
  /** Le jour où ses clients passeront en Free, tant qu'un impayé court. */
  coupureLe: string | null;
}
/** `premier` : le prix normal, celui du premier client payant ; `solo` et `pro`, ceux des suivants. */
/** `ligne` : la ligne de crédit d'un client, en plus de sa formule ; absente d'une API plus ancienne. */
export interface PrixAgence { solo: number; pro: number; ligne?: number; premier: { solo: number; pro: number } }
/** Un client que l'agence paie : `premier`, au prix normal ; `centimes`, ce qu'il coûte par mois, hors taxe, sans sa ligne de crédit (`ligne`). */
export interface ClientPaye { id: string; nom: string; formule: 'solo' | 'pro'; premier: boolean; depuis: string; centimes: number; ligne?: boolean }
/** Une option, au mois, hors taxe. `payee` sans `prise` : arrêtée, elle reste jusqu'à la fin du mois payé. */
export interface VueOptionAgence { option: OptionAgence; centimes: number; enVente: boolean; prise: boolean; payee: boolean }
export interface VueAgence {
  enVente: boolean;
  prix: PrixAgence;
  /** `parNous` : suspendue par nous, un paiement ne la rouvre pas. `carteRequise` : ouverte, sans carte encore. */
  agence: { nom: string; suspendue: boolean; parNous: boolean; carteRequise: boolean } | null;
  abonnement: AbonnementAgence | null;
  /** Absent d'une API plus ancienne. */
  clients?: ClientPaye[];
  /** Celles en vente et celles qu'elle a. Absent d'une API plus ancienne. */
  options?: VueOptionAgence[];
  /** Pourquoi cet espace ne peut pas être une agence. */
  refus: { error: string; code?: string } | null;
}

export const lireAgence = (tenantId: string): Promise<VueAgence> => request<VueAgence>(`/tenants/${tenantId}/agence`);
export const ouvrirAgence = (tenantId: string): Promise<unknown> => request(`/tenants/${tenantId}/agence/ouvrir`, { method: 'POST', body: '{}' });
/** La page de Stripe où l'agence pose sa carte : 0 € ce jour-là. */
export const payerAgence = (tenantId: string): Promise<{ url: string }> => request(`/tenants/${tenantId}/agence/paiement`, { method: 'POST', body: '{}' });
export const portailAgence = (tenantId: string): Promise<{ url: string }> => request(`/tenants/${tenantId}/agence/portail`, { method: 'POST', body: '{}' });
export const choisirOptionAgence = (tenantId: string, option: OptionAgence, prise: boolean): Promise<unknown> =>
  request(`/tenants/${tenantId}/agence/options`, { method: 'POST', body: JSON.stringify({ option, prise }) });

/** Une page de l'historique du compte, la plus récente d'abord. */
export function lireHistoriqueAgence(tenantId: string, o: { depuis?: string; jusqua?: string; avant?: { at: string; id: string } }): Promise<PageHistoriqueAgence> {
  const p = new URLSearchParams();
  if (o.depuis) p.set('depuis', o.depuis);
  if (o.jusqua) p.set('jusqua', o.jusqua);
  if (o.avant) { p.set('avantAt', o.avant.at); p.set('avantId', o.avant.id); }
  return request<PageHistoriqueAgence>(`/tenants/${tenantId}/agence/historique?${p.toString()}`);
}
