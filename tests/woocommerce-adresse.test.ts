import { describe, it, expect } from 'vitest';
import { adresseBoutique } from '../src/woocommerce/adresse';

/**
 * L'adresse canonique d'une boutique WooCommerce (plan 2026-12-05, lot 1, tâche 2 ; cas 4 de « À surveiller ») : ce qu'on
 * garde et sur quoi chaque appel se construit. Elle vient du client : un hôte interne est refusé AVANT tout appel.
 */
describe('adresseBoutique', () => {
  it('rend la forme canonique : https, hôte en minuscules, sans barre finale, sans requête ni fragment', () => {
    expect(adresseBoutique('https://Boutique.Exemple.FR/')).toBe('https://boutique.exemple.fr');
    expect(adresseBoutique('  boutique.exemple.fr  ')).toBe('https://boutique.exemple.fr');
    expect(adresseBoutique('https://boutique.exemple.fr/?utm_source=x#haut')).toBe('https://boutique.exemple.fr');
  });

  it('passe http en https : seul HTTPS est accepté, la sonde dit ensuite si la boutique répond', () => {
    expect(adresseBoutique('http://boutique.exemple.fr')).toBe('https://boutique.exemple.fr');
    expect(adresseBoutique('HTTP://boutique.exemple.fr')).toBe('https://boutique.exemple.fr');
  });

  it('garde le sous-dossier d’un WordPress installé sous un chemin, et retire l’adresse de l’admin ou de l’API', () => {
    expect(adresseBoutique('https://exemple.fr/boutique/')).toBe('https://exemple.fr/boutique');
    expect(adresseBoutique('https://exemple.fr/boutique/wp-admin/admin.php?page=wc-settings')).toBe('https://exemple.fr/boutique');
    expect(adresseBoutique('https://exemple.fr/wp-json/wc/v3')).toBe('https://exemple.fr');
    expect(adresseBoutique('https://exemple.fr/wp-login.php')).toBe('https://exemple.fr');
  });

  it('🔴 refuse un hôte interne, un port, des identifiants, un autre schéma, un texte qui n’est pas une adresse', () => {
    for (const brut of [
      'https://localhost', 'https://127.0.0.1', 'https://10.0.0.4/boutique', 'https://192.168.1.10', 'https://169.254.169.254',
      'https://boutique.local', 'https://exemple.fr:8443', 'https://moi:secret@exemple.fr', 'ftp://exemple.fr',
      'javascript:alert(1)', 'pas une adresse', 'exemple', '', '   ',
    ]) {
      expect(adresseBoutique(brut), brut).toBeNull();
    }
    expect(adresseBoutique(42)).toBeNull();
    expect(adresseBoutique(null)).toBeNull();
  });

  it('refuse une adresse plus longue que la colonne (300 caractères)', () => {
    expect(adresseBoutique(`https://exemple.fr/${'a'.repeat(280)}`)).toBe(`https://exemple.fr/${'a'.repeat(280)}`);
    expect(adresseBoutique(`https://exemple.fr/${'a'.repeat(290)}`)).toBeNull();
  });
});
