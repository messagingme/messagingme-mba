import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * LE ZIP DE L'ANNUAIRE DE PLUGINS D'OPENAI (dossier `docs/OPENAI-ANNUAIRE-PLUGINS-2026-12-15.md`) : le `plugin/` d'un
 * commit poussé, à la racine de l'archive, sans ce qui est propre à Claude Code (`.claude-plugin/`), ni le `README.md`
 * (il est écrit pour GitHub et affiche les offres et leurs prix), ni les skills qui
 * affichent les offres ou conduisent à un achat, que la règle 5.1 d'OpenAI interdit dans ChatGPT et Codex (plan
 * `2026-12-15-openai-sans-vente`), ni la skill `shopify`, qui fait passer la clé de l'application par la conversation (§ 4.2 b). `tests/plugin.test.ts` vérifie que les fichiers livrés ne nomment aucun outil qui vend
 * ni aucun prix.
 *
 * Usage : `npx tsx scripts/plugin/zip-openai.ts <commit> <fichier.zip>` (le commit vaut `origin/main` par défaut).
 */
export const SKILLS_HORS_OPENAI = ['demarrer', 'mise-en-service', 'faq', 'accompagner', 'shopify', 'agence'] as const;
export const RACINE_HORS_OPENAI = ['.claude-plugin', 'README.md'] as const;

if (process.argv[1]?.endsWith('zip-openai.ts')) {
  const [ref = 'origin/main', sortie = 'docs/prive/openai/messagingme-openai.zip'] = process.argv.slice(2);
  mkdirSync(dirname(sortie), { recursive: true });
  execFileSync('git', [
    'archive', '--format=zip', '-o', sortie, `${ref}:plugin`, '--', '.', ...RACINE_HORS_OPENAI.map((f) => `:(exclude)${f}`),
    ...SKILLS_HORS_OPENAI.map((s) => `:(exclude)skills/${s}`),
  ], { stdio: 'inherit' });
  console.log(`${sortie} : plugin/ de ${ref}, sans ${RACINE_HORS_OPENAI.join(', ')} ni les skills ${SKILLS_HORS_OPENAI.join(', ')}`);
}
