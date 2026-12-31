import type { SchemaEntree } from './outils';
import { OUTILS_DE_VENTE } from './vente';

/**
 * CE QUE CHATGPT ET CODEX NE VOIENT PAS, OU LISENT AUTREMENT (premier scan du portail d'OpenAI, 2026-12-27).
 *
 * L'annuaire d'OpenAI scanne chaque outil de `tools/list` contre SES lignes directrices, plus étroites que celles du
 * répertoire de Claude. Ce fichier ne vaut que pour un client d'OpenAI (`ContexteMcp.sansVente`, `estClientOpenai`) :
 * Claude, une clé d'API, la console, les agences et leurs marchands gardent le catalogue et les textes de `OUTILS`. Ce qui
 * est retiré ici se fait dans la console. Le catalogue sans vente (§ 5.1) reste dans `vente.ts`, que les agences partagent.
 */

/**
 * § 4.2 b : un plugin ne demande ni clé d'API, ni secret, ni code de vérification. Ces outils les reçoivent dans la
 * conversation ; `request_number_code` ne sert qu'à obtenir le code d'`activate_number`.
 */
export const OUTILS_A_SECRET: ReadonlySet<string> = new Set([
  'connect_shopify', 'connect_klaviyo', 'connect_channel', 'connect_rcs_channel', 'request_number_code', 'activate_number',
]);

/**
 * § 6.2 b : pas d'exécuteur générique, ni de découverte d'opérations qui ne seraient pas chacune un outil relu. Un appel de
 * connecteur est une requête HTTP libre qu'on enregistre puis qu'on joue ; la bibliothèque liste des outils à brancher.
 */
export const OUTILS_EXECUTEURS: ReadonlySet<string> = new Set([
  'list_connector_calls', 'create_connector_call', 'update_connector_call', 'delete_connector_call', 'test_connector_call',
  'attach_connector_call', 'list_agent_tool_library',
]);

/** Tout ce qu'un client d'OpenAI ne voit pas. `get_credit` ne parle que d'achats, de recharges et de prix (§ 5.1). */
export const OUTILS_HORS_OPENAI: ReadonlySet<string> = new Set([
  ...OUTILS_DE_VENTE, 'get_credit', ...OUTILS_A_SECRET, ...OUTILS_EXECUTEURS,
]);

/**
 * § 6.3 : les indices que le scan juge inexacts pour ce que fait l'outil. Un scénario publié et un modèle envoyé écrivent à
 * des personnes, la bulle s'affiche sur un site public ; `get_shopify_state` peut lancer une lecture du catalogue de la
 * boutique (« starting stateful jobs » n'est pas une lecture chez OpenAI), sans rien détruire.
 */
export const INDICES_OPENAI: Readonly<Record<string, { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint?: boolean }>> = {
  update_widget: { openWorldHint: true },
  send_template_to_contact: { openWorldHint: true },
  create_scenario: { openWorldHint: true },
  update_scenario: { openWorldHint: true },
  get_shopify_state: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
};

/** Les arguments retirés du schéma : ils ne servent qu'avec un outil masqué. */
export const ARGUMENTS_HORS_OPENAI: Readonly<Record<string, readonly string[]>> = {
  update_agent_tool: ['attached', 'nature', 'output_paths'],
};

/** Les descriptions réécrites en entier : celles que le scan lit comme un exécuteur d'outils, alors qu'elles n'en lancent aucun. */
export const DESCRIPTIONS_OPENAI: Readonly<Record<string, string>> = {
  get_agent:
    'Reads the settings of one WhatsApp assistant of the workspace (an AI agent that answers the business\'s customers): its '
    + 'label, its profile (fiche: the name it gives itself, objective, tone, personality, stop rules), its model and the models '
    + 'it can use, its profile version (fiche_version, to pass back to update_agent), the limits of a conversation (limites), '
    + 'what it can promise about team availability (transfer_mode), its number of knowledge entries, what is missing before '
    + 'its activation (manques), and the list of what the assistant is allowed to do while it answers (outils, actions, '
    + 'outils_connecteurs), each with its name, its settings and whether it is enabled. Reading only: this tool runs nothing. '
    + 'The assistant uses these settings itself when it answers a customer, or a mock one in a test_agent sandbox. tool_id '
    + 'returns one of these settings in full.',
  test_agent:
    'Tries one WhatsApp assistant of the workspace in a sandbox, as the console does: a mock customer conversation (messages, '
    + 'the last one written as the customer) is answered by the assistant with its own settings and knowledge, and the answer '
    + 'is returned with what the assistant did to produce it. No customer is reached, and no contact or conversation is '
    + 'changed: what would have an effect is simulated. One exception reaches outside: an API connector that the business set '
    + 'up for this assistant to look information up does query the business\'s own system. The caller writes the mock messages '
    + 'and nothing else: which settings the assistant uses to answer is its own decision. The try is kept in the assistant\'s '
    + 'test history (list_agent_tests), uses the workspace\'s AI balance (cout_eur), and is refused once it is used up. '
    + 'Counts toward the workspace\'s heavy operations, capped per minute.',
  update_agent_tool:
    'Changes one setting of what a WhatsApp assistant of the workspace is allowed to do while it answers its customers, as the '
    + 'Tools tab of the console does. enabled true lets the assistant use it, under the signed-in person\'s name, false '
    + 'withdraws it without deleting anything (get_agent gives the ids); autonomous false makes the assistant stop doing an '
    + 'irreversible action on its own. It also changes its wording (name, title, description, ne_pas_utiliser), what the '
    + 'platform does at each use (gestes) and its target (cible, REPLACED whole). The wording of an API connector or of an MCP '
    + 'tool is shared by every assistant that uses it. Only the fields provided change. Changing what an irreversible action '
    + 'does also withdraws, from every assistant that has it, the autonomy it had been given in the console. This saves '
    + 'settings; it runs nothing.',
};

/**
 * Les phrases réécrites, dans toute description et tout schéma visibles : celles qui nomment un outil masqué, une offre ou un
 * lien vers elle. 🔴 `tests/mcp-openai.test.ts` exige que chaque phrase d'origine existe encore, et qu'aucun outil visible n'en
 * nomme un masqué : une description retouchée ailleurs rend ce fichier rouge au lieu de repartir au scan avec un achat dedans.
 */
export const PHRASES_OPENAI: ReadonlyArray<readonly [string, string]> = [
  ['and starts with the Solo plan (refusal plan_feature_unavailable).', 'and depends on the workspace plan.'],
  ['From the Solo plan, message.received also carries', 'Depending on the workspace plan, message.received also carries'],
  // § 5.1 : ni achat, ni recharge, ni montée en gamme.
  ['credit (the AI credit is used up: recharge it, buy_credit)', 'credit (the AI balance is used up)'],
  ['credit_insuffisant (the credit is positive but below what opens the workspace key: recharging solves it)', 'credit_insuffisant (the AI balance is too low)'],
  ['credit_epuise (an AI agent no longer answers: buy_credit)', 'credit_epuise (an AI agent no longer answers: its balance is used up)'],
  ['and a campaign stopped for lack of credit waits for a top-up: buy_credit with a WhatsApp offer)', 'and a campaign can be stopped for that reason)'],
  [' until Messaging Me raises it; nothing to buy)', ' until Messaging Me raises it)'],
  ['it takes at least the equivalent of $1 of credit (less than one euro), otherwise the creation is refused and buy_credit opens a top-up (get_credit gives the balance).', 'the creation is refused when the AI balance is too low.'],
  ['(plan_limit, with the seat that would lift it: change_plan_quantity)', '(plan_limit)'],
  ['the paid change prepared by subscribe_pro (from Pro to Solo), change_plan_quantity, set_pro_cancellation or start_pro_now, ', ''],
  ['(get_plan: contactsEnTrop, the contacts above the limit)', '(more contacts than the workspace can hold)'],
  ['an older period is refused with the link to the Pro plan', 'an older period is then refused'],
  ['With the plan\'s statistics (Pro, Business, Enterprise), in addition:', 'When the workspace has the full statistics, in addition:'],
  ['Without statistics (Free): the essentials only', 'Otherwise: the essentials only'],
  ['; a resultat paiement_a_regler, or a refusal with url, gives the Stripe page the administrator pays on.', '.'],
  ['and is refused otherwise (with the plan link)', 'and is refused otherwise'],
  ['The plan limits the number of widgets (Free 1, Pro 5, Business unlimited, Enterprise unlimited): beyond it, the call is refused with the plan link, and the existing widgets keep working.', 'The workspace may have a maximum number of widgets: beyond it, the call is refused, and the existing widgets keep working.'],
  ['outside the plan, they are refused with the plan link, and nothing is written.', 'outside the plan, they are refused, and nothing is written.'],
  ['(closed list, prices in get_agent)', '(closed list)'],
  ['among those get_agent offers with their price.', 'among those get_agent offers.'],
  ['pushed to HubSpot; Business and Enterprise plans)', 'pushed to HubSpot)'],
  ['from the contact card; Pro plan and above)', 'from the contact card)'],
  ['sends a template or starts a scenario; Business and Enterprise)', 'sends a template or starts a scenario)'],
  ['automations of the workspace; Business and Enterprise)', 'automations of the workspace)'],
  ['as a campaign audience; Business and Enterprise)', 'as a campaign audience)'],
  ['Turning one on needs the plan that opens it (refused with the plan link), turning off', 'Turning one on is refused when the workspace does not include it, turning off'],
  ['applies to the whole list (refused with the plan link)', 'applies to the whole list (refused beyond it)'],
  // § 3.5 : le site que la personne donne, pas une aspiration de sites.
  ['Reads a site FROM THE SERVER and returns what import_site would make of it', 'Reads the public website the user gives, their own as a rule, and returns what import_site would make of it'],
  // § 4.2 b : la clé ou le code se donne dans la console, jamais ici.
  ['activer_numero (get_account_status, request_number_code, activate_number)', 'activer_numero (get_account_status)'],
  ['request_number_code has Meta send the code to the number, then activate_number with the code the person gives (the console Home does the same, "Activate the number")', 'and the person activates it on the console Home ("Activate the number")'],
  ['one that Meta has not activated yet (request_number_code, then activate_number)', 'one that Meta has not activated yet (the person activates it on the console Home)'],
  ['Needs Klaviyo connected (connect_klaviyo).', 'Needs Klaviyo connected, in the console.'],
  ['connect_shopify reconnects it.', 'The store is connected again in the console.'],
  ['connect_klaviyo connects it again (the segments are read again).', 'Klaviyo is connected again in the console (the segments are read again).'],
  ['The channel is connected with connect_rcs_channel, on the Enterprise plan.', 'The channel is connected in the console.'],
  ['connect_rcs_channel connects it again.', 'The channel is connected again in the console.'],
  ['Posting again needs connect_channel.', 'Posting again needs the channel to be connected again in the console.'],
  // La skill `shopify` ne part pas chez OpenAI (elle fait passer une clé par la conversation).
  ['the store app lacks the read_products scope, which the shopify skill adds)', 'the store app lacks the read_products scope)'],
  ['a paid plan, or the scope, which the shopify skill adds)', 'the read_all_orders scope on the store app, or the plan of the workspace)'],
  ['on a paid plan (Pro and above) when the store app has the read_all_orders scope', 'when the store app has the read_all_orders scope and the workspace includes it'],
  ['(an app created before 2026-11-24 must add it: the shopify skill does)', '(an app created before 2026-11-24 must add it)'],
  // Les instructions du serveur.
  ['stays listed and refuses with the plan link, which explains the refusal.', 'stays listed and explains its refusal.'],
  // § 6.2 b : les appels d'API se préparent dans la console.
  ['; a connector call by attach_connector_call.', '; an API connector is given in the console.'],
  [', a connector call by attach_connector_call.', ', an API connector in the console.'],
  ['The tool id (get_agent, list_agent_tool_library).', 'The id of the setting, as get_agent gives it.'],
  ['declared in the API connectors (list_connector_calls, its id)', 'saved in the API connectors of the console (its id)'],
  ['(calls an API request of the workspace, list_connector_calls; its risk follows the request method)', '(calls an API request saved in the console; its risk follows the request method)'],
  ['The API request (list_connector_calls).', 'The id of an API request saved in the console.'],
];

/**
 * Les phrases des RÉPONSES (un état, une consigne, un refus) qui demanderaient une clé, un code ou un achat à travers un outil
 * masqué. Des phrases entières, jamais un nom d'outil seul : une réponse porte aussi les données de l'espace (un journal qui
 * cite `connect_shopify`, le message d'un client), qu'on ne réécrit pas.
 */
export const REPONSES_OPENAI: ReadonlyArray<readonly [string, string]> = [
  ['connect_klaviyo with the merchant\'s private key, once they confirmed the consent of their profiles', 'the person connects Klaviyo in the Messaging Me console'],
  ['connect_klaviyo with a new private key (Segments and Profiles read access)', 'the person gives a new Klaviyo key in the Messaging Me console'],
  ['run the shopify skill of the Messaging Me plugin, then connect_shopify', 'the person connects the store in the Messaging Me console'],
  ['add the read_all_orders scope to the store app (the shopify skill does), then the catch-up reads 24 months', 'add the read_all_orders scope to the store app, then the catch-up reads 24 months'],
  ['puis termine la vérification avec elle : request_number_code (Meta envoie un code au numéro, par appel ou par SMS), puis activate_number avec le code qu’elle te donne. Elle peut aussi la terminer dans l’Accueil de la console', 'et qu’elle la termine dans l’Accueil de la console'],
  ['il reste à finir sa vérification : request_number_code puis activate_number, ou l’Accueil de la console', 'il reste à finir sa vérification, dans l’Accueil de la console'],
  ['Si le solde de cette ligne de crédit est à zéro (get_credit le dit, dans credit_whatsapp ; jamais en Entreprise, où elle est illimitée), propose-lui de la recharger (buy_credit avec credit « whatsapp ») avant ses premiers modèles.', 'Le solde de cette ligne se suit dans la console.'],
  ['la recharge de la ligne de crédit vient ensuite (get_credit le montrera), elle n’est pas possible avant.', 'la suite se fait dans la console.'],
  ['solde épuisé : rechargez le compte pour essayer votre agent', 'solde épuisé : l’agent ne peut pas être essayé pour le moment'],
];

/** Une réponse telle que ChatGPT et Codex la reçoivent. */
export function reponseOpenai<T>(reponse: T): T {
  return reecrire(reponse, (s) => REPONSES_OPENAI.reduce((t, [avant, apres]) => t.replaceAll(avant, apres), s));
}

/** Chaque chaîne d'une valeur JSON, réécrite. Les clés et la forme ne changent pas. */
function reecrire<T>(v: T, f: (s: string) => string): T {
  if (typeof v === 'string') return f(v) as T;
  if (Array.isArray(v)) return v.map((x) => reecrire(x, f)) as T;
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reecrire(x, f)])) as T;
  return v;
}

const phrase = (s: string): string => PHRASES_OPENAI.reduce((t, [avant, apres]) => t.replaceAll(avant, apres), s);

/** Les instructions du serveur, telles que ChatGPT et Codex les lisent. */
export const instructionsOpenai = phrase;

/** La description et le schéma d'un outil tels que ChatGPT et Codex les lisent. */
export function varianteOpenai(nom: string, v: { description: string; entree: SchemaEntree }): { description: string; entree: SchemaEntree } {
  const hors = ARGUMENTS_HORS_OPENAI[nom] ?? [];
  const entree = hors.length === 0 ? v.entree : {
    ...v.entree, properties: Object.fromEntries(Object.entries(v.entree.properties ?? {}).filter(([k]) => !hors.includes(k))),
  };
  return { description: DESCRIPTIONS_OPENAI[nom] ?? phrase(v.description), entree: reecrire(entree, phrase) };
}
