'use client';

import { ApiError, request } from '../http';
import type { LigneCoutAgence } from '../partage/couts-agence';
import type { PageHistoriqueAgence } from '../partage/historique-agence';
import type { OptionAgence } from '../partage/options-agence';

/** L'AGENCE (0380) et son crédit prépayé (0389) : la page `/agence`. Les montants sont en centimes, hors taxe, et viennent du serveur. */
export interface CompteAgence {
  soldeCentimes: number;
  /** Ce que coûte un mois entier de tout ce qui se renouvelle. */
  totalCentimes: number;
  lignes: LigneDuCompte[];
  /** Le premier jour que son crédit ne couvre pas, et ce qu'il manque pour tout renouveler. */
  manque: { le: string; centimes: number } | null;
}
/** Ce que l'agence paie, à sa propre date : un client, sa ligne de crédit, une option. `premier` : au prix normal. */
export interface LigneDuCompte {
  objet: 'client' | 'ligne' | OptionAgence;
  clientId: string | null;
  /** Le nom du client ; `null` : une option, ou un client supprimé. */
  nom: string | null;
  formule: 'solo' | 'pro' | null;
  premier: boolean;
  /** Son prix au prochain débit ; 0 quand elle s'arrête. */
  centimes: number;
  /** La fin du mois payé ; `null` : rien n'est encore débité. */
  payeJusquAu: string | null;
  arretee: boolean;
  /** Le crédit n'a pas suffi : le client est en Free, la ligne ne sert plus. Elle reprend à la recharge. */
  sansCredit: boolean;
}
/** `premier` : le prix normal, celui du premier client payant ; `solo` et `pro`, ceux des suivants. */
export interface PrixAgence { solo: number; pro: number; ligne?: number; premier: { solo: number; pro: number } }
/** Une option, au mois, hors taxe. `payee` sans `prise` : arrêtée, elle reste jusqu'à la fin de son mois. */
export interface VueOptionAgence { option: OptionAgence; centimes: number; prise: boolean; payee: boolean; payeJusquAu: string | null }
export interface VueAgence {
  enVente: boolean;
  prix: PrixAgence;
  agence: { nom: string; suspendue: boolean } | null;
  /** `null` : pas une agence. Absent d'une API d'avant la 0389. */
  compte?: CompteAgence | null;
  options?: VueOptionAgence[];
  /** Pourquoi cet espace ne peut pas être une agence. */
  refus: { error: string; code?: string } | null;
}

export const lireAgence = (tenantId: string): Promise<VueAgence> => request<VueAgence>(`/tenants/${tenantId}/agence`);
export const ouvrirAgence = (tenantId: string): Promise<unknown> => request(`/tenants/${tenantId}/agence/ouvrir`, { method: 'POST', body: '{}' });
export const choisirOptionAgence = (tenantId: string, option: OptionAgence, prise: boolean): Promise<unknown> =>
  request(`/tenants/${tenantId}/agence/options`, { method: 'POST', body: JSON.stringify({ option, prise }) });

/** Ce qu'il manque de crédit, en centimes, quand un choix est refusé pour cela (`creditInsuffisant`, `src/agences/gestes.ts`). */
export function manqueDeCredit(err: unknown): number | null {
  const corps = err instanceof ApiError ? err.corps as { code?: unknown; manque_centimes?: unknown } | null | undefined : null;
  return corps?.code === 'credit_insuffisant' && typeof corps.manque_centimes === 'number' ? corps.manque_centimes : null;
}

interface Bornes { depuis?: string; jusqua?: string }
const enParametres = (o: Bornes): URLSearchParams => new URLSearchParams({ ...(o.depuis ? { depuis: o.depuis } : {}), ...(o.jusqua ? { jusqua: o.jusqua } : {}) });

/** Ce que chaque client a coûté sur la période, IA comprise. */
export const lireCoutsAgence = async (tenantId: string, o: Bornes): Promise<LigneCoutAgence[]> =>
  (await request<{ couts: LigneCoutAgence[] }>(`/tenants/${tenantId}/agence/couts?${enParametres(o).toString()}`)).couts;

/** Une page de l'historique du compte, la plus récente d'abord. */
export function lireHistoriqueAgence(tenantId: string, o: Bornes & { avant?: { at: string; id: string } }): Promise<PageHistoriqueAgence> {
  const p = enParametres(o);
  if (o.avant) { p.set('avantAt', o.avant.at); p.set('avantId', o.avant.id); }
  return request<PageHistoriqueAgence>(`/tenants/${tenantId}/agence/historique?${p.toString()}`);
}
