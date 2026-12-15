import type { DepsBudgetMessagesMcp } from '../../src/mcp/outils-offre';

/**
 * Aucun budget mensuel des messages WhatsApp dans ce test : `get_message_budget` lit « aucun budget », et
 * `set_message_budget` n'y est pas appelé. Les câblages MCP qui ne parlent pas du budget prennent CE dépôt, et le DISENT
 * (comme `jamaisDesabonne`).
 */
export const budgetMessagesMuet: DepsBudgetMessagesMcp = {
  lire: async () => ({ montantEuros: null, mois: '2026-12', consommeEuros: 0, restantEuros: null, depuis: null, numero: 'carte' }),
  fixer: async () => { throw new Error('le budget mensuel des messages WhatsApp n’est pas câblé dans ce test'); },
};
