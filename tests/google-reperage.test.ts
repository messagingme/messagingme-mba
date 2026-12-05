import { describe, it, expect } from 'vitest';
import { positionsDesEntetes, telephoneDeCellule, texteDeCellule, trouverLigne } from '../src/google/reperage';

/**
 * LE REPÉRAGE DANS UNE SHEET (intégration Google Sheets, tâche 4 du plan `2026-12-04-integration-google-sheets.md`) : le
 * cas 2 de « À surveiller » (un téléphone écrit sous une autre forme retrouve sa ligne), l'en-tête manquant nommé, le
 * doublon compté, et la colonne de l'espace qui départage deux campus sur la même Sheet.
 */
const E164 = '+33612345678';

describe('telephoneDeCellule', () => {
  it('🔴 chaque forme d’un même numéro se lit pareil : espaces, indicatif, nombre, zéro mangé par la Sheet', () => {
    for (const v of ['06 12 34 56 78', '0612345678', '+33 6 12 34 56 78', '+33612345678', '06.12.34.56.78', 33612345678, 612345678, '33612345678', '0033 6 12 34 56 78']) {
      expect(telephoneDeCellule(v), String(v)).toBe(E164);
    }
  });

  it('🔴 un numéro étranger que la Sheet a pris pour un nombre se relit avec son indicatif (un étudiant belge, marocain)', () => {
    // La France refuse ces chiffres : sans le « + », ils ne désigneraient personne, et chaque écriture ajouterait une ligne.
    expect(telephoneDeCellule(32470123456)).toBe('+32470123456');
    expect(telephoneDeCellule('212612345678')).toBe('+212612345678');
    expect(trouverLigne(['Téléphone', 32470123456], null, '+32470123456', null)).toEqual({ ligne: 2, doublons: 0 });
  });

  it('une cellule vide, un texte ou un numéro impossible ne désignent personne', () => {
    for (const v of ['', '   ', 'Martin', '12', null, undefined, true, 3.14]) expect(telephoneDeCellule(v), String(v)).toBeNull();
  });

  it('un nombre entier redevient ses chiffres, jamais une écriture scientifique', () => {
    expect(texteDeCellule(33612345678)).toBe('33612345678');
    expect(texteDeCellule(1e21)).toBe('1e+21');
    expect(texteDeCellule('Lyon ')).toBe('Lyon ');
  });
});

describe('positionsDesEntetes', () => {
  it('🔴 au texte exact, espaces de bord ignorés ; le premier en-tête d’un doublon ; un absent nommé', () => {
    const entetes = ['Téléphone', ' Nom ', 'Résumé', 'Nom', 'Campus'];
    expect(positionsDesEntetes(entetes, ['Nom', 'Téléphone ', 'Campus'])).toEqual({
      ok: true, positions: new Map([['Nom', 1], ['Téléphone ', 0], ['Campus', 4]]),
    });
    expect(positionsDesEntetes(entetes, ['Nom', 'Date du RDV'])).toEqual({ ok: false, manquant: 'Date du RDV' });
    // La casse compte : « résumé » n'est pas l'en-tête « Résumé ».
    expect(positionsDesEntetes(entetes, ['résumé'])).toEqual({ ok: false, manquant: 'résumé' });
  });
});

describe('trouverLigne', () => {
  const telephones = ['Téléphone', '06 11 11 11 11', 33612345678, '+33 6 12 34 56 78', '', '0612345678'];

  it('🔴 la première ligne du contact (la ligne 1 des en-têtes jamais), sous une autre forme, et ses doublons comptés', () => {
    expect(trouverLigne(telephones, null, E164, null)).toEqual({ ligne: 3, doublons: 2 });
    expect(trouverLigne(['Téléphone', 'x'], null, E164, null)).toBeNull();
    // L'en-tête lui-même n'est jamais une ligne, même s'il ressemblait à un numéro.
    expect(trouverLigne(['0612345678'], null, E164, null)).toBeNull();
  });

  it('🔴 deux campus sur la même Sheet : la colonne de l’espace départage une même personne', () => {
    const espaces = ['Campus', 'Lyon', 'Paris', 'Lyon', '', ' Paris '];
    expect(trouverLigne(telephones, espaces, E164, 'Paris')).toEqual({ ligne: 3, doublons: 1 });
    expect(trouverLigne(telephones, espaces, E164, 'Lyon')).toEqual({ ligne: 4, doublons: 0 });
    expect(trouverLigne(telephones, espaces, E164, 'Bordeaux')).toBeNull();
  });

  it('un contact sans numéro valide ne désigne aucune ligne', () => {
    expect(trouverLigne(telephones, null, 'pas un numéro', null)).toBeNull();
  });
});
