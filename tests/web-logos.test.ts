import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * LES LOGOS QUE LA CONSOLE AFFICHE SONT SERVIS (2026-12-05). La carte Google Sheets de Tools > Intégrations citait
 * `/logos/google-sheets.svg`, absent de `web/public/logos/` : une image cassée chez chaque client, que ni la compilation
 * ni aucun test ne voyaient (404 relevé en production). Toute adresse `/logos/...` écrite dans le code de la console est
 * donc un fichier de `web/public/logos/`. Un logo de marque y entre tel que la marque le fournit, jamais recomposé.
 */

const WEB = join(__dirname, '..', 'web');

function fichiers(dossier: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dossier)) {
    const p = join(dossier, e);
    if (statSync(p).isDirectory()) out.push(...fichiers(p));
    else if (/\.(ts|tsx)$/.test(e) && !/\.test\.ts$/.test(e)) out.push(p);
  }
  return out;
}

const code = (f: string): string =>
  readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('Les logos de la console', () => {
  it('🔴 chaque `/logos/...` cité par la console est un fichier de web/public/logos', () => {
    const cites = new Set<string>();
    for (const f of ['app', 'components', 'lib'].flatMap((d) => fichiers(join(WEB, d)))) {
      for (const m of code(f).matchAll(/["'`](\/logos\/[^"'`?#\s]+)/g)) cites.add(String(m[1]));
    }
    // Le motif lui-même : s'il ne trouvait plus rien, le test serait vert pour rien.
    expect(cites.size).toBeGreaterThan(5);
    expect([...cites].filter((c) => !existsSync(join(WEB, 'public', c))).sort()).toEqual([]);
  });
});
