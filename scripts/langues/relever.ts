import { join, relative } from 'node:path';
import ts from 'typescript';
import { cleHomonyme } from '../../web/lib/dictionnaire';

/**
 * LE RELEVÉ DES TEXTES DE LA CONSOLE : chaque `t('fr', 'en')`, chaque `ici('fr', 'en')` et `dire(locale, 'fr', 'en')`, chaque objet
 * `{ fr: '…', en: '…' }` et chaque paire `['fr', 'en']` (une paire se reconnaît à son TYPE, `[string, string]` : une liste
 * de deux valeurs n'en est pas une, d'où le vérificateur de types, une dizaine de secondes).
 *
 * La clé est le texte ANGLAIS. Un trou (`${n}`) y devient `{0}`, `{1}`… ; un choix écrit dans le texte
 * (`step${n > 1 ? 's' : ''}`) donne une clé par branche, pour que chaque langue accorde son pluriel à sa façon. Un même
 * anglais pour deux français différents (« Open » : « Ouvrir » ou « Ouvert ») donne une clé par sens (`cleHomonyme`).
 */
export interface Texte { fr: string; fichiers: string[] }

/** La doc développeurs et `/ops` restent en français et en anglais (décision de Julien, 2026-12-22). */
const HORS = [
  /^app\/ops\//, /^app\/developers\//, /^components\/Ops[A-Z]/, /^components\/proposition\//, /^components\/(Doc|doc)/, /^e2e\//, /\.test\.tsx?$/, /\.d\.ts$/,
  /^lib\/(api-champs|api-doc-|api-exemples|doc-|erreurs-gestes|erreurs-meta|evenements-dictionnaire|exemples-code|locale|mcp-outils|ops-|registre-vitrine|signaux-dictionnaire)/,
  /^lib\/partage\/(familles-outils|langues)/,
];
/**
 * Les fichiers du SERVEUR dont l'écran affiche les textes tels quels, dans leurs deux langues : l'état du numéro (page
 * d'accueil) et la raison d'une coupure par Meta. Relatifs à `web/`.
 */
const SERVEUR = ['../src/account/service.ts', '../src/http/account.ts', '../src/meta/raison-coupure.ts'];
const VARIANTES_MAX = 24;
/** Le vérificateur du relevé en cours : c'est lui qui connaît la valeur d'une constante de texte. */
let types: ts.TypeChecker;

/** `[string, string]`, en lecture seule ou non, seule ou dans une union (`Paire | null`). */
function estPaire(type: ts.Type | undefined, checker: ts.TypeChecker): boolean {
  if (!type) return false;
  if (type.isUnion()) return type.types.some((x) => estPaire(x, checker));
  if (!checker.isTupleType(type)) return false;
  const membres = checker.getTypeArguments(type as ts.TypeReference);
  return membres.length === 2 && membres.every((m) => (m.flags & ts.TypeFlags.String) !== 0);
}

/** Les textes possibles d'une expression, trous numérotés dans l'ordre du texte ENTIER ; `null` si elle n'en écrit aucun. */
const variantes = (n: ts.Expression): string[] | null =>
  brut(n)?.slice(0, VARIANTES_MAX).map((s) => { let i = 0; return s.replace(/\u0000/g, () => `{${i++}}`); }) ?? null;

/** Les mêmes, chaque trou encore marqué `\0` : un choix imbriqué ne numérote pas les siens. */
function brut(n: ts.Expression): string[] | null {
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) return brut(n.expression);
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
  if (ts.isConditionalExpression(n)) {
    const a = brut(n.whenTrue); const b = brut(n.whenFalse);
    return a && b ? [...a, ...b] : a ?? b;
  }
  const morceaux: Array<string[] | null> | null = ts.isTemplateExpression(n)
    ? [[n.head.text], ...n.templateSpans.flatMap((s) => [ecrit(s.expression), [s.literal.text]])]
    : ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken ? [brut(n.left), brut(n.right)] : null;
  if (!morceaux || morceaux.every((m) => m === null)) return null;
  let sorties = [''];
  for (const m of morceaux) sorties = sorties.flatMap((s) => (m ?? ['\u0000']).map((x) => s + x));
  return sorties.slice(0, VARIANTES_MAX);
}

/** Dans un trou, seuls comptent un choix entre des textes écrits (`n > 1 ? 's' : ''`) et une constante de texte : le reste est une valeur. */
function ecrit(n: ts.Expression): string[] | null {
  if (ts.isParenthesizedExpression(n)) return ecrit(n.expression);
  if (!ts.isConditionalExpression(n)) { const type = ts.isIdentifier(n) ? types.getTypeAtLocation(n) : null; return type?.isStringLiteral() ? [type.value] : null; }
  const a = ts.isStringLiteralLike(n.whenTrue) || ts.isConditionalExpression(n.whenTrue) || ts.isTemplateExpression(n.whenTrue) ? brut(n.whenTrue) : null;
  const b = ts.isStringLiteralLike(n.whenFalse) || ts.isConditionalExpression(n.whenFalse) || ts.isTemplateExpression(n.whenFalse) ? brut(n.whenFalse) : null;
  return a && b ? [...a, ...b] : null;
}

/** Un texte sans aucune lettre hors de ses trous (« {0} : {1} ») ne se traduit pas. */
const seTraduit = (s: string): boolean => /\p{L}/u.test(s.replace(/\{\d+\}/g, ''));

export function releverTextes(web: string): Map<string, Texte> {
  const parAnglais = new Map<string, Map<string, Set<string>>>();
  const noter = (fr: ts.Expression, en: ts.Expression, fichier: string): void => {
    const lesEn = variantes(en); const lesFr = variantes(fr);
    lesEn?.forEach((e, i) => {
      if (!seTraduit(e)) return;
      const f = (lesFr && (lesFr.length === lesEn.length ? lesFr[i] : lesFr[0])) || e;
      const sens = parAnglais.get(e) ?? new Map<string, Set<string>>();
      parAnglais.set(e, sens.set(f, (sens.get(f) ?? new Set()).add(fichier)));
    });
  };
  const config = ts.parseJsonConfigFileContent(ts.readConfigFile(join(web, 'tsconfig.json'), ts.sys.readFile).config, ts.sys, web);
  const programme = ts.createProgram([...config.fileNames, ...SERVEUR.map((f) => join(web, f))], { ...config.options, noEmit: true });
  const checker = types = programme.getTypeChecker();
  for (const source of programme.getSourceFiles()) {
    const rel = relative(web, source.fileName).split('\\').join('/');
    if (!SERVEUR.includes(rel) && (!/^(app|components|lib)\//.test(rel) || HORS.some((h) => h.test(rel)))) continue;
    /** Deux listes jumelles, `['commande', 'commandes']` et `['order', 'orders']` : une paire par rang. */
    const noterListes = (fr: ts.Expression, en: ts.Expression): boolean => {
      if (!ts.isArrayLiteralExpression(fr) || !ts.isArrayLiteralExpression(en)) return false;
      fr.elements.forEach((f, i) => { const e = en.elements[i]; if (e) noter(f, e, rel); });
      return true;
    };
    const visiter = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && (n.expression.text === 't' || n.expression.text === 'ici') && n.arguments.length === 2) {
        noter(n.arguments[0]!, n.arguments[1]!, rel);
      } else if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'dire' && n.arguments.length === 3) {
        noter(n.arguments[1]!, n.arguments[2]!, rel);
      } else if (ts.isCallExpression(n) && n.arguments.length === 3 && noterListes(n.arguments[1]!, n.arguments[2]!)) {
        return visiter(n.arguments[0]!);
      } else if (ts.isObjectLiteralExpression(n)) {
        const prop = (nom: string): ts.Expression | undefined => n.properties.filter(ts.isPropertyAssignment).find((p) => p.name.getText(source) === nom)?.initializer;
        const fr = prop('fr'); const en = prop('en');
        if (fr && en && noterListes(fr, en)) return;
        if (fr && en) noter(fr, en, rel);
        // `{ label: '…', reason: '…', en: { label: '…', reason: '…' } }` : l'état du numéro, écrit par le serveur.
        else if (en && ts.isObjectLiteralExpression(en)) {
          for (const p of en.properties.filter(ts.isPropertyAssignment)) { const f = prop(p.name.getText(source)); if (f) noter(f, p.initializer, rel); }
        }
      } else if (ts.isArrayLiteralExpression(n) && n.elements.length === 2 && estPaire(checker.getContextualType(n), checker)) {
        noter(n.elements[0]!, n.elements[1]!, rel);
      }
      ts.forEachChild(n, visiter);
    };
    visiter(source);
  }
  const textes = new Map<string, Texte>();
  for (const [en, sens] of parAnglais) {
    const plusieurs = sens.size > 1 && !/\{\d+\}/.test(en);
    if (!plusieurs) textes.set(en, { fr: [...sens.keys()][0]!, fichiers: [...new Set([...sens.values()].flatMap((s) => [...s]))] });
    else for (const [fr, f] of sens) textes.set(cleHomonyme(en, fr), { fr, fichiers: [...f] });
  }
  return textes;
}
