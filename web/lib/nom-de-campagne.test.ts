import { describe, it, expect } from 'vitest';
import { nomDeCampagne } from './nom-de-campagne';

const enAnglais = (_fr: string, en: string): string => en;
const enFrancais = (fr: string): string => fr;

describe('nomDeCampagne : le nom d’une ligne de Campagnes, dans la langue de la console', () => {
  it('la ligne d’une automation porte le libellé de son automation, traduit ; sa marque et sa suite restent', () => {
    expect(nomDeCampagne('Shopify · commande expédiée · #1002', enAnglais)).toBe('Shopify · Order shipped · #1002');
    expect(nomDeCampagne('Shopify · commande payée · #1002', enAnglais)).toBe('Shopify · Order paid · #1002');
    expect(nomDeCampagne('Shopify · panier abandonné', enAnglais)).toBe('Shopify · Abandoned checkout');
    expect(nomDeCampagne('WooCommerce · commande payée · #57', enAnglais)).toBe('WooCommerce · Order paid · #57');
    expect(nomDeCampagne('HubSpot · étape · Devis envoyé', enAnglais)).toBe('HubSpot · Deal stage · Devis envoyé');
    expect(nomDeCampagne('HubSpot · rendez-vous · Démo', enAnglais)).toBe('HubSpot · Appointment · Démo');
  });

  it('en français, le nom reste celui de la base, à la lettre', () => {
    for (const nom of ['Shopify · commande expédiée · #1002', 'Shopify · panier abandonné', 'WooCommerce · commande payée · #57', 'HubSpot · étape · Devis envoyé']) {
      expect(nomDeCampagne(nom, enFrancais)).toBe(nom);
    }
  });

  it('🔴 un nom que le serveur n’a pas posé ainsi reste tel quel : une saisie, un envoi de l’API, un workflow HubSpot, un segment qui ne fait que commencer pareil', () => {
    for (const nom of [
      'Soldes d’hiver', 'Commande expédiée', '[API] bienvenue', 'Shopify · soldes', 'HubSpot · workflow 12345',
      'HubSpot · workflow · Relance', 'Shopify · commande expédiée en retard', 'Boutique Shopify · commande payée · #1',
    ]) {
      expect(nomDeCampagne(nom, enAnglais)).toBe(nom);
    }
  });
});
