import { describe, it, expect } from 'vitest';
import { optionsDeRenouvellement } from './connexion-numero';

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
