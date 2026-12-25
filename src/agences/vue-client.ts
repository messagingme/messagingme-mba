import type { EspaceMarchand, FormuleAgence } from './store.pg';

/**
 * UN CLIENT D'AGENCE, TEL QU'UN PROGRAMME LE LIT : l'outil MCP `list_clients` et `GET /v1/clients` rendent la MÊME vue, avec les mêmes
 * mots, pour qu'une agence passe de l'un à l'autre sans traduire.
 */
export const FORMULES: Readonly<Record<string, FormuleAgence>> = { free: 'base', solo: 'solo', pro: 'pro' };
export const NOM_DE_FORMULE = { base: 'free', solo: 'solo', pro: 'pro' } as const satisfies Record<FormuleAgence, string>;
export const MODES_IA: Readonly<Record<string, 'aucune' | 'budget' | 'illimite'>> = { none: 'aucune', budget: 'budget', unlimited: 'illimite' };
export const NOM_DE_MODE_IA = { aucune: 'none', budget: 'budget', illimite: 'unlimited' } as const;
const ETAT_DU_NUMERO = { relie: 'connected', delie: 'unlinked', coupe: 'cut_by_meta' } as const;
const euros = (micro: number): number => Math.round(micro / 10_000) / 100;

export function vueDuClient(c: EspaceMarchand) {
  return {
    id: c.id, name: c.nom, workspace_code: c.code, plan: NOM_DE_FORMULE[c.formule], ...(c.sansCredit ? { on_free_until_top_up: true as const } : {}),
    ...(c.formulePayee === null ? {} : { keeps_until_month_end: { plan: c.formulePayee.formule, until: c.formulePayee.jusquAu } }), users: c.utilisateurs,
    whatsapp_number: c.numero === null ? null : { number: c.numero.numero, state: ETAT_DU_NUMERO[c.numero.etat] },
    ai: {
      mode: NOM_DE_MODE_IA[c.ia.mode], cost_this_month_eur: euros(c.ia.coutDuMoisMicroEur),
      ...(c.ia.mode === 'budget' ? { given_eur: euros(c.ia.donneMicroEur), left_eur: euros(c.ia.resteMicroEur) } : {}),
    },
    credit_line: c.ligne.etat === null ? null : {
      state: c.ligne.etat === 'prise' ? 'active' as const : 'stopped' as const, until: c.ligne.jusquAu, number_uses_it: c.ligne.numeroDessus,
      balance_eur: euros(c.creditMessagesMicroEur),
    },
  };
}
