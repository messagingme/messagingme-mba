// scripts/vitrine/grille-whatsapp.ts
// La grille de Meta que le simulateur de coûts de la vitrine lit (/outils/simulateur-couts-whatsapp/, 2026-12-15).
//
// La vitrine est statique : elle ne lit pas la base. Elle porte donc une COPIE DATÉE de la grille de Meta, écrite ici
// dans `site/outils/grille-whatsapp.json`, depuis le même fichier que celui chargé dans `/ops` (« Tarifs en EUR » de
// developers.facebook.com/docs/whatsapp/pricing, converti en csv) et par le même lecteur (`lireGrilleCsv`). Meta change sa
// grille au 1er d'un trimestre avec un mois de préavis : le jour où une nouvelle grille est chargée dans `/ops`, on lance
//   npm run vitrine:grille -- <fichier.csv> <AAAA-MM-JJ, date d'entrée en vigueur>
// `tests/vitrine-outil-couts.test.ts` tient la forme du fichier (les marchés et leurs pays sont ceux de `marches-meta.ts`).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lireGrilleCsv } from '../../src/credit-whatsapp/grille-csv';
import { MARCHES_META } from '../../src/credit-whatsapp/marches-meta';
import type { TarifGrille } from '../../src/credit-whatsapp/grille';

export const FICHIER_GRILLE = fileURLToPath(new URL('../../site/outils/grille-whatsapp.json', import.meta.url));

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

export function ecrireGrille(g: GrilleVitrine): void {
  writeFileSync(FICHIER_GRILLE, `${JSON.stringify(g, null, 1)}\n`);
}

function main(): void {
  const [csv, date] = process.argv.slice(2);
  if (!csv || !date) throw new Error('usage : npm run vitrine:grille -- <fichier.csv> <AAAA-MM-JJ>');
  const lu = lireGrilleCsv(readFileSync(csv, 'utf8'));
  if (!lu.ok) throw new Error(lu.erreur);
  const g = grilleVitrine(lu.tarifs, date);
  ecrireGrille(g);
  console.log(`${Object.keys(g.marches).length} marchés, grille du ${date}, écrite dans site/outils/grille-whatsapp.json`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
