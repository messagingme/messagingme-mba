import Fastify, { type FastifyInstance, type FastifyRequest, type InjectOptions } from 'fastify';
import { buildServer, modulesDeRoutes, type ClasseDAcces, type Gardes } from '../../src/server';
import { DROITS } from '../../src/offres/offres';
import { STATUT_REFUS_OFFRE } from '../../src/offres/refus';
import type { SourceOffres } from '../../src/offres/offre.pg';
import { gardesOuvertes } from '../gardes';
import { GardeUsageMemoire } from '../aide/usage';
import { FakeQueue } from '../fake-queue';

/**
 * LES ROUTES DE LA CONSOLE, ET CELLES QUE LE PRO PEUT APPELER (lot 1 du CSM virtuel, brique B1).
 *
 * 🔴 L'INVENTAIRE VIENT DU REGISTRE, ET L'OFFRE SE MESURE. Chaque module `tenant` de `modulesDeRoutes` est monté seul,
 * comme dans `tests/offres-fonctions.test.ts`, et chacune de ses routes est appelée par un espace Pro : l'étape d'offre
 * réelle refuse en 402 AVANT le handler une route réservée au Business ou à l'Entreprise. Aucune liste de ces routes
 * n'est écrite à la main, donc aucune ne peut dériver ; une route ajoutée demain entre ici sans que personne l'inscrive.
 * ⚠️ Le critère est le 402 SANS handler atteint : une route ouverte au Pro dont le handler répond lui-même 402 (HubSpot
 * qui refuse de BRANCHER sans sa fonction) reste ouverte au Pro.
 */

export interface RouteDeConsole {
  readonly module: string;
  readonly methode: string;
  readonly chemin: string;
  /** `METHODE /chemin`, sans le préfixe `/tenants/:tenantId` que portent presque toutes : la clé de `ADRESSES`. */
  readonly cle: string;
  readonly ouverteAuPro: boolean;
}

/** Une route de console, et chaque clé de sa requête (`req.query`) que la route a lue (B10, livraison 8a). */
export interface LecturesDeRoute extends RouteDeConsole {
  readonly lues: readonly string[];
  /** Son handler a-t-il été atteint au moins une fois ? Jamais atteint, la sonde n'a rien pu lire de lui. */
  readonly atteinte: boolean;
}

/** Une route que l'inventaire de la console ne monte pas (B10, livraison 8a). */
export interface RouteHorsEspace {
  /** Son module, `null` pour une route que `buildServer` pose lui-même, hors du registre (`/live`, `/health`). */
  readonly module: string | null;
  readonly classe: ClasseDAcces | null;
  /** `METHODE /chemin`, le chemin entier. */
  readonly cle: string;
}

export const cleDe = (methode: string, chemin: string): string =>
  `${methode} ${chemin.replace(/^\/tenants\/:tenantId(?=\/|$)/, '')}`;

const bouchon = (): unknown => new Proxy(function () {} as never, {
  get: (_c, p) => (typeof p === 'symbol' || p === 'then' ? undefined : bouchon()),
  apply: () => bouchon(),
});
/** Des dépendances bouchonnées, sauf ces valeurs : ce qu'un module lit AU MONTAGE doit en être une vraie. */
const bouchonne = (valeurs: Record<string, unknown> = {}): never => new Proxy(valeurs, {
  get: (c, p) => (typeof p === 'symbol' ? undefined : Object.hasOwn(c, p) ? c[p] : bouchon()),
}) as never;
const espacePro: SourceOffres = { offreDe: async () => ({ offre: 'pro', droits: DROITS.pro, retourEnBaseLe: null }) };
const adminT1 = async (req: FastifyRequest): Promise<void> => {
  (req as { auth?: unknown }).auth = { tenantId: 't1', userId: 'u1', role: 'admin' };
};
const gardesDeLInventaire = (): Gardes => ({ ...gardesOuvertes, auth: adminT1, admin: adminT1, encadrement: adminT1, adminOuLien: adminT1, offres: espacePro });
/**
 * L'adresse publique de l'API, comme en production (`PUBLIC_API_URL`) : sans elle, l'OAuth devant `/mcp` ne monte aucune
 * route. Celle de l'auto-attaque ; l'inventaire de la console garde le défaut, ses routes n'en dépendent pas.
 */
const BASE_OAUTH = 'https://api.exemple.test';
/** L'OAuth compose au montage l'adresse de sa page de consentement, sur celle de la console. */
const AVEC_OAUTH = bouchonne({ oauth: bouchonne({ appUrl: 'https://console.exemple.test' }) });
const modules = (deps: never = bouchonne(), baseOauth?: string) =>
  modulesDeRoutes(deps, new GardeUsageMemoire(120, 0, () => Date.now(), 0), undefined, baseOauth);
const methodesDe = (m: string | string[]): string[] => (Array.isArray(m) ? m : [m]).filter((x) => x !== 'HEAD' && x !== 'OPTIONS');

/**
 * 🔴 LA SONDE DES LECTURES (B10, livraison 8a). La requête arrive avec une `query` qui note chaque clé LUE (une propriété
 * demandée, testée par `in` ou par `Object.hasOwn`), posée dès son arrivée (`onRequest`) : une clé que lit un preHandler
 * de la route, ou la validation de son schéma de requête, est notée comme celle que lit le handler. La parité des champs,
 * elle, ne voit que le corps des écritures. La route est rejouée :
 * - avec ses paramètres d'adresse à « x », au format d'un identifiant, puis d'un nombre : un handler qui refuse « x »
 *   avant de lire sa requête la lit alors (`/stats/errors/:code/contacts` ne lit la sienne qu'avec un code numérique ;
 *   un identifiant mal formé est le premier refus de la plupart des handlers à paramètre) ;
 * - et pour chacun, avec une valeur dans chaque clé déjà lue, tant qu'une clé neuve apparaît : une clé que le handler ne
 *   lit que si une autre est donnée (le rang d'urgence du curseur de l'Inbox ne se lit qu'avec ses deux autres moitiés) ;
 * - et avec deux valeurs, différentes ou non, dans chaque paire de clés déjà lues (relecture de la 8a) : une branche qui
 *   exige une date ICI et un identifiant LÀ (le point de reprise du fil, `afterAt` et `afterId`) n'est atteinte que
 *   par elles.
 * ⚠️ LIMITE : une clé lue seulement après une branche que la sonde n'atteint pas lui échappe : un paramètre d'adresse
 * qu'aucune des trois formes ne satisfait, ou deux paramètres d'adresse de formes différentes (tous prennent la même à
 * la fois), une valeur qu'aucune de `VALEURS` ne satisfait, trois clés ou plus qui en exigent chacune une différente,
 * un service qui répond autrement que les bouchons ; et une clé lue ailleurs que dans `query` : dans une COPIE de la
 * requête passée plus loin (aucun handler d'aujourd'hui ne copie la sienne : mesuré, aucun ne l'énumère), ou dans
 * l'adresse brute (`req.url`, que lisent seulement des routes signées hors des espaces).
 */
const UUID = '00000000-0000-4000-8000-000000000001';
const PARAMETRES = ['x', UUID, '1'] as const;
const VALEURS = ['1', 'true', '2026-01-01', UUID] as const;
/** Ce que tout objet porte : demandé par le moteur ou par un `hasOwnProperty`, ce n'est pas une clé de la requête. */
const HERITE: ReadonlySet<string> = new Set([...Object.getOwnPropertyNames(Object.prototype), 'then', 'toJSON']);

function requeteQuiNote(query: unknown, lues: Set<string>): object {
  const note = (p: string | symbol): void => {
    if (typeof p === 'string' && !HERITE.has(p)) lues.add(p);
  };
  return new Proxy(typeof query === 'object' && query !== null ? query : {}, {
    get: (c, p, r) => { note(p); return Reflect.get(c, p, r); },
    has: (c, p) => { note(p); return Reflect.has(c, p); },
    getOwnPropertyDescriptor: (c, p) => { note(p); return Reflect.getOwnPropertyDescriptor(c, p); },
  });
}

interface Montee { readonly methode: string; readonly chemin: string; atteinte: boolean; readonly lues: Set<string> }

function requete(r: Montee, parametre: string, query: Record<string, string>): InjectOptions {
  const avecCorps = r.methode !== 'GET' && r.methode !== 'DELETE';
  return {
    method: r.methode as never,
    url: r.chemin.replace(':tenantId', 't1').replace(/:[A-Za-z_]+/g, parametre).replace('*', parametre),
    query,
    ...(avecCorps ? { payload: {}, headers: { 'content-type': 'application/json' } } : {}),
  };
}

async function rejouer(app: FastifyInstance, r: Montee): Promise<void> {
  // Une route sans paramètre d'adresse n'a qu'une adresse : ses trois formes la rejoueraient trois fois à l'identique.
  const formes = new Map(PARAMETRES.map((p) => [requete(r, p, {}).url, p]));
  for (const parametre of formes.values()) {
    await app.inject(requete(r, parametre, {}));
    for (let avant = -1; r.lues.size > avant;) {
      avant = r.lues.size;
      for (const v of VALEURS) await app.inject(requete(r, parametre, Object.fromEntries([...r.lues].map((k) => [k, v]))));
      // Deux clés, deux valeurs : au plus 78 paires sur seize couples (`GET /contacts`, treize clés).
      const cles = [...r.lues];
      for (const [i, a] of cles.entries()) {
        for (const b of cles.slice(i + 1)) {
          for (const va of VALEURS) for (const vb of VALEURS) await app.inject(requete(r, parametre, { [a]: va, [b]: vb }));
        }
      }
    }
  }
}

/** Une route montée et appelée : ouverte au Pro, son handler atteint, et ce qu'elle a lu de sa requête sous la sonde. */
export interface RouteAppelee {
  readonly methode: string;
  readonly chemin: string;
  readonly ouverteAuPro: boolean;
  readonly atteinte: boolean;
  readonly lues: readonly string[];
}

/**
 * Monte des routes sur une instance jetable et appelle chacune comme un espace Pro ; avec `sonder`, la sonde des lectures
 * suit chaque route ouverte au Pro. Exportée pour le test de la sonde elle-même.
 */
export async function appelerLesRoutes(monter: (app: FastifyInstance) => void, sonder: boolean): Promise<RouteAppelee[]> {
  const app = Fastify({ logger: false });
  const montees: Montee[] = [];
  app.addHook('onRoute', (r) => {
    for (const methode of methodesDe(r.method)) {
      const montee: Montee = { methode, chemin: r.url, atteinte: false, lues: new Set() };
      montees.push(montee);
      const handler = r.handler;
      // L'enveloppe ne garde que le constat que le handler a été atteint : l'offre se mesure par lui.
      r.handler = function (this: unknown, ...a: Parameters<typeof handler>) {
        if (a[0].method === methode) montee.atteinte = true;
        return handler.apply(this as never, a);
      };
    }
  });
  // La sonde, dès l'arrivée de la requête, avant les étapes de la route (relecture de la 8a).
  if (sonder) {
    app.addHook('onRequest', async (req) => {
      const montee = montees.find((m) => m.methode === req.method && m.chemin === req.routeOptions.url);
      if (montee) (req as { query: unknown }).query = requeteQuiNote(req.query, montee.lues);
    });
  }
  monter(app);
  await app.ready();
  const appelees: RouteAppelee[] = [];
  for (const r of montees) {
    const res = await app.inject(requete(r, 'x', {}));
    const refuseeParLOffre = res.statusCode === STATUT_REFUS_OFFRE && !r.atteinte;
    if (sonder && !refuseeParLOffre) await rejouer(app, r);
    appelees.push({ methode: r.methode, chemin: r.chemin, ouverteAuPro: !refuseeParLOffre, atteinte: r.atteinte, lues: [...r.lues].sort() });
  }
  await app.close();
  return appelees;
}

async function inventorier(sonder: boolean): Promise<LecturesDeRoute[]> {
  const gardes = gardesDeLInventaire();
  const toutes: LecturesDeRoute[] = [];
  for (const m of modules()) {
    if (m.acces !== 'tenant') continue;
    for (const r of await appelerLesRoutes((app) => m.monte(app, gardes), sonder)) {
      toutes.push({ module: m.nom, cle: cleDe(r.methode, r.chemin), ...r });
    }
  }
  return toutes;
}

export const routesDeConsole = (): Promise<RouteDeConsole[]> => inventorier(false);
/** L'inventaire, et pour chaque route ouverte au Pro les clés de sa requête que son handler lit (la sonde ci-dessus). */
export const lecturesDeConsole = (): Promise<LecturesDeRoute[]> => inventorier(true);

/**
 * Les routes de `printRoutes` (un arbre de préfixes), chemins entiers. Exportée pour son propre test : le serveur construit
 * au plus juste n'a aujourd'hui que des routes à plat, et l'arbre d'un serveur plus fourni ne s'y lirait pas autrement.
 */
export function clesDuServeur(app: FastifyInstance): string[] {
  const pile: string[] = [];
  const cles: string[] = [];
  for (const ligne of app.printRoutes({ commonPrefix: false }).split('\n')) {
    const m = /^([\s│]*)(?:├──|└──)\s(.*?)(?:\s\(([A-Z, ]+)\))?\s*$/.exec(ligne);
    if (!m) continue;
    pile.length = Math.floor(m[1]!.length / 4);
    pile.push(m[2]!.trim());
    for (const methode of methodesDe((m[3] ?? '').split(',').map((x) => x.trim()).filter((x) => x !== ''))) {
      cles.push(`${methode} ${pile.join('').replace(/\/{2,}/g, '/')}`);
    }
  }
  return cles;
}

/**
 * LES ROUTES HORS ESPACE (B10, livraison 8a) : celles des modules du registre d'une autre classe que `tenant` (la
 * connexion, l'OAuth, l'exploitation, les webhooks reçus, les adresses à code, l'API publique), et celles que
 * `buildServer` pose hors du registre : les routes du serveur construit au plus juste qu'aucun module ne déclare. Avec
 * l'inventaire de la console, chaque route de l'API (`buildServer`) est relevée. Les deux autres processus n'en sont pas :
 * le service de la filière application (`npm run application`, sa santé et ses routes internes signées) et le worker
 * (`npm run worker`).
 * ⚠️ LIMITE : une route que `buildServer` ne poserait qu'avec une dépendance de plus que la file échapperait à ce
 * relevé ; il n'en pose aujourd'hui que deux, sans condition (`/live`, `/health`), et une troisième que si
 * `OPENAI_APPS_CHALLENGE` est posée (`/.well-known/openai-apps-challenge`, le jeton public de l'annuaire d'OpenAI), que
 * ce relevé, construit sans elle, ne voit pas.
 */
export async function routesHorsEspace(): Promise<RouteHorsEspace[]> {
  const gardes = gardesDeLInventaire();
  const routes: RouteHorsEspace[] = [];
  const duRegistre = new Set<string>();
  for (const m of modules(AVEC_OAUTH, BASE_OAUTH)) {
    const app = Fastify({ logger: false });
    const cles: string[] = [];
    app.addHook('onRoute', (r) => {
      for (const methode of methodesDe(r.method)) cles.push(`${methode} ${r.url}`);
    });
    m.monte(app, gardes);
    await app.ready();
    await app.close();
    for (const cle of cles) {
      duRegistre.add(cle);
      if (m.acces !== 'tenant') routes.push({ module: m.nom, classe: m.acces, cle });
    }
  }
  const serveur = buildServer({ queue: new FakeQueue(), openaiAppsChallenge: '' } as never);
  await serveur.ready();
  for (const cle of clesDuServeur(serveur)) if (!duRegistre.has(cle)) routes.push({ module: null, classe: null, cle });
  await serveur.close();
  return routes;
}
