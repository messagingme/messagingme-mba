import { describe, expect, it } from 'vitest';
import { CODE_DATE_LISIBLE } from '../src/csm/date-lisible';
import { MAX_CODE_JS, executerFonctionJs } from '../src/workflow/fonction-js';

/**
 * LA DATE D'UN RENDEZ-VOUS EN FRANÇAIS (lot 2 du CSM) : le code du bloc « Fonction JS » des recettes du catalogue, joué
 * dans le VRAI bac à sable (QuickJS), pas dans Node : `Intl` y manque, et une date s'y relit autrement. Le plafond de temps
 * n'est pas ce qu'on mesure ici : une machine de CI chargée le dépasserait.
 */
async function lue(valeur: string): Promise<string> {
  const r = await executerFonctionJs(CODE_DATE_LISIBLE, valeur, { delaiMs: 5000, nomParametre: 'date_rdv' });
  expect(r.erreur).toBeUndefined();
  return r.valeur;
}

describe('la date d’un rendez-vous en français', () => {
  it('🔴 l’heure de Calendly, en heure universelle, devient l’heure de Paris', async () => {
    expect(await lue('2026-12-07T13:00:00.000000Z')).toBe('lundi 7 décembre à 14 h');
  });

  it('l’heure d’été, deux heures de plus, et les minutes', async () => {
    expect(await lue('2027-06-14T12:30:00Z')).toBe('lundi 14 juin à 14 h 30');
  });

  it('🔴 les deux bascules de l’heure d’été, à 1 h en heure universelle (en 2027, le 28 mars et le 31 octobre)', async () => {
    expect(await lue('2027-03-28T00:59:00Z')).toBe('dimanche 28 mars à 1 h 59');
    expect(await lue('2027-03-28T01:00:00Z')).toBe('dimanche 28 mars à 3 h');
    expect(await lue('2027-10-31T00:59:00Z')).toBe('dimanche 31 octobre à 2 h 59');
    expect(await lue('2027-10-31T01:00:00Z')).toBe('dimanche 31 octobre à 2 h');
  });

  it('un fuseau donné, avec ou sans deux-points (Acuity), une heure sans fuseau (prise telle quelle), le premier du mois', async () => {
    expect(await lue('2026-12-07T14:00:00+01:00')).toBe('lundi 7 décembre à 14 h');
    expect(await lue('2013-06-17T10:15:00-0700')).toBe('lundi 17 juin à 19 h 15');
    expect(await lue('2026-12-07T14:00')).toBe('lundi 7 décembre à 14 h');
    expect(await lue('2026-12-01T08:05:00Z')).toBe('mardi 1er décembre à 9 h 05');
  });

  it('un jour seul, ce qui n’est pas une date, un champ vide', async () => {
    expect(await lue('2026-12-07')).toBe('lundi 7 décembre');
    expect(await lue('demain matin')).toBe('demain matin');
    expect(await lue('')).toBe('');
  });

  it('tient dans le plafond du bloc', () => {
    expect(CODE_DATE_LISIBLE.length).toBeLessThanOrEqual(MAX_CODE_JS);
  });
});
