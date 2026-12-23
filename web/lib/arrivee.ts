/** Les deux usages, chacun avec son accord. Ici et pas dans `mesure.ts`, qui importe React : la compilation racine lit ce fichier (par `lib/api.ts`), et la CI racine n'a pas les paquets de `web/`. */
export interface ChoixMesure { mesure: boolean; pub: boolean }

/**
 * CE QUE LE VISITEUR APPORTE EN ARRIVANT SUR LA CONSOLE (plan docs/superpowers/plans/2026-12-22-mesure-des-inscriptions.md),
 * lu UNE fois au premier chargement et gardé en mémoire : une navigation interne (« Créer un espace » depuis `/login`, une
 * page protégée qui renvoie à la connexion) perdait tout, et aucun compte ne portait les identifiants de Meta.
 *
 * La vitrine met dans l'adresse : `accord` (le choix de sa bannière : `m` la mesure, `p` la publicité, `0` rien), `fbc` et
 * `fbp` (Meta), `_gl` (le même visiteur pour GA4) et `src` (d'où il venait).
 *
 * 🔴 `accord` n'est cru que si la page précédente EST la vitrine : dans une adresse, n'importe qui peut écrire l'accord de
 * quelqu'un d'autre. Rien n'est écrit dans le navigateur ici (`choixCourant`, `lib/mesure.ts`, garde un accord reçu).
 */
export interface Arrivee {
  /** L'adresse d'arrivée, sa partie après `?`. */
  recherche: string;
  /** La page précédente était l'un de nos sites : un visiteur, pas un client qui ouvre sa console. */
  depuisNosSites: boolean;
  /** Le choix fait sur la vitrine, `null` sans choix. */
  accord: ChoixMesure | null;
  gl: string | null;
  /** « source | page d'entrée », bornée comme le serveur la lit (`src/auth/provenance.ts`). */
  provenance: string;
  /** Le site d'où vient la visite quand il n'est pas à nous, et ses `utm_*` : ce que GA4 attend d'une arrivée directe. */
  referent: string;
  campagne: string;
}

const VITRINE = 'https://app.messagingme.fr';
const NOS_SITES: readonly string[] = [VITRINE, 'https://www.messagingme.fr', 'https://messagingme.fr'];
const CLES_UTM = ['utm_source', 'utm_medium', 'utm_campaign'] as const;
const PROVENANCE = /^[\p{L}\p{N} .,_|/%+=~:()-]{1,200}$/u;

/** L'origine d'un site, `''` pour tout le reste : une application Android se dit `android-app://…`, sans origine. */
function origineDe(adresse: string): string {
  try {
    const u = new URL(adresse);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : '';
  } catch { return ''; }
}

/** La première partie du chemin : la suite peut être un secret (le jeton d'un lien d'inscription, d'une invitation). */
function pageSansSecret(chemin: string): string {
  return `/${chemin.split('/')[1] ?? ''}`;
}

export function lireArrivee(recherche: string, precedente: string, chemin: string, ici = ''): Arrivee {
  const p = new URLSearchParams(recherche);
  const origine = origineDe(precedente);
  const depuisNosSites = NOS_SITES.includes(origine);
  const dit = p.get('accord');
  const accord = origine === VITRINE && dit !== null && /^(0|mp?|p)$/.test(dit)
    ? { mesure: dit.includes('m'), pub: dit.includes('p') } : null;
  const utm = CLES_UTM.flatMap((c) => { const v = p.get(c); return v ? [[c, v] as const] : []; });
  const exterieur = !depuisNosSites && origine !== '' && origine !== ici;
  const source = utm.map(([, v]) => v).join('/') || (origine !== '' && origine !== ici ? new URL(origine).hostname : 'direct');
  const provenance = [p.get('src') ?? '', `${source} | ${pageSansSecret(chemin)}`.slice(0, 200)].find((v) => PROVENANCE.test(v));
  return {
    recherche,
    depuisNosSites,
    accord,
    gl: p.get('_gl'),
    provenance: provenance ?? `direct | ${pageSansSecret(chemin)}`,
    referent: exterieur ? `${origine}/` : '',
    campagne: new URLSearchParams(utm.map(([c, v]) => [c, v])).toString(),
  };
}

let courante: Arrivee | null = null;

export function arriveeCourante(): Arrivee {
  if (typeof window === 'undefined') return lireArrivee('', '', '/');
  // 🔴 Toute la console charge ce module : une arrivée illisible ne doit jamais l'empêcher de s'ouvrir.
  try {
    courante ??= lireArrivee(window.location.search, document.referrer, window.location.pathname, window.location.origin);
  } catch {
    courante = lireArrivee('', '', '/');
  }
  return courante;
}

/** L'adresse sans ce qui n'a servi qu'à l'arrivée, ou `null` si elle n'en portait rien : un lien recopié ne le porte plus. */
export function adresseSansArrivee(adresse: string): string | null {
  const u = new URL(adresse);
  const avant = u.search;
  for (const c of ['accord', 'src', '_gl']) u.searchParams.delete(c);
  return u.search === avant ? null : `${u.pathname}${u.search}${u.hash}`;
}

// Lu dès le chargement du script, avant tout effet : une page peut remplacer son adresse en montant.
if (typeof window !== 'undefined') arriveeCourante();
