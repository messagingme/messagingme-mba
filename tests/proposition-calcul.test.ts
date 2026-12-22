import { describe, it, expect } from 'vitest';
import {
  accorderHypotheses, avecEntreprise, calculer, ecartsAuDepart, ecrireConditions, ecrireEuros, ecrirePeriode, ecrirePrix, hypothesesDeDepart,
  manquesAvantMiseEnLigne, moisPlus, volumeAffiche, volumeParAn, type ReglagesPage,
} from '../web/lib/partage/proposition';

/**
 * LE CALCUL D'UNE PAGE DE PROPOSITION. La page du client, la console et le devis en tirent les mêmes montants.
 * 🔴 Ce dépôt est public : l'entreprise, les prix et les volumes de ce fichier sont INVENTÉS, jamais ceux d'une vraie page.
 */
const EUR = 1_000_000;

const reglages = (): ReglagesPage => ({
  format: 1,
  calendrier: { dureeTotale: 6, miseEnPlace: 3, debut: '2027-03' },
  miseEnPlace: {
    cartes: [{ titre: 'Cadrage', points: ['Revue des attendus chez {entreprise}'] }],
    prixJourneeMicroEur: 800 * EUR,
    joursParSemaine: 1,
    options: [{ id: 'renfort', nom: 'Renfort technique', joursParSemaine: 0.5 }],
    formation: { sessions: 2, heuresParSession: 1.5, prixHeureMicroEur: 90 * EUR },
  },
  licence: {
    prixMensuelMicroEur: 250 * EUR,
    utilisateursInclus: 3, prixUtilisateurMicroEur: 12 * EUR,
    conversationsIncluses: 8000, tranche: 2000, prixTrancheMicroEur: 40 * EUR,
    heuresCsmIncluses: 4, prixHeureCsmMicroEur: 75 * EUR,
    jetonsInclusMicroEur: 10 * EUR, jetonsParTrancheMicroEur: 5 * EUR,
  },
  messages: { prixMarketingMicroEur: 70_000, prixUtilityMicroEur: 30_000, prixServiceMicroEur: 20_000, gratuitsParMois: 500 },
  cas: [
    { id: 'promo', nom: 'Promotions', description: '', destinataires: 'clients', categorie: 'marketing', periode: 'an',
      volumeAnnuel: 48_000, delivrance: 90, reponse: 10, echanges: 4 },
    { id: 'suivi', nom: 'Suivi de commande', description: '', destinataires: 'acheteurs', categorie: 'utility', periode: 'mois',
      volumeAnnuel: 24_000, delivrance: 95, reponse: 20, echanges: 2 },
  ],
  documentsRssi: true,
});

/** Les mêmes réglages, retouchés sur place. */
const avec = (retoucher: (r: ReglagesPage) => void): ReglagesPage => { const r = reglages(); retoucher(r); return r; };
/** Le résultat aux valeurs de départ, avec ce que le client a bougé. */
const pour = (r: ReglagesPage, bouge: object = {}) => calculer(r, accorderHypotheses(r, bouge));
const ligne = (r: ReturnType<typeof calculer>, poste: string) => r.lignes.find((l) => l.poste === poste);

describe('le total d’une page de proposition', () => {
  it('🔴 aux valeurs de départ, ligne par ligne, comme on le calcule à la main', () => {
    const r = pour(reglages());
    expect(r.lignes.map((l) => [l.partie, l.poste, l.quantite, l.prixUnitaireMicroEur / EUR, l.montantMicroEur / EUR])).toEqual([
      ['miseEnPlace', 'accompagnement', 13, 800, 10_400],
      ['miseEnPlace', 'option', 6.5, 800, 5200],
      ['miseEnPlace', 'formation', 3, 90, 270],
      ['licence', 'licence', 3, 250, 750],
      ['messages', 'marketing', 10_800, 0.07, 756],
      ['messages', 'utility', 5700, 0.03, 171],
      ['messages', 'service', 5100, 0.02, 102],
    ]);
    expect(r.sousTotauxMicroEur).toEqual({ miseEnPlace: 15_870 * EUR, licence: 750 * EUR, messages: 1029 * EUR });
    expect(r.totalMicroEur).toBe(17_649 * EUR);
    expect(ligne(r, 'option')?.optionId).toBe('renfort');
  });

  it('🔴 neuf mois dont trois de mise en place : les jours suivent la mise en place, la licence et les messages l’exploitation', () => {
    const r = pour(reglages(), { dureeTotale: 9 });
    expect(r.lignes.map((l) => [l.poste, l.quantite, l.montantMicroEur / EUR])).toEqual([
      ['accompagnement', 13, 10_400], ['option', 6.5, 5200], ['formation', 3, 270],
      ['licence', 6, 1500], ['marketing', 21_600, 1512], ['utility', 11_400, 342], ['service', 10_200, 204],
    ]);
    expect(r.totalMicroEur).toBe(19_428 * EUR);
  });

  it('le détail de chaque cas d’usage : envoyés, délivrés, répondants, messages de service', () => {
    const r = pour(reglages());
    expect(r.cas).toEqual([
      { id: 'promo', parMois: 4000, envoyes: 12_000, delivres: 10_800, repondants: 1080, service: 4320 },
      { id: 'suivi', parMois: 2000, envoyes: 6000, delivres: 5700, repondants: 1140, service: 2280 },
    ]);
    expect(r.service).toEqual({ messages: 6600, gratuits: 1500, factures: 5100 });
  });

  it('🔴 le total est la somme des lignes, chacune arrondie au centime', () => {
    // Des prix et des quantités qui ne tombent pas juste : 7,1234 centimes le message, 333,33 € la journée.
    const r = pour(avec((x) => {
      x.messages.prixMarketingMicroEur = 71_234; x.miseEnPlace.prixJourneeMicroEur = 333_330_000;
    }), { joursAccompagnement: 1.37, cas: { promo: { volumeAnnuel: 28_013 } } });
    for (const l of r.lignes) {
      expect(l.montantMicroEur % 10_000, l.poste).toBe(0);
      expect(Math.abs(l.montantMicroEur - l.quantite * l.prixUnitaireMicroEur), l.poste).toBeLessThanOrEqual(5001);
    }
    expect(r.totalMicroEur).toBe(r.lignes.reduce((t, l) => t + l.montantMicroEur, 0));
    expect(Object.values(r.sousTotauxMicroEur).reduce((t, n) => t + n, 0)).toBe(r.totalMicroEur);
  });

  it('un demi-centime s’arrondit vers le haut', () => {
    // 3 h à 90,005 € : 270,015 €.
    const r = pour(avec((x) => { x.miseEnPlace.formation!.prixHeureMicroEur = 90_005_000; }));
    expect(ligne(r, 'formation')?.montantMicroEur).toBe(270_020_000);
  });

  it('🔴 y compris sur une quantité à décimales : 8,45 jours à 750,50 € font 6 341,73 €, pas un centime de moins', () => {
    // 6 341,725 exactement, que la multiplication binaire rend juste en dessous.
    expect(8.45 * 750_500_000).toBeLessThan(6_341_725_000);
    const r = pour(avec((x) => { x.miseEnPlace.prixJourneeMicroEur = 750_500_000; }), { joursAccompagnement: 0.65 });
    expect(ligne(r, 'accompagnement')).toMatchObject({ quantite: 8.45, montantMicroEur: 6_341_730_000 });
  });

  it('une quantité de jours reste lisible : 0,35 jour sur 17 semaines font 5,95 jours, sans traîne binaire', () => {
    expect(0.35 * 17).not.toBe(5.95);
    const r = pour(reglages(), { miseEnPlace: 4, joursAccompagnement: 0.35 });
    expect(ligne(r, 'accompagnement')?.quantite).toBe(5.95);
  });

  it('🔴 tout à zéro donne un total juste, et les trois lignes de messages restent', () => {
    const r = pour(reglages(), {
      joursAccompagnement: 0, sessionsFormation: 0, options: { renfort: 0 },
      cas: { promo: { volumeAnnuel: 0 }, suivi: { volumeAnnuel: 0 } },
    });
    expect(r.lignes.map((l) => [l.poste, l.quantite, l.montantMicroEur])).toEqual([
      ['licence', 3, 750 * EUR], ['marketing', 0, 0], ['utility', 0, 0], ['service', 0, 0],
    ]);
    expect(r.totalMicroEur).toBe(750 * EUR);
  });

  it('un brouillon encore vide se calcule sans erreur : ce qui n’est pas rempli compte zéro', () => {
    const r = pour(brouillonVide());
    expect(r.totalMicroEur).toBe(0);
    for (const l of r.lignes) expect([l.quantite, l.prixUnitaireMicroEur, l.montantMicroEur].every(Number.isFinite), l.poste).toBe(true);
  });
});

describe('le calendrier', () => {
  it.each([[1, 4], [2, 9], [3, 13], [4, 17], [6, 26]])('%i mois de mise en place font %i semaines', (mois, semaines) => {
    const r = pour(reglages(), { dureeTotale: 12, miseEnPlace: mois });
    expect(r.semaines).toBe(semaines);
    expect(ligne(r, 'accompagnement')?.quantite).toBe(semaines);
  });

  it('la mise en place puis l’exploitation, par-dessus le changement d’année', () => {
    const r = pour(reglages(), { debut: '2027-11' });
    expect(r.miseEnPlace).toEqual({ debut: '2027-11', fin: '2028-01' });
    expect(r.exploitation).toEqual({ debut: '2028-02', fin: '2028-04' });
    expect(r.moisExploitation).toBe(3);
  });

  it('sans mise en place, il n’y a ni période ni jour à facturer, mais la formation reste', () => {
    const r = pour(reglages(), { miseEnPlace: 0 });
    expect(r.miseEnPlace).toBeNull();
    expect(r.exploitation).toEqual({ debut: '2027-03', fin: '2027-08' });
    expect(r.lignes.map((l) => l.poste)).toEqual(['formation', 'licence', 'marketing', 'utility', 'service']);
  });

  it('avancer ou reculer un mois', () => {
    expect([moisPlus('2027-12', 1), moisPlus('2027-01', -1), moisPlus('2027-05', 0), moisPlus('2027-05', 24)])
      .toEqual(['2028-01', '2026-12', '2027-05', '2029-05']);
  });
});

describe('la licence', () => {
  /** Tout le volume sur un seul cas : `n` conversations par mois. */
  const conversations = (n: number) => pour(reglages(), { cas: { promo: { volumeAnnuel: n * 12 }, suivi: { volumeAnnuel: 0 } } });

  it('🔴 utilisateurs et heures de CSM partent des nombres inclus : aucun supplément au départ', () => {
    const h = hypothesesDeDepart(reglages());
    expect([h.utilisateurs, h.heuresCsm]).toEqual([3, 4]);
    expect(pour(reglages()).licence).toMatchObject({ utilisateursEnPlus: 0, heuresCsmEnPlus: 0, mensuelMicroEur: 250 * EUR });
  });

  it('🔴 une tranche est due dès qu’elle est entamée, jamais avant', () => {
    expect([8000, 8001, 10_000, 10_001].map((n) => conversations(n).licence.tranches)).toEqual([0, 1, 1, 2]);
    expect(ligne(conversations(8000), 'conversations')).toBeUndefined();
    expect(ligne(conversations(10_001), 'conversations')).toMatchObject({ quantite: 3, montantMicroEur: 240 * EUR });
  });

  it('les jetons IA suivent les tranches', () => {
    expect([8000, 8001, 10_001].map((n) => conversations(n).licence.jetonsParMoisMicroEur / EUR)).toEqual([10, 15, 20]);
  });

  it('les conversations du mois s’additionnent avant l’arrondi, tous cas d’usage confondus', () => {
    // 96 006 par an font 8 000,5 par mois, donc 8 001 : la première tranche. Cas par cas, on lirait 8 000.
    const r = pour(reglages(), { cas: { promo: { volumeAnnuel: 48_004 }, suivi: { volumeAnnuel: 48_002 } } });
    expect(r.licence).toMatchObject({ conversationsParMois: 8001, tranches: 1 });
    // 96 001 par an font 8 000,08 par mois : toujours 8 000, et rien de dû.
    const juste = pour(reglages(), { cas: { promo: { volumeAnnuel: 48_001 }, suivi: { volumeAnnuel: 48_000 } } });
    expect(juste.licence).toMatchObject({ conversationsParMois: 8000, tranches: 0 });
  });

  it('une ligne par supplément, au prix du mois, sur les mois d’exploitation', () => {
    const r = pour(reglages(), { utilisateurs: 5, heuresCsm: 6 });
    expect(ligne(r, 'utilisateurs')).toMatchObject({ partie: 'licence', quantite: 3, prixUnitaireMicroEur: 24 * EUR, montantMicroEur: 72 * EUR });
    expect(ligne(r, 'csm')).toMatchObject({ partie: 'licence', quantite: 3, prixUnitaireMicroEur: 150 * EUR, montantMicroEur: 450 * EUR });
    expect(r.licence).toMatchObject({ utilisateursEnPlus: 2, heuresCsmEnPlus: 2, mensuelMicroEur: 424 * EUR });
  });
});

describe('un supplément à décimales', () => {
  it('🔴 le prix du mois s’arrondit au centime : « par mois × mois » fait le montant, sur la page comme sur le devis', () => {
    const r = pour(avec((x) => { x.licence.prixHeureCsmMicroEur = 75.55 * EUR; }), { heuresCsm: 6.33 });
    expect([ligne(r, 'csm')!.prixUnitaireMicroEur, ligne(r, 'csm')!.montantMicroEur]).toEqual([176_030_000, 528_090_000]);
    expect(r.licence.mensuelMicroEur * r.moisExploitation).toBe(r.sousTotauxMicroEur.licence);
  });
});

describe('les messages', () => {
  it('🔴 les messages gratuits ne descendent jamais la facture sous zéro', () => {
    const r = pour(reglages(), { cas: { promo: { volumeAnnuel: 1200 }, suivi: { volumeAnnuel: 1200 } } });
    // 300 envoyés chacun : 270 délivrés, 27 répondants, 108 messages ; 285, 57, 114. En tout 222, sous les 1 500 gratuits.
    expect(r.service).toEqual({ messages: 222, gratuits: 222, factures: 0 });
    expect(ligne(r, 'service')).toMatchObject({ quantite: 0, montantMicroEur: 0 });
  });

  it('🔴 « par an » ou « par mois » n’est qu’un affichage : le total ne bouge pas', () => {
    const parMois = avec((r) => { for (const c of r.cas) c.periode = 'mois'; });
    const parAn = avec((r) => { for (const c of r.cas) c.periode = 'an'; });
    expect(pour(parMois)).toEqual(pour(parAn));
  });

  it('deux cas de la même catégorie s’additionnent sur une seule ligne', () => {
    const r = pour(avec((x) => { x.cas[1]!.categorie = 'marketing'; }));
    expect(ligne(r, 'marketing')?.quantite).toBe(16_500);
    expect(ligne(r, 'utility')?.quantite).toBe(0);
  });
});

describe('les échéances de facturation', () => {
  it.each([
    [2, [[30, 'à la signature'], [70, 'à la fin du projet (2 mois)']]],
    [3, [[30, 'à la signature'], [70, 'à la fin du projet (3 mois)']]],
    [4, [[30, 'à la signature'], [40, 'à 3 mois'], [30, 'à la fin du projet (4 mois)']]],
    [6, [[30, 'à la signature'], [40, 'à 3 mois'], [30, 'à la fin du projet (6 mois)']]],
    [9, [[30, 'à la signature'], [40, 'à 3 mois'], [30, 'à 6 mois']]],
  ])('pour un projet de %i mois', (dureeTotale, attendu) => {
    const r = pour(reglages(), { dureeTotale, miseEnPlace: 1 });
    expect(r.echeances.map((e) => [e.part, e.quand])).toEqual(attendu);
    expect(r.echeances.reduce((t, e) => t + e.part, 0)).toBe(100);
  });
});

describe('accorder les hypothèses du client aux réglages du moment', () => {
  it('🔴 un cas d’usage ou une option retirés disparaissent, un nouveau prend sa valeur de départ, le reste est gardé', () => {
    const bouge = { utilisateurs: 7, options: { renfort: 2 }, cas: { promo: { volumeAnnuel: 60_000 }, suivi: { reponse: 40 } } };
    const r = avec((x) => {
      x.cas = [x.cas[1]!, { ...x.cas[0]!, id: 'relance', volumeAnnuel: 9000 }];
      x.miseEnPlace.options = [{ id: 'audit', nom: 'Audit', joursParSemaine: 0.25 }];
    });
    const h = accorderHypotheses(r, bouge);
    expect(h.utilisateurs).toBe(7);
    expect(h.options).toEqual({ audit: 0.25 });
    expect(Object.keys(h.cas)).toEqual(['suivi', 'relance']);
    expect(h.cas.suivi).toEqual({ volumeAnnuel: 24_000, delivrance: 95, reponse: 40, echanges: 2 });
    expect(h.cas.relance?.volumeAnnuel).toBe(9000);
  });

  it('une valeur hors bornes y est ramenée', () => {
    const h = accorderHypotheses(reglages(), {
      dureeTotale: 99, joursAccompagnement: -3, utilisateurs: 1, heuresCsm: 0, sessionsFormation: 2.4,
      cas: { promo: { volumeAnnuel: -1, delivrance: 130, reponse: -5, echanges: 1e9 } },
    });
    expect(h).toMatchObject({ dureeTotale: 24, joursAccompagnement: 0, utilisateurs: 3, heuresCsm: 4, sessionsFormation: 2 });
    expect(h.cas.promo).toEqual({ volumeAnnuel: 0, delivrance: 100, reponse: 0, echanges: 50 });
  });

  it('il reste toujours un mois d’exploitation', () => {
    expect(accorderHypotheses(reglages(), { dureeTotale: 3 })).toMatchObject({ dureeTotale: 3, miseEnPlace: 2 });
    expect(accorderHypotheses(reglages(), { dureeTotale: 1 })).toMatchObject({ dureeTotale: 1, miseEnPlace: 0 });
    expect(accorderHypotheses(reglages(), { miseEnPlace: 12 })).toMatchObject({ dureeTotale: 6, miseEnPlace: 5 });
  });

  it.each([
    ['rien', undefined], ['null', null], ['un texte', 'x'], ['un tableau', [1]], ['des valeurs du mauvais type', {
      dureeTotale: '12', miseEnPlace: null, debut: '2027-13', utilisateurs: Number.NaN, heuresCsm: Number.POSITIVE_INFINITY,
      options: 'non', cas: { promo: null, suivi: { volumeAnnuel: '9', delivrance: {} } },
    }],
  ])('🔴 %s ne lève pas et rend les valeurs de départ', (_nom, recu) => {
    expect(accorderHypotheses(reglages(), recu)).toEqual(hypothesesDeDepart(reglages()));
  });

  it('🔴 aucun prix ne se glisse dans les hypothèses', () => {
    const r = reglages();
    const triche = { prixMensuelMicroEur: 1, licence: { prixMensuelMicroEur: 1 }, totalMicroEur: 1, cas: { promo: { prixMarketingMicroEur: 1 } } };
    expect(accorderHypotheses(r, triche)).toEqual(hypothesesDeDepart(r));
    expect(pour(r, triche).totalMicroEur).toBe(17_649 * EUR);
  });

  it('🔴 le calcul s’accorde lui-même : un cas disparu et des valeurs hors bornes ne faussent pas le total', () => {
    const sansPromo = avec((r) => { r.cas = [r.cas[1]!]; });
    expect(calculer(sansPromo, { cas: { promo: { volumeAnnuel: 90_000 } } })).toEqual(calculer(sansPromo, {}));
    expect(calculer(reglages(), { utilisateurs: -50, heuresCsm: -10 }).totalMicroEur).toBe(17_649 * EUR);
  });

  it('🔴 il prend ce que le client a TOUCHÉ, tel que tapé : rien de touché, rien de facturé quand les inclus baissent', () => {
    const apres = avec((r) => { r.licence.utilisateursInclus = 1; r.licence.heuresCsmIncluses = 1; });
    expect(calculer(apres, {}).totalMicroEur).toBe(17_649 * EUR);
    // « 12 » se tape « 1 » puis « 12 » : une durée d'un mois, le temps d'une frappe, n'efface pas la mise en place.
    expect(calculer(reglages(), { dureeTotale: 1 }).hypotheses.miseEnPlace).toBe(0);
    expect(calculer(reglages(), { dureeTotale: 12 }).hypotheses.miseEnPlace).toBe(3);
  });
});

describe('ce qu’on garde du client : ce qu’il a bougé, et rien d’autre', () => {
  it('rien de bougé, rien de gardé', () => {
    expect(ecartsAuDepart(reglages(), hypothesesDeDepart(reglages()))).toEqual({});
  });

  it('seulement les valeurs qui diffèrent du départ, et elles se relisent à l’identique', () => {
    const h = accorderHypotheses(reglages(), { dureeTotale: 9, utilisateurs: 3, options: { renfort: 1 }, cas: { suivi: { reponse: 40 } } });
    const ecarts = ecartsAuDepart(reglages(), h);
    expect(ecarts).toEqual({ dureeTotale: 9, options: { renfort: 1 }, cas: { suivi: { reponse: 40 } } });
    expect(accorderHypotheses(reglages(), JSON.parse(JSON.stringify(ecarts)))).toEqual(h);
  });

  it('🔴 baisser le nombre d’utilisateurs inclus ne facture pas au client des utilisateurs qu’il n’a pas demandés', () => {
    const gardes = ecartsAuDepart(reglages(), accorderHypotheses(reglages(), { dureeTotale: 9 }));
    const apres = avec((r) => { r.licence.utilisateursInclus = 1; r.licence.heuresCsmIncluses = 1; });
    expect(pour(apres, gardes).licence).toMatchObject({ utilisateursEnPlus: 0, heuresCsmEnPlus: 0 });
  });

  it('un volume de départ corrigé dans /ops se voit, sauf si le client avait réglé le sien', () => {
    const apres = avec((r) => { r.cas[0]!.volumeAnnuel = 90_000; });
    const sansToucher = ecartsAuDepart(reglages(), accorderHypotheses(reglages(), { dureeTotale: 9 }));
    const enTouchant = ecartsAuDepart(reglages(), accorderHypotheses(reglages(), { cas: { promo: { volumeAnnuel: 12_000 } } }));
    expect(accorderHypotheses(apres, sansToucher).cas.promo?.volumeAnnuel).toBe(90_000);
    expect(accorderHypotheses(apres, enTouchant).cas.promo?.volumeAnnuel).toBe(12_000);
  });
});

function brouillonVide(): ReglagesPage {
  return {
    format: 1,
    calendrier: { dureeTotale: 6, miseEnPlace: 3, debut: '2027-03' },
    miseEnPlace: { cartes: [], prixJourneeMicroEur: null, joursParSemaine: null, options: [], formation: null },
    licence: {
      prixMensuelMicroEur: null, utilisateursInclus: null, prixUtilisateurMicroEur: null, conversationsIncluses: null, tranche: null,
      prixTrancheMicroEur: null, heuresCsmIncluses: null, prixHeureCsmMicroEur: null, jetonsInclusMicroEur: null, jetonsParTrancheMicroEur: null,
    },
    messages: { prixMarketingMicroEur: null, prixUtilityMicroEur: null, prixServiceMicroEur: null, gratuitsParMois: null },
    cas: [],
    documentsRssi: true,
  };
}

describe('ce qui manque avant de mettre une page en ligne', () => {
  const manques = (r: ReglagesPage) => manquesAvantMiseEnLigne({ siren: '732829320', reglages: r });

  it('une page complète : rien', () => {
    expect(manques(reglages())).toEqual([]);
  });

  it('🔴 un brouillon vide : le SIREN, chaque prix et chaque quantité, et un cas d’usage', () => {
    const liste = manquesAvantMiseEnLigne({ siren: null, reglages: brouillonVide() });
    expect(liste).toHaveLength(18);
    expect(new Set(liste).size).toBe(18);
    expect(liste[0]).toBe('le SIREN de l’entreprise');
    expect(liste).toEqual(expect.arrayContaining(['le prix de la journée', 'le prix de la licence par mois', 'au moins un cas d’usage']));
  });

  it('🔴 un prix absent ou illisible manque autant qu’un prix vide : une page d’avant un réglage neuf n’est pas complète', () => {
    expect(manques(avec((r) => { delete (r.licence as Partial<ReglagesPage['licence']>).prixMensuelMicroEur; }))).toEqual(['le prix de la licence par mois']);
    expect(manques(avec((r) => { r.miseEnPlace.prixJourneeMicroEur = undefined as unknown as null; }))).toEqual(['le prix de la journée']);
    expect(manques(avec((r) => { r.messages.prixServiceMicroEur = Number.NaN; }))).toEqual(['le prix d’un message de service']);
  });

  it('🔴 zéro est un prix, « pas rempli » n’en est pas un', () => {
    expect(manques(avec((r) => { r.licence.prixUtilisateurMicroEur = 0; }))).toEqual([]);
    expect(manques(avec((r) => { r.licence.prixUtilisateurMicroEur = null; }))).toEqual(['le prix d’un utilisateur en plus']);
  });

  it('🔴 une tranche de zéro conversation rendrait les conversations gratuites : elle est réclamée', () => {
    expect(manques(avec((r) => { r.licence.tranche = 0; }))).toEqual(['la taille d’une tranche de conversations']);
  });

  it('une session de formation de zéro heure rendrait la formation gratuite : sa durée est réclamée', () => {
    expect(manques(avec((r) => { r.miseEnPlace.formation!.heuresParSession = 0; }))).toEqual(['la durée d’une session de formation']);
  });

  it('un point laissé vide au milieu d’une carte se réclame aussi', () => {
    expect(manques(avec((r) => { r.miseEnPlace.cartes[0]!.points.push(' '); }))).toEqual(['le texte de la carte « Cadrage »']);
    expect(manques(avec((r) => { r.miseEnPlace.cartes[0]!.points = []; }))).toEqual(['le texte de la carte « Cadrage »']);
  });

  it('nomme l’option, la carte et le cas d’usage incomplets', () => {
    const r = avec((x) => {
      x.miseEnPlace.cartes.push({ titre: '  ', points: ['Un point'] }, { titre: 'Recette', points: [' '] });
      x.miseEnPlace.options[0]!.joursParSemaine = null;
      x.miseEnPlace.options.push({ id: 'b', nom: '', joursParSemaine: 1 });
      x.miseEnPlace.formation!.prixHeureMicroEur = null;
      x.cas[0]!.volumeAnnuel = null;
      x.cas[1]!.nom = ' ';
      x.cas[1]!.destinataires = '';
    });
    expect(manques(r)).toEqual([
      'le titre de la carte 2',
      'le texte de la carte « Recette »',
      'les jours par semaine de l’option « Renfort technique »',
      'le nom de l’option 2',
      'le prix de l’heure de formation',
      'le volume du cas « Promotions »',
      'le nom du cas 2',
      'qui reçoit le message du cas 2',
    ]);
  });
});

describe('un volume montré par mois', () => {
  it('🔴 passer un cas de « par an » à « par mois » ne change pas son volume', () => {
    expect(volumeAffiche(20_000, 'an')).toBe(20_000);
    expect(volumeAffiche(20_000, 'mois')).toBe(1666.67);
    expect(volumeParAn(volumeAffiche(20_000, 'mois'), 'mois')).toBe(20_000);
    for (let annuel = 0; annuel < 3000; annuel += 1) expect(volumeParAn(volumeAffiche(annuel, 'mois'), 'mois')).toBe(annuel);
  });

  it('un volume tapé par mois se garde par an, en entier', () => {
    expect(volumeParAn(1500, 'mois')).toBe(18_000);
    expect(volumeParAn(1500, 'an')).toBe(1500);
  });
});

describe('le nom de l’entreprise dans les textes', () => {
  it.each(['Exemple & Fils', 'L’Été <b>', 'A$&B $1 $$', 'Société d\'Études'])('« %s » se place tel quel, partout', (nom) => {
    expect(avecEntreprise('Chez {entreprise}, pour {Entreprise}.', nom)).toBe(`Chez ${nom}, pour ${nom}.`);
  });

  it('un texte sans repère ne change pas', () => {
    expect(avecEntreprise('Cadrage projet', 'Exemple & Fils')).toBe('Cadrage projet');
  });
});

describe('les textes que la page et le devis disent pareil', () => {
  it.each([
    ['2031-05', '2031-05', 'en mai 2031'],
    ['2031-05', '2031-07', 'de mai à juillet 2031'],
    ['2031-04', '2031-06', 'd’avril à juin 2031'],
    ['2031-10', '2032-01', 'd’octobre 2031 à janvier 2032'],
    ['2031-12', '2032-08', 'de décembre 2031 à août 2032'],
  ])('de %s à %s : « %s »', (debut, fin, texte) => expect(ecrirePeriode({ debut, fin })).toBe(texte));

  it('🔴 un prix garde ses centimes, et ne s’arrondit jamais à l’affichage', () => {
    // Le français sépare par des espaces insécables, qui varient selon la version d'ICU : on ne compare que le visible.
    const lu = (t: string) => t.replace(/\s/g, ' ');
    expect(lu(ecrirePrix(350_500_000))).toBe('350,50 €');
    expect(lu(ecrirePrix(1_250_000_000))).toBe('1 250 €');
    expect(lu(ecrireEuros(1_250_000_000))).toBe('1 250,00 €');
  });

  it('les échéances se lisent en une phrase', () => {
    const conditions = (dureeTotale: number) => ecrireConditions(calculer(reglages(), { dureeTotale }).echeances);
    expect(conditions(9)).toBe('Conditions de facturation : 30 % à la signature, 40 % à 3 mois, 30 % à 6 mois.');
    expect(conditions(3)).toBe('Conditions de facturation : 30 % à la signature, 70 % à la fin du projet (3 mois).');
  });
});
