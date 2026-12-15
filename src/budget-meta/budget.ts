/**
 * LE BUDGET MENSUEL DES MESSAGES WHATSAPP, la partie pure (spec docs/superpowers/specs/2026-12-15-budget-messages-meta-design.md,
 * plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 2).
 *
 * Un espace dont Meta facture les messages sur sa carte fixe un budget mensuel en euros HT ; la garde du Crédit WhatsApp
 * (`src/credit-whatsapp/garde.ts`) réserve chaque message au prix de la grille de Meta, sans commission, sur un compteur du
 * mois de PARIS, et refuse ce qui le dépasserait. Les montants sont en micro-euros entiers.
 */

/**
 * La marge prise sur la fenêtre de service de Meta : un utilitaire n'est compté gratuit que jusqu'à 23 h 50 après le dernier
 * message entrant. Elle couvre l'écart entre notre horloge (l'instant où le message entrant a été enregistré) et celle de
 * Meta ; au-delà, le message est compté au prix plein, et l'accusé rendra la réservation s'il était gratuit.
 */
export const MARGE_FENETRE_MS = 10 * 60_000;

/** La fenêtre de service de Meta (24 h, `FENETRE_SERVICE_MS` de `src/workflow/engine.ts`, tenu par un test) moins la marge. */
export const FENETRE_GRATUITE_MS = 24 * 3_600_000 - MARGE_FENETRE_MS;

/** L'e-mail du seuil part quand le consommé du mois atteint 80 % du budget. */
export const SEUIL_ALERTE = 0.8;

export interface BudgetMeta {
  tenantId: string;
  montantMicroEur: number;
  /** Le début du comptage : le mois de la pose ne compte que ce qui part après elle. */
  poseLe: Date;
  /** Le mois de Paris ('AAAA-MM') auquel se rapporte `consommeMicroEur`. */
  mois: string;
  consommeMicroEur: number;
}

const FORMAT_MOIS = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' });

/** Le mois de Paris d'un instant, 'AAAA-MM' : celui du compteur, heure d'été comprise. */
export function moisDeParis(d: Date): string {
  const parts = FORMAT_MOIS.formatToParts(d);
  const annee = parts.find((p) => p.type === 'year')?.value ?? '';
  const mois = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${annee}-${mois}`;
}

/** La fenêtre est-elle ouverte, marge comprise ? Sans aucun message entrant, jamais. */
export function fenetreOuverte(dernierEntrant: Date | null, maintenant: Date): boolean {
  return dernierEntrant !== null && maintenant.getTime() - dernierEntrant.getTime() < FENETRE_GRATUITE_MS;
}

/**
 * Ce qui reste du budget pour `mois` : le consommé d'un mois PASSÉ compte pour zéro (la première réservation du mois
 * remettra le compteur à zéro). Celui d'un mois postérieur compte : deux processus dont les horloges divergent au
 * changement de mois ne remettent jamais le compteur en arrière (la réservation fait de même, `PgBudgetMetaStore`).
 * Négatif quand le budget a été baissé sous le consommé.
 */
export function restantDuMois(b: BudgetMeta, mois: string): number {
  return b.montantMicroEur - (b.mois >= mois ? b.consommeMicroEur : 0);
}

/** Le consommé vient-il de passer le seuil de l'alerte ? Vrai une seule fois par passage, jamais quand on était déjà au-delà. */
export function franchitLeSeuil(avantMicroEur: number, apresMicroEur: number, budgetMicroEur: number): boolean {
  const seuil = budgetMicroEur * SEUIL_ALERTE;
  return avantMicroEur < seuil && apresMicroEur >= seuil;
}
