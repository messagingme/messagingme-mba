import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCRIPTS_DEVIS, scriptDevis } from '../scripts/vitrine/devis';
import { lire } from './vitrine-lecture';

/**
 * LA PAGE DES PROPOSITIONS (`site/devis/`), ce qui se lit sans navigateur. Ce que le client voit bouger est joué par
 * `web/e2e/page-devis.spec.ts`.
 */
const racine = (chemin: string) => readFileSync(resolve(__dirname, '..', chemin), 'utf8').replace(/\r\n/g, '\n');
const coquille = lire('devis/index.html');

describe('la page des propositions', () => {
  it.each(Object.entries(SCRIPTS_DEVIS))('🔴 %s égale sa génération : la page et le devis calculent pareil', (script, source) => {
    expect(racine(script), 'lancer `npm run vitrine:devis`').toBe(scriptDevis(source));
  });

  it('🔴 rien n’entre dans la page autrement que comme du texte : une entreprise peut s’appeler « Dupont <Paris> »', () => {
    const page = racine('site/devis/page.js');
    expect(page).toContain('replaceChildren');
    expect(page).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|ContextualFragment|srcdoc|\beval\b|new Function|\.(href|src)\b/);
    // Et si l'un d'eux revenait un jour, le navigateur n'exécuterait toujours que nos fichiers.
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(coquille)?.[1]?.split('; ');
    expect(csp).toEqual(expect.arrayContaining(["default-src 'none'", "script-src 'self'", 'connect-src https://api.messagingme.app']));
    expect(coquille.match(/<script\b[^>]*>/g)).toEqual(['<script type="module" src="/devis/page.js">']);
  });

  it('🔴 la coquille ne montre rien avant le mot de passe : la porte et la page naissent cachées', () => {
    expect(coquille).toMatch(/<form class="porte" id="porte"[^>]* hidden>/);
    expect(coquille).toMatch(/<div id="proposition" hidden>/);
  });

  it('toute adresse sous /devis/ sert cette page, et /devis/ seul mène à l’accueil', () => {
    const vercel = JSON.parse(lire('vercel.json')) as Record<'redirects' | 'rewrites', Array<{ source: string; destination: string }>>;
    expect(vercel.rewrites.find((r) => r.source === '/devis/:nom/')?.destination).toBe('/devis/index.html');
    expect(vercel.redirects.find((r) => r.source === '/devis/')?.destination).toBe('/');
  });
});
