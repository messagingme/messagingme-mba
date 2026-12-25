import { describe, expect, it } from 'vitest';
import { phraseHistorique, sommeHistorique } from './historique-agence';
import { ACTIONS_DE_L_AGENCE, ACTIONS_DU_CLIENT, ACTIONS_DU_CREDIT } from './partage/historique-agence';

/** Chaque ligne de l'historique d'une agence se lit en une phrase, à l'écran comme dans l'export. */
const f = { t: (fr: string) => fr, euros: (c: number) => `${c / 100} €`, jour: (iso: string) => iso.slice(0, 10) };
const phrase = (action: string, detail: Record<string, unknown> = {}, microEur: number | null = null) => phraseHistorique({ action, detail, microEur }, f);

describe('l’historique d’une agence, en phrases', () => {
  it('🔴 aucune action lue ne sort sous son nom technique', () => {
    for (const a of [...ACTIONS_DE_L_AGENCE, ...ACTIONS_DU_CLIENT, ...ACTIONS_DU_CREDIT]) expect(phrase(a), a).not.toContain('.');
  });

  it('🔴 les montants, les formules et les dates sont ceux de la ligne', () => {
    const jusquAu = '2027-05-10T10:00:00.000Z';
    expect(phrase('agence.mois_debite', { objet: 'client', formule: 'solo', centimes: 1_500, jusquAu })).toBe('Solo : un mois débité, payé jusqu’au 2027-05-10');
    expect(phrase('agence.mois_debite', { objet: 'client', formule: 'pro', centimes: 1_700, jusquAu, difference: true })).toBe('Pro : différence débitée jusqu’au 2027-05-10');
    expect(phrase('agence.mois_fini', { objet: 'ligne', raison: 'credit' })).toBe('Ligne de crédit : arrêt, crédit insuffisant');
    expect(phrase('agence.mois_fini', { objet: 'support', raison: 'arret' })).toBe('Support prioritaire : fin du mois payé, sans suite');
    expect(phrase('agence.credit_insuffisant', { objet: 'client', formule: 'pro', centimes: 3_000 })).toBe('Pro : crédit insuffisant, il faut 30 €');
    expect(phrase('agence.formule_changee', { formuleAvant: 'base', formule: 'pro' })).toBe('Formule : Free → Pro');
    expect(phrase('agence.ia_reglee', { ia: 'budget', euros: 20 })).toBe('IA : budget de 20 € donné');
    expect(phrase('agence.option_prise', { option: 'support' })).toBe('Option ajoutée : Support prioritaire');
    expect(phrase('credit.achat', {}, 20_000_000)).toBe('Crédit rechargé : 20 €');
    expect(phrase('action.de.demain')).toBe('action.de.demain');
  });

  it('🔴 une recharge monte, un mois débité descend ; ailleurs, aucune somme', () => {
    expect(sommeHistorique({ action: 'agence.mois_debite', detail: { centimes: 1_500 }, microEur: null })).toBe(-15);
    expect(sommeHistorique({ action: 'credit.achat', detail: {}, microEur: 20_000_000 })).toBe(20);
    for (const action of ['agence.mois_fini', 'agence.credit_insuffisant']) expect(sommeHistorique({ action, detail: { centimes: 3_000 }, microEur: null })).toBeNull();
  });
});
