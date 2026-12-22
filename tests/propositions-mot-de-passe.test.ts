import { describe, it, expect } from 'vitest';
import { memeMotDePasse, nouveauMotDePasse } from '../src/propositions/mot-de-passe';

/** LE MOT DE PASSE D'UNE PAGE DE PROPOSITION : il se dicte au téléphone, et il ne se devine pas. */
describe('le mot de passe d’une page de proposition', () => {
  it('le nom de la page, puis huit chiffres groupés pour se dicter', () => {
    expect(nouveauMotDePasse('exemple')).toMatch(/^Exemple-\d{4}-\d{4}$/);
    expect(nouveauMotDePasse('exemple-fils')).toMatch(/^Exemple-Fils-\d{4}-\d{4}$/);
  });

  it('🔴 les huit chiffres sont tirés au hasard, zéros de tête compris', () => {
    const tires = Array.from({ length: 2000 }, () => nouveauMotDePasse('x1').slice(3).replace('-', ''));
    expect(new Set(tires).size).toBeGreaterThan(1990);
    // Chaque position voit les dix chiffres : un tirage borné ou sans ses zéros de tête en perdrait.
    for (let i = 0; i < 8; i += 1) expect(new Set(tires.map((t) => t[i])).size, `position ${i}`).toBe(10);
  });

  it.each(['Exemple-Fils-4821-7396', 'exemple-fils-4821-7396', 'EXEMPLE FILS 4821 7396', '  Éxemplefils48217396\n'])(
    'ni la casse, ni les tirets, ni les accents, ni les espaces ne comptent : « %s » ouvre', (saisi) => {
      expect(memeMotDePasse(saisi, 'Exemple-Fils-4821-7396')).toBe(true);
    });

  it.each(['', ' ', '-', 'Exemple-Fils', '4821-7396', 'Exemple-Fils-4821-7397', 'Exemple-Fils-4821-73960', 'Exemple-Fils-4821-739'])(
    '🔴 « %s » n’ouvre pas', (saisi) => {
      expect(memeMotDePasse(saisi, 'Exemple-Fils-4821-7396')).toBe(false);
    });

  it('🔴 un code réglé sans lettre ni chiffre n’ouvre à personne, pas même à une saisie vide', () => {
    for (const saisi of ['', '--', 'x']) expect(memeMotDePasse(saisi, '--')).toBe(false);
  });
});
