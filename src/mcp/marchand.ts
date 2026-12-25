import { dire, source, type Parole } from '../agences/parole';
import { SERVEUR_INFO } from './serveur';
import { OUTILS_DE_VENTE, PAGE_TARIFS, varianteSansVente } from './vente';
import type { SchemaEntree } from './outils';

/**
 * CE QUE CLAUDE LIT CHEZ LE CLIENT D'UNE AGENCE (marque blanche) : les mêmes outils, au nom de son agence, sans ceux qui vendent.
 * Sur la réponse finie, à deux portes : la route `/mcp`, et l'assistant de la console. 🔴 Jamais dans `traiterMessage` : l'assistant
 * y lit d'abord l'adresse de l'écran, qu'il compare à la nôtre.
 */

/** Ceux dont la réponse n'est que notre prose (étapes, consignes, prix du numéro) : une phrase qui vend y est tue. */
const NOTRE_PROSE: ReadonlySet<string> = new Set([
  'get_setup_state', 'start_whatsapp_connection', 'watch_whatsapp_connection', 'activate_number', 'request_number_code',
]);

type Dite = (texte: string) => string;
/** Un numéro de téléphone seul est une donnée, même au Royaume-Uni : `source` le prendrait pour le numéro que nous fournissons. */
const UN_NUMERO = /^\+?[\d\s().-]+$/;
const prose = (p: Parole, avant: Dite = (t) => t): Dite => (t) => (UN_NUMERO.test(t) ? t : source(avant(t), p));

export function parcourir<T>(valeur: T, dite: Dite): T {
  if (typeof valeur === 'string') return dite(valeur) as T;
  if (Array.isArray(valeur)) return valeur.map((v) => parcourir(v, dite)) as T;
  if (typeof valeur !== 'object' || valeur === null) return valeur;
  return Object.fromEntries(Object.entries(valeur).map(([k, v]) => [k, parcourir(v, dite)])) as T;
}

/** Le texte sans les phrases qui portent une de ces adresses. */
export const sansLesPhrases = (texte: string, adresses: readonly string[]): string =>
  (texte.match(/[\s\S]+?(?:[.!?](?=\s|$)|$)/g) ?? []).filter((phrase) => !adresses.some((o) => phrase.includes(o))).join('').trim();

/**
 * Une phrase qui renvoie à notre page de l'offre renvoie à l'agence ; l'adresse seule devient celle de l'aide, d'où la demande part à
 * l'agence. 🔴 Rien d'autre ne se retire ici : le reste peut être une donnée de la boutique (un prix dans sa base de connaissance).
 */
function vers(p: Parole): Dite {
  const offres = [`${p.notreConsole}/offre`, PAGE_TARIFS];
  return (texte) => {
    if (!offres.some((o) => texte.includes(o))) return dire(texte, p);
    if (/^\S+$/.test(texte)) return `${p.console}/support`;
    return dire(`${sansLesPhrases(texte, offres)} Voyez avec ${p.nom}, qui tient la formule de cet espace.`.trim(), p);
  };
}

/** Le texte d'un bloc : de la prose, ou un objet JSON rangé dedans, dont seules les valeurs se disent. */
export function texteDuMarchand(outil: string, texte: string, p: Parole): string {
  const dite: Dite = NOTRE_PROSE.has(outil) ? prose(p, vers(p)) : vers(p);
  if (/^[{[]/.test(texte)) {
    try {
      return JSON.stringify(parcourir(JSON.parse(texte) as unknown, dite), null, texte.includes('\n') ? 2 : undefined);
    } catch { /* de la prose qui commence par une accolade */ }
  }
  return dite(texte);
}

/** Les outils tels que l'espace les voit : `schema` est la clé sous laquelle chacun range le sien. */
export function outilsDuMarchand<C extends string, O extends { name: string; description: string } & Record<C, unknown>>(outils: readonly O[], schema: C, p: Parole): O[] {
  return outils.filter((o) => !OUTILS_DE_VENTE.has(o.name)).map((o) => {
    const v = varianteSansVente(o.name, { description: o.description, entree: o[schema] as SchemaEntree });
    const dite: Dite = NOTRE_PROSE.has(o.name) ? prose(p) : (t) => dire(t, p);
    return { ...o, description: dite(v.description), [schema]: parcourir(v.entree, dite) };
  });
}

/** La réponse de `/mcp` à ce message. Une image garde ses octets. */
export function reponseDuMarchand<R>(message: object, reponse: R, p: Parole): R {
  const { method, params } = message as { method?: unknown; params?: { name?: unknown } };
  const r = reponse as { result?: { tools?: unknown; content?: Array<{ type: string; text?: string }>; structuredContent?: unknown } } | null;
  if (r === null) return reponse;
  if (method === 'tools/list' && Array.isArray(r.result?.tools)) {
    return { ...r, result: { ...r.result, tools: outilsDuMarchand(r.result.tools as Array<{ name: string; description: string; inputSchema: unknown }>, 'inputSchema', p) } } as R;
  }
  if (method === 'initialize') return parcourir({ ...r, result: { ...r.result, serverInfo: { ...SERVEUR_INFO, name: 'whatsapp-console' } } }, vers(p)) as R;
  if (method !== 'tools/call' || !Array.isArray(r.result?.content)) return parcourir(reponse, vers(p));
  const outil = typeof params?.name === 'string' ? params.name : '';
  return {
    ...r,
    result: {
      ...r.result,
      content: r.result.content.map((b) => (b.type === 'text' && b.text !== undefined ? { ...b, text: texteDuMarchand(outil, b.text, p) } : b)),
      ...(r.result.structuredContent === undefined ? {} : { structuredContent: parcourir(r.result.structuredContent, vers(p)) }),
    },
  } as R;
}
