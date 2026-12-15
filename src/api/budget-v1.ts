import { z } from 'zod';
import { BUDGET_MAX_MICRO_EUR, BUDGET_MIN_MICRO_EUR } from '../budget-meta/reglage';

/**
 * LE CONTRAT DE `/v1/message-budget` (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md, lot 4) : ses
 * schémas vivent ici, hors de l'adaptateur HTTP, pour que le registre du contrat ne dépende d'aucune route
 * (`tests/openapi.test.ts`). La route (`src/http/v1-budget.ts`) les importe.
 */
export const budgetV1 = z.object({
  amount_eur: z.number().nullable(),
  month: z.string(),
  spent_eur: z.number(),
  remaining_eur: z.number().nullable(),
  since: z.string().nullable(),
  number_billing: z.enum(['card', 'credit_line', '360dialog', 'none']),
});

/** Un montant en euros HT ; ni texte, ni `null` (retirer le budget est réservé à un administrateur), ni autre champ. */
export const corpsBudgetV1 = z.object({
  amount_eur: z.number().min(BUDGET_MIN_MICRO_EUR / 1_000_000).max(BUDGET_MAX_MICRO_EUR / 1_000_000),
}).strict();

/** `null`, qui retirerait le budget : un relèvement, réservé à un administrateur. La route le reconnaît pour dire pourquoi elle refuse. */
export const retraitBudgetV1 = z.object({ amount_eur: z.null() }).strict();
