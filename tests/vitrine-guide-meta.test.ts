import { describe, it, expect } from 'vitest';
import { ETAPES_CARTE_META, PREREQUIS_META } from '../web/lib/partage/etapes-meta';
import { PAGES_GUIDE, pageAvecGuide } from '../scripts/vitrine/guide-meta';
import { lire, texte } from './vitrine-lecture';

/**
 * LE GUIDE « VOTRE COMPTE META BUSINESS, PAS À PAS » (Julien, 2026-10-19). C'est le compte qui fait passer un numéro par
 * l'API officielle, et la page Développeurs y renvoie : ses étapes sont celles que la console et Claude donnent, écrites
 * une fois dans `web/lib/partage/etapes-meta.ts`.
 */
describe('le guide Meta Business de la vitrine', () => {
  for (const { chemin, langue } of PAGES_GUIDE) {
    it(`${chemin} : ses étapes sont celles d’etapes-meta.ts, égales à leur génération (npm run vitrine:guide-meta)`, () => {
      const html = lire(chemin);
      expect(pageAvecGuide(html, langue)).toBe(html);
      // Les espaces insécables que la page pose en français ne comptent pas.
      const lu = texte(html).split(String.fromCharCode(160)).join(' ');
      for (const e of [...PREREQUIS_META, ...ETAPES_CARTE_META]) expect(lu).toContain(e[langue].slice(0, 60));
    });

    it(`${chemin} : il mène à l’installation du plugin`, () => {
      expect(lire(chemin)).toContain(langue === 'fr' ? 'href="/buildwithyourai/#demarrer"' : 'href="/en/buildwithyourai/#demarrer"');
    });
  }

  it('🔴 la promesse « un compte Meta Business » de la page Développeurs mène au guide, dans les deux langues', () => {
    expect(lire('buildwithyourai/index.html')).toContain('<li>Il vous faut seulement <a href="/developpeurs/compte-meta-business/">');
    expect(lire('en/buildwithyourai/index.html')).toContain('<li>All you need is <a href="/en/developers/meta-business-account/">');
  });

  // Depuis la une Build / Run (Julien, 2026-11-18), « gratuit » se pose sur la colonne Build, la seule entièrement en
  // Free ; les volets Run portent chacun leur offre (tests/vitrine-developpeurs.test.ts).
  it('la colonne Build de la page « Avec votre IA » dit que c’est gratuit, dans les deux langues', () => {
    expect(lire('buildwithyourai/index.html')).toContain('<span class="ia-sous">Dans votre app</span><span class="dev-gratuit">Gratuit et sans abonnement</span></p>');
    expect(lire('en/buildwithyourai/index.html')).toContain('<span class="ia-sous">Into your app</span><span class="dev-gratuit">Free, no subscription</span></p>');
  });
});
