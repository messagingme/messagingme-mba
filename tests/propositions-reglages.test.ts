import { describe, it, expect } from 'vitest';
import { identiteSchema, reglagesDeZero, reglagesSchema } from '../src/propositions/reglages';
import {
  adresseProposee, calculer, hypothesesDeDepart, manquesAvantMiseEnLigne, sirenValide, type ReglagesPage,
} from '../web/lib/partage/proposition';
import { GRILLE_META_FRANCE } from '../web/lib/partage/grille-meta-france';
import { reglagesInventes } from './propositions-fausses';

/**
 * CE QUE `/ops` PEUT ENREGISTRER D'UNE PAGE DE PROPOSITION. Un brouillon a le droit d'être incomplet (`null`), jamais d'être
 * faux : une valeur de départ hors des bornes du calcul afficherait un total qui ne suit pas ce que l'équipe a tapé.
 */
const avec = (retoucher: (r: ReglagesPage) => void): ReglagesPage => { const r = reglagesInventes(); retoucher(r); return r; };
const accepte = (r: unknown): boolean => reglagesSchema.safeParse(r).success;

describe('les réglages d’une page', () => {
  it('une page complète est rendue telle quelle', () => {
    expect(reglagesSchema.parse(reglagesInventes())).toEqual(reglagesInventes());
  });

  it('🔴 « de zéro » : les textes habituels, les prix de Meta en France, 92 % de délivrance, et aucun prix à nous', () => {
    const r = reglagesDeZero(new Date('2027-11-30T23:30:00Z'));
    expect(accepte(r)).toBe(true);
    expect(r.calendrier).toEqual({ dureeTotale: 6, miseEnPlace: 3, debut: '2028-01' });
    expect(r.messages).toEqual({
      prixMarketingMicroEur: GRILLE_META_FRANCE.prix.marketing, prixUtilityMicroEur: GRILLE_META_FRANCE.prix.utility,
      prixServiceMicroEur: GRILLE_META_FRANCE.prix.service, gratuitsParMois: 1000,
    });
    expect(r.cas.map((c) => [c.delivrance, c.volumeAnnuel])).toEqual([[92, null]]);
    expect(r.miseEnPlace.cartes.length).toBeGreaterThan(0);
    expect(Object.values(r.licence).every((v) => v === null)).toBe(true);
    expect(calculer(r, hypothesesDeDepart(r)).totalMicroEur).toBe(0);
    expect(manquesAvantMiseEnLigne({ siren: null, reglages: r })).toContain('le prix de la licence par mois');
  });

  it('le mois de départ d’une page « de zéro » est le mois suivant, à l’heure de Paris', () => {
    expect(reglagesDeZero(new Date('2027-05-31T21:59:00Z')).calendrier.debut).toBe('2027-06');
    expect(reglagesDeZero(new Date('2027-05-31T22:01:00Z')).calendrier.debut).toBe('2027-07');
  });

  it.each<[string, (r: ReglagesPage) => void]>([
    ['deux options au même identifiant', (r) => { r.miseEnPlace.options.push({ ...r.miseEnPlace.options[0]! }); }],
    ['deux cas d’usage au même identifiant', (r) => { r.cas[1]!.id = r.cas[0]!.id; }],
    ['un identifiant qui n’en est pas un', (r) => { r.cas[0]!.id = '__proto__'; }],
    ['un prix négatif', (r) => { r.licence.prixMensuelMicroEur = -1; }],
    ['un prix qui n’est pas en micro-euros entiers', (r) => { r.miseEnPlace.prixJourneeMicroEur = 100.5; }],
    ['un taux au-delà de 100 %', (r) => { r.cas[0]!.delivrance = 101; }],
    ['un volume au-delà de la borne du calcul', (r) => { r.cas[0]!.volumeAnnuel = 5_000_001; }],
    ['trois décimales, que le calcul arrondirait', (r) => { r.miseEnPlace.joursParSemaine = 0.125; }],
    ['plus de jours que de jours ouvrés', (r) => { r.miseEnPlace.options[0]!.joursParSemaine = 5.5; }],
    ['un mois de départ qui n’existe pas', (r) => { r.calendrier.debut = '2027-13'; }],
    ['une mise en place aussi longue que le projet', (r) => { r.calendrier.miseEnPlace = r.calendrier.dureeTotale; }],
    ['un caractère que la base refuse', (r) => { r.cas[0]!.nom = 'Promo\u0000'; }],
    ['une moitié d’émoji, que la base refuse aussi', (r) => { r.miseEnPlace.cartes[0]!.points[0] = '\ud83d'; }],
    ['un autre format de document', (r) => { (r as { format: number }).format = 2; }],
  ])('🔴 refuse %s', (_quoi, retoucher) => {
    expect(accepte(avec(retoucher))).toBe(false);
  });

  it('🔴 refuse une clé inconnue, à tous les étages', () => {
    expect(accepte({ ...reglagesInventes(), remise: 10 })).toBe(false);
    expect(accepte(avec((r) => { (r.licence as Record<string, unknown>).remise = 10; }))).toBe(false);
    expect(accepte(avec((r) => { (r.cas[0] as unknown as Record<string, unknown>).prix = 10; }))).toBe(false);
  });

  it('un demi-centime par message, une demi-heure de CSM et une page sans formation sont permis', () => {
    expect(accepte(avec((r) => {
      r.messages.prixUtilityMicroEur = 5000; r.licence.heuresCsmIncluses = 0.5; r.miseEnPlace.formation = null;
    }))).toBe(true);
  });
});

describe('l’identité d’une page', () => {
  const identite = (x: object = {}) => identiteSchema.safeParse({ entreprise: 'Exemple & Fils', nom: 'exemple-fils', siren: null, site: null, ...x });

  it('nettoie ce qui se tape avec des espaces', () => {
    expect(identite({ entreprise: '  Exemple  &\nFils ', siren: '732 829 320', site: ' www.exemple.fr ' }).data).toEqual({
      entreprise: 'Exemple & Fils', nom: 'exemple-fils', siren: '732829320', site: 'https://www.exemple.fr/',
    });
    expect(identite({ siren: '  ', site: '' }).data).toMatchObject({ siren: null, site: null });
  });

  it.each(['Exemple', 'exemple--fils', '-exemple', 'exemple-', 'e', 'x'.repeat(41), 'exemple/fils', 'exemple fils', 'été', ''])(
    'refuse l’adresse « %s »', (nom) => { expect(identite({ nom }).success).toBe(false); });

  it.each(['732829321', '73282932', '7328293200', 'abcdefghi'])('refuse le SIREN « %s »', (siren) => {
    expect(identite({ siren }).success).toBe(false);
  });

  it.each(['http://localhost/', 'http://127.0.0.1/', 'ftp://exemple.fr', 'exemple', 'javascript:alert(1)'])(
    'refuse le site « %s »', (site) => { expect(identite({ site }).success).toBe(false); });

  it('refuse un site que l’encodage de ses accents rend trop long pour la base', () => {
    expect(identite({ site: `https://exemple.fr/${'é'.repeat(200)}` }).success).toBe(false);
  });

  it('refuse un nom d’entreprise vide, trop long, ou une clé inconnue', () => {
    expect(identite({ entreprise: ' ' }).success).toBe(false);
    expect(identite({ entreprise: 'x'.repeat(121) }).success).toBe(false);
    expect(identite({ statut: 'en_ligne' }).success).toBe(false);
  });
});

describe('le SIREN', () => {
  it('sa clé de contrôle attrape un chiffre faux et deux chiffres inversés', () => {
    expect(sirenValide('732829320')).toBe(true);
    expect(sirenValide('732829330')).toBe(false);
    expect(sirenValide('738229320')).toBe(false);
  });
});

describe('l’adresse proposée depuis le nom de l’entreprise', () => {
  it.each([
    ['Exemple & Fils', 'exemple-fils'],
    ['  L’Œuvre d’Été ', 'l-oeuvre-d-ete'],
    ['SOCIÉTÉ <Test>', 'societe-test'],
    ['日本', ''],
    [`${'Très longue '.repeat(5)}SA`, 'tres-longue-tres-longue-tres-longue-tres'],
  ])('« %s » donne « %s »', (entreprise, attendue) => {
    expect(adresseProposee(entreprise)).toBe(attendue);
  });
});
