import { describe, it, expect } from 'vitest';
import { finirLesOptionsDesEssais, type DepsFinEssaiOption } from '../src/offres/fin-essai-option';
import type { IssueFinDeDroitOption } from '../src/stripe/option-credit-whatsapp';

/**
 * LA LIGNE DE CRÉDIT D'UN ESSAI PRO TERMINÉ (2026-12-18). L'essai sans carte fini sans paiement, l'espace est en formule
 * Free et son option Ligne de crédit, prise pendant l'essai, n'a plus d'offre qui y donne droit : aucun événement de
 * Stripe ne le dit (rien ne finit chez lui), donc l'API la cherche et lui applique la fin de droit ordinaire.
 */
function monter(o: { espaces?: string[]; issues?: Record<string, IssueFinDeDroitOption | Error> } = {}) {
  const cap = { listes: [] as number[], finis: [] as string[] };
  const d: DepsFinEssaiOption = {
    lister: async (max) => { cap.listes.push(max); return o.espaces ?? []; },
    finDeDroit: async (t) => {
      cap.finis.push(t);
      const r = o.issues?.[t] ?? 'resiliee';
      if (r instanceof Error) throw r;
      return r;
    },
  };
  return { d, cap };
}

describe('la ligne de crédit d’un essai Pro terminé sans paiement', () => {
  it('🔴 chaque espace trouvé passe par la fin de droit, une fois, et le passage rend ce qu’il a fait', async () => {
    const { d, cap } = monter({ espaces: ['t1', 't2', 't3'], issues: { t2: 'a_verifier', t3: 'garde_son_droit' } });
    expect(await finirLesOptionsDesEssais(d)).toEqual({ resiliee: 1, a_verifier: 1, garde_son_droit: 1, sans_option: 0, en_cours: 0, echec: 0 });
    expect(cap.finis).toEqual(['t1', 't2', 't3']);
    expect(cap.listes).toEqual([20]);
  });

  it('🔴 une fin de droit qui lève n’arrête pas les suivantes : elle se compte, le passage continue', async () => {
    const { d, cap } = monter({ espaces: ['t1', 't2'], issues: { t1: new Error('base injoignable') } });
    expect(await finirLesOptionsDesEssais(d, 5)).toMatchObject({ echec: 1, resiliee: 1 });
    expect(cap.finis).toEqual(['t1', 't2']);
    expect(cap.listes).toEqual([5]);
  });

  it('rien à finir : aucune fin de droit', async () => {
    const { d, cap } = monter();
    expect(await finirLesOptionsDesEssais(d)).toEqual({ resiliee: 0, a_verifier: 0, garde_son_droit: 0, sans_option: 0, en_cours: 0, echec: 0 });
    expect(cap.finis).toEqual([]);
  });
});
