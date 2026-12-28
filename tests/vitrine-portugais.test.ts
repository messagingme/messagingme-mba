import { describe, it, expect } from 'vitest';
import { JUMELLES } from '../scripts/vitrine/anglais';
import { FRANCAIS_CITE_PT, FRANCAIS_PT, GENEREES_PT, JUMELLES_PT, dictionnairesPt, pagePortugaise, type EntreePt } from '../scripts/vitrine/portugais';
import { ORIGINE_VITRINE, lire, pagesHtml } from './vitrine-lecture';

/**
 * LA VITRINE PORTUGAISE DU BRÉSIL (pilote du 2026-12-16, plan docs/superpowers/plans/2026-12-16-vitrine-portugais.md ;
 * vitrine complète le 2026-12-17, plan 2026-12-17-vitrine-portugais-complete.md). Les pages sous `/pt/`, GÉNÉRÉES
 * depuis leur jumelle française par `scripts/vitrine/portugais.ts`, comme la vitrine anglaise.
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
    expect(GENEREES_PT.length).toBeGreaterThanOrEqual(60);
    expect(ENTREES.length).toBeGreaterThan(2000);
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

  it('le JSON-LD garde les types de schema.org de la française (« Question » ne se traduit pas)', () => {
    const types = (html: string): string[] => [...html.matchAll(/"@type":\s*"([^"]*)"/g)].map((m) => m[1]!).sort();
    for (const { fr } of traductions) expect(types(lire(fichier(JUMELLES_PT[fr]!))), fr).toEqual(types(lire(fichier(fr))));
  });

  it('🔴 le JSON-LD que lit Google n’a plus de français : `restes` ne regarde pas les scripts (2026-12-28)', () => {
    const francais: string[] = [];
    let lues = 0;
    for (const pt of Object.values(JUMELLES_PT)) {
      for (const [, bloc] of lire(fichier(pt)).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        for (const [, texte] of bloc!.matchAll(/"(?:text|name|description|headline)":\s*"((?:[^"\\]|\\.)*)"/g)) {
          lues++;
          if (FRANCAIS_PT.test(FRANCAIS_CITE_PT.reduce((t, cite) => t.split(cite).join(' '), texte!))) francais.push(`${pt} : ${texte!.slice(0, 80)}`);
        }
      }
    }
    expect(lues).toBeGreaterThan(1000);
    expect(francais).toEqual([]);
  });

  it('toute page sous /pt/ est la jumelle d’une page française', () => {
    expect(new Set(portugaises())).toEqual(new Set(Object.values(JUMELLES_PT).map(fichier)));
  });
});

describe('les trois langues se déclarent l’une l’autre', () => {
  for (const [fr, pt] of Object.entries(JUMELLES_PT)) {
    const en = JUMELLES[fr]!;
    it(`${fr}, ${en} et ${pt}`, () => {
      expect(en, 'une page portugaise a sa jumelle anglaise').toBeDefined();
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

  it('elle ouvre la console en portugais (la console en sept langues, 2026-12-22)', () => {
    for (const page of portugaises()) {
      for (const [, l] of lire(page).matchAll(/href="(https:\/\/console\.messagingme\.app[^"]*)"/g)) {
        expect(new URL(l!.replace(/&amp;/g, '&')).searchParams.get('lang'), `${page} -> ${l}`).toBe('pt');
      }
    }
  });

  it('son menu a les entrées du menu anglais, vers des pages portugaises, et son pied mène à l’aide et aux mentions', () => {
    // Les liens internes de l'en-tête, hors logo et drapeaux (qui mènent aux jumelles de la page).
    const liens = (html: string): string[] => [...(html.match(/<header class="cadre entete">[\s\S]*?<\/header>/)?.[0] ?? '')
      .matchAll(/<a (?![^>]*class="(?:langue|marque)")[^>]*href="(\/[^"]*)"/g)].map((m) => m[1]!);
    const anglais = liens(lire('en/pricing/index.html'));
    const existantes = new Set(pagesHtml());
    for (const page of portugaises()) {
      const html = lire(page);
      const menu = liens(html);
      expect(menu.filter((h) => !h.startsWith('/pt/') && !h.startsWith('/en/')), page).toEqual([]);
      // Le même menu que l'anglais, plus la ligne du guide Evolution API (propre au Brésil), au bureau et dans le burger.
      expect(menu.length, page).toBe(anglais.length + 2);
      for (const h of menu.filter((x) => x.startsWith('/pt/'))) expect(existantes.has(fichier(h)), `${page} -> ${h}`).toBe(true);
      // Un sous-menu qui a sa page (`data-page`, site.js y mène au clic) mène à la portugaise, jamais à l'anglaise.
      for (const [, d] of (html.match(/<header class="cadre entete">[\s\S]*?<\/header>/)?.[0] ?? '').matchAll(/data-page="([^"]*)"/g)) {
        expect(d!.startsWith('/pt/') && existantes.has(fichier(d!)), `${page} : data-page ${d}`).toBe(true);
      }
      const pied = html.match(/<footer class="pied">[\s\S]*?<\/footer>/)?.[0] ?? '';
      expect(pied, page).toContain('<a href="/pt/ajuda/">Ajuda</a>');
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
