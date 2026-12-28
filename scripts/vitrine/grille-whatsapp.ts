// scripts/vitrine/grille-whatsapp.ts
// La grille de Meta que le simulateur de coûts de la vitrine lit (/outils/simulateur-couts-whatsapp/, 2026-12-15).
//
// La vitrine est statique : elle ne lit pas la base. Elle porte donc une COPIE DATÉE de la grille de Meta, écrite ici
// dans `site/outils/grille-whatsapp.json`, depuis le même fichier que celui chargé dans `/ops` (« Tarifs en EUR » de
// developers.facebook.com/docs/whatsapp/pricing, converti en csv) et par le même lecteur (`lireGrilleCsv`). Meta change sa
// grille au 1er d'un trimestre avec un mois de préavis : le jour où une nouvelle grille est chargée dans `/ops`, on lance
//   npm run vitrine:grille -- <fichier.csv> <AAAA-MM-JJ, date d'entrée en vigueur>
// puis `npm run vitrine:anglais` et `npm run vitrine:portugais` : le tableau des prix par pays de la page (`tableau-grille.ts`)
// suit dans les trois langues. La phrase qui annonce la grille d'APRÈS, sous le tableau, s'écrit et se retire à la main.
// `tests/vitrine-outil-couts.test.ts` tient la forme du fichier (les marchés et leurs pays sont ceux de `marches-meta.ts`).
//
// La console aussi montre les prix de la France (« Pourquoi un moyen de paiement ? », lot 2 du tunnel du numéro,
// 2026-12-17) ; elle ne lit pas `site/` à la construction : la même commande écrit sa copie,
// `web/lib/partage/grille-meta-france.ts`, que `tests/grille-meta-console.test.ts` tient égale.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lireGrilleCsv } from '../../src/credit-whatsapp/grille-csv';
import { MARCHES_META } from '../../src/credit-whatsapp/marches-meta';
import type { TarifGrille } from '../../src/credit-whatsapp/grille';
import { TABLEAU_GRILLE, tableauGrille } from './tableau-grille';

export const FICHIER_GRILLE = fileURLToPath(new URL('../../site/outils/grille-whatsapp.json', import.meta.url));
/** La page du calculateur, dont le tableau des prix par pays suit la grille. */
export const PAGE_CALCULATEUR = fileURLToPath(new URL('../../site/outils/simulateur-couts-whatsapp/index.html', import.meta.url));
export const FICHIER_GRILLE_CONSOLE = fileURLToPath(new URL('../../web/lib/partage/grille-meta-france.ts', import.meta.url));

/** Les prix d'un marché, en micro-euros, au tarif de base (palier 0). L'authentification internationale manque souvent. */
export interface PrixDuMarche {
  marketing: number;
  utility: number;
  authentication: number;
  service: number;
  authentication_international?: number;
}

export interface GrilleVitrine {
  /** 'AAAA-MM-JJ'. */
  enVigueurLe: string;
  /** Les marchés de Meta, chacun avec les pays (ISO 3166) qu'il facture et ses prix. */
  marches: Record<string, { pays: string[]; prix: PrixDuMarche }>;
}

/** La grille de la vitrine, depuis les tarifs lus. Refuse un marché sans l'un des quatre prix de base. */
export function grilleVitrine(tarifs: readonly TarifGrille[], enVigueurLe: string): GrilleVitrine {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(enVigueurLe)) throw new Error(`date d'entrée en vigueur illisible : ${enVigueurLe}`);
  const marches: GrilleVitrine['marches'] = {};
  for (const m of MARCHES_META) {
    const base = (c: string): number | undefined => tarifs.find((t) => t.marche === m.cle && t.categorie === c && t.palier === 0)?.prixMicroEur;
    const prix: Partial<PrixDuMarche> = {};
    for (const c of ['marketing', 'utility', 'authentication', 'service'] as const) {
      const p = base(c);
      if (p === undefined) throw new Error(`${m.cle} : pas de tarif ${c} dans la grille`);
      prix[c] = p;
    }
    const intl = base('authentication_international');
    if (intl !== undefined) prix.authentication_international = intl;
    marches[m.cle] = { pays: [...m.pays, ...(m.memeIndicatif ?? [])].sort(), prix: prix as PrixDuMarche };
  }
  return { enVigueurLe, marches };
}

/** La copie de la console : le marché de la France et la date, en module TypeScript. */
export function grilleConsole(g: GrilleVitrine): string {
  const fr = g.marches.FR;
  if (!fr) throw new Error('la grille n’a pas le marché FR');
  return '// GÉNÉRÉ par `npm run vitrine:grille` (scripts/vitrine/grille-whatsapp.ts) : ne pas modifier à la main.\n'
    + '// Les prix de Meta en France, en micro-euros, pour « Pourquoi un moyen de paiement ? » de la console.\n'
    + `export const GRILLE_META_FRANCE = ${JSON.stringify({ enVigueurLe: g.enVigueurLe, prix: fr.prix }, null, 2)} as const;\n`;
}

export function ecrireGrille(g: GrilleVitrine): void {
  writeFileSync(FICHIER_GRILLE, `${JSON.stringify(g, null, 1)}\n`);
  writeFileSync(FICHIER_GRILLE_CONSOLE, grilleConsole(g));
  writeFileSync(PAGE_CALCULATEUR, readFileSync(PAGE_CALCULATEUR, 'utf8').replace(TABLEAU_GRILLE, () => tableauGrille(g, 'fr')));
}

function main(): void {
  const [csv, date] = process.argv.slice(2);
  if (!csv || !date) throw new Error('usage : npm run vitrine:grille -- <fichier.csv> <AAAA-MM-JJ>');
  const lu = lireGrilleCsv(readFileSync(csv, 'utf8'));
  if (!lu.ok) throw new Error(lu.erreur);
  const g = grilleVitrine(lu.tarifs, date);
  ecrireGrille(g);
  console.log(`${Object.keys(g.marches).length} marchés, grille du ${date}, écrite dans site/outils/grille-whatsapp.json, la page du calculateur et web/lib/partage/grille-meta-france.ts`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
