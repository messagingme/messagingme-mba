import {
  CHEMIN_CSM, cleDEtiquette, cleDObjetASupprimer, cleDOutilDAgent, cleDeReglageReserve, cleDeSuppression, CONTACTS_COCHES_MAX, estCleSure, estIdCsm,
  GENRES_AGENT_META, OBJETS_CSM, TESTID_CSM, TESTID_DES_REPERES, type CibleConsole, type CreationDeLaPersonne, type FonctionHubspotCsm,
  type GenreAgentMeta, type GenreASupprimer, type GenreReserve, type OngletAgentCsm, type OngletAgentMeta, type TypeObjetCsm,
} from '../../../web/lib/partage/cibles-console';
import { SOCLE_FIELDS } from '../../../web/lib/partage/champs';

/**
 * 🔴 CHAQUE ACTION DU CSM MONTRÉE LÀ OÙ ELLE SE FAIT (lot 4 du CSM virtuel, livraison 4.4 c). La règle, de Julien à
 * l'essai 369 : « quand l'agent fait quelque chose, il doit ouvrir l'écran où ça se fait et highlighter le plus
 * possible ». Pour chaque outil d'écriture du CSM de la console : l'écran à ouvrir, et l'élément à y entourer, lus dans
 * les arguments de l'appel ou dans son résultat ; l'objet lui-même d'abord, sinon sa section, sinon la page seule.
 *
 * 🔴 L'UNIVERS EST LE CATALOGUE ENTIER (parité des deux CSM, cartographie des campagnes, décision 1) : chaque écriture
 * qu'`appeler_outil` permet (hors `jamaisDansLaConsole`) a sa cible ici, une exclusion motivée dans `ECRITURES_SANS_CIBLE`,
 * ou attend son lot dans `ECRITURES_A_CARTOGRAPHIER`, et une seule des trois (`tests/csm-cibles.test.ts`). Chaque
 * `data-testid` visé est porté par la console ; un identifiant qui n'a pas la forme attendue n'est jamais visé : la page
 * seule s'ouvre.
 */

/** Ce qu'une écriture montre, lu dans ses arguments et dans son résultat (`valeur`, le JSON que l'outil a rendu). */
export type LecteurDeCible = (args: Record<string, unknown>, valeur: unknown) => CibleConsole;

/** Une valeur au bout d'un chemin de clés, sans rien supposer de la forme du résultat (le pas la lit aussi, lot 6). */
export function lu(v: unknown, ...chemin: readonly string[]): unknown {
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

/** Chaque fonction de `set_hubspot_features`, et le nom de sa ligne à l'écran (lot 10). */
const FONCTIONS_HUBSPOT: ReadonlyArray<readonly [string, FonctionHubspotCsm]> = [
  ['analysis', 'analyse'], ['handover', 'passage'], ['unreachable', 'injoignable'], ['reply', 'reponse'], ['templates', 'modeles'],
  ['workflows', 'workflows'], ['automations', 'automations'], ['stop', 'stop'], ['lists', 'listes'], ['create_tasks', 'taches'],
];
/** Les deux automations de `set_woocommerce_automation`, sous le nom de leur ligne à l'écran (une clé héritée n'en est pas une). */
const AUTOMATIONS_WOO_DE_L_OUTIL: Readonly<Record<string, string | undefined>> = Object.assign(Object.create(null) as Record<string, string>, {
  order_paid: 'commande_payee', order_completed: 'commande_expediee',
});
/** Un uuid reçu en majuscules, que la base rend en minuscules : l'écran porte le second. */
const minuscules = (v: unknown): unknown => (typeof v === 'string' ? v.toLowerCase() : v);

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

/** Un scénario, sa ligne dans la liste (`?id=`, qui l'ouvre sur « Tous » si son dossier la cache) ; jamais son éditeur. */
const ligneDuScenario = (id: string | null): CibleConsole =>
  (id === null ? page(CHEMIN_CSM.scenarios) : { chemin: CHEMIN_CSM.scenario(id), testid: TESTID_CSM.scenarioLigne(id) });

/** Un tableau enregistré, ouvert dans Mes tableaux (`?tableau=`) et son cadre entouré ; la page seule sinon. */
const tableau = (id: string | null): CibleConsole =>
  (id === null ? page(CHEMIN_CSM.tableaux) : { chemin: CHEMIN_CSM.tableau(id), testid: TESTID_CSM.tableauOuvert(id) });

/** L'adresse d'un webhook sortant, son journal ouvert (`?adresse=`) et sa carte entourée ; la page seule sinon. */
const adresseSortante = (id: string | null): CibleConsole =>
  (id === null ? page(CHEMIN_CSM.adressesSortantes) : { chemin: CHEMIN_CSM.adresseSortante(id), testid: TESTID_CSM.adresseSortante(id) });

/** Une publicité, sa ligne (`?id=`, que la page relit : archivée, elle déplie les archivées). */
const publicite = (id: string | null): CibleConsole =>
  (id === null ? page(CHEMIN_CSM.publicites) : { chemin: CHEMIN_CSM.publicite(id), testid: TESTID_CSM.pubLigne(id) });

/** Une campagne, sa ligne dans la liste (`?id=`, que la page relit) ; archivée, celle des archivées. */
const campagne = (id: string | null, archivee = false): CibleConsole =>
  (id === null ? page(CHEMIN_CSM.campagnes) : { chemin: CHEMIN_CSM.campagne(id, archivee), testid: TESTID_CSM.campagneLigne(id) });

/** La clé d'une étiquette nommée par un texte non vide (`cleDEtiquette`), ou `null`. */
const etiquette = (...v: unknown[]): string | null => {
  const nom = v.find((x): x is string => typeof x === 'string' && x.trim() !== '');
  return nom === undefined ? null : cleDEtiquette(nom);
};
/** Une étiquette, sa ligne dans l'écran des étiquettes ; l'écran seul quand son nom ne se lit pas. */
const ligneDEtiquette = (cle: string | null): CibleConsole =>
  (cle === null ? page(CHEMIN_CSM.etiquettes) : { chemin: CHEMIN_CSM.etiquettes, testid: TESTID_CSM.etiquetteLigne(cle) });

/** Un segment enregistré, appliqué dans les filtres des contacts (`?segment=`) et son cadre entouré ; la liste sinon. */
const segment = (id: string | null): CibleConsole =>
  (id === null ? page(CHEMIN_CSM.contacts) : { chemin: CHEMIN_CSM.segment(id), testid: TESTID_CSM.segmentApplique(id) });

/**
 * Un modèle de message, sa ligne par son nom et sa langue. L'outil prend `template: { name, language }` ; son résultat les
 * porte au premier niveau (relecture de la 4.4 c). La création et la correction (`update_template`, lot 4 de la parité)
 * ont la même forme d'arguments et de résultat.
 */
const modele: LecteurDeCible = (args, v) => {
  const nom = cle(lu(v, 'name'), lu(args, 'template', 'name'));
  const langue = cle(lu(v, 'language'), lu(args, 'template', 'language'));
  return nom === null || langue === null ? page(CHEMIN_CSM.modeles) : { chemin: CHEMIN_CSM.modele(nom), testid: TESTID_CSM.modeleLigne(nom, langue) };
};

/** Le premier élément d'une liste d'étiquettes, s'il en est une. */
const premiere = (v: unknown): unknown => (Array.isArray(v) ? v[0] : undefined);

/** Les champs de base (prénom, nom, e-mail) : la fiche les montre avec le nom WhatsApp, au-dessus de ses champs créés. */
const CLES_DE_BASE: ReadonlySet<string> = new Set(SOCLE_FIELDS.map((f) => f.key));

/**
 * 🔴 LA FICHE D'UN CONTACT, OUVERTE PAR SON IDENTIFIANT (parité des deux CSM, lot 7) : la liste n'en montre qu'une page,
 * les plus récents d'abord, et une fiche ancienne n'y a pas de ligne. Sa section entourée : ses champs de base (`base`)
 * ou ses champs créés ; sans identifiant lisible, la liste.
 */
const fiche = (id: string | null, base: boolean): CibleConsole =>
  (id === null ? page(CHEMIN_CSM.contacts)
    : { chemin: CHEMIN_CSM.contact(id), testid: base ? TESTID_CSM.ficheBase(id) : TESTID_CSM.ficheChamps(id) });

/** La conversation d'une écriture de l'Inbox, son en-tête (son statut, à qui elle est) ; sans identifiant lisible, l'Inbox. */
const enteteDeConversation = (c: string | null): CibleConsole =>
  (c === null ? page(CHEMIN_CSM.inbox) : { chemin: CHEMIN_CSM.conversation(c), testid: TESTID_CSM.conversationEntete(c) });

/**
 * Le réglage de l'Inbox qu'un `update_inbox_settings` change, le premier dans l'ordre de l'écran : la prise du pot commun
 * et les règles des groupes, dans les Paramètres ; le délai de reprise, dans l'onglet Activation de l'agent de Meta, sa
 * section visée. En Pro, cet onglet ne montre pas le délai : l'écran s'ouvre et le cadre n'y trouve rien à entourer.
 * Aucun réglage lisible (l'outil refuse un appel qui ne change rien) : les Paramètres seuls.
 */
const REGLES_DES_GROUPES = [
  'agents_can_reassign', 'managers_outside_groups', 'agents_see', 'agents_see_unassigned', 'managers_see', 'managers_see_unassigned',
] as const;
function reglageDeLInbox(args: Record<string, unknown>): CibleConsole {
  if (args.agents_can_take !== undefined) return { chemin: CHEMIN_CSM.parametres, testid: TESTID_CSM.reglagePrise };
  if (REGLES_DES_GROUPES.some((c) => args[c] !== undefined)) return { chemin: CHEMIN_CSM.parametres, testid: TESTID_CSM.reglesAffectation };
  if (args.handback_seconds !== undefined) return { chemin: CHEMIN_CSM.activationAgentMeta, testid: TESTID_CSM.reprise };
  return page(CHEMIN_CSM.parametres);
}

/** Un onglet de l'agent de Meta, et ce qui y est entouré (parité des deux CSM, lot 9). */
const agentMeta = (onglet: OngletAgentMeta, testid: string): CibleConsole => ({ chemin: CHEMIN_CSM.agentMeta(onglet), testid });
/**
 * Un objet que l'agent de Meta garde en liste : sa ligne, par l'identifiant de Meta, sinon SA LISTE (un identifiant de Meta est
 * opaque, `cle` l'écarte s'il ne tient pas dans un sélecteur). Jamais une fiche ouverte.
 */
const deLAgentMeta = (onglet: OngletAgentMeta, testid: (id: string) => string, liste: string, id: string | null): CibleConsole =>
  agentMeta(onglet, id === null ? liste : testid(id));
/** Un outil de l'agent de Meta, par le nom que l'outil rend après l'écriture (`tool`, `null` s'il ne se relit pas). */
const outilDeLAgentMeta: LecteurDeCible = (_args, v) =>
  deLAgentMeta('outils', TESTID_CSM.mbaOutilLigne, TESTID_CSM.mbaOutils, cle(lu(v, 'tool', 'name')));

/**
 * Les champs des informations de l'agent de Meta : l'argument de l'outil, et la clé du champ à l'écran. Un seul changé, son
 * champ ; plusieurs, leur section (l'activité dès qu'elle est touchée, elle est la première à l'écran).
 */
const INFOS_ACTIVITE: Readonly<Record<string, string>> = {
  business_description: 'description', purchase_info: 'purchaseInfo', delivery_and_shipping: 'deliveryAndShipping',
  return_policy: 'returnPolicy', payment_method: 'paymentMethod',
};
const INFOS_CONTACT = ['email', 'hours_of_operation', 'address'] as const;
function informationsDeLAgentMeta(args: Record<string, unknown>): CibleConsole {
  const activite = Object.keys(INFOS_ACTIVITE).filter((c) => args[c] !== undefined).map((c) => INFOS_ACTIVITE[c]!);
  const contact = INFOS_CONTACT.filter((c) => lu(args, 'contact_info', c) !== undefined);
  const champs = [...activite, ...contact];
  if (champs.length === 1) return agentMeta('business', TESTID_CSM.mbaInfo(champs[0]!));
  return agentMeta('business', activite.length === 0 && contact.length > 0 ? TESTID_CSM.mbaContact : TESTID_CSM.mbaActivite);
}

/** Le réglage qu'un `update_meta_agent_settings` change ; plusieurs, celui qui pèse le plus sur ce que l'agent dit. */
function reglageDeLAgentMeta(args: Record<string, unknown>): CibleConsole {
  if (args.never_say_phrases !== undefined) return agentMeta('apercu', TESTID_CSM.mbaPhrasesInterdites);
  if (args.hand_off_message !== undefined || args.hand_off_message_selection !== undefined) return agentMeta('apercu', TESTID_CSM.mbaMessageDePassage);
  return args.follow_up !== undefined ? agentMeta('apercu', TESTID_CSM.mbaRelances) : page(CHEMIN_CSM.agentMeta('apercu'));
}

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
  create_scenario: (_args, v) => ligneDuScenario(uuid(lu(v, 'id'))),
  update_scenario: (args, v) => ligneDuScenario(uuid(lu(v, 'id'), lu(args, 'scenario', 'id'))),
  // La page du oui et son bouton (les autres boutons du oui passent par la règle commune, `cibleDeLEcriture`).
  // 🔴 LA PUBLICATION D'UN SEUL SCÉNARIO OUVRE SON ÉDITEUR, son bouton « Publier » entouré (parité des deux CSM, lot 6,
  // Julien à l'essai 401 : « que le CSM ouvre carrément le scénario et que la flèche pointe vers le bouton Publier ») ; le
  // CSM écrit en plus le lien de la page du oui, « Publier les modifications ». Le canevas s'ouvre ici, et seulement ici :
  // le CSM a fini d'écrire le brouillon (un brouillon changé avant le clic fait refuser le bouton du oui), et une écriture
  // suivante du CSM remet l'écran affiché à jour ou le retient pendant une saisie, comme pour tout écran. 🔴 Seulement pour
  // une publication que le serveur dit SIMPLE (`publication_simple`, relecture du lot 6) : rien ne part hors de WhatsApp
  // (un e-mail, un appel d'API) et aucun contact en cours n'est perdu, ce que seule la page du oui dit avant le clic. Une
  // publication de plusieurs scénarios, une restauration, le répondeur, ou une réponse d'avant cet indicateur : la page.
  propose_go_live: (args, v) => {
    const m = uuid(lu(v, 'id'), lu(v, 'go_live_id'));
    const actions = Array.isArray(args.actions) ? args.actions : [];
    const seul = lu(v, 'publication_simple') === true && actions.length === 1 && lu(actions[0], 'type') === 'publier'
      ? uuid(lu(actions[0], 'scenario')) : null;
    if (m !== null && seul !== null) return { chemin: CHEMIN_CSM.scenarioOuvert(seul), testid: TESTID_CSM.scenarioPublier(seul) };
    return m === null ? page(CHEMIN_CSM.scenarios) : { chemin: CHEMIN_CSM.miseEnLigne(m), testid: TESTID_DES_REPERES.boutonDuOui };
  },
  // Le chemin de la campagne (parité des deux CSM, lot 4) : la copie d'un scénario, sa ligne (elle naît en brouillon) ; une
  // publication programmée annulée, la ligne du scénario, qu'on désigne par son identifiant ou son code `scn_`.
  duplicate_scenario: (_args, v) => ligneDuScenario(uuid(lu(v, 'id'))),
  cancel_scheduled_publication: (args, v) => ligneDuScenario(uuid(lu(v, 'scenario'), args.scenario)),

  // L'Accueil : qui répond (réglé tout de suite pour l'équipe et l'application), le numéro, l'agent de Meta.
  set_default_responder: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_DES_REPERES.quiRepond }),
  request_number_code: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_DES_REPERES.activerNumero }),
  activate_number: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.carteNumero }),
  set_meta_agent_active: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.carteAgentMeta }),

  // Les connecteurs API : le cadre du système, qui porte ses appels.
  create_connector_system: (_args, v) => systeme(uuid(lu(v, 'systeme', 'id'))),
  update_connector_system: (args, v) => systeme(uuid(args.system_id, lu(v, 'systeme', 'id'))),
  create_connector_call: (args, v) => systeme(uuid(args.system_id, lu(v, 'appel', 'sourceId'), lu(v, 'appel', 'source_id'))),

  // Les contacts : la fiche, ouverte par son identifiant ; la liste, après un import. L'outil complète aussi un contact déjà
  // là, que la liste (les plus récents d'abord) ne montre pas (essai du 2026-12-27) : ses champs créés quand il en a rempli un.
  create_contact: (args, v) => {
    const cles = (Array.isArray(args.fields) ? args.fields : []).map((f) => lu(f, 'key')).filter((k) => typeof k === 'string');
    return fiche(uuid(lu(v, 'contact_id')), !cles.some((k) => !CLES_DE_BASE.has(k)));
  },
  import_contacts: () => ({ chemin: CHEMIN_CSM.contacts, testid: TESTID_CSM.contactsListe }),
  // Le consentement déclaré en masse (lot 4 de la parité) rend son bouton du oui, « Passer N contacts en opt-in » : la règle
  // commune l'ouvre d'abord ; sans lui, la liste des contacts.
  set_contacts_consent: () => ({ chemin: CHEMIN_CSM.contacts, testid: TESTID_CSM.contactsListe }),

  create_incoming_webhook: (_args, v) => ligne(CHEMIN_CSM.webhooks, TESTID_CSM.webhookLigne, uuid(lu(v, 'webhook_id'), lu(v, 'webhook', 'id'))),
  update_incoming_webhook: (args, v) => ligne(CHEMIN_CSM.webhooks, TESTID_CSM.webhookLigne, uuid(args.webhook_id, lu(v, 'webhook', 'id'))),
  create_whatsapp_form: (_args, v) => ligne(CHEMIN_CSM.formulaires, TESTID_CSM.formulaireCarte, cle(lu(v, 'formulaire', 'id'))),
  publish_whatsapp_form: (args) => ligne(CHEMIN_CSM.formulaires, TESTID_CSM.formulaireCarte, cle(args.form_id)),
  create_automation: (_args, v) => ligne(CHEMIN_CSM.automations, TESTID_CSM.automationLigne, uuid(lu(v, 'automation', 'id'))),
  update_automation: (args, v) => ligne(CHEMIN_CSM.automations, TESTID_CSM.automationLigne, uuid(args.automation_id, lu(v, 'automation', 'id'))),
  create_widget: (_args, v) => ligne(CHEMIN_CSM.widgets, TESTID_CSM.widgetCarte, cle(lu(v, 'widget', 'code'))),
  create_template: modele,
  // Corrigé, un modèle repart en revue chez Meta : sa ligne, comme à sa création (lot 4 de la parité).
  update_template: modele,
  // La marque « un document par destinataire » (lot 12), à côté du nom.
  set_template_per_recipient_document: modele,
  create_field: (_args, v) => ligne(CHEMIN_CSM.champs, TESTID_CSM.champLigne, cle(lu(v, 'key'))),
  // Un fichier ajouté à la médiathèque (lot 4 de la parité) : la page seule, où il s'affiche en tête de liste (les plus
  // récents d'abord). Sa ligne n'a pas d'identifiant par fichier : son `medias-ligne`, visé par les e2e, est le même pour toutes.
  add_media: () => page(CHEMIN_CSM.medias),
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
  // Le Pro ou le Solo se paie chez Stripe, par le bouton du panneau : l'Offre montre le bloc de la formule demandée. Quand un
  // essai a commencé sans rien à payer ou qu'il court pendant qu'on paie, ce bloc n'y est pas : l'essai, dont les boutons paient
  // aussi ; déjà sur cette formule, l'abonnement. D'un Solo payé, le bloc dont le bouton fait le même passage en Pro (le seul
  // chemin quand Stripe n'a pas ouvert sa page) ; de Pro à Solo, le bouton du oui passe devant (`cibleDeLEcriture`).
  subscribe_pro: (args, v) => ({
    chemin: CHEMIN_CSM.offre,
    testid: lu(v, 'essai') === true || lu(v, 'essai_en_cours') === true ? TESTID_CSM.essaiEnCours
      : lu(v, 'portail') === true ? TESTID_CSM.abonnementPro
        : lu(v, 'depuis_formule') === 'solo' ? TESTID_CSM.monterAuPro
          : args.formule === 'solo' ? TESTID_CSM.prendreLeSolo : TESTID_CSM.passerAuPro,
  }),
  // L'argent et l'abonnement (parité des deux CSM, lot 12). Une recharge montre le bouton de son montant, celui que la page de
  // Stripe ouverte par le panneau fait payer : les deux paient la même chose.
  buy_credit: (args) => {
    const offre = cle(args.offre);
    const ligne = offre !== null && offre.startsWith('wa_');
    if (offre === null) return page(CHEMIN_CSM.creditIa);
    return ligne ? { chemin: CHEMIN_CSM.ligneDeCredit, testid: TESTID_CSM.ligneDeCreditOffre(offre) }
      : { chemin: CHEMIN_CSM.creditIa, testid: TESTID_CSM.creditOffre(offre) };
  },
  take_credit_line: () => ({ chemin: CHEMIN_CSM.ligneDeCredit, testid: TESTID_CSM.optionLigneDeCredit }),
  // Ces trois-là préparent un bouton du oui, qui passe devant (`cibleDeLEcriture`) ; sans lui, la page de l'offre.
  change_plan_quantity: () => page(CHEMIN_CSM.offre),
  start_pro_now: () => page(CHEMIN_CSM.offre),
  set_pro_cancellation: () => page(CHEMIN_CSM.offre),
  return_number_at_plan_end: () => ({ chemin: CHEMIN_CSM.offre, testid: TESTID_CSM.numeroALaFinDuPro }),
  // Son bloc n'est sur l'Offre que tant que l'abonnement court ; à régler, c'est le bandeau de chaque page. Inclus dans le Pro,
  // ou fini : la page seule.
  manage_number_subscription: (_args, v) => {
    const etat = lu(v, 'etat');
    return {
      chemin: CHEMIN_CSM.offre,
      testid: etat === 'actif' || etat === 'fin_prevue' ? TESTID_CSM.abonnementDuNumero
        : etat === 'en_retard' || etat === 'suspendu' ? TESTID_CSM.bandeauDuNumero : null,
    };
  },
  resubscribe_number: () => ({ chemin: CHEMIN_CSM.offre, testid: TESTID_CSM.bandeauDuNumero }),

  // 🔴 LES CAMPAGNES (cartographie des campagnes, décision 2). Ce qui prépare un envoi rend un `go_live` : la règle commune
  // (`cibleDeLEcriture`) ouvre la page du oui et entoure « Envoyer à N contacts » AVANT ces lecteurs, qui ne servent que
  // si le bouton manque. Le reste montre la ligne de la campagne ; archivée, dans la liste des archivées.
  prepare_campaign: (_args, v) => campagne(uuid(lu(v, 'campaign_id'))),
  retry_campaign_recipient: (args, v) => campagne(uuid(args.campaign_id, lu(v, 'campaign_id'))),
  // La reprise (`prepare_resume`) rend son bouton du oui ; la pause et la déprogrammation, la ligne. L'arrêt (`stop`) n'est
  // jamais fait par le CSM : une exclusion par ses arguments (`BOUTONS_DES_EXCLUSIONS`).
  control_campaign: (args, v) => campagne(uuid(args.campaign_id, lu(v, 'campaign_id'))),
  // Il n'envoie rien sans le clic : il rend ce que le clic a fait, sur la ligne de la campagne.
  launch_campaign: (args, v) => campagne(uuid(args.campaign_id, lu(v, 'campaign_id'))),
  // Son résultat parle en camelCase (`archiverCampagne`, la fonction de la route).
  archive_campaign: (args, v) => campagne(uuid(args.campaign_id, lu(v, 'campaignId')), args.archived === true || lu(v, 'archived') === true),

  // Les audiences : un segment enregistré s'ouvre appliqué, son cadre entouré ; une étiquette, sa ligne, par sa clé.
  create_saved_segment: (_args, v) => segment(uuid(lu(v, 'id'))),
  update_saved_segment: (args, v) => segment(uuid(lu(v, 'id'), args.saved_segment)),
  create_tag: (args, v) => ligneDEtiquette(etiquette(lu(v, 'tag'), args.name)),
  rename_tag: (args) => ligneDEtiquette(etiquette(args.to)),
  // L'étiquette posée (la première) ; un retrait seul ouvre l'écran, sa ligne pouvant disparaître avec le dernier porteur.
  tag_contacts: (args) => ligneDEtiquette(etiquette(premiere(args.add_tags))),
  // La conversation, et les étiquettes de son contact dans le panneau Détail.
  tag_conversation: (args, v) => {
    const c = uuid(args.conversation_id, lu(v, 'conversation_id'));
    return c === null ? page(CHEMIN_CSM.inbox) : { chemin: CHEMIN_CSM.conversation(c), testid: TESTID_CSM.conversationEtiquettes(c) };
  },

  // 🔴 LES OUTILS BRANCHÉS, AU SERVICE DES AUDIENCES (parité des deux CSM, lot 5) : chaque synchronisation ou import montre
  // sa ligne sur la carte de son outil, dans Tools > Intégrations, son volet déplié. Ceux qui créent des fiches consentantes
  // attendent toujours l'accord de l'admin, qui dit cet effet (`IMPORTS_AU_OUI`, `src/csm/console/fil.ts`).
  // Les étiquettes et les segments Shopify sont une même synchronisation : le choix des segments montre leur ligne.
  sync_shopify_customer_tags: (args) => ({
    chemin: CHEMIN_CSM.integration('shopify'),
    testid: args.segments === undefined ? TESTID_CSM.shopifyEtiquettes : TESTID_CSM.shopifySegments,
  }),
  import_shopify_customers: () => ({ chemin: CHEMIN_CSM.integration('shopify'), testid: TESTID_CSM.shopifyImport }),
  import_shopify_order_history: () => ({ chemin: CHEMIN_CSM.integration('shopify'), testid: TESTID_CSM.rattrapage('shopify') }),
  import_woocommerce_order_history: () => ({ chemin: CHEMIN_CSM.integration('woocommerce'), testid: TESTID_CSM.rattrapage('woocommerce') }),
  // Reprise, la boutique perd sa ligne « En pause » : son en-tête dit qu'elle est branchée.
  resume_shopify_store: () => ({ chemin: CHEMIN_CSM.integration('shopify'), testid: TESTID_CSM.shopifyEntete }),
  // Un segment suivi crée des fiches consentantes sur l'attestation donnée au branchement de Klaviyo (un geste de la
  // personne : `connect_klaviyo` est une exclusion) ; ses segments, et ce que leur lecture a trouvé.
  sync_klaviyo_segments: () => ({ chemin: CHEMIN_CSM.integration('klaviyo'), testid: TESTID_CSM.klaviyoSegments }),
  // Une liste HubSpot s'importe depuis l'audience d'une campagne, sans carte : ses contacts, dans la liste, comme un import.
  // Ils arrivent consentants, le consentement étant géré dans HubSpot (`importerContactsListeHubspot`), comme dans la console.
  import_hubspot_list: () => ({ chemin: CHEMIN_CSM.contacts, testid: TESTID_CSM.contactsListe }),

  // 🔴 HUBSPOT, SHOPIFY ET WOOCOMMERCE (parité des deux CSM, lot 10) : une automation montre sa ligne, dans Scénario >
  // Automation ; ce qui se règle sur la carte HubSpot, sa ligne ou son bloc, volet déplié ; la synchro d'un numéro, l'Accueil.
  create_hubspot_line: (_args, v) => ligne(CHEMIN_CSM.automationsHubspot, TESTID_CSM.hubspotAutomation, uuid(lu(v, 'line', 'id'))),
  set_hubspot_line: (args, v) => ligne(CHEMIN_CSM.automationsHubspot, TESTID_CSM.hubspotAutomation, uuid(minuscules(args.line_id), lu(v, 'line', 'id'))),
  set_hubspot_features: (args) => {
    const changees = FONCTIONS_HUBSPOT.filter(([c]) => args[c] !== undefined);
    return {
      chemin: CHEMIN_CSM.integration('hubspot'),
      testid: changees.length === 1 ? TESTID_CSM.hubspotFonction(changees[0]![1]) : TESTID_CSM.hubspotFonctions,
    };
  },
  set_hubspot_fields: () => ({ chemin: CHEMIN_CSM.integration('hubspot'), testid: TESTID_CSM.hubspotChamps }),
  set_hubspot_inbox: () => ({ chemin: CHEMIN_CSM.integration('hubspot'), testid: TESTID_CSM.hubspotInbox }),
  set_hubspot_sync: (args, v) => ligne(CHEMIN_CSM.accueil, TESTID_CSM.hubspotSynchro, cle(lu(v, 'phone_number_id'), args.phone_number_id)),
  set_shopify_message: (args) => ligne(CHEMIN_CSM.automationsShopify, TESTID_CSM.shopifyAutomation, cle(args.event)),
  // L'attestation seule (cochée ou retirée) montre sa case ; dès qu'un message s'allume ou s'éteint, sa ligne.
  set_woocommerce_automation: (args) => {
    const l = AUTOMATIONS_WOO_DE_L_OUTIL[String(args.automation)];
    return args.active === undefined && args.customers_consent_attested !== undefined
      ? { chemin: CHEMIN_CSM.automationsWoocommerce, testid: TESTID_CSM.wooAttestation }
      : ligne(CHEMIN_CSM.automationsWoocommerce, TESTID_CSM.wooAutomation, l ?? null);
  },
  withdraw_shopify_consent: () => ({ chemin: CHEMIN_CSM.automationsShopify, testid: TESTID_CSM.shopifyAttestation }),

  // 🔴 LES CONTACTS, LES CHAMPS ET L'INBOX (parité des deux CSM, lot 7). Une fiche s'ouvre par son identifiant, la section
  // écrite entourée : le nom et un champ de base, ses champs de base ; un champ créé, ses champs créés ; le blocage, sa
  // modération. 🔴 Ni étiquette ni consentement ne passent par `update_contact` (son outil le refuse) : le consentement
  // reste un oui de la personne (`set_contacts_consent`, sa page du oui).
  update_contact: (args, v) => {
    const efface = Array.isArray(args.clear_fields) ? args.clear_fields : [];
    return fiche(uuid(lu(v, 'contact_id'), args.contact_id),
      args.name !== undefined || efface.some((c) => typeof c === 'string' && CLES_DE_BASE.has(c)));
  },
  // Une valeur posée sur UNE fiche désignée : sa fiche ; sur une cible (des filtres, un segment, plusieurs fiches, des
  // conversations) : la liste, comme une action en masse de la console.
  set_contact_field: (args) => {
    const ids = Array.isArray(args.contact_ids) ? args.contact_ids : [];
    const id = ids.length === 1 ? uuid(ids[0]) : null;
    if (id === null) return { chemin: CHEMIN_CSM.contacts, testid: TESTID_CSM.contactsListe };
    // Un champ créé : SA ligne (essai 406 : le bloc d'une fiche longue dépasse l'écran, la ligne écrite ne s'y voyait pas).
    const champ = cle(args.key);
    return champ === null || CLES_DE_BASE.has(champ) ? fiche(id, champ !== null)
      : { chemin: CHEMIN_CSM.contact(id), testid: TESTID_CSM.ficheChamp(id, champ) };
  },
  // Bloqué ou débloqué, la ligne « Modération » de sa fiche le dit (son bouton « débloquer », ou « bloquer ce contact »).
  block_contact: (args, v) => {
    const id = uuid(lu(v, 'contact_id'), args.contact_id);
    return id === null ? page(CHEMIN_CSM.contacts) : { chemin: CHEMIN_CSM.contact(id), testid: TESTID_CSM.ficheModeration(id) };
  },
  // Un champ renommé ou retypé : sa ligne, par sa clé, qui ne change jamais.
  update_field: (args, v) => ligne(CHEMIN_CSM.champs, TESTID_CSM.champLigne, cle(lu(v, 'key'), args.key)),
  // La conversation : son en-tête porte son statut (traitée, archivée, signalée, urgente) et à qui elle est ; un vocal
  // transcrit s'y lit, dans le fil.
  assign_conversation: (args, v) => enteteDeConversation(uuid(args.conversation_id, lu(v, 'conversation_id'))),
  update_conversation: (args, v) => enteteDeConversation(uuid(args.conversation_id, lu(v, 'conversation_id'))),
  transcribe_message: (args) => enteteDeConversation(uuid(args.conversation_id)),
  update_inbox_settings: (args) => reglageDeLInbox(args),
  // L'annonce de l'IA : la fréquence choisie, dans Sécurité > IA.
  set_ai_disclosure: (args) => {
    const f = cle(args.frequency);
    return f === null ? page(CHEMIN_CSM.securiteIa) : { chemin: CHEMIN_CSM.securiteIa, testid: TESTID_CSM.mentionIa(f) };
  },
  // Les deux rendent leur bouton du oui : la règle commune ouvre sa page d'abord (la poussée, ce qui partira chez le tiers ;
  // le scénario, le consentement que son clic déclare). Sans lui, leur écran.
  set_optout_push: () => ({ chemin: CHEMIN_CSM.consentement, testid: TESTID_CSM.pousseeOptout }),
  send_scenario_to_contact: () => page(CHEMIN_CSM.inbox),

  // 🔴 LES SCÉNARIOS, LES FORMULAIRES, CE QU'UN SCÉNARIO ENVOIE ET LES PUBLICITÉS (parité des deux CSM, lot 8). L'objet dans
  // sa liste, jamais son éditeur ni son formulaire ouvert d'office : une saisie de la personne écraserait l'écriture suivante.
  // Un scénario se désigne par son identifiant ou son code `scn_` : l'identifiant que rend l'outil d'abord.
  rename_scenario: (args, v) => ligneDuScenario(uuid(lu(v, 'id'), args.scenario)),
  // Un tableau n'a pas de ligne (un choix déroulant) : la page l'ouvre, sans rien enregistrer d'elle-même (« Mettre à jour »
  // est un clic). `scenario_id`, dans le même résultat, est son scénario, jamais le tableau.
  create_scenario_report: (_args, v) => tableau(uuid(lu(v, 'id'))),
  update_scenario_report: (args, v) => tableau(uuid(lu(v, 'id'), args.report)),
  // L'identifiant d'un formulaire est celui de Meta. Une copie : LA SIENNE, dans le résultat, jamais l'original de l'appel.
  update_whatsapp_form: (args, v) => ligne(CHEMIN_CSM.formulaires, TESTID_CSM.formulaireCarte, cle(lu(v, 'formulaire', 'id'), args.form_id)),
  duplicate_whatsapp_form: (_args, v) => ligne(CHEMIN_CSM.formulaires, TESTID_CSM.formulaireCarte, cle(lu(v, 'formulaire', 'id'))),
  refresh_whatsapp_forms: () => ({ chemin: CHEMIN_CSM.formulaires, testid: TESTID_CSM.formulairesListe }),
  // Un modèle qu'un scénario envoie ne change qu'au clic : l'outil rend alors son bouton du oui, que la règle commune ouvre.
  create_email_template: (_args, v) => ligne(CHEMIN_CSM.modelesEmail, TESTID_CSM.modeleEmailLigne, uuid(lu(v, 'modele', 'id'))),
  update_email_template: (args, v) => ligne(CHEMIN_CSM.modelesEmail, TESTID_CSM.modeleEmailLigne, uuid(lu(v, 'modele', 'id'), args.template_id)),
  create_rcs_message: (_args, v) => ligne(CHEMIN_CSM.messagesRcs, TESTID_CSM.messageRcsLigne, uuid(lu(v, 'message', 'id'))),
  update_rcs_message: (args, v) => ligne(CHEMIN_CSM.messagesRcs, TESTID_CSM.messageRcsLigne, uuid(lu(v, 'id'), args.id)),
  // 🔴 Créer, publier ou reprendre une publicité fait dépenser : aucun outil ne le fait, ce sont des boutons de la console.
  create_ad_draft: (_args, v) => ligne(CHEMIN_CSM.publicites, TESTID_CSM.pubBrouillon, uuid(lu(v, 'id'))),
  update_ad_draft: (args, v) => ligne(CHEMIN_CSM.publicites, TESTID_CSM.pubBrouillon, uuid(lu(v, 'id'), args.draft_id)),
  pause_ad: (args, v) => publicite(uuid(args.ad_id, lu(v, 'ad_id'))),
  set_ad_archived: (args, v) => publicite(uuid(args.ad_id, lu(v, 'ad_id'))),

  // 🔴 L'AGENT DE META (parité des deux CSM, lot 9), une seule page, son onglet dans l'adresse. Un ajout se lit dans le RÉSULTAT,
  // jamais dans les arguments ; une correction, dans les arguments d'abord. Ce qu'il sait :
  update_meta_agent_business_info: (args) => informationsDeLAgentMeta(args),
  add_meta_agent_faq: (_args, v) => deLAgentMeta('faq', TESTID_CSM.mbaFaqLigne, TESTID_CSM.mbaFaqListe, cle(lu(v, 'id'))),
  update_meta_agent_faq: (args, v) => deLAgentMeta('faq', TESTID_CSM.mbaFaqLigne, TESTID_CSM.mbaFaqListe, cle(args.faq_id, lu(v, 'id'))),
  import_meta_agent_faq: () => agentMeta('faq', TESTID_CSM.mbaFaqListe),
  add_meta_agent_website: (_args, v) => deLAgentMeta('sites', TESTID_CSM.mbaSiteLigne, TESTID_CSM.mbaSitesListe, cle(lu(v, 'id'))),
  add_meta_agent_file: (_args, v) => deLAgentMeta('fichiers', TESTID_CSM.mbaDocumentLigne, TESTID_CSM.mbaDocumentsListe, cle(lu(v, 'file', 'file_id'))),
  // Ce qu'il fait :
  add_meta_agent_skill: (_args, v) => deLAgentMeta('competences', TESTID_CSM.mbaConsigneLigne, TESTID_CSM.mbaConsignesListe, cle(lu(v, 'id'))),
  update_meta_agent_skill: (args, v) => deLAgentMeta('competences', TESTID_CSM.mbaConsigneLigne, TESTID_CSM.mbaConsignesListe, cle(args.skill_id, lu(v, 'id'))),
  create_meta_agent_interactive_message: (_args, v) => deLAgentMeta('messages_interactifs', TESTID_CSM.mbaMessageLigne, TESTID_CSM.mbaMessagesListe, cle(lu(v, 'message_id'))),
  update_meta_agent_interactive_message: (args, v) => deLAgentMeta('messages_interactifs', TESTID_CSM.mbaMessageLigne, TESTID_CSM.mbaMessagesListe, cle(args.message_id, lu(v, 'message_id'))),
  add_meta_agent_tool: outilDeLAgentMeta,
  add_meta_agent_mcp_tool: outilDeLAgentMeta,
  update_meta_agent_tool: outilDeLAgentMeta,
  reactivate_meta_agent_tool: outilDeLAgentMeta,
  // L'envoi rend son bouton du oui, que la règle commune ouvre d'abord ; sans lui, l'onglet de ses outils.
  publish_meta_agent_tools: () => agentMeta('outils', TESTID_CSM.mbaOutils),
  // Ses réglages, et son essai :
  update_meta_agent_settings: (args) => reglageDeLAgentMeta(args),
  set_meta_agent_hand_off_mode: (args) => {
    const mode = cle(args.mode);
    return mode === null ? page(CHEMIN_CSM.agentMeta('activation')) : agentMeta('activation', TESTID_CSM.mbaPassage(mode));
  },
  set_meta_agent_budget: () => agentMeta('activation', TESTID_CSM.mbaPlafond),
  test_meta_agent: (args, v) => deLAgentMeta('test', TESTID_CSM.mbaEssai, TESTID_CSM.mbaEssais, cle(lu(v, 'conversation_id'), args.conversation_id)),

  // 🔴 L'AGENT IA, LES CONNECTEURS, LES WEBHOOKS SORTANTS, L'ÉQUIPE, LA CHAÎNE ET LE WIDGET (parité des deux CSM, lot 11),
  // toujours l'objet dans sa liste. Une action est un outil de l'agent, sa ligne dans l'onglet Outils.
  set_agent_action: outilDeLAgent((args, v) => uuid(lu(v, 'action', 'action_id'), minuscules(args.action_id))),
  set_agent_limits: ongletDeLAgent('perimetre'),
  update_knowledge: (args) => {
    const [a, f] = [uuid(minuscules(args.agent_id)), uuid(minuscules(args.fiche_id))];
    if (a === null) return page(CHEMIN_CSM.agents);
    return { chemin: CHEMIN_CSM.agent(a, 'connaissance'), testid: f === null ? TESTID_CSM.agentContenu(a, 'connaissance') : TESTID_CSM.connaissanceLigne(f) };
  },
  // L'appel, sa ligne dans son système déplié : `CHEMIN_CSM.appel` ouvrirait son éditeur, dont une saisie écraserait la suite.
  update_connector_call: (args, v) => {
    const appel = uuid(minuscules(args.call_id), lu(v, 'appel', 'id'));
    const s = uuid(lu(v, 'appel', 'sourceId'));
    return appel === null || s === null ? systeme(s) : { chemin: CHEMIN_CSM.connecteur(s), testid: TESTID_CSM.appelConnecteur(appel) };
  },
  preview_mcp_import: (args) => ligne(CHEMIN_CSM.connecteursMcp, TESTID_CSM.serveurMcp, uuid(minuscules(args.server_id))),
  import_mcp_tools: (args) => ligne(CHEMIN_CSM.connecteursMcp, TESTID_CSM.serveurMcp, uuid(minuscules(args.server_id))),
  set_mcp_tool_proposed: (args) => ligne(CHEMIN_CSM.connecteursMcp, TESTID_CSM.outilMcp, uuid(minuscules(args.tool_id))),
  update_mcp_tool: (args) => ligne(CHEMIN_CSM.connecteursMcp, TESTID_CSM.outilMcp, uuid(minuscules(args.tool_id))),
  // Un essai ou un rejeu se lit dans le journal de son adresse, que la page ouvre ; un seul envoi, par l'adresse qu'il rend.
  send_test_event: (args) => adresseSortante(uuid(minuscules(args.adresse_id))),
  // Ses événements, sa pause ou sa description se lisent sur sa ligne, son journal fermé ; son secret reste à la personne.
  update_webhook_endpoint: (args) => ligne(CHEMIN_CSM.adressesSortantes, TESTID_CSM.adresseSortante, uuid(minuscules(args.adresse_id))),
  replay_failed_deliveries: (args) => adresseSortante(uuid(minuscules(args.endpoint_id))),
  replay_webhook_delivery: (_args, v) => adresseSortante(uuid(lu(v, 'endpoint_id'))),
  create_group: (_args, v) => ligne(CHEMIN_CSM.equipe, TESTID_CSM.groupe, uuid(lu(v, 'id'))),
  update_group: (args, v) => ligne(CHEMIN_CSM.equipe, TESTID_CSM.groupe, uuid(lu(v, 'id'), minuscules(args.group_id))),
  rename_workspace: () => ({ chemin: CHEMIN_CSM.equipe, testid: TESTID_CSM.espaceNom }),
  set_email_preferences: () => ({ chemin: CHEMIN_CSM.compte, testid: TESTID_CSM.emailsDeLaPersonne }),
  test_email_account: (args) => ligne(CHEMIN_CSM.boitesEmail, TESTID_CSM.boiteEmail, uuid(minuscules(args.account_id))),
  // Un lien neuf n'est porté par aucune publication : la liste où on le choisit. Allumé ou éteint, la publication qui le porte.
  create_channel_link: () => ({ chemin: CHEMIN_CSM.chaine, testid: TESTID_CSM.chaineLiens }),
  set_channel_link: (args) => ligne(CHEMIN_CSM.chaine, TESTID_CSM.chaineLien, uuid(minuscules(args.link_id))),
  request_channel_activation: () => ({ chemin: CHEMIN_CSM.chaine, testid: TESTID_CSM.chaineVide }),
  // Ces deux-là rendent leur bouton du oui, que la règle commune ouvre d'abord ; sans lui, leur écran.
  prepare_channel_post: () => page(CHEMIN_CSM.chaine),
  set_number_link: () => ({ chemin: CHEMIN_CSM.accueil, testid: TESTID_CSM.carteNumero }),
  update_widget: (_args, v) => ligne(CHEMIN_CSM.widgets, TESTID_CSM.widgetCarte, cle(lu(v, 'widget', 'code'))),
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
 * 🔴 CE QUI RESTE À CARTOGRAPHIER (parité des deux CSM, décision 1 du plan de la cartographie des campagnes) : les
 * écritures qu'`appeler_outil` permet et que la console ne sait pas encore montrer. Le CSM de la console ne les appelle
 * pas : il les fait faire (`refusDeLaPolitique`). La liste ne fait que DIMINUER, lot de famille après lot de famille : une
 * écriture en sort quand elle entre dans `CIBLES_DES_ECRITURES` (ou `ECRITURES_SANS_CIBLE`), jamais dans les deux, et une
 * écriture neuve du catalogue doit choisir sa table (`tests/csm-cibles.test.ts`).
 */
export const ECRITURES_A_CARTOGRAPHIER: ReadonlySet<string> = new Set([
  // Les contacts, les champs et l'Inbox en sont sortis au lot 7 de la parité ; les scénarios, les formulaires, les modèles
  // d'e-mail, les messages RCS et les publicités, au lot 8 ; l'agent de Meta, au lot 9 ; HubSpot, Shopify et WooCommerce, au
  // lot 10 ; l'agent IA, les connecteurs, les webhooks sortants, l'équipe, la chaîne et le widget, au lot 11 ; l'argent,
  // l'abonnement et la marque « un document par destinataire », au lot 12. Vide : le CSM de la console fait tout ce que fait
  // Claude Code, hors les exclusions. Une écriture neuve du catalogue y attend, le temps d'avoir son écran.
]);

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
 * 🔴 TOUT `go_live` RENDU PAR UNE ÉCRITURE DE LA CONSOLE OUVRE SA PAGE (parité des deux CSM, lot 6, essai 401) : une
 * écriture de `ECRITURES_SANS_CIBLE` comprise, qui n'a sinon rien à montrer. Une lecture (`get_go_live`) n'ouvre rien.
 */
export function cibleDeLEcriture(outil: string, args: Record<string, unknown>, valeur: unknown): CibleConsole | null {
  if (!aSonEcran(outil)) return null;
  const oui = uuid(lu(valeur, 'go_live', 'go_live_id'));
  if (oui !== null) return { chemin: CHEMIN_CSM.miseEnLigne(oui), testid: TESTID_DES_REPERES.boutonDuOui };
  const lecteur = Object.hasOwn(CIBLES_DES_ECRITURES, outil) ? CIBLES_DES_ECRITURES[outil] : undefined;
  return lecteur === undefined ? null : lecteur(args, valeur);
}

/**
 * Le bouton du oui qu'une écriture réussie a préparé, son identifiant : `go_live.go_live_id` de son résultat, ou celui que
 * rend `propose_go_live` (`id`). `null` sinon. Le fil le garde sur la ligne de l'outil (parité des deux CSM, lot 6) : le
 * panneau en grise le bouton du résumé une fois le clic fait, et le clic de la personne ne se transmet au CSM que pour un
 * bouton qu'il a préparé dans cette séance.
 */
export function ouiDeLEcriture(outil: string, valeur: unknown): string | null {
  if (!aSonEcran(outil)) return null;
  return uuid(lu(valeur, 'go_live', 'go_live_id')) ?? (outil === 'propose_go_live' ? uuid(lu(valeur, 'id')) : null);
}

/**
 * Le bouton d'une exclusion : le geste qu'elle laisse à la personne. Son objet (`OBJETS_CSM`) ouvre l'écran et entoure LE
 * bouton, et se lie dans le texte du CSM ; `cle` lit dans les arguments de l'appel refusé l'objet qu'il désigne.
 */
export interface BoutonDExclusion {
  /** Le libellé du bouton, tel que l'écran l'affiche. */
  libelle: string;
  objet: TypeObjetCsm;
  /** L'écran où il se trouve, sans objet désigné : ce que `chercher_outils` dit d'un outil à faire faire. */
  ecran: string;
  /** L'objet que l'appel désigne (un uuid, ou la clé d'une étiquette), ou `null` s'il ne s'y lit pas. */
  cle: (args: Record<string, unknown>) => string | null;
  /** Le mot du bouton quand il dépend de l'appel (« Révoquer » ou « Réactiver » un membre) ; absent, `libelle`. */
  libelleSelon?: (args: Record<string, unknown>) => string;
  /** L'outil qui donne l'identifiant de l'objet quand l'appel ne le porte pas. */
  lecture: string;
  /** Ce que le geste emporte, ou quand le bouton se montre : ce que le CSM dit avec lui. */
  note: string;
  /**
   * Un outil PERMIS dont un seul geste ne l'est pas (l'arrêt de `control_campaign`, le secret neuf de
   * `update_webhook_endpoint`) : l'argument et la valeur qui le désignent. Ce geste seul est une exclusion, le reste de
   * l'outil passe ; absent, l'outil entier en est une (`jamaisDansLaConsole`).
   */
  seulement?: { argument: string; valeur: string | boolean };
  /** Pourquoi ce geste n'est jamais fait par le CSM, quand ce n'est pas la raison commune des exclusions. */
  raison?: string;
}

/**
 * La suppression d'un objet de l'agent de Meta (lot 9) : son bouton, sur sa ligne, par son genre et son identifiant. Chez Meta
 * elle est sans retour.
 */
const suppressionDeLAgentMeta = (
  genre: GenreAgentMeta, argument: string, lecture: string, note: string, libelle = 'Supprimer',
): BoutonDExclusion => ({
  libelle, objet: 'agent_meta_supprimer', ecran: CHEMIN_CSM.agentMeta(GENRES_AGENT_META[genre]), lecture, note,
  cle: (args) => {
    const id = cle(args[argument]);
    return id === null ? null : cle(cleDeSuppression(genre, id));
  },
});

/** La suppression d'un objet de l'espace (lot 11) : son bouton, sur sa ligne, par son genre et son identifiant. */
const suppression = (
  genre: GenreASupprimer, argument: string, ecran: string, lecture: string, note: string, libelle = 'Supprimer',
): BoutonDExclusion => ({
  libelle, objet: 'objet_supprimer', ecran, lecture, note,
  cle: (args) => {
    const id = uuid(minuscules(args[argument]));
    return id === null ? null : cleDObjetASupprimer(genre, id);
  },
});

/** Celle d'un objet que nomme une clé, pas un uuid (le nom d'un modèle, la clé d'un champ, le code d'un fichier, un formulaire de Meta). */
const suppressionParCle = (genre: GenreASupprimer, argument: string, ecran: string, lecture: string, note: string): BoutonDExclusion => ({
  libelle: 'Supprimer', objet: 'objet_supprimer', ecran, lecture, note,
  cle: (args) => {
    const c = cle(args[argument]);
    return c === null ? null : cle(cleDObjetASupprimer(genre, c));
  },
});

/** Un réglage que la personne fait elle-même (un accès, un secret) : son bouton ou son champ, par son genre et son objet. */
const reserve = (genre: GenreReserve, argument: string, ecran: string, lecture: string, libelle: string, note: string): BoutonDExclusion => ({
  libelle, objet: 'reglage_reserve', ecran, lecture, note,
  cle: (args) => {
    const id = uuid(minuscules(args[argument]));
    return id === null ? null : cleDeReglageReserve(genre, id);
  },
});

/** Des contacts à supprimer (`contact_ids`) : cochés d'avance dans la liste ; une étiquette, un accord ou plus de cinq se cochent à la main. */
const contactsASupprimer: BoutonDExclusion = {
  libelle: 'Action', objet: 'objet_supprimer', ecran: CHEMIN_CSM.contacts, lecture: 'find_contacts',
  cle: (args) => {
    // `oldest` n'en vise qu'une partie : les cocher tous montrerait plus que la demande.
    if (args.oldest !== undefined) return null;
    const ids = Array.isArray(args.contact_ids) ? args.contact_ids.map(minuscules) : [];
    return ids.length > 0 && ids.length <= CONTACTS_COCHES_MAX && ids.every(estIdCsm) ? cleDObjetASupprimer('contacts', ids.join('_')) : null;
  },
  note: 'jusqu’à cinq contacts désignés par `contact_ids`, la console les coche d’avance et les nomme au-dessus de la liste ; pour'
    + ' davantage, la personne les filtre (une étiquette, par exemple) et coche la case en tête de liste ; puis « Action »,'
    + ' « Supprimer », et le mot à taper ; leurs conversations et leurs messages partent avec eux, sans retour',
};

/** Débrancher un outil (lot 10) : son bouton, à une place fixe. L'appel ne porte aucun argument, la clé est l'outil lui-même. */
const debranchement = (outil: string, libelle: string, lecture: string, note: string): BoutonDExclusion => ({
  libelle, objet: 'integration_debrancher', ecran: OBJETS_CSM.integration_debrancher.cible(outil).chemin, lecture, note, cle: () => outil,
});

/**
 * Créer ce que la personne crée elle-même (essai 417) : l'encadré à remplir, à une place fixe ; `libelle`, le bouton qui le finit.
 * ⚠️ La note dit l'ORDRE : grisé tant que rien n'est rempli, il se faisait cliquer avant la clé (essai 435, Klaviyo).
 */
const creation = (quoi: CreationDeLaPersonne, libelle: string, lecture: string, note: string): BoutonDExclusion => ({
  libelle, objet: 'creation', ecran: OBJETS_CSM.creation.cible(quoi).chemin, lecture, note, cle: () => quoi,
});

const ECRIT_A_UN_CONTACT = 'écrit à un contact : rien ne lui part sans le clic d’une personne';
/** Ce que le CSM dit d'une réponse, texte ou fichier : quand elle peut partir, et ce qu'elle change. */
const FENETRE_DE_LA_REPONSE = 'seulement si le contact a écrit depuis moins de 24 heures (get_conversation, window_open), sinon un modèle, que'
  + ' vous préparez (send_template_to_contact) ou que la personne envoie elle-même par « Envoyer un template », dans la même conversation'
  + ' (objet conversation_modele) ; l’envoi reprend la conversation à l’agent IA ou au scénario qui la tenait';

/** Les messages de `send_message` que le trombone de l'Inbox envoie ; un appel sans type en est un. */
const TYPES_DU_TROMBONE: ReadonlySet<unknown> = new Set(['image', 'video', 'document', undefined]);

/**
 * 🔴 LE BOUTON DE CHAQUE EXCLUSION (parité des deux CSM, décision 4 de la spec, décision 3 du plan de la cartographie des
 * campagnes) : un outil que le CSM de la console n'appelle JAMAIS (`jamaisDansLaConsole`) se fait faire, et son refus
 * ouvre l'écran où la personne le fait et entoure EXACTEMENT le bouton qu'elle clique (Julien : « le bon écran, exactement
 * le bon endroit, surtout pour un geste demandé »). Les exclusions des familles cartographiées y entrent avec leur lot.
 */
export const BOUTONS_DES_EXCLUSIONS: Readonly<Record<string, BoutonDExclusion>> = {
  // Les gestes dont le bouton manquait (2026-12-24) : le CSM ouvrait l'écran, sans savoir le nommer.
  delete_scenario: suppression('scenario', 'scenario', CHEMIN_CSM.scenarios, 'list_scenarios',
    'dans le menu ⋯ de sa ligne, que la console ouvre ; refusé tant qu’une automation (Shopify comprise), une campagne programmée,'
      + ' une publicité, un widget, un lien de chaîne, le répondeur de l’espace ou un « Aller à » s’en sert, et l’écran dit lequel ; sans retour'),
  delete_automation: suppression('automation', 'automation_id', CHEMIN_CSM.automations, 'list_automations',
    'ses événements ne lancent plus rien, son scénario reste ; pour l’arrêter seulement, vous pouvez l’éteindre vous-même (update_automation)'),
  delete_incoming_webhook: suppression('webhook', 'webhook_id', CHEMIN_CSM.webhooks, 'list_incoming_webhooks',
    'son adresse cesse de répondre, et l’outil qui l’appelle encore reçoit une erreur ; les contacts qu’il a créés restent ; sans retour'),
  erase_incoming_webhook_payload: suppression('contenu', 'webhook_id', CHEMIN_CSM.webhooks, 'list_incoming_webhooks',
    'sous « Ce que votre outil a envoyé », dans le détail du webhook ; le lien n’existe que si un contenu a été reçu, et le prochain'
      + ' appel en garde un neuf', 'oublier ce contenu'),
  delete_whatsapp_form: suppressionParCle('formulaire', 'form_id', CHEMIN_CSM.formulaires, 'list_whatsapp_forms',
    'un brouillon disparaît ; un formulaire publié est retiré chez Meta pour de bon'),
  delete_email_template: suppression('email', 'template_id', CHEMIN_CSM.modelesEmail, 'list_email_templates',
    'un scénario qui l’envoie s’arrêterait sur ce bloc sans envoyer'),
  delete_rcs_message: suppression('rcs', 'id', CHEMIN_CSM.messagesRcs, 'list_rcs_messages', 'les scénarios gardent leur propre copie'),
  delete_scenario_report: suppression('tableau', 'report', CHEMIN_CSM.tableaux, 'list_scenario_reports',
    'dès le clic, sans confirmation : dites-le ; le tableau part pour toute l’équipe, le scénario et ses chiffres restent'),
  delete_ad_draft: suppression('pub', 'draft_id', CHEMIN_CSM.publicites, 'list_ad_drafts', 
    'dès le clic, sans confirmation : dites-le ; le brouillon et son visuel partent ; rien n’existait chez Meta'),
  delete_template: suppressionParCle('modele', 'name', CHEMIN_CSM.modeles, 'list_templates',
    'le modèle part chez Meta dans toutes ses langues, sans retour ; refusé tant qu’une campagne active s’en sert, mais pas pour'
      + ' un scénario publié ni une automation Shopify, qui échoueraient ensuite sans prévenir : vérifiez-le d’abord ; approuvé, son'
      + ' nom ne peut pas resservir pendant 30 jours'),
  delete_field: suppressionParCle('champ', 'key', CHEMIN_CSM.champs, 'list_fields',
    'le champ quitte les écrans et les listes de variables ; les valeurs déjà écrites sur les fiches sont gardées, cachées'),
  delete_media: suppressionParCle('media', 'code', CHEMIN_CSM.medias, 'list_media',
    'refusé tant qu’un scénario, un message RCS ou une campagne s’en sert, et l’écran dit lequel'),
  erase_conversation_messages: suppression('conversation', 'conversation_id', CHEMIN_CSM.inbox, 'list_conversations',
    'en haut de la conversation (au téléphone, dans son menu), réservé aux administrateurs ; tous ses messages partent sans retour, et la fenêtre de 24 heures se'
      + ' ferme jusqu’au prochain message du contact', 'Effacer le contenu'),
  delete_knowledge: {
    libelle: 'Supprimer cette fiche', objet: 'objet_supprimer', ecran: CHEMIN_CSM.agents, lecture: 'list_knowledge',
    cle: (args) => {
      const [a, f] = [uuid(minuscules(args.agent_id)), uuid(minuscules(Array.isArray(args.ids) ? args.ids[0] : undefined))];
      return a === null || f === null ? null : cleDObjetASupprimer('connaissance', cleDOutilDAgent(a, f));
    },
    note: 'une croix, à droite du titre de la fiche que la console déplie, qui supprime dès le clic, sans confirmation : dites-le ; pour plusieurs fiches (la première est dépliée), leurs'
      + ' cases à cocher, puis le bouton rouge « Supprimer les fiches cochées », avec leur nombre ; l’agent ne s’en sert plus aussitôt',
  },
  delete_contacts: contactsASupprimer,
  prepare_contacts_deletion: contactsASupprimer,
  revoke_api_key: suppression('cle', 'key_id', CHEMIN_CSM.clesApi, 'list_api_keys',
    'l’application qui s’en sert ne peut plus appeler l’API, tout de suite et sans retour', 'Révoquer'),
  revoke_authorized_app: suppression('application', 'authorization_id', CHEMIN_CSM.clesApi, 'list_authorized_apps',
    'dans « Applications autorisées » ; ses clés et ses webhooks s’arrêtent avec elle', 'Révoquer'),
  // L'équipe : un accès est à la personne, jamais au CSM.
  remove_member: suppression('membre', 'member_id', CHEMIN_CSM.equipe, 'list_members',
    'sans retour, il faudrait l’inviter de nouveau ; jamais son propre compte ; « Révoquer », à côté, coupe l’accès sans rien supprimer'),
  rename_member: reserve('nom', 'member_id', CHEMIN_CSM.equipe, 'list_members', 'prénom', 'un champ, sur la ligne du membre : il s’enregistre en le quittant'),
  set_member_role: reserve('role', 'member_id', CHEMIN_CSM.equipe, 'list_members', 'Rôle',
    'un menu, sur la ligne du membre (« Admin », « Manager », « Agent ») ; les rôles se règlent à partir de l’offre Business, avant'
      + ' elle chacun est administrateur ; jamais son propre rôle'),
  set_member_disabled: {
    ...reserve('acces', 'member_id', CHEMIN_CSM.equipe, 'list_members', 'Révoquer', 'la personne ne peut plus se connecter, rien n’est supprimé ; « Réactiver » lui rend l’accès'),
    libelleSelon: (args) => (args.disabled === false ? 'Réactiver' : 'Révoquer'),
  },
  set_incoming_webhook_secret: {
    libelle: 'Générer un secret', objet: 'reglage_reserve', ecran: CHEMIN_CSM.webhooks, lecture: 'list_incoming_webhooks',
    cle: (args) => {
      const id = uuid(minuscules(args.webhook_id));
      return id === null ? null : cleDeReglageReserve(args.secret === false ? 'retrait' : 'secret', id);
    },
    libelleSelon: (args) => (args.secret === false ? 'Retirer le secret' : 'Générer un secret'),
    note: '« Régénérer le secret » quand il en existe déjà un ; il ne s’affiche qu’une fois, sur cet écran, à coller dans l’outil'
      + ' qui appelle, en-tête X-Webhook-Secret, jamais dans cette conversation',
  },
  update_webhook_endpoint: {
    ...reserve('signature', 'adresse_id', CHEMIN_CSM.adressesSortantes, 'list_webhook_endpoints', 'Renouveler le secret',
      'le secret neuf ne s’affiche qu’une fois, sur cet écran, jamais dans cette conversation ; l’ancien signe encore 24 heures'),
    seulement: { argument: 'rotate_secret', valeur: true },
    raison: 'avec `rotate_secret: true`, rend un secret : jamais par la main du CSM (ses événements, sa description, sa pause et sa'
      + ' reprise restent les vôtres)',
  },
  update_email_account: reserve('boite', 'account_id', CHEMIN_CSM.boitesEmail, 'list_email_accounts', 'Modifier',
    'son nom, l’adresse d’envoi, le serveur et le mot de passe se changent là, jamais dans cette conversation'),
  // Brancher un outil : la fenêtre du tiers, ou une clé, que la personne saisit elle-même.
  connect_shopify: creation('shopify', 'Brancher la boutique', 'get_shopify_state',
    'd’abord l’adresse de la boutique, l’identifiant et le secret de son app, et l’attestation à cocher, ce bouton en dernier ; la carte donne le pas à pas'),
  connect_woocommerce: creation('woocommerce', 'Brancher la boutique', 'get_woocommerce_state',
    'd’abord l’adresse de la boutique, ce bouton en dernier ; son WordPress s’ouvre, elle s’y connecte en administrateur et clique « Approuver »'),
  connect_klaviyo: creation('klaviyo', 'Brancher Klaviyo', 'get_klaviyo_state',
    'd’abord une clé privée créée dans Klaviyo, collée là, et l’attestation à cocher, ce bouton en dernier ; la carte lie le guide ; « Remplacer la clé » si'
      + ' Klaviyo a refusé la précédente ; un compte déjà branché ne montre plus ce bouton'),
  connect_hubspot: creation('hubspot', 'Connecter HubSpot', 'get_hubspot_state',
    'la fenêtre de HubSpot s’ouvre, un administrateur du portail y accepte les accès ; un portail déjà relié ne montre plus ce bouton'),
  connect_rcs_channel: creation('rcs', 'Activer le RCS', 'get_rcs_channel',
    'sur la carte « Canal RCS » de l’Accueil, puis la clé du canal, donnée par le fournisseur RCS ; un canal actif ne montre plus ce bouton'),
  connect_channel: creation('chaine', 'Saisissez ses identifiants', 'get_channel_state',
    'l’organisation, la chaîne, la clé d’API et le secret ; « Changer les identifiants » si la chaîne est déjà connectée'),
  disconnect_rcs_channel: debranchement('rcs', 'Couper', 'get_rcs_channel',
    'l’interrupteur du canal RCS, sur l’Accueil, puis « Couper » dans la fenêtre qui s’ouvre ; sa clé s’oublie, et plus aucun message RCS ne part'),
  delete_campaign: {
    libelle: 'Supprimer', objet: 'campagne_supprimer', ecran: CHEMIN_CSM.campagnes, cle: (args) => uuid(args.campaign_id),
    lecture: 'list_campaigns',
    note: 'seul un brouillon jamais envoyé porte ce bouton ; une campagne qui a envoyé s’archive, ce que vous pouvez faire vous-même (archive_campaign)',
  },
  delete_saved_segment: {
    // Le bouton n'apparaît qu'une fois le segment appliqué : la page l'applique d'elle-même (`?segment=`).
    libelle: 'Supprimer', objet: 'segment_supprimer', ecran: CHEMIN_CSM.contacts, cle: (args) => uuid(args.saved_segment),
    lecture: 'list_saved_segments', note: 'le segment part pour toute l’équipe ; aucun contact n’est touché',
  },
  delete_tag: {
    libelle: 'Supprimer', objet: 'etiquette_supprimer', ecran: CHEMIN_CSM.etiquettes, cle: (args) => etiquette(args.tag),
    lecture: 'list_tags', note: 'l’étiquette part de tous les contacts qui la portent, sans retour',
  },
  // 🔴 L'arrêt définitif d'une campagne au fil de l'eau : sans retour, et la console le fait confirmer. La pause, la
  // déprogrammation et la reprise de `control_campaign` restent dans la main du CSM.
  control_campaign: {
    libelle: 'Arrêter', objet: 'campagne_arreter', ecran: CHEMIN_CSM.campagnes, cle: (args) => uuid(args.campaign_id),
    lecture: 'list_campaigns', seulement: { argument: 'action', valeur: 'stop' },
    raison: 'avec `action: stop`, arrête pour de bon une campagne au fil de l’eau, sans retour, ce que la console fait'
      + ' confirmer : jamais par la main du CSM (la pause, la déprogrammation et la reprise restent les vôtres)',
    note: 'seule une campagne au fil de l’eau, en cours ou en pause, porte ce bouton ; l’arrêt est définitif (elle ne prend'
      + ' plus aucun arrivant, son historique reste) ; une autre campagne se met en pause, ce que vous pouvez faire vous-même',
  },
  // Un secret ou un accès : la personne le crée, dans la console (essai 417).
  create_webhook_endpoint: creation('webhook_sortant', 'Créer l’adresse', 'list_webhook_endpoints',
    'd’abord une adresse en https et les événements à lui envoyer, ce bouton en dernier ; le secret de signature ne s’affiche qu’une fois, sur cet écran, jamais dans cette conversation'),
  create_api_key: creation('cle_api', 'Créer la clé', 'list_api_keys',
    'd’abord un nom et des droits, ce bouton en dernier ; la clé ne s’affiche qu’une fois, sur cet écran, jamais dans cette conversation'),
  invite_member: creation('membre', 'Inviter', 'list_members', 'd’abord son e-mail et son rôle, ce bouton en dernier ; il reçoit un e-mail pour rejoindre l’espace'),
  create_mcp_server: creation('serveur_mcp', 'Déclarer un serveur MCP', 'list_mcp_servers',
    'ce bouton d’abord, puis son nom, son adresse et sa clé, qui se colle sur cet écran, jamais dans cette conversation'),
  // Écrire à un contact (demande de Julien du 2026-12-09) : la personne envoie, dans l'Inbox.
  send_message: {
    libelle: 'Joindre un fichier', objet: 'conversation_joindre', ecran: CHEMIN_CSM.inbox, cle: (args) => uuid(minuscules(args.conversation_id)),
    lecture: 'list_conversations', raison: ECRIT_A_UN_CONTACT,
    note: `le trombone, à gauche de la barre de réponse : une image JPEG ou PNG, une vidéo MP4 ou un PDF, pris sur l’ordinateur ou dans`
      + ` la médiathèque, sa légende, puis « Envoyer » ; un numéro de l’application WhatsApp Business n’envoie d’ici que du texte ;`
      + ` ${FENETRE_DE_LA_REPONSE}`,
  },
  reply_in_open_window: {
    libelle: 'Envoyer', objet: 'conversation_repondre', ecran: CHEMIN_CSM.inbox, cle: (args) => uuid(minuscules(args.conversation_id)),
    lecture: 'list_conversations', raison: ECRIT_A_UN_CONTACT,
    note: `le texte à y coller, que vous lui écrivez ici ; un message à boutons part par un scénario (send_scenario_to_contact) ; ${FENETRE_DE_LA_REPONSE}`,
  },
  delete_meta_agent_faq: suppressionDeLAgentMeta('faq', 'faq_id', 'list_meta_agent_faq',
    'la question et sa réponse partent de chez Meta sans retour, et l’agent ne s’en sert plus aussitôt'),
  delete_meta_agent_skill: suppressionDeLAgentMeta('skill', 'skill_id', 'list_meta_agent_skills',
    'la consigne part de chez Meta sans retour, et l’agent ne l’applique plus aussitôt'),
  delete_meta_agent_interactive_message: suppressionDeLAgentMeta('message', 'message_id', 'list_meta_agent_interactive_messages',
    'le message part de chez Meta sans retour ; pour l’arrêter seulement, vous pouvez le désactiver vous-même (update_meta_agent_interactive_message)'),
  delete_meta_agent_website: suppressionDeLAgentMeta('website', 'website_id', 'list_meta_agent_websites',
    'l’agent ne se sert plus de ce site', 'Retirer'),
  delete_meta_agent_file: suppressionDeLAgentMeta('file', 'file_id', 'list_meta_agent_files',
    'l’agent ne se sert plus de ce document, que Meta ne rend pas'),
  delete_meta_agent_tool: suppressionDeLAgentMeta('outil', 'tool_id', 'list_meta_agent_tools',
    'l’agent ne peut plus s’en servir aussitôt, et Meta le supprime au prochain envoi des outils'),
  // HubSpot, Shopify, WooCommerce et Klaviyo (lot 10).
  delete_hubspot_line: {
    libelle: 'Supprimer', objet: 'hubspot_automation_supprimer', ecran: CHEMIN_CSM.automationsHubspot,
    cle: (args) => uuid(minuscules(args.line_id)), lecture: 'list_hubspot_lines',
    note: 'ses parcours en cours s’arrêtent, et son scénario n’est plus proposé nulle part ; pour l’arrêter seulement, vous'
      + ' pouvez l’éteindre vous-même (set_hubspot_line)',
  },
  disconnect_shopify: debranchement('shopify', 'Débrancher', 'get_shopify_state',
    'plus aucun message de la boutique ne part, et ses parcours en cours s’arrêtent'),
  disconnect_woocommerce: debranchement('woocommerce', 'Débrancher', 'get_woocommerce_state',
    'ses messages s’éteignent ; les contacts et les commandes restent'),
  disconnect_klaviyo: debranchement('klaviyo', 'Débrancher', 'get_klaviyo_state',
    'sa clé et les segments suivis s’effacent, plus rien ne se synchronise ; les contacts déjà importés restent'),
  disconnect_hubspot: debranchement('hubspot', 'Déconnexion complète', 'get_hubspot_state',
    'l’interrupteur de la synchro, sur l’Accueil, ouvre la fenêtre qui porte ce bouton (synchro en pause ou espace sans numéro,'
      + ' le bouton est sur la carte) ; tous les numéros de l’espace cessent de se synchroniser. Pour une pause seulement, vous'
      + ' pouvez la mettre vous-même (set_hubspot_sync)'),
  // L'agent IA, les connecteurs, les webhooks sortants, l'équipe, le widget, le numéro et la chaîne (lot 11).
  delete_agent: suppression('agent', 'agent_id', CHEMIN_CSM.agents, 'list_agents',
    'ses conversations, ses outils et sa connaissance partent avec lui, sans retour, et les blocs de scénario qui s’en servent'
      + ' ne répondent plus ; pour l’arrêter seulement, vous pouvez le désactiver vous-même (activate_agent)'),
  delete_agent_action: {
    libelle: 'Supprimer', objet: 'objet_supprimer', ecran: CHEMIN_CSM.agents, lecture: 'get_agent',
    note: 'une croix, au bout de la ligne de l’action ; son historique part avec elle, et une automation qui partait d’elle ne part plus',
    cle: (args) => {
      const [a, o] = [uuid(minuscules(args.agent_id)), uuid(minuscules(args.action_id))];
      return a === null || o === null ? null : cleDObjetASupprimer('action', cleDOutilDAgent(a, o));
    },
  },
  delete_connector_system: suppression('systeme', 'system_id', CHEMIN_CSM.connecteurs, 'list_connector_systems',
    'sa clé part avec lui, sans retour ; refusé tant qu’un outil actif d’un agent ou un appel enregistré en dépend'),
  delete_connector_call: suppression('appel', 'call_id', CHEMIN_CSM.connecteurs, 'list_connector_calls',
    'sans retour ; le bouton reste grisé tant qu’un agent ou un scénario s’en sert'),
  delete_mcp_server: suppression('serveur', 'server_id', CHEMIN_CSM.connecteursMcp, 'list_mcp_servers',
    'ses outils importés et leurs réglages partent avec lui, sans retour ; refusé tant qu’un agent a un de ses outils actif'),
  delete_webhook_endpoint: suppression('adresse', 'adresse_id', CHEMIN_CSM.adressesSortantes, 'list_webhook_endpoints',
    'son journal part avec elle, et plus aucun événement ne lui est envoyé ; le bouton « Mettre en pause », à côté, l’arrête sans la perdre'),
  delete_group: suppression('groupe', 'group_id', CHEMIN_CSM.equipe, 'list_groups',
    'ses conversations sans agent reviennent dans les non affectées ; ses membres gardent les leurs'),
  delete_email_account: suppression('boite', 'account_id', CHEMIN_CSM.boitesEmail, 'list_email_accounts',
    'les scénarios qui envoient par elle restent enregistrés mais n’envoient plus rien'),
  delete_widget: suppression('widget', 'widget_id', CHEMIN_CSM.widgets, 'list_widgets',
    'la bulle disparaît du site, sans retour ; pour l’éteindre seulement, vous pouvez le faire vous-même (update_widget, actif: false)'),
  disconnect_number: debranchement('numero', 'Déconnecter le numéro', 'get_disconnection_impact',
    'le numéro quitte l’espace pour de bon et ses conversations s’effacent ; pour couper les messages sans rien perdre, vous'
      + ' pouvez préparer un numéro délié (set_number_link)'),
  disconnect_channel: debranchement('chaine', 'Débrancher', 'get_channel_state',
    'l’interrupteur de la carte de la chaîne, sur l’Accueil, puis « Débrancher » dans la fenêtre qui s’ouvre ; ses identifiants s’oublient ; les liens et les publications déjà parties gardent leurs boutons'),
};

/**
 * Les exclusions sans bouton à entourer, chacune avec sa raison. 🔴 Toute autre exclusion en a un (`tests/csm-cibles.test.ts`) :
 * trente-quatre en manquaient sans que rien ne le dise (2026-12-24).
 */
export const EXCLUSIONS_SANS_BOUTON: Readonly<Record<string, string>> = {
  start_whatsapp_connection: 'le numéro se branche sur la page « Connecter WhatsApp », que le CSM ouvre et mène question par question (objet `tunnel`)',
  watch_whatsapp_connection: 'l’attente de ce même branchement : la page transmet elle-même chaque étape au CSM',
  wait_for_messages: 'l’attente d’un message reçu sert une IA sans écran : dans la console, l’Inbox montre déjà chaque message qui arrive',
};

/**
 * Un appel d'un outil permis que ses ARGUMENTS rendent sans retour (`seulement` de `BOUTONS_DES_EXCLUSIONS` : l'arrêt
 * d'une campagne) : refusé comme une exclusion, jamais appelé, en console comme en suivi.
 */
export function exclusionParSesArguments(outil: string, args: Record<string, unknown>): boolean {
  const b = Object.hasOwn(BOUTONS_DES_EXCLUSIONS, outil) ? BOUTONS_DES_EXCLUSIONS[outil] : undefined;
  return b?.seulement !== undefined && args[b.seulement.argument] === b.seulement.valeur;
}

/** Ce que le refus d'une exclusion montre : l'écran et le bouton, le lien à écrire (`null` sans objet lisible), et le bouton. */
export interface BoutonMontre {
  cible: CibleConsole;
  lien: string | null;
  bouton: BoutonDExclusion;
}

/**
 * Le bouton de cette exclusion pour cet appel, ou `null` : une exclusion sans bouton (`EXCLUSIONS_SANS_BOUTON`), ou
 * l'appel d'un outil permis que ses arguments ne rendent pas sans retour (une pause n'a pas de bouton d'exclusion).
 */
export function boutonDeLExclusion(outil: string, args: Record<string, unknown>): BoutonMontre | null {
  // `send_message` sans fichier (un texte, des boutons) se fait dans la barre de réponse : le trombone serait le mauvais endroit.
  if (outil === 'send_message' && !TYPES_DU_TROMBONE.has(lu(args, 'message', 'type'))) return boutonDeLExclusion('reply_in_open_window', args);
  const base = Object.hasOwn(BOUTONS_DES_EXCLUSIONS, outil) ? BOUTONS_DES_EXCLUSIONS[outil] : undefined;
  if (base === undefined) return null;
  if (base.seulement !== undefined && !exclusionParSesArguments(outil, args)) return null;
  const bouton = base.libelleSelon === undefined ? base : { ...base, libelle: base.libelleSelon(args) };
  const c = bouton.cle(args);
  return c === null
    ? { cible: page(bouton.ecran), lien: null, bouton }
    : { cible: OBJETS_CSM[bouton.objet].cible(c), lien: `objet:${bouton.objet}:${c}`, bouton };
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
