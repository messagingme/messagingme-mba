import { describe, it, expect } from 'vitest';
import { nomDuScenario } from './scenarios';

const enAnglais = (_fr: string, en: string): string => en;
const enFrancais = (fr: string): string => fr;

describe('nomDuScenario : le nom d’un scénario, dans la langue de la console', () => {
  it('le scénario d’une automation Shopify ou WooCommerce porte le libellé de son automation, traduit', () => {
    expect(nomDuScenario({ name: 'Commande expédiée', rayon: 'shopify' }, enAnglais)).toBe('Order shipped');
    expect(nomDuScenario({ name: 'Panier abandonné avec agent IA', rayon: 'shopify' }, enAnglais)).toBe('Abandoned checkout with AI agent');
    expect(nomDuScenario({ name: 'Commande payée', rayon: 'woocommerce' }, enAnglais)).toBe('Order paid');
    expect(nomDuScenario({ name: 'Commande expédiée', rayon: 'shopify' }, enFrancais)).toBe('Commande expédiée');
  });

  it('🔴 un nom SAISI ne se traduit jamais : une copie, un scénario du Builder du même nom, une ligne HubSpot', () => {
    expect(nomDuScenario({ name: 'Commande expédiée (copie)', rayon: 'shopify' }, enAnglais)).toBe('Commande expédiée (copie)');
    expect(nomDuScenario({ name: 'Commande expédiée', rayon: 'general' }, enAnglais)).toBe('Commande expédiée');
    expect(nomDuScenario({ name: 'Commande expédiée' }, enAnglais)).toBe('Commande expédiée');
    expect(nomDuScenario({ name: 'Commande expédiée', rayon: 'hubspot' }, enAnglais)).toBe('Commande expédiée');
  });
});
