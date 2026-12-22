import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { resumeEnvoi, type RequeteConnecteur } from '../agent/requetes';
import type { Guard } from '../auth/middleware';
import type {
  AutonomieTombee, OptionsDePatch, OutilBibliotheque, OutilComplet, OutilCorrige, PatchOutil, Rattachement,
} from '../agent/catalog';
import { NomOutilDejaPris, messageDuRefus, refusIntrouvable } from '../agent/catalog';
import { consommateurAgent } from '../agent/consommateur';
import {
  OUTILS_MAISON, exigeUneCible, handlerMaison, outilExpose, outilMaison, type CibleOutilAgent, type OutilExpose,
} from '../agent/outils-maison';
import { CIBLE_REQUISE, ajouterOutilMaison, lireCibleSaisie } from '../agent/reglages';
import { corpsDuRefus, refus, type Issue } from '../lib/issue';
import { risqueAuMoins, risqueSelonMethode, type MethodeConnecteur } from '../agent/http-cible';
import type { SortieAgent } from '../agent/agent-store';
import { espaceVerifie, estUuid } from './scope';
import { OutilNonActivable } from '../agent/catalog';
import { gestesSchema } from '../agent/gestes';
import { HANDLER_LIRE_FICHE } from '../agent/setup/couverture';
import { DONNEE_RE, DONNEES_MAX } from '../../web/lib/partage/donnees-agent';

/**
 * Les outils d'un agent IA : les lui donner, et seulement quand un humain l'a dit. Un outil actif est exécutable
 * par le modèle, donc par un texte qu'un contact influence. Trois gardes, ici et nulle part ailleurs :
 *  1. Le `handler` vient du catalogue, jamais du corps (`resolvers/mba.ts`).
 *  2. 🔴 L'activation et l'autonomie portent le nom de qui les a posées, pris sur le jeton : c'est le
 *     consentement humain que MCP exige avant l'invocation, déplacé à la configuration et imposé en base. Le
 *     lire dans le corps ferait désigner à l'appelant qui a consenti à sa place.
 *  3. Le risque n'est pas modifiable : il vient du catalogue, le client règle l'autonomie, pas la dangerosité.
 */

/** Ce que les routes lisent et écrivent des outils d'un agent. */
export interface OutilsAgentDep {
  listToutes(tenantId: string, agentId: string): Promise<OutilComplet[]>;
  /**
   * `cible` : la cible fixée d'un outil qui en exige une (RC4), écrite comme `binding`, ou `null`. Requise : un
   * câblage qui l'oublierait poserait un outil de tag sans tag. `null` = agent inconnu de cet espace, ou scénario de
   * la cible inconnu de cet espace (404), plutôt qu'un outil qui refuserait à chaque appel.
   */
  ajouter(tenantId: string, agentId: string, outil: {
    handler: string; cible: CibleOutilAgent | null; name: string; title: string; description: string; nePasUtiliser: string;
    params: unknown; risk: OutilComplet['risk'];
  }): Promise<OutilComplet | null>;
  /**
   * Déclare un outil de connecteur sur une source de l'espace. Séparée de `ajouter`, dont la garde est de prendre
   * son `handler` dans le catalogue et de refuser le reste : fusionnées, on finirait par accepter un handler inventé.
   * `null` = agent, source ou requête inconnus de cet espace (404), plutôt qu'une clé étrangère violée (500).
   * Pas de `params` : ce que le modèle remplit se lit sur la requête à chaque lecture de l'outil (`versOutil`).
   */
  ajouterConnecteur(tenantId: string, agentId: string, outil: {
    sourceId: string; requestId: string; name: string; title: string; description: string; nePasUtiliser: string;
    risk: OutilComplet['risk'];
    /** Ce que cet agent fait de la réponse, et les champs qu'il lit quand il l'intègre. */
    nature: OutilComplet['nature']; outputPaths: readonly string[];
  }): Promise<OutilComplet | null>;
  /** `options.retirerAutonomie` : Claude réécrit l'outil (B10, livraison 7g-3, relecture) ; la route ne le passe jamais. */
  patch(tenantId: string, agentId: string, outilId: string, patch: PatchOutil, options?: OptionsDePatch): Promise<OutilCorrige | null>;
  activer(tenantId: string, agentId: string, outilId: string, actif: boolean, parUtilisateur: string): Promise<OutilComplet | null>;
  autonomie(tenantId: string, agentId: string, outilId: string, autonome: boolean, parUtilisateur: string): Promise<OutilComplet | null>;
  /**
   * Retire l'outil de cet agent. La définition reste tant qu'un autre consommateur s'en sert ; une action ou un
   * connecteur HTTP qui perd son dernier consommateur part avec lui, un outil MCP reste. Le nom dit bien qu'on
   * détache, pas qu'on supprime pour tout le monde.
   */
  detacher(tenantId: string, agentId: string, outilId: string): Promise<boolean>;
  /** Rend un outil de la bibliothèque de l'espace disponible pour cet agent, inactif. Un refus dit sa raison. */
  rattacher(tenantId: string, agentId: string, outilId: string): Promise<Rattachement>;
  /** Ce que le catalogue permet d'offrir à ce consommateur (la règle unique) : l'écran l'affiche sans filtrer. */
  offrablesPour(tenantId: string, consommateur: string): Promise<OutilBibliotheque[]>;
}

export interface AgentToolsRouteDeps {
  outils: OutilsAgentDep;
  requetes: {
    /**
     * La requête que l'outil va désigner, ou `null` si elle n'est pas de cet espace. Elle porte méthode, chemin,
     * corps et variables ; on la lit ici plutôt que de croire le corps, parce que le risque plancher et le
     * résumé de ce qui sera envoyé en dérivent.
     */
    parId(tenantId: string, requeteId: string): Promise<RequeteConnecteur | null>;
  };
  /** Les règles d'arrêt de la fiche : c'est d'elles que dérive l'énumération de l'outil « terminer ». */
  sortiesDeLAgent(tenantId: string, agentId: string): Promise<SortieAgent[] | null>;
}

/** Nom exposé au modèle. Charset commun OpenAI et Gemini, rejoué depuis le `check` en base : la base
*  refuserait de toute façon, mais en 500, dont Cloudflare remplace le corps. Exporté : les outils MCP qui l'écrivent
*  l'annoncent (`add_agent_tool`, `update_agent_tool`). */
export const NOM_OUTIL_RE = /^[a-z0-9_]{1,64}$/;
const NOM = z.string().trim().regex(NOM_OUTIL_RE, 'minuscules, chiffres et tirets bas, 64 au plus');
const TEXTE = (max: number) => z.string().trim().max(max);
/**
 * `cible` est lue contre le schéma du catalogue (`lireCibleSaisie`), pas ici : son `handler` vient de l'outil, jamais
 * du corps. Absente pour un outil qui n'en a pas ; une cible donnée à un tel outil est refusée (400).
 */
export const ajoutSchema = z.object({ handler: z.string().trim().min(1).max(64), name: NOM.optional(), cible: z.unknown().optional() });
export const patchSchema = z.object({
  /** La cible fixée d'un outil qui en a une (RC4). Même lecture qu'à la pose, `handler` imposé par l'outil. */
  cible: z.unknown().optional(),
  name: NOM.optional(),
  title: TEXTE(120).min(1).optional(),
  description: TEXTE(2000).min(1).optional(),
  nePasUtiliser: TEXTE(2000).optional(),
  /** Valeurs autorisées par paramètre. Une liste vide est un effacement volontaire, pas une absence. */
  enums: z.record(z.string(), z.array(z.string().trim().min(1).max(120)).max(50)).optional(),
  /**
   * Les gestes du moment : ce que nous faisons quand il se produit, sans le demander au modèle. Un tableau vide
   * est un effacement volontaire, l'absence du champ ne touche à rien. Même schéma que le runtime, importé.
   */
  gestes: gestesSchema.optional(),
  /**
   * Ce que l'agent fait de la réponse d'un connecteur API, et les champs qu'il lit (lot 2 du 2026-10-05). La paire
   * voyage ENSEMBLE : sa cohérence se juge sur la requête seule, sans relire l'outil, donc sans fenêtre entre une
   * lecture et l'écriture. Mêmes bornes qu'à la création.
   */
  nature: z.enum(['pousse', 'integre']).optional(),
  outputPaths: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  /**
   * Ce que « Lire la fiche du contact » rend à l'agent (2026-12-22). 🔴 Jamais vide : une liste vide se lit « tout » (les
   * agents d'avant ce choix), et un écran qui l'enverrait pour dire « rien » ouvrirait la fiche entière.
   */
  donneesLues: z.array(z.string().regex(DONNEE_RE)).min(1).max(DONNEES_MAX).optional(),
});
export const drapeauSchema = z.object({ valeur: z.boolean() });

/**
 * Poser ou lever un drapeau d'un outil d'agent (la mise en service, l'autonomie) : la route et `update_agent_tool` (B10,
 * livraison 3a) passent par elle. Poser exige de savoir qui (la base l'exige, et un actif sans activateur ferait un 500
 * illisible) ; le refus d'un outil non activable porte sa raison, venue du serveur distant.
 */
export async function drapeauDOutil(
  ecrire: (tenant: string, agentId: string, id: string, valeur: boolean, par: string) => Promise<OutilComplet | null>,
  tenant: string, agentId: string, outilId: string, valeur: boolean, par: string,
): Promise<Issue<OutilComplet>> {
  if (!estUuid(outilId)) return refus(404, 'outil introuvable');
  if (valeur && par === '') return refus(403, 'activation impossible sans utilisateur identifié');
  try {
    const outil = await ecrire(tenant, agentId, outilId, valeur, par);
    return outil ? { ok: true, valeur: outil } : refus(404, 'outil introuvable');
  } catch (err) {
    if (err instanceof OutilNonActivable) return refus(409, err.raison);
    throw err;
  }
}

/**
 * Rattacher un outil de la bibliothèque à un agent (inactif), ou l'en détacher : la route et `update_agent_tool` passent
 * par elle. Le refus de la porte porte sa raison : non enregistré, mort, réservé à l'agent de Meta, déjà donné, ou nom
 * déjà porté par un autre outil de cet agent (0211).
 */
export async function rattachementDOutil(
  outils: Pick<OutilsAgentDep, 'rattacher' | 'detacher'>, tenant: string, agentId: string, outilId: string, valeur: boolean,
): Promise<Issue<{ rattache: boolean }>> {
  if (!estUuid(outilId)) return refus(404, 'outil introuvable');
  if (valeur) {
    const r = await outils.rattacher(tenant, agentId, outilId);
    return r.ok ? { ok: true, valeur: { rattache: true } } : refus(refusIntrouvable(r) ? 404 : 409, messageDuRefus(r));
  }
  // « agent OU outil » : un détachement rend aussi `false` quand l'agent vient d'être supprimé.
  return (await outils.detacher(tenant, agentId, outilId)) ? { ok: true, valeur: { rattache: false } } : refus(404, 'agent ou outil introuvable');
}

/**
 * La cohérence de ce qu'un appel fait de la réponse, LA MÊME à la création et à la modification : « intègre » sans
 * champ ferait un outil qui refuse chaque appel en pleine conversation, et des champs cochés sur un « pousse »
 * seraient ignorés en silence. `null` = cohérent. On refuse ici, là où le client corrige.
 */
function refusLecture(nature: 'pousse' | 'integre', champs: readonly string[]): string | null {
  if (nature === 'integre' && champs.length === 0) {
    return 'choisissez au moins une information à récupérer, ou déclarez que cet appel pousse seulement';
  }
  if (nature === 'pousse' && champs.length > 0) return 'un appel qui pousse ne lit aucun champ';
  return null;
}

/**
 * Brancher une requête de la bibliothèque sur cet agent. L'appel n'est pas décrit ici : on ne saisit que les
 * mots (nom exposé au modèle, usage, quand ne pas l'appeler), le reste vient de la requête, déjà éprouvée.
 */
export const ajoutConnecteurSchema = z.object({
  requeteId: z.string().uuid(),
  /**
   * Ce que cet agent fait de la réponse, et les champs qu'il lit. Obligatoires : l'ordre de déploiement est
   * console d'abord, API ensuite. `nature` n'a pas de défaut : un appelant distrait retomberait sur `integre`,
   * alors que la question doit être posée.
   */
  nature: z.enum(['pousse', 'integre']),
  outputPaths: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  name: NOM,
  title: TEXTE(120).min(1),
  description: TEXTE(2000).min(1),
  nePasUtiliser: TEXTE(2000).min(1),
  risk: z.enum(['read', 'write', 'irreversible']).optional(),
});

/**
 * L'outil, plus ce que le modèle en voit. Le client règle des mots qui pilotent un appel de fonction : lui
 * montrer le schéma réel est le seul moyen honnête de lui faire vérifier ce qu'il a écrit.
 *
 * `expose: null` a un sens précis et l'écran doit le dire : l'outil est déclaré et actif, mais le modèle
 * n'en voit rien. C'est le cas de « terminer » tant qu'aucune règle d'arrêt n'existe sur la fiche.
 */
export function vueOutilDAgent(outil: OutilComplet, sorties: SortieAgent[]): OutilComplet & { expose: OutilExpose | null } {
  return { ...outil, expose: outilExpose(outil, sorties) };
}

/**
 * Brancher une requête de la bibliothèque sur un agent (la route `POST .../tools/connecteur` et `attach_connector_call`,
 * B10, livraison 4b). La requête est lue, pas crue sur parole : le risque plancher et le résumé de ce qui sera envoyé en
 * dérivent, et ils doivent décrire l'appel réel. 🔴 Ce qui partira est rendu avec l'outil (`envoi`), pour que l'écran,
 * ou Claude, le fasse lire : c'est là que le client voit qu'un connecteur enverra, par exemple, le dernier message de
 * ses contacts à un tiers.
 */
export async function brancherConnecteur(
  deps: Pick<AgentToolsRouteDeps, 'outils' | 'requetes' | 'sortiesDeLAgent'>, tenant: string, agentId: string, corps: unknown,
): Promise<Issue<{ outil: OutilComplet & { expose: OutilExpose | null }; envoi: ReturnType<typeof resumeEnvoi> }>> {
  if (!estUuid(agentId)) return refus(404, 'agent introuvable');
  const parse = ajoutConnecteurSchema.safeParse(corps ?? {});
  if (!parse.success) return refus(400, 'requête, nom et mots requis');
  const d = parse.data;
  const requete = await deps.requetes.parId(tenant, d.requeteId);
  if (!requete) return refus(404, 'requête introuvable');
  // Garde de cohérence de la lecture, la même que pour une modification (`refusLecture`).
  const refusDeLecture = refusLecture(d.nature, d.outputPaths);
  if (refusDeLecture) return refus(400, refusDeLecture);
  const plancher = risqueSelonMethode(requete.methode as MethodeConnecteur);
  const risk = d.risk ?? plancher;
  if (!risqueAuMoins(plancher, risk)) {
    return refus(400, `un appel ${requete.methode} vaut au moins « ${plancher} » : le risque ne peut pas être abaissé`);
  }
  // Ce que le modèle remplit n'est pas recopié ici : le catalogue le dérive des variables de la requête à chaque
  // lecture de l'outil (`paramsDuConnecteur`, 2026-10-08), pour qu'un renommage dans Tools atteigne cet agent.
  try {
    const outil = await deps.outils.ajouterConnecteur(tenant, agentId, {
      sourceId: requete.sourceId,
      requestId: requete.id,
      name: d.name,
      title: d.title,
      description: d.description,
      nePasUtiliser: d.nePasUtiliser,
      nature: d.nature,
      outputPaths: d.outputPaths,
      risk,
    });
    if (!outil) return refus(404, 'agent introuvable');
    const sorties = (await deps.sortiesDeLAgent(tenant, agentId)) ?? [];
    return { ok: true, valeur: { outil: vueOutilDAgent(outil, sorties), envoi: resumeEnvoi(requete) } };
  } catch (err) {
    if (err instanceof NomOutilDejaPris) return refus(409, err.message);
    throw err;
  }
}

/** Les outils dont la cible désigne un scénario de l'espace : leur 404 peut venir du scénario autant que de l'agent. */
const CIBLES_A_SCENARIO: ReadonlySet<string> = new Set(['envoyer_bloc', 'lancer_scenario', 'enchainer']);

/**
 * Poser un outil maison sur un agent, INACTIF (la route `POST .../tools` et `add_agent_tool`, B10, livraison 7g-3). 🔴 Le
 * modèle d'outil vient du catalogue, jamais du corps (`ajouterOutilMaison`, que l'outil MCP `set_agent_tools` appelle
 * aussi) : titre, mots, paramètres et risque avec lui, et la cible exigée (RC4). Une cible offerte à un outil qui n'en a pas
 * serait ignorée en silence : refusée. Le scénario d'une cible est cherché DANS L'ESPACE par l'écriture elle-même
 * (`PgToolCatalog.ajouter`) : un scénario d'un autre espace rend 404, comme un agent inconnu.
 */
export async function ajouterOutilDAgent(
  outils: Pick<OutilsAgentDep, 'ajouter' | 'listToutes'>, tenant: string, agentId: string, corps: unknown,
): Promise<Issue<OutilComplet>> {
  if (!estUuid(agentId)) return refus(404, 'agent introuvable');
  const parse = ajoutSchema.safeParse(corps ?? {});
  if (!parse.success) return refus(400, 'handler requis, nom au format [a-z0-9_]');
  if (parse.data.cible !== undefined && !exigeUneCible(parse.data.handler)) return refus(400, 'cet outil n’a pas de cible à fixer');
  const r = await ajouterOutilMaison(outils, tenant, agentId, parse.data.handler, parse.data.name, parse.data.cible);
  if (!r.ok && r.statut === 404 && CIBLES_A_SCENARIO.has(parse.data.handler)) return refus(404, 'agent ou scénario introuvable');
  return r;
}

/** Ce qu'une modification d'outil lit et écrit : l'outil visé, sa correction, et les règles d'arrêt pour sa vue. */
export interface DepsModificationOutil {
  outils: Pick<OutilsAgentDep, 'listToutes' | 'patch'>;
  sortiesDeLAgent: AgentToolsRouteDeps['sortiesDeLAgent'];
}

/**
 * La correction d'un outil lue et jugée SANS RIEN LIRE NI ÉCRIRE (B10, livraison 7g-3, relecture) : le corps, et la paire
 * nature et champs lus. `modifierOutilDAgent` commence par elle, et `update_agent_tool` la passe AVANT sa première
 * écriture : un nom ou des gestes illisibles sont refusés avant tout rattachement, tout retrait d'autonomie.
 */
export function correctionLue(corps: unknown): Issue<z.infer<typeof patchSchema>> {
  const parse = patchSchema.safeParse(corps ?? {});
  if (!parse.success) {
    const detail = parse.error.issues.map((i) => `${i.path.join('.') || '(racine)'} : ${i.message}`).join(' ; ');
    return refus(400, `champs invalides : ${detail}`);
  }
  if (Object.keys(parse.data).length === 0) return refus(400, 'aucun champ à modifier');
  const d = parse.data;
  // La paire voyage ensemble : des champs sans nature se jugeraient sur la nature EN BASE, lue avant d'écrire.
  if (d.outputPaths !== undefined && d.nature === undefined) {
    return refus(400, 'dites aussi ce que fait l’appel : les champs lus vont avec sa nature');
  }
  if (d.nature) {
    const faute = refusLecture(d.nature, d.outputPaths ?? []);
    if (faute) return refus(400, faute);
  }
  return { ok: true, valeur: d };
}

/**
 * Corriger un outil d'un agent : ses mots, ses gestes, sa cible, ce qu'un connecteur lit (la route `PATCH .../tools/:id`
 * et `update_agent_tool`, B10, livraison 7g-3). Seuls les champs donnés changent. Les mêmes refus que la création, et
 * ceux d'un outil déjà posé : une cible lue sous le `handler` de l'OUTIL, jamais du corps (un outil de tag ne devient pas
 * un lancement de scénario), une nature réservée à un connecteur API, une liste de valeurs seulement sur un paramètre que
 * le catalogue ouvre. 🔴 L'autonomie tombe en base, dans l'instruction de la correction (`catalog.pg.ts`), quand le patch
 * rend l'outil irréversible, et sur un outil irréversible que l'appelant réécrit (`options.retirerAutonomie`, Claude) :
 * `autonomieTombee` dit chez quels agents. La route ne passe pas l'option, et ne rend que l'outil.
 */
export async function modifierOutilDAgent(
  deps: DepsModificationOutil, tenant: string, agentId: string, outilId: string, corps: unknown, options: OptionsDePatch = {},
): Promise<Issue<{ outil: OutilComplet & { expose: OutilExpose | null }; autonomieTombee: readonly AutonomieTombee[] }>> {
  if (!estUuid(agentId)) return refus(404, 'agent introuvable');
  if (!estUuid(outilId)) return refus(404, 'outil introuvable');
  const lu = correctionLue(corps);
  if (!lu.ok) return lu;
  const d = lu.valeur;
  // L'outil visé, lu seulement quand le patch en dépend. Ni son origine ni son `handler` ne changent après coup :
  // cette lecture n'ouvre aucune fenêtre avec l'écriture qui suit.
  let cibleFixee: CibleOutilAgent | undefined;
  if (d.enums || d.nature || d.cible !== undefined || d.donneesLues) {
    const outils = await deps.outils.listToutes(tenant, agentId);
    const cible = outils.find((o) => o.id === outilId);
    if (!cible) return refus(404, 'outil introuvable');
    // La cible (RC4) se lit sous le `handler` de l'outil, jamais sous celui du corps : un outil de tag ne devient
    // pas un lancement de scénario. L'écriture le revérifie (`PgToolCatalog.patchConsommateur`).
    if (d.cible !== undefined) {
      const handler = handlerMaison(cible);
      if (!exigeUneCible(handler)) return refus(400, 'cet outil n’a pas de cible à fixer');
      const lue = lireCibleSaisie(handler, d.cible);
      if (!lue) return refus(400, CIBLE_REQUISE[handler]);
      cibleFixee = lue;
    }
    // La nature ne se modifie ici que pour un connecteur API : un outil maison n'a rien à lire (elle y ferait croire
    // à un réglage sans effet), et un outil MCP est importé « intègre », sans écran qui le règle, bien que son
    // résolveur respecte « pousse ».
    if (d.nature && cible.origin !== 'http') return refus(400, 'seule la nature d’un appel de connecteur API se modifie ici');
    if (d.donneesLues && handlerMaison(cible) !== HANDLER_LIRE_FICHE) {
      return refus(400, 'seul l’outil « Lire la fiche du contact » choisit ses données');
    }
    // Une énumération ne se pose que sur un paramètre que le catalogue ouvre : sinon un appel direct pourrait
    // restreindre `requete` ou `valeur` et rendre l'outil inappelable, sans écran pour le défaire.
    if (d.enums) {
      const modele = outilMaison(String(cible.binding.handler ?? ''));
      const ouverts = new Set((modele?.params ?? []).filter((p) => p.edition === 'enum').map((p) => p.name));
      const refuses = Object.keys(d.enums).filter((n) => !ouverts.has(n));
      if (refuses.length > 0) return refus(400, `paramètre sans liste de valeurs : ${refuses.join(', ')}`);
    }
  }
  const { cible: _saisie, ...mots } = d;
  try {
    const corrige = await deps.outils.patch(tenant, agentId, outilId, { ...mots, ...(cibleFixee ? { cible: cibleFixee } : {}) }, options);
    // Un scénario de cible inconnu de cet espace ne s'écrit pas (`PgToolCatalog.patchConsommateur`).
    if (!corrige) return refus(404, cibleFixee ? 'outil ou scénario introuvable' : 'outil introuvable');
    const { autonomieTombee = [], ...outil } = corrige;
    const sorties = (await deps.sortiesDeLAgent(tenant, agentId)) ?? [];
    return { ok: true, valeur: { outil: vueOutilDAgent(outil, sorties), autonomieTombee } };
  } catch (err) {
    if (err instanceof NomOutilDejaPris) return refus(409, err.message);
    // Une cible qui ferait entrer un outil actif dans le camp opposé à un autre (`src/agent/camp.ts`).
    if (err instanceof OutilNonActivable) return refus(409, err.raison);
    throw err;
  }
}

export function registerAgentTools(app: FastifyInstance, deps: AgentToolsRouteDeps, garde: Guard): void {
  const opts = { preHandler: garde };
  const base = '/tenants/:tenantId/agents/:agentId/tools';

  function contexte(req: { params: unknown; auth?: { tenantId: string; userId: string } }):
  { tenant: string; agentId: string; userId: string } | { code: 404; error: string } {
    const tenant = espaceVerifie(req);
    const { agentId } = req.params as { agentId: string };
    if (!estUuid(agentId)) return { code: 404, error: 'agent introuvable' };
    // L'identité de l'activateur vient du jeton. Sans jeton (tests montés avec `gardeOuverte`), il n'y a personne
    // à nommer et l'activation est refusée plus bas, comme en base.
    return { tenant, agentId, userId: req.auth?.userId ?? '' };
  }

  const vue = vueOutilDAgent;

  /** Le catalogue, tel que l'écran le propose. Rendu par la route de liste : le client ne devine pas ce qui
   *  existe, et le front n'a pas à recopier une liste qui vit côté serveur. */
  const CATALOGUE = OUTILS_MAISON.map((o) => ({
    handler: o.handler, nomDefaut: o.nomDefaut, titre: o.titre, description: o.description,
    nePasUtiliser: o.nePasUtiliser, risk: o.risk,
    params: o.params.map((p) => ({ name: p.name, edition: p.edition, ...(p.aideEnum ? { aideEnum: p.aideEnum } : {}) })),
  }));

  app.get(base, opts, async (req, reply) => {
    const ctx = contexte(req);
    if ('code' in ctx) return reply.code(ctx.code).send({ error: ctx.error });
    const sorties = await deps.sortiesDeLAgent(ctx.tenant, ctx.agentId);
    if (sorties === null) return reply.code(404).send({ error: 'agent introuvable' });
    const outils = await deps.outils.listToutes(ctx.tenant, ctx.agentId);
    return reply.code(200).send({ outils: outils.map((o) => vue(o, sorties)), catalogue: CATALOGUE });
  });

  app.post(base, opts, async (req, reply) => {
    const ctx = contexte(req);
    if ('code' in ctx) return reply.code(ctx.code).send({ error: ctx.error });
    // La pose, ses refus et le scénario d'une cible cherché dans l'espace : `ajouterOutilDAgent`, que `add_agent_tool` appelle.
    const r = await ajouterOutilDAgent(deps.outils, ctx.tenant, ctx.agentId, req.body);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    const sorties = (await deps.sortiesDeLAgent(ctx.tenant, ctx.agentId)) ?? [];
    return reply.code(201).send({ outil: vue(r.valeur, sorties) });
  });

  /**
   * Déclarer un outil de connecteur sur une source. Trois gardes :
   *  1. la source appartient à l'espace (sinon 404, au lieu d'un 500 sur la clé étrangère) ;
   *  2. le risque dérive de la méthode et ne peut qu'être monté : déclarer `read` un `DELETE` désarmerait la
   *     garde d'autonomie sur une action irréversible ;
   *  3. l'outil naît inactif : l'activation est un geste humain séparé.
   */
  app.post(`${base}/connecteur`, opts, async (req, reply) => {
    const ctx = contexte(req);
    if ('code' in ctx) return reply.code(ctx.code).send({ error: ctx.error });
    const r = await brancherConnecteur(deps, ctx.tenant, ctx.agentId, req.body);
    return r.ok ? reply.code(201).send(r.valeur) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  app.patch(`${base}/:outilId`, opts, async (req, reply) => {
    const ctx = contexte(req);
    if ('code' in ctx) return reply.code(ctx.code).send({ error: ctx.error });
    const { outilId } = req.params as { outilId: string };
    // La correction et tous ses refus : `modifierOutilDAgent`, que `update_agent_tool` appelle (B10, livraison 7g-3).
    // L'écran ne lit que l'outil : la route le rend seul, comme avant que l'autonomie tombée se dise à Claude.
    const r = await modifierOutilDAgent(deps, ctx.tenant, ctx.agentId, outilId, req.body);
    return r.ok ? reply.code(200).send({ outil: r.valeur.outil }) : reply.code(r.statut).send(corpsDuRefus(r));
  });

  /**
   * Mise en service, et autonomie sur une action irréversible. Deux gestes, une seule mécanique : un drapeau
   * qui porte le nom de celui qui l'a posé, pris sur le jeton.
   */
  async function poserDrapeau(
    req: Parameters<typeof contexte>[0], reply: { code(n: number): { send(b: unknown): unknown } },
    outilId: string, corps: unknown,
    ecrire: (tenant: string, agentId: string, id: string, valeur: boolean, par: string) => Promise<OutilComplet | null>,
  ) {
    const ctx = contexte(req);
    if ('code' in ctx) return reply.code(ctx.code).send({ error: ctx.error });
    if (!estUuid(outilId)) return reply.code(404).send({ error: 'outil introuvable' });
    const parse = drapeauSchema.safeParse(corps ?? {});
    if (!parse.success) return reply.code(400).send({ error: 'valeur booléenne requise' });
    const r = await drapeauDOutil(ecrire, ctx.tenant, ctx.agentId, outilId, parse.data.valeur, ctx.userId);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    const sorties = (await deps.sortiesDeLAgent(ctx.tenant, ctx.agentId)) ?? [];
    return reply.code(200).send({ outil: vue(r.valeur, sorties) });
  }

  app.put(`${base}/:outilId/activation`, opts, async (req, reply) => {
    const { outilId } = req.params as { outilId: string };
    return poserDrapeau(req, reply, outilId, req.body, (t, a, i, v, par) => deps.outils.activer(t, a, i, v, par));
  });

  app.put(`${base}/:outilId/autonomie`, opts, async (req, reply) => {
    const { outilId } = req.params as { outilId: string };
    return poserDrapeau(req, reply, outilId, req.body, (t, a, i, v, par) => deps.outils.autonomie(t, a, i, v, par));
  });

  app.delete(`${base}/:outilId`, opts, async (req, reply) => {
    const ctx = contexte(req);
    if ('code' in ctx) return reply.code(ctx.code).send({ error: ctx.error });
    const { outilId } = req.params as { outilId: string };
    if (!estUuid(outilId)) return reply.code(404).send({ error: 'outil introuvable' });
    // Détache l'outil de cet agent ; le store tranche (`PgToolCatalog.detacher`). Une action ou un connecteur HTTP
    // que plus personne n'utilise part avec (sinon un orphelin invisible garderait son nom) ; un outil MCP reste.
    const detache = await deps.outils.detacher(ctx.tenant, ctx.agentId, outilId);
    if (!detache) return reply.code(404).send({ error: 'outil introuvable' });
    return reply.code(204).send();
  });

  /**
   * Rattacher ou détacher un outil de la bibliothèque pour cet agent. Séparé de `activation` : rattacher rend
   * l'outil disponible, activer l'expose au modèle ; un seul geste exposerait des mots que personne n'a relus.
   */
  app.put(`${base}/:outilId/rattachement`, opts, async (req, reply) => {
    const ctx = contexte(req);
    if ('code' in ctx) return reply.code(ctx.code).send({ error: ctx.error });
    const { outilId } = req.params as { outilId: string };
    if (!estUuid(outilId)) return reply.code(404).send({ error: 'outil introuvable' });
    const parse = drapeauSchema.safeParse(req.body ?? {});
    if (!parse.success) return reply.code(400).send({ error: 'valeur booléenne requise' });
    const r = await rattachementDOutil(deps.outils, ctx.tenant, ctx.agentId, outilId, parse.data.valeur);
    if (!r.ok) return reply.code(r.statut).send(corpsDuRefus(r));
    return reply.code(200).send(r.valeur);
  });

  /**
   * 🔴 CE QU'ON PEUT AJOUTER À CET AGENT, décidé par le catalogue (`offrablesPour`, la règle unique du 2026-10-02).
   * La page d'un agent IA filtrait la bibliothèque dans le navigateur, sans savoir qu'un outil était mort : elle
   * proposait un outil que l'agent ne pouvait pas appeler.
   */
  app.get(`${base}/offrables`, opts, async (req, reply) => {
    const ctx = contexte(req);
    if ('code' in ctx) return reply.code(ctx.code).send({ error: ctx.error });
    if ((await deps.sortiesDeLAgent(ctx.tenant, ctx.agentId)) === null) return reply.code(404).send({ error: 'agent introuvable' });
    return reply.code(200).send({ outils: await deps.outils.offrablesPour(ctx.tenant, consommateurAgent(ctx.agentId)) });
  });
}
