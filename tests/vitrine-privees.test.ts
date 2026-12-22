import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { DOSSIERS_CHIFFRES, DOSSIERS_PRIVES } from '../scripts/vitrine/privees';
import { SITE, lire, pagesHtml } from './vitrine-lecture';

/**
 * LES PAGES PRIVÉES DE LA VITRINE (`scripts/vitrine/privees.ts`) : une proposition client derrière un mot de passe.
 * Les autres tests de la vitrine les écartent, donc celui-ci tient ce qui reste à leur demander : exister, rester hors
 * des moteurs de recherche, et n'être citées par aucune page publique (seul le client reçoit l'adresse).
 */
describe('pages privées de la vitrine', () => {
  it.each(DOSSIERS_PRIVES)('%s : une page noindex, absente du plan du site, et chiffrée si elle porte son contenu', (dossier) => {
    const fichier = join(SITE, dossier, 'index.html');
    expect(existsSync(fichier), fichier).toBe(true);
    const html = readFileSync(fichier, 'utf8');
    expect(html).toMatch(/<meta name="robots" content="noindex, nofollow">/);
    if (DOSSIERS_CHIFFRES.includes(dossier)) expect(html).toMatch(/crypto\.subtle\.decrypt/);
    expect(lire('sitemap.xml')).not.toContain(`/${dossier}`);
  });

  it('aucune page publique ne cite une page privée', () => {
    for (const page of pagesHtml()) {
      for (const dossier of DOSSIERS_PRIVES) expect(lire(page).includes(`/${dossier}`), `${page} cite /${dossier}`).toBe(false);
    }
  });
});
