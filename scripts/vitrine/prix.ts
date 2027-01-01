import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEVISES, TARIFS_HT, deviseDuPays, prixLisible, type Devise } from '../../web/lib/partage/devises';

/**
 * LES PRIX DU SITE DANS LA MONNAIE DU VISITEUR (plan `2026-12-25-prix-par-devise.md`, tâche 9). Les pages sont écrites en euros,
 * pour les moteurs et sans script. `site/site.js` demande `/prix.json` ; Vercel y répond par la table du pays du visiteur
 * (`site/prix/<devise>.json`, règles de `site/vercel.json`), vide en euros. `npm run vitrine:prix` écrit les deux depuis
 * `TARIFS_HT` ; `tests/vitrine-prix.test.ts` les tient égaux. 🔴 `robots.txt` ferme `/prix.json` : un moteur lit depuis les
 * États-Unis et annoncerait des dollars.
 */
const RACINE = fileURLToPath(new URL('../../', import.meta.url));
const SITE = join(RACINE, 'site');
export const LANGUES_DU_SITE = ['fr', 'en', 'pt', 'es', 'de', 'it', 'id'] as const;
export type LangueDuSite = (typeof LANGUES_DU_SITE)[number];

/** Un montant en euros tel que les pages l'écrivent, sans son symbole : « 3,50 », « 49 », et « 3.50 » en anglais. */
const enEuros = (centimes: number, langue: LangueDuSite): string => {
  const n = (centimes / 100).toFixed(centimes % 100 === 0 ? 0 : 2);
  return langue === 'en' ? n : n.replace('.', ',');
};

/** Chaque prix de la grille, en centimes d'euro, et le même dans `devise`. */
function paires(devise: Devise): Array<[number, number]> {
  const montants = (d: Devise): number[] => Object.values(TARIFS_HT[d]).flatMap((p: Readonly<Record<string, number>>) => Object.values(p));
  const euros = montants('eur');
  const vus = new Map<number, number>([[0, 0]]);
  montants(devise).forEach((m, i) => {
    const e = euros[i]!;
    // Le site ne connaît que le montant en euros : deux prix égaux en euros doivent l'être partout, sinon il se tromperait.
    if (vus.has(e) && vus.get(e) !== m) throw new Error(`prix : ${e / 100} € vaut deux montants en ${devise}, le site ne peut plus les distinguer`);
    vus.set(e, m);
  });
  return [...vus].sort((a, b) => a[0] - b[0]);
}

/** Les devises en vente en production : le visiteur d'une devise fermée lit l'euro, comme la console. */
const { environment_variables: env } = JSON.parse(readFileSync(join(RACINE, 'ops/scaleway/conteneur-api.json'), 'utf8')) as { environment_variables: { DEVISES_EN_VENTE: string } };
const EN_VENTE = env.DEVISES_EN_VENTE.split(',');

export function table(devise: Devise): Partial<Record<LangueDuSite, Record<string, string>>> {
  if (devise === 'eur' || !EN_VENTE.includes(devise)) return {};
  return Object.fromEntries(LANGUES_DU_SITE.map((l) => [l, Object.fromEntries(paires(devise).map(([e, m]) => [enEuros(e, l), prixLisible(m, devise, l)]))]));
}

const PAYS = 'x-vercel-ip-country';
export type Condition = { type: string; key: string; value?: string };
export type Regle = { source: string; has?: Condition[]; missing?: Condition[]; destination: string };

/** La table servie à chaque pays, dans l'ordre où Vercel lit ses règles : sans pays, l'euro ; hors de toute liste, le dollar. */
export function regles(): Regle[] {
  const lettres = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const codes = lettres.flatMap((a) => lettres.map((b) => a + b));
  const vers = (d: Devise): string => `/prix/${d}.json`;
  return [
    { source: '/prix.json', missing: [{ type: 'header', key: PAYS }], destination: vers('eur') },
    ...DEVISES.filter((d) => d !== 'usd').map((d) => ({
      source: '/prix.json',
      has: [{ type: 'header', key: PAYS, value: `(?:${codes.filter((c) => deviseDuPays(c) === d).join('|')})` }],
      destination: vers(d),
    })),
    { source: '/prix.json', destination: vers('usd') },
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(join(SITE, 'prix'), { recursive: true });
  for (const d of DEVISES) writeFileSync(join(SITE, 'prix', `${d}.json`), `${JSON.stringify(table(d), null, 1)}\n`);
  const chemin = join(SITE, 'vercel.json');
  const config = JSON.parse(readFileSync(chemin, 'utf8')) as { rewrites: Regle[] };
  config.rewrites = [...config.rewrites.filter((r) => r.source !== '/prix.json'), ...regles()];
  writeFileSync(chemin, `${JSON.stringify(config, null, 2)}\n`);
  console.log('site/prix/*.json et les règles de site/vercel.json sont à jour');
}
