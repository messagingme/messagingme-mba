import { describe, it, expect } from 'vitest';
import { runInNewContext } from 'node:vm';
import { pageEnLangue } from '../scripts/vitrine/traduire';
import { verifierLangue } from './vitrine-langue-traduite';
import { lire, pagesHtml } from './vitrine-lecture';

/**
 * LA VITRINE PORTUGAISE DU BRÉSIL (pilote du 2026-12-16, vitrine complète le 2026-12-17) : le contrôle commun à toutes les
 * langues traduites, puis ce qui n'est vrai que d'elle, son gabarit d'en-tête et ses textes écrits dans `site.js`.
 */
verifierLangue('pt');

const fichier = (adresse: string) => `${adresse.slice(1)}index.html`;
const portugaises = () => pagesHtml().filter((p) => p.startsWith('pt/'));

describe('ce qui n’est que portugais', () => {
  it('« está » n’est pas du français', () => {
    const fr = '/chatbot-whatsapp/';
    expect(pageEnLangue('pt', lire(fichier(fr)).replace('</main>', '<p>Você está pronto.</p></main>'), fr).restes).not.toContain('Você está pronto.');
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
    const outil = { exports: {} as { paysParDefaut(langues: string[], page: string): string } };
    runInNewContext(lire('outils/lien-whatsapp.js'), { module: outil, TextEncoder });
    expect(outil.exports.paysParDefaut([], 'pt-BR')).toBe('BR');
  });
});
