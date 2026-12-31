import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { estClientOpenai, iaDuClient } from '../oauth/clients';
import type { PreHandler } from '../auth/middleware';
import { traiterMessage, erreurDeParsing, lotRefuse, refusDuPlafondDuJour, plafondQuiRefuse, VERSION_PROTOCOLE, type ContexteMcp } from '../mcp/serveur';
import { OUTILS, type DepsMcp } from '../mcp/outils';
import { cleIdDe, compterOuRefuser, type ApiUsageGuard } from '../api/usage-guard';
import { adresseDeLHote, enTeteWwwAuthenticate, type AdressesOauth } from '../oauth/metadonnees';
import { PREFIXE_ACCES } from '../oauth/jetons';
import { preciserRoute } from '../ops/latence-http';
import { rattacherAuBudgetDeLEspace } from '../db/budget-requete';
import type { Parole } from '../agences/parole';
import { traiterPourUneAgence } from '../mcp/agence';
import { METHODES_EVENEMENTS } from '../mcp/evenements';
import { reponseDuMarchand } from '../mcp/marchand';
import { NOM_DU_GUIDE } from '../mcp/guide';
import { NOMS_OUTILS_AGENCE, type DepsAgenceMcp } from '../mcp/outils-agence';
import { familleDeLaRequete } from '../auth/famille-appel';

/** Les noms du catalogue, figé dans le code : seuls eux deviennent un motif de mesure. */
const NOMS_OUTILS: ReadonlySet<string> = new Set([...OUTILS.map((o) => o.nom), NOM_DU_GUIDE, ...NOMS_OUTILS_AGENCE]);

/** L'outil qu'appelle un message `tools/call`, s'il est du catalogue ; `null` pour tout autre message ou nom. */
export function outilAppele(message: object): string | null {
  const m = message as { method?: unknown; params?: unknown };
  if (m.method !== 'tools/call' || typeof m.params !== 'object' || m.params === null) return null;
  const nom = (m.params as { name?: unknown }).name;
  return typeof nom === 'string' && NOMS_OUTILS.has(nom) ? nom : null;
}

/**
 * La route MCP : `POST /mcp`, un seul chemin, sans état, relayée par le front comme `/api/backend/*`.
 * 🔴 L'autorisation est celle de `/v1` : une clé d'API en Bearer, ou un jeton d'accès OAuth de notre serveur
 * (migration 0204), avec des scopes, révocables et limités en débit. Un jeton porte une personne, admin de
 * l'espace, relue à chaque appel : c'est elle qui signe les écritures.
 *
 * `adresses` : les noms publics de l'API (`PUBLIC_API_URL` et sa seconde), `null` quand rien n'est posé. Ils décident du
 * `WWW-Authenticate` du 401, qui fait ouvrir la connexion OAuth à Claude. 🔴 Posé seulement quand l'hôte appelé
 * est l'un des leurs, et pour CELUI-LÀ : sur un autre nom (l'ancien `mba.messagingme.app`), la ressource annoncée (`api.`) ne correspondrait pas à
 * l'adresse appelée (RFC 9728, 3.3), et un client à clé révoquée partirait vers une connexion qui ne peut pas
 * aboutir. Jamais sur `/v1`, ni sur un 403 ou un 429 : seul ce 401 ouvre une connexion.
 *
 * `paroleDe` : au nom de qui répondre (`null` : au nôtre). 🔴 Lue AVANT l'outil : sa panne ne fait pas échouer une écriture faite.
 */
export function registerMcp(
  app: FastifyInstance, deps: DepsMcp, prehandlers: PreHandler[], usage: ApiUsageGuard, adresses: AdressesOauth | null,
  paroleDe: (tenantId: string) => Promise<Parole | null>, agence: DepsAgenceMcp,
): void {
  /**
   * Un crochet de route, et pas la garde : la garde sert aussi `/v1` et le relais. Il voit aussi le 401 rendu par
   * la garde, puisqu'il appartient à la route.
   */
  const annoncerConnexion = async (req: FastifyRequest, reply: FastifyReply, payload: unknown): Promise<unknown> => {
    const adresse = adresses !== null && reply.statusCode === 401 ? adresseDeLHote(adresses, req.host) : null;
    if (adresse) {
      // `invalid_token` seulement quand un jeton OAuth a été présenté : sans authentification, la RFC 6750 veut un
      // en-tête sans code d'erreur, et une clé refusée n'est pas un jeton.
      const jeton = req.headers.authorization?.startsWith(`Bearer ${PREFIXE_ACCES}`) === true;
      reply.header('www-authenticate', enTeteWwwAuthenticate(adresse.api, jeton ? 'invalid_token' : undefined));
    }
    return payload;
  };
  const opts = { preHandler: prehandlers, onSend: annoncerConnexion };

  app.post('/mcp', opts, async (req, reply) => {
    // 🔴 L'espace vient de la clé ou du jeton résolu, jamais d'un paramètre : impossible de désigner l'espace d'un autre. Seule exception,
    // la personne d'une agence chez un de SES clients, que la base vérifie à chaque appel (`src/mcp/agence.ts`).
    const tenantId = req.auth?.tenantId;
    if (!tenantId) return reply.code(401).send({ error: 'clé d’API requise' });
    // 🔴 Les appels MCP d'un espace partagent un seul budget de connexions (`src/db/budget-requete.ts`, incident 18) :
    // Claude lance plusieurs outils en parallèle, et un budget par appel laissait une session prendre tout le pool.
    rattacherAuBudgetDeLEspace(tenantId);
    const client = req.apiClientOauth ?? null;
    const ctx: ContexteMcp = {
      tenantId, scopes: req.apiScopes ?? [], personne: req.apiPersonne ?? null, acces: cleIdDe(req),
      sansVente: client !== null && estClientOpenai(client), ia: iaDuClient(client),
      // Le plafond du jour que la garde vient de compter pour cet appel d'outil (`SuiviDuJour`) : son résultat le redit.
      plafondDuJour: req.plafondDuJour ?? null,
    };

    // Un message par requête, donc une unité : c'est le refus du lot JSON-RPC, plus bas, qui rend ce compte honnête. Un
    // appel d'outil et un message de protocole se comptent à part, par la règle du plafond (`familleDAppel`).
    if (!await compterOuRefuser(usage, req, reply, familleDeLaRequete(req) === 'appel' ? 'mcp.call' : 'mcp.protocole')) return reply;

    reply.header('MCP-Protocol-Version', VERSION_PROTOCOLE);

    const corps = req.body;
    if (corps === undefined || corps === null || typeof corps !== 'object') {
      return reply.code(200).send(erreurDeParsing());
    }

    // 🔴 Un seul message par requête : le lot JSON-RPC est refusé. Le débit se compte une fois par requête HTTP ;
    // un tableau ferait passer des milliers d'envois Meta réels pour une seule unité. Le lot a d'ailleurs été
    // retiré de MCP dans la version que ce serveur annonce (2025-06-18).
    if (Array.isArray(corps)) {
      return reply.code(200).send(lotRefuse());
    }

    // Le temps de chaque outil, sous son nom (incidents 12 à 14 : `POST /mcp` lent, sans dire lequel). Un nom hors du
    // catalogue reste sous `/mcp` : la mesure ne doit pas compter une ligne par nom inventé.
    const outil = outilAppele(corps);
    if (outil !== null) preciserRoute(req, `/mcp tools/call:${outil}`);
    // Les événements à part : un abonnement attend la réponse d'une adresse d'ailleurs, dix secondes au plus, et `events/list` dit
    // qu'un client les voit. Trois noms connus, jamais celui du corps.
    else {
      const evenement = METHODES_EVENEMENTS.find((m) => m === (corps as { method?: unknown }).method);
      if (evenement !== undefined) preciserRoute(req, `/mcp ${evenement}`);
    }

    const parole = await paroleDe(tenantId);
    const { personne } = ctx;
    const dUneAgence = personne !== null && (await deps.offres.offreDe(tenantId)).agence?.role === 'agence';
    // 🔴 Le plafond du mois, du jour ou de l'heure atteint : la garde a laissé passer l'appel pour qu'il soit refusé ICI, en
    // résultat d'outil que l'assistant redit, avant tout outil et avant le détour d'une agence. La parole d'un marchand
    // s'y applique ensuite. Seuls passent les outils qui servent à en sortir (`OUTILS_OUVERTS_AU_PLAFOND`).
    const plein = plafondQuiRefuse(req.plafondDuJour, outil);
    const brute = plein !== null
      ? refusDuPlafondDuJour(corps, plein, ctx.sansVente === true)
      : dUneAgence ? await traiterPourUneAgence(deps, agence, { ...ctx, personne }, corps) : await traiterMessage(deps, ctx, corps);
    const reponse = parole === null ? brute : reponseDuMarchand(corps, brute, parole);
    // Notification : rien à répondre. 202 avec un corps vide, pas un 200 avec `null`, qu'un client lirait
    // comme une réponse malformée.
    if (reponse === null) return reply.code(202).send();
    return reply.code(200).send(reponse);
  });

  /**
   * GET sur le même chemin : un serveur peut y ouvrir un flux SSE ; celui-ci n'a rien à dire spontanément, et le
   * protocole autorise le 405. Elle est comptée quand même : elle traverse le préhandler de clé (un lookup), et une
   * boucle dessus serait sinon invisible.
   */
  app.get('/mcp', opts, async (req, reply) => {
    const tenantId = req.auth?.tenantId;
    if (!tenantId) return reply.code(401).send({ error: 'clé d’API requise' });
    if (!await compterOuRefuser(usage, req, reply, 'mcp.refus')) return reply;
    return reply.code(405).send({ error: 'ce serveur MCP ne pousse rien : utilise POST' });
  });
}
