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
    expect(phrase('agence.abonnement_change', { centimesAvant: 1_500, centimes: 4_500 })).toBe('Abonnement : 15 € → 45 € par mois, HT');
    expect(phrase('agence.formule_changee', { formuleAvant: 'base', formule: 'pro' })).toBe('Formule : Free → Pro');
    expect(phrase('agence.resiliation_prevue', { le: '2027-02-01T10:00:00+00:00' })).toBe('Abonnement résilié, il s’arrête le 2027-02-01');
    expect(phrase('agence.ia_reglee', { ia: 'budget', euros: 20 })).toBe('IA : budget de 20 € donné');
    expect(phrase('agence.option_prise', { option: 'support' })).toBe('Option ajoutée : Support prioritaire');
    expect(phrase('credit.achat', {}, 20_000_000)).toBe('Crédit IA acheté : 20 €');
    expect(phrase('action.de.demain')).toBe('action.de.demain');
  });

  it('🔴 une somme n’existe que pour une facture ou un Crédit IA', () => {
    expect(sommeHistorique({ action: 'agence.facture_payee', detail: { centimes: 7_800 }, microEur: null })).toBe(78);
    expect(sommeHistorique({ action: 'credit.achat', detail: {}, microEur: 20_000_000 })).toBe(20);
    expect(sommeHistorique({ action: 'agence.abonnement_change', detail: { centimes: 4_500 }, microEur: null })).toBeNull();
  });
});
