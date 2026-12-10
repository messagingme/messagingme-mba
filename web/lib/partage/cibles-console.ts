import { repereCsm } from './reperes-csm';

/**
 * CE QUE LA CONSOLE ENTOURE QUAND LE CSM A FAIT QUELQUE CHOSE (lot 4 du CSM virtuel, livraison 4.4 c). La règle, de Julien
 * à l'essai 369 : « quand l'agent fait quelque chose, il doit ouvrir l'écran où ça se fait et highlighter le plus
 * possible » (l'objet, sinon sa section, sinon la page), étape par étape.
 *
 * Partagé par l'API (la cible de chaque outil d'écriture, `src/csm/console/cibles.ts`) et la console (les pages qui
 * portent ces `data-testid`, le panneau qui suit un lien `[phrase](objet:type:id)` du texte du CSM). 🔴 UNE SEULE FONCTION
 * CONSTRUIT CHAQUE `data-testid` : la page l'emploie, la table aussi, ils ne divergent pas ; `tests/csm-cibles.test.ts`
 * exige que chaque entrée soit employée par la console. ⚠️ Une valeur déjà visée par les e2e (`numero-card`,
 * `workflow-canevas`…) GARDE sa valeur : seule la façon de l'écrire change.
 */

/** Un identifiant d'objet en uuid : seul accepté dans un lien du texte du CSM. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const estIdCsm = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/**
 * Une clé d'objet qui n'est pas un uuid (le code public d'un widget, le nom et la langue d'un modèle, la clé d'un champ,
 * l'identifiant Meta d'un formulaire) : lettres, chiffres, `_` et `-`, rien qui sorte d'un sélecteur ni d'une adresse.
 */
const SURE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
export const estCleSure = (v: unknown): v is string => typeof v === 'string' && SURE.test(v);

/** Les onglets de la fiche d'un agent IA, tels que son adresse les nomme (`/agents?id=…&tab=…`). */
export type OngletAgentCsm =
  | 'construction' | 'identite' | 'objectif' | 'connaissance' | 'outils' | 'perimetre' | 'modele' | 'historique' | 'tester';

/** Les `data-testid` que la console porte pour le CSM : une entrée par élément, employée par la page ET par la table. */
export const TESTID_CSM = {
  /** La ligne d'un agent IA, dans la liste des agents. */
  agentLigne: (id: string): string => `agent-ligne-${id}`,
  /**
   * Le contenu de l'onglet ouvert de la fiche d'un agent IA. 🔴 Chaque cible NOMME son objet (relecture de la 4.4 c) : la
   * fiche d'un autre agent ouverte au même onglet ne doit pas être entourée à sa place.
   */
  agentContenu: (id: string, onglet: OngletAgentCsm): string => `agent-contenu-${id}-${onglet}`,
  /** L'état d'un agent IA et son bouton d'activation, dans l'en-tête de sa fiche. */
  agentActivation: (id: string): string => `agent-activation-${id}`,
  /** La ligne d'un scénario, dans la liste des scénarios. */
  scenarioLigne: (id: string): string => `scenario-ligne-${id}`,
  /** La ligne d'une automation. */
  automationLigne: (id: string): string => `automation-ligne-${id}`,
  /** La ligne d'un webhook entrant. */
  webhookLigne: (id: string): string => `webhook-ligne-${id}`,
  /** La carte d'un formulaire WhatsApp (son identifiant chez Meta). */
  formulaireCarte: (id: string): string => `formulaire-carte-${id}`,
  /** La carte d'un widget, par son code public. */
  widgetCarte: (code: string): string => `widget-${code}`,
  /** La ligne d'un modèle de message, par son nom et sa langue (un modèle en attente n'a pas encore d'identifiant Meta). */
  modeleLigne: (nom: string, langue: string): string => `modele-ligne-${nom}-${langue}`,
  /** La ligne d'un champ de fiche, par sa clé. */
  champLigne: (cle: string): string => `champ-ligne-${cle}`,
  /** La ligne d'un contact, et la liste des contacts. */
  contactLigne: (id: string): string => `contact-ligne-${id}`,
  contactsListe: 'contacts-liste',
  /** Un système des connecteurs, sa ligne, son détail et ses appels. */
  connecteurSysteme: (id: string): string => `source-cadre-${id}`,
  /** L'en-tête d'une conversation ouverte de l'Inbox (qui la tient). */
  conversationEntete: (id: string): string => `conversation-entete-${id}`,
  /** La carte du numéro WhatsApp de l'Accueil, quand l'espace en a un. */
  carteNumero: 'numero-card',
  /** La carte de l'agent de Meta de l'Accueil, son interrupteur compris. */
  carteAgentMeta: 'settings-card',
  /** Les horaires d'ouverture, dans les Paramètres. */
  horaires: 'param-hours',
  /** Les étapes du branchement du numéro. */
  tunnelNumero: 'tunnel-numero',
  /** Le passage à une offre supérieure, dans l'Offre. */
  passerAuPro: 'offre-passer',
} as const;

/** Les `data-testid` des zones de la carte des repères que les cibles reprennent (vérifiés par `csm-reperes.test.ts`). */
export const TESTID_DES_REPERES = {
  boutonDuOui: repereCsm('mettre_en_ligne')!.testid,
  quiRepond: repereCsm('choisir_repondeur')!.testid,
  activerNumero: repereCsm('activer_numero')!.testid,
} as const;

/** Où le CSM emmène, et ce qu'il y entoure (`null` : la page seule, rien de plus précis ne s'y désigne). */
export interface CibleConsole {
  chemin: string;
  testid: string | null;
}

const enc = encodeURIComponent;
/** La page du oui : un chemin seul, que le contrôle du vouvoiement ne prend pas pour l'impératif « mets-en ». */
const PAGE_DU_OUI = '/mise-en-ligne';

/** Les adresses de la console que les cibles ouvrent ; un identifiant y entre encodé. */
export const CHEMIN_CSM = {
  accueil: '/accueil',
  agents: '/agents',
  agent: (id: string, onglet?: OngletAgentCsm): string => `/agents?id=${enc(id)}${onglet === undefined ? '' : `&tab=${onglet}`}`,
  scenarios: '/workflows',
  miseEnLigne: (id: string): string => `${PAGE_DU_OUI}?id=${enc(id)}`,
  automations: '/automations',
  webhooks: '/webhooks',
  formulaires: '/flows',
  widgets: '/widgets',
  modeles: '/templates',
  champs: '/fields',
  contacts: '/contacts',
  connecteurs: '/connecteurs',
  inbox: '/inbox',
  conversation: (id: string): string => `/inbox?c=${enc(id)}`,
  parametres: '/parametres',
  numero: '/connecter-whatsapp',
  offre: '/offre',
} as const;

/**
 * Les objets que le CSM nomme dans son texte, `[phrase](objet:type:id)` (un uuid seul), et ce que chacun désigne : la
 * consigne les liste d'ici (`quoi`), le panneau les ouvre et les entoure d'ici (`cible`).
 */
export const OBJETS_CSM = {
  agent: {
    quoi: 'un agent IA, sa ligne dans la liste des agents',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.agents, testid: TESTID_CSM.agentLigne(id) }),
  },
  scenario: {
    quoi: 'un scénario, sa ligne dans la liste des scénarios',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.scenarios, testid: TESTID_CSM.scenarioLigne(id) }),
  },
  automation: {
    quoi: 'une automation, sa ligne dans la liste des automations',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.automations, testid: TESTID_CSM.automationLigne(id) }),
  },
  webhook: {
    quoi: 'un webhook entrant, sa ligne dans la liste des webhooks',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.webhooks, testid: TESTID_CSM.webhookLigne(id) }),
  },
  connecteur: {
    quoi: 'un système des connecteurs API, son cadre dans la liste des connecteurs',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.connecteurs, testid: TESTID_CSM.connecteurSysteme(id) }),
  },
  contact: {
    quoi: 'un contact, sa ligne dans la liste des contacts',
    cible: (id: string): CibleConsole => ({ chemin: CHEMIN_CSM.contacts, testid: TESTID_CSM.contactLigne(id) }),
  },
} as const satisfies Readonly<Record<string, { quoi: string; cible: (id: string) => CibleConsole }>>;

export type TypeObjetCsm = keyof typeof OBJETS_CSM;

/** Une zone que le panneau sait entourer : sa page (`null` : celle qui est ouverte), son élément, et si c'est un objet. */
export interface ZoneCsm {
  chemin: string | null;
  testid: string;
  /** Un objet vit à une adresse PRÉCISE (sa requête comprise) ; une zone, sur le chemin de son écran. */
  objet: boolean;
}

const CLE_OBJET = /^objet:([a-z]+(?:_[a-z]+)*):(.+)$/;

/**
 * La zone d'une clé de lien du texte du CSM : un repère (`choisir_repondeur`, `web/lib/partage/reperes-csm.ts`) ou un
 * objet (`objet:agent:<uuid>`), ou `undefined` (une clé inconnue, un type inconnu, un identifiant qui n'est pas un uuid :
 * le libellé reste du texte).
 */
export function zoneCsm(cle: string): ZoneCsm | undefined {
  const m = CLE_OBJET.exec(cle);
  if (m !== null) {
    const type = m[1]!;
    const id = m[2]!;
    if (!Object.hasOwn(OBJETS_CSM, type) || !estIdCsm(id)) return undefined;
    const c = OBJETS_CSM[type as TypeObjetCsm].cible(id);
    return c.testid === null ? undefined : { chemin: c.chemin, testid: c.testid, objet: true };
  }
  const r = repereCsm(cle);
  return r === undefined ? undefined : { chemin: r.chemin, testid: r.testid, objet: false };
}
