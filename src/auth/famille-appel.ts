import type { FastifyRequest } from 'fastify';

/**
 * Ce qu'une requête de l'API publique compte : un APPEL (toute requête de `/v1`, du relais, et un appel d'outil de
 * `/mcp`), ou un MESSAGE DE PROTOCOLE de `/mcp`, compté à part (`src/auth/plafond-espace.ts`).
 *
 * 🔴 UNE SEULE RÈGLE, LUE AUX DEUX ENDROITS QUI COMPTENT : la garde de clé (`makeRequireApiKey`, le plafond) et la route
 * `/mcp` (le garde d'usage).
 *
 * 🔴 SEUL `tools/call` EXÉCUTE UN OUTIL, et `events/subscribe` appelle une adresse et écrit en base : les deux sont des appels
 * (`METHODES_APPEL`). Tout le reste de `/mcp` est un message de protocole : `initialize`, une notification, `ping`,
 * `tools/list`, `events/list`, `events/unsubscribe` (une suppression, sans appel sortant), une méthode inconnue, un corps
 * illisible, un lot (refusé par la route) et le `GET` (405). Aucun n'atteint quoi que ce soit de coûteux : ni outil, ni appel
 * à Meta ou à un modèle. Une méthode de `src/mcp/serveur.ts` qui travaillerait pour de bon doit donc entrer dans cette liste.
 *
 * Seule la méthode compte : un `tools/call` mal formé (sans `jsonrpc`, sans `id`) reste un appel, pour qu'aucune forme ne
 * fasse passer un outil hors du plafond des appels.
 */
/**
 * `webhook` : un appel reçu par un webhook entrant (`src/http/webhook-entrant.ts`, décision de Julien du 2026-12-30). Il prend
 * un appel à l'espace, sous les mêmes clés que l'API ; ses trois différences sont écrites sur `PlafondEspace.consommer`.
 */
export type FamilleAppel = 'appel' | 'protocole' | 'webhook';

/** Le chemin du serveur MCP, tel que la route le déclare (`src/http/mcp.ts`). */
const CHEMIN_MCP = '/mcp';
const METHODES_APPEL: ReadonlySet<unknown> = new Set(['tools/call', 'events/subscribe']);

/** `route` : le motif de la route montée (`req.routeOptions.url`), jamais l'adresse reçue, que l'appelant écrit. */
export function familleDAppel(requete: { route: string | undefined; methode: string; corps: unknown }): FamilleAppel {
  if (requete.route !== CHEMIN_MCP) return 'appel';
  const { methode, corps } = requete;
  if (methode !== 'POST' || typeof corps !== 'object' || corps === null || Array.isArray(corps)) return 'protocole';
  return METHODES_APPEL.has((corps as { method?: unknown }).method) ? 'appel' : 'protocole';
}

/** La famille d'une requête reçue. Le corps est déjà lu quand la garde passe (`preHandler`). */
export function familleDeLaRequete(req: FastifyRequest): FamilleAppel {
  // Une requête sans route montée (un double de test, un appel hors de Fastify) est un appel, le compte le plus strict.
  return familleDAppel({ route: req.routeOptions?.url, methode: req.method, corps: req.body });
}

/**
 * La requête est-elle un appel d'outil de `/mcp` (`tools/call`) ? C'est là, et là seulement, que le refus du plafond du jour
 * se rend en résultat d'outil plutôt qu'en 429 (`SuiviDuJour`, `src/auth/plafond-espace.ts`) : la route `/mcp` le lit.
 */
export function estAppelDOutilMcp(req: FastifyRequest): boolean {
  return familleDeLaRequete(req) === 'appel' && req.routeOptions?.url === CHEMIN_MCP && (req.body as { method?: unknown }).method === 'tools/call';
}
