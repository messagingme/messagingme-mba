import { ficheOutilMcp } from '../../web/lib/partage/catalogue-mcp';
import type { OutilMcp } from './outils';
import { RefusOutil, booleen, familleDuRefus, texteObligatoire, valeurOuRefus, type CodeRefus } from './saisie';
import { AGENT_ID, ecriture, lecture, personneRequise, signataire } from './outils-agent';
import { proposer } from '../mise-en-ligne/mise-en-ligne';
import { boutonDuOui } from './outils-mise-en-ligne';
import {
  NOM_OUTIL_RE, ajouterOutilDAgent, correctionLue, drapeauDOutil, modifierOutilDAgent, rattachementDOutil, type OutilsAgentDep,
} from '../http/agent-tools';
import type { AgentCatalogueRouteDeps } from '../http/agent-catalogue';
import { lireHistorique } from '../http/historique';
import { lireMentionIa, reglerMentionIa, type ReglagesDep } from '../http/settings';
import { JOURS_CONSOMMATION, type AgentsRouteDeps } from '../http/agents';
import { estUuid } from '../http/scope';
import { messageDuRefus, type AutonomieTombee, type OutilBibliotheque, type OutilComplet, type PatchOutil } from '../agent/catalog';
import { consommateurAgent } from '../agent/consommateur';
import { modifierFiche } from '../agent/connaissance';
import { exigeUneCible, handlerMaison, outilExpose, outilMaison } from '../agent/outils-maison';
import { OUTILS_A_CIBLE } from '../agent/reglages';
import { MAX_CORPS, MAX_TITRE } from '../agent/scrape';
import { ESSAIS_AFFICHES } from '../agent/test-runs';
import { FREQUENCES_MENTION_IA } from '../agent/agent-store';
import { MAX_LIGNES_HISTORIQUE, type HistoriqueStore } from '../reglages/historique';
import type { Issue } from '../lib/issue';
import { adresseEcran, ECRANS, LISTES } from './ecran';
import { CIBLE_OUTIL, GESTES_OUTIL, blocsDeLaCible, cibleOuRefus, vueOutilAgent } from './outil-d-agent';

/**
 * LES RÉGLAGES DE L'AGENT IA DEPUIS CLAUDE (lot 1 du CSM virtuel, B10, livraison 3a, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`). 🔴 Aucune logique propre : la bibliothèque d'outils
 * et les outils d'un agent sont le MÊME catalogue que ses onglets (`rattachementDOutil`, `drapeauDOutil`, extraites de
 * leurs routes) ; l'historique, la mention d'IA et la fiche de connaissance passent par les fonctions de leurs routes
 * (`lireHistorique`, `reglerMentionIa`, `modifierFiche`) ; les essais gardés et la consommation sont les MÊMES lectures que
 * la page de l'agent. Livraison 3b : retirer l'autonomie d'un outil (la donner reste un clic dans la console), et
 * supprimer un agent sur le OUI d'un admin (l'action `suppression_agent`, `src/mise-en-ligne/envois.ts`).
 * Livraison 7g-3 : poser un outil à cible (`add_agent_tool`, par `ajouterOutilDAgent`, la pose de la route) et corriger un
 * outil (`update_agent_tool`, par `modifierOutilDAgent`, la correction de la route), sur le câblage de l'onglet Outils
 * (`branchementAppels`, `depsOutilsAgent` dans `src/index.ts`). 🔴 Recibler ou réécrire un outil irréversible qui agit seul
 * RETIRE son autonomie dans le même appel : elle avait été donnée pour l'outil d'avant. Relecture de la 7g-3 : ce retrait
 * se fait dans l'instruction de la correction, chez tous ses agents, après que toute la correction a été jugée.
 */
export interface DepsAgentReglagesMcp {
  /**
   * La bibliothèque d'outils de l'espace et les outils d'un agent : le MÊME catalogue que les onglets (`PgToolCatalog`).
   * `retirerAutonomieVisant` : un scénario que Claude réécrit fait tomber l'autonomie des outils qui le visent
   * (`update_scenario`, relecture de la 7g-3).
   */
  bibliothequeOutils: Pick<OutilsAgentDep, 'offrablesPour' | 'rattacher' | 'detacher' | 'activer' | 'autonomie'> & AgentCatalogueRouteDeps
    & { retirerAutonomieVisant(tenantId: string, scenarioId: string): Promise<readonly AutonomieTombee[]> };
  /** L'historique des réglages, le MÊME que l'écran (`PgHistoriqueStore`). */
  historiqueReglages: Pick<HistoriqueStore, 'lister'>;
  /** La mention d'IA : le MÊME réglage que Sécurité > IA (`PgSettingsStore`). */
  mentionIa: Pick<ReglagesDep, 'get' | 'setMentionIaFrequence'>;
  /** Ce que chaque agent dit de lui (`PgAgentStore`), sous le réglage de l'espace. */
  agentsConformite: { listerPourConformite(tenantId: string): Promise<Array<{ id: string; label: string; status: string; mentionIa: string }>> };
  /** La consommation et les messages d'un agent : les MÊMES lectures que sa page (`PgAgentSessionStore`). */
  sessionsAgents: AgentsRouteDeps['sessions'];
}

const OUTIL_ID = { type: 'string' as const, format: 'uuid', minLength: 1, maxLength: 100, description: 'The tool id (get_agent, list_agent_tool_library).' };
const AGENT_INCONNU = 'agent introuvable dans cet espace (list_agents)';
/** Rattacher un outil déjà donné à cet agent : le même état que demandé, donc un succès (l'outil est idempotent). */
const DEJA_RATTACHE = messageDuRefus({ ok: false, refus: 'deja_rattache' });
/** Les lignes d'historique rendues par défaut : chacune porte l'état d'avant et d'après, une fiche supprimée comprise. */
const LIGNES_HISTORIQUE_OUTIL = 50;

/**
 * Ce que `update_agent_tool` corrige d'un outil (B10, livraison 7g-3), sous les noms de la route (`patchSchema`), et
 * seulement ce qui est donné (B0d). La cible à part : elle se lit sous la sorte de l'outil déjà posé (`cibleOuRefus`).
 * `enums` n'y est pas : aucun paramètre du catalogue ne s'ouvre plus à une liste depuis RC4, la route refuse toute liste.
 */
const CORRECTION: ReadonlyArray<readonly [saisie: string, route: keyof PatchOutil]> = [
  ['name', 'name'], ['title', 'title'], ['description', 'description'], ['ne_pas_utiliser', 'nePasUtiliser'],
  ['gestes', 'gestes'], ['nature', 'nature'], ['output_paths', 'outputPaths'],
];
/**
 * 🔴 Ce qui change ce que fait un outil, ou ce que le modèle en lit : sur un outil irréversible qui agit seul, en donner un
 * RETIRE son autonomie dans le même appel, sinon une autonomie donnée pour une chose en couvrirait une autre. Le titre,
 * que le modèle ne voit pas, ne la retire pas. Le retrait se fait DANS l'instruction de la correction, chez tous les
 * agents de l'outil (ses mots, ceux d'un appel de connecteur ou d'un outil MCP, sont les leurs) : `retirerAutonomie` de
 * `PgToolCatalog.patchConsommateur`, qui la fait aussi tomber quand le patch REND l'outil irréversible.
 */
const REECRIT: ReadonlySet<string> = new Set(['name', 'description', 'nePasUtiliser', 'gestes', 'cible', 'nature', 'outputPaths']);
const IRREVERSIBLE = 'Il est irréversible : tant que son autonomie n’est pas cochée dans la console (onglet Outils de l’agent), '
  + 'chaque appel de l’agent est refusé.';
const AUTONOMIE_RETIREE = 'Son autonomie est retirée : elle avait été donnée pour l’outil d’avant. Tant qu’elle n’est pas '
  + 'recochée dans la console (onglet Outils de l’agent), chaque appel de l’agent est refusé.';

/** Un refus qui dit ce que l'appel a déjà écrit (3a) : un refus ne tait jamais une écriture faite. */
function refuserApres(deja: readonly string[], message: string, code: CodeRefus): never {
  throw new RefusOutil(deja.length === 0 ? message : `${deja.join(' ; ')} ; ${message}`, code);
}

/** Le refus d'une écriture d'un appel qui en fait plusieurs : il dit ce que l'appel a déjà écrit (3a) ; sinon, tel quel. */
function refusApres<T>(deja: readonly string[], geste: string, r: Issue<T>): T {
  if (r.ok) return r.valeur;
  if (deja.length === 0) return valeurOuRefus(r);
  return refuserApres(deja, `${geste} : ${r.erreur}`, familleDuRefus(r.statut));
}

/**
 * 🔴 UN BLOC DE CIBLE SE CHERCHE DANS LA VERSION PUBLIÉE DE SON SCÉNARIO (relecture de la 7g-3) : un code mal recopié
 * poserait un outil refusé à chaque appel. Pour Claude seulement : la console choisit le bloc dans une liste, et sa route
 * répond comme avant (le scénario, elle le cherche dans l'espace à l'écriture).
 */
async function blocsPublies(deps: Parameters<OutilMcp['executer']>[0], tenantId: string, cible: Record<string, unknown>): Promise<void> {
  for (const { scenario, code } of blocsDeLaCible(cible)) {
    const ligne = await deps.scenariosApi.scenarios.lireParApi(tenantId, scenario);
    if (!ligne) throw new RefusOutil(`scénario introuvable dans cet espace : ${scenario} (list_scenarios)`, 'not_found');
    if (!ligne.graph.nodes.some((n) => n.data.code === code)) {
      throw new RefusOutil(`bloc introuvable : ${code} n’est pas dans la version publiée de « ${ligne.name} » (get_scenario donne ses blocs)`, 'not_found');
    }
  }
}

/** Les agents dont une correction a fait tomber l'autonomie, et ce qu'en dit le résultat (`a_savoir`). */
function autonomieDite(
  agentId: string, tombee: readonly AutonomieTombee[], devenueIrreversible: boolean,
): { autonomie_retiree?: true; autonomie_retiree_ailleurs?: Array<{ agent_id: string; label: string | null }>; a_savoir?: string } {
  const ici = tombee.some((t) => t.agentId === agentId.toLowerCase());
  const ailleurs = tombee.filter((t) => t.agentId !== agentId.toLowerCase());
  const chez = ailleurs.map((a) => a.label ?? a.agentId).join(', ');
  const phrases: string[] = [];
  // Retirée ici (et peut-être ailleurs), ou seulement chez les autres agents : la phrase ne dit que ce qui a été fait.
  if (ici) phrases.push(AUTONOMIE_RETIREE + (chez ? ` Ses mots sont ceux de chaque agent qui s’en sert : elle est retirée aussi chez ${chez}.` : ''));
  else if (chez) {
    phrases.push(`Ses mots sont ceux de chaque agent qui s’en sert : son autonomie est retirée chez ${chez}, où elle avait été `
      + 'donnée pour l’outil d’avant. Tant qu’elle n’y est pas recochée dans la console (onglet Outils de l’agent), chaque '
      + 'appel de l’outil y est refusé.');
  }
  // Devenu irréversible sans autonomie ici (un enchaînement qui gagne un bloc ou un scénario) : ses appels sont refusés.
  if (devenueIrreversible && !ici) phrases.push(IRREVERSIBLE);
  return {
    ...(ici ? { autonomie_retiree: true as const } : {}),
    ...(ailleurs.length > 0 ? { autonomie_retiree_ailleurs: ailleurs.map((a) => ({ agent_id: a.agentId, label: a.label })) } : {}),
    ...(phrases.length > 0 ? { a_savoir: phrases.join(' ') } : {}),
  };
}

/** Ce qu'un outil de la bibliothèque montre à Claude : de quoi le choisir, sans sa mécanique. */
const vueBibliotheque = (o: OutilBibliotheque) => ({
  id: o.id, name: o.name, title: o.title, description: o.description, origin: o.origin, risk: o.risk,
  // Pourquoi un agent ne pourrait pas l'appeler : `null` quand il le peut.
  inappelable: o.inappelable, mcp_propose: o.mcpPropose,
  // Un outil de cet agent porte déjà ce nom : le rattachement sera refusé.
  nom_pris: o.nomPris,
});

/** L'agent, vérifié dans l'espace avant toute lecture qui le suppose (une liste vide ne dirait pas « inconnu »). */
async function agentDeLEspace(deps: Parameters<OutilMcp['executer']>[0], tenantId: string, args: Record<string, unknown>): Promise<string> {
  const id = texteObligatoire(args, 'agent_id', 100);
  if (!estUuid(id) || (await deps.agentIa.gestion.agents.complet(tenantId, id)) === null) throw new RefusOutil(AGENT_INCONNU, 'not_found');
  return id;
}

export const OUTILS_AGENT_REGLAGES: OutilMcp[] = [
  {
    ...ficheOutilMcp('list_agent_tool_library'),
    fonction: null,
    description: 'The tool library of the workspace (connector calls and MCP server tools; built-in tools are given by '
      + 'set_agent_tools and add_agent_tool, actions by set_agent_action), as the Tools tab shows it. With agent_id: only the tools that can '
      + 'still be given to that agent (update_agent_tool then attaches one). inappelable says why an agent could not call '
      + 'a tool, null when it can; mcp_propose false: the MCP tool is not offered to the agents of the workspace; nom_pris: '
      + 'that agent already has a tool with this name.',
    annotations: lecture('List the agent tool library'),
    entree: {
      type: 'object',
      properties: { agent_id: { ...AGENT_ID, description: 'An agent id: only the tools it can still be given. Omitted: the whole library.' } },
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      if (args.agent_id === undefined) return { outils: (await deps.bibliothequeOutils.listCatalogue(tenantId)).map(vueBibliotheque) };
      const id = await agentDeLEspace(deps, tenantId, args);
      return { outils: (await deps.bibliothequeOutils.offrablesPour(tenantId, consommateurAgent(id))).map(vueBibliotheque) };
    },
  },
  {
    ...ficheOutilMcp('add_agent_tool'),
    // Toutes les offres, comme l'onglet Outils d'un agent et `set_agent_tools` (B10, livraison 7g-3).
    fonction: null,
    description: 'Adds to an AI agent, as its Tools tab does, a built-in tool that acts on a target fixed here: '
      + `${OUTILS_A_CIBLE.map((c) => `${c} (${outilMaison(c)?.titre.en ?? c})`).join(', ')}. The tool is created DISABLED: `
      + 'update_agent_tool then enables it under the signed-in person\'s name, and changes its words. Its title, words and '
      + 'risk come from the catalogue; only its name and its target (cible, by kind of tool) are chosen here. envoyer_bloc, '
      + 'lancer_scenario, and enchainer with a bloc or scenario step, are irreversible (a message sent cannot be recalled, '
      + 'and it is billed): the agent\'s calls of such a tool are refused, every time, until its autonomy is checked in the '
      + 'console (Tools tab of the agent). qualifier_transferer, or enchainer ending with transferer, qualifies the contact '
      + 'before handing over: it is not enabled next to the hand-over tool (escalader) or a stop rule that hands over to a '
      + 'human, one or the other. The four tools of set_agent_tools are added there; an action by set_agent_action, a '
      + 'connector call by attach_connector_call.',
    // Non idempotente : chaque appel pose un outil de plus (un même nom est refusé). Rien ne sort de l'espace.
    annotations: ecriture('Add a tool to an AI agent', false, false),
    entree: {
      type: 'object',
      properties: {
        agent_id: AGENT_ID,
        outil: { type: 'string', enum: [...OUTILS_A_CIBLE], description: 'The kind of tool.' },
        name: {
          type: 'string', pattern: NOM_OUTIL_RE.source,
          description: 'The tool name the model calls (nom in get_agent): lowercase letters, digits and underscores, unique '
            + 'among the agent\'s tools. Omitted: the default of its kind (mba_poser_tag...), so a second tool of the same '
            + 'kind needs a name of its own.',
        },
        cible: CIBLE_OUTIL,
      },
      required: ['agent_id', 'outil', 'cible'],
      additionalProperties: false,
    },
    ecran: (args) => ECRANS.agent(args.agent_id, 'outils'),
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const id = texteObligatoire(args, 'agent_id', 100);
      const handler = OUTILS_A_CIBLE.find((h) => h === args.outil);
      if (handler === undefined) {
        throw new RefusOutil(`outil : ${OUTILS_A_CIBLE.join(', ')}. Les quatre outils sûrs se posent par set_agent_tools, une `
          + 'action par set_agent_action, un appel de connecteur par attach_connector_call ; « Marquer la conversation '
          + 'urgente » s’ajoute dans la console.', 'invalid_args');
      }
      // La cible relue par le schéma de la route, pour un refus qui dit quoi corriger ; la pose la relit elle-même.
      const cible = cibleOuRefus(handler, args.cible);
      await blocsPublies(deps, tenantId, cible);
      const b = deps.branchementAppels;
      const pose = valeurOuRefus(await ajouterOutilDAgent(b.outils, tenantId, id, {
        handler, cible, ...(args.name === undefined ? {} : { name: args.name }),
      }));
      const sorties = (await b.sortiesDeLAgent(tenantId, id)) ?? [];
      return {
        outil: vueOutilAgent(pose, outilExpose(pose, sorties)),
        a_savoir: 'L’outil est posé INACTIF : update_agent_tool avec enabled true l’active, au nom de la personne.'
          + (pose.risk === 'irreversible' ? ` ${IRREVERSIBLE}` : ''),
      };
    },
  },
  {
    ...ficheOutilMcp('update_agent_tool'),
    fonction: null,
    description: 'Changes one tool of an AI agent, as its Tools tab does: attached true attaches a tool of the workspace '
      + 'library to this agent, disabled (list_agent_tool_library with agent_id gives them); enabled true exposes a tool '
      + 'of the agent to the model under the signed-in person\'s name, false withdraws it without deleting anything '
      + '(get_agent gives the ids of its tools); autonomous false withdraws its autonomy on an irreversible action: its '
      + 'calls by the agent are then refused, every time (giving autonomy stays a click in the console, tool by tool). It '
      + 'also changes the tool itself, as get_agent shows it: name, title, description, ne_pas_utiliser, gestes, the '
      + 'target of a built-in tool (cible, REPLACED whole, under the tool\'s own kind; the target of an action is set by '
      + 'set_agent_action), and for a connector call nature and output_paths; the result gives the tool, with what the '
      + 'model sees of it. The words of a connector call or of an MCP tool are those of every agent that uses it. Changing '
      + 'what an irreversible tool does (name, description, ne_pas_utiliser, gestes, cible, nature, output_paths) withdraws, '
      + 'in the same write as the change, its autonomy from every agent where it acts on its own: it was given for the '
      + 'former tool. Only the fields provided change, what is omitted is not touched; the change is checked before any '
      + 'write, then the writes go in this order: attach, withdraw autonomy (autonomous false), change the tool, enable or '
      + 'disable, and a refusal says what this call already wrote. '
      + 'Detaching is done in the console, which says what goes with it (an action and its history, a connector call '
      + 'without another agent); an action is deleted by delete_agent_action.',
    annotations: ecriture('Update a tool of an AI agent', true, false),
    entree: {
      type: 'object',
      properties: {
        agent_id: AGENT_ID,
        tool_id: OUTIL_ID,
        attached: { type: 'boolean', enum: [true], description: 'true attaches a library tool to this agent, disabled.' },
        enabled: { type: 'boolean', description: 'true enables the tool for this agent, false disables it.' },
        autonomous: { type: 'boolean', enum: [false], description: 'false withdraws the autonomy of an irreversible tool: its calls by the agent are refused.' },
        name: {
          type: 'string', pattern: NOM_OUTIL_RE.source,
          description: 'The tool name the model calls (nom in get_agent): lowercase letters, digits and underscores, unique among the agent\'s tools.',
        },
        title: { type: 'string', minLength: 1, maxLength: 120, description: 'Its title in the console (titre in get_agent); the model does not see it.' },
        description: { type: 'string', minLength: 1, maxLength: 2000, description: 'When the agent calls it, as the model reads it.' },
        ne_pas_utiliser: { type: 'string', maxLength: 2000, description: 'When the agent does not call it; empty, nothing is said.' },
        gestes: GESTES_OUTIL,
        cible: {
          ...CIBLE_OUTIL,
          description: 'The new target of a built-in tool that has one, REPLACED whole (get_agent gives the current one), '
            + 'under the tool\'s own kind: poser_tag, tag; ecrire_variable, champ and valeurs; envoyer_bloc, scenario_id and '
            + 'code; lancer_scenario, scenario_id; enchainer, etapes; qualifier_transferer, questions.',
        },
        nature: {
          type: 'string', enum: ['pousse', 'integre'],
          description: 'A connector call only: integre, the agent reads the fields of output_paths; pousse, it only sends. '
            + 'output_paths goes with it.',
        },
        output_paths: {
          type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 120 },
          description: 'With nature integre: the fields of the answer the agent reads (at least one), replacing the former ones.',
        },
      },
      required: ['agent_id', 'tool_id'],
      additionalProperties: false,
    },
    // `enums` (une liste de valeurs par paramètre) : la route l'accepte encore et refuse toute liste, depuis RC4.
    phraseClesInconnues: (inconnues) => (inconnues.includes('enums')
      ? `paramètre inconnu : ${inconnues.join(', ')} ; rien n’a été fait. Aucun paramètre d’un outil ne s’ouvre plus à `
        + 'une liste de valeurs depuis les cibles fixes : les valeurs permises sont celles de sa cible (cible.valeurs).'
      : undefined),
    ecran: (args) => ECRANS.agent(args.agent_id, 'outils'),
    async executer(deps, tenantId, args, personne) {
      const par = signataire(personne);
      const id = texteObligatoire(args, 'agent_id', 100);
      const outil = texteObligatoire(args, 'tool_id', 100);
      const attache = booleen(args, 'attached');
      const actif = booleen(args, 'enabled');
      const autonome = booleen(args, 'autonomous');
      const correction: Partial<Record<keyof PatchOutil, unknown>> = Object.fromEntries(
        CORRECTION.filter(([saisie]) => args[saisie] !== undefined).map(([saisie, route]) => [route, args[saisie]]),
      );
      const corrige = Object.keys(correction).length > 0 || args.cible !== undefined;
      if (attache === undefined && actif === undefined && autonome === undefined && !corrige) {
        throw new RefusOutil('rien à changer : attached, enabled, autonomous, ou un réglage de l’outil (name, title, '
          + 'description, ne_pas_utiliser, gestes, cible, nature, output_paths)', 'invalid_args');
      }
      // 🔴 L'autonomie laisse l'agent agir seul sur une action irréversible : elle se donne dans la console, outil par outil.
      if (autonome === true) {
        throw new RefusOutil('autonomous : false seulement. L’autonomie sur une action irréversible se donne dans la console, '
          + 'outil par outil (onglet Outils de l’agent).', 'invalid_args', { action: adresseEcran(ECRANS.agent(id, 'outils')) });
      }
      // 🔴 Détacher détruit une action et son historique, ou un appel de connecteur dont c'est le dernier agent : depuis
      // Claude, on retire un outil en le désactivant, ce qui ne détruit rien ; la console fait confirmer le reste.
      if (attache === false) {
        throw new RefusOutil('attached : true seulement. Pour retirer un outil à cet agent sans rien détruire : enabled false ; '
          + 'une action se supprime par delete_agent_action (son historique part avec) ; détacher se fait dans la console, qui '
          + 'dit ce qui part.', 'invalid_args');
      }
      // Un outil de la bibliothèque (appel de connecteur, outil MCP) n'a pas de cible : refusé AVANT de le rattacher, sinon
      // le refus tairait le rattachement fait (relecture de la 7g-3).
      if (attache === true && args.cible !== undefined) {
        throw new RefusOutil('cible : un outil de la bibliothèque (appel de connecteur, outil MCP) n’a pas de cible à fixer ; '
          + 'rien n’a été fait', 'invalid_args');
      }
      // 🔴 La correction se juge AVANT toute écriture (relecture de la 7g-3) : un nom, des mots ou des gestes illisibles sont
      // refusés avant le rattachement, et avant que l'autonomie tombe. La cible se juge plus bas, sous la sorte de l'outil.
      if (Object.keys(correction).length > 0) valeurOuRefus(correctionLue(correction));
      if (!estUuid(id)) throw new RefusOutil(AGENT_INCONNU, 'not_found');
      const b = deps.bibliothequeOutils;
      // Ce que ce même appel a déjà écrit reste écrit : un refus plus loin le dit.
      const deja: string[] = [];
      if (attache === true) {
        // La bibliothèque seule : une action d'un autre agent, un outil maison ou réservé à l'agent de Meta n'en sont pas.
        if (!(await b.listCatalogue(tenantId)).some((o) => o.id === outil)) {
          throw new RefusOutil('cet outil n’est pas dans la bibliothèque de l’espace (list_agent_tool_library) : un outil maison '
            + 'se donne par set_agent_tools ou add_agent_tool, une action par set_agent_action', 'not_found');
        }
        const r = await rattachementDOutil(b, tenantId, id, outil, true);
        if (!r.ok && r.erreur !== DEJA_RATTACHE) valeurOuRefus(r);
        deja.push('outil rattaché à l’agent, inactif');
      }
      // La correction (B10, livraison 7g-3) lit l'outil posé : sa sorte (la cible se lit sous elle) et son risque d'avant.
      let avant: OutilComplet | undefined;
      if (corrige) {
        avant = (await deps.branchementAppels.outils.listToutes(tenantId, id)).find((o) => o.id === outil);
        if (!avant) refuserApres(deja, 'outil introuvable sur cet agent (get_agent)', 'not_found');
        if (args.cible !== undefined) {
          const handler = handlerMaison(avant);
          if (handler === 'declencher_action') {
            refuserApres(deja, 'la cible d’une action (son nom, sa consigne, ses champs) se règle par set_agent_action', 'invalid_args');
          }
          if (!exigeUneCible(handler)) refuserApres(deja, 'cet outil n’a pas de cible à fixer', 'invalid_args');
          correction.cible = cibleOuRefus(handler, args.cible);
          await blocsPublies(deps, tenantId, correction.cible as Record<string, unknown>);
        }
      }
      // L'autonomie retirée à la demande, avant de corriger et d'activer : une écriture refusée plus loin ne fait pas sauter ce
      // retrait, et une panne entre deux écritures ne laisse jamais un outil actif ET autonome.
      if (autonome === false) {
        refusApres(deja, 'le retrait de son autonomie est refusé',
          await drapeauDOutil((t, a, i, v, p) => b.autonomie(t, a, i, v, p), tenantId, id, outil, false, par));
        deja.push('autonomie retirée');
      }
      // La correction, par la fonction de la route (`modifierOutilDAgent`) : ses refus, son contrôle de camp, sa vue. 🔴 Elle
      // RÉÉCRIT-elle l'outil (`REECRIT`) ? Sur un outil irréversible, son autonomie tombe alors chez TOUS ses agents, dans
      // l'instruction même de la correction (`retirerAutonomie`) : ni une correction refusée ne la fait tomber pour rien, ni
      // un administrateur ne la recoche entre une lecture et l'écriture.
      let corrigee: Awaited<ReturnType<typeof modifierOutilDAgent>> | null = null;
      if (corrige) {
        const retirerAutonomie = Object.keys(correction).some((k) => REECRIT.has(k));
        corrigee = await modifierOutilDAgent(deps.branchementAppels, tenantId, id, outil, correction, { retirerAutonomie });
        refusApres(deja, 'sa modification est refusée', corrigee);
        deja.push('outil modifié');
      }
      let active: OutilComplet | null = null;
      if (actif !== undefined) {
        active = refusApres(deja, actif ? 'son activation est refusée' : 'sa désactivation est refusée',
          await drapeauDOutil((t, a, i, v, p) => b.activer(t, a, i, v, p), tenantId, id, outil, actif, par));
      }
      const resultat = {
        agent_id: id, tool_id: outil, ...(attache === undefined ? {} : { attached: attache }),
        ...(actif === undefined ? {} : { enabled: actif }), ...(autonome === undefined ? {} : { autonomous: autonome }),
      };
      if (corrigee === null || !corrigee.ok) return resultat;
      // L'outil tel qu'il est désormais, et ce que le modèle en voit (la vue de la route ; l'activation ne la change pas).
      const apres = corrigee.valeur.outil;
      return {
        ...resultat,
        outil: vueOutilAgent({ ...apres, ...(active === null ? {} : { actif: active.actif, activeLe: active.activeLe }) }, apres.expose),
        // Chez qui l'instruction l'a fait tomber : réécrit, ou rendu irréversible (une cible qui gagne un bloc ou un scénario).
        ...autonomieDite(id, corrigee.valeur.autonomieTombee, avant?.risk !== 'irreversible' && apres.risk === 'irreversible'),
      };
    },
  },
  {
    ...ficheOutilMcp('delete_agent'),
    fonction: null,
    description: 'Prepares the deletion of an AI agent, for good: its conversations, its tools and its knowledge base go '
      + 'with it, and the scenario blocks that use it stop answering; if it answers the customers of the workspace, its '
      + 'messages go to the team. Nothing is deleted until an administrator clicks the button of the go_live link in the '
      + 'console, after reading this. The click reads again the agent, its name and whether it answers the customers. '
      + 'get_go_live with go_live_id then tells what was done. Deactivating it (activate_agent false) keeps everything.',
    annotations: ecriture('Delete an AI agent', false, false),
    entree: { type: 'object', properties: { agent_id: AGENT_ID }, required: ['agent_id'], additionalProperties: false },
    ecran: () => LISTES.agents,
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const id = texteObligatoire(args, 'agent_id', 100);
      // 🔴 Au oui : rien ne rattrape une suppression. L'outil prépare (le relevé refuse un agent hors de l'espace), l'admin clique.
      const oui = valeurOuRefus(await proposer(deps.misesEnLigne, tenantId, personneRequise(personne), [{ type: 'suppression_agent', agent: id }]));
      return {
        go_live: boutonDuOui(oui),
        a_savoir: `Rien n’est supprimé : un administrateur clique « ${oui.libelle} » dans la console, après avoir lu ce qui part. `
          + 'Après le clic, get_go_live avec go_live_id dit ce qui a été fait.',
      };
    },
  },
  {
    ...ficheOutilMcp('list_agent_tests'),
    fonction: null,
    description: `The last tests of an AI agent kept from its sandbox (test_agent or the console), most recent first, `
      + `${ESSAIS_AFFICHES} at most: the conversation sent, the answer, how it ended, the tools it called and what it cost.`,
    annotations: lecture('List the tests of an AI agent'),
    entree: { type: 'object', properties: { agent_id: AGENT_ID }, required: ['agent_id'], additionalProperties: false },
    async executer(deps, tenantId, args) {
      const id = await agentDeLEspace(deps, tenantId, args);
      return { essais: await deps.agentIa.essai.essais.lister(tenantId, id, ESSAIS_AFFICHES) };
    },
  },
  {
    ...ficheOutilMcp('get_settings_history'),
    fonction: null,
    description: 'Who changed what in the settings of Meta\'s agent (surface mba) or of an AI agent (surface agent, with '
      + `agent_id), most recent first, as the History tab shows it, each line with the state before and after: `
      + `${LIGNES_HISTORIQUE_OUTIL} lines by default, ${MAX_LIGNES_HISTORIQUE} at most. tronquee: older lines exist.`,
    annotations: lecture('Read the settings history'),
    entree: {
      type: 'object',
      properties: {
        surface: { type: 'string', enum: ['mba', 'agent'], description: 'mba: Meta\'s agent of the workspace; agent: an AI agent.' },
        agent_id: { ...AGENT_ID, description: 'The AI agent, for surface agent only.' },
        limit: { type: 'integer', minimum: 1, maximum: MAX_LIGNES_HISTORIQUE, description: `Lines (1 to ${MAX_LIGNES_HISTORIQUE}).` },
      },
      required: ['surface'],
      additionalProperties: false,
    },
    async executer(deps, tenantId, args) {
      return valeurOuRefus(await lireHistorique({ historique: deps.historiqueReglages }, tenantId, {
        surface: args.surface,
        ...(args.agent_id === undefined ? {} : { agentId: args.agent_id }),
        limite: args.limit ?? LIGNES_HISTORIQUE_OUTIL,
      }));
    },
  },
  {
    ...ficheOutilMcp('get_ai_disclosure'),
    fonction: null,
    description: 'How often the AI agents of the workspace say that they are an AI (frequence: '
      + `${FREQUENCES_MENTION_IA.join(', ')}; reglee false: nothing was set and the default applies), and what each `
      + 'agent says. Meta\'s agent is not listed: Meta already writes "AI" under its messages.',
    annotations: lecture('Read the AI disclosure'),
    entree: { type: 'object', properties: {}, additionalProperties: false },
    async executer(deps, tenantId) {
      return lireMentionIa({ reglages: deps.mentionIa, agents: deps.agentsConformite }, tenantId);
    },
  },
  {
    ...ficheOutilMcp('set_ai_disclosure'),
    fonction: null,
    description: `Sets how often the AI agents say that they are an AI (${FREQUENCES_MENTION_IA.join(', ')}), as Security `
      + '> AI does, under the signed-in person\'s name. "jamais" is the brand\'s explicit choice: the obligation only '
      + 'applies when AI is not obvious from the context. There is no going back to "not set".',
    annotations: ecriture('Set the AI disclosure', true, false),
    entree: {
      type: 'object',
      properties: { frequency: { type: 'string', enum: [...FREQUENCES_MENTION_IA], description: 'The frequency.' } },
      required: ['frequency'],
      additionalProperties: false,
    },
    ecran: () => LISTES.securiteIa,
    async executer(deps, tenantId, args, personne) {
      const userId = signataire(personne);
      return valeurOuRefus(await reglerMentionIa({ reglages: deps.mentionIa, audit: deps.journal }, tenantId, args.frequency, { auth: { userId } }));
    },
  },
  {
    ...ficheOutilMcp('get_agent_usage'),
    fonction: null,
    description: `What an AI agent consumed over the last ${JOURS_CONSOMMATION} days, as its page shows it: conversations `
      + '(sessions), tokens, cost in micro-euros, and the messages exchanged in its conversations.',
    annotations: lecture('Read the usage of an AI agent'),
    entree: { type: 'object', properties: { agent_id: AGENT_ID }, required: ['agent_id'], additionalProperties: false },
    async executer(deps, tenantId, args) {
      const id = await agentDeLEspace(deps, tenantId, args);
      const [consommation, messages] = await Promise.all([
        deps.sessionsAgents.consommation(tenantId, id, JOURS_CONSOMMATION),
        deps.sessionsAgents.messagesTenus(tenantId, id, JOURS_CONSOMMATION),
      ]);
      return { consommation, messages, jours: JOURS_CONSOMMATION };
    },
  },
  {
    ...ficheOutilMcp('update_knowledge'),
    fonction: null,
    description: `Changes a knowledge entry of an AI agent (list_knowledge gives its id): its title (${MAX_TITRE} characters `
      + `at most), its body (${MAX_CORPS}), or both. Only the fields provided change, what is omitted is not touched.`,
    annotations: ecriture('Update a knowledge entry', true, false),
    entree: {
      type: 'object',
      properties: {
        agent_id: AGENT_ID,
        fiche_id: { type: 'string', format: 'uuid', minLength: 1, maxLength: 100, description: 'The entry id (list_knowledge).' },
        titre: { type: 'string', minLength: 1, maxLength: MAX_TITRE, description: 'The new topic of the entry.' },
        corps: { type: 'string', minLength: 1, maxLength: MAX_CORPS, description: 'What the agent can say about it.' },
      },
      required: ['agent_id', 'fiche_id'],
      additionalProperties: false,
    },
    ecran: (args) => ECRANS.agent(args.agent_id, 'connaissance'),
    async executer(deps, tenantId, args, personne) {
      signataire(personne);
      const id = texteObligatoire(args, 'agent_id', 100);
      const fiche = texteObligatoire(args, 'fiche_id', 100);
      if (!estUuid(id)) throw new RefusOutil(AGENT_INCONNU, 'not_found');
      const r = valeurOuRefus(await modifierFiche(deps.agentIa.connaissance, tenantId, id, fiche, {
        ...(args.titre === undefined ? {} : { titre: args.titre }),
        ...(args.corps === undefined ? {} : { corps: args.corps }),
      }));
      return { fiche: r };
    },
  },
];
