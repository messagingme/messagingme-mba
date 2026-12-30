import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Langue } from '../../web/lib/partage/langues';
import { LANGUES_DU_SITE, type Condition, type Regle } from './prix';

/**
 * CHACUN ARRIVE DANS SA LANGUE, SELON SON PAYS (plan `2026-12-29-vitrine-neuf-langues.md`). La carte ci-dessous est celle de
 * Julien (2026-12-29) ; elle n'est PAS celle de la console (`langueDuPays`), qui part du navigateur. `npm run vitrine:langue` en
 * tire deux jeux de règles dans `site/vercel.json` : les redirections de l'accueil français, et la réponse de `/langue.json`, que
 * `site/site.js` demande sur les autres pages françaises pour suivre leur `hreflang`. `tests/vitrine-langue.test.ts` les rejoue.
 * 🔴 Un robot n'est jamais redirigé : Google lit surtout depuis les États-Unis et ne verrait plus l'accueil français.
 * Ouvrir une langue du site : l'ajouter à `LANGUES_DU_SITE`, puis relancer cette commande et `vitrine:prix`.
 */
const SITE = fileURLToPath(new URL('../../site/', import.meta.url));

/** Les pays d'une seule langue. Tout pays absent d'ici et de `AU_CHOIX` lit l'anglais. */
const PAYS: Readonly<Record<Exclude<Langue, 'en'>, string>> = {
  // La France et son outre-mer (Guyane comprise), Monaco, Haïti, l'Afrique francophone.
  fr: 'FR MC GP MQ GF RE YT BL MF PM NC PF WF TF HT MA DZ TN EH MR SN CI ML BF NE TG BJ GN GA CG CD CF TD DJ KM BI MG',
  // L'Amérique du Sud et centrale, sauf le Brésil et les pays de langue anglaise ; la Guinée équatoriale.
  es: 'ES AD MX GT HN SV NI CR PA CU DO PR CO VE EC PE BO CL AR UY PY SR GQ',
  pt: 'BR PT AO MZ CV GW ST TL',
  de: 'DE AT LI',
  it: 'IT SM VA',
  tr: 'TR',
  id: 'ID',
  ar: 'SA OM JO IQ SY YE PS EG LY SD',
};

/** Les pays à plusieurs langues : la première langue du navigateur choisit parmi `parmi`, sinon `sinon`. */
const AU_CHOIX: ReadonlyArray<{ pays: string; parmi: readonly Langue[]; sinon: Langue }> = [
  { pays: 'BE CA MU SC RW VU', parmi: ['fr'], sinon: 'en' },
  { pays: 'CH', parmi: ['de', 'fr', 'it'], sinon: 'en' },
  { pays: 'LU', parmi: ['de'], sinon: 'fr' },
  { pays: 'CM', parmi: ['en'], sinon: 'fr' },
];

const lettres = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const CODES = lettres.flatMap((a) => lettres.map((b) => a + b));
const liste = (s: string): string[] => s.split(' ');
/** Une langue pas encore en ligne se lit en anglais. */
const enLigne = (l: Langue): (typeof LANGUES_DU_SITE)[number] => LANGUES_DU_SITE.find((x) => x === l) ?? 'en';

/** Chaque pays de la carte et sa langue, celle du site complet : ce que les tests comparent aux codes officiels. */
export const CARTE: ReadonlyArray<[string, Langue]> = (Object.keys(PAYS) as Array<keyof typeof PAYS>).flatMap((l) => liste(PAYS[l]).map((p): [string, Langue] => [p, l]));
export const PAYS_AU_CHOIX: readonly string[] = AU_CHOIX.flatMap((c) => liste(c.pays));

/** La langue du site pour ce pays et ce navigateur (`Accept-Language`), sans regarder encore si elle est en ligne. */
export function langueDuSite(pays: string | null, navigateur: string | null): Langue {
  const choix = AU_CHOIX.find((c) => pays !== null && liste(c.pays).includes(pays));
  if (choix) return choix.parmi.find((l) => (navigateur ?? '').startsWith(l)) ?? choix.sinon;
  return CARTE.find(([p]) => p === pays)?.[1] ?? 'en';
}

const entete = (key: string, valeurs?: readonly string[], suite = ''): Condition => ({ type: 'header', key, ...(valeurs && { value: `(?:${valeurs.join('|')})${suite}` }) });
const PAYS_DU_VISITEUR = 'x-vercel-ip-country';
const navigue = (l: readonly Langue[]): Condition => entete('accept-language', l, '.*');

/** Un vrai navigateur, celui de WhatsApp compris, se présente ainsi ; un aperçu de lien (`WhatsApp/2`), `curl` ou un programme sans nom, non. */
const NAVIGATEUR: Condition = { type: 'header', key: 'user-agent', value: 'Mozilla/.*' };
/** Les robots qui se présentent comme un navigateur, par un morceau de leur nom. 🔴 `Bot` et `bot`, jamais `BOT` : c'est la fin du nom des téléphones CUBOT. */
const ROBOTS = ['[Bb]ot', '[Cc]rawl', '[Ss]pider', '[Pp]review', 'externalhit', 'meta-external', 'Google-', '-Google', 'GoogleOther', 'Lighthouse', '-User', 'Slurp', 'Embedly', 'archiver', '[Vv]alidator'];
const ROBOT: Condition = { type: 'header', key: 'user-agent', value: `.*(?:${ROBOTS.join('|')}).*` };
/** On ne redirige qu'à l'arrivée : ni dans le site, ni depuis la console, qui sait déjà dans quelle langue elle l'ouvre. */
const DE_CHEZ_NOUS: Condition = { type: 'header', key: 'referer', value: 'https://(?:app\\.messagingme\\.fr|console\\.messagingme\\.app)/.*' };
/** Un lien qui dit sa langue (`?langue=fr`, nos e-mails en français) la garde : `src/emails-produit/rendu.ts`, et `site/site.js`. */
const DIT_SA_LANGUE: Condition = { type: 'query', key: 'langue' };
/** Le choix fait par la planète, posé par `site/site.js` au clic. */
export const COOKIE = 'mm-langue';

type Decision = { langue: (typeof LANGUES_DU_SITE)[number]; has?: Condition[]; missing?: Condition[] };

/** La carte en règles qui s'excluent l'une l'autre : une redirection vers le français n'existe pas, l'ordre ne peut donc rien trancher. */
function decisions(): Decision[] {
  const seuls = CODES.filter((c) => !PAYS_AU_CHOIX.includes(c));
  return [
    { langue: 'en', missing: [entete(PAYS_DU_VISITEUR)] },
    ...LANGUES_DU_SITE.map((langue) => ({ langue, has: [entete(PAYS_DU_VISITEUR, seuls.filter((c) => enLigne(langueDuSite(c, null)) === langue))] })),
    ...AU_CHOIX.flatMap(({ pays, parmi, sinon }): Decision[] => [
      ...parmi.map((l) => ({ langue: enLigne(l), has: [entete(PAYS_DU_VISITEUR, liste(pays)), navigue([l])] })),
      { langue: enLigne(sinon), has: [entete(PAYS_DU_VISITEUR, liste(pays))], missing: [navigue(parmi)] },
    ]),
  ];
}

export type Redirection = Regle & { permanent: boolean };

/** L'accueil français : le choix gardé d'abord, puis le pays. Vercel garde les paramètres de l'adresse (`utm_*`, `fbclid`). */
export function redirections(): Redirection[] {
  const jamais = [DE_CHEZ_NOUS, ROBOT, DIT_SA_LANGUE];
  return [
    ...LANGUES_DU_SITE.map((langue): Decision => ({ langue, has: [{ type: 'cookie', key: COOKIE, value: langue }] })),
    ...decisions().map((d) => ({ ...d, missing: [...(d.missing ?? []), { type: 'cookie', key: COOKIE }] })),
  ].filter((d) => d.langue !== 'fr')
    .map(({ langue, has, missing }) => ({ source: '/', has: [NAVIGATEUR, ...(has ?? [])], missing: [...(missing ?? []), ...jamais], destination: `/${langue}/`, permanent: false }));
}

/** `/langue.json`, la même carte pour les autres pages. */
export function reponses(): Regle[] {
  return [{ langue: 'fr' as const, has: [ROBOT] }, ...decisions()]
    .map(({ langue, ...conditions }) => ({ source: '/langue.json', ...conditions, destination: `/langue/${langue}.json` }));
}

/** Les redirections de l'accueil se reconnaissent à leur source, seule de la configuration à valoir « / ». */
export const deLAccueil = (r: { source: string }): boolean => r.source === '/';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(join(SITE, 'langue'), { recursive: true });
  for (const l of LANGUES_DU_SITE) writeFileSync(join(SITE, 'langue', `${l}.json`), `${JSON.stringify(l)}\n`);
  const chemin = join(SITE, 'vercel.json');
  const config = JSON.parse(readFileSync(chemin, 'utf8')) as { redirects: Redirection[]; rewrites: Regle[] };
  config.redirects = [...config.redirects.filter((r) => !deLAccueil(r)), ...redirections()];
  config.rewrites = [...config.rewrites.filter((r) => r.source !== '/langue.json'), ...reponses()];
  writeFileSync(chemin, `${JSON.stringify(config, null, 2)}\n`);
  console.log('site/langue/*.json et les règles de site/vercel.json sont à jour');
}
