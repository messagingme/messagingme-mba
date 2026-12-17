import { describe, expect, it } from 'vitest';
import { dateDeLaGrille, prixEnEuros } from './grille-meta';

describe('les prix de Meta dits par la console (2026-12-17)', () => {
  it('en euros, quatre décimales, à la française ou à l’anglaise', () => {
    expect(prixEnEuros(71200, 'fr')).toBe('0,0712\u00a0€');
    expect(prixEnEuros(24800, 'en')).toBe('€0.0248');
  });
  it('la date d’entrée en vigueur de la grille, en clair', () => {
    expect(dateDeLaGrille('2026-10-01', 'fr')).toBe('1er octobre 2026');
    expect(dateDeLaGrille('2026-10-01', 'en')).toBe('October 1, 2026');
    expect(dateDeLaGrille('2027-01-15', 'fr')).toBe('15 janvier 2027');
  });
});
