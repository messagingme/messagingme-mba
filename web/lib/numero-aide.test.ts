import { describe, expect, it } from 'vitest';
import { indicatifDepart, numeroVide } from './numero-aide';

describe('l’indicatif mis d’office dans le champ du numéro d’aide', () => {
  it('celui de la région du navigateur, sinon de la langue affichée ; un anglais sans région ne dit aucun pays', () => {
    expect(indicatifDepart('fr-BE', 'fr')).toBe('+32 ');
    expect(indicatifDepart('fr', 'fr')).toBe('+33 ');
    expect(indicatifDepart('en-GB', 'fr')).toBe('+44 ');
    expect(indicatifDepart('zh-Hant-TW', 'pt')).toBe('+55 ');
    expect(indicatifDepart('en', 'en')).toBe('+');
    // L'Amérique latine entière : jamais l'indicatif de l'Espagne.
    expect(indicatifDepart('es-419', 'es')).toBe('+');
    expect(indicatifDepart(undefined, 'tr')).toBe('+90 ');
  });

  it('🔴 l’indicatif seul n’est pas un numéro : le champ touché puis quitté n’envoie rien', () => {
    for (const s of ['', '+', '+33', '+33 ', ' + 33 ']) expect(numeroVide(s, '+33 '), s).toBe(true);
    expect(numeroVide('+33 6', '+33 ')).toBe(false);
    expect(numeroVide('+44', '+33 ')).toBe(false);
  });
});
