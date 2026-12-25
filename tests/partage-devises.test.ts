import { describe, expect, it } from 'vitest';
import { DEVISES, deviseDuPays, prixLisible, TARIFS_HT, type Devise } from '../web/lib/partage/devises';
import { LANGUES } from '../web/lib/partage/langues';
import {
  PRIX_BUSINESS_HT_CENTIMES, PRIX_PACK_CONTACTS_HT_CENTIMES, PRIX_PRO_HT_CENTIMES, PRIX_SIEGE_BUSINESS_HT_CENTIMES,
  PRIX_SIEGE_HT_CENTIMES, PRIX_SOLO_HT_CENTIMES,
} from '../src/offres/offres';
import { PRIX_NUMERO_HT_CENTIMES } from '../src/stripe/abonnement';
import { PRIX_OPTION_WA_HT_CENTIMES } from '../src/stripe/option-credit-whatsapp';

/** La grille validée par Julien le 2026-12-25, en unités par mois : recopiée ICI exprès, une faute de frappe dans la table se voit. */
const VALIDEE: Record<Devise, number[]> = {
  eur: [15, 49, 15, 20, 3.5, 30, 349, 10],
  usd: [19, 59, 19, 24, 4.5, 36, 419, 12],
  gbp: [14, 45, 14, 18, 3.5, 27, 319, 9],
  brl: [99, 329, 99, 135, 23, 199, 2299, 69],
  try: [899, 2990, 899, 1190, 219, 1790, 20990, 599],
};
const ARTICLES = ['solo', 'pro', 'siege', 'packContacts', 'numero', 'ligneCredit', 'business', 'siegeBusiness'] as const;
/** Le plus défavorable, pour nous, des trois cours de la BCE du plan (31 déc. 2025, 26 juin et 18 déc. 2026). */
const PIRE_COURS: Record<Devise, number> = { eur: 1, usd: 1.175, gbp: 0.8726, brl: 6.4364, try: 55.0372 };

describe('la grille des prix par devise', () => {
  it.each(DEVISES)('%s : les prix par mois sont ceux que Julien a validés', (d) => {
    expect(ARTICLES.map((a) => TARIFS_HT[d][a].mois / 100)).toEqual(VALIDEE[d]);
  });

  it.each(DEVISES)('%s : dix mois pour l’année, douze pour les contacts', (d) => {
    for (const a of ['solo', 'pro', 'siege'] as const) expect(TARIFS_HT[d][a].an).toBe(TARIFS_HT[d][a].mois * 10);
    expect(TARIFS_HT[d].packContacts.an).toBe(TARIFS_HT[d].packContacts.mois * 12);
  });

  it.each(DEVISES.filter((d) => d !== 'eur'))('%s : chaque prix rapporte au moins son équivalent en euros, 2 %% de conversion ôtés', (d) => {
    for (const a of ARTICLES) expect((TARIFS_HT[d][a].mois / PIRE_COURS[d]) * 0.98, a).toBeGreaterThanOrEqual(TARIFS_HT.eur[a].mois);
  });

  it('les prix en euros du serveur n’ont pas bougé', () => {
    expect(PRIX_SOLO_HT_CENTIMES).toEqual({ mois: 1500, an: 15000 });
    expect(PRIX_PRO_HT_CENTIMES).toEqual({ mois: 4900, an: 49000 });
    expect(PRIX_SIEGE_HT_CENTIMES).toEqual({ mois: 1500, an: 15000 });
    expect(PRIX_PACK_CONTACTS_HT_CENTIMES).toEqual({ mois: 2000, an: 24000 });
    expect(PRIX_BUSINESS_HT_CENTIMES).toEqual({ mois: 34900 });
    expect(PRIX_SIEGE_BUSINESS_HT_CENTIMES).toEqual({ mois: 1000 });
    expect(PRIX_NUMERO_HT_CENTIMES).toBe(350);
    expect(PRIX_OPTION_WA_HT_CENTIMES).toBe(3000);
  });
});

describe('la devise d’un pays', () => {
  it.each([
    ['eur', 'FR DE BG HR CH SE NO DK PL RO MC XK RE NC MA TN SN CI CM KM'],
    ['gbp', 'GB JE GG IM'],
    ['brl', 'BR'],
    ['try', 'TR'],
    ['usd', 'US CA MX IN AE SA AU NG ZA JP DZ AR'],
  ] as const)('%s : %s', (devise, pays) => {
    for (const p of pays.split(' ')) expect(deviseDuPays(p), p).toBe(devise);
  });

  it('un pays inconnu ou illisible reste en euros', () => {
    for (const p of [null, undefined, '', '  ', 'FRA', '1']) expect(deviseDuPays(p)).toBe('eur');
    expect(deviseDuPays(' tr ')).toBe('try');
  });
});

describe('un prix lisible', () => {
  const lu = (s: string): string => s.replace(/[\u00a0\u202f]/g, ' ');

  it('les centimes seulement s’il y en a, et le dollar qui dit lequel hors de l’anglais', () => {
    expect(lu(prixLisible(1500, 'eur', 'fr'))).toBe('15 €');
    expect(lu(prixLisible(350, 'eur', 'fr'))).toBe('3,50 €');
    expect(lu(prixLisible(450, 'usd', 'fr'))).toBe('4,50 $US');
    expect(prixLisible(5900, 'usd', 'en')).toBe('$59');
    expect(lu(prixLisible(299000, 'try', 'fr'))).toBe('2 990 ₺');
    expect(prixLisible(299000, 'try', 'tr')).toBe('₺2.990');
    expect(lu(prixLisible(9900, 'brl', 'pt'))).toBe('R$ 99');
    expect(prixLisible(4500, 'gbp', 'en')).toBe('£45');
  });

  it('se lit dans chaque langue et chaque devise, sans code à trois lettres pour la livre turque', () => {
    for (const l of LANGUES) {
      for (const d of DEVISES) expect(prixLisible(TARIFS_HT[d].pro.mois, d, l), `${l} ${d}`).toMatch(/\d/);
      expect(prixLisible(TARIFS_HT.try.pro.mois, 'try', l), l).toContain('₺');
    }
  });
});
