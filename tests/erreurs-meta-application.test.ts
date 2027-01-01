import { describe, it, expect } from 'vitest';
import { aideErreurMeta, LIMITE_NUMEROS, NUMERO_DE_L_APPLICATION, NUMERO_D_UN_AUTRE_COMPTE } from '../web/lib/partage/erreurs-meta';
import { CODES_NUMERO_DE_L_APPLICATION } from '../src/otp/etat-connexion';

/**
 * L'AIDE DE LA FENÊTRE DE META SUR UN NUMÉRO DE L'APPLICATION (#3441072, 2026-12-17) : la page l'affiche, et sa sortie est
 * de garder l'application. Les codes que la page explique et ceux que Claude lit au journal sont les mêmes.
 */
describe('aideErreurMeta', () => {
  it('🔴 #3441072 et #3441070 : la cause est l’application, la sortie est de la garder', () => {
    for (const code of CODES_NUMERO_DE_L_APPLICATION) {
      const aide = aideErreurMeta(code);
      expect(aide?.code, code).toBe(code);
      expect(aide?.gardeLApplication, code).toBe(true);
      expect(aide?.titre.fr, code).toContain(`#${code}`);
    }
    expect(aideErreurMeta('3441072')).toBe(NUMERO_DE_L_APPLICATION);
  });

  it('🔴 #3441067 : le numéro est à un autre compte Meta Business ; sa sortie n’est pas de garder l’application', () => {
    const aide = aideErreurMeta('3441067');
    expect(aide).toBe(NUMERO_D_UN_AUTRE_COMPTE);
    expect(aide?.titre.fr).toContain('#3441067');
    // Le bouton « Garder mon application » rouvrirait la fenêtre sur le même refus.
    expect(aide?.gardeLApplication).toBeUndefined();
  });

  it('les autres codes restent tels quels : la limite des numéros, et rien pour un code inconnu', () => {
    expect(aideErreurMeta('2388386')).toBe(LIMITE_NUMEROS);
    for (const code of ['1', '', null, undefined, 'toString', '__proto__']) expect(aideErreurMeta(code), String(code)).toBeNull();
  });
});
