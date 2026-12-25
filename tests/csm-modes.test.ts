import { describe, it, expect } from 'vitest';
import { AVERTISSEMENTS, OUTILS_DE_L_ETAPE } from '../src/mcp/mise-en-service';
import { MODE_DE_L_ETAPE, PLACE_DE_L_AVERTISSEMENT } from '../src/csm/modes';

/**
 * LES DEUX TABLES DU CSM (lot 2, livraison 1) : le mode de chaque étape de `get_setup_state`, la place de chaque
 * avertissement au bilan de santé. Ce que la méthode en dit se vérifie dans `tests/csm-methode.test.ts`, ce que l'outil
 * rend dans `tests/mcp-mise-en-service.test.ts`.
 */
describe('chaque étape et chaque avertissement de get_setup_state a sa place', () => {
  it('🔴 un mode pour chaque étape, plus les premiers scénarios ; une place au bilan pour chaque avertissement', () => {
    // Le `satisfies Record` les tient à la compilation ; ici, la même chose vue à l'exécution.
    expect(Object.keys(MODE_DE_L_ETAPE).sort()).toEqual([...Object.keys(OUTILS_DE_L_ETAPE), 'premiers_scenarios'].sort());
    expect(Object.keys(PLACE_DE_L_AVERTISSEMENT).sort()).toEqual([...AVERTISSEMENTS].sort());
  });
});
