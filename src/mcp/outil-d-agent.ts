import type { ProprieteEntree } from './outils';
import { RefusOutil } from './saisie';
import { messageInappelable, type AutonomieTombee, type OutilComplet } from '../agent/catalog';
import {
  BORNES_CIBLE, cibleOutilAgentSchema, exigeUneCible, handlerMaison, lireCibleOutilAgent,
  type CibleOutilAgent, type HandlerACible, type OutilExpose,
} from '../agent/outils-maison';
import { BORNES_ENCHAINEMENT, CLE_CHAMP_DEMANDE_RE, CLES_RESERVEES, type EtapeEnchainement } from '../agent/enchainement';
import { BORNES_GESTE, MAX_GESTES } from '../agent/gestes';
import { CIBLE_REQUISE } from '../agent/reglages';
import { LONGUEUR_MAX_ETIQUETTE } from '../crm/poser-etiquette';
import { CODE_BLOC_RE } from '../workflow/node-list';

/**
 * UN OUTIL D'AGENT IA TEL QUE CLAUDE LE LIT ET L'ÉCRIT (lot 1 du CSM virtuel, B10, livraisons 7g-2 et 7g-3, plan
 * `docs/superpowers/plans/2026-11-26-csm-lot1-i-reste-du-lot.md`) : sa cible saisie, et sa vue, que rendent `get_agent`,
 * `add_agent_tool` et `update_agent_tool`. Un module à part : `get_agent` (`outils-agent.ts`) et les outils de réglage
 * (`outils-agent-reglages.ts`, qui importe le premier) la partagent sans boucle d'imports.
 *
 * 🔴 AUCUNE RÈGLE ICI. La cible se lit par le schéma de la route (`cibleOutilAgentSchema`, celui de `lireCibleSaisie`), la
 * pose et la correction passent par les fonctions de la route (`ajouterOutilDAgent`, `modifierOutilDAgent`) : ce module ne
 * fait que traduire des noms (`scenario_id` pour `workflowId`) et annoncer, dans le schéma de l'outil, chaque borne que la
 * route applique, celles des cibles imbriquées comprises (`tests/mcp-agent-outils.test.ts` les compare au schéma de la
 * route par `tests/parite/schemas.ts`).
 */

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Un scénario de la cible : `format: uuid`, comme `agent_id` ; le motif de zod n'apprend rien au modèle (écart voulu). */
const SCENARIO: Omit<ProprieteEntree, 'description'> = { type: 'string', format: 'uuid' };
const CODE_BLOC: Omit<ProprieteEntree, 'description'> = { type: 'string', pattern: CODE_BLOC_RE.source };
const VALEURS = (max: number, longueur: number): Omit<ProprieteEntree, 'description'> => ({
  type: 'array', maxItems: max, items: { type: 'string', minLength: 1, maxLength: longueur },
});
/** Les clés qu'une question ne remplit pas : ce sont déjà des paramètres de l'outil (`CLES_RESERVEES`). */
const RESERVEES = CLES_RESERVEES.join(' or ');
/** Ce qu'une question range : la règle de `CLE_CHAMP_DEMANDE_RE`, dite en mots, et les clés réservées. */
const CLE_DE_QUESTION = `a lowercase letter, then lowercase letters, digits or underscores (${CLE_CHAMP_DEMANDE_RE.source}), `
  + `never ${RESERVEES} (the parameters of the tool itself)`;

/** Une étape d'un outil enchaîné (`etapeSchema`, `src/agent/enchainement.ts`), sous les noms de la saisie. */
const ETAPE: Omit<ProprieteEntree, 'description'> = {
  type: 'object',
  properties: {
    type: {
      type: 'string', enum: ['demander', 'valeur', 'tag', 'urgent', 'bloc', 'scenario', 'transferer'],
      description: 'demander: the agent asks the contact (champ, question, valeurs); valeur: a fixed value written on the '
        + 'contact record (champ, valeur); tag: a tag set on the contact (tag); urgent: the conversation marked urgent for '
        + 'the team; bloc: a block sent to the contact (scenario_id, code); scenario: a scenario started, which takes over '
        + 'the conversation (scenario_id); transferer: the conversation handed over to the team.',
    },
    // ⚠️ Sans motif annoncé : il ne lie que l'étape « demander », et une étape « valeur » écrit tout champ (une clé que
    // `slugify` a tirée d'un libellé peut commencer par un chiffre). Il est dit en mots (écart voulu, tenu par le test).
    champ: {
      type: 'string', minLength: 1, maxLength: BORNES_ENCHAINEMENT.champ,
      description: `demander: the key of the contact field the answer goes to, ${CLE_DE_QUESTION}; valeur: the key of the `
        + 'contact field written.',
    },
    question: {
      type: 'string', minLength: 1, maxLength: BORNES_ENCHAINEMENT.question,
      description: 'demander: what the agent asks, in the person\'s words ("your first name").',
    },
    valeurs: {
      ...VALEURS(BORNES_ENCHAINEMENT.valeurs, BORNES_ENCHAINEMENT.valeur),
      description: 'demander: the allowed answers; omitted or empty, any answer.',
    },
    valeur: { type: 'string', minLength: 1, maxLength: BORNES_ENCHAINEMENT.valeurFixe, description: 'valeur: the value written.' },
    tag: { type: 'string', minLength: 1, maxLength: LONGUEUR_MAX_ETIQUETTE, description: 'tag: the tag set on the contact.' },
    scenario_id: { ...SCENARIO, description: 'bloc, scenario: the scenario, from the workspace Builder (list_scenarios).' },
    code: { ...CODE_BLOC, description: 'bloc: the nod_ code of the block sent.' },
  },
  required: ['type'],
  additionalProperties: false,
};

/** Une question de « Qualifier et transférer » (`CHAMPS_QUESTION`, `src/agent/enchainement.ts`). */
const QUESTION: Omit<ProprieteEntree, 'description'> = {
  type: 'object',
  properties: {
    champ: { type: 'string', pattern: CLE_CHAMP_DEMANDE_RE.source, description: `The key of the contact field the answer goes to: ${CLE_DE_QUESTION}.` },
    question: {
      type: 'string', minLength: 1, maxLength: BORNES_ENCHAINEMENT.question,
      description: 'What the agent asks, in the person\'s words ("your campus").',
    },
    valeurs: {
      ...VALEURS(BORNES_ENCHAINEMENT.valeurs, BORNES_ENCHAINEMENT.valeur),
      description: 'The allowed answers; omitted or empty, any answer.',
    },
  },
  required: ['champ', 'question'],
  additionalProperties: false,
};

/**
 * LA CIBLE D'UN OUTIL MAISON (RC4), telle que Claude la saisit : un objet par sorte d'outil, sous les noms de la route
 * (`cibleOutilAgentSchema`), sauf `scenario_id`, le nom que portent les scénarios dans les autres outils. Le `handler`
 * n'en fait pas partie : il vient de l'outil (`add_agent_tool`) ou de l'outil déjà posé (`update_agent_tool`).
 */
export const CIBLE_OUTIL: ProprieteEntree = {
  type: 'object',
  description: 'The target the tool acts on, fixed here: the model never chooses it. By kind of tool: poser_tag, tag; '
    + 'ecrire_variable, champ and valeurs; envoyer_bloc, scenario_id and code; lancer_scenario, scenario_id; enchainer, '
    + 'etapes; qualifier_transferer, questions. A key of another kind is refused.',
  properties: {
    tag: { type: 'string', minLength: 1, maxLength: BORNES_CIBLE.tag, description: 'poser_tag: the tag set on the contact.' },
    champ: {
      type: 'string', minLength: 1, maxLength: BORNES_CIBLE.champ,
      description: 'ecrire_variable: the key of the contact field the agent fills (list_fields).',
    },
    valeurs: {
      ...VALEURS(BORNES_CIBLE.valeurs, BORNES_CIBLE.valeur),
      description: 'ecrire_variable: the values the agent may write; omitted or empty, any value.',
    },
    scenario_id: {
      ...SCENARIO,
      description: 'envoyer_bloc, lancer_scenario: the scenario, from the workspace Builder (list_scenarios).',
    },
    code: { ...CODE_BLOC, description: 'envoyer_bloc: the nod_ code of the block, sent alone (what follows it in its scenario does not go).' },
    etapes: {
      type: 'array', minItems: 1, maxItems: BORNES_ENCHAINEMENT.etapes, items: ETAPE,
      description: `enchainer: 1 to ${BORNES_ENCHAINEMENT.etapes} steps, run in this order. Its questions (demander) are `
        + 'always asked first, once and in one message; at most one scenario or transferer step, the last one (the agent '
        + 'steps back after it); no bloc or scenario step before a question; two questions never fill the same field. A '
        + 'bloc or scenario step makes the tool irreversible.',
    },
    questions: {
      type: 'array', minItems: 1, maxItems: BORNES_ENCHAINEMENT.etapes, items: QUESTION,
      description: `qualifier_transferer: 1 to ${BORNES_ENCHAINEMENT.etapes} questions, asked once and in one message, `
        + 'each answer filed in its field; then the conversation goes to the team. Two questions never fill the same field.',
    },
  },
  additionalProperties: false,
};

/**
 * LES GESTES D'UN OUTIL (`gestesSchema`, `src/agent/gestes.ts`), tels que Claude les saisit et les lit. La longueur d'un
 * tag (1 à 60) n'est pas celle d'une valeur (500 au plus, vide permise : la variable est vidée) : un schéma d'outil ne dit
 * pas une borne qui dépend du type, elle est dite en mots, et seule celle qui vaut pour les deux est annoncée.
 */
export const GESTES_OUTIL: ProprieteEntree = {
  type: 'array', maxItems: MAX_GESTES,
  items: {
    type: 'object',
    properties: {
      type: { type: 'string', enum: ['tag', 'variable'], description: 'tag: a tag set on the contact; variable: a value written in a contact field.' },
      valeur: {
        type: 'string', maxLength: BORNES_GESTE.valeur,
        description: `tag: the tag, 1 to ${BORNES_GESTE.tag} characters; variable: the value written, empty to clear the field.`,
      },
      champ: { type: 'string', minLength: 1, maxLength: BORNES_GESTE.champ, description: 'variable: the key of the contact field written.' },
    },
    required: ['type', 'valeur'],
    additionalProperties: false,
  },
  description: `What the platform does itself each time the agent calls the tool, without asking the model, whether the `
    + `call succeeds or not (${MAX_GESTES} at most). The list given replaces the previous one; [] removes them all.`,
};

/** Un objet de la saisie sous les noms de la route : `scenario_id` devient `workflowId`, le reste tel quel. */
function sousLesNomsDeLaRoute(o: Record<string, unknown>): Record<string, unknown> {
  if (!Object.hasOwn(o, 'scenario_id')) return { ...o };
  const { scenario_id: scenario, ...reste } = o;
  return { ...reste, workflowId: scenario };
}

/** Une liste de valeurs omise : toute valeur, comme une liste vide (la route l'exige, l'écran la pose vide). */
const avecValeurs = (o: Record<string, unknown>): Record<string, unknown> => (o.valeurs === undefined ? { ...o, valeurs: [] } : o);

/**
 * La cible saisie par Claude, sous la forme que lit la route (`lireCibleSaisie`) : `workflowId` pour `scenario_id`, et une
 * liste de valeurs omise pour une liste vide. Rien d'autre ne change : une clé d'une autre sorte d'outil passe telle
 * quelle, et le schéma strict de la cible la refuse.
 */
export function cibleDeLaSaisie(handler: HandlerACible, brut: unknown): unknown {
  if (!estObjet(brut)) return brut;
  const c = sousLesNomsDeLaRoute(brut);
  if (handler === 'ecrire_variable') return avecValeurs(c);
  if (handler === 'enchainer' && Array.isArray(c.etapes)) {
    return {
      ...c,
      etapes: c.etapes.map((e) => {
        if (!estObjet(e)) return e;
        const etape = sousLesNomsDeLaRoute(e);
        return e.type === 'demander' ? avecValeurs(etape) : etape;
      }),
    };
  }
  if (handler === 'qualifier_transferer' && Array.isArray(c.questions)) {
    return { ...c, questions: c.questions.map((q) => (estObjet(q) ? avecValeurs(q) : q)) };
  }
  return c;
}

/**
 * La cible saisie, sous la forme de la route, une fois lue par LE schéma de la route (`cibleOutilAgentSchema`, celui de
 * `lireCibleSaisie`) ; sinon un refus qui dit quoi corriger, quand la route ne dit que ce qu'il fallait : Claude n'a pas
 * l'écran qui le montre avant. Le `handler` vient de l'outil, jamais de la saisie.
 */
export function cibleOuRefus(handler: HandlerACible, brut: unknown): Record<string, unknown> {
  const saisie = cibleDeLaSaisie(handler, brut);
  if (!estObjet(saisie)) throw new RefusOutil(`${CIBLE_REQUISE[handler]} (cible : un objet)`, 'invalid_args');
  const lu = cibleOutilAgentSchema.safeParse({ ...saisie, handler });
  if (!lu.success) {
    const detail = lu.error.issues.slice(0, 5)
      .map((i) => `${['cible', ...i.path.map(String)].join('.')} : ${i.message}`).join(' ; ')
      .replace(/\bworkflowId\b/g, 'scenario_id');
    throw new RefusOutil(`${CIBLE_REQUISE[handler]} (${detail})`, 'invalid_args');
  }
  return saisie;
}

function vueEtape(e: EtapeEnchainement): Record<string, unknown> {
  if (e.type === 'bloc') return { type: e.type, scenario_id: e.workflowId, code: e.code };
  if (e.type === 'scenario') return { type: e.type, scenario_id: e.workflowId };
  return { ...e };
}

/** La cible sous les noms de la saisie, sans le `handler`, que l'outil dit à part : elle se renvoie telle quelle, modifiée. */
export function vueCible(c: CibleOutilAgent): Record<string, unknown> {
  switch (c.handler) {
    case 'poser_tag': return { tag: c.tag };
    case 'ecrire_variable': return { champ: c.champ, valeurs: c.valeurs };
    case 'envoyer_bloc': return { scenario_id: c.workflowId, code: c.code };
    case 'lancer_scenario': return { scenario_id: c.workflowId };
    case 'declencher_action': return { nom: c.nom, consigne: c.consigne, champs: c.champs };
    case 'enchainer': return { etapes: c.etapes.map(vueEtape) };
    case 'qualifier_transferer': return { questions: c.questions };
  }
}

/** Un outil par son identité : un outil maison par son code, un autre (connecteur API, outil MCP) par son origine. */
function identite(o: OutilComplet): Record<string, unknown> {
  const handler = handlerMaison(o);
  return { id: o.id, ...(handler === '' ? { origine: o.origin } : { code: handler }), nom: o.name, titre: o.title, actif: o.actif };
}

/**
 * Ce qui décide de ce qu'un appel de l'agent deviendra : le risque, l'autonomie (cochée dans la console, outil par outil),
 * et pourquoi le résolveur le refuserait (`inappelable`, la phrase de l'écran ; `null`, il est appelable).
 */
export function etatOutil(o: OutilComplet): Record<string, unknown> {
  return {
    risque: o.risk,
    autonome: o.autonome,
    inappelable: o.inappelable === null ? null : messageInappelable(o.inappelable, o.origin),
  };
}

/** Un outil dans la liste de `get_agent` : son identité et son état, sans ses mots ni sa cible (`vueOutilAgent` les rend). */
export function resumeOutil(o: OutilComplet): Record<string, unknown> {
  return { ...identite(o), ...etatOutil(o) };
}

/**
 * UN OUTIL D'AGENT EN ENTIER (B10, livraison 7g-2, ce que rend `GET .../tools` pour chaque outil) : son identité, sa cible
 * sous les noms de la saisie (`null` : illisible, le modèle ne voit pas l'outil), son état, ses mots, ses gestes, ce qu'un
 * connecteur API fait de la réponse, et ce que le modèle en voit (`outilExpose` ; `null`, il n'en voit rien). Clés en
 * français, comme le reste de `get_agent`. ⚠️ LE VOLUME (mesuré, `b10g2-outils/taille-b10g2.mts` du scratchpad de la
 * livraison) : rendue pour chaque outil, cette vue faisait 51 000 jetons pour un agent chargé mais plausible (34 outils aux
 * mots longs), au-delà de ce qu'un client MCP accepte d'une réponse. `get_agent` la rend donc pour UN outil (`tool_id`), et
 * ses résumés (`resumeOutil`) pour la liste. Ni l'annonce d'un outil MCP, ni ses paramètres stockés, ni la requête d'un
 * connecteur : l'écran ne les montre pas non plus.
 */
export function vueOutilAgent(o: OutilComplet, expose: OutilExpose | null): Record<string, unknown> {
  const cible = exigeUneCible(handlerMaison(o)) ? lireCibleOutilAgent(o.binding) : undefined;
  return {
    ...identite(o),
    ...(cible === undefined ? {} : { cible: cible === null ? null : vueCible(cible) }),
    ...etatOutil(o),
    description: o.description,
    ne_pas_utiliser: o.nePasUtiliser,
    gestes: o.gestes,
    ...(o.origin === 'http' ? { nature: o.nature, champs_lus: o.outputPaths } : {}),
    // Ce que l'administrateur a coché pour « Lire la fiche du contact » (2026-12-22) ; absent = tout.
    ...(o.origin === 'mba' && o.outputPaths.length > 0 ? { donnees_lues: o.outputPaths } : {}),
    vu_par_le_modele: expose === null ? null : { description: expose.description, ...parametresVus(expose.parameters, cible !== undefined) },
  };
}

/**
 * Les paramètres que le modèle voit, sans RÉPÉTER les valeurs de la cible (relecture de la 7g-3) : un enchaînement de
 * douze questions de cinquante valeurs les aurait rendues deux fois, dans `cible` et dans leurs énumérations (56 000
 * jetons au pire des bornes). Les paramètres d'un outil à cible qui portent une énumération sont nommés, leurs valeurs
 * sont celles de `cible`. Un outil sans cible (les règles d'arrêt de `terminer`) garde les siennes : elles ne sont nulle
 * part ailleurs.
 */
function parametresVus(schema: OutilExpose['parameters'], aUneCible: boolean): Record<string, unknown> {
  if (!aUneCible) return { parametres: schema };
  const enumeres = Object.entries(schema.properties).filter(([, p]) => Array.isArray(p.enum)).map(([nom]) => nom);
  const properties = Object.fromEntries(Object.entries(schema.properties).map(([nom, p]) => {
    const { enum: _valeurs, ...sansValeurs } = p;
    return [nom, sansValeurs];
  }));
  return { parametres: { ...schema, properties }, ...(enumeres.length > 0 ? { enumeres_par_la_cible: enumeres } : {}) };
}

/**
 * 🔴 UN SCÉNARIO QUE CLAUDE PUBLIE N'A ÉTÉ VU PAR PERSONNE (relecture de la 7g-3, décision du 2026-12-01) : les outils d'agent
 * qui le visent (un de ses blocs, son lancement, une étape d'un enchaînement) et qui agissaient seuls perdent leur
 * autonomie, comme quand Claude recible un outil : elle avait été donnée pour le scénario d'avant. Ce que le résultat de
 * `update_scenario` en dit ; rien quand aucun ne la perd. ⚠️ Juste APRÈS la publication, pas dans sa transaction (celle du
 * magasin des scénarios) : un appel de l'agent tombé entre les deux instructions agirait encore seul.
 */
export async function autonomieApresPublication(
  bibliotheque: { retirerAutonomieVisant(tenantId: string, scenarioId: string): Promise<readonly AutonomieTombee[]> },
  tenantId: string, scenarioId: string,
): Promise<Record<string, unknown>> {
  const tombees = await bibliotheque.retirerAutonomieVisant(tenantId, scenarioId);
  if (tombees.length === 0) return {};
  const lesquels = tombees.map((t) => `${t.outil} chez ${t.label ?? t.agentId}`).join(', ');
  return {
    autonomie_retiree: tombees.map((t) => ({ agent_id: t.agentId, label: t.label, outil: t.outil })),
    a_savoir: `Personne n’a vu cette version : l’autonomie des outils d’agent qui visent le scénario est retirée (${lesquels}). `
      + 'Tant qu’elle n’est pas recochée dans la console (onglet Outils de l’agent), chaque appel de ces outils est refusé.',
  };
}

/**
 * Les blocs que vise une cible lue (`cibleOuRefus`, sous les noms de la route et sans son `handler`) : celui d'un envoi de
 * bloc, le seul qui porte `code` à sa racine, et ceux des étapes « bloc » d'un enchaînement. `update_agent_tool` et
 * `add_agent_tool` les cherchent dans la version publiée de leur scénario.
 */
export function blocsDeLaCible(cible: Record<string, unknown>): Array<{ scenario: string; code: string }> {
  const bloc = (o: unknown): Array<{ scenario: string; code: string }> =>
    (estObjet(o) && typeof o.workflowId === 'string' && typeof o.code === 'string' ? [{ scenario: o.workflowId, code: o.code }] : []);
  const etapes = Array.isArray(cible.etapes) ? cible.etapes.flatMap((e) => (estObjet(e) && e.type === 'bloc' ? bloc(e) : [])) : [];
  return [...bloc(cible), ...etapes];
}
