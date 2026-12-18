import { describe, it, expect } from 'vitest';
import { etatDuBouton, optionsDeRenouvellement } from './connexion-numero';

/**
 * « RENOUVELER LA CONNEXION META » D'UN NUMÉRO EN COEXISTENCE (plan de la coexistence, relecture du lot 1) : la fenêtre qui
 * garde l'application WhatsApp Business, jamais la fenêtre ordinaire, qui l'en ferait sortir.
 */
describe('optionsDeRenouvellement', () => {
  it('🔴 un numéro en coexistence rouvre la fenêtre qui garde l’application', () => {
    expect(optionsDeRenouvellement({ coexistence: true })).toEqual({ coexistence: true });
  });

  it('un numéro relié autrement, ou une API plus ancienne sans le champ : la fenêtre ordinaire, comme avant', () => {
    expect(optionsDeRenouvellement({ coexistence: false })).toEqual({});
    expect(optionsDeRenouvellement({})).toEqual({});
    expect(optionsDeRenouvellement(null)).toEqual({});
  });
});

/** Le bouton qui ouvre la fenêtre de Meta dit où on en est (lot 3 du tunnel, spec § 9.1) : bleu, orange, rouge. */
describe('etatDuBouton', () => {
  const repos = { busy: false, validation: false, error: null, erreurMeta: null, contactPerdu: false };
  it('à faire tant que rien ne s’est passé', () => {
    expect(etatDuBouton(repos)).toBe('a_faire');
  });
  it('ouverte pendant que la fenêtre attend, validation quand le serveur finit', () => {
    expect(etatDuBouton({ ...repos, busy: true })).toBe('ouverte');
    expect(etatDuBouton({ ...repos, busy: true, validation: true })).toBe('validation');
  });
  it('🔴 à reprendre après une erreur, un code de Meta ou un contact perdu, et seulement fenêtre fermée', () => {
    expect(etatDuBouton({ ...repos, error: 'annulée' })).toBe('a_reprendre');
    expect(etatDuBouton({ ...repos, erreurMeta: '3441072' })).toBe('a_reprendre');
    expect(etatDuBouton({ ...repos, contactPerdu: true })).toBe('a_reprendre');
    // Rouverte après un échec : elle est de nouveau ouverte, pas rouge.
    expect(etatDuBouton({ ...repos, busy: true, error: 'annulée' })).toBe('ouverte');
  });
});
