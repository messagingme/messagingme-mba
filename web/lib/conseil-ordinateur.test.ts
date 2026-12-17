import { describe, it, expect } from 'vitest';
import { estTelephone } from './conseil-ordinateur';

const ecran = (tactile: boolean, largeur: number) => ({ matchMedia: (q: string) => ({ matches: q === '(pointer: coarse)' && tactile }) as MediaQueryList, innerWidth: largeur });

describe('estTelephone', () => {
  it('un écran tactile et étroit seulement', () => {
    expect(estTelephone(ecran(true, 390))).toBe(true);
    expect(estTelephone(ecran(true, 1280))).toBe(false);
    expect(estTelephone(ecran(false, 390))).toBe(false);
  });
});
