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
    expect(phrase('agence.abonnement_pris', { objet: 'client', formule: 'solo', centimes: 1_500 })).toBe('Solo : abonnement commencé, 15 € par mois, HT');
    expect(phrase('agence.abonnement_change', { objet: 'client', formule: 'pro', centimesAvant: 1_500, centimes: 4_900 })).toBe('Pro : 15 € → 49 € par mois, HT');
    expect(phrase('agence.facture_payee', { objet: 'ligne', centimes: 2_400 })).toBe('Facture payée : Ligne de crédit');
    expect(phrase('agence.abonnement_fini', { objet: 'support', raison: 'impaye' })).toBe('Support prioritaire : abonnement arrêté, impayé');
    expect(phrase('agence.formule_changee', { formuleAvant: 'base', formule: 'pro' })).toBe('Formule : Free → Pro');
    expect(phrase('agence.resiliation_prevue', { objet: 'client', formule: 'pro', le: '2027-02-01T10:00:00+00:00' })).toBe('Pro : arrêt demandé, payé jusqu’au 2027-02-01');
    // Une ligne d'avant, sans ce qu'elle vend.
    expect(phrase('agence.abonnement_fini', { raison: 'resiliation' })).toBe('Abonnement : abonnement terminé');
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
