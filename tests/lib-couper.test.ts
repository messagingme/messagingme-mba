import { describe, it, expect } from 'vitest';
import { couperSansDemi } from '../src/lib/couper';

/** Une coupe à la borne ne laisse jamais une moitié de caractère : jsonb la refuserait, Meta l'afficherait cassée. */
describe('couperSansDemi (relecture de la livraison 7c du CSM virtuel)', () => {
  const e = String.fromCodePoint(0x1f600);
  it('🔴 un caractère qui chevauche la borne reste entier, ou part entier', () => {
    expect(couperSansDemi(`abc${e}`, 4)).toBe('abc');
    expect(couperSansDemi(`abc${e}`, 5)).toBe(`abc${e}`);
    expect(couperSansDemi(`ab${e}d`, 4)).toBe(`ab${e}`);
  });
  it('un texte sous la borne est rendu tel quel', () => {
    expect(couperSansDemi('court', 30)).toBe('court');
    expect(couperSansDemi('', 30)).toBe('');
  });
});
