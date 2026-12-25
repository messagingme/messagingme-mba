import { z } from 'zod';
import { BUDGET_IA_MAX_EUROS } from '../agences/gestes';
import { NOM_ESPACE_MAX } from '../user/nom-espace';

/** LE CONTRAT DE `/v1/clients` : ses schémas vivent hors de l'adaptateur HTTP, comme ceux des autres routes (`tests/openapi.test.ts`). */
export const clientV1 = z.object({
  id: z.string(),
  name: z.string(),
  workspace_code: z.string(),
  plan: z.enum(['free', 'solo', 'pro']),
  on_free_until_top_up: z.literal(true).optional(),
  keeps_until_month_end: z.object({ plan: z.enum(['solo', 'pro']), until: z.string() }).optional(),
  users: z.number().int(),
  whatsapp_number: z.object({ number: z.string().nullable(), state: z.enum(['connected', 'unlinked', 'cut_by_meta']) }).nullable(),
  ai: z.object({
    mode: z.enum(['none', 'budget', 'unlimited']), cost_this_month_eur: z.number(), given_eur: z.number().optional(), left_eur: z.number().optional(),
  }),
  credit_line: z.object({ state: z.enum(['active', 'stopped']), until: z.string().nullable(), number_uses_it: z.boolean(), balance_eur: z.number() }).nullable(),
});
export const listeClientsV1 = z.object({ clients: z.array(clientV1) });

/** Créé en Free, sans rien coûter : la formule payante se choisit à l'écran, où l'agence lit son prix. */
export const corpsClientV1 = z.strictObject({
  name: z.string().trim().min(1).max(NOM_ESPACE_MAX),
  ai_mode: z.enum(['none', 'budget', 'unlimited']).default('none').describe('none: no AI. budget: the AI stops once ai_budget_eur is used up. unlimited: only the agency’s credit, once empty, stops it.'),
  ai_budget_eur: z.number().int().min(1).max(BUDGET_IA_MAX_EUROS).optional().describe('Whole euros, with ai_mode budget only.'),
}).refine((c) => (c.ai_mode === 'budget') === (c.ai_budget_eur !== undefined), { path: ['ai_budget_eur'], message: 'ai_budget_eur goes with ai_mode budget, and only with it' });
export const clientCreeV1 = z.object({ id: z.string(), name: z.string(), plan: z.literal('free') });
