import { describe, it, expect } from 'vitest';
import { parcoursWooEncoreVoulu, type LecturesParcoursWoo } from '../src/woocommerce/parcours-voulu';
import type { AutomationWoo } from '../web/lib/partage/woocommerce-messages';

/**
 * « LE PARCOURS EST-IL ENCORE VOULU ? » D'UN PARCOURS WOOCOMMERCE (lot 2, tâche 5) : faux, le parcours se clôt sans rien
 * envoyer. L'origine porte une adresse, donc des « : » : elle se lit par son motif entier.
 */
class FauxLectures implements LecturesParcoursWoo {
  lus: AutomationWoo[] = [];
  constructor(private readonly e: { adresse: string | null; branchee: boolean; ligneActive: boolean }) {}
  async etatPourParcours(_t: string, a: AutomationWoo) {
    this.lus.push(a);
    return this.e;
  }
}
const ORIGINE = 'woocommerce:https://boutique.exemple.fr/shop:commande_expediee:57';
const ACTIVE = { adresse: 'https://boutique.exemple.fr/shop', branchee: true, ligneActive: true };

describe('🔴 un parcours WooCommerce encore voulu', () => {
  it('voulu : boutique branchée sur la même adresse, ligne de CETTE automation allumée', async () => {
    const l = new FauxLectures(ACTIVE);
    expect(await parcoursWooEncoreVoulu(l, 't1', ORIGINE)).toBe(true);
    expect(l.lus).toEqual(['commande_expediee']);
  });

  it('plus voulu : ligne éteinte, boutique débranchée, rebranchée ailleurs, ou absente', async () => {
    for (const e of [
      { ...ACTIVE, ligneActive: false }, { ...ACTIVE, branchee: false }, { ...ACTIVE, adresse: 'https://autre.exemple.fr' },
      { adresse: null, branchee: false, ligneActive: false },
    ]) {
      expect(await parcoursWooEncoreVoulu(new FauxLectures(e), 't1', ORIGINE), JSON.stringify(e)).toBe(false);
    }
  });

  it('une origine illisible ou d’une automation inconnue reste voulue, sans rien lire', async () => {
    for (const o of ['woocommerce:', 'woocommerce:https://b.fr:panier:1', 'woocommerce:http://b.fr:commande_payee:1', 'woocommerce:https://b.fr:commande_payee:x']) {
      const l = new FauxLectures({ ...ACTIVE, ligneActive: false });
      expect(await parcoursWooEncoreVoulu(l, 't1', o), o).toBe(true);
      expect(l.lus, o).toEqual([]);
    }
  });
});
