// scripts/vitrine/devis.ts
// Les deux scripts de la page des propositions (`site/devis/`), tirés du TypeScript du dépôt : `page.js` est la page,
// `calcul.js` le calcul que l'API et la console utilisent aussi. La vitrine se publie sans construction, donc ces copies sont
// rangées avec elle ; `tests/vitrine-devis.test.ts` refuse une copie en retard sur sa source. Une source changée se relance :
//   npm run vitrine:devis
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const chemin = (relatif: string): string => fileURLToPath(new URL(`../../${relatif}`, import.meta.url));

/** Chaque script publié, et sa source. */
export const SCRIPTS_DEVIS: Readonly<Record<string, string>> = {
  'site/devis/calcul.js': 'web/lib/partage/proposition.ts',
  'site/devis/page.js': 'scripts/vitrine/devis-page.ts',
};

export function scriptDevis(source: string): string {
  const { outputText } = ts.transpileModule(readFileSync(chemin(source), 'utf8').replace(/\r\n/g, '\n'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, removeComments: true, newLine: ts.NewLineKind.LineFeed,
    },
  });
  return `// GÉNÉRÉ par \`npm run vitrine:devis\` depuis ${source} : ne pas modifier à la main.\n`
    + outputText.replace("'../../web/lib/partage/proposition'", "'./calcul.js'");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [script, source] of Object.entries(SCRIPTS_DEVIS)) {
    writeFileSync(chemin(script), scriptDevis(source));
    console.log(`${script}, depuis ${source}`);
  }
}
