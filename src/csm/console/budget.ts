import { NOTE_ACCOMPAGNEMENT } from '../../agent/natures-credit';
import { microEurosDepuisDollars, prixClientMicroEur } from '../../agent/devise';
import type { DepsTranscrire } from '../../inbox/transcrire';
import type { EnveloppeCsmStore } from './seance-store.pg';

/**
 * QUI PAIE UN PAS DU CSM DE LA CONSOLE (lot 4, décisions de Julien du 2026-12-09) : l'enveloppe offerte par Messaging Me,
 * sur NOTRE clé, une fois par espace (`CSM_ENVELOPPE_EUROS`, 10 € par défaut), à part des 2 € par mois de l'aide ; puis,
 * épuisée, le crédit IA de l'espace au prix client (le coût majoré de la commission de son offre), avec les mêmes gardes
 * que l'agent IA (`acces_credit_ia` : un solde, ou une Entreprise sous son plafond).
 *
 * 🔴 L'APPEL PART TOUJOURS SUR NOTRE CLÉ, même quand le crédit du client paie : c'est le modèle de la transcription et de
 * la recherche (lot 6 C), `acces_credit_ia` gardé AVANT, le prix client débité APRÈS. Aucune clé d'espace à ouvrir, et
 * aucun repli silencieux du client « par espace » sur notre clé.
 * 🔴 TOUTE RÉSERVATION SE SOLDE, sur chaque sortie (0 quand l'appel a levé) : oubliée, elle resterait comptée et fermerait
 * l'enveloppe plus tôt.
 */

/** La facturation au crédit IA, la même que celle de la transcription (`DepsTranscrire['facturation']`). */
export type FacturationCreditIa = DepsTranscrire['facturation'];

export interface DepsBudgetCsm {
  enveloppes: EnveloppeCsmStore;
  /** Ce que Messaging Me offre par espace, en euros. 0 = rien d'offert : le crédit du client paie dès le premier pas. */
  plafondEuros: number;
  facturation: FacturationCreditIa;
}

/**
 * Ce qu'un pas réserve avant d'appeler le modèle : une borne haute d'un appel (la consigne et les outils pèsent environ
 * 50 000 jetons, quelques centimes avec le cache, une dizaine sans). Elle ne change rien pour qui travaille seul,
 * remplacée par le coût réel dès la réponse ; elle borne ce que des pas simultanés (deux admins) peuvent engager.
 */
export const RESERVATION_PAS_MICRO_EUR = 500_000;

/** Qui paie le pas qui va partir. `aucune` : personne, le pas ne part pas, et le panneau dit pourquoi. */
export type VoieDuPas =
  | { voie: 'enveloppe'; reserve: number }
  | { voie: 'credit' }
  | { voie: 'aucune'; cause: 'credit' | 'plafond' | 'agence' };

export async function voieDuPas(deps: DepsBudgetCsm, tenantId: string): Promise<VoieDuPas> {
  const plafondMicro = Math.round(deps.plafondEuros * 1_000_000);
  if (plafondMicro > 0 && await deps.enveloppes.reserver(tenantId, RESERVATION_PAS_MICRO_EUR, plafondMicro)) {
    return { voie: 'enveloppe', reserve: RESERVATION_PAS_MICRO_EUR };
  }
  const acces = await deps.facturation.acces(tenantId);
  if (acces === 'ok') return { voie: 'credit' };
  return { voie: 'aucune', cause: acces === 'epuise' ? 'credit' : acces };
}

/**
 * Le coût réel du pas, une fois l'appel rendu (0 s'il a levé) : la réservation de l'enveloppe remplacée par le coût brut,
 * ou le prix client débité du crédit. Un débit qui échoue se journalise et ne fait pas échouer le pas : l'appel a eu lieu,
 * sa réponse est due à la personne (la même règle que la transcription).
 */
export async function solderLePas(
  deps: DepsBudgetCsm,
  tenantId: string,
  voie: VoieDuPas,
  coutDollars: number,
  journaliser: (message: string, detail: Record<string, unknown>) => void,
): Promise<void> {
  if (voie.voie === 'enveloppe') {
    // Sous un `try` (relecture de la 4.2) : un solde qui échoue ne fait pas perdre une réponse déjà payée ; la réservation
    // reste alors comptée, du côté prudent.
    try {
      const reel = microEurosDepuisDollars(coutDollars, deps.facturation.tauxEurParDollar);
      await deps.enveloppes.ajouter(tenantId, reel - voie.reserve);
    } catch (err) {
      journaliser('csm_enveloppe_solde_impossible', { err, tenantId, coutDollars });
    }
    return;
  }
  if (voie.voie !== 'credit' || !(coutDollars > 0)) return;
  try {
    const montant = prixClientMicroEur(coutDollars, deps.facturation.tauxEurParDollar, await deps.facturation.commissionPour(tenantId));
    if (montant > 0) await deps.facturation.debiter(tenantId, montant, NOTE_ACCOMPAGNEMENT);
  } catch (err) {
    journaliser('csm_debit_impossible', { err, tenantId, coutDollars });
  }
}

/** Ce que le panneau et le modèle lisent du budget : ce qui reste de l'offert, et si le crédit du client a pris le relais. */
export interface EtatBudgetCsm {
  offert_restant_eur: number;
  sur_credit: boolean;
}

export async function etatDuBudget(deps: DepsBudgetCsm, tenantId: string): Promise<EtatBudgetCsm> {
  const plafondMicro = Math.round(deps.plafondEuros * 1_000_000);
  const reste = Math.max(0, plafondMicro - await deps.enveloppes.depense(tenantId));
  return { offert_restant_eur: Math.round(reste / 10_000) / 100, sur_credit: reste <= 0 };
}
