import { describe, it, expect } from 'vitest';
import { lireCodeDeSuite, messageDeSuite, nouveauCodeDeSuite } from '../src/chat-site/suite';

/**
 * Le message que le visiteur envoie sur WhatsApp pour y continuer sa conversation (lot 5 du Live Chat). Il voyage par un
 * téléphone, où il peut être complété ou mis en capitales : ce qu'on écrit doit se relire, et rien d'autre ne doit y ressembler.
 */
describe('le message prêt à envoyer', () => {
  it('se lit tel que le visiteur le verra, dans sa langue', () => {
    expect(messageDeSuite('k7p2qx9m', 'fr')).toBe('Je continue ici ma conversation (K7P2-QX9M)');
    expect(messageDeSuite('k7p2qx9m', 'en')).toBe('I’m continuing my conversation here (K7P2-QX9M)');
  });

  it('un code neuf se relit, dans les deux langues', () => {
    for (let i = 0; i < 200; i++) {
      const code = nouveauCodeDeSuite();
      expect(code).toMatch(/^[0-9a-hjkmnp-tv-z]{8}$/);
      expect(lireCodeDeSuite(messageDeSuite(code, 'fr'))).toBe(code);
      expect(lireCodeDeSuite(messageDeSuite(code, 'en'))).toBe(code);
    }
  });

  it('deux codes ne se suivent pas : il ne se devine pas', () => {
    expect(new Set(Array.from({ length: 500 }, nouveauCodeDeSuite)).size).toBe(500);
  });

  it.each([
    ['complété avant et après', 'Bonjour ! Je continue ici ma conversation (K7P2-QX9M) merci'],
    ['en minuscules', 'je continue ici ma conversation (k7p2-qx9m)'],
    ['traduit par le visiteur', 'Sigo aquí mi conversación (K7P2-QX9M)'],
    ['réduit au code', '(K7P2-QX9M)'],
  ])('relu même %s', (_cas, texte) => {
    expect(lireCodeDeSuite(texte)).toBe('k7p2qx9m');
  });

  it.each([
    ['aucun texte', null],
    ['un message ordinaire', 'Bonjour, je cherche un canapé'],
    ['une parenthèse ordinaire', 'Je passe demain (vers 14h30)'],
    ['un numéro entre parenthèses', 'Appelez-moi (06-12-34-56)'],
    ['un code trop court', 'Je continue ici ma conversation (K7P2-QX9)'],
    ['un code trop long', 'Je continue ici ma conversation (K7P2-QX9MA)'],
    ['un code sans ses parenthèses', 'Je continue ici ma conversation K7P2-QX9M'],
    ['une lettre que nos codes n’ont pas', 'Je continue ici ma conversation (K7P2-QX9O)'],
    ['un mot de test de scénario', 'test-k7p2qx9m'],
  ])('rien dans %s', (_cas, texte) => {
    expect(lireCodeDeSuite(texte)).toBeNull();
  });
});
