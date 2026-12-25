import type { BudgetMeta } from './budget';
import { moisDeParis, restantDuMois } from './budget';

/**
 * LE RÉGLAGE DU BUDGET MENSUEL DES MESSAGES WHATSAPP (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 4) : une seule fonction pour Claude (un administrateur, `set_message_budget`) et pour l'API publique (une clé,
 * `PATCH /v1/message-budget`).
 *
 * 🔴 UNE CLÉ NE FAIT QUE RESSERRER. Elle pose un premier budget ou le baisse, jamais ne le relève ni ne le retire : une clé
 * porte des droits, pas un rôle, et l'intégrateur pressé est justement le risque que le budget borne. Relever ou retirer
 * exige un administrateur, par Claude ou par la console.
 *
 * Un compte 360dialog est refusé : la fabrique ne pose pas la garde sur lui, un budget y promettrait ce que rien ne tient.
 */
export const BUDGET_MIN_MICRO_EUR = 10_000;
export const BUDGET_MAX_MICRO_EUR = 100_000_000_000;

export type RegimeDuNumero = 'carte' | 'ligne' | '360dialog' | 'aucun';

export interface AuteurBudget {
  userId: string | null;
  email: string | null;
  /** Un administrateur (une personne qui a consenti, par Claude ou la console) : il relève et retire le budget. */
  admin: boolean;
}

export interface VueBudget {
  /** Le budget HT en euros ; `null` sans budget (le comportement d'avant : aucune borne). */
  montantEuros: number | null;
  /** Le mois de Paris auquel le consommé se rapporte ('AAAA-MM'). */
  mois: string;
  consommeEuros: number;
  /** Ce qui reste du budget ce mois, arrondi au centime inférieur ; `null` sans budget. */
  restantEuros: number | null;
  /** La pose du budget (ISO), d'où compte le premier mois ; `null` sans budget. */
  depuis: string | null;
  /** Ce qui paie les messages du numéro : la carte chez Meta (le budget s'y applique), la ligne de crédit, 360dialog, aucun numéro. */
  numero: RegimeDuNumero;
}

export interface DepsReglageBudget {
  budgets: {
    lire(tenantId: string): Promise<BudgetMeta | null>;
    fixer(tenantId: string, montantMicroEur: number, par: string | null, mois: string): Promise<void>;
    retirer(tenantId: string): Promise<void>;
  };
  regimeDuNumero(tenantId: string): Promise<RegimeDuNumero>;
  /** Le journal d'audit : l'avant et l'après, en micro-euros (`null` = aucun budget). Best-effort : jamais ne fait échouer. */
  journaliser(tenantId: string, e: { avantMicroEur: number | null; apresMicroEur: number | null; auteur: AuteurBudget }): Promise<void>;
  maintenant?: () => Date;
}

export type IssueReglage =
  | { ok: true; vue: VueBudget }
  | { ok: false; code: 'invalid_body' | 'budget_raise_forbidden' | 'budget_not_supported'; message: string };

export const MESSAGE_BUDGET_INVALIDE = 'Le budget est un montant en euros hors taxes, de 0,01 € à 100 000 €, à deux décimales au plus.';
export const MESSAGE_BUDGET_RELEVE_INTERDIT =
  'Une clé d’API ne peut que poser ou baisser le budget mensuel des messages WhatsApp. Pour le relever ou le retirer, un administrateur le fait en le demandant à votre IA.';
export const MESSAGE_BUDGET_360DIALOG =
  'Le budget mensuel des messages WhatsApp ne s’applique pas à un numéro relié par 360dialog : Messaging Me ne compte pas ses envois.';

const enEuros = (microEur: number, arrondi: (x: number) => number): number => arrondi(microEur / 10_000) / 100;

function vueDe(b: BudgetMeta | null, mois: string, numero: RegimeDuNumero): VueBudget {
  if (b === null) return { montantEuros: null, mois, consommeEuros: 0, restantEuros: null, depuis: null, numero };
  const consomme = b.mois >= mois ? b.consommeMicroEur : 0;
  return {
    montantEuros: enEuros(b.montantMicroEur, Math.round),
    mois,
    consommeEuros: enEuros(consomme, Math.round),
    restantEuros: enEuros(Math.max(0, restantDuMois(b, mois)), Math.floor),
    depuis: b.poseLe.toISOString(),
    numero,
  };
}

export async function lireBudget(d: DepsReglageBudget, tenantId: string): Promise<VueBudget> {
  const mois = moisDeParis(d.maintenant ? d.maintenant() : new Date());
  const [b, numero] = await Promise.all([d.budgets.lire(tenantId), d.regimeDuNumero(tenantId)]);
  return vueDe(b, mois, numero);
}

/** Un montant en euros HT, de 0,01 € à 100 000 €, à deux décimales au plus, en micro-euros ; `null` s'il est invalide. */
function microEurosDe(montantEuros: number): number | null {
  if (!Number.isFinite(montantEuros)) return null;
  const centimes = Math.round(montantEuros * 100);
  if (Math.abs(montantEuros * 100 - centimes) > 1e-6) return null;
  const micro = centimes * 10_000;
  return micro >= BUDGET_MIN_MICRO_EUR && micro <= BUDGET_MAX_MICRO_EUR ? micro : null;
}

export async function fixerBudget(
  d: DepsReglageBudget, tenantId: string, montantEuros: number | null, auteur: AuteurBudget,
): Promise<IssueReglage> {
  const apres = montantEuros === null ? null : microEurosDe(montantEuros);
  if (montantEuros !== null && apres === null) return { ok: false, code: 'invalid_body', message: MESSAGE_BUDGET_INVALIDE };
  const numero = await d.regimeDuNumero(tenantId);
  if (numero === '360dialog') return { ok: false, code: 'budget_not_supported', message: MESSAGE_BUDGET_360DIALOG };
  const actuel = await d.budgets.lire(tenantId);
  const avant = actuel?.montantMicroEur ?? null;
  // Resserrer : poser un premier budget, ou le baisser. Tout le reste (relever, retirer) exige un administrateur.
  const resserre = apres !== null && (avant === null || apres <= avant);
  if (!auteur.admin && !resserre) return { ok: false, code: 'budget_raise_forbidden', message: MESSAGE_BUDGET_RELEVE_INTERDIT };
  const mois = moisDeParis(d.maintenant ? d.maintenant() : new Date());
  if (apres === null) await d.budgets.retirer(tenantId);
  else await d.budgets.fixer(tenantId, apres, auteur.email, mois);
  if (avant !== apres) {
    await d.journaliser(tenantId, { avantMicroEur: avant, apresMicroEur: apres, auteur }).catch(() => undefined);
  }
  return { ok: true, vue: vueDe(await d.budgets.lire(tenantId), mois, numero) };
}
