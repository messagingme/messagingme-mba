import { describe, it, expect } from 'vitest';
import {
  FENETRE_GRATUITE_MS, MARGE_FENETRE_MS, fenetreOuverte, franchitLeSeuil, moisDeParis, restantDuMois, type BudgetMeta,
} from '../src/budget-meta/budget';
import { FENETRE_SERVICE_MS } from '../src/workflow/engine';

/**
 * Le module pur du budget mensuel des messages WhatsApp (plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 2) : le mois de Paris du compteur, la fenêtre gratuite avec sa marge, le restant, le seuil de l'alerte.
 */
const budget = (p: Partial<BudgetMeta> = {}): BudgetMeta => ({
  tenantId: 't1', montantMicroEur: 5_000_000, poseLe: new Date('2026-12-10T08:00:00Z'), mois: '2026-12', consommeMicroEur: 0, ...p,
});

describe('le mois du compteur', () => {
  it('est le mois de PARIS : le 31 décembre à 23 h 30 UTC est déjà janvier à Paris', () => {
    expect(moisDeParis(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01');
    expect(moisDeParis(new Date('2026-12-31T22:59:59Z'))).toBe('2026-12');
  });

  it('suit l’heure d’été : le 31 mars à 22 h 30 UTC est le 1er avril à Paris', () => {
    expect(moisDeParis(new Date('2027-03-31T22:30:00Z'))).toBe('2027-04');
    expect(moisDeParis(new Date('2027-03-31T21:59:59Z'))).toBe('2027-03');
  });
});

describe('la fenêtre gratuite', () => {
  const maintenant = new Date('2026-12-15T12:00:00Z');
  const ilYa = (ms: number): Date => new Date(maintenant.getTime() - ms);

  it('est la fenêtre de service de Meta, moins une marge de dix minutes', () => {
    expect(MARGE_FENETRE_MS).toBe(10 * 60_000);
    expect(FENETRE_GRATUITE_MS).toBe(FENETRE_SERVICE_MS - MARGE_FENETRE_MS);
  });

  it('est ouverte 23 h 49 après le dernier message entrant, fermée à 23 h 51', () => {
    expect(fenetreOuverte(ilYa(23 * 3_600_000 + 49 * 60_000), maintenant)).toBe(true);
    expect(fenetreOuverte(ilYa(23 * 3_600_000 + 51 * 60_000), maintenant)).toBe(false);
  });

  it('est fermée sans aucun message entrant', () => {
    expect(fenetreOuverte(null, maintenant)).toBe(false);
  });
});

describe('le restant du mois', () => {
  it('retire le consommé du mois du budget', () => {
    expect(restantDuMois(budget({ consommeMicroEur: 1_200_000 }), '2026-12')).toBe(3_800_000);
  });

  it('ignore le consommé d’un mois passé : le compteur repart de zéro', () => {
    expect(restantDuMois(budget({ mois: '2026-11', consommeMicroEur: 4_900_000 }), '2026-12')).toBe(5_000_000);
  });

  it('compte le consommé d’un mois postérieur : une horloge en retard ne remet pas le compteur en arrière', () => {
    expect(restantDuMois(budget({ mois: '2027-01', consommeMicroEur: 4_900_000 }), '2026-12')).toBe(100_000);
  });

  it('peut être négatif : un budget baissé sous le consommé', () => {
    expect(restantDuMois(budget({ montantMicroEur: 1_000_000, consommeMicroEur: 1_500_000 }), '2026-12')).toBe(-500_000);
  });
});

describe('le seuil de l’alerte', () => {
  it('se franchit quand le consommé passe de sous 80 % à 80 % ou plus', () => {
    expect(franchitLeSeuil(3_999_999, 4_000_000, 5_000_000)).toBe(true);
    expect(franchitLeSeuil(3_000_000, 4_500_000, 5_000_000)).toBe(true);
  });

  it('ne se franchit ni en dessous, ni quand on était déjà au-delà', () => {
    expect(franchitLeSeuil(1_000_000, 3_999_999, 5_000_000)).toBe(false);
    expect(franchitLeSeuil(4_000_000, 4_500_000, 5_000_000)).toBe(false);
  });
});
