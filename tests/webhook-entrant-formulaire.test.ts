import { describe, expect, it } from 'vitest';
import { PROFONDEUR_MAX_FORMULAIRE, lireFormulaire } from '../src/webhook-entrant/formulaire';

/**
 * LIRE UN CORPS EN FORMULAIRE COMME UN JSON (décision du 2026-12-04) : les crochets à la façon de PHP, toutes les valeurs
 * en texte, et ce qu'un tiers quelconque ne doit pas pouvoir faire avec ses clés.
 */
describe('lireFormulaire', () => {
  it('un formulaire à plat : chaque clé et sa valeur, décodées (+ et %20 sont des espaces)', () => {
    expect(lireFormulaire('first_name=Marie&phone_number=06+12%2034&total=42.50'))
      .toEqual({ first_name: 'Marie', phone_number: '06 12 34', total: '42.50' });
  });

  it('une clé répétée garde sa dernière valeur, comme en PHP', () => {
    expect(lireFormulaire('a=1&a=2')).toEqual({ a: '2' });
  });

  it('🔴 les crochets : des objets, des listes par indice et par ajout, à toute profondeur bornée', () => {
    expect(lireFormulaire('billing[phone]=0612&billing[address][city]=Lyon')).toEqual({
      billing: { phone: '0612', address: { city: 'Lyon' } },
    });
    expect(lireFormulaire('items[0][name]=Pull&items[0][qty]=2&items[1][name]=Bonnet'))
      .toEqual({ items: [{ name: 'Pull', qty: '2' }, { name: 'Bonnet' }] });
    expect(lireFormulaire('tags[]=a&tags[]=b')).toEqual({ tags: ['a', 'b'] });
    expect(lireFormulaire('fields%5Bemail%5D%5Bvalue%5D=a%40b.fr')).toEqual({ fields: { email: { value: 'a@b.fr' } } });
  });

  it('🔴 une clé dangereuse est ignorée, et le prototype des objets reste intact', () => {
    const lu = lireFormulaire('__proto__[pollue]=1&a[__proto__][pollue]=1&constructor[prototype][pollue]=1&b=2');
    expect(lu).toEqual({ b: '2' });
    expect(({} as Record<string, unknown>).pollue).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'pollue')).toBe(false);
  });

  it('🔴 aucune liste creuse : un indice qui laisserait un trou est ignoré (sa liste reste vide)', () => {
    const lu = lireFormulaire('a[999999]=1');
    expect(lu).toEqual({ a: [] });
    expect(JSON.stringify(lu).length).toBeLessThan(20);
    expect(lireFormulaire('a[0]=x&a[5]=y')).toEqual({ a: ['x'] });
  });

  it('une clé trop profonde, illisible ou contradictoire est ignorée, sans lever', () => {
    const profonde = `a${'[b]'.repeat(PROFONDEUR_MAX_FORMULAIRE)}=1`;
    expect(lireFormulaire(profonde)).toEqual({});
    expect(lireFormulaire('[x]=1&a]b=2&c[=3')).toEqual({});
    // Une clé nommée dans une liste, un ajout dans un objet : ignorés, le reste est gardé.
    expect(lireFormulaire('l[0]=x&l[nom]=y&o[k]=1&o[]=2')).toEqual({ l: ['x'], o: { k: '1' } });
    expect(() => lireFormulaire('%E0%A4%A=1&%=2')).not.toThrow();
  });

  it('un corps vide donne un objet vide', () => {
    expect(lireFormulaire('')).toEqual({});
  });
});
