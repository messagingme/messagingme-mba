import { describe, it, expect } from 'vitest';
import { lireEquipe, type ChiffresEquipe, type PerformanceEquipe } from './equipe';

/**
 * QUANTITATIF > TEAM PERFORMANCE, côté console : ce que la validation refuse. La parité avec le serveur est tenue par
 * `tests/web-equipe-parite.test.ts`.
 *
 * 🔴 CE QUE CES CAS PROTÈGENT : un champ absent ou mal formé ne devient jamais un zéro au nom d'une personne.
 */
const RIEN = { moyenne: null, mediane: null, n: 0 };
const CHIFFRES: ChiffresEquipe = {
  affectees: 3, prises: 2, revenues: 1, closes: 0, closesSansReponse: 0, sansCloture: 1, enCoursDeLaPeriode: 1,
  enCours: 1, enAttente: 0, reponse: { moyenne: 60_000, mediane: 60_000, n: 1 }, clotureBrute: RIEN, clotureHorsAttente: RIEN,
};
const EQUIPE: PerformanceEquipe = {
  mesureDepuis: null, mode: 'brut', fuseau: 'Europe/Paris', total: CHIFFRES,
  parPersonne: [{ qui: { genre: 'collaborateur', userId: 'u1', nom: 'Marie' }, ...CHIFFRES }],
};

describe('lireEquipe', () => {
  it('une réponse bien formée passe telle quelle, `null` compris', () => {
    expect(lireEquipe(JSON.parse(JSON.stringify(EQUIPE)))).toEqual(EQUIPE);
  });

  it('🔴 un total incomplet ou mal formé : rien, jamais des zéros', () => {
    for (const total of [
      undefined, {}, { ...CHIFFRES, closes: undefined }, { ...CHIFFRES, enAttente: -1 }, { ...CHIFFRES, reponse: null },
      { ...CHIFFRES, clotureHorsAttente: { moyenne: '3', mediane: null, n: 0 } },
    ]) expect(lireEquipe({ ...EQUIPE, total }), JSON.stringify(total)).toBeNull();
  });

  it('une forme générale inconnue : rien', () => {
    for (const brut of [null, [], 'x', {}, { ...EQUIPE, mode: 'autre' }, { ...EQUIPE, fuseau: 1 }, { ...EQUIPE, mesureDepuis: 1 }, { ...EQUIPE, parPersonne: {} }]) {
      expect(lireEquipe(brut)).toBeNull();
    }
  });

  it('une ligne mal formée est écartée seule', () => {
    const bonne = EQUIPE.parPersonne[0]!;
    expect(lireEquipe({ ...EQUIPE, parPersonne: [{ ...bonne, qui: { genre: 'robot' } }, { ...bonne, prises: null }, bonne] })?.parPersonne).toEqual([bonne]);
  });
});
