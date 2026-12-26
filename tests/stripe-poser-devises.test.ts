import { describe, expect, it } from 'vitest';
import { estPret, poser, relever } from '../scripts/stripe/poser-devises';
import type { TransportStripe } from '../src/stripe/client';
import { DEVISES, TARIFS_HT } from '../web/lib/partage/devises';

/**
 * L'OUTIL QUI POSE NOS PRIX PAR DEVISE CHEZ STRIPE. Un montant posé ne se change plus : il ne pose donc que ce qui manque, au
 * montant de la grille et taxe en sus, et s'arrête sur ce qu'il ne reconnaît pas.
 */
type Options = Record<string, { unit_amount?: number; amount_off?: number; tax_behavior?: string }>;
interface PrixFaux { id: string; unit_amount: number; recurring: { interval: string; interval_count: number }; product: { name: string }; tax_behavior: string; currency_options: Options }
const E = TARIFS_HT.eur;

function faux(o: { sans?: string } = {}) {
  const ligne = (id: string, unit_amount: number, interval: string): PrixFaux =>
    ({ id: `price_${id}`, unit_amount, recurring: { interval, interval_count: 1 }, product: { name: id }, tax_behavior: 'exclusive', currency_options: { eur: { unit_amount, tax_behavior: 'exclusive' } } });
  const prix = [
    ligne('solo_mois', E.solo.mois, 'month'), ligne('solo_an', E.solo.an, 'year'), ligne('pro_mois', E.pro.mois, 'month'), ligne('pro_an', E.pro.an, 'year'),
    ligne('siege_mois', E.siege.mois, 'month'), ligne('siege_an', E.siege.an, 'year'), ligne('pack_mois', E.packContacts.mois, 'month'), ligne('pack_an', E.packContacts.an, 'year'),
    ligne('numero', E.numero.mois, 'month'), ligne('ligne', E.ligneCredit.mois, 'month'), ligne('hors_grille', 77_700, 'month'),
  ].filter((p) => p.id !== `price_${o.sans}`);
  const bons = [
    { id: 'BON', name: 'Numéro', amount_off: 350, currency: 'eur', duration: 'once', valid: true, currency_options: {} as Options },
    { id: 'PROMO', name: 'Autre', amount_off: 1000, currency: 'eur', duration: 'once', valid: true, currency_options: {} as Options },
  ];
  const ecrits: Array<[string, Record<string, string>]> = [];
  const transport: TransportStripe = {
    async get(url) {
      const u = new URL(url);
      const tout: Array<{ id: string }> = u.pathname === '/v1/prices' ? prix : bons;
      // Deux par page : la suite se lit aussi.
      const debut = tout.findIndex((x) => x.id === u.searchParams.get('starting_after')) + 1;
      return { status: 200, json: { data: tout.slice(debut, debut + 2), has_more: debut + 2 < tout.length } };
    },
    async post(url, corps) {
      const [, , quoi, id] = new URL(url).pathname.split('/');
      const champs = Object.fromEntries(new URLSearchParams(corps));
      ecrits.push([`${quoi}/${id}`, champs]);
      const cible = (quoi === 'prices' ? prix : bons).find((x) => x.id === id)!;
      for (const [k, v] of Object.entries(champs)) {
        const [, d, c] = /^currency_options\[(\w+)\]\[(\w+)\]$/.exec(k)!;
        (cible.currency_options[d!] ??= {})[c as 'unit_amount'] = (c === 'tax_behavior' ? v : Number(v)) as number;
      }
      return { status: 200, json: cible };
    },
    async delete() { throw new Error('jamais'); },
  };
  return { a: { transport, cle: 'rk_test_x' }, prix, bons, ecrits };
}
const poserTout = async (f: ReturnType<typeof faux>): Promise<void> => { for (const o of (await relever(f.a)).objets) await poser(f.a, o); };

describe('poser les devises chez Stripe', () => {
  it('🔴 les dix prix et le bon prennent les montants de la grille, taxe en sus ; ni l’euro ni un prix hors grille ne sont écrits', async () => {
    const f = faux();
    expect(estPret(await relever(f.a))).toBe(false);
    await poserTout(f);
    expect(f.ecrits).toHaveLength(11);
    expect(f.ecrits.flatMap(([, c]) => Object.keys(c)).filter((k) => k.includes('[eur]'))).toEqual([]);
    const pro = f.prix.find((p) => p.id === 'price_pro_an')!.currency_options;
    for (const d of DEVISES) expect(pro[d], d).toEqual({ unit_amount: TARIFS_HT[d].pro.an, tax_behavior: 'exclusive' });
    expect(f.bons[0]!.currency_options.try).toEqual({ amount_off: TARIFS_HT.try.numero.mois });
    expect(f.bons[1]!.currency_options).toEqual({});
    expect(f.prix.find((p) => p.id === 'price_hors_grille')!.currency_options.try).toBeUndefined();
    expect(estPret(await relever(f.a))).toBe(true);
  });

  it('🔴 rejoué, il n’écrit plus rien ; interrompu, il ne pose que la devise qui manque', async () => {
    const f = faux();
    await poserTout(f);
    f.ecrits.length = 0;
    await poserTout(f);
    expect(f.ecrits).toEqual([]);
    delete f.prix[0]!.currency_options.gbp;
    await poserTout(f);
    expect(f.ecrits).toEqual([['prices/price_solo_mois', { 'currency_options[gbp][unit_amount]': '1400', 'currency_options[gbp][tax_behavior]': 'exclusive' }]]);
  });

  it('🔴 un montant ou une taxe posés autrement, un prix absent : pas prêt, et c’est dit', async () => {
    const f = faux();
    await poserTout(f);
    f.prix[2]!.currency_options.usd!.unit_amount = 4900;
    f.prix[3]!.currency_options.brl!.tax_behavior = 'unspecified';
    const r = await relever(f.a);
    expect(r.objets.flatMap((o) => o.faux)).toEqual(['usd posé à 4900 au lieu de 5900', 'brl : taxe « unspecified » au lieu de « en sus »']);
    expect(estPret(r)).toBe(false);
    // Le Solo et l'utilisateur en plus ont le même prix : il en faut deux, un seul ne suffit pas.
    expect((await relever(faux({ sans: 'siege_mois' }).a)).absents).toEqual(['siege, 15 € par mois']);
  });

  it('🔴 le compte sert à d’autres activités : un prix de trop au même montant se dit, et écarté il n’est jamais écrit', async () => {
    const f = faux();
    expect((await relever(f.a)).enTrop).toEqual([]);
    f.prix.push({ ...f.prix[0]!, id: 'plan_autre_activite', product: { name: 'Une autre activité' }, currency_options: {} });
    f.bons.push({ ...f.bons[0]!, id: 'AUTRE', currency_options: {} });
    expect((await relever(f.a)).enTrop).toEqual(['1 prix de trop à 15 € par mois', '1 bon de trop à 3,50 €']);
    const r = await relever(f.a, new Set(['plan_autre_activite', 'AUTRE']));
    expect(r.enTrop).toEqual([]);
    expect(r.absents).toEqual([]);
    for (const o of r.objets) await poser(f.a, o);
    expect(f.ecrits.map(([id]) => id).filter((id) => /autre/i.test(id))).toEqual([]);
    expect(f.ecrits).toHaveLength(11);
    // Écarter un prix à nous par erreur se voit : l'article devient introuvable, et le script s'arrête sans écrire.
    expect((await relever(f.a, new Set(['price_pro_an', 'plan_autre_activite', 'AUTRE']))).absents).toEqual(['pro, 490 € par an']);
  });

  it('un refus de Stripe s’arrête sans dire la clé', async () => {
    const f = faux();
    f.a.transport.get = async () => ({ status: 401, json: { error: { message: `Clé refusée : ${'rk'}_live_${'x'.repeat(8)}` } } });
    await expect(relever(f.a)).rejects.toThrow('Stripe refuse (401) : Clé refusée : [clé]');
  });
});
