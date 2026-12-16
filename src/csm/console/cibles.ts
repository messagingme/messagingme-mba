import {
  CHEMIN_CSM, cleDOutilDAgent, estCleSure, estIdCsm, OBJETS_CSM, TESTID_CSM, TESTID_DES_REPERES, type CibleConsole,
  type OngletAgentCsm,
} from '../../../web/lib/partage/cibles-console';

/**
 * 🔴 CHAQUE ACTION DU CSM MONTRÉE LÀ OÙ ELLE SE FAIT (lot 4 du CSM virtuel, livraison 4.4 c). La règle, de Julien à
 * l'essai 369 : « quand l'agent fait quelque chose, il doit ouvrir l'écran où ça se fait et highlighter le plus
 * possible ». Pour chaque outil d'écriture du CSM de la console : l'écran à ouvrir, et l'élément à y entourer, lus dans
 * les arguments de l'appel ou dans son résultat ; l'objet lui-même d'abord, sinon sa section, sinon la page seule.
 *
 * `tests/csm-cibles.test.ts` exige, pour chaque outil d'écriture du CSM de la console (`outilsDesTextesConsole`), une cible
 * ici ou une exclusion motivée dans `ECRITURES_SANS_CIBLE` ; et que chaque `data-testid` visé soit porté par la console.
 * Un identifiant qui n'a pas la forme attendue n'est jamais visé : la page seule s'ouvre.
 */

/** Ce qu'une écriture montre, lu dans ses arguments et dans son résultat (`valeur`, le JSON que l'outil a rendu). */
export type LecteurDeCible = (args: Record<string, unknown>, valeur: unknown) => CibleConsole;

/** Une valeur au bout d'un chemin de clés, sans rien supposer de la forme du résultat. */
function lu(v: unknown, ...chemin: readonly string[]): unknown {
  let x = v;
  for (const cle of chemin) {
    if (typeof x !== 'object' || x === null || !Object.hasOwn(x, cle)) return undefined;
    x = (x as Record<string, unknown>)[cle];
  }
  return x;
}

/** Le premier uuid trouvé parmi ces valeurs, ou `null`. */
const uuid = (...v: unknown[]): string | null => v.find(estIdCsm) ?? null;
/** La première clé sûre (code, nom, identifiant Meta) parmi ces valeurs, ou `null`. */
const cle = (...v: unknown[]): string | null => v.find(estCleSure) ?? null;

/** La page seule, quand rien de plus précis ne s'y désigne (un identifiant illisible). */
const page = (chemin: string): CibleConsole => ({ chemin, testid: null });

/** Une liste, la ligne de l'objet entourée si son identifiant se lit, la liste seule sinon. */
const ligne = (chemin: string, testid: (id: string) => string, id: string | null): CibleConsole =>
  (id === null ? page(chemin) : { chemin, testid: testid(id) });

/**
 * L'onglet de la fiche qu'un `update_agent` touche, dans l'ordre des onglets : la page n'en montre qu'un, le premier
 * qu'il a changé. Le nom interne, le nom, le ton, la personnalité et la mention d'IA vivent dans « Identité et ton » ;
 * les règles d'arrêt et de passage de main, dans « Outils » (la règle de passage est la description de l'outil
 * « Passer la main ») ; le modèle, dans « Modèle ».
 */
function ongletDeLaFiche(args: Record<string, unknown>): OngletAgentCsm {
  const touche = (...cles: string[]): boolean => cles.some((c) => args[c] !== undefined);
  if (touche('label', 'nom', 'ton', 'personnalite', 'mention_ia_langue')) return 'identite';
  if (touche('objectif')) return 'objectif';
  if (touche('sorties', 'reglesTransfert')) return 'outils';
  if (touche('modele')) return 'modele';
  return 'identite';
}

/** Un onglet de la fiche de l'agent de l'appel (`agent_id`), son contenu entouré ; sans agent lisible, la liste. */
const ongletDeLAgent = (onglet: OngletAgentCsm | ((args: Record<string, unknown>) => OngletAgentCsm)): LecteurDeCible => (args) => {
  const a = uuid(args.agent_id);
  if (a === null) return page(CHEMIN_CSM.agents);
  const o = typeof onglet === 'function' ? onglet(args) : onglet;
  return { chemin: CHEMIN_CSM.agent(a, o), testid: TESTID_CSM.agentContenu(a, o) };
};

/**
 * UN outil d'un agent, sa ligne dans l'onglet Outils (essai 371, Julien : la flèche visait « le highlight de l'agent IA »,
 * l'onglet entier) ; sans identifiant d'outil lisible, l'onglet. `outilId` : celui que l'écriture a posé, ou réglé.
 */
const outilDeLAgent = (lireOutil: (args: Record<string, unknown>, valeur: unknown) => string | null): LecteurDeCible => (args, valeur) => {
  const a = uuid(args.agent_id);
  if (a === null) return page(CHEMIN_CSM.agents);
  const o = lireOutil(args, valeur);
  return { chemin: CHEMIN_CSM.agent(a, 'outils'), testid: o === null ? TESTID_CSM.agentContenu(a, 'outils') : TESTID_CSM.outilLigne(o) };
};
/** L'outil qu'une écriture vient de poser : son identifiant dans le résultat (`outil.id`). */
const outilPose = outilDeLAgent((_args, v) => uuid(lu(v, 'outil', 'id')));

/** Le système d'un connecteur, déplié (`?source=`, sa clé et ses appels à l'écran) et son cadre entouré. */
const systeme = (id: string | null): CibleConsole =>
  (id === null ? page(CHEMIN_CSM.connecteurs) : { chemin: CHEMIN_CSM.connecteur(id), testid: TESTID_CSM.connecteurSysteme(id) });

export const CIBLES_DES_ECRITURES: Readonly<Record<string, LecteurDeCible>> = {
  // L'agent IA : créé, sa ligne dans la liste des agents (Julien : « dans la liste des agents il doit highlighter
  // l'agent ») ; réglé, l'onglet de sa fiche où le réglage se fait.
  create_agent: (_args, v) => ligne(CHEMIN_CSM.agents, TESTID_CSM.agentLigne, uuid(lu(v, 'agent', 'id'))),
  update_agent: ongletDeLAgent(ongletDeLaFiche),
  activate_agent: (args) => {
    const a = uuid(args.agent_id);
    return a === null ? page(CHEMIN_CSM.agents) : { chemin: CHEMIN_CSM.agent(a), testid: TESTID_CSM.agentActivation(a) };
  },
  // Ce que l'agent promet de l'équipe se règle dans l'onglet Outils (le réglage de « Passer la main »).
  set_transfer_mode: ongletDeLAgent('outils'),
  set_agent_tools: ongletDeLAgent('outils'),
  // Un outil posé ou réglé : SA ligne, plus l'onglet entier (essai 371).
  add_agent_tool: outilPose,
  update_agent_tool: outilDeLAgent((args) => uuid(args.tool_id)),
  attach_connector_call: outilPose,
  add_knowledge: ongletDeLAgent('connaissance'),
  import_site: ongletDeLAgent('connaissance'),
  import_document_text: ongletDeLAgent('connaissance'),

  // Le scénario : sa ligne dans la liste, créé comme réglé. 🔴 Jamais son canevas ouvert d'office (relecture de la 4.4 c) :
  // l'enregistrement automatique du builder renvoie le graphe entier sans version, et une retouche de la personne entre
  // deux écritures du CSM écraserait la suivante en silence.
  create_scenario: (_args, v) => ligne(CHEMIN_CSM.scenarios, TESTID_CSM.scenarioLigne, uuid(lu(v, 'id'))),
  update_scenario: (args, v) => ligne(CHEMIN_CSM.scenarios, TESTID_CSM.scenarioLigne, uuid(lu(v, 'id'), lu(args, 'scenario', 'id'))),
  // La page du oui et son bouton (les autres boutons du oui passent par la règle commune, `cibleDeLEcriture`).
  propose_go_live: (_args, v) => {
    const m = uuid(lu(v, 'id'), lu(v, 'go_live_id'));
    return m === null ? page(CHEMIN_CSM.scenarios) : { chemin: CHEMIN_CSM.miseEnLigne(m), testid: TESTID_DES_REPERES.boutonDuOui };
  },

  // L'Accueil : qui répond (réglé tout de suite pour l'équipe et l'application), le numéro, l'agent de Meta.
  set_default_responder: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_DES_REPERES.quiRepond }),
  request_number_code: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_DES_REPERES.activerNumero }),
  activate_number: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.carteNumero }),
  set_meta_agent_active: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.carteAgentMeta }),

  // Les connecteurs API : le cadre du système, qui porte ses appels.
  create_connector_system: (_args, v) => systeme(uuid(lu(v, 'systeme', 'id'))),
  update_connector_system: (args, v) => systeme(uuid(args.system_id, lu(v, 'systeme', 'id'))),
  create_connector_call: (args, v) => systeme(uuid(args.system_id, lu(v, 'appel', 'sourceId'), lu(v, 'appel', 'source_id'))),

  // Les contacts : la ligne du contact créé ; la liste, après un import.
  create_contact: (_args, v) => ligne(CHEMIN_CSM.contacts, TESTID_CSM.contactLigne, uuid(lu(v, 'contact_id'))),
  import_contacts: () => ({ chemin: CHEMIN_CSM.contacts, testid: TESTID_CSM.contactsListe }),

  create_incoming_webhook: (_args, v) => ligne(CHEMIN_CSM.webhooks, TESTID_CSM.webhookLigne, uuid(lu(v, 'webhook_id'), lu(v, 'webhook', 'id'))),
  update_incoming_webhook: (args, v) => ligne(CHEMIN_CSM.webhooks, TESTID_CSM.webhookLigne, uuid(args.webhook_id, lu(v, 'webhook', 'id'))),
  create_whatsapp_form: (_args, v) => ligne(CHEMIN_CSM.formulaires, TESTID_CSM.formulaireCarte, cle(lu(v, 'formulaire', 'id'))),
  publish_whatsapp_form: (args) => ligne(CHEMIN_CSM.formulaires, TESTID_CSM.formulaireCarte, cle(args.form_id)),
  create_automation: (_args, v) => ligne(CHEMIN_CSM.automations, TESTID_CSM.automationLigne, uuid(lu(v, 'automation', 'id'))),
  update_automation: (args, v) => ligne(CHEMIN_CSM.automations, TESTID_CSM.automationLigne, uuid(args.automation_id, lu(v, 'automation', 'id'))),
  create_widget: (_args, v) => ligne(CHEMIN_CSM.widgets, TESTID_CSM.widgetCarte, cle(lu(v, 'widget', 'code'))),
  // L'outil prend `template: { name, language }` ; son résultat les porte au premier niveau (relecture de la 4.4 c).
  create_template: (args, v) => {
    const nom = cle(lu(v, 'name'), lu(args, 'template', 'name'));
    const langue = cle(lu(v, 'language'), lu(args, 'template', 'language'));
    return nom === null || langue === null ? page(CHEMIN_CSM.modeles) : { chemin: CHEMIN_CSM.modeles, testid: TESTID_CSM.modeleLigne(nom, langue) };
  },
  create_field: (_args, v) => ligne(CHEMIN_CSM.champs, TESTID_CSM.champLigne, cle(lu(v, 'key'))),
  set_business_hours: () => ({ chemin: CHEMIN_CSM.parametres, testid: TESTID_CSM.horaires }),

  // La conversation : son en-tête, qui dit qui la tient ; le fil où le modèle part, quand l'outil le dit.
  control_conversation: (args) => {
    const c = uuid(args.conversation_id);
    return c === null ? page(CHEMIN_CSM.inbox) : { chemin: CHEMIN_CSM.conversation(c), testid: TESTID_CSM.conversationEntete(c) };
  },
  send_template_to_contact: (_args, v) => {
    const c = uuid(lu(v, 'conversation_id'));
    return c === null ? page(CHEMIN_CSM.inbox) : { chemin: CHEMIN_CSM.conversation(c), testid: TESTID_CSM.conversationEntete(c) };
  },
  // Le passage au Pro se paie chez Stripe, par le lien rendu : l'Offre montre où il se fait.
  subscribe_pro: () => ({ chemin: CHEMIN_CSM.offre, testid: TESTID_CSM.passerAuPro }),
};

/** Les écritures qui n'ouvrent rien, chacune avec sa raison (le test l'exige). */
export const ECRITURES_SANS_CIBLE: Readonly<Record<string, string>> = {
  contact_support: 'une demande au Support part par e-mail : aucun écran de la console ne la montre (la page Support est un formulaire d’envoi, sans liste)',
  // Des essais, qui ne changent rien de visible (relecture de la 4.4 c) : les montrer ferait tourner l'écran et attendre
  // trois secondes à chaque appel. Le branchement du numéro n'est plus dans la main du CSM de la console (4.5) : la page le
  // mène, il l'accompagne.
  test_agent: 'un essai au bac à sable : ses conversations n’entrent pas dans l’onglet Tester de la console, il n’y aurait rien à entourer',
  test_connector_system: 'un essai du système du client : rien ne change dans la console, et le résultat se lit dans le panneau',
  test_connector_call: 'un essai d’un appel : rien ne change dans la console, et l’outil ne rend pas le système de l’appel',
  set_message_budget: 'le budget mensuel des messages n’a pas encore d’écran dans la console (lot 5 du budget) : il se lit dans le panneau, par get_message_budget',
};

/**
 * Une écriture que la console sait montrer : elle a son écran (`CIBLES_DES_ECRITURES`) ou une exclusion motivée
 * (`ECRITURES_SANS_CIBLE`). Les autres ne passent pas par la main du CSM de la console : il les fait faire, en montrant
 * l'écran où elles se font (parité des deux CSM, décision 2 de la spec : jamais une écriture sans son écran).
 */
export function aSonEcran(nom: string): boolean {
  return Object.hasOwn(CIBLES_DES_ECRITURES, nom) || Object.hasOwn(ECRITURES_SANS_CIBLE, nom);
}

/**
 * L'écran à ouvrir et l'élément à entourer après cette écriture réussie, ou `null` (un outil sans cible). 🔴 Une écriture
 * qui a préparé un bouton du oui (`go_live`, l'allumage d'une automation, un robot qui répondrait, une publication…)
 * montre d'abord CE bouton, sur sa page : c'est le geste qui reste à la personne, et rien n'a changé ailleurs avant lui.
 */
export function cibleDeLEcriture(outil: string, args: Record<string, unknown>, valeur: unknown): CibleConsole | null {
  const lecteur = Object.hasOwn(CIBLES_DES_ECRITURES, outil) ? CIBLES_DES_ECRITURES[outil] : undefined;
  if (lecteur === undefined) return null;
  const oui = uuid(lu(valeur, 'go_live', 'go_live_id'));
  if (oui !== null) return { chemin: CHEMIN_CSM.miseEnLigne(oui), testid: TESTID_DES_REPERES.boutonDuOui };
  return lecteur(args, valeur);
}

/**
 * La phrase du refus d'essayer, depuis Claude, un appel qui écrit (`essayerAppel`, `lectureSeule`) : la lecture du geste
 * de `test_connector_call` la reconnaît. Un contrat entre ces deux textes, d'où une seule constante, ici : ce module ne
 * tire que des modules partagés, et le refus l'importe.
 */
export const ESSAI_DANS_LA_CONSOLE = 's’essaie dans la console';

/**
 * 🔴 LE GESTE QU'UNE ÉCRITURE LAISSE À LA PERSONNE, AVEC LE LIEN EXACT À LUI ÉCRIRE (4.4 f, Julien : « la grande
 * difficulté, c'est d'être fin [...] particulièrement si tu demandes au client de faire des trucs »). La consigne demandait
 * déjà de lier chaque geste ; l'outil le dit au moment où le geste naît, identifiants compris, au lieu de compter sur le
 * modèle pour les recopier. `refus` : le texte d'un outil qui a échoué, `null` sinon. `tests/csm-cibles.test.ts` exige
 * que chaque lien écrit ici se résolve en une zone que la console porte.
 */
export type LecteurDeGeste = (args: Record<string, unknown>, valeur: unknown, refus: string | null) => string | null;

/** La clé d'un système qui n'en a pas : son champ, puis son bouton. */
function gesteDeLaCle(id: string | null, aColler: unknown): string | null {
  if (id === null || aColler !== true) return null;
  return `Geste qui reste à la personne : coller sa clé dans [le champ de la clé](objet:connecteur_cle:${id}), puis cliquer `
    + `[« Enregistrer la clé »](objet:connecteur_cle_enregistrer:${id}). Écrivez-lui ces deux liens tels quels, jamais `
    + 'l’adresse de la page : ils ouvrent l’écran et entourent le champ, puis le bouton. Relisez ensuite la clé avant d’activer le système.';
}

/** L'essai d'un appel : son « Essayer », après ses valeurs d'essai ; un appel qui écrit ne s'essaie que par la personne. */
function gesteDEssai(id: string | null, methode: unknown): string | null {
  if (id === null) return null;
  const essayer = `[« Essayer »](objet:appel_essayer:${id})`;
  const debut = methode === 'GET'
    ? `Pour l’essayer, faites-le vous-même (test_connector_call), ou faites-lui cliquer ${essayer}`
    : `Un appel qui écrit chez le client ne s’essaie que dans la console, par la personne : faites-lui cliquer ${essayer}`;
  return `${debut}, après [ses valeurs d’essai](objet:appel_valeurs:${id}) s’il envoie des données. Son clic vous transmet `
    + 'le résultat de lui-même : ne lui demandez pas ce qu’elle voit.';
}

/**
 * Un outil posé INACTIF sur un agent : son bouton « Activer », sur sa ligne (essai 371, Julien : « il faudrait vraiment que
 * ça pointe vers le bouton « Activer » pour bien signifier au client que c'est à lui d'activer le truc »). Rien quand
 * l'outil est déjà actif, ou que l'agent ou l'outil ne se lit pas.
 */
function gesteDActivation(agentId: string | null, valeur: unknown): string | null {
  const outilId = uuid(lu(valeur, 'outil', 'id'));
  if (agentId === null || outilId === null || lu(valeur, 'outil', 'actif') === true) return null;
  return 'Geste qui reste à la personne, si c’est elle qui active l’outil : cliquer '
    + `[« Activer »](objet:agent_outil_activer:${cleDOutilDAgent(agentId, outilId)}) sur sa ligne. Écrivez-lui ce lien tel `
    + 'quel dès que vous lui dites que l’activation lui revient : il ouvre l’onglet Outils de l’agent et entoure LE bouton.';
}

export const GESTES_DES_ECRITURES: Readonly<Record<string, LecteurDeGeste>> = {
  add_agent_tool: (args, v, refus) => (refus !== null ? null : gesteDActivation(uuid(args.agent_id), v)),
  attach_connector_call: (args, v, refus) => (refus !== null ? null : gesteDActivation(uuid(args.agent_id), v)),
  create_connector_system: (_args, v, refus) => (refus !== null ? null : gesteDeLaCle(uuid(lu(v, 'systeme', 'id')), lu(v, 'cle', 'a_coller'))),
  update_connector_system: (args, v, refus) => (refus !== null ? null
    : gesteDeLaCle(uuid(args.system_id, lu(v, 'systeme', 'id')), lu(v, 'cle', 'a_coller'))),
  create_connector_call: (_args, v, refus) => (refus !== null ? null : gesteDEssai(uuid(lu(v, 'appel', 'id')), lu(v, 'appel', 'methode'))),
  // Refusé parce que l'appel écrit (`lectureSeule`) : c'est la personne qui l'essaie, dans la console.
  test_connector_call: (args, _v, refus) => (refus !== null && refus.includes(ESSAI_DANS_LA_CONSOLE) ? gesteDEssai(uuid(args.call_id), 'POST') : null),
};

/** Le geste que cette écriture laisse à la personne, en une phrase et ses liens, ou `null`. */
export function gesteDeLEcriture(outil: string, args: Record<string, unknown>, valeur: unknown, refus: string | null): string | null {
  const lecteur = Object.hasOwn(GESTES_DES_ECRITURES, outil) ? GESTES_DES_ECRITURES[outil] : undefined;
  return lecteur === undefined ? null : lecteur(args, valeur, refus);
}

/** Les types d'objets que le CSM lie dans son texte, tels que la consigne les lui présente. */
export function objetsPourLaConsigne(): string {
  return Object.entries(OBJETS_CSM).map(([type, o]) => `${type} (${o.quoi})`).join(', ');
}
