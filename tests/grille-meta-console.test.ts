import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GRILLE_META_FRANCE } from '../web/lib/partage/grille-meta-france';

/**
 * LA CONSOLE LIT LES PRIX DE META DANS UNE COPIE DE LA GRILLE DE LA VITRINE (lot 2 du tunnel du numéro, 2026-12-17) :
 * « Pourquoi un moyen de paiement ? » montre les prix de la France, avec leur date. La console ne lit pas `site/` à la
 * construction : `npm run vitrine:grille` écrit les deux fichiers, et ce test refuse une copie qui aurait dérivé.
 */
describe('la grille de Meta de la console', () => {
  it('🔴 égale au marché France et à la date de la grille de la vitrine', () => {
    const g = JSON.parse(readFileSync('site/outils/grille-whatsapp.json', 'utf8')) as {
      enVigueurLe: string; marches: Record<string, { prix: Record<string, number> }>;
    };
    expect(GRILLE_META_FRANCE).toEqual({ enVigueurLe: g.enVigueurLe, prix: g.marches.FR!.prix });
  });
});
