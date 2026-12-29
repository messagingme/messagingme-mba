import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * NOTRE NOM NE S'AFFICHE QUE PAR `t(...)` (marque blanche, lot 2). `useT` y met celui de l'agence ; écrit en dur dans un écran,
 * il resterait chez le client d'une agence. Une adresse vers nos sites ne se remplace pas : `globals.css` la masque quand c'est un
 * lien, le reste se traite sur place. Un texte `[français, anglais]` ou `{ fr, en }` passe par `t(...)` là où il s'affiche.
 */
const WEB = join(process.cwd(), 'web');
/** Ce qui garde notre nom, et pourquoi un marchand ne le voit pas. */
const EXCEPTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^app\/(developers\/(api|mcp)|tuto-hubspot|ops)\//, 'redirigé sous une adresse d’agence (web/next.config.mjs)'],
  [/^components\/(doc-api\/|CadrePublic|Ops|proposition\/)/, 'écrans de ces mêmes pages et de l’exploitation'],
  [/^lib\/(doc-md|exemples-code|api-exemples|demarrer|arrivee|aide-pages|comment-faire|api\/propositions)\.ts$/, 'documentation, inscription et centre d’aide : pages redirigées ou liens masqués'],
  [/^app\/(login\/)?layout\.tsx$/, 'métadonnées choisies d’après le domaine ou l’hôte'],
  [/^components\/(Logo|AccueilBienvenue)\.tsx$/, 'notre nom seulement sans marque d’agence'],
  [/^lib\/marque(-contexte)?\.tsx?$/, 'le remplacement lui-même'],
  [/^components\/MentionConditions\.tsx$/, 'inscription, fermée chez une agence'],
  [/^components\/(MenuAide|ShopifyBrancher)\.tsx$/, 'l’adresse n’est servie que chez nous (`useChezNous`)'],
  [/^lib\/(offre|questions-numero|partage\/aide-connexion)\.ts$/, 'aide et tarifs, affichés en liens, donc masqués'],
  [/^lib\/partage\/activation\.ts$/, 'domaine des adresses de l’équipe, lu par l’exploitation'],
];

function fichiers(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((f) => {
    const p = join(dossier, f.name);
    if (f.isDirectory()) return f.name === 'langues' ? [] : fichiers(p);
    return /\.tsx?$/.test(f.name) && !/\.test\./.test(f.name) ? [p] : [];
  });
}

/** Les textes portant notre nom que `t(...)` ne voit pas, et les adresses de nos sites que `globals.css` ne masque pas. */
function enDur(source: string, tsx: boolean): string[] {
  if (!/messaging ?me/i.test(source)) return [];
  const f = ts.createSourceFile('x', source, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const trouves: string[] = [];
  const voir = (n: ts.Node, traduit: boolean, lien: boolean): void => {
    const dansT = traduit || (ts.isCallExpression(n) && /^(t|dire)$/.test(n.expression.getText(f)))
      || (ts.isPropertyAssignment(n) && /^(fr|en)$/.test(n.name.getText(f)))
      || (ts.isArrayLiteralExpression(n) && n.elements.length === 2 && n.elements.every((e) => ts.isStringLiteralLike(e) || ts.isTemplateExpression(e)));
    const dansLien = lien || (ts.isJsxAttribute(n) && n.name.getText(f) === 'href');
    if (ts.isStringLiteralLike(n) || ts.isJsxText(n) || n.kind === ts.SyntaxKind.TemplateHead || n.kind === ts.SyntaxKind.TemplateMiddle || n.kind === ts.SyntaxKind.TemplateTail) {
      const texte = (n as ts.LiteralLikeNode).text;
      if ((/Messaging Me/.test(texte) && !dansT) || (/messagingme\.(fr|app)/.test(texte) && !dansLien)) trouves.push(texte.trim().slice(0, 80));
    }
    ts.forEachChild(n, (c) => voir(c, dansT, dansLien));
  };
  voir(f, false, false);
  return trouves;
}

describe('notre nom, chez le client d’une agence', () => {
  it('🔴 aucun écran ne l’écrit hors de t(...), et chaque exception sert encore', () => {
    const servies = new Set<RegExp>();
    const fautes = ['app', 'components', 'lib'].flatMap((d) => fichiers(join(WEB, d))).flatMap((p) => {
      const nom = relative(WEB, p).replaceAll('\\', '/');
      const trouves = enDur(readFileSync(p, 'utf8'), p.endsWith('x'));
      if (trouves.length === 0) return [];
      const exception = EXCEPTIONS.find(([motif]) => motif.test(nom));
      if (exception) { servies.add(exception[0]); return []; }
      return [`${nom} : ${trouves.join(' | ')}`];
    });
    expect(fautes).toEqual([]);
    expect(EXCEPTIONS.filter(([m]) => !servies.has(m)).map(([m]) => String(m))).toEqual([]);
  });

  it('le relevé voit un nom en dur et une adresse hors d’un lien, pas un texte traduit', () => {
    expect(enDur("const a = <p>Messaging Me</p>; const b = t('Messaging Me', 'Messaging Me'); const c = ['Équipe Messaging Me', 'Messaging Me team'];", true)).toEqual(['Messaging Me']);
    expect(enDur("const a = <a href=\"https://app.messagingme.fr\">x</a>; ouvrir('https://app.messagingme.fr/aide/');", true)).toEqual(['https://app.messagingme.fr/aide/']);
  });
});
