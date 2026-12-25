import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * LE PRODUIT NE DIT PLUS « CLAUDE » POUR « L'IA QUI PILOTE L'ESPACE » (plan 2026-12-25-tunnel-numero-tous-assistants, lot 2) :
 * les clients arrivent par n'importe quelle IA. Un e-mail, un écran ou un refus dit « votre IA » ; un texte rendu à l'IA dit
 * « you » et « the person » (en français, « l'IA » ou « une IA connectée »).
 *
 * Est lu : chaque chaîne (littéral, gabarit, texte JSX) de `src` et de la console, sans les commentaires. Garde « Claude » ce
 * qui parle vraiment de Claude, et seulement s'il est inscrit ici, avec sa raison. Une exception devenue inutile est refusée.
 */
const RACINE = join(__dirname, '..');
const LUS = ['src', 'web/app', 'web/components', 'web/lib'];

/** Un fichier ou un dossier entier (préfixe du chemin). */
const BLOCS: ReadonlyArray<readonly [prefixe: string, raison: string]> = [
  ['web/components/PiloterDepuisClaude.tsx', 'l’installation du plugin de Claude Code'],
  ['web/app/demarrer/', 'la page du plugin de Claude Code'],
  ['web/lib/demarrer.ts', 'les commandes du plugin, et le bloc « brancher votre IA » de llms.txt, qui nomme chaque produit'],
  ['web/components/ShopifyBrancher.tsx', 'Shopify branché par le plugin'],
  ['web/components/ReglageShopify.tsx', 'Shopify branché par le plugin'],
  ['web/components/UtiliserAvecIA.tsx', 'les onglets nomment chaque produit'],
  ['web/app/developers/', 'les pages développeurs, traitées à part (lot 4)'],
  ['web/components/doc-api/', 'les pages développeurs, traitées à part (lot 4)'],
  ['web/lib/doc-', 'les pages développeurs, traitées à part (lot 4)'],
  ['web/lib/exemples-code.ts', 'les pages développeurs, traitées à part (lot 4)'],
  ['web/lib/mcp-outils.ts', 'les pages développeurs, traitées à part (lot 4)'],
  ['src/aide/', 'les fiches d’aide et la FAQ, traitées à part'],
  ['src/agent/modeles.ts', 'le nom des modèles d’un agent IA'],
  ['src/oauth/clients.ts', 'le nom vérifié des clients d’Anthropic'],
  ['src/csm/banc.ts', 'le banc d’essai joue le CSM dans Claude Code ; aucun client ne le lit'],
];

const SKILL_SHOPIFY = 'depuis Claude Code, la skill shopify le fait';
/** Une phrase, dans un fichier : son extrait exact, blancs ramenés à un seul. */
const PHRASES: ReadonlyArray<readonly [fichier: string, extrait: string, raison: string]> = [
  ['src/mise-en-ligne/envois.ts', 'déclaré dans Claude par ', 'la source de consentement d’un envoi au oui entre dans l’empreinte de sa clé d’idempotence : la réécrire ferait repartir un envoi repris autour d’un déploiement'],
  ['web/lib/aide-fiche.ts', 'Depuis Claude Code : ', 'l’usage du plugin dans une fiche d’aide'],
  ['web/lib/aide-fiche.ts', 'From Claude Code: ', 'l’usage du plugin dans une fiche d’aide'],
  ['web/app/accueil/page.tsx', 'depuis Claude Code, Cursor ou l’API', 'une liste de produits'],
  ['web/app/accueil/page.tsx', 'from Claude Code, Cursor or the API', 'une liste de produits'],
  ['web/components/EncartOffre.tsx', 'depuis Claude Code, Cursor ou l’API', 'une liste de produits'],
  ['web/components/EncartOffre.tsx', 'from Claude Code, Cursor or the API', 'une liste de produits'],
  ['web/components/OutilsParFormule.tsx', 'Claude Code, Codex ou ChatGPT', 'une liste de produits'],
  ['web/components/OutilsParFormule.tsx', 'Claude Code, Codex or ChatGPT', 'une liste de produits'],
  ['web/lib/questions-numero.ts', 'Claude Code / Codex', 'une liste de produits'],
  ['web/components/CarteFormule.tsx', 'Claude Code', 'le logo et le compte d’outils de ce produit'],
  ['web/app/autoriser/page.tsx', '(Claude, ChatGPT…)', 'une liste de produits'],
  ['web/app/autoriser/page.tsx', 'lues par Claude et traitées par Anthropic, qui édite Claude', 'affichée quand le client EST Claude'],
  ['web/app/autoriser/page.tsx', 'read by Claude and processed by Anthropic, the company behind Claude', 'affichée quand le client EST Claude'],
  ['src/mcp/outils-agent.ts', 'the model is Claude ', 'le modèle d’un agent IA'],
  ['src/mcp/outils-compte.ts', '(Claude, Claude Code)', 'les clients vérifiés, par leur nom'],
  ['src/mcp/outils-compte.ts', 'can call itself Claude Code', 'le nom qu’un client non vérifié peut se donner'],
  ['src/index.ts', ', depuis Claude Code', 'l’origine réelle d’un espace, dans l’alerte à l’équipe'],
  ['src/shopify/collections.pg.ts', SKILL_SHOPIFY, 'une compétence du plugin'],
  ['src/shopify/collections.ts', SKILL_SHOPIFY, 'une compétence du plugin'],
  ['src/shopify/etiquettes.ts', SKILL_SHOPIFY, 'une compétence du plugin'],
  ['src/shopify/reprise.ts', SKILL_SHOPIFY, 'une compétence du plugin'],
  ['src/csm/methode.ts', 'Si Claude Code refuse l’appel', 'la compétence du plugin, jamais la console'],
  ['src/csm/methode.ts', 'branché dans Claude (', 'la compétence du plugin, jamais la console'],
  ['src/csm/consigne.ts', 'avec Claude Code et le plugin Messaging Me', 'un niveau que seul le plugin monte'],
  ['src/csm/consigne.ts', 'son Claude ou son Codex', 'deux produits nommés, texte recopié dans le plugin'],
  ['src/csm/consigne.ts', 'sont ceux de Claude Code', 'les outils du plugin'],
  ['src/csm/besoins/donnees-du-client.ts', 'Claude ou votre Codex', 'deux produits nommés, texte recopié dans le plugin'],
  ['src/csm/besoins/donnees-du-client.ts', 'son Claude ', 'deux produits nommés, texte recopié dans le plugin'],
  ['src/csm/besoins/rappel-rendez-vous.ts', '/messagingme:rappels dans Claude Code', 'une commande du plugin'],
  ['src/csm/besoins/relance-devis-panier.ts', 'depuis Claude ou Codex', 'deux produits nommés, texte recopié dans le plugin'],
];

function fichiers(dossier: string): string[] {
  return readdirSync(join(RACINE, dossier), { withFileTypes: true }).flatMap((e) => {
    const f = `${dossier}/${e.name}`;
    if (e.isDirectory()) return fichiers(f);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [f] : [];
  });
}

/** Les chaînes d'une source qui disent « Claude ». */
function chaines(fichier: string, source: string): { ligne: number; texte: string }[] {
  if (!/\bClaude\b/.test(source)) return [];
  const sf = ts.createSourceFile(fichier, source, ts.ScriptTarget.Latest, true, fichier.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { ligne: number; texte: string }[] = [];
  const visiter = (n: ts.Node): void => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)) {
      // Dans une requête, un commentaire SQL reste un commentaire.
      const texte = (fichier.endsWith('.pg.ts') ? n.text.replace(/--.*$/gm, '') : n.text).replace(/\s+/g, ' ');
      if (/\bClaude\b/.test(texte)) out.push({ ligne: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, texte });
    }
    ts.forEachChild(n, visiter);
  };
  visiter(sf);
  return out;
}

const TROUVEES = LUS.flatMap(fichiers).flatMap((f) => chaines(f, readFileSync(join(RACINE, f), 'utf8')).map((c) => ({ fichier: f, ...c })));

function horsExceptions(fichier: string, texte: string): boolean {
  if (BLOCS.some(([p]) => fichier.startsWith(p))) return false;
  const reste = PHRASES.filter(([f]) => f === fichier).reduce((t, [, extrait]) => t.split(extrait).join(' '), texte);
  return /\bClaude\b/.test(reste);
}

describe('« votre IA », pas « Claude »', () => {
  it('🔴 aucune phrase du produit ne nomme Claude hors des exceptions écrites ici', () => {
    const fautives = TROUVEES.filter((c) => horsExceptions(c.fichier, c.texte)).map((c) => `${c.fichier}:${c.ligne} « ${c.texte.trim().slice(0, 140)} »`);
    expect(fautives, 'dites « votre IA » (« you » et « the person » dans un texte rendu à l’IA), ou inscrivez la phrase aux exceptions de tests/mots-ia.test.ts avec sa raison').toEqual([]);
  });

  it('aucune exception morte', () => {
    const mortes = [
      ...BLOCS.filter(([p]) => !TROUVEES.some((c) => c.fichier.startsWith(p))).map(([p]) => p),
      ...PHRASES.filter(([f, extrait]) => !TROUVEES.some((c) => c.fichier === f && c.texte.includes(extrait))).map(([f, extrait]) => `${f} « ${extrait} »`),
    ];
    expect(mortes, 'ces exceptions ne servent plus : retirez-les de tests/mots-ia.test.ts').toEqual([]);
  });

  it('une traduction de la console ne nomme Claude que si le texte d’origine le nomme', () => {
    const dossier = join(RACINE, 'web', 'lib', 'langues');
    const fautives = readdirSync(dossier).filter((f) => f.endsWith('.json')).flatMap((f) =>
      Object.entries(JSON.parse(readFileSync(join(dossier, f), 'utf8')) as Record<string, string>)
        .filter(([cle, texte]) => texte.includes('Claude') && !cle.includes('Claude')).map(([cle]) => `${f} « ${cle.slice(0, 100)} »`));
    expect(fautives).toEqual([]);
  });

  it('garde de la garde : lit les chaînes, les gabarits et le JSX, jamais les commentaires', () => {
    const lues = (f: string, s: string): string[] => chaines(f, s).map((c) => c.texte);
    expect(lues('a.tsx', '// Claude\n/* Claude */ const a = "à Claude"; const b = `par Claude ${a} et Claude`; const c = <p>Chez Claude</p>;'))
      .toEqual(['à Claude', 'par Claude ', ' et Claude', 'Chez Claude']);
    expect(lues('a.pg.ts', 'const q = `select 1 -- Claude\n from t`;')).toEqual([]);
    expect(horsExceptions('web/components/EncartOffre.tsx', 'depuis Claude Code, Cursor ou l’API, ou par Claude')).toBe(true);
    expect(horsExceptions('web/components/EncartOffre.tsx', 'depuis Claude Code, Cursor ou l’API')).toBe(false);
  });
});
