import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * LE CANAL S'APPELLE « LIVE CHAT », EN FRANÇAIS COMME AILLEURS (Julien, 2026-12-24). Le code et ses commentaires disent encore « chat du
 * site » : ne sont lus ici que les TEXTES, ceux de la console, du serveur (refus, e-mails, alertes, journaux) et des dictionnaires.
 */
const RACINE = join(__dirname, '..');
const AUTRE_NOM = /chat du site|chat de (votre|leur|son) site|website chat|site chat|(?<!live )chat on (your|the) website/i;

const fichiers = (dossier: string): string[] => readdirSync(join(RACINE, dossier), { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f)).map((f) => join(RACINE, dossier, f));

/** Les textes d'un fichier (chaînes, gabarits, JSX) qui donnent un autre nom au canal. */
function fautes(fichier: string): string[] {
  const source = readFileSync(fichier, 'utf8');
  if (!AUTRE_NOM.test(source)) return []; // l'arbre ne se lit que là où le nom paraît, le plus souvent en commentaire
  const sf = ts.createSourceFile(fichier, source, ts.ScriptTarget.Latest, false, fichier.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const trouvees: string[] = [];
  const visiter = (n: ts.Node): void => {
    if ((ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)) && AUTRE_NOM.test(n.text)) {
      trouvees.push(`${fichier.slice(RACINE.length + 1)} : ${n.text.trim().slice(0, 90)}`);
    }
    ts.forEachChild(n, visiter);
  };
  visiter(sf);
  return trouvees;
}

describe('« Live Chat », et rien d’autre', () => {
  it('🔴 aucun texte de la console ni du serveur ne lui donne un autre nom', () => {
    const lus = ['src', 'web/app', 'web/components', 'web/lib'].flatMap(fichiers);
    expect(lus.length).toBeGreaterThan(900);
    expect(lus.flatMap(fautes)).toEqual([]);
  });

  it('le nom ne se traduit pas', () => {
    for (const langue of ['de', 'es', 'id', 'it', 'pt', 'tr']) {
      const entrees = Object.entries(JSON.parse(readFileSync(join(RACINE, `web/lib/langues/${langue}.json`), 'utf8')) as Record<string, string>);
      expect(entrees.filter(([cle]) => AUTRE_NOM.test(cle)), langue).toEqual([]);
      const nommees = entrees.filter(([cle]) => cle.includes('Live Chat'));
      expect(nommees.length, langue).toBeGreaterThan(5);
      expect(nommees.filter(([, texte]) => !texte.includes('Live Chat')), langue).toEqual([]);
    }
  });
});
