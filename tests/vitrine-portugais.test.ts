import { describe, it, expect } from 'vitest';
import { JUMELLES } from '../scripts/vitrine/anglais';
import { GENEREES_PT, JUMELLES_PT, dictionnairesPt, pagePortugaise, type EntreePt } from '../scripts/vitrine/portugais';
import { ORIGINE_VITRINE, lire, pagesHtml } from './vitrine-lecture';

/**
 * LE PILOTE PORTUGAIS DU BRÉSIL (2026-12-16, plan docs/superpowers/plans/2026-12-16-vitrine-portugais.md). Dix pages
 * sous `/pt/`, GÉNÉRÉES depuis leur jumelle française par `scripts/vitrine/portugais.ts`, comme la vitrine anglaise.
 *
 * Chaque page portugaise doit être égale à sa génération (une retouche à la main serait défaite), sans français resté,
 * et ses trois langues se déclarent l'une l'autre : un hreflang à sens unique fait seulement perdre la page aux moteurs.
 */

const ENTREES = dictionnairesPt();
const fichier = (adresse: string) => `${adresse.slice(1)}index.html`;
const traductions = GENEREES_PT.map((fr) => ({ fr, t: pagePortugaise(lire(fichier(fr)), fr, ENTREES) }));
const portugaises = () => pagesHtml().filter((p) => p.startsWith('pt/'));

describe('chaque page portugaise est la traduction de sa jumelle', () => {
  it('il y a bien des pages et des entrées, sinon ce test ne prouve rien', () => {
    expect(GENEREES_PT.length).toBeGreaterThanOrEqual(10);
    expect(ENTREES.length).toBeGreaterThan(500);
  });

  for (const { fr, t } of traductions) {
    it(`${fr} -> ${JUMELLES_PT[fr]}`, () => expect(t.html, 'npm run vitrine:portugais').toBe(lire(fichier(JUMELLES_PT[fr]!))));
    it(`${fr} : rien ne reste en français`, () => expect(t.restes).toEqual([]));
  }

  it('chaque entrée des dictionnaires sert sur au moins une page', () => {
    const servies = new Set<EntreePt>(traductions.flatMap(({ t }) => [...t.servies]));
    expect(ENTREES.filter((e) => !servies.has(e)).map((e) => ('fr' in e ? e.fr : e.contexte))).toEqual([]);
  });

  it('garde de la garde : une phrase française ajoutée sans son entrée est vue, et « está » n’est pas du français', () => {
    const fr = '/chatbot-whatsapp/';
    const retouchee = lire(fichier(fr)).replace('</main>', '<p>Une phrase neuve pour vos clients.</p><p>Você está pronto.</p></main>');
    const restes = pagePortugaise(retouchee, fr, ENTREES).restes;
    expect(restes).toContain('Une phrase neuve pour vos clients.');
    expect(restes).not.toContain('Você está pronto.');
  });

  it('toute page sous /pt/ est la jumelle d’une page du pilote', () => {
    expect(new Set(portugaises())).toEqual(new Set(Object.values(JUMELLES_PT).map(fichier)));
  });
});

describe('les trois langues se déclarent l’une l’autre', () => {
  for (const [fr, pt] of Object.entries(JUMELLES_PT)) {
    const en = JUMELLES[fr]!;
    it(`${fr}, ${en} et ${pt}`, () => {
      expect(en, 'une page du pilote a sa jumelle anglaise').toBeDefined();
      const [hFr, hEn, hPt] = [lire(fichier(fr)), lire(fichier(en)), lire(fichier(pt))];
      expect(hPt).toContain('<html lang="pt-BR">');
      expect(hPt).toContain(`<link rel="canonical" href="${ORIGINE_VITRINE}${pt}">`);
      expect(hPt).toContain('<meta property="og:locale" content="pt_BR">');
      for (const html of [hFr, hEn, hPt]) {
        expect(html).toContain(`<link rel="alternate" hreflang="fr" href="${ORIGINE_VITRINE}${fr}">`);
        expect(html).toContain(`<link rel="alternate" hreflang="en" href="${ORIGINE_VITRINE}${en}">`);
        expect(html).toContain(`<link rel="alternate" hreflang="pt-BR" href="${ORIGINE_VITRINE}${pt}">`);
        expect(html).toContain(`<link rel="alternate" hreflang="x-default" href="${ORIGINE_VITRINE}${fr}">`);
      }
      // Les drapeaux : le Brésil sur la française et l'anglaise (menu de bureau et burger), la France et l'anglais sur la portugaise.
      for (const html of [hFr, hEn]) expect(html.match(new RegExp(`<a class="langue" href="${pt}" hreflang="pt-BR"`, 'g'))).toHaveLength(2);
      expect(hPt.match(new RegExp(`<a class="langue" href="${fr}" hreflang="fr"`, 'g'))).toHaveLength(2);
      expect(hPt.match(new RegExp(`<a class="langue" href="${en}" hreflang="en"`, 'g'))).toHaveLength(2);
    });
  }

  it('une page sans jumelle portugaise n’a pas de drapeau du Brésil', () => {
    const avecDrapeau = pagesHtml().filter((p) => !p.startsWith('pt/') && lire(p).includes('hreflang="pt-BR" lang="pt-BR"'));
    const attendues = Object.entries(JUMELLES_PT).flatMap(([fr]) => [fichier(fr), fichier(JUMELLES[fr]!)]);
    expect(new Set(avecDrapeau)).toEqual(new Set(attendues));
  });
});

describe('ce qu’une page portugaise ouvre', () => {
  it('elle ne mène à une page française que par un lien qui le dit (`hreflang="fr"`)', () => {
    for (const page of portugaises()) {
      for (const [balise, c] of lire(page).matchAll(/<a\s[^>]*href="(\/[^"#?]*)[^"]*"[^>]*>/g)) {
        if (c!.startsWith('/pt/') || c!.startsWith('/en/') || /\.\w+$/.test(c!)) continue;
        expect(balise, `${page} -> ${c}`).toContain('hreflang="fr"');
      }
    }
  });

  it('elle ouvre la console en anglais, la seule langue de la console qu’un Brésilien lira', () => {
    for (const page of portugaises()) {
      for (const [, l] of lire(page).matchAll(/href="(https:\/\/console\.messagingme\.app[^"]*)"/g)) {
        expect(new URL(l!.replace(/&amp;/g, '&')).searchParams.get('lang'), `${page} -> ${l}`).toBe('en');
      }
    }
  });

  it('elle charge la bulle anglaise, jamais la française', () => {
    for (const page of portugaises()) expect(lire(page), page).not.toContain('/widget/ndabjvs20vc4.js');
    expect(lire('pt/index.html')).toContain('<script src="https://api.messagingme.app/widget/dyzfezy33kcx.js" async></script>');
  });

  it('son menu mène à chaque page du pilote, et son pied à l’aide et aux mentions, en anglais', () => {
    for (const page of portugaises()) {
      const html = lire(page);
      for (const pt of Object.values(JUMELLES_PT)) if (pt !== '/pt/') expect(html, `${page} -> ${pt}`).toContain(`href="${pt}"`);
      const pied = html.match(/<footer class="pied">[\s\S]*?<\/footer>/)?.[0] ?? '';
      expect(pied, page).toContain('<a href="/en/help/" hreflang="en">');
      expect(pied, page).toContain('<button type="button" class="pied-cookies">Gerenciar cookies</button>');
    }
  });

  it('le pied dit la même définition que l’Organization de l’accueil portugais', () => {
    const accueil = lire('pt/index.html');
    const org = /"@type": "Organization"[\s\S]*?"description": "([^"]*)"/.exec(accueil)?.[1];
    expect(org).toBeTruthy();
    for (const page of portugaises()) expect(lire(page), page).toContain(`<p class="pied-definition">${org}</p>`);
  });

  it('la bannière des cookies et le choix du pays parlent au Brésil', () => {
    expect(lire('site.js')).toContain("var PT = document.documentElement.lang === 'pt-BR' || location.pathname.indexOf('/pt/') === 0;");
    expect(lire('outils/lien-whatsapp.js')).toContain("/^pt/i.test(languePage || '') ? 'BR'");
  });
});
