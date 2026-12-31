import { outilsPour, RefusOutil, type DepsMcp, type OutilMcp, type PersonneMcp, type SchemaEntree } from './outils';
import { messageDe } from '../lib/erreur';
import { rappelDeLAbonnement, rappelDeLaSuiteDuPro } from './outils-numero';
import {
  adresseOffre, corpsRefusFonction, lignePlafondDuJour, phraseDesPlafondsPourUneIa, phrasePlafondDeLHeure, phrasePlafondDuJour, phrasePlafondDuMois,
  soloEnVente,
} from '../offres/refus';
import type { EtatDuJour } from '../auth/plafond-jour';
import { fonctionAnnoncee, offreAnnonceeDeLaFonction, phraseDOffre } from '../offres/offre-des-outils';
import { phraseOutilSansObjet, sansObjetSurApplication } from '../application/garde-outils';
import { FiltreContactInvalide } from '../crm/contact-filters';
import { BlocsMcp, familleDuRefus, type CodeRefus, type PrecisionsRefus } from './saisie';
import { adresseEcran } from './ecran';
import { tenter } from '../lib/tenter';
import { ACHATS_DU_COMPTE, achatDeLOutil, sansLienDeVente, varianteSansVente } from './vente';
import { refusDAchatDuCompte } from '../comptes/achats';
import { INDICES_OPENAI, instructionsOpenai, reponseOpenai, varianteOpenai } from './openai';
import { refusDAchat } from '../agences/achats';
import { OUTILS_DE_L_ETAPE } from './mise-en-service';
import {
  ABONNEMENT_DABORD_INSTRUCTION, ABONNEMENT_DABORD_OUTIL, ATTENTE_SEULE_INSTRUCTION, RefusEvenement, traiterEvenements, type DemandeEvenements,
} from './evenements';
import { avecLeGuide, guideOuvert, INSTRUCTION_DU_GUIDE, NOM_DU_GUIDE } from './guide';

/**
 * Le transport MCP : du JSON-RPC 2.0 sur un seul POST, sans état.
 *
 * Écrit à la main plutôt qu'avec le SDK : la surface utile tient en cinq méthodes, et le SDK apporte une gestion de
 * session et un canal SSE inutiles à un serveur d'outils sans état.
 * Sans état : ni `Mcp-Session-Id` ni reprise de flux, deux requêtes d'un même client peuvent tomber sur deux process.
 * 🔴 L'autorisation n'est pas ici : le preHandler de la route la pose (clé d'API ou jeton OAuth, comme `/v1`), et ce
 * module ne reçoit que l'espace résolu, les scopes et la personne. Il ne doit pas décider des droits autrement que `/v1`.
 */

/** Version du protocole que ce serveur parle. Un client qui en demande une autre reçoit celle-ci et décide. */
export const VERSION_PROTOCOLE = '2025-06-18';

/** Versions connues : on reprend celle du client si on la connaît, c'est ce que la négociation demande. */
const VERSIONS_CONNUES = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);

export const SERVEUR_INFO = { name: 'messagingme-mba', title: 'Messaging Me', version: '1.0.0' } as const;

/**
 * Les instructions envoyées à chaque `initialize`. En anglais, comme les titres et descriptions des outils (décision
 * de Julien du 2026-10-14, pour le répertoire de Claude) : `tests/mcp-repertoire.test.ts` le tient.
 * Le démarrage puis la réponse à un client d'abord : OpenAI demande que les 512 premiers caractères se suffisent
 * (`tests/mcp-sans-vente.test.ts`).
 */
export const INSTRUCTIONS_MCP =
  'Tools of the Messaging Me console (WhatsApp). To set up a workspace, or to resume a setup, get_setup_state is the '
  + 'starting point: it tells what is done and the next step. To reply to a conversation: list_conversations, then '
  + 'get_conversation, which tells whether the 24-hour customer service window is open before any reply is attempted. '
  + ATTENTE_SEULE_INSTRUCTION + 'do not call list_conversations in a loop. '
  + 'A tool that the workspace plan does not include stays listed and refuses with the plan link, which explains the '
  + 'refusal.';

/**
 * Les instructions d'un `initialize` : le texte commun, puis la phrase des plafonds d'appels (`phraseDesPlafondsPourUneIa`),
 * que toute IA lit en ouvrant sa session (décision de Julien du 2026-12-27). `sansPlafonds` : l'espace d'une agence ou d'un
 * de ses marchands, que ces plafonds ne concernent pas (`appelsHorsVente`) et dont la marque ne doit pas lire nos formules.
 * `evenements` : l'appelant peut s'abonner aux messages reçus (`evenementsDe`). `guide` : il reçoit `get_playbook` (`guideOuvert`).
 */
export function instructionsMcp(instantMs: number, o: { sansPlafonds?: boolean; sansOffre?: boolean; evenements?: boolean; guide?: boolean } = {}): string {
  // Un client d'OpenAI lit ses propres instructions (`./openai.ts`), et la phrase des plafonds sans aucune autre formule.
  const texte = o.evenements === true ? INSTRUCTIONS_MCP.replace(ATTENTE_SEULE_INSTRUCTION, ABONNEMENT_DABORD_INSTRUCTION) : INSTRUCTIONS_MCP;
  // Le guide ne s'ouvre jamais à un client d'OpenAI (`guideOuvert`) : sa phrase ne passe pas par ses instructions.
  const base = o.sansOffre === true ? instructionsOpenai(texte) : o.guide === true ? `${texte} ${INSTRUCTION_DU_GUIDE}` : texte;
  const plafonds = o.sansPlafonds === true ? null : phraseDesPlafondsPourUneIa(instantMs, { sansOffre: o.sansOffre === true });
  return plafonds === null ? base : `${base} ${plafonds}`;
}

/** Codes d'erreur JSON-RPC 2.0. Les seuls dont ce serveur a besoin. */
const ERREUR = { PARSE: -32700, REQUETE_INVALIDE: -32600, METHODE_INCONNUE: -32601, PARAMS_INVALIDES: -32602, INTERNE: -32603 } as const;

interface RequeteRpc { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown }

/** Une réponse à renvoyer, ou `null` quand l'entrée était une notification (pas d'`id` : rien à répondre). */
export type ReponseRpc = { jsonrpc: '2.0'; id: string | number; result: unknown }
  | { jsonrpc: '2.0'; id: string | number; error: { code: number; message: string; data?: unknown } }
  | null;

export interface ContexteMcp {
  tenantId: string;
  scopes: string[];
  /**
   * La personne derrière un jeton OAuth, toujours un admin de l'espace (relu à chaque appel par la garde) ; `null`
   * derrière une clé d'API. Requise : un appelant qui l'oublierait ferait signer par personne en silence.
   */
  personne: PersonneMcp | null;
  /**
   * L'accès qui appelle, pour le journal (lot J2) : l'identifiant de la clé d'API, ou `oauth:<autorisation>`
   * (`cleIdDe`, la même valeur que le journal de l'API publique). Requis : la ligne `mcp.ecriture` d'une clé doit dire
   * laquelle, sinon deux clés d'un espace sont indiscernables.
   */
  acces: string;
  /**
   * Par où l'appel arrive, pour le journal : le serveur MCP (défaut), ou le CSM de la console (lot 4), qui appelle les
   * mêmes outils sur le même chemin, au nom de l'admin dont la séance est ouverte (`acces` vaut alors `csm:<séance>`).
   */
  via?: 'mcp' | 'csm';
  /**
   * Un client d'OpenAI (ChatGPT, Codex, `estClientOpenai`) : le catalogue sans vente (`src/mcp/vente.ts`), sans les outils
   * qui vendent, avec la page des tarifs à la place de l'Offre de la console. Absent : le catalogue entier (Claude, une clé,
   * le CSM de la console).
   */
  sansVente?: boolean;
  /**
   * Le nom de l'IA qui appelle, tel que la personne l'a lu à l'autorisation (`iaDuClient`), que le lien de connexion du
   * numéro porte jusqu'à sa page. `null` ou absent : inconnu (une clé d'API, le CSM de la console), la page dit « votre IA ».
   */
  ia?: string | null;
  /** Le catalogue de cet appel, à la place de `OUTILS` : les gestes d'une agence (`src/mcp/agence.ts`). */
  outils?: readonly OutilMcp[];
  /**
   * L'état des plafonds d'appels vendus de l'espace (le jour, et l'heure de sa formule), tel que la garde de clé vient de
   * le compter pour CET appel (`SuiviDuJour`, `src/auth/plafond-espace.ts`). Absent ou `null` : une offre sans plafond du
   * jour, ou un appelant que la garde ne compte pas (le CSM de la console). CHAQUE appel réussi le redit en une ligne, la
   * complète pour trois lectures (`OUTILS_QUI_DISENT_LE_PLAFOND`) ; `refuse` (le jour ou l'heure) : aucun outil ne
   * s'exécute, l'appel rend le refus (`refusDuPlafondDuJour`).
   */
  plafondDuJour?: EtatDuJour | null;
}

/**
 * Les lectures qui redisent TOUJOURS la ligne complète des plafonds (décision de Julien du 2026-12-27) : qui pilote par une
 * IA doit SAVOIR sa limite, et la seule formule qui en ouvre plus, avant de buter dessus. Ce sont celles qu'un assistant
 * relit pour savoir où en est l'espace. Tout autre appel réussi porte la ligne courte, puis la complète dès 80 % du jour ou de l'heure
 * (`lignePlafondDuJour`).
 */
export const OUTILS_QUI_DISENT_LE_PLAFOND: ReadonlySet<string> = new Set(['get_account_status', 'get_plan', 'get_setup_state']);

/**
 * 🔴 LES OUTILS QUI RÉPONDENT MÊME PLAFOND ATTEINT (l'heure, le jour ou le mois ; accord de Julien du 2026-12-30) : lire sa
 * formule, en prendre une plus haute, nous écrire. Sans eux, l'assistant d'un espace bloqué jusqu'au 1er ne pourrait plus
 * faire la seule chose qui le débloque. Ils restent comptés dans la minute (ou, l'heure pleine, dans `REFUS_RENDUS_PAR_MINUTE`) :
 * une boucle dessus s'arrête là.
 */
export const OUTILS_OUVERTS_AU_PLAFOND: ReadonlySet<string> = new Set(['get_plan', 'get_billing', 'subscribe_pro', 'contact_support']);

/** L'état du plafond qui refuse cet appel d'outil, ou `null` : il passe. */
export function plafondQuiRefuse(etat: EtatDuJour | null | undefined, outil: string | null): EtatDuJour | null {
  return etat == null || etat.refuse === null || (outil !== null && OUTILS_OUVERTS_AU_PLAFOND.has(outil)) ? null : etat;
}

/** La phrase du plafond qui refuse : du mois, du jour, ou de l'heure. */
function phraseDuRefus(etat: EtatDuJour, sansOffre: boolean): string {
  if (etat.refuse === 'mois' && etat.maxMois != null) return phrasePlafondDuMois(etat.maxMois, { sansOffre });
  if (etat.refuse === 'heure' && etat.maxHeure !== null) {
    return phrasePlafondDeLHeure(etat.maxHeure, { sansOffre }) ?? `trop de requêtes : plafond de l’espace atteint, ${etat.maxHeure} appels par heure`;
  }
  return phrasePlafondDuJour(etat.max, { sansOffre });
}

/**
 * LE DÉMARRAGE EN TÊTE DE `tools/list` (décision de Julien du 2026-12-28) : le catalogue pèse plusieurs centaines d'outils, et
 * une IA qui n'en lit que le début doit y trouver de quoi mettre l'espace en service. Lu dans les étapes de la mise en
 * service (`OUTILS_DE_L_ETAPE`), dans leur ordre : un outil ajouté à une étape remonte de lui-même. Le reste garde l'ordre du
 * catalogue. Seule la liste rendue change : aucun nom, aucune description, aucun droit.
 */
// Le guide juste après : fermé, il n'est pas dans la liste, et l'ordre des autres ne bouge pas.
const EN_TETE: readonly string[] = ['get_setup_state', NOM_DU_GUIDE, ...Object.values(OUTILS_DE_L_ETAPE).flat()];
function demarrageEnTete(outils: readonly OutilMcp[]): OutilMcp[] {
  const rang = (o: OutilMcp) => { const i = EN_TETE.indexOf(o.nom); return i === -1 ? EN_TETE.length : i; };
  return [...outils].sort((a, b) => rang(a) - rang(b));
}

function ok(id: string | number, result: unknown): ReponseRpc {
  return { jsonrpc: '2.0', id, result };
}
function ko(id: string | number, code: number, message: string, data?: unknown): ReponseRpc {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

/**
 * Les événements MCP sont-ils ouverts à cet appel (`./evenements.ts`) ? Une personne derrière un jeton OAuth qui peut lire,
 * l'interrupteur de l'espace, et une offre qui en a (à partir du Pro). `null` : fermés, rien n'est annoncé et les méthodes sont inconnues,
 * exactement comme avant eux. L'offre ne se lit que pour un espace ouvert.
 */
async function evenementsDe(deps: DepsMcp, ctx: ContexteMcp): Promise<DemandeEvenements | null> {
  const autorisationId = ctx.personne?.autorisationId ?? null;
  if (ctx.personne === null || autorisationId === null || !ctx.scopes.includes('mcp:read')) return null;
  if (!deps.evenements.abonnementsIa.ouvertA(ctx.tenantId)) return null;
  const limite = (await deps.offres.offreDe(ctx.tenantId)).droits.limites.abonnementsIa;
  if (limite === 0) return null;
  return {
    tenantId: ctx.tenantId, personne: { userId: ctx.personne.userId, autorisationId }, limite,
    conversationConnue: async (id) => (await deps.inbox.getConversationContext(id, ctx.tenantId)) !== null,
  };
}

/** Les annoncer ? Une panne de lecture les tait, comme les plafonds : l'ouverture de la session ne tient pas à eux. */
const evenementsOuverts = async (deps: DepsMcp, ctx: ContexteMcp): Promise<boolean> => (await evenementsDe(deps, ctx).catch(() => null)) !== null;

/**
 * La description d'un outil telle que MCP l'attend dans `tools/list`. `title` est aussi au premier niveau : c'est là
 * que la spécification 2025-06-18 le lit en premier, l'annotation n'étant que son repli. La description et le schéma
 * sont ceux de l'instance quand l'outil les ajuste (`selonInstance`).
 * 🔴 Un outil fermé à la Free DIT la plus petite offre qui l'ouvre (parité des deux CSM, lot 3) : sans elle, un client ne
 * l'apprenait qu'au refus, après avoir construit autour. La phrase se dérive de `DROITS`, jamais écrite à la main, et
 * ne s'ajoute ni pour un client d'OpenAI (catalogue sans vente) ni pour une offre qui n'est pas en vente.
 */
export function phraseDeLOffre(o: Pick<OutilMcp, 'fonction' | 'nom'>, sansVente: boolean): string {
  // La fonction ANNONCÉE : les outils HubSpot ouverts à la console disent l'offre qui relie un portail, comme les tarifs.
  const fonction = fonctionAnnoncee(o);
  if (fonction === null || sansVente) return '';
  const offre = offreAnnonceeDeLaFonction(fonction, soloEnVente());
  return offre === null ? '' : phraseDOffre(offre);
}

function descriptionOutil(o: OutilMcp, deps: DepsMcp, sansVente: boolean): Record<string, unknown> & { description: string } {
  const brut = o.selonInstance?.(deps) ?? o;
  // Sans vente (un client d'OpenAI) : aucune description ne renvoie vers un outil qu'il n'a pas (`vente.ts`, `openai.ts`).
  const { description, entree } = sansVente ? varianteOpenai(o.nom, varianteSansVente(o.nom, brut)) : brut;
  // `additionalProperties: false` pour TOUT outil : `tools/call` refuse une clé hors schéma (`refusDesClesInconnues`),
  // et une borne appliquée s'annonce.
  // `destructiveHint: false` DIT sur chaque lecture : l'annuaire de plugins d'OpenAI exige les trois indices en booléens
  // explicites sur chaque outil (le défaut de la spécification, `true`, n'y vaut pas), et une lecture ne détruit rien.
  const annotations = {
    ...(o.annotations.readOnlyHint ? { ...o.annotations, destructiveHint: false } : o.annotations),
    // Les indices que l'annuaire d'OpenAI juge autrement que celui de Claude, pour ses seuls clients (`openai.ts`).
    ...(sansVente ? INDICES_OPENAI[o.nom] : {}),
  };
  // La phrase de l'offre s'ajoute seulement quand elle existe : la description d'un outil ouvert reste telle quelle.
  const offre = phraseDeLOffre(o, sansVente);
  return { name: o.nom, title: o.annotations.title, description: offre === '' ? description : `${description}${offre}`, inputSchema: { ...entree, additionalProperties: false }, annotations };
}

/**
 * 🔴 Une clé d'argument que le schéma de l'outil n'annonce pas est REFUSÉE, jamais ignorée (2026-11-04) : un critère
 * jeté élargirait ce que l'outil touche. Le cas qui l'a fait poser : une API remise sur une image plus ancienne pendant
 * qu'un client garde la liste d'outils neuve (`countries` ou `orders` de `tag_contacts`, ignorés, auraient étiqueté toute
 * la cible restante). `Object.hasOwn`, jamais `in` : `toString` ou `constructor` passeraient pour annoncés. Rend la
 * phrase du refus (celle de l'outil s'il en a une, `phraseClesInconnues`), ou `null` quand chaque clé est annoncée.
 * Seule exception, les `clesHeritees` que l'outil déclare lui-même : acceptées et ignorées.
 */
export function refusDesClesInconnues(
  outil: Pick<OutilMcp, 'nom' | 'phraseClesInconnues' | 'clesHeritees'>, entree: SchemaEntree, args: Record<string, unknown>,
): string | null {
  const inconnues = Object.keys(args).filter((k) => !Object.hasOwn(entree.properties, k) && outil.clesHeritees?.includes(k) !== true);
  if (inconnues.length === 0) return null;
  const propre = outil.phraseClesInconnues?.(inconnues);
  if (propre !== undefined) return propre;
  const acceptees = Object.keys(entree.properties);
  return `paramètre inconnu : ${inconnues.join(', ')} (${outil.nom} ${acceptees.length > 0 ? `accepte ${acceptees.join(', ')}` : 'n’accepte aucun paramètre'}) ; `
    + 'rien n’a été fait. Une liste d’outils qui l’annonce n’est plus celle de ce serveur : reconnectez-le pour la relire.';
}

/**
 * Traite un message JSON-RPC. Rend `null` pour une notification (le HTTP répondra 202 sans corps).
 * Aucune exception ne sort : une panne devient une erreur `-32603` (« l'outil est cassé »), un refus métier un
 * résultat avec `isError: true` (« lis pourquoi et change de plan »).
 */
export async function traiterMessage(deps: DepsMcp, ctx: ContexteMcp, message: unknown): Promise<ReponseRpc> {
  const reponse = await traiterMessageBrut(deps, ctx, message);
  return ctx.sansVente === true ? reponseOpenai(sansLienDeVente(reponse)) : reponse;
}

/**
 * Le refus du plafond du mois, du jour ou de l'heure d'un appel d'outil : un résultat d'outil en erreur, que l'assistant redit à
 * la personne (un 429 nu, son client l'avalerait). La famille `plan_limit` lui dit de proposer la formule, dont l'adresse
 * est dans `action` ; `retry_after_s` dit l'attente jusqu'à minuit de Paris, au 1er, ou à la fin de l'heure ; `cause` porte
 * le code que l'API publique rend pour le même refus (`quota_exceeded` pour le jour et le mois, `rate_limited` pour l'heure).
 */
function refusBrutDuPlafondDuJour(id: string | number, etat: EtatDuJour, sansOffre: boolean): ReponseRpc {
  const deLHeure = etat.refuse === 'heure' && etat.maxHeure !== null;
  const r = rendreRefus(phraseDuRefus(etat, sansOffre), 'plan_limit', {
    ...(etat.attenteS === null ? {} : { reessayerDansS: etat.attenteS }), action: adresseOffre(), cause: deLHeure ? 'rate_limited' : 'quota_exceeded',
  });
  return ok(id, { content: r.content, structuredContent: r.structuredContent, isError: true });
}

/**
 * Le même refus, rendu par la route `/mcp` AVANT tout outil et avant le détour d'une agence (qui le prendrait pour la
 * formule de son client). Sans vente (un client d'OpenAI), la phrase ne nomme pas la formule suivante (`DireLePlafond`),
 * et l'adresse de l'Offre devient la page des tarifs, comme pour tout refus d'offre. `null` pour un message sans
 * identifiant : rien à répondre, et rien ne s'exécute.
 */
export function refusDuPlafondDuJour(message: unknown, etat: EtatDuJour, sansVente: boolean): ReponseRpc {
  const id = typeof message === 'object' && message !== null ? (message as RequeteRpc).id : undefined;
  if (typeof id !== 'string' && typeof id !== 'number') return null;
  const r = refusBrutDuPlafondDuJour(id, etat, sansVente);
  return sansVente ? sansLienDeVente(r) : r;
}

async function traiterMessageBrut(deps: DepsMcp, ctx: ContexteMcp, message: unknown): Promise<ReponseRpc> {
  if (typeof message !== 'object' || message === null || Array.isArray(message)) {
    return ko(0, ERREUR.REQUETE_INVALIDE, 'message JSON-RPC attendu');
  }
  const m = message as RequeteRpc;
  const methode = typeof m.method === 'string' ? m.method : '';
  const estNotification = m.id === undefined || m.id === null;
  const id = (typeof m.id === 'string' || typeof m.id === 'number') ? m.id : 0;

  // Notifications : pas de réponse. `notifications/initialized` est la seule attendue, les autres sont ignorées.
  if (estNotification) return null;

  if (m.jsonrpc !== '2.0') return ko(id, ERREUR.REQUETE_INVALIDE, 'jsonrpc doit valoir "2.0"');

  switch (methode) {
    case 'initialize': {
      const demandee = (m.params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      const version = typeof demandee === 'string' && VERSIONS_CONNUES.has(demandee) ? demandee : VERSION_PROTOCOLE;
      // La phrase des plafonds ne se dit qu'à un espace qui A un plafond du jour dans ses droits : la Free et le Solo. Un Pro
      // n'en a pas besoin ; une agence et ses marchands n'en ont plus (`appelsHorsVente`) ; et une offre que le cache n'a
      // pas pu lire se rend « entreprise », sans plafond : dans le doute, on se tait plutôt que de dire nos formules à la
      // marque d'un autre.
      // 🔴 `.catch`, et non un second argument de `.then` : une offre rendue sans ses droits lèverait DANS la lecture, et
      // l'ouverture de la session échouerait pour une phrase d'information. Tout échec se tait.
      const horsVente = await Promise.resolve().then(() => deps.offres.offreDe(ctx.tenantId)).then((o) => o.droits.limites.appelsJour === null).catch(() => true);
      const evenements = await evenementsOuverts(deps, ctx);
      const guide = await guideOuvert(deps, ctx);
      return ok(id, {
        protocolVersion: version,
        // `listChanged: false` : le catalogue est figé dans le code, `true` ferait attendre une notification qui ne
        // viendra jamais. `events` seulement où l'on peut s'abonner ; une panne de lecture le tait, comme les plafonds.
        capabilities: { tools: { listChanged: false }, ...(evenements ? { events: {} } : {}) },
        serverInfo: SERVEUR_INFO,
        instructions: instructionsMcp(Date.now(), { sansPlafonds: horsVente, sansOffre: ctx.sansVente === true, evenements, guide }),
      });
    }
    case 'ping':
      return ok(id, {});
    case 'tools/list': {
      // Un outil hors des scopes de la clé n'est même pas listé, ni un outil qui exige une personne derrière une clé :
      // la liste dit exactement ce que cet appel permet.
      const evenements = await evenementsOuverts(deps, ctx);
      return ok(id, {
        tools: demarrageEnTete(outilsPour(await avecLeGuide(deps, ctx))).map((o) => {
          const d = descriptionOutil(o, deps, ctx.sansVente === true);
          return evenements && o.nom === 'wait_for_messages' ? { ...d, description: `${ABONNEMENT_DABORD_OUTIL}${d.description}` } : d;
        }),
      });
    }
    case 'tools/call': {
      // 🔴 Le plafond du jour, avant tout : la garde a laissé passer l'appel pour qu'il soit refusé ICI, en résultat d'outil.
      // La route le rend déjà (`refusDuPlafondDuJour`) ; cette ligne tient pour tout autre appelant de ce contexte.
      const params = (m.params ?? {}) as { name?: unknown; arguments?: unknown };
      const nom = typeof params.name === 'string' ? params.name : '';
      const plein = plafondQuiRefuse(ctx.plafondDuJour, nom);
      if (plein !== null) return refusBrutDuPlafondDuJour(id, plein, ctx.sansVente === true);
      const visibles = outilsPour(await avecLeGuide(deps, ctx));
      const outil = visibles.find((o) => o.nom === nom);
      if (!outil) {
        // Même message pour « n'existe pas », « pas autorisé » et « exige une personne » : ne pas renseigner sur des
        // capacités refusées.
        return ko(id, ERREUR.PARAMS_INVALIDES, `outil inconnu ou non autorisé par cette clé : ${nom || '(sans nom)'}`);
      }
      const args = (typeof params.arguments === 'object' && params.arguments !== null && !Array.isArray(params.arguments))
        ? params.arguments as Record<string, unknown>
        : {};
      // Lot 4 : le rappel de l'abonnement du numéro, sur CHAQUE réponse d'outil de l'espace tant qu'il est en retard ou
      // suspendu. Une lecture qui échoue ne prive pas l'appel de sa réponse : pas de rappel, c'est tout. Le `catch` est
      // APRÈS le `then` : il attrape aussi une exception du formateur (une date illisible), que le second argument de
      // `then` laisserait passer (jaune 7 de la relecture de la livraison A).
      // Le lot 6 (B2b) y ajoute la suite du numéro à la fin prévue du Pro, sur le même modèle.
      // Sans vente (un client d'OpenAI) : le rappel du numéro dit de régler dans la console, et la suite du numéro à la fin
      // du Pro, qui est un choix payant, n'est pas rappelée.
      const sansVente = ctx.sansVente === true;
      const rappels = (await Promise.all([
        deps.numero.abonnement(ctx.tenantId).then((a) => rappelDeLAbonnement(a, sansVente)).catch(() => null),
        sansVente ? null : deps.numero.suiteDuPro(ctx.tenantId).then(rappelDeLaSuiteDuPro).catch(() => null),
      ])).filter((r): r is string => r !== null);
      const blocsRappels = rappels.map((r) => ({ type: 'text', text: r }));
      const blocs = (texte: string) => [{ type: 'text', text: texte }, ...blocsRappels];
      const refuser = (message: string, code: CodeRefus, p: PrecisionsRefus = {}) => {
        const r = rendreRefus(message, code, p);
        return ok(id, { content: [...r.content, ...blocsRappels], structuredContent: r.structuredContent, isError: true });
      };
      // 🔴 Un achat dans l'espace d'un marchand (0367), avant l'offre, dont la phrase inviterait à payer. Ici parce que tout
      // appel d'outil passe par cette ligne : `/mcp` et le CSM de la console.
      const achat = achatDeLOutil(outil.nom);
      // Puis la formule d'un compte, qui ne se règle pas depuis un numéro ajouté (`ACHATS_DU_COMPTE`).
      const refusAgence = (achat === null ? null : refusDAchat((await deps.offres.offreDe(ctx.tenantId)).agence, achat === 'tous'))
        ?? (ACHATS_DU_COMPTE.has(outil.nom) ? refusDAchatDuCompte((await deps.offres.offreDe(ctx.tenantId)).compte) : null);
      if (refusAgence !== null) return refuser(refusAgence.erreur, familleDuRefus(refusAgence.statut), { cause: String(refusAgence.details?.code) });
      // Le gel de l'offre (lot 6, B2a) : l'outil reste listé, et refuse avec la phrase et le lien de l'offre.
      if (outil.fonction !== null && !(await deps.offres.offreDe(ctx.tenantId)).droits.fonctions.has(outil.fonction)) {
        const r = corpsRefusFonction(outil.fonction);
        return refuser(r.error, 'plan_required', { cause: r.code, action: r.upgradeUrl });
      }
      // La filière application (2026-10-22) : un outil qui n'y a pas de sens reste listé, et refuse en proposant l'API.
      const sansObjet = sansObjetSurApplication(outil.nom);
      if (sansObjet !== undefined && (await deps.application.filiere(ctx.tenantId)) === 'application') {
        return refuser(phraseOutilSansObjet(sansObjet), 'unsupported');
      }
      try {
        // Sur le schéma que `tools/list` annonce (celui de l'instance), avant l'outil : rien ne part avec une clé inconnue.
        const annonce = outil.selonInstance?.(deps) ?? outil;
        const refus = refusDesClesInconnues(outil, sansVente ? varianteOpenai(outil.nom, annonce).entree : annonce.entree, args);
        if (refus !== null) return refuser(refus, 'invalid_args');
        const resultat = await outil.executer(deps, ctx.tenantId, args, ctx.personne, ctx.via ?? 'mcp', {
          ia: ctx.ia ?? null, sansVente, voit: (autre) => visibles.some((o) => o.nom === autre), acces: ctx.acces,
        });
        // L'écran de ce qui vient d'être fait (B0b), entre le résultat et les rappels : le résultat lui-même ne change pas.
        // 🔴 Sans panne possible : une écriture FAITE ne revient jamais en « échec interne » (l'agent la rejouerait) parce
        // que son écran n'a pas pu se calculer ; elle revient alors sans écran.
        const ecran = sansPanne(() => outil.ecran?.(args, resultat));
        // La trace d'une écriture réussie (B0c) : qui (la personne d'un jeton OAuth, ou une clé), quel outil, quel écran.
        // Jamais les arguments, qui peuvent porter des données de contact. Best-effort, comme `makeJournal` : un journal en
        // panne ne fait pas croire qu'une écriture qui a eu lieu n'a pas eu lieu.
        if (outil.scope === 'mcp:write') {
          await tenter('audit MCP ignoré:', () => deps.journal(
            ctx.tenantId,
            { userId: ctx.personne?.userId ?? null, email: null },
            'mcp.ecriture',
            { kind: 'outil', id: outil.nom },
            {
              // Ce que l'outil déclare utile au parcours, d'une liste fermée (`detailTrace`) ; sa panne ne coûte que lui. En tête : les
              // marques du serveur qui suivent ne peuvent pas être écrasées.
              ...(sansPanne(() => outil.detailTrace?.(args)) ?? {}),
              via: ctx.via ?? 'mcp',
              par: ctx.personne === null ? 'cle_api' : 'personne',
              // L'accès : la clé (son identifiant, jamais son secret), l'autorisation OAuth, ou la séance du CSM.
              acces: ctx.acces,
              // La séance : l'autorisation OAuth de la personne (celle qu'une révocation coupe), jamais le jeton. L'admin de
              // la console derrière son CSM n'en a pas.
              ...(ctx.personne === null || ctx.personne.autorisationId === null ? {} : { autorisation: ctx.personne.autorisationId }),
              ...(ecran === undefined ? {} : { ecran }),
            },
          ));
        }
        const adresse = ecran === undefined ? undefined : sansPanne(() => adresseEcran(ecran));
        const blocEcran = adresse === undefined ? [] : [{ type: 'text', text: JSON.stringify({ ecran: adresse }) }];
        // Des blocs (une image, B10 livraison 2c) partent tels quels ; tout autre résultat, sérialisé comme toujours.
        const contenu = resultat instanceof BlocsMcp ? [...resultat.blocs] : [{ type: 'text', text: JSON.stringify(resultat, null, 2) }];
        // Les plafonds d'appels, redits à la suite de CHAQUE résultat d'un espace qui en a : la ligne complète pour les
        // lectures qui disent où en est l'espace (`OUTILS_QUI_DISENT_LE_PLAFOND`), la courte ailleurs, jusqu'à 80 % du jour ou de l'heure.
        // Comptés avant l'appel : après l'attente d'un paiement qui vient d'ouvrir une formule, ils diraient ceux de l'ancienne.
        const duJour = (resultat as { formule_ouverte?: unknown } | null)?.formule_ouverte === true ? null : ctx.plafondDuJour;
        const blocPlafond = duJour == null ? [] : [{
          type: 'text',
          // Un outil ouvert plafond atteint (`OUTILS_OUVERTS_AU_PLAFOND`) redit le refus : les autres appels, eux, ne passent pas.
          text: duJour.refuse !== null ? phraseDuRefus(duJour, ctx.sansVente === true) : lignePlafondDuJour(duJour, { courteAvantLeSeuil: !OUTILS_QUI_DISENT_LE_PLAFOND.has(outil.nom), sansOffre: ctx.sansVente === true }),
        }];
        return ok(id, { content: [...contenu, ...blocEcran, ...blocPlafond, ...blocsRappels], isError: false });
      } catch (err) {
        // Un filtre de contacts refusé par le magasin (un critère de collection sans lecture aboutie, segments Shopify
        // enrichis, lot 6a) est un refus, avec sa phrase, comme sur les routes (400), jamais une « panne ».
        if (err instanceof RefusOutil) return refuser(err.message, err.code, err.precisions);
        if (err instanceof FiltreContactInvalide) return refuser(err.message, 'invalid_args');
        // Panne : journalisée côté serveur, sans renvoyer le message d'origine (fragment SQL ou réponse Meta possible).
        // eslint-disable-next-line no-console
        console.error(`mcp: échec de l'outil ${nom} (tenant ${ctx.tenantId}):`, messageDe(err));
        return ko(id, ERREUR.INTERNE, 'échec interne de l’outil');
      }
    }
    case 'events/list':
    case 'events/subscribe':
    case 'events/unsubscribe': {
      const demande = await evenementsDe(deps, ctx);
      if (demande === null) return ko(id, ERREUR.METHODE_INCONNUE, `méthode inconnue : ${methode}`);
      try {
        const r = await traiterEvenements(deps.evenements.abonnementsIa, demande, methode, m.params);
        // La même trace qu'une écriture par un outil (« Écriture par une IA connectée »), sans l'adresse ni le filtre.
        if (r.trace !== undefined) {
          const { trace } = r;
          await tenter('audit MCP ignoré:', () => deps.journal(
            ctx.tenantId, { userId: demande.personne.userId, email: null }, 'mcp.ecriture', { kind: 'outil', id: trace },
            { via: ctx.via ?? 'mcp', par: 'personne', acces: ctx.acces, autorisation: demande.personne.autorisationId },
          ));
        }
        return ok(id, r.resultat);
      } catch (err) {
        if (err instanceof RefusEvenement) return ko(id, err.code, err.message, err.data);
        // eslint-disable-next-line no-console
        console.error(`mcp: échec de ${methode} (tenant ${ctx.tenantId}):`, messageDe(err));
        return ko(id, ERREUR.INTERNE, 'échec interne de l’abonnement');
      }
    }
    default:
      return ko(id, ERREUR.METHODE_INCONNUE, `méthode inconnue : ${methode || '(vide)'}`);
  }
}

/** Une valeur calculée après une écriture faite, sans que sa panne ne transforme l'écriture en échec : `undefined`. */
function sansPanne<T>(calcul: () => T): T | undefined {
  try {
    return calcul();
  } catch {
    return undefined;
  }
}

/**
 * Un refus d'outil tel que le client le reçoit (lot 1 du CSM virtuel, B0a), avant les rappels de l'espace : la phrase
 * d'abord, telle qu'avant (un client qui ne lit qu'elle ne voit aucune différence), puis sa cause en JSON dans un bloc
 * texte (que lit un modèle) et dans `structuredContent` (MCP 2025-06-18, que lit un client) : un agent choisit quoi faire
 * selon `code`, pas selon une phrase.
 * 🔴 AUCUN OUTIL NE DÉCLARE D'`outputSchema` SANS QU'IL ADMETTE CETTE FORME : le SDK TypeScript valide
 * `structuredContent` contre lui, refus compris, et chaque refus deviendrait chez ces clients une erreur de schéma.
 */
export function rendreRefus(message: string, code: CodeRefus, p: PrecisionsRefus = {}): {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: Record<string, unknown>;
} {
  const cause = {
    code,
    message,
    ...(p.reessayerDansS === undefined ? {} : { retry_after_s: p.reessayerDansS }),
    ...(p.action === undefined ? {} : { action: p.action }),
    ...(p.cause === undefined ? {} : { cause: p.cause }),
  };
  return { content: [{ type: 'text', text: message }, { type: 'text', text: JSON.stringify(cause) }], structuredContent: cause };
}

/** Erreur de parsing du corps, à renvoyer telle quelle avec un HTTP 200 (le protocole veut du JSON-RPC). */
export function erreurDeParsing(): ReponseRpc {
  return ko(0, ERREUR.PARSE, 'corps JSON invalide');
}

/**
 * Refus d'un lot (tableau de messages JSON-RPC). Le message dit la raison de protocole ; la vraie est de sécurité :
 * le plafond de débit se compte par requête HTTP, un lot enverrait des milliers de messages pour une unité de quota.
 */
export function lotRefuse(): ReponseRpc {
  return ko(0, ERREUR.REQUETE_INVALIDE, 'un seul message JSON-RPC par requête : le lot a été retiré de MCP en 2025-06-18');
}
