// scripts/vitrine/globe-carte.ts
// À quel pays appartient chaque point du globe des clients (/nos-clients-dans-le-monde/, site/globe/donnees.js).
//
// La page ne porte aucune frontière : seulement ce qu'il faut pour allumer un pays sur toute sa surface, calculé ici depuis
// Natural Earth (domaine public, github.com/nvkelso/natural-earth-vector, dossier geojson). Les « map units » séparent les
// terres lointaines de leur État : un client français n'allume pas la Guyane, qui a son propre indicatif. À relancer pour
// changer la finesse du globe, en téléchargeant d'abord les deux fichiers hors du dépôt :
//   npx tsx scripts/vitrine/globe-carte.ts <ne_50m_admin_0_map_units.geojson> <ne_50m_lakes.geojson>
import { readFileSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

type Anneau = [number, number][];
interface Forme { properties: Record<string, unknown>; geometry: { type: 'Polygon'; coordinates: Anneau[] } | { type: 'MultiPolygon'; coordinates: Anneau[][] } }
interface Globe { treillis(pas: number): number[] }

const PAS = 1;
const DONNEES = new URL('../../site/globe/donnees.js', import.meta.url);
/** Les terres que Natural Earth laisse sans code : leur État reconnu. */
const SANS_CODE: Record<string, string> = { SOL: 'SO', CYN: 'CY' };

const formes = (fichier: string): Forme[] => (JSON.parse(readFileSync(fichier, 'utf8')) as { features: Forme[] }).features;
const anneaux = (f: Forme): Anneau[] => (f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat());

/** Ce qu'un parallèle traverse d'une forme, de bord en bord : ses trous en sortent d'eux-mêmes. */
function tranches(forme: Anneau[], lat: number): [number, number][] {
  const x: number[] = [];
  for (const a of forme) {
    for (let i = 1; i < a.length; i++) {
      const [x1, y1] = a[i - 1]!; const [x2, y2] = a[i]!;
      if ((y1 > lat) !== (y2 > lat)) x.push(x1 + (x2 - x1) * (lat - y1) / (y2 - y1));
    }
  }
  x.sort((a, b) => a - b);
  return x.flatMap((d, i) => (i % 2 ? [] : [[d, x[i + 1]!] as [number, number]]));
}

const [unites, lacs] = process.argv.slice(2);
if (!unites || !lacs) throw new Error('usage : npx tsx scripts/vitrine/globe-carte.ts <pays.geojson> <lacs.geojson>');
const pays = formes(unites).map((f) => {
  const iso = String(f.properties.ISO_A2_EH);
  return { iso: /^[A-Z]{2}$/.test(iso) ? iso : SANS_CODE[String(f.properties.ADM0_A3)], forme: anneaux(f) };
});
const eaux = formes(lacs).map(anneaux);

const module_ = { exports: {} as Globe };
runInNewContext(readFileSync(new URL('../../site/globe/globe.js', import.meta.url), 'utf8'), { module: module_ });
const points = module_.exports.treillis(PAS);

let ici = NaN; let terre: { iso: string | undefined; t: [number, number][] }[] = []; let eau: [number, number][] = [];
const codes: string[] = [];
for (let i = 0; i < points.length; i += 2) {
  const lon = points[i]!; const lat = points[i + 1]!;
  if (lat !== ici) {
    ici = lat;
    terre = pays.map((p) => ({ iso: p.iso, t: tranches(p.forme, lat) })).filter((p) => p.t.length);
    eau = eaux.flatMap((e) => tranches(e, lat));
  }
  const dans = (t: [number, number][]): boolean => t.some(([a, b]) => lon >= a && lon <= b);
  let iso = dans(eau) ? undefined : terre.find((p) => dans(p.t))?.iso;
  // La Crimée est ukrainienne pour l'ONU et pour la France ; Natural Earth la dessine avec la Russie, qui la contrôle.
  if (iso === 'RU' && lon > 32.4 && lon < 36.65 && lat > 44.3 && lat < 46.2) iso = 'UA';
  codes.push(iso ?? '.');
}

// Une suite de points d'un même pays s'écrit son code et leur nombre, en base 36 ; un point signifie la mer.
let carte = '';
for (let i = 0, n; i < codes.length; i += n) {
  for (n = 1; codes[i + n] === codes[i];) n++;
  carte += codes[i]! + (n > 1 ? n.toString(36) : '');
}
const avant = readFileSync(DONNEES, 'utf8');
const apres = avant.replace(/var PAS = .*;\n\s*var CARTE = '.*';/, () => `var PAS = ${PAS};\n  var CARTE = '${carte}';`);
if (!apres.includes(carte)) throw new Error('site/globe/donnees.js ne porte plus « var PAS » et « var CARTE » à la suite');
writeFileSync(DONNEES, apres);
console.log(`${codes.filter((c) => c !== '.').length} points de terre, ${carte.length} caractères`);
