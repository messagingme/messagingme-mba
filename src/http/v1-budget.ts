import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import { budgetV1, corpsBudgetV1, retraitBudgetV1 } from '../api/budget-v1';
import type { Guard } from '../auth/middleware';
import { refuser, STATUT_PAR_CODE } from '../api/erreurs';
import { compterOuRefuser, type ApiUsageGuard } from '../api/usage-guard';
import { MESSAGE_BUDGET_INVALIDE, MESSAGE_BUDGET_RELEVE_INTERDIT, type IssueReglage, type VueBudget } from '../budget-meta/reglage';

/**
 * LE BUDGET MENSUEL DES MESSAGES WHATSAPP PAR L'API (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 4) : `GET` et `PATCH /v1/message-budget`, sous le droit `sends:create` (celui qui envoie borne ce qu'il envoie, sans
 * refabriquer sa clé). La route traduit, `src/budget-meta/reglage.ts` décide : 🔴 une clé ne fait que resserrer (poser un
 * premier budget ou le baisser), jamais ne relève ni ne retire le budget. L'espace vient de `req.auth`, jamais de l'URL.
 */
export { budgetV1, corpsBudgetV1 } from '../api/budget-v1';

export interface V1BudgetRouteDeps {
  usage: ApiUsageGuard;
  lire(tenantId: string): Promise<VueBudget>;
  /** Le réglage au nom d'une clé, jamais d'un administrateur : elle ne fait que resserrer. */
  fixer(tenantId: string, montantEuros: number): Promise<IssueReglage>;
}

const NUMERO_V1 = { carte: 'card', ligne: 'credit_line', '360dialog': '360dialog', aucun: 'none' } as const;

function versV1(v: VueBudget): z.infer<typeof budgetV1> {
  return {
    amount_eur: v.montantEuros, month: v.mois, spent_eur: v.consommeEuros, remaining_eur: v.restantEuros, since: v.depuis,
    number_billing: NUMERO_V1[v.numero],
  };
}

export function registerV1Budget(app: FastifyInstance, deps: V1BudgetRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  app.get('/v1/message-budget', opts, async (req, reply) => {
    if (!req.auth) return refuser(reply, 401, 'unauthorized', 'clé d’API requise');
    const tenantId = req.auth.tenantId;
    if (!await compterOuRefuser(deps.usage, req, reply, 'budget.read')) return reply;
    return reply.send(versV1(await deps.lire(tenantId)));
  });
  app.patch('/v1/message-budget', opts, async (req, reply) => {
    if (!req.auth) return refuser(reply, 401, 'unauthorized', 'clé d’API requise');
    const tenantId = req.auth.tenantId;
    if (!await compterOuRefuser(deps.usage, req, reply, 'budget.write')) return reply;
    const corps = corpsBudgetV1.safeParse(req.body);
    if (!corps.success) {
      if (retraitBudgetV1.safeParse(req.body).success) return refuser(reply, 403, 'budget_raise_forbidden', MESSAGE_BUDGET_RELEVE_INTERDIT);
      return refuser(reply, 400, 'invalid_body', MESSAGE_BUDGET_INVALIDE);
    }
    const issue = await deps.fixer(tenantId, corps.data.amount_eur);
    if (!issue.ok) return refuser(reply, STATUT_PAR_CODE[issue.code] ?? 400, issue.code, issue.message);
    return reply.send(versV1(issue.vue));
  });
}
