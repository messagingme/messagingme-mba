import type { OptionAgence } from '../../web/lib/partage/options-agence';

/** L'option est-elle ACTIVE pour l'agence `g` ? Son mois est payé, qu'elle se renouvelle ou s'arrête à sa fin. Suspendue, l'agence n'en a plus aucune. */
export const optionActiveSql = (g: string, option: OptionAgence): string => `(${g}.suspendue_le is null
  and exists (select 1 from agences_mois mo where mo.tenant_id = ${g}.tenant_id and mo.fini_le is null and mo.objet = '${option}'))`;
