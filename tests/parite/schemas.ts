/**
 * LA COMPARAISON D'UN SCHÉMA D'ÉCRITURE ET DE L'ENTRÉE D'UN OUTIL MCP (lot 1 du CSM virtuel, brique B1, parité des
 * champs ; plan `docs/superpowers/plans/2026-11-24-csm-lot1-b1-parite.md`).
 *
 * Les deux côtés passent par la même forme : un schéma JSON (`z.toJSONSchema` côté route, l'`entree` telle quelle côté
 * outil) mis à plat en chemins (`contenu.objectif`, `sorties[].code`), chacun avec ses types et ses bornes. Puis chaque
 * champ de la route doit se retrouver dans l'outil, avec ses types, ses valeurs permises et des bornes AU MOINS aussi
 * strictes : un modèle ne respecte que ce qu'on lui annonce, et une borne que le serveur applique sans que l'outil la
 * dise ne se découvre qu'au refus. Une entrée d'outil faite de formes (`oneOf`, le format de Meta d'un modèle) se met
 * aussi à plat forme par forme (`formes`, `components[]<BODY>.text`), et une route s'y compare par ses `noms`.
 *
 * ⚠️ UN SEUL SENS : de la route vers l'outil. Un outil plus strict, ou qui porte des champs à lui (une empreinte, un
 * code de confirmation, l'offre d'une autre route qu'il sert aussi), n'est pas un écart. Ni une obligation : un outil
 * peut fournir lui-même la valeur par défaut d'un champ que la route exige.
 *
 * ⚠️ LA FORME QUE REND `z.toJSONSchema` CHANGE D'UNE VERSION DE ZOD À L'AUTRE : un champ nullable s'écrit
 * `type: [x, null]` en 4.6.7 (le lockfile, la CI) et `anyOf` en 4.4.3 (un `node_modules` en retard). La mise à plat
 * ramène les deux à la même chose (un ensemble de types), sinon ce test serait vert à un endroit et rouge à l'autre.
 */

type Json = { readonly [k: string]: unknown };

export interface Champ {
  readonly types: ReadonlySet<string>;
  readonly enum?: readonly unknown[];
  readonly pattern?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  /** L'objet qui le porte l'exige (`required`), noté avec l'option `requis` seulement ; une fusion l'est si une forme l'exige. */
  readonly requis?: true;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
const BORNES = ['pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems'] as const;

const estObjet = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
/** `z.number().int()` s'écrit avec les bornes d'un entier sûr : ce ne sont pas des bornes que la route choisit. */
const borneReelle = (v: unknown): boolean => typeof v === 'number' && Math.abs(v) < Number.MAX_SAFE_INTEGER;

/** Le nom d'une forme : la valeur fixe de son `type` (`const`, ou un `enum` d'une seule valeur), sinon rien. */
function nomDeForme(s: Json): string | undefined {
  const t = estObjet(s.properties) ? s.properties.type : undefined;
  if (!estObjet(t)) return undefined;
  if (typeof t.const === 'string') return t.const;
  return Array.isArray(t.enum) && t.enum.length === 1 && typeof t.enum[0] === 'string' ? t.enum[0] : undefined;
}

/**
 * Met un schéma JSON à plat : chemin -> types et bornes. La racine (`''`) n'est pas rendue. Les alternatives (`anyOf`,
 * `oneOf`, `allOf`) se fusionnent sur le chemin qui les porte, la borne de la dernière visitée l'emportant.
 *
 * `formes` (B10, livraison 9a) : une alternative nommée par la valeur fixe de son `type` (un composant du format de Meta d'un
 * modèle, `{ type: "BODY", … }`) se met AUSSI à plat sous son nom, `components[]<BODY>.text`, à côté de la fusion : une route
 * s'y compare forme par forme, là où la fusion ne garderait que la borne de la dernière. Réservé à l'entrée des outils :
 * sans lui, les chemins d'une route ne changent pas.
 *
 * `requis` (relecture de la 9a) : chaque champ que l'objet qui le porte exige se note `requis`, par chemin et par forme. La
 * parité générale ne le compare pas (un outil peut fournir lui-même la valeur d'un champ que la route exige) ; le format de
 * Meta d'un modèle, si (`tests/mcp-modeles-format.test.ts`).
 */
export function aplatir(schema: unknown, options: { formes?: boolean; requis?: boolean } = {}): Map<string, Champ> {
  const racine = estObjet(schema) ? schema : {};
  const defs = { ...(estObjet(racine.$defs) ? racine.$defs : {}), ...(estObjet(racine.definitions) ? racine.definitions : {}) };
  const sortie = new Map<string, Mutable<Champ> & { types: Set<string> }>();
  const resoudre = (s: unknown): unknown => (estObjet(s) && typeof s.$ref === 'string' ? defs[s.$ref.split('/').pop() ?? ''] : s);

  const visiter = (s: unknown, chemin: string, profondeur: number, requis = false): void => {
    if (!estObjet(s) || profondeur > 20) return;
    if (typeof s.$ref === 'string') {
      visiter(resoudre(s), chemin, profondeur + 1, requis);
      return;
    }
    if (chemin !== '') {
      const champ = sortie.get(chemin) ?? { types: new Set<string>() };
      sortie.set(chemin, champ);
      const t = s.type;
      for (const x of Array.isArray(t) ? t : typeof t === 'string' ? [t] : []) champ.types.add(String(x));
      if (s.const !== undefined) champ.enum = [...(champ.enum ?? []), s.const];
      if (Array.isArray(s.enum)) champ.enum = [...(champ.enum ?? []), ...s.enum];
      if (champ.enum?.includes(null)) champ.types.add('null');
      for (const b of BORNES) if (s[b] !== undefined && (b === 'pattern' || borneReelle(s[b]))) (champ as Record<string, unknown>)[b] = s[b];
      if (borneReelle(s.exclusiveMinimum)) champ.minimum = s.exclusiveMinimum as number;
      if (borneReelle(s.exclusiveMaximum)) champ.maximum = s.exclusiveMaximum as number;
      if (options.requis === true && requis) champ.requis = true;
    }
    for (const cle of ['anyOf', 'oneOf', 'allOf'] as const) {
      const alternatives = s[cle];
      if (!Array.isArray(alternatives)) continue;
      for (const a of alternatives) {
        visiter(a, chemin, profondeur + 1, requis);
        const r = resoudre(a);
        const forme = options.formes === true && cle !== 'allOf' && estObjet(r) ? nomDeForme(r) : undefined;
        if (forme !== undefined) visiter(a, `${chemin}<${forme}>`, profondeur + 1);
      }
    }
    const requises = Array.isArray(s.required) ? s.required : [];
    if (estObjet(s.properties)) for (const [k, v] of Object.entries(s.properties)) visiter(v, chemin === '' ? k : `${chemin}.${k}`, profondeur + 1, requises.includes(k));
    if (estObjet(s.additionalProperties)) visiter(s.additionalProperties, `${chemin}{}`, profondeur + 1);
    if (estObjet(s.items)) visiter(s.items, `${chemin}[]`, profondeur + 1);
  };
  visiter(racine, '', 0);
  return sortie;
}

/** `camelCase` -> `snake_case` : la console parle camel, les outils MCP parlent snake. */
const serpent = (chemin: string): string => chemin.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

export interface Correspondance {
  /** Un champ de la route (ou un préfixe) -> son chemin dans l'outil, quand il ne se déduit pas (`''` : remonte d'un cran). */
  readonly noms?: Readonly<Record<string, string>>;
  /** Un champ de la route (et ses enfants) que l'outil ne porte pas EXPRÈS, avec la raison. */
  readonly absents?: Readonly<Record<string, string>>;
  /** Des valeurs permises par le schéma de la route que l'outil n'annonce pas EXPRÈS (le service les refuse), avec la raison. */
  readonly valeursAbsentes?: Readonly<Record<string, { readonly valeurs: readonly unknown[]; readonly raison: string }>>;
}

/** Le chemin de l'outil qu'on attend pour un chemin de la route : le nom écrit (lui ou un préfixe), sinon le même. */
function cheminDansLOutil(chemin: string, noms: Readonly<Record<string, string>>): string {
  if (Object.hasOwn(noms, chemin)) return noms[chemin]!;
  const segments = chemin.split('.');
  for (let i = segments.length - 1; i > 0; i -= 1) {
    const prefixe = segments.slice(0, i).join('.');
    if (Object.hasOwn(noms, prefixe)) {
      const reste = segments.slice(i).join('.');
      return noms[prefixe] === '' ? reste : `${noms[prefixe]}.${reste}`;
    }
  }
  return chemin;
}

const sousLePrefixe = (chemin: string, prefixe: string): boolean =>
  chemin === prefixe || chemin.startsWith(`${prefixe}.`) || chemin.startsWith(`${prefixe}[]`) || chemin.startsWith(`${prefixe}{}`);

/**
 * Les écarts entre la route et l'outil, un par ligne, triés : un champ de la route que l'outil ne porte pas (ses enfants
 * ne sont pas recomptés), un type ou une valeur permise que l'outil n'annonce pas, une borne que la route applique et
 * que l'outil n'annonce pas ou annonce plus lâche. Quand l'outil annonce une liste fermée, ses longueurs et son motif
 * vont de soi.
 */
export function ecarts(route: Map<string, Champ>, outil: Map<string, Champ>, c: Correspondance = {}): string[] {
  const noms = c.noms ?? {};
  const ignores = [...Object.keys(c.absents ?? {})];
  const sortie: string[] = [];
  for (const [chemin, r] of route) {
    if (ignores.some((a) => sousLePrefixe(chemin, a))) continue;
    const vise = cheminDansLOutil(chemin, noms);
    // Un objet que l'outil met à plat (`contenu: ''`) n'a pas de chemin à lui : seuls ses champs se comparent.
    if (vise === '') continue;
    const o = outil.get(vise) ?? outil.get(serpent(vise));
    if (o === undefined) {
      sortie.push(`${chemin} : absent de l’outil`);
      ignores.push(chemin);
      continue;
    }
    for (const t of r.types) {
      if (!o.types.has(t) && !(t === 'integer' && o.types.has('number'))) sortie.push(`${chemin} : type ${t} non annoncé`);
    }
    if (r.enum !== undefined) {
      if (o.enum === undefined) sortie.push(`${chemin} : valeurs permises non annoncées`);
      else {
        const voulues = c.valeursAbsentes?.[chemin]?.valeurs ?? [];
        for (const v of r.enum) if (v !== null && !o.enum.includes(v) && !voulues.includes(v)) sortie.push(`${chemin} : valeur ${JSON.stringify(v)} absente de l’outil`);
      }
    }
    if (o.enum === undefined && r.pattern !== undefined && o.pattern !== r.pattern) {
      sortie.push(`${chemin} : motif ${o.pattern === undefined ? 'non annoncé' : 'différent'}`);
    }
    const auPlus = (b: 'maxLength' | 'maximum' | 'maxItems'): void => {
      if (r[b] === undefined || (b === 'maxLength' && o.enum !== undefined)) return;
      if (o[b] === undefined) sortie.push(`${chemin} : ${b} ${r[b]} non annoncé`);
      else if (o[b]! > r[b]!) sortie.push(`${chemin} : ${b} annoncé ${o[b]}, la route applique ${r[b]}`);
    };
    const auMoins = (b: 'minLength' | 'minimum' | 'minItems'): void => {
      if (r[b] === undefined || (b !== 'minimum' && r[b] === 0) || (b === 'minLength' && o.enum !== undefined)) return;
      if (o[b] === undefined) sortie.push(`${chemin} : ${b} ${r[b]} non annoncé`);
      else if (o[b]! < r[b]!) sortie.push(`${chemin} : ${b} annoncé ${o[b]}, la route applique ${r[b]}`);
    };
    auPlus('maxLength'); auPlus('maximum'); auPlus('maxItems');
    auMoins('minLength'); auMoins('minimum'); auMoins('minItems');
  }
  return sortie.sort();
}
