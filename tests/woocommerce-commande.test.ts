import { describe, it, expect } from 'vitest';
import {
  automationsDues, dateWoo, detailsDeCommandeWoo, idCommandeWoo, lignesDeCommandeWoo, lireCommandeWoo, telephoneDeCommandeWoo,
  valeursDeLaCommande, type CommandeWoo,
} from '../src/woocommerce/commande';
import { DONNEES_WOO, TEXTES_PROPOSES_WOO } from '../web/lib/partage/woocommerce-messages';
import { DONNEES_SHOPIFY } from '../web/lib/partage/shopify-messages';

/** Une commande telle que WooCommerce l'envoie (forme mesurée sur la boutique d'essai, valeurs fictives). */
const corps = (x: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 57, number: '57', status: 'processing', currency: 'EUR', total: '42.00', customer_id: 3,
  date_paid_gmt: '2026-12-06T14:00:00', date_completed_gmt: null, date_modified_gmt: '2026-12-06T14:00:01',
  billing: { first_name: 'Camille', last_name: 'Martin', phone: '06 33 92 15 77', country: 'FR', email: 'c@exemple.fr' },
  shipping: { first_name: 'Camille', last_name: 'Martin', phone: '', country: 'FR' },
  line_items: [{ id: 9, name: 'Mug', product_id: 12, variation_id: 0, quantity: 2, sku: 'MUG-1', total: '42.00' }],
  ...x,
});
const lue = (x: Record<string, unknown> = {}): CommandeWoo => lireCommandeWoo(corps(x))!;

describe('lireCommandeWoo', () => {
  it('lit la commande, et rend null sur un corps illisible', () => {
    expect(lue().id).toBe(57);
    expect(lireCommandeWoo(null)).toBeNull();
    expect(lireCommandeWoo('commande')).toBeNull();
    expect(lireCommandeWoo(corps({ id: 'x' }))).toBeNull();
    expect(lireCommandeWoo(corps({ total: undefined }))).toBeNull();
  });

  it('une adresse sous une autre forme qu’un objet est lue comme absente, la commande reste', () => {
    const c = lue({ billing: 'rue', shipping: [1] });
    expect(c.billing).toBeNull();
    expect(c.shipping).toBeNull();
  });
});

describe('🔴 le téléphone (cas 3 du plan)', () => {
  it('un numéro national de facturation, au pays de son adresse, en E.164', () => {
    expect(telephoneDeCommandeWoo(lue())).toBe('+33633921577');
  });

  it('un fixe de facturation est sauté : le mobile de la livraison gagne', () => {
    const c = lue({
      billing: { first_name: 'A', phone: '01 45 00 00 00', country: 'FR' },
      shipping: { first_name: 'A', phone: '07 12 34 56 78', country: 'FR' },
    });
    expect(telephoneDeCommandeWoo(c)).toBe('+33712345678');
  });

  it('aucun téléphone : null (rien ne part, issue sans_telephone)', () => {
    expect(telephoneDeCommandeWoo(lue({ billing: { first_name: 'A', country: 'FR' }, shipping: null }))).toBeNull();
    expect(telephoneDeCommandeWoo(lue({ billing: { first_name: 'A', phone: '01 45 00 00 00', country: 'FR' }, shipping: null }))).toBeNull();
  });
});

describe('🔴 les automations dues', () => {
  const t = Date.parse('2026-12-06T14:00:00Z');

  it('payée : un paiement daté et le statut « En cours »', () => {
    expect(automationsDues(lue())).toEqual([{ automation: 'commande_payee', le: t }]);
  });

  it('« En attente » (virement) n’est pas payée, même avec une date ; « Annulée » non plus', () => {
    expect(automationsDues(lue({ status: 'on-hold', date_paid_gmt: null }))).toEqual([]);
    expect(automationsDues(lue({ status: 'on-hold' }))).toEqual([]);
    expect(automationsDues(lue({ status: 'refunded' }))).toEqual([]);
  });

  it('🔴 le paiement à la livraison (essai réel du lot 3) : « En cours » sans date de paiement, datée par sa création', () => {
    const cree = Date.parse('2026-12-06T13:59:00Z');
    expect(automationsDues(lue({ status: 'processing', date_paid_gmt: null, date_created_gmt: '2026-12-06T13:59:00' })))
      .toEqual([{ automation: 'commande_payee', le: cree }]);
    // « En attente » ne l'est jamais, même datée de sa création ; la date de paiement, quand elle existe, prime.
    expect(automationsDues(lue({ status: 'on-hold', date_paid_gmt: null, date_created_gmt: '2026-12-06T13:59:00' }))).toEqual([]);
    expect(automationsDues(lue({ date_created_gmt: '2026-12-01T10:00:00' }))).toEqual([{ automation: 'commande_payee', le: t }]);
  });

  it('un produit numérique, payé et terminé au même instant : les deux', () => {
    const c = lue({ status: 'completed', date_completed_gmt: '2026-12-06T14:00:00' });
    expect(automationsDues(c)).toEqual([{ automation: 'commande_payee', le: t }, { automation: 'commande_expediee', le: t }]);
  });

  it('terminée sans date de fin : datée par son paiement ; terminée sans paiement daté : expédiée seulement si datée', () => {
    expect(automationsDues(lue({ status: 'completed' }))).toEqual([{ automation: 'commande_payee', le: t }, { automation: 'commande_expediee', le: t }]);
    const fin = Date.parse('2026-12-07T09:00:00Z');
    expect(automationsDues(lue({ status: 'completed', date_paid_gmt: null, date_completed_gmt: '2026-12-07T09:00:00' })))
      .toEqual([{ automation: 'commande_expediee', le: fin }]);
    expect(automationsDues(lue({ status: 'completed', date_paid_gmt: null }))).toEqual([]);
  });

  it('une date GMT se lit en UTC ; une autre forme ne se lit pas', () => {
    expect(dateWoo('2026-12-06T14:00:00')).toBe(t);
    expect(dateWoo('2026-12-06 14:00:00')).toBeNull();
    expect(dateWoo(null)).toBeNull();
  });
});

describe('les données', () => {
  it('prénom de facturation, numéro affiché, montant dans la langue du message', () => {
    expect(valeursDeLaCommande(lue(), 'fr')).toEqual({ first_name: 'Camille', order_number: '#57', order_total: '42,00 €' });
    expect(valeursDeLaCommande(lue(), 'en_US').order_total).toBe('€42.00');
  });

  it('un prénom absent manque (le mot de secours vient après) ; un montant illisible aussi', () => {
    const v = valeursDeLaCommande(lue({ billing: { phone: '0633921577', country: 'FR' }, shipping: null, total: 'gratuit' }), 'fr');
    expect(v).toEqual({ order_number: '#57' });
  });

  it('les données de WooCommerce sont des données de Shopify, et chaque texte proposé n’en demande pas d’autre', () => {
    for (const d of DONNEES_WOO) expect(DONNEES_SHOPIFY).toContain(d);
    for (const textes of Object.values(TEXTES_PROPOSES_WOO)) {
      for (const t of Object.values(textes)) {
        const demandees = [...t.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]);
        expect(demandees.every((d) => (DONNEES_WOO as readonly string[]).includes(d!))).toBe(true);
        expect(t.startsWith('{{')).toBe(false);
        expect(t.trimEnd().endsWith('}}')).toBe(false);
      }
    }
  });
});

describe('la commande sur la fiche', () => {
  it('un identifiant préfixé, ses lignes lisibles, sa date de paiement', () => {
    const c = lue({ line_items: [
      { id: 9, name: 'Mug', product_id: 12, variation_id: 0, quantity: 2, sku: 'MUG-1' },
      { id: 9, name: 'Mug en double', product_id: 12, quantity: 1 },
      { id: 10, name: '', product_id: 13, quantity: 1 },
      { id: 11, name: 'Supprimé', product_id: 0, quantity: 1, sku: '' },
      'illisible',
    ] });
    expect(idCommandeWoo(c)).toBe('wc:57');
    expect(lignesDeCommandeWoo(c)).toEqual({ tronquees: false, lignes: [
      { ligneId: '9', produitId: '12', varianteId: null, sku: 'MUG-1', titre: 'Mug', varianteTitre: null, quantite: 2, carteCadeau: false },
      { ligneId: '11', produitId: null, varianteId: null, sku: null, titre: 'Supprimé', varianteTitre: null, quantite: 1, carteCadeau: false },
    ] });
    const d = detailsDeCommandeWoo(c, 0);
    expect(d.payeeLe.toISOString()).toBe('2026-12-06T14:00:00.000Z');
    expect([d.montant, d.devise, d.test]).toEqual(['42.00', 'EUR', false]);
  });
});
