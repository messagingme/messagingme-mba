import { existsSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { pageCommentFaire } from './comment-faire';

/**
 * « Guide et mode d'emploi » du menu Aide (plan du centre d'aide, tâche 10) : la page du centre d'aide de l'écran courant,
 * dans la langue de la console, ou rien quand l'écran n'a pas la sienne (le menu ouvre alors l'accueil du centre).
 */
describe('pageCommentFaire', () => {
  it('Campagnes mène à « Lancer une campagne », dans la langue de la console', () => {
    expect(pageCommentFaire('campagnes', 'fr')).toBe('https://app.messagingme.fr/aide/lancer-une-campagne/');
    expect(pageCommentFaire('campagnes', 'en')).toBe('https://app.messagingme.fr/en/help/launch-a-campaign/');
  });

  it('l’espace d’une agence, hors de la carte des écrans, mène à ses deux guides, et ces pages existent sur le site', () => {
    for (const [ecran, locale, chemin] of [
      ['clients', 'fr', 'aide/gerer-les-clients-de-mon-agence/'], ['clients', 'en', 'en/help/manage-my-agency-clients/'],
      ['agence-demarrage', 'fr', 'aide/lancer-mon-agence/'], ['agence-demarrage', 'en', 'en/help/launch-my-agency/'],
    ] as const) {
      expect(pageCommentFaire(ecran, locale)).toBe(`https://app.messagingme.fr/${chemin}`);
      expect(existsSync(new URL(`../../site/${chemin}index.html`, import.meta.url)), chemin).toBe(true);
    }
  });

  it('un écran sans page n’en a pas, même un nom hérité d’Object', () => {
    expect(pageCommentFaire('connecteurs', 'fr')).toBeNull();
    expect(pageCommentFaire('', 'en')).toBeNull();
    expect(pageCommentFaire('constructor', 'fr')).toBeNull();
    expect(pageCommentFaire('__proto__', 'en')).toBeNull();
  });
});
