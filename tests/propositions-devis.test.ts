import { describe, it, expect } from 'vitest';
import { contenuDuDevis, type ContenuDevis } from '../src/propositions/devis';
import { calculer, type ReglagesPage } from '../web/lib/partage/proposition';
import { reglagesInventes } from './propositions-fausses';

/**
 * CE QUE DIT LE DEVIS D'UNE PAGE : les mêmes lignes et le même total que ce que le client a sous les yeux. Aucun montant ne
 * vient d'ailleurs que du calcul partagé. Les prix et l'entreprise sont inventés.
 */
const MIDI = new Date('2027-01-15T11:00:00Z');
const contenu = (reglages: ReglagesPage = reglagesInventes(), touche: unknown = {}, le = MIDI): ContenuDevis =>
  contenuDuDevis({ nom: 'exemple-fils', entreprise: 'Exemple & Fils <test>', reglages }, touche, le);
/** Les espaces insécables des nombres français, rendues ordinaires pour se lire dans un test. */
const lisible = (texte: string) => texte.replace(/[\u00a0\u202f]/g, ' ');
const enBref = (c: ContenuDevis) => c.lignes.map((l) => [l.section, lisible(l.libelle), l.quantite, l.unite, l.prixUnitaireMicroEur / 1e6]);
const texteEntier = (c: ContenuDevis) => lisible(JSON.stringify(c));
const ligne = (c: ContenuDevis, libelle: string) => {
  const l = c.lignes.find((x) => lisible(x.libelle).startsWith(libelle));
  if (!l) throw new Error(`pas de ligne « ${libelle} »`);
  return { ...l, description: lisible(l.description) };
};
/** Comme Pennylane : chaque ligne arrondie au centime, puis la somme. */
const total = (c: ContenuDevis) => c.lignes.reduce((t, l) => t + Math.round(l.quantite * l.prixUnitaireMicroEur / 1e4), 0) * 1e4;

describe('les lignes du devis', () => {
  it('suivent la page, partie par partie, et finissent toujours par les trois lignes de messages', () => {
    const c = contenu();
    expect(c.sections.map((s) => [s.rang, s.titre])).toEqual([[1, 'Mise en place'], [2, 'Licence Messaging Me'], [3, 'Messages WhatsApp (provision)']]);
    expect(enBref(c)).toEqual([
      [1, 'Accompagnement à la mise en place', 13, 'jour', 800],
      [1, 'Renfort technique', 6.5, 'jour', 800],
      [1, 'Formation des utilisateurs à la plateforme', 3, 'heure', 90],
      [2, 'Licence', 3, 'mois', 250],
      [3, 'Messages marketing', 10_800, 'unité', 0.07],
      [3, 'Messages utility', 5700, 'unité', 0.03],
      [3, 'Messages service', 5100, 'unité', 0.02],
    ]);
  });

  it('une option de licence par dépassement, au prix du mois, sur les mois d’exploitation', () => {
    const c = contenu(undefined, { utilisateurs: 5, heuresCsm: 5.5, cas: { promo: { volumeAnnuel: 108_000 } } });
    expect(enBref(c).filter(([section]) => section === 2)).toEqual([
      [2, 'Licence', 3, 'mois', 250],
      [2, 'Option 2 utilisateurs supplémentaires', 3, 'mois', 24],
      [2, 'Option 4 000 conversations initiées supplémentaires', 3, 'mois', 80],
      [2, 'Option 1,5 heure de CSM supplémentaire par mois', 3, 'mois', 112.5],
    ]);
    expect(ligne(c, 'Option 2 utilisateurs').description).toBe('5 utilisateurs retenus, dont 3 inclus dans la licence : 12 € par utilisateur en plus et par mois.');
    expect(ligne(c, 'Option 4 000').description)
      .toBe('11 000 conversations initiées par mois sur la base des hypothèses retenues, dont 8 000 incluses dans la licence : 2 tranches de 2 000 entamées, 40 € par tranche et par mois.');
    expect(ligne(c, 'Option 1,5 heure').description).toBe('5,5 heures de CSM par mois, dont 4 incluses dans la licence : 75 € par heure en plus.');
  });

  it.each([
    ['au départ', {}],
    ['tout bougé', { dureeTotale: 11, miseEnPlace: 2, joursAccompagnement: 1.25, options: { renfort: 0.75 }, sessionsFormation: 3, utilisateurs: 12, heuresCsm: 7.25,
      cas: { promo: { volumeAnnuel: 123_457, delivrance: 91.3, reponse: 11.7, echanges: 3.3 }, suivi: { volumeAnnuel: 77_777 } } }],
    ['tout à zéro', { miseEnPlace: 0, joursAccompagnement: 0, options: { renfort: 0 }, sessionsFormation: 0, cas: { promo: { volumeAnnuel: 0 }, suivi: { volumeAnnuel: 0 } } }],
    ['illisible', { dureeTotale: 'x', cas: null, inconnu: 1 }],
  ])('🔴 leur somme est le total que le client a vu : %s', (_quoi, touche) => {
    expect(total(contenu(undefined, touche))).toBe(calculer(reglagesInventes(), touche).totalMicroEur);
  });

  it('une mise en place réglée à zéro n’a pas de section : la comptabilité imprimerait son titre tout seul', () => {
    const c = contenu(undefined, { joursAccompagnement: 0, options: { renfort: 0 }, sessionsFormation: 0 });
    expect(c.sections.map((s) => [s.rang, s.titre])).toEqual([[1, 'Licence Messaging Me'], [2, 'Messages WhatsApp (provision)']]);
    expect(enBref(c).map(([section, libelle]) => [section, libelle]))
      .toEqual([[1, 'Licence'], [2, 'Messages marketing'], [2, 'Messages utility'], [2, 'Messages service']]);
  });

  it('🔴 un volume à zéro garde les trois lignes de messages, « 1 × 0 € », sans une phrase bancale', () => {
    const c = contenu(undefined, { cas: { promo: { volumeAnnuel: 0 }, suivi: { volumeAnnuel: 0 } } });
    expect(enBref(c).slice(-3)).toEqual([[3, 'Messages marketing', 1, 'unité', 0], [3, 'Messages utility', 1, 'unité', 0], [3, 'Messages service', 1, 'unité', 0]]);
    expect(ligne(c, 'Messages marketing').description).toContain('Prix unitaire de Meta : 0,07 € ; facturé au réel.');
    expect(texteEntier(c)).not.toMatch(/NaN|undefined|null|Infinity/);
  });

  it('🔴 des messages de service tous gratuits : la ligne reste, à zéro, et dit combien et à quel prix au-delà', () => {
    const reglages = reglagesInventes();
    reglages.messages.gratuitsParMois = 5000;
    const c = contenu(reglages);
    expect(enBref(c).at(-1)).toEqual([3, 'Messages service', 1, 'unité', 0]);
    expect(ligne(c, 'Messages service').description).toContain('dont 6 600 gratuits (5 000 par mois) ; sur 3 mois d’exploitation. Prix unitaire de Meta : 0,02 € ; facturé au réel.');
  });

  it('sans cas d’usage dans une catégorie, sa ligne le dit', () => {
    const reglages = reglagesInventes();
    reglages.cas = [reglages.cas[0]!];
    expect(ligne(contenu(reglages), 'Messages utility')).toMatchObject({ quantite: 1, prixUnitaireMicroEur: 0, description: 'Aucun cas d’usage dans cette catégorie. Prix unitaire de Meta : 0,03 €.' });
  });
});

describe('les phrases du devis', () => {
  it('l’accompagnement reprend les cartes de la page, à une ligne chacune, au nom du client', () => {
    const reglages = reglagesInventes();
    reglages.miseEnPlace.cartes = [
      { titre: 'Cadrage chez {entreprise}', points: ['Revue des attendus.', 'Réunion de lancement'] }, { titre: 'Recette', points: ['Tests '] },
    ];
    expect(ligne(contenu(reglages), 'Accompagnement').description.split('\n')).toEqual([
      '1 jour d’accompagnement par semaine sur 13 semaines de mise en place, de mars à mai 2027.',
      'Cadrage chez Exemple & Fils <test> : Revue des attendus ; Réunion de lancement.',
      'Recette : Tests.',
    ]);
  });

  it('la formation, la licence et les messages disent leurs hypothèses', () => {
    const c = contenu();
    expect(ligne(c, 'Renfort technique').description).toBe('0,5 jour par semaine sur 13 semaines de mise en place, de mars à mai 2027.');
    expect(ligne(c, 'Formation').description).toBe('2 sessions de 1 h 30.');
    expect(ligne(c, 'Licence').description).toBe('Pendant l’exploitation, de juin à août 2027. Par mois, avec 3 utilisateurs, 4 heures de CSM et jusqu’à 8 000 conversations '
      + 'initiées ; une fois initiée, une conversation est illimitée. Inclut 10 € de jetons IA par mois.');
    expect(ligne(c, 'Messages marketing').description).toBe('Provision sur la base des hypothèses retenues : Promotions, 12 000 messages envoyés (4 000 par mois), '
      + 'dont 10 800 délivrés ; sur 3 mois d’exploitation. Prix unitaire de Meta : 0,07 € ; facturé au réel.');
    expect(ligne(c, 'Messages service').description).toBe('Provision sur la base des hypothèses retenues : 6 600 messages échangés avec les contacts qui répondent, '
      + 'dont 1 500 gratuits (500 par mois) ; sur 3 mois d’exploitation. Prix unitaire de Meta : 0,02 € ; facturé au réel.');
  });

  it('un nombre inclus à zéro ne s’écrit pas « dont 0 inclus »', () => {
    const reglages = reglagesInventes();
    Object.assign(reglages.licence, { utilisateursInclus: 0, heuresCsmIncluses: 0, conversationsIncluses: 0, jetonsInclusMicroEur: 0, jetonsParTrancheMicroEur: 0 });
    const c = contenu(reglages, { utilisateurs: 1, heuresCsm: 1 });
    expect(ligne(c, 'Licence').description).toBe('Pendant l’exploitation, de juin à août 2027.');
    expect(ligne(c, 'Option 1 utilisateur supplémentaire').description).toBe('1 utilisateur retenu : 12 € par utilisateur en plus et par mois.');
    expect(ligne(c, 'Option 1 heure').description).toBe('1 heure de CSM par mois : 75 € par heure en plus.');
    expect(ligne(c, 'Option 6 000').description).toContain('6 000 conversations initiées par mois sur la base des hypothèses retenues : 3 tranches de 2 000 entamées');
  });
});

describe('l’en-tête du devis', () => {
  it('nomme le projet, ses deux temps et l’adresse de la page', () => {
    const c = contenu();
    expect(c.sujet).toBe('Proposition WhatsApp Messaging Me');
    expect(c.description).toBe('Projet de 6 mois, de mars à août 2027 : mise en place de mars à mai 2027, exploitation de juin à août 2027. '
      + 'Le détail des hypothèses est consultable sur https://app.messagingme.fr/devis/exemple-fils/');
    expect(c.sections[2]!.description).toContain('https://app.messagingme.fr/devis/exemple-fils/');
    expect(c.basDePage).toBe('Conditions de facturation : 30 % à la signature, 40 % à 3 mois, 30 % à la fin du projet (6 mois).\nHors frais de déplacement, refacturés au réel.');
  });

  it('sans mise en place, il n’en parle pas', () => {
    expect(contenu(undefined, { miseEnPlace: 0 }).description).toMatch(/^Projet de 6 mois, de mars à août 2027\. Le détail/);
  });

  it('🔴 daté du jour de Paris, et valable trente jours', () => {
    const { date, echeance } = contenu(undefined, {}, new Date('2027-01-15T23:30:00Z'));
    expect([date, echeance]).toEqual(['2027-01-16', '2027-02-15']);
  });
});
