import { describe, it, expect } from 'vitest';
import { lireProvenance } from '../src/auth/provenance';

/** D'OÙ VIENT UNE INSCRIPTION (migration 0369) : un texte écrit par le navigateur, montré dans /ops et sur Telegram. */
describe('lireProvenance', () => {
  it('une source et sa page d’entrée passent, espaces de bord retirés', () => {
    expect(lireProvenance(' google.com | /tarifs/ ')).toBe('google.com | /tarifs/');
    expect(lireProvenance('linkedin/post/noël_2026 | /')).toBe('linkedin/post/noël_2026 | /');
  });

  it('🔴 toute autre valeur est ignorée, jamais refusée : balises, lignes, trop long, autre type', () => {
    for (const v of ['<b>x</b>', 'a\nb', 'a'.repeat(201), '', '   ', '\u202Eevil', 42, null, undefined, { a: 1 }]) {
      expect(lireProvenance(v), String(v)).toBeNull();
    }
  });
});
