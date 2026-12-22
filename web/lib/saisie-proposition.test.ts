import { describe, expect, it } from 'vitest';
import { BORNES, casNeuf, type ReglagesPage } from './partage/proposition';
import { aEnvoyer, carteTropLongue, ecrireNombre, enMicroEur, idNeuf, illisible, lireNombre, titreDeFichier } from './saisie-proposition';

const reglages = (sur: Partial<ReglagesPage> = {}): ReglagesPage => ({
  format: 1,
  calendrier: { dureeTotale: 6, miseEnPlace: 3, debut: '2027-02' },
  miseEnPlace: { cartes: [], prixJourneeMicroEur: null, joursParSemaine: null, options: [], formation: null },
  licence: {
    prixMensuelMicroEur: null, utilisateursInclus: null, prixUtilisateurMicroEur: null, conversationsIncluses: null, tranche: null,
    prixTrancheMicroEur: null, heuresCsmIncluses: null, prixHeureCsmMicroEur: null, jetonsInclusMicroEur: null, jetonsParTrancheMicroEur: null,
  },
  messages: { prixMarketingMicroEur: null, prixUtilityMicroEur: null, prixServiceMicroEur: null, gratuitsParMois: null },
  cas: [casNeuf('cas1')],
  documentsRssi: true,
  ...sur,
});

describe('un nombre tapé dans « Pages devis »', () => {
  it.each([
    ['750,50', 750.5], ['750.5', 750.5], ['1,', 1], [',5', 0.5], ['20 000', 20_000], ['20\u202f000', 20_000], ['0', 0], [' 12 500,5 ', 12_500.5],
    // « 1 000 », écrit par le champ lui-même, corrigé sur place en « 10 000 » : son espace est restée après le 1.
    ['1\u202f0000', 10_000],
  ])('« %s » se lit %s', (tape, lu) => { expect(lireNombre(tape, BORNES.prix)).toBe(lu); });

  it('🔴 un champ vide n’est pas zéro : un prix oublié partirait gratuit', () => {
    expect(lireNombre('', BORNES.prix)).toBeNull();
    expect(lireNombre('   ', BORNES.prix)).toBeNull();
  });

  it.each(['1.100', '1,100', 'abc', '-1', '12 €', '1,2,3', '.', '100001', '1e3', '12 50', '1 1000', '1 23', '100\t20', '10\t200'])(
    '🔴 « %s » en euros ne se lit pas : jamais un autre montant à la place', (tape) => {
      expect(lireNombre(tape, BORNES.prix)).toBeNaN();
    });

  it('🔴 « 20.000 » personnes n’en fait pas vingt', () => {
    expect(lireNombre('20.000', BORNES.volumeAnnuel)).toBeNaN();
    expect(lireNombre('20 000', BORNES.volumeAnnuel)).toBe(20_000);
  });

  it('ce qui s’affiche se relit à l’identique, jusqu’au plus petit prix de Meta', () => {
    for (const [n, borne] of [[0.0712, BORNES.prixMessage], [0.000001, BORNES.prixMessage], [750.5, BORNES.prix], [20_000, BORNES.volumeAnnuel]] as const) {
      expect(lireNombre(ecrireNombre(n), borne)).toBe(n);
    }
    expect(ecrireNombre(0.0712)).toBe('0,0712');
    expect(ecrireNombre(null)).toBe('');
  });

  it('des euros aux micro-euros, sans perdre un millionième ; vide et illisible le restent', () => {
    expect(enMicroEur(0.0712)).toBe(71_200);
    expect(enMicroEur(750.5)).toBe(750_500_000);
    expect(enMicroEur(1.005)).toBe(1_005_000);
    expect(enMicroEur(null)).toBeNull();
    expect(enMicroEur(Number.NaN)).toBeNaN();
  });
});

it('le titre d’un document se tire du nom de son fichier, et reste lisible', () => {
  expect(titreDeFichier('Politique_de_sécurité.pdf')).toBe('Politique de sécurité');
  expect(titreDeFichier('  PCA-PRA__v1.0 .PDF')).toBe('PCA-PRA v1.0');
  // Certains Mac rangent « é » en deux signes : le titre est cherché et affiché en un seul.
  expect(titreDeFichier('Proce\u0301dure.pdf')).toBe('Procédure');
  expect(titreDeFichier(`${'x'.repeat(300)}.pdf`)).toHaveLength(160);
  expect(titreDeFichier('.pdf')).toBe('Document');
});

describe('le formulaire avant l’envoi', () => {
  it('🔴 un champ illisible se voit, où qu’il soit : `JSON.stringify` l’enverrait comme « pas rempli »', () => {
    expect(illisible(reglages())).toBe(false);
    expect(illisible(reglages({ cas: [{ ...casNeuf('cas1'), volumeAnnuel: Number.NaN }] }))).toBe(true);
    const r = reglages();
    r.licence.prixMensuelMicroEur = Number.NaN;
    expect(illisible(r)).toBe(true);
  });

  it('la mise en place laisse toujours un mois d’exploitation, sans perdre ce qu’on avait choisi avant de raccourcir', () => {
    const r = reglages({ calendrier: { dureeTotale: 2, miseEnPlace: 3, debut: '2027-02' } });
    expect(aEnvoyer(r).calendrier.miseEnPlace).toBe(1);
    expect(r.calendrier.miseEnPlace).toBe(3);
  });

  it('une carte que l’API refuserait se voit avant l’envoi ; ses lignes vides ne comptent pas', () => {
    const points = (n: number) => Array.from({ length: n }, (_, i) => `Point ${i}`);
    expect(carteTropLongue({ titre: '', points: [...points(12), '', ' '] })).toBe(false);
    expect(carteTropLongue({ titre: '', points: points(13) })).toBe(true);
    expect(carteTropLongue({ titre: '', points: [` ${'x'.repeat(600)} `] })).toBe(false);
    expect(carteTropLongue({ titre: '', points: ['x'.repeat(601)] })).toBe(true);
  });

  it('une ligne par point : les lignes vides et les espaces de trop ne partent pas', () => {
    const r = reglages();
    r.miseEnPlace.cartes = [{ titre: ' Cadrage ', points: ['Réunion ', '', '  ', 'Atelier'] }];
    expect(aEnvoyer(r).miseEnPlace.cartes).toEqual([{ titre: 'Cadrage', points: ['Réunion', 'Atelier'] }]);
    expect(r.miseEnPlace.cartes[0]!.points).toHaveLength(4);
  });

  it('un cas ou une option ajoutés prennent un identifiant que l’API accepte, jamais deux fois le même', () => {
    const ids = Array.from({ length: 200 }, idNeuf);
    expect(new Set(ids).size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]{1,24}$/);
  });
});
