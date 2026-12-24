import type { OptionAgence } from '../../web/lib/partage/options-agence';

/**
 * L'option est-elle ACTIVE pour l'agence `g` ? Prise, ou arrêtée mais payée jusqu'à la fin du mois (`abonnements_agence.options`, ce que
 * Stripe a confirmé). Suspendue, l'agence n'en a plus aucune.
 */
export const optionActiveSql = (g: string, option: OptionAgence): string => `(${g}.suspendue_le is null and ('${option}' = any(${g}.options)
  or exists (select 1 from abonnements_agence ao where ao.tenant_id = ${g}.tenant_id and ao.fini_le is null and '${option}' = any(ao.options))))`;
