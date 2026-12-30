import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { CATALOGUE, type ModeleEmail } from '../src/emails-produit/catalogue';
import { PAGES } from '../src/http/contact-vitrine';
import { PAGES_LIVRE_BLANC } from '../src/http/livre-blanc-vitrine';
import { JUMELLES as PAIRES } from '../scripts/vitrine/anglais';
import { langueDe } from '../scripts/vitrine/entete';
import { LANGUES, jumelleEn } from '../scripts/vitrine/langues-traduites';
import { LANGUES_DU_SITE } from '../scripts/vitrine/prix';
import { ORIGINE_VITRINE, SITE, adresseDe, lire, pagesHtml } from './vitrine-lecture';

/**
 * LA VITRINE EN DEUX LANGUES (2026-10-16). Chaque page française a sa jumelle anglaise sous `/en/`, et le drapeau de
 * chacune mène à l'autre. Rien ne relie les deux exemplaires sinon ce test : une page ajoutée d'un seul côté, un drapeau
 * qui pointe dans le vide ou un hreflang à sens unique ne cassent rien de visible, ils font seulement perdre la page
 * aux moteurs ou le visiteur au clic.
 *
 * ⚠️ Les pages anglaises sont rangées un étage plus bas que leurs sources : un chemin RELATIF recopié de l'accueil
 * (`favicon.svg`, une image) y viserait `/en/favicon.svg`, qui n'existe pas. D'où l'interdiction, sous `/en/`, de tout
 * chemin qui ne commence pas par `/`.
 */

/** Les paires de l'outil qui génère la vitrine anglaise, en fichiers de `site/` (`/contact/` -> `contact/index.html`). */
const JUMELLES: Record<string, string> = Object.fromEntries(
  Object.entries(PAIRES).map(([fr, en]) => [`${fr.slice(1)}index.html`, `${en.slice(1)}index.html`]));

/** Le chemin qu'un lien vise : `index.html` -> `/`, `en/contact/index.html` -> `/en/contact/`. */
const chemin = (page: string) => adresseDe(page).slice(ORIGINE_VITRINE.length);
const anglaises = () => pagesHtml().filter((p) => p.startsWith('en/'));

describe('chaque page a sa jumelle, et elles se déclarent l’une l’autre', () => {
  it('toute page française a sa jumelle, et toute page anglaise est la jumelle d’une page française', () => {
    // Les pages des langues traduites ont leur propre test (`vitrine-langue-traduite.ts`).
    const francaises = pagesHtml().filter((p) => langueDe(p) === 'fr' && p !== '404.html');
    expect(new Set(francaises)).toEqual(new Set(Object.keys(JUMELLES)));
    expect(new Set(anglaises())).toEqual(new Set(Object.values(JUMELLES)));
  });

  for (const [fr, en] of Object.entries(JUMELLES)) {
    it(`${fr} et ${en}`, () => {
      const [hFr, hEn] = [lire(fr), lire(en)];
      expect(hFr).toContain('<html lang="fr">');
      expect(hEn).toContain('<html lang="en">');
      for (const html of [hFr, hEn]) {
        expect(html).toContain(`<link rel="alternate" hreflang="fr" href="${adresseDe(fr)}">`);
        expect(html).toContain(`<link rel="alternate" hreflang="en" href="${adresseDe(en)}">`);
        expect(html).toContain(`<link rel="alternate" hreflang="x-default" href="${adresseDe(fr)}">`);
      }
      expect(hFr).toContain(`<link rel="canonical" href="${adresseDe(fr)}">`);
      expect(hEn).toContain(`<link rel="canonical" href="${adresseDe(en)}">`);
      // Le drapeau de chaque page mène à SA jumelle, pas à l'accueil de l'autre langue.
      expect(hFr).toMatch(new RegExp(`<a class="langue" href="${chemin(en)}" hreflang="en"`));
      expect(hEn).toMatch(new RegExp(`<a class="langue" href="${chemin(fr)}" hreflang="fr"`));
    });
  }
});

describe('les liens et les fichiers', () => {
  const VISEURS = /\s(?:href|src|poster|data-vertical|data-affiche-verticale)="([^"]*)"/g;

  it('chaque lien et chaque fichier interne de chaque page existe', () => {
    for (const page of pagesHtml()) {
      for (const m of lire(page).matchAll(VISEURS)) {
        const c = /^(\/[^?#]*)/.exec(m[1]!)?.[1];
        if (!c) continue;
        const fichier = c.endsWith('/') ? join(SITE, c, 'index.html') : join(SITE, c);
        expect(existsSync(fichier), `${page} -> ${c}`).toBe(true);
      }
    }
  });

  it('sous `/en/`, aucun chemin relatif : il viserait un fichier sous `/en/`', () => {
    for (const page of anglaises()) {
      for (const m of lire(page).matchAll(VISEURS)) {
        expect(m[1], page).toMatch(/^(\/|#|[a-z][a-z0-9+.-]*:)/i);
      }
    }
  });

  it('une page anglaise ne mène à une page française que par un lien qui le dit (`hreflang="fr"`)', () => {
    for (const page of anglaises()) {
      for (const [balise, c] of lire(page).matchAll(/<a\s[^>]*href="(\/[^"#?]*)[^"]*"[^>]*>/g)) {
        // La planète, dont chaque lien porte la langue où il mène, est tenue par le contrôle des jumelles.
        if (balise.startsWith('<a class="langue"') || c!.startsWith('/en/') || /\.\w+$/.test(c!)) continue;
        expect(balise, `${page} -> ${c}`).toContain('hreflang="fr"');
      }
    }
  });

  it('une page anglaise ouvre la console en anglais', () => {
    for (const page of anglaises()) {
      for (const [, l] of lire(page).matchAll(/href="(https:\/\/console\.messagingme\.app[^"]*)"/g)) {
        expect(new URL(l!.replace(/&amp;/g, '&')).searchParams.get('lang'), `${page} -> ${l}`).toBe('en');
      }
    }
  });

  it('le formulaire anglais dit sa langue à l’API, DANS le formulaire qui poste, le français non', () => {
    const formulaire = /<form class="c-form"[^>]*>[\s\S]*?<\/form>/.exec(lire('en/contact/index.html'))?.[0] ?? '';
    expect(formulaire).toContain('action="https://api.messagingme.app/vitrine/contact"');
    expect(formulaire).toContain('<input type="hidden" name="langue" value="en">');
    expect(lire('contact/index.html')).not.toContain('name="langue"');
  });

  it('🔴 chaque page où l’API renvoie le visiteur existe, pour chaque langue du site, et c’est la jumelle de la française', () => {
    // Écrites en dur chez l'API : une page renommée ferait aboutir une demande bien envoyée sur la 404.
    for (const pages of [PAGES, PAGES_LIVRE_BLANC]) {
      for (const l of LANGUES_DU_SITE) for (const quoi of ['formulaire', 'merci'] as const) {
        expect(existsSync(join(SITE, pages[l][quoi], 'index.html')), pages[l][quoi]).toBe(true);
        expect(jumelleEn(l, pages.fr[quoi]), quoi).toBe(pages[l][quoi]);
      }
    }
  });

  it('la console connaît les langues du site : son `?lang=en` venu d’une page anglaise ne vaut pas un choix pour les autres', () => {
    const dit = /const VITRINE: readonly Langue\[\] = \[([^\]]*)\]/.exec(lire('../web/lib/locale.ts'))![1]!;
    expect(dit.split(', ')).toEqual(LANGUES_DU_SITE.map((l) => `'${l}'`));
  });

  it('l’accueil de chaque langue charge la bulle qui ouvre le Live Chat', () => {
    // Un seul widget de l'espace de la vitrine pour toutes les langues : ses textes se règlent dans la console, pas dans la page.
    for (const page of LANGUES_DU_SITE.map((l) => `${jumelleEn(l, '/')!.slice(1)}index.html`)) {
      expect(lire(page).match(/<script src="https:\/\/api\.messagingme\.app\/widget\/[^"]*"[^>]*>/g), page)
        .toEqual(['<script src="https://api.messagingme.app/widget/5541jnsq53f6.js" async>']);
    }
  });

  it('une page anglaise ne cite aucune image ni aucun film français dont la version anglaise existe', () => {
    // `<nom>-en.<ext>` (et `<nom>-en-9x16.<ext>`) à côté du français : l'outil de traduction les prend (anglais.ts).
    for (const page of anglaises()) {
      for (const [ref, dossier, nom, vertical, ext] of lire(page).matchAll(/\/(films|img)\/([\w-]+?)(-9x16)?\.(mp4|webp|png|jpg)/g)) {
        if (nom!.endsWith('-en')) continue;
        expect(existsSync(join(SITE, dossier!, `${nom}-en${vertical ?? ''}.${ext}`)), `${page} : ${ref}`).toBe(false);
      }
    }
  });

  it('chaque image ou film anglais qui a son jumeau français sert sur une page anglaise, ou dans un e-mail', () => {
    const desEmails = CATALOGUE.flatMap(({ film }: ModeleEmail) => (film ? [film.ordinateur, film.telephone] : []))
      .flatMap((f) => (f ? [f.video.en, f.affiche.en] : []));
    const cites = [...anglaises().map(lire), ...desEmails].join('\n');
    const versions = ['films', 'img'].flatMap((d) => readdirSync(join(SITE, d)).map((f) => `${d}/${f}`))
      .filter((f) => /-en(-9x16)?\.\w+$/.test(f) && existsSync(join(SITE, f.replace(/-en(-9x16)?(\.\w+)$/, '$1$2'))));
    expect(versions.length).toBeGreaterThanOrEqual(40);
    for (const f of versions) expect(cites, f).toContain(`/${f}`);
  });

  it('une version verticale reste verticale (data-vertical, data-affiche-verticale)', () => {
    for (const page of pagesHtml()) {
      for (const [, attr, v] of lire(page).matchAll(/\s(data-vertical|data-affiche-verticale)="([^"]+)"/g)) {
        expect(v, `${page} : ${attr}`).toMatch(/-9x16\.(mp4|webp)(\?v=\d+)?$/);
      }
    }
  });

  it('la 404 porte toutes les langues du site, seule la française visible, et site.js montre celle de l’adresse avec son titre', () => {
    const page = lire('404.html');
    const blocs = [...page.matchAll(/<div class="cadre" data-langue="(\w+)"(?: data-titre="([^"]+)" lang="([^"]+)" (hidden))?>/g)];
    expect(blocs.map((b) => b[1])).toEqual([...LANGUES_DU_SITE]);
    expect(blocs.slice(1).map((b) => b[3])).toEqual(LANGUES.slice(1).map((l) => l.hreflang));
    const js = lire('site.js'), debut = js.indexOf('// La 404 sert toutes les adresses');
    const montrer = (pathname: string) => {
      const vus = new Map(blocs.map((b) => [b[1]!, { hidden: b[4] === 'hidden', getAttribute: () => b[2] ?? null }]));
      const document = { title: 'français', querySelector: (q: string) => vus.get(/="(\w+)"/.exec(q)![1]!) ?? null };
      runInNewContext(js.slice(debut, js.indexOf('\n})();', debut) + 6), { document, location: { pathname } });
      return { titre: document.title, visibles: [...vus].filter(([, v]) => !v.hidden).map(([l]) => l) };
    };
    for (const p of ['/perdue/', '/fr/perdue/', '/xx/perdue/']) expect(montrer(p), p).toEqual({ titre: 'français', visibles: ['fr'] });
    for (const b of blocs.slice(1)) expect(montrer(`/${b[1]}/perdue/`)).toEqual({ titre: b[2], visibles: [b[1]] });
  });

  it('aucun tiret long, ni cadratin ni demi-cadratin, dans aucune page', () => {
    for (const page of pagesHtml()) expect(lire(page), page).not.toMatch(/[–—]|&mdash;|&ndash;|&#821[12];/);
  });
});

describe('ce que lisent les moteurs', () => {
  it('le plan du site cite exactement les pages indexables, dans les deux langues', () => {
    const indexables = pagesHtml().filter((p) => p !== '404.html' && !/<meta name="robots" content="[^"]*noindex/.test(lire(p)));
    const cites = [...lire('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
    expect(new Set(cites)).toEqual(new Set(indexables.map(adresseDe)));
    expect(cites.length).toBe(new Set(cites).size);
  });

  it('🔴 `llms.txt` cite l’accueil de chaque langue', () => {
    for (const l of LANGUES_DU_SITE) expect(lire('llms.txt'), l).toContain(`(${ORIGINE_VITRINE}${jumelleEn(l, '/')})`);
  });

  it('chaque page anglaise qui a une carte de partage s’y déclare en anglais', () => {
    // La page en attente (industries) n'a de carte dans aucune langue ; les tarifs en ont une depuis la livraison 8 des offres v2.
    const avecCarte = anglaises().filter((p) => lire(p).includes('property="og:'));
    expect(avecCarte.length).toBeGreaterThanOrEqual(10);
    for (const page of avecCarte) expect(lire(page), page).toContain('<meta property="og:locale" content="en_US">');
  });
});
