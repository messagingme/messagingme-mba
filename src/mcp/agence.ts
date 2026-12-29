import { CLIENT_INCONNU } from '../agences/gestes';
import { estUuid } from '../http/scope';
import { lienDansLEspace, liensDansLEspace } from './ecran';
import { parcourir, sansLesPhrases } from './marchand';
import type { DepsMcp, PersonneMcp, SchemaEntree } from './outils';
import { NOMS_OUTILS_AGENCE, OUTILS_AGENCE_QUI_VENDENT, outilsDeLAgence, type DepsAgenceMcp } from './outils-agence';
import { adresseOffre } from '../offres/refus';
import type { CodeRefus, PrecisionsRefus } from './saisie';
import { rendreRefus, traiterMessage, type ContexteMcp, type ReponseRpc } from './serveur';
import { OUTILS_DE_VENTE, varianteSansVente } from './vente';

/**
 * UNE AGENCE GÈRE SES CLIENTS PAR CLAUDE. Une personne de l'agence a, sur sa seule connexion, les outils de l'agence
 * (`outils-agence.ts`) et tous ceux de la console, à qui elle dit chaque fois DANS QUEL ESPACE : `client`, ajouté ici à leur schéma et
 * retiré avant l'outil, qui ne sait rien des agences.
 *
 * 🔴 LA PORTE. Un appel chez un client passe par `entrer` et rien d'autre : l'espace servi est celui que la base rend, jamais celui
 * de l'argument, et la personne y agit avec SON compte chez ce client. Rien n'est retenu d'un appel à l'autre. Une clé d'API n'entre
 * pas ici : sans personne, elle ne voit que l'espace de l'agence, comme avant.
 */
const DANS_L_AGENCE = 'agency';
/** Vendus dans la console, sans objet ici : `get_agency_billing` et `set_client_plan` les remplacent. Le Crédit IA, lui, est à l'agence. */
const RETIRES: ReadonlySet<string> = new Set([...OUTILS_DE_VENTE].filter((nom) => nom !== 'buy_credit'));
/** Ce qu'une application crée meurt avec son autorisation, qui est dans l'espace de l'agence : chez un client, ces accès se créent dans sa console. */
const DANS_SA_CONSOLE: Readonly<Record<string, string>> = {
  create_api_key: '/developers/keys', create_webhook_endpoint: '/developers/evenements', update_webhook_endpoint: '/developers/evenements',
};
const REFUS_DE_FORMULE: ReadonlySet<unknown> = new Set(['plan_required', 'plan_limit']);
const DE_L_AGENCE: ReadonlySet<string> = new Set(NOMS_OUTILS_AGENCE);
/** Mettre un WhatsApp en service se fait chez un client : l'agence elle-même en est un, créé à son nom, sinon rien ne paierait ce numéro. */
const CHEZ_UN_CLIENT: ReadonlySet<string> = new Set(['get_setup_state', 'start_whatsapp_connection', 'watch_whatsapp_connection']);

export const INSTRUCTIONS_AGENCE =
  ' This account is an agency: it manages one workspace per client. list_clients comes first; every other tool takes client, the id of the '
  + 'client\'s workspace, or "agency" for the agency\'s own workspace. Never guess the client: ask when the request does not say which one.';

const CLIENT = {
  type: 'string', maxLength: 36,
  description: 'Which workspace: the client id (list_clients), or "agency" for the agency\'s own workspace.',
} as const;

type Outil = { name: string; description: string; inputSchema: SchemaEntree };
const outilsDe = (r: ReponseRpc): Outil[] => (r !== null && 'result' in r ? (r.result as { tools: Outil[] }).tools : []);

function avecClient(o: Outil): Outil {
  const { description, entree } = varianteSansVente(o.name, { description: o.description, entree: o.inputSchema });
  return { ...o, description, inputSchema: { ...entree, properties: { client: CLIENT, ...entree.properties }, required: ['client', ...(entree.required ?? [])] } };
}

export async function traiterPourUneAgence(
  deps: DepsMcp, agence: DepsAgenceMcp, ctx: ContexteMcp & { personne: PersonneMcp }, message: object,
): Promise<ReponseRpc> {
  const { id, method, params } = message as { id?: unknown; method?: unknown; params?: { name?: unknown; arguments?: unknown } };
  const siens: ContexteMcp = { ...ctx, outils: outilsDeLAgence(agence).filter((o) => ctx.sansVente !== true || !OUTILS_AGENCE_QUI_VENDENT.has(o.nom)) };
  const nom = typeof params?.name === 'string' ? params.name : '';
  if (method === 'tools/call' && DE_L_AGENCE.has(nom)) return dansLEspace(await traiterMessage(deps, siens, message), ctx.tenantId, ctx.tenantId);
  if (method !== 'tools/call' || (typeof id !== 'string' && typeof id !== 'number')) {
    const r = await traiterMessage(deps, ctx, message);
    if (r === null || !('result' in r)) return r;
    if (method === 'initialize') {
      const { instructions, ...reste } = r.result as { instructions: string };
      return { ...r, result: { ...reste, instructions: instructions + INSTRUCTIONS_AGENCE } };
    }
    if (method !== 'tools/list') return r;
    const tools = [...outilsDe(await traiterMessage(deps, siens, message)), ...outilsDe(r).filter((o) => !RETIRES.has(o.name)).map(avecClient)];
    return { ...r, result: { tools } };
  }

  const refuser = (texte: string, code: CodeRefus, p?: PrecisionsRefus): ReponseRpc => ({ jsonrpc: '2.0', id, result: { ...rendreRefus(texte, code, p), isError: true } });
  const args = typeof params?.arguments === 'object' && params.arguments !== null && !Array.isArray(params.arguments) ? params.arguments as Record<string, unknown> : {};
  const { client, ...reste } = args;
  if (client === undefined || client === '') {
    return refuser('client requis : l’identifiant d’un client (list_clients), ou « agency » pour l’espace de l’agence. Rien n’a été fait.', 'invalid_args');
  }
  const appel = { ...message, params: { ...params, arguments: reste } };
  if (client === DANS_L_AGENCE && CHEZ_UN_CLIENT.has(nom)) {
    return refuser('Un numéro WhatsApp se relie chez un client, jamais dans l’espace de l’agence. Demandez à la personne pour quel client (list_clients) ; pour le WhatsApp de l’agence elle-même, create_client à son nom. Rien n’a été fait.', 'invalid_args');
  }
  if (client === DANS_L_AGENCE) return dansLEspace(await traiterMessage(deps, ctx, appel), ctx.tenantId, ctx.tenantId);

  const chez = typeof client === 'string' && estUuid(client) ? await agence.gestes.agences.entrer(ctx.tenantId, client, ctx.personne.userId) : null;
  if (chez === null) return refuser(CLIENT_INCONNU.erreur, 'not_found');
  if (OUTILS_DE_VENTE.has(nom)) {
    return refuser('Rien ne s’achète dans l’espace d’un client : sa formule, son IA et sa ligne de crédit se règlent par set_client_plan, set_client_ai et set_client_credit_line.', 'unsupported');
  }
  if (Object.hasOwn(DANS_SA_CONSOLE, nom)) {
    return refuser('Chez un client, cet accès se crée dans sa console.', 'unsupported', { action: lienDansLEspace(ctx.tenantId, chez.id, DANS_SA_CONSOLE[nom]!) });
  }
  const r = await traiterMessage(deps, { ...ctx, tenantId: chez.id, personne: { userId: chez.userId, autorisationId: ctx.personne.autorisationId } }, appel);
  return dansLEspace(deSaFormule(r, chez.nom, ctx.sansVente === true), ctx.tenantId, chez.id);
}

type Resultat = { content?: Array<{ type: string; text?: string }>; structuredContent?: { code?: CodeRefus; message?: string; cause?: string }; isError?: boolean };

/** Une fonction ou une place que la formule du client n'a pas : c'est l'agence qui la change, pas la page de l'offre. */
function deSaFormule(r: ReponseRpc, nom: string, sansVente: boolean): ReponseRpc {
  const cause = r !== null && 'result' in r ? (r.result as Resultat).structuredContent : undefined;
  if (r === null || !('result' in r) || cause?.code === undefined || !REFUS_DE_FORMULE.has(cause.code)) return r;
  const texte = `${sansLesPhrases(cause.message ?? '', [adresseOffre()])} ${sansVente ? `La formule de ${nom} se règle dans la console de l’agence` : `Pour ${nom}, set_client_plan prépare le changement de formule`}.`.trim();
  return { ...r, result: { ...rendreRefus(texte, cause.code, cause.cause === undefined ? {} : { cause: cause.cause }), isError: true } };
}

/** Un lien d'écran ouvre la console dans l'espace où l'outil vient d'agir. Une image garde ses octets. */
function dansLEspace(r: ReponseRpc, agence: string, espace: string): ReponseRpc {
  if (r === null || !('result' in r)) return r;
  const { content, structuredContent, ...reste } = r.result as Resultat;
  const dite = (t: string): string => liensDansLEspace(t, agence, espace);
  return {
    ...r,
    result: {
      ...reste,
      ...(content === undefined ? {} : { content: content.map((b) => (b.type === 'text' && b.text !== undefined ? { ...b, text: dite(b.text) } : b)) }),
      ...(structuredContent === undefined ? {} : { structuredContent: parcourir(structuredContent, dite) }),
    },
  };
}
