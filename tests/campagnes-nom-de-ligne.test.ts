import { describe, it, expect } from 'vitest';
import { nomDeCampagne } from '../web/lib/nom-de-campagne';
import { EVENEMENTS_SHOPIFY, LIBELLES_EVENEMENTS } from '../web/lib/partage/shopify-messages';
import { AUTOMATIONS_WOO, LIBELLES_AUTOMATIONS_WOO } from '../web/lib/partage/woocommerce-messages';
import { LIBELLE } from '../src/shopify/traitement';
import { LIGNE_RELANCE_PANIER, PREFIXE_LIGNE_SHOPIFY } from '../src/shopify/attribution';
import { nomDansCampagnesWoo } from '../src/woocommerce/lignes';
import { nomDansCampagnes } from '../src/hubspot/circuit';

const enAnglais = (_fr: string, en: string): string => en;
const enFrancais = (fr: string): string => fr;

/**
 * Le serveur nomme en FRANÇAIS la ligne de Campagnes d'une automation, et ce nom est un contrat en base (l'attribution
 * des ventes le relit). La console le traduit à l'écran (`nomDeCampagne`) en reconnaissant le segment que le serveur a
 * écrit : changer un libellé d'un côté sans l'autre laisserait le français à l'écran, sans rien casser d'autre.
 */
describe('🔴 le nom que le serveur donne à une ligne d’automation est celui que la console sait traduire', () => {
  it('Shopify : chaque événement, et la relance de panier', () => {
    for (const e of EVENEMENTS_SHOPIFY) {
      const nom = `${PREFIXE_LIGNE_SHOPIFY}${LIBELLE[e]} · #1002`;
      expect(nomDeCampagne(nom, enAnglais)).toBe(`Shopify · ${LIBELLES_EVENEMENTS[e][1]} · #1002`);
      expect(nomDeCampagne(nom, enFrancais)).toBe(nom);
    }
    expect(nomDeCampagne(LIGNE_RELANCE_PANIER, enAnglais)).toBe(`Shopify · ${LIBELLES_EVENEMENTS.checkout_abandoned[1]}`);
  });

  it('WooCommerce : chaque automation', () => {
    for (const a of AUTOMATIONS_WOO) {
      const nom = nomDansCampagnesWoo(a, '#57');
      expect(nomDeCampagne(nom, enAnglais)).toBe(`WooCommerce · ${LIBELLES_AUTOMATIONS_WOO[a][1]} · #57`);
      expect(nomDeCampagne(nom, enFrancais)).toBe(nom);
    }
  });

  it('HubSpot : l’étape et le rendez-vous se traduisent, le nom saisi de la ligne reste ; un workflow n’a rien à traduire', () => {
    expect(nomDeCampagne(nomDansCampagnes({ famille: 'etape', nom: 'Devis envoyé' }), enAnglais)).toBe('HubSpot · Deal stage · Devis envoyé');
    expect(nomDeCampagne(nomDansCampagnes({ famille: 'rdv', nom: 'Démo' }), enAnglais)).toBe('HubSpot · Appointment · Démo');
    const workflow = nomDansCampagnes({ famille: 'workflow', nom: 'Relance' });
    expect(nomDeCampagne(workflow, enAnglais)).toBe(workflow);
  });
});
