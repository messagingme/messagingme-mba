import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { lire, pagesHtml } from './vitrine-lecture';

/**
 * LE PIXEL DE META NE PART QU'AVEC L'ACCORD DU VISITEUR (lot 1 du plan docs/superpowers/plans/2026-10-30-pixel-meta.md).
 * Le script de Meta n'est chargé que par `site.js`, dans la fonction appelée sur « Accepter » ou sur un accord encore
 * valide : une page qui le citerait elle-même le chargerait avant toute question, en silence. Le comportement dans un
 * vrai navigateur (rien vers Facebook avant l'accord, `PageView` après, retrait) se vérifie par Playwright avant chaque
 * push qui touche ce bloc ; ce test tient ce qu'un navigateur ne regarde pas : aucune page ne contourne la bannière.
 */
describe('le pixel de Meta, derrière la bannière', () => {
  const js = lire('site.js');

  it('aucune page ne charge le script de Meta elle-même', () => {
    for (const page of pagesHtml()) {
      expect(lire(page), page).not.toMatch(/connect\.facebook\.net|fbevents|fbq\(/);
    }
  });

  it('site.js le charge à un seul endroit, avec un seul identifiant de pixel (et GA4 de même)', () => {
    expect(js.match(/connect\.facebook\.net\/en_US\/fbevents\.js/g)).toHaveLength(1);
    expect(js.match(/var PIXEL = '[0-9]*'/g)).toHaveLength(1);
    expect(js.match(/googletagmanager\.com\/gtag\/js/g)).toHaveLength(1);
    expect(js.match(/GA = 'G-[A-Z0-9]+'/g)).toHaveLength(1);
    // Les appels qui chargent au démarrage n'existent que pour un accord relu, encore valide, de LEUR usage
    // (le comportement, usage par usage : tests/vitrine-cookies.test.ts).
    expect(js).toContain('if (garde && garde.pub) chargerPixel();');
    expect(js).toContain('if (garde && garde.mesure) chargerMesure();');
  });

  it('chaque page porte le bouton « Gérer les cookies », caché sans script', () => {
    for (const page of pagesHtml()) {
      expect(lire(page), page).toMatch(
        /<li data-cookies hidden><button type="button" class="pied-cookies">(Gérer les cookies|Manage cookies|Gerenciar cookies|Gestionar cookies|Cookies verwalten|Gestisci i cookie|Kelola cookie)<\/button><\/li>/,
      );
    }
  });

  it('la phrase de la bannière nomme Google et Meta dans les trois langues, sans tiret long', () => {
    const phrases = [...js.matchAll(/^ {4}texte: '(.*)',$/gm)].map((m) => m[1]);
    expect(phrases).toHaveLength(3);
    for (const p of phrases) expect(p).toMatch(/Google.*Meta/);
    expect(js).not.toMatch(/[–—]/);
  });

  it('🔴 la bannière passe au-dessus de la bulle WhatsApp, qui occupe le même coin', () => {
    // Vu en ligne le 2026-11-02 : au téléphone, la bulle couvrait « Accepter » en entier, personne ne pouvait accepter.
    const bulle = readFileSync(resolve(__dirname, '..', 'src', 'widgets', 'script.ts'), 'utf8').match(/hote\.style\.zIndex = '(\d+)'/);
    const banniere = lire('site.css').match(/\.consentement\{[^}]*z-index:(\d+)/);
    expect(bulle && banniere).toBeTruthy();
    expect(Number(banniere![1])).toBeGreaterThan(Number(bulle![1]));
  });
});
