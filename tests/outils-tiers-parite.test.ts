import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { OUTILS_TIERS } from './outils-tiers';

/**
 * LA COPIE DE LA LISTE DES OUTILS TIERS DANS L'E2E DES PAGES DE LA DOCUMENTATION (`web/e2e/developers-api.spec.ts`, qui
 * ne lit pas `tests/`). Vécu le 2026-12-04 : Klaviyo sorti de la liste racine (intégration Klaviyo, lot B2) et resté dans
 * la copie, la CI de la console est devenue rouge sur la page MCP, qui le nomme désormais. Batch y a son motif à part.
 */
describe('la copie de la liste des outils tiers dans l’e2e de la documentation', () => {
  it('🔴 nomme les mêmes outils que tests/outils-tiers.ts, ni plus ni moins', () => {
    const source = readFileSync(new URL('../web/e2e/developers-api.spec.ts', import.meta.url), 'utf8');
    const m = /^const OUTILS_TIERS = \/(.+)\/i;$/m.exec(source);
    expect(m, 'la constante OUTILS_TIERS de l’e2e').not.toBeNull();
    const alternatives = (m?.[1] ?? '').split('|');
    // Chaque nom de la copie est refusé par la liste racine...
    for (const a of alternatives) expect(OUTILS_TIERS.some(([, motif]) => motif.test(a)), a).toBe(true);
    // ... et chaque outil de la liste racine, Batch à part, a son nom dans la copie.
    for (const [nom, motif] of OUTILS_TIERS.filter(([n]) => n !== 'Batch')) {
      expect(alternatives.some((a) => motif.test(a)), nom).toBe(true);
    }
  });
});
