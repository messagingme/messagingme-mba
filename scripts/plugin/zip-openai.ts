import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * LE ZIP DE L'ANNUAIRE DE PLUGINS D'OPENAI (dossier `docs/OPENAI-ANNUAIRE-PLUGINS-2026-12-15.md`) : le `plugin/` d'un
 * commit poussé, à la racine de l'archive, sans ce qui est propre à Claude Code (`.claude-plugin/`) ni les skills qui
 * affichent les offres ou conduisent à un achat, que la règle 5.1 d'OpenAI interdit dans ChatGPT et Codex (plan
 * `2026-12-15-openai-sans-vente`). `tests/plugin.test.ts` vérifie que les skills livrées ne nomment aucun outil qui vend.
 *
 * Usage : `npx tsx scripts/plugin/zip-openai.ts <commit> <fichier.zip>` (le commit vaut `origin/main` par défaut).
 */
export const SKILLS_HORS_OPENAI = ['demarrer', 'mise-en-service', 'faq', 'accompagner'] as const;

if (process.argv[1]?.endsWith('zip-openai.ts')) {
  const [ref = 'origin/main', sortie = 'docs/prive/openai/messagingme-openai.zip'] = process.argv.slice(2);
  mkdirSync(dirname(sortie), { recursive: true });
  execFileSync('git', [
    'archive', '--format=zip', '-o', sortie, `${ref}:plugin`, '--', '.', ':(exclude).claude-plugin',
    ...SKILLS_HORS_OPENAI.map((s) => `:(exclude)skills/${s}`),
  ], { stdio: 'inherit' });
  console.log(`${sortie} : plugin/ de ${ref}, sans .claude-plugin ni les skills ${SKILLS_HORS_OPENAI.join(', ')}`);
}
