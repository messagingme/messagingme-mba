/**
 * `npm run csm:consigne -- <dossier> [--premiers-jets]` : écrit la consigne du CSM en compétence de Claude Code, dans
 * `<dossier>` : un `SKILL.md` court et ses fichiers d'appui (lot 2 du CSM virtuel, livraison 2, découpée à la 9).
 * L'assemblage vit dans `src/csm/consigne.ts` depuis le lot 4 (l'agent de la console le lit en production) ; ce script
 * n'en garde que l'écriture sur le disque, et ré-exporte le reste pour ses importateurs (`scripts/plugin/generer.ts`, les
 * tests du CSM).
 *
 * 🔴 Ce script n'écrit jamais dans `plugin/` : la compétence publiée s'y écrit par `npm run plugin:generer` seul
 * (livraison 9), et une compétence d'essai posée là partirait avec la publication suivante, qui emporte la tête de `main`.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fichiersDuCsm } from '../../src/csm/consigne';

export * from '../../src/csm/consigne';

const RACINE = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/**
 * Pourquoi le script refuse d'écrire dans ce dossier (lu depuis le dossier courant), ou `null`. 🔴 Jamais dans
 * `plugin/` : la compétence publiée s'y écrit par `scripts/plugin/generer.ts` seul (livraison 9), égale à sa génération
 * (`tests/plugin-csm.test.ts`) ; une compétence d'essai (`--premiers-jets`) posée là partirait avec la publication
 * suivante, qui emporte la tête de `main`.
 */
export function refusDeLaCible(dossier: string): string | null {
  const dansPlugin = relative(resolve(RACINE, 'plugin'), resolve(dossier));
  return dansPlugin === '' || (!dansPlugin.startsWith('..') && !isAbsolute(dansPlugin))
    ? 'jamais dans plugin/ : la compétence publiée s’y écrit par npm run plugin:generer seul' : null;
}

function main(): void {
  const [dossier, ...drapeaux] = process.argv.slice(2);
  if (dossier === undefined || drapeaux.some((d) => d !== '--premiers-jets')) {
    console.error('usage : npm run csm:consigne -- <dossier> [--premiers-jets]');
    process.exit(2);
  }
  const refus = refusDeLaCible(dossier);
  if (refus !== null) {
    console.error(`csm:consigne : ${refus}`);
    process.exit(2);
  }
  const cible = resolve(dossier);
  const fichiers = fichiersDuCsm({ premiersJets: drapeaux.includes('--premiers-jets') });
  for (const f of fichiers) {
    const chemin = resolve(cible, f.chemin);
    if (!existsSync(dirname(chemin))) mkdirSync(dirname(chemin), { recursive: true });
    writeFileSync(chemin, f.contenu);
  }
  console.log(`${fichiers.length} fichiers écrits dans ${cible}${drapeaux.length > 0 ? ', premiers jets compris' : ''}`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
