import type { FicheAgentContenu } from '../fiche';
import { donneesPermises } from '../../../web/lib/partage/donnees-agent';

/**
 * L'ordre du jour de l'entretien, et qui le conduit : le serveur, pas le modèle. Le modèle formule la
 * question qu'on lui désigne et extrait la réponse.
 *
 * 1. Un point n'est couvert que s'il a été posé au client (`poses`), pas parce que le modèle prétend en
 *    connaître la réponse. Une réponse donnée d'avance est gardée, et se fait confirmer en une phrase.
 * 2. Certains points n'existent que si une réponse les fait exister : répondre « l'agent le fait tout seul »
 *    à une bascule ouvre la question du moyen, et l'entretien ne peut pas se terminer sans.
 *
 * Chaque point correspond à ce qu'il faut savoir pour écrire la fiche sans rien inventer.
 */

/**
 * Ce que l'agent fait au moment d'une bascule. Énumération fermée, lue par le serveur pour décider s'il
 * reste une question à poser. `continuer` est une réponse complète : sans elle, le modèle inventerait une
 * action pour un moment qui n'en demande aucune.
 */
export const ACTIONS = ['scenario', 'outil_api', 'outil_mcp', 'humain', 'continuer', 'autre'] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * Le questionnaire montré au client pour une bascule, un choix par ligne. `humain` et `continuer` restent
 * proposés : sans eux, le client ne pourrait pas dire « rien de spécial », et une action serait inventée.
 */
export const CHOIX_ACTION: ReadonlyArray<{ action: Action; libelle: string }> = [
  { action: 'scenario', libelle: 'créer et lancer un scénario' },
  { action: 'outil_api', libelle: 'appeler un outil branché par API (un connecteur que vous avez déclaré)' },
  { action: 'outil_mcp', libelle: 'appeler un outil branché par MCP (un serveur MCP que vous avez déclaré)' },
  { action: 'humain', libelle: 'passer la main à un humain' },
  { action: 'continuer', libelle: 'rien de particulier, il continue simplement à répondre' },
  { action: 'autre', libelle: 'autre chose' },
];

/** Les actions qui appellent un moyen concret. `humain` a son propre point, `continuer` ne demande rien. */
const DEMANDE_UN_MOYEN = new Set<Action>(['scenario', 'outil_api', 'outil_mcp', 'autre']);

/**
 * Ce qui est réellement branché, au moment où on pose la question : la conversation ne peut pas se conclure
 * sur un moyen qui n'existe pas. Des listes distinctes, parce que chaque situation appelle une réponse
 * différente.
 */
export interface Inventaire {
  /** Les scénarios EN LIGNE de l'espace, par leur nom : la question du moyen d'un moment « scénario » les liste
   *  (Julien, 2026-10-12 : il devait taper le nom de mémoire). Absent = aucun. */
  scenarios?: string[];
  /** Les outils de connecteur déjà branchés sur cet agent : appelables aujourd'hui. */
  outilsApi: string[];
  /** Les systèmes déclarés dans l'espace mais pas branchés sur cet agent : à relier (geste d'administrateur).
   *  Les taire ferait dire « rien n'existe » à un client qui a déclaré son ERP. */
  systemesApi: string[];
  /** Les serveurs MCP déclarés dans l'espace, mais dont aucun outil n'est encore branché sur cet agent. */
  mcp: string[];
  /** Les outils MCP déjà branchés sur cet agent, par leur nom exposé : séparés des connecteurs API, pour ne
   *  pas promettre un appel API sur un outil MCP. */
  outilsMcp: string[];
  /** Les intégrations qui écrivent sur les fiches clients (`pointDonneesClient`). Absent = aucune. */
  integrations?: IntegrationsFiche;
}

/**
 * Les intégrations branchées dont la fiche client reçoit des données que l'agent peut lire (`mba_lire_contact`,
 * 2026-11-23).
 */
export interface IntegrationsFiche {
  /** Une boutique Shopify branchée (non coupée) : les commandes du contact et le lien de suivi de son dernier colis. */
  shopify: boolean;
  /**
   * Les champs HubSpot importés sur les fiches (Tools > Intégrations), par leur clé de fiche (`hs_contact_…`,
   * `hs_deal_…`, `hs_calc_…`) et leur libellé. La clé est ce que l'agent lit dans la fiche, le libellé ce qu'on dit au
   * client. Vide : rien d'importé.
   */
  hubspot: Array<{ cle: string; libelle: string }>;
}

export const INVENTAIRE_VIDE: Inventaire = { outilsApi: [], systemesApi: [], mcp: [], outilsMcp: [] };

/** Combien de scénarios la question du moyen nomme ; au-delà, « et N autres ». */
export const MAX_SCENARIOS_LISTES = 15;
/** La longueur d'un nom de scénario dans cette question : un nom de l'espace est un texte libre. */
const MAX_NOM_SCENARIO_LISTE = 80;

/** Une énumération lisible, « a, b et c ». */
function enumerer(noms: readonly string[]): string {
  if (noms.length <= 1) return noms[0] ?? '';
  return `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
}

/** Le questionnaire, tel qu'il part dans le prompt et dans la question de repli. */
export function questionnaireAction(moment: string): string {
  const lignes = CHOIX_ACTION.map((c, i) => `${i + 1}) ${c.libelle}`).join('\n');
  return [`Quand ${moment}, que doit faire l’agent ?`, lignes].join('\n');
}

export interface Point {
  code: string;
  /**
   * Ce dont parle le point, en quelques mots, pour la relance qui fait CONFIRMER une réponse déjà notée
   * (`questionDeRelance`) : « J'ai déjà noté, pour <sujet> : … ». Reposer la question entière à quelqu'un qui y a
   * répondu lui fait dire « je t'ai déjà dit » (Julien, 2026-11-23).
   */
  sujet: string;
  /** Ce que l'assistant doit avoir obtenu. Part dans le prompt, telle quelle. */
  aObtenir: string;
  /**
   * La question, telle qu'on la poserait : le modèle la reformule, et le serveur la pose lui-même quand le
   * modèle a rendu un message qui n'interroge rien. Sans ce repli, l'entretien s'arrêterait sur un accusé de
   * réception.
   */
  question: string;
  /** Possibilités à montrer au client pour qu'il tranche au lieu de rédiger : des exemples à transposer dans
   *  son métier, jamais un menu à réciter. */
  pistes?: string[];
  /** Ce point collecte une liste de moments, et chaque moment ouvre ensuite ses propres questions : autant de
   *  moments que le client en cite, chacun avec son action. */
  collecteDesMoments?: true;
}

/**
 * L'ordre du jour, de la substance vers la surface : on ne demande le ton et l'identité qu'une fois qu'on
 * sait ce que l'agent fait. `tests/agent-setup-agenda.test.ts` tient l'invariant que chaque point a quelque
 * part où ranger sa réponse.
 */
export const AGENDA: Point[] = [
  {
    code: 'mission',
    sujet: 'le but de votre agent',
    question: 'Au-delà de répondre aux questions, quel est le but de votre agent ?',
    aObtenir: 'ce que l’agent est là pour faire, au-delà de répondre',
    pistes: ['répondre et orienter', 'qualifier une demande', 'prendre un rendez-vous', 'faire un suivi de commande'],
  },
  {
    code: 'perimetre',
    sujet: 'ce qu’il ne doit jamais dire ni faire',
    question: 'Y a-t-il des choses dont il ne doit jamais parler, ou qu’il ne doit jamais faire ?',
    aObtenir: 'ce dont il ne parle pas, ce qu’il ne fait jamais',
    pistes: ['rien de tarifaire', 'aucun engagement contractuel', 'pas de conseil technique'],
  },
  {
    code: 'connaissance',
    sujet: 'l’origine de ses réponses de fond',
    question: 'D’où viendront ses réponses de fond : des pages de votre site, un document que vous me joignez, des fiches que vous écrirez, ou rien pour l’instant ?',
    /** « Mon site » ne suffit pas : une source qu'on ne sait pas nommer laisse la base de connaissance vide. */
    aObtenir: 'D’OÙ viennent ses réponses de fond : une base de connaissance à remplir, des pages de son site '
      + 'à importer, un document qu’il va joindre, ou rien du tout (et alors l’agent transfère toute question de fond). '
      + 'S’il dit « mon site », DEMANDE-LUI L’ADRESSE EXACTE avant de passer au point suivant : sans elle, '
      + 'personne ne peut remplir sa base, et son agent transférera toutes les questions de fond',
    pistes: ['des pages de mon site', 'un document que je vous donne', 'je remplirai les fiches à la main', 'rien pour l’instant'],
  },
  {
    code: 'aboutissements',
    // 🔴 Une règle d'arrêt, c'est « l'agent s'arrête », FACULTATIVE (Julien, 2026-11-25) : passer la main et lancer un
    // scénario ont leurs outils. L'ancienne question (« une conversation réussie ») en faisait une condition de base.
    sujet: 'les cas où l’agent doit simplement s’arrêter',
    question: 'Y a-t-il un cas où votre agent doit simplement s’arrêter, sans passer la main ni lancer un scénario ? '
      + 'Par exemple si le client l’insulte. « Aucun » est une réponse valable.',
    aObtenir: 'les cas où l’agent doit simplement s’arrêter, une règle d’arrêt pour chacun ; JAMAIS un transfert à un '
      + 'humain (c’est l’outil « Passer la main ») ni un scénario (l’outil « Lancer un scénario »). « Aucun » est une '
      + 'réponse valable : alors aucune règle d’arrêt',
    pistes: ['si le client l’insulte', 'si la demande sort complètement du sujet', 'aucun'],
  },
  {
    code: 'bascules',
    sujet: 'les moments où il fait autre chose que répondre',
    question: 'À quels moments votre agent doit-il faire autre chose que répondre ? Citez-les, on les prendra un par un.',
    aObtenir: 'la LISTE des moments où il doit faire autre chose que répondre. Ne demande PAS encore ce qu’il '
      + 'y fait : on prendra chaque moment un par un juste après',
    pistes: ['le client veut prendre rendez-vous', 'il demande où vous êtes', 'il faut qualifier son besoin'],
    collecteDesMoments: true,
  },
  {
    /**
     * Le silence du contact est une fin de conversation comme une autre (`agents.inactivite_minutes`) : un
     * réglage qu'on ne demande jamais garde sa valeur d'usine chez tout le monde. Placé entre
     * `aboutissements` et `humain` : ce qui réussit, ce qui se passe sans réponse, puis qui reprend.
     */
    code: 'silence',
    sujet: 'le délai avant de clore une conversation sans réponse',
    // Julien, 2026-11-24 : « arrêter d'attendre, ça veut dire quoi ? ». On dit ce qui se passe au bout du délai.
    question: 'Si le client ne répond plus, au bout de combien de temps l’agent clôt-il la conversation ? Dans un '
      + 'scénario, le parcours continue alors par la sortie « Pas de réponse ».',
    aObtenir: 'au bout de combien de temps SANS réponse du contact l’agent clôt la conversation (dans un scénario, le '
      + 'parcours continue par la sortie « Pas de réponse »), EN MINUTES. Dis-le avec ces mots, jamais « arrêter d’attendre ». '
      + 'Convertis toi-même ce qu’il dit (« une demi-heure » = 30, « deux heures » = 120, « une journée » = 1440). '
      + 'Le maximum est 24 heures, soit 1440 minutes : s’il demande plus, dis-le et propose 1440',
    pistes: ['30 minutes', '2 heures', 'une demi-journée', '24 heures'],
  },
  {
    code: 'humain',
    sujet: 'le moment où un humain reprend la conversation',
    question: 'Quand un humain doit-il reprendre la conversation ? « Jamais » est une réponse valable.',
    aObtenir: 'quand un humain reprend la conversation ; « jamais » est une réponse valable',
    pistes: ['sur demande explicite', 'quand l’agent bloque', 'sur un sujet sensible', 'jamais'],
  },
  {
    code: 'identite',
    sujet: 'son nom et ses traits',
    question: 'Sous quel nom votre agent se présente-t-il, et quels traits doit-il avoir ?',
    aObtenir: 'sous quel NOM l’agent se présente au contact (ou aucun), et les deux ou trois traits qui le '
      + 'caractérisent',
    pistes: ['un prénom', 'le nom de la marque', 'aucun nom'],
  },
  {
    /**
     * Un seul point pour deux questions (annoncer, puis à quelle fréquence) : la seconde n'a de sens que si la
     * première est oui. Un point d'agenda est une unité de couverture, pas de phrase ; la relance ciblée est
     * dans `aObtenir`, comme pour `connaissance`.
     */
    code: 'annonce_ia',
    sujet: 'l’annonce qu’il est une IA',
    question: 'Votre agent doit-il annoncer qu’il est une IA ? Si oui, à chaque message ou une seule fois par conversation ?',
    aObtenir: 'SI l’agent annonce qu’il est une IA, et si oui À QUELLE FRÉQUENCE : à chaque message, ou une '
      + 'seule fois par conversation. S’il répond oui sans préciser, DEMANDE-LUI la fréquence avant de passer '
      + 'au point suivant : sans elle, on ne peut pas régler l’agent et il retombe sur « une fois par '
      + 'conversation », qui n’est peut-être pas ce qu’il veut. ⚠️ Ne cherche pas à le convaincre : informer '
      + 'l’interlocuteur relève de SA responsabilité de marque, pas de la nôtre, et « jamais » est une réponse '
      + 'parfaitement valable qu’on enregistre sans commenter',
    pistes: ['oui, une fois par conversation', 'oui, à chaque message', 'non, jamais'],
  },
  {
    code: 'ton',
    sujet: 'sa façon de parler',
    question: 'Comment doit-il parler : vouvoiement ou tutoiement, phrases courtes ou développées, emoji ou non ?',
    aObtenir: 'comment il parle : vouvoiement ou tutoiement, phrases courtes ou développées, emoji ou non',
    pistes: ['vouvoiement, phrases courtes, sans emoji', 'tutoiement, chaleureux', 'formel et détaillé'],
  },
];

const PAR_CODE = new Map(AGENDA.map((p) => [p.code, p]));

/**
 * 🔴 LE POINT DES DONNÉES DE LA FICHE (2026-11-23, décision de Julien) : n'existe que si une intégration écrit sur les
 * fiches clients, et sa question ne nomme QUE celles qui le font (`pointDonneesClient`). Hors de `AGENDA`, qui reste
 * l'ordre du jour de tous les espaces ; son code est connu partout où une réponse se range.
 */
export const CODE_DONNEES_CLIENT = 'donnees_client';
/** Le point après lequel il se pose : on vient de parler de l'origine des réponses de fond. */
const APRES_DONNEES_CLIENT = 'connaissance';
/** L'ordre dans lequel les réponses se rangent : celui de l'ordre du jour, le point conditionnel à sa place. */
const ORDRE_DES_CODES = AGENDA.flatMap((p) => (p.code === APRES_DONNEES_CLIENT ? [p.code, CODE_DONNEES_CLIENT] : [p.code]));

/** Les codes valables, pour l'énumération du schéma montré au modèle. */
export const CODES_POINTS = [...ORDRE_DES_CODES] as [string, ...string[]];
const CODES_CONNUS: ReadonlySet<string> = new Set(ORDRE_DES_CODES);

/** Combien de champs HubSpot la question nomme ; au-delà, « et N autres ». */
const CHAMPS_HUBSPOT_NOMMES = 6;

/** Un texte venu d'une intégration, ramené à une ligne courte avant d'entrer dans une consigne ou une description. */
const uneLigne = (t: string, max: number): string => t.replace(/\s+/g, ' ').trim().slice(0, max);

/** Les intégrations qui écrivent sur les fiches, nettoyées ; `null` s'il n'y en a aucune. */
function integrationsUtiles(inv: Inventaire): { shopify: boolean; hubspot: Array<{ cle: string; libelle: string }> } | null {
  const shopify = inv.integrations?.shopify === true;
  const hubspot = (inv.integrations?.hubspot ?? [])
    .map((c) => ({ cle: uneLigne(c.cle, 64), libelle: uneLigne(c.libelle, 60) }))
    .filter((c) => c.cle !== '' && c.libelle !== '');
  return shopify || hubspot.length > 0 ? { shopify, hubspot } : null;
}

/** « a, b et c », et « et N autres » au-delà de `CHAMPS_HUBSPOT_NOMMES`. */
function enumererBorne(noms: readonly string[]): string {
  const nommes = noms.slice(0, CHAMPS_HUBSPOT_NOMMES);
  const reste = noms.length - nommes.length;
  return `${enumerer(nommes)}${reste > 0 ? ` et ${reste} autre${reste > 1 ? 's' : ''}` : ''}`;
}

/**
 * La question des données de la fiche, ou `null` sans intégration qui en écrive. Elle ne parle QUE de ce qui est
 * branché : Shopify seul, HubSpot seul, ou les deux. C'est un oui ou un non (`MARQUE_OUI_OU_NON`), lu par le serveur ;
 * sur un oui, c'est le serveur qui pose l'outil (`outilLireFiche`).
 */
export function pointDonneesClient(inv: Inventaire): Point | null {
  const i = integrationsUtiles(inv);
  if (i === null) return null;
  const sources = [
    ...(i.shopify ? ['de Shopify : les commandes du client (paiement, produits, expédition) et le lien de suivi de son dernier colis'] : []),
    ...(i.hubspot.length > 0 ? [`de HubSpot : ${enumererBorne(i.hubspot.map((c) => c.libelle))}`] : []),
  ];
  const exemple = i.shopify
    ? 'répondre à « où en est ma commande ? » en donnant le lien de suivi'
    : 'personnaliser ses réponses avec ce que HubSpot sait du client';
  return {
    code: CODE_DONNEES_CLIENT,
    sujet: 'l’usage des données de la fiche client',
    question: `Vos fiches clients reçoivent des données ${sources.join(', et ')}. Votre agent doit-il s’en servir pour `
      + `répondre, par exemple pour ${exemple} ? ${MARQUE_OUI_OU_NON}`,
    /**
     * 🔴 Le modèle ne pose PAS l'outil : c'est le serveur qui le fait sur un oui (`outilLireFiche`), avec des mots
     * qu'il écrit lui-même. Laissé au modèle, un oui pouvait finir sans outil, ou avec un outil qui ne disait pas où
     * regarder (2026-11-23).
     */
    aObtenir: `OUI ou NON : l’agent doit-il lire la fiche du client pour répondre avec les données ${sources.join(', et ')}. `
      + `Termine ta question par « ${MARQUE_OUI_OU_NON} » : c’est à cette phrase que le serveur sait qu’elle a été posée, et `
      + 'c’est lui qui lit la réponse. Sur un oui, il active lui-même la lecture de la fiche, avec ses mots : ne propose pas '
      + '`lire_contact` pour ce point, et ne range rien dans `reponses` pour lui. Ne parle d’aucune intégration qui n’est pas '
      + 'nommée ici',
    pistes: ['oui', 'non'],
  };
}

/**
 * 🔴 LA PHRASE QUI DIT QUE LA QUESTION A ÉTÉ MONTRÉE. Le oui du client ne se lit qu'au tour qui suit un message de
 * l'assistant qui la porte : sinon, un « ok merci » écrit après « C'est enregistré » (un entretien fini, rouvert parce
 * qu'une intégration a été branchée depuis) passerait pour un oui à une question jamais posée.
 */
export const MARQUE_OUI_OU_NON = 'Répondez oui ou non.';

/** La dernière question de l'assistant porte-t-elle la marque du oui ou non ? Insensible à la casse et aux espaces. */
export function questionOuiOuNonMontree(dernierMessageAssistant: string): boolean {
  return /r[ée]pondez\s+oui\s+ou\s+non/i.test(dernierMessageAssistant);
}

/**
 * Un oui ou un non au début d'une réponse, ou `null` : la réponse du client au point des données de la fiche, lue
 * SANS le modèle (comme `actionChoisie`). `null` quand rien ne ressort : la question revient, plutôt que de deviner.
 */
export function ouiOuNon(texte: string): 'oui' | 'non' | null {
  const t = texte.trim().toLowerCase().replace(/[«»"“”]/g, '').trim();
  // Un chiffre SEUL : la liste des pistes, 1 = oui, 2 = non. Un nombre en tête d'une phrase ne décide rien.
  if (/^[12]\s*[).]?$/.test(t)) return t.startsWith('1') ? 'oui' : 'non';
  // Avant le « pas » du non : « pas de souci » est un oui.
  if (/^(pas de (souci|soucis|probl[eè]me)|sans probl[eè]me|je veux bien|pourquoi pas|ah oui|oh oui)\b/.test(t)) return 'oui';
  if (/^(non|nan|no|nope|pas|jamais|surtout pas|aucun|aucune)\b/.test(t)) return 'non';
  if (/^(oui|ouais|yes|ok|okay|d['’]accord|bien s[uû]r|volontiers|absolument|carr[ée]ment|tout [àa] fait|exactement|[ée]videmment|avec plaisir|parfait|super|go)\b/.test(t)) return 'oui';
  return null;
}

/**
 * 🔴 LE OUI OU LE NON DANS UN MESSAGE ENTIER, pas seulement à son début (Maison Saint-Honoré, 2026-11-24 : quatre
 * « Oui » jamais lus). Le client recopie souvent la question avant d'y répondre (« … Répondez oui ou non. => Oui »), ou
 * répond à deux questions d'un coup, une par ligne. Seul compte ce qui suit la DERNIÈRE marque recopiée ; le reste se
 * coupe aux lignes, aux flèches et aux points d'interrogation, et chaque morceau se lit par `ouiOuNon`. Un seul verdict
 * ou rien : un oui et un non dans le même message ne décident pas.
 */
export function reponseOuiOuNon(message: string): 'oui' | 'non' | null {
  const apres = message.split(/r[ée]pondez\s+oui\s+ou\s+non\s*\.?/i).pop() ?? '';
  const lus = new Set(apres.split(/\n|=>|->|→|\?/).map((m) => ouiOuNon(m)).filter((v) => v !== null));
  return lus.size === 1 ? [...lus][0]! : null;
}

/**
 * Le message du modèle sans ses questions : ce que le serveur garde quand il pose LA SIENNE à la place (le point des
 * données de la fiche). Une phrase qui porte un « ? », la marque, ou qui finit sur « : » (elle annonçait une question)
 * part ; l'accusé de réception reste. Deux questions dans un message, c'est une réponse qui n'en lit qu'une.
 */
export function sansSesQuestions(message: string): string {
  return message.split('\n')
    .map((ligne) => ligne.split(/(?<=[.!?…])\s+/)
      .filter((p) => !p.includes('?') && !questionOuiOuNonMontree(p) && !/:\s*$/.test(p))
      .join(' ').trimEnd())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * 🔴 LE MODÈLE ANNONCE-T-IL QUE L'AGENT EST FINI ? Seul le serveur sait si l'entretien est couvert : tant qu'un point
 * reste, « Votre agent est prêt ! » est faux, et le client attend un bouton qui ne viendra pas (Maison Saint-Honoré,
 * 2026-11-24). Une annonce de fin pendant l'entretien est remplacée par la question du serveur.
 */
export function annonceUneFin(message: string): boolean {
  // Une annonce est AFFIRMÉE et AU PRÉSENT : une question (« tout est réglé de ce côté ? ») ou un futur (« l'agent sera
  // configuré pour vouvoyer ») n'en est pas une. `\b` ignore les lettres accentuées (« configuré. » n'a pas de
  // frontière) : les bords se lisent en Unicode.
  return message.split(/(?<=[.!?…])\s+|\n/).filter((p) => !p.includes('?')).some((p) =>
    /(?<!\p{L})est\s+(maintenant\s+|désormais\s+|enfin\s+)?(prêt|prête|configuré|configurée|opérationnel|opérationnelle|terminé|finalisé)(?!\p{L})/iu.test(p)
    || /voici votre agent|c['’]est (tout bon|terminé|fini)|tout est (prêt|bon|réglé|en place)/i.test(p));
}

/**
 * 🔴 « JE CORRIGE » SANS RIEN PROPOSER (Maison Saint-Honoré, 2026-11-25) : le message et la proposition sont deux sorties
 * séparées du même appel, et le modèle peut annoncer un changement dans l'une en laissant l'autre vide. Le client croit
 * l'agent corrigé, rien n'est à enregistrer. Une annonce est AFFIRMÉE (phrase sans « ? », comme `annonceUneFin`) : « voulez-
 * vous que je modifie l'objectif ? » n'en est pas une.
 */
export function annonceUnChangement(message: string): boolean {
  return message.split(/(?<=[.!?…])\s+|\n/).filter((p) => !p.includes('?')).some((p) =>
    /(?<!\p{L})(je (corrige|modifie|change|ajoute|retire|supprime|remplace|rectifie|mets? à jour|intègre|l['’]ajoute|l['’]intègre)|j['’](ajoute|intègre|enlève|ai (bien )?(corrigé|modifié|ajouté|mis à jour|retiré|changé|intégré|remplacé))|c['’]est (corrigé|modifié|ajouté|mis à jour)|(cliquez|appuyez) (ensuite |maintenant )?sur « ?enregistrer)(?!\p{L})/iu.test(p));
}

/** Ce que le serveur dit à la place d'une annonce de changement qu'aucune proposition ne porte. */
export const RIEN_A_ENREGISTRER = 'Je n’ai finalement rien préparé de nouveau à enregistrer : ce que vous venez de demander n’est pas pris en compte. '
  + 'Redites-moi ce que vous voulez modifier, ou écrivez-le directement dans l’onglet « Objectif ».';

/** Ce que le serveur dit à la place d'une annonce de fin prématurée, avant sa question. */
export const PAS_ENCORE_FINI = 'Il me manque encore quelques réponses avant de vous montrer ce que j’ai compris.';

/** L'accord du client sur l'usage des données de la fiche, tel qu'il est rangé, ou `null` s'il n'a rien dit. */
export function accordDonneesClient(reponses: readonly Reponse[]): 'oui' | 'non' | null {
  const r = retenues(reponses).find((x) => x.point === CODE_DONNEES_CLIENT);
  return r ? ouiOuNon(r.valeur) : null;
}

/** Le handler de l'outil que le serveur pose sur un oui. */
export const HANDLER_LIRE_FICHE = 'lire_contact';
/** La clé du champ de fiche qui porte le lien de suivi Shopify (`CHAMP_LIEN_SUIVI`, `src/shopify/traitement.ts`). */
const CLE_LIEN_SUIVI = 'shopify_lien_suivi';

/**
 * 🔴 L'OUTIL « LIRE LA FICHE DU CONTACT » QUE LE SERVEUR POSE SUR UN OUI (décision de Julien du 2026-11-23). UN seul
 * outil, généraliste : il rend toute la fiche, et sa description sert de CARTE (quand l'appeler, où regarder pour quelle
 * question), écrite d'après ce qui est branché. Plusieurs outils de lecture ajouteraient des appels et un choix de plus
 * au modèle, sans rien lui apprendre. `null` sans intégration qui écrive sur les fiches.
 *
 * `lues` : ce que l'administrateur a coché (`donneesPermises`), vide = tout. Une donnée fermée n'est pas nommée : la carte
 * enverrait le modèle chercher ce que l'outil ne rend pas.
 */
export function outilLireFiche(inv: Inventaire, lues: readonly string[] = []): { handler: string; description: string; nePasUtiliser: string } | null {
  const i = integrationsUtiles(inv);
  if (i === null) return null;
  const p = donneesPermises(lues);
  const suivi = i.shopify && p.champ(CLE_LIEN_SUIVI);
  const commandes = i.shopify && p.commandes;
  const hubspot = i.hubspot.filter((c) => p.champ(c.cle));
  const sujets = [
    ...(suivi || commandes ? ['une commande, une livraison ou un colis'] : []),
    ...(hubspot.length > 0 ? ['son dossier ou son suivi'] : []),
  ];
  if (sujets.length === 0) return null;
  const pourLivraison = [
    ...(suivi ? [`le champ \`${CLE_LIEN_SUIVI}\` (le lien de suivi de son dernier colis, à donner tel quel)`] : []),
    ...(commandes ? ['dans `shopify.commandes`, la date d’expédition (`expediee_le`), la date de paiement et les produits'] : []),
  ];
  const ouRegarder = [
    ...(pourLivraison.length > 0 ? [`pour une livraison, ${pourLivraison.join(' et, ')}`] : []),
    ...(hubspot.length > 0
      ? [`les champs venus de HubSpot : ${enumererBorne(hubspot.map((c) => `\`${c.cle}\` (${c.libelle})`))}`]
      : []),
  ];
  return {
    handler: HANDLER_LIRE_FICHE,
    description: `À appeler AVANT de répondre à une question sur ${sujets.join(', ou sur ')}. La fiche rend ce que l’on sait `
      + `du client. Où regarder : ${ouRegarder.join(' ; ')}.`,
    nePasUtiliser: 'Ne jamais inventer une date, un statut ou un lien absent de la fiche : s’il n’y est pas, dis-le au '
      + 'client et propose de passer la main.',
  };
}

/** Le handler de l'outil « Passer la main à un humain ». */
export const HANDLER_PASSER_LA_MAIN = 'escalader';

/**
 * 🔴 « QUAND PASSER LA MAIN » DEVIENT L'OUTIL, PLUS UN CHAMP DE FICHE (2026-11-25, décision de Julien). La règle que le
 * modèle écrit pour le point `humain` (`fiche.reglesTransfert` de sa proposition, ignorée par le prompt depuis) devient
 * la description de l'outil « Passer la main », que le serveur pose et fait activer à l'enregistrement, comme la lecture
 * de la fiche. Une règle qui dit « jamais » ne pose rien. La clause « quand NE PAS l'appeler » existante est gardée.
 */
export function outilPasserLaMain(
  regle: string | undefined,
  existant: { nePasUtiliser: string } | undefined,
  nePasUtiliserParDefaut: string,
  borne: number,
): { handler: string; description: string; nePasUtiliser: string } | null {
  const texte = (regle ?? '').trim();
  if (texte === '' || /^(jamais|aucun transfert|ne (passe|transf[eè]re) jamais)\b/i.test(texte)) return null;
  return {
    handler: HANDLER_PASSER_LA_MAIN,
    description: texte.slice(0, borne),
    nePasUtiliser: existant?.nePasUtiliser ?? nePasUtiliserParDefaut,
  };
}

/** Une réponse retenue par l'assistant, rattachée à un point de l'ordre du jour. */
export interface Reponse {
  point: string;
  /** Ce que le client a dit, dans les mots de l'assistant. Vide = rien de retenu, donc rien de couvert. */
  valeur: string;
}

/**
 * Un moment où l'agent doit faire autre chose que répondre, et ce qu'il y fait. Une liste : deux moments
 * cités dans la même phrase ne doivent pas s'écraser.
 */
export interface Bascule {
  /** Le moment, dans les mots du client. Sert de clé (on apparie là-dessus) et d'intitulé de question. */
  moment: string;
  /** Ce que l'agent y fait. Absent = pas encore tranché, c'est la prochaine question. */
  action?: Action;
  /** Le moyen concret (quel scénario, quel connecteur, quoi d'autre). Absent quand l'action n'en demande pas. */
  moyen?: string;
}

/** L'état de l'entretien, tel que le serveur le tient. */
export interface EtatEntretien {
  /** Les points déjà posés au client. Un point jamais posé n'est jamais couvert, même répondu d'avance. */
  poses: string[];
  reponses: Reponse[];
  /** Les moments de bascule et leur traitement. Vide tant que le point `bascules` n'a rien donné. */
  bascules?: Bascule[];
  /** L'adresse du site retenue (`EntretienComplet.connaissanceUrl`), pour juger le point `connaissance`. */
  connaissanceUrl?: string;
}

/** Une réponse est retenue si elle porte un code connu et un contenu. Le reste vient d'un modèle, donc d'une
 *  source non fiable : inventer un code ne doit rien débloquer, et ne doit rien casser non plus. */
function retenues(reponses: readonly Reponse[]): Reponse[] {
  return reponses.filter((r) => CODES_CONNUS.has(r.point) && r.valeur.trim() !== '');
}

/** Les bascules réellement exploitables : un moment non vide. Le reste vient d'un modèle. */
function bascules(etat: EtatEntretien): Bascule[] {
  return (etat.bascules ?? []).filter((b) => b.moment.trim() !== '');
}

/** Codes des points engendrés par une bascule. L'index les rend stables tant que la liste ne se réordonne
 *  pas, ce que `fusionnerBascules` garantit (appariement par moment, ajout en fin). */
const codeAction = (i: number): string => `bascule_${i + 1}_action`;
const codeMoyen = (i: number): string => `bascule_${i + 1}_moyen`;

/** Le libellé d'une action, pour le prompt et l'écran. */
export function libelleAction(action: Action): string {
  return CHOIX_ACTION.find((c) => c.action === action)?.libelle ?? action;
}

/**
 * L'ordre du jour effectif : les points de base, plus deux points par bascule citée (que fait-on ? par quel
 * moyen ?), insérés après le point qui les a fait naître. L'entretien ne peut pas se terminer tant qu'il en
 * reste un ; le total grandit à mesure que le client cite des moments.
 */
export function agendaEffectif(etat: EtatEntretien, inv: Inventaire = INVENTAIRE_VIDE): Point[] {
  const liste = bascules(etat);
  const engendres: Point[] = [];
  liste.forEach((b, i) => {
    engendres.push({
      code: codeAction(i),
      sujet: `ce que fait l’agent quand « ${b.moment} »`,
      question: questionnaireAction(b.moment),
      aObtenir: `ce que l’agent fait quand « ${b.moment} », parmi les choix proposés`,
    });
    if (b.action && DEMANDE_UN_MOYEN.has(b.action)) {
      engendres.push({
        code: codeMoyen(i),
        sujet: `le moyen, quand « ${b.moment} »`,
        question: `Pour « ${b.moment} » : ${moyenDemande(b.action, inv)}`,
        aObtenir: `le moyen CONCRET pour « ${b.moment} » (${libelleAction(b.action)})`,
      });
    }
  });
  const donnees = pointDonneesClient(inv);
  const out: Point[] = [];
  for (const p of AGENDA) {
    out.push(p);
    if (p.code === APRES_DONNEES_CLIENT && donnees) out.push(donnees);
    if (p.collecteDesMoments) out.push(...engendres);
  }
  return out;
}

/**
 * La question du moyen, selon l'action choisie et l'inventaire réel : elle montre ce qui est branché, et
 * quand rien ne l'est, propose de changer d'action ou de décrire ce qu'il faudra brancher, pour que
 * l'entretien puisse toujours se terminer.
 */
function moyenDemande(action: Action, inv: Inventaire): string {
  if (action === 'scenario') {
    // Bornée : la liste part dans la consigne du tour, et un espace peut en avoir des dizaines ; un nom est un texte
    // libre de l'espace, ramené à une ligne et à une longueur raisonnable. Toujours une autre issue que la liste.
    const enLigne = (inv.scenarios ?? []).map((n) => n.replace(/\s+/g, ' ').trim().slice(0, MAX_NOM_SCENARIO_LISTE))
      .filter((n) => n !== '');
    const reste = enLigne.length - MAX_SCENARIOS_LISTES;
    const montres = reste > 0
      ? [...enLigne.slice(0, MAX_SCENARIOS_LISTES), reste === 1 ? '1 autre' : `${reste} autres`]
      : enLigne;
    return enLigne.length > 0
      ? `lequel doit-il lancer ? Vos scénarios en ligne : ${enumerer(montres)}. Ou décrivez ce qu’il devra faire.`
      : 'AUCUN scénario n’est en ligne dans votre espace : créez-le dans Scénario > Builder, ou décrivez ce qu’il devra '
        + 'faire, ou choisissez autre chose pour ce moment.';
  }
  if (action === 'outil_api') {
    if (inv.outilsApi.length > 0) {
      const dispo = `Branchés sur cet agent : ${enumerer(inv.outilsApi)}.`;
      const aRelier = inv.systemesApi.length > 0
        ? ` Déclarés dans votre espace mais pas encore reliés à cet agent : ${enumerer(inv.systemesApi)}.`
        : '';
      return `lequel doit-il appeler ? ${dispo}${aRelier}`;
    }
    if (inv.systemesApi.length > 0) {
      return 'AUCUN connecteur n’est branché sur cet agent. Vous avez déclaré '
        + `${enumerer(inv.systemesApi)} dans votre espace : il reste à y brancher l’appel (menu Tools > `
        + 'Connecteurs API). En attendant, dites-moi lequel, ou choisissez autre chose pour ce moment.';
    }
    return 'AUCUN connecteur API n’est branché, et aucun système n’est déclaré dans votre espace : il n’y a '
      + 'rien à appeler aujourd’hui. Décrivez ce qu’il faudrait brancher, ou choisissez autre chose pour ce moment.';
  }
  if (action === 'outil_mcp') {
    // Même forme que `outil_api`, sur deux niveaux : ce qui est branché sur cet agent d'abord, ce qui est
    // seulement déclaré dans l'espace ensuite.
    if (inv.outilsMcp.length > 0) {
      const dispo = `Branchés sur cet agent : ${enumerer(inv.outilsMcp)}.`;
      const aRelier = inv.mcp.length > 0
        ? ` Serveurs déclarés dans votre espace mais dont rien n'est encore relié à cet agent : ${enumerer(inv.mcp)}.`
        : '';
      return `lequel doit-il appeler ? ${dispo}${aRelier}`;
    }
    if (inv.mcp.length > 0) {
      return 'AUCUN outil MCP n’est branché sur cet agent. Vous avez déclaré '
        + `${enumerer(inv.mcp)} dans votre espace : il reste à en importer les outils (menu Tools > `
        + 'Connecteurs MCP). En attendant, dites-moi lequel, ou choisissez autre chose pour ce moment.';
    }
    return 'AUCUN serveur MCP n’est déclaré dans votre espace : il n’y a rien à appeler aujourd’hui. '
      + 'Vous pouvez en déclarer un depuis le menu Tools > Connecteurs MCP. Décrivez ce qu’il faudrait '
      + 'brancher, ou choisissez autre chose pour ce moment.';
  }
  return 'que doit-il faire exactement ?';
}

/**
 * Les points dont le contenu a disparu de la fiche, élément par élément : vider un champ fait parler de ce
 * point-là seulement. Un signalement, pas une question : la réponse du client est toujours dans
 * `reponses`, c'est le champ qui a été effacé.
 *
 * Seuls les points dont le champ a un état « vide » signifiant sont surveillés : `silence` et `annonce_ia`
 * ont toujours une valeur, `connaissance` peut être vide à bon droit, `perimetre` et `bascules` vivent dans
 * l'entretien.
 */
export function pointsSansContenu(fiche: FicheAgentContenu): string[] {
  const vide = (t: string): boolean => t.trim() === '';
  const out: string[] = [];
  if (vide(fiche.objectif)) out.push('mission');
  // `aboutissements` : facultatif depuis le 2026-11-25 (« aucun » est une réponse) ; une liste vide n'est pas un vide.
  // `humain` n'est plus un champ de fiche (2026-11-25) : sa réponse devient l'outil « Passer la main », et « jamais »
  // est une réponse valable. Le signaler vide le ferait reposer à chaque réouverture.
  // `identite` couvre le nom et les traits : vide seulement si les deux le sont.
  if (vide(fiche.nom) && vide(fiche.personnalite)) out.push('identite');
  if (vide(fiche.ton)) out.push('ton');
  return out;
}

/**
 * Ce qui reste à couvrir, dans l'ordre. Un point est couvert s'il a été posé et répondu.
 *
 * Un champ vidé ne rouvre pas son point : la couverture retient la proposition, et un champ ne se remplit
 * qu'en appliquant une proposition. Le rouvrir enfermerait l'entretien dans un cycle. Un champ vidé produit
 * un signalement (`pointsSansContenu`).
 */
export function manquesDeCouverture(etat: EtatEntretien, inv: Inventaire = INVENTAIRE_VIDE): string[] {
  const poses = new Set(etat.poses);
  const repondus = new Set(retenues(etat.reponses).map((r) => r.point));
  const liste = bascules(etat);
  // La liste remplie RÉPOND au point qui recueille les moments, même sans réponse texte : un modèle qui ne remplit
  // que la liste ferait sinon reposer la question des moments au tour suivant.
  if (liste.length > 0) for (const p of AGENDA) if (p.collecteDesMoments) repondus.add(p.code);
  // Une question engendrée est répondue quand la bascule porte le champ : pas de copie dans `reponses`, qui
  // finirait par diverger.
  liste.forEach((b, i) => {
    if (b.action) repondus.add(codeAction(i));
    if (b.moyen && b.moyen.trim() !== '') repondus.add(codeMoyen(i));
  });
  return agendaEffectif(etat, inv)
    .filter((p) => !(poses.has(p.code) && repondus.has(p.code)))
    .map((p) => p.code);
}

/** Tous les points de l'ordre du jour effectif, par code. */
function parCode(etat: EtatEntretien, inv: Inventaire): Map<string, Point> {
  return new Map(agendaEffectif(etat, inv).map((p) => [p.code, p]));
}

/**
 * Le point de ce tour : le premier non couvert de l'ordre du jour effectif, ou `null` si l'entretien est
 * fini. Seule cette fonction décide de quoi on parle.
 */
export function prochainPoint(etat: EtatEntretien, inv: Inventaire = INVENTAIRE_VIDE): Point | null {
  const manquants = manquesDeCouverture(etat, inv);
  return manquants.length === 0 ? null : parCode(etat, inv).get(manquants[0]!) ?? null;
}

/**
 * Le point ouvert et celui qui le suit : le serveur choisit la question avant de lire la réponse, et ne sait
 * pas si le message traité répond déjà au point ouvert. Deux points laissent enchaîner sans reposer une
 * question résolue, sans permettre de sauter plus loin.
 */
export function prochainsPoints(etat: EtatEntretien, inv: Inventaire = INVENTAIRE_VIDE): [Point | null, Point | null] {
  const manquants = manquesDeCouverture(etat, inv);
  const par = parCode(etat, inv);
  return [par.get(manquants[0] ?? '') ?? null, par.get(manquants[1] ?? '') ?? null];
}

/** Fusionne les réponses d'un tour. Une nouvelle réponse remplace l'ancienne du même point : le client a le
 *  droit de se raviser. */
export function fusionner(etat: readonly Reponse[], nouvelles: readonly Reponse[]): Reponse[] {
  const par = new Map(etat.map((r) => [r.point, r]));
  for (const r of retenues(nouvelles)) par.set(r.point, r);
  // Ordre de l'agenda, pas d'arrivée : l'état se relit comme le questionnaire.
  return ORDRE_DES_CODES.map((code) => par.get(code)).filter((r): r is Reponse => r !== undefined);
}

/**
 * Fusionne les bascules d'un tour, appariées par moment et ajoutées en fin : les codes engendrés
 * (`bascule_2_action`) restent stables, sinon un point noté posé désignerait une autre bascule. Un champ
 * absent d'une nouvelle version n'efface rien : le modèle rend souvent la bascule entière en n'ayant appris
 * que son action.
 */
export function fusionnerBascules(etat: readonly Bascule[], nouvelles: readonly Bascule[]): Bascule[] {
  const out = etat.map((b) => ({ ...b }));
  for (const n of nouvelles) {
    const moment = n.moment.trim();
    if (moment === '') continue;
    const deja = out.find((b) => b.moment.trim().toLowerCase() === moment.toLowerCase());
    if (!deja) {
      out.push({ moment, ...(n.action ? { action: n.action } : {}), ...(n.moyen ? { moyen: n.moyen } : {}) });
      continue;
    }
    if (n.action) deja.action = n.action;
    if (n.moyen && n.moyen.trim() !== '') deja.moyen = n.moyen;
  }
  return out;
}

/** Le moment qu'un point engendré désigne : `bascule_2_action` -> l'index 1. `null` pour tout autre point. */
export function momentDuPoint(code: string | undefined): { index: number; quoi: 'action' | 'moyen' } | null {
  const m = /^bascule_(\d+)_(action|moyen)$/.exec(code ?? '');
  return m ? { index: Number(m[1]) - 1, quoi: m[2] as 'action' | 'moyen' } : null;
}

/**
 * Les bascules qu'un tour a le droit de fusionner. 🔴 Mesuré le 2026-10-12 (agent SMATIS, Haiku 4.5) : d'un tour à
 * l'autre, le modèle REFORMULE un moment déjà cité (« le client veut parler à un conseiller » redevient « Le client
 * demande à parler à un conseiller »), `fusionnerBascules` ne l'apparie pas, et un quatrième moment naissait, avec sa
 * question reposée au client. Deux règles, sans rien demander au modèle :
 *  - un moment ne NAÎT qu'au tour qui recueille les moments ; ailleurs, une entrée qui n'apparie rien est écartée ;
 *  - au tour qui demande l'action ou le moyen du moment N, une SEULE entrée qui n'apparie rien est rattachée au
 *    moment N, celui que le serveur vient de demander (plusieurs : aucune, on ne devine pas laquelle).
 */
export function basculesDuTour(
  avant: readonly Bascule[], proposees: readonly Bascule[], point: Point | null,
): Bascule[] {
  const connu = (m: string): boolean => avant.some((b) => b.moment.trim().toLowerCase() === m.trim().toLowerCase());
  if (point?.collecteDesMoments) return [...proposees];
  const apparies = proposees.filter((b) => connu(b.moment));
  const orphelines = proposees.filter((b) => !connu(b.moment) && (b.action || (b.moyen && b.moyen.trim() !== '')));
  const vise = momentDuPoint(point?.code);
  const cible = vise ? avant[vise.index] : undefined;
  if (cible && orphelines.length === 1) apparies.push({ ...orphelines[0]!, moment: cible.moment });
  return apparies;
}

/** Le mot qui distingue chaque choix de `questionnaireAction`, pour lire la réponse du client sans le modèle. */
const MOTS_DES_ACTIONS: ReadonlyArray<{ action: Action; motif: RegExp }> = [
  { action: 'scenario', motif: /sc[ée]nario/i },
  { action: 'outil_api', motif: /\bapi\b/i },
  { action: 'outil_mcp', motif: /\bmcp\b/i },
  { action: 'humain', motif: /\bhumain|passer la main/i },
  { action: 'continuer', motif: /rien de particulier|continue[rs]? (simplement )?(à|a) r[ée]pondre/i },
  { action: 'autre', motif: /^\s*autre\b/i },
];

/** Le choix qu'un texte désigne par ses mots ; `null` s'il n'en désigne aucun, ou plusieurs. */
function choixDesMots(texte: string): Action | null {
  const trouvees = MOTS_DES_ACTIONS.filter((m) => m.motif.test(texte)).map((m) => m.action);
  return trouvees.length === 1 ? trouvees[0]! : null;
}

/** Une ligne de liste numérotée, telle qu'un modèle l'écrit : « 1) », « 1. », « **1)** », gras ou pas. */
const LIGNE_NUMEROTEE = /^\s*[*_]*\s*(\d{1,2})\s*[*_]*\s*[).]\s*(.*)$/;

/**
 * Le choix que porte le numéro `n` dans la DERNIÈRE liste du message `liste` ; `undefined` si aucune ligne de ce
 * message ne porte ce numéro. La dernière, parce que c'est la liste juste au-dessus de la réponse du client (une
 * relance du serveur s'ajoute SOUS le texte du modèle).
 */
function choixDuNumero(n: number, liste: string): Action | null | undefined {
  let texte: string | undefined;
  let uneListe = false;
  for (const ligne of liste.split('\n')) {
    const m = LIGNE_NUMEROTEE.exec(ligne);
    if (!m) continue;
    uneListe = true;
    if (Number(m[1]) === n) texte = m[2]!;
  }
  // Un numéro absent d'une liste montrée ne désigne rien : on ne le lit pas dans une autre liste que le client n'a pas vue.
  if (texte === undefined) return uneListe ? null : undefined;
  return choixDesMots(texte.replace(/[*_]/g, ''));
}

/**
 * 🔴 L'action que le client a choisie, lue dans SON message, au tour où on lui a montré une liste numérotée. Mesuré
 * le 2026-10-12 : à ce tour, le modèle ne renvoie rien dans `bascules` 3 fois sur 4, et la réponse du client (« passer
 * la main à un humain ») était perdue, donc la question reposée. Le numéro, ou le mot qui distingue un choix ; `null`
 * si rien ne ressort, si deux choix se disputent le message, ou si le numéro et les mots disent deux choses.
 *
 * 🔴 LE NUMÉRO SE LIT DANS LA LISTE QUE LE CLIENT A VUE (`listeVue`, le dernier message de l'assistant), pas dans
 * `CHOIX_ACTION`. Vécu par Julien le 2026-11-23 : le modèle avait écrit SA liste (« 1) Passer la main à un humain…
 * 3) Créer et lancer un scénario »), le serveur lisait « 1 » dans la sienne (1 = scénario) ; et « 1 aussi » n'était
 * pas lu du tout, donc le moment restait sans réponse et sa question revenait à la fin. `CHOIX_ACTION` ne sert plus
 * qu'à défaut d'une ligne portant ce numéro. Le numéro doit OUVRIR le message (« 1 aussi », « 4, un humain ») : un
 * chiffre plus loin est le plus souvent un nom (« le scénario Relance J+3 »), et les mots le disent mieux.
 */
export function actionChoisie(message: string, listeVue = ''): Action | null {
  const dits = choixDesMots(message);
  const numero = /^\s*([1-9])(?!\d|[,.]\d)/.exec(message);
  if (!numero) return dits;
  const n = Number(numero[1]);
  const vu = choixDuNumero(n, listeVue);
  const parNumero = vu === undefined ? CHOIX_ACTION[n - 1]?.action ?? null : vu;
  if (parNumero && dits && parNumero !== dits) return null;
  return parNumero ?? dits;
}

/** Une réponse au point des moments qui dit qu'il n'y en a pas : elle couvre le point, elle n'est pas un moment. */
const SANS_MOMENT = /^\s*(aucun|aucune|rien|non\b|jamais|pas\s+de|pas\s+pour|pas\s+encore)/i;

/**
 * 🔴 Les moments que le modèle a rangés dans `reponses` au lieu de `bascules`, une entrée par moment. Mesuré le
 * 2026-10-12 : GLM 4.7 le fait à chaque fois, Haiku 4.5 une fois sur deux, consigne explicite comprise ; sans
 * cette reprise, la liste restait vide et le second moment cité était perdu. L'appelant ne s'en sert que sur le tour
 * où le client répond à la question des moments, et tant que la liste n'a jamais rien tenu : un modèle « répond
 * d'avance » ou renvoie toutes ses réponses, ce qui ferait sinon naître un moment que le client n'a jamais cité,
 * un moment en double, ou rouvrirait un entretien fini.
 */
export function momentsDesReponses(reponses: readonly Reponse[]): Bascule[] {
  return reponses
    .filter((r) => PAR_CODE.get(r.point)?.collecteDesMoments === true)
    .map((r) => r.valeur.trim().replace(/[.;!]+$/, '').trim())
    .filter((moment) => moment !== '' && !SANS_MOMENT.test(moment))
    .map((moment) => ({ moment }));
}

/**
 * Ce qu'on sait déjà de chaque point, par code. Ce qu'on sait des points engendrés vit sur la bascule : reprojeté
 * ici, pour que l'ordre du jour du prompt et la relance du serveur lisent la même chose.
 */
function reponsesConnues(etat: EtatEntretien): Map<string, string> {
  const gardees = new Map(retenues(etat.reponses).map((r) => [r.point, r.valeur]));
  bascules(etat).forEach((b, i) => {
    if (b.action) gardees.set(codeAction(i), libelleAction(b.action));
    if (b.moyen && b.moyen.trim() !== '') gardees.set(codeMoyen(i), b.moyen);
  });
  return gardees;
}

/**
 * Ce que le SERVEUR ajoute quand le modèle n'a rien demandé : la question du point ouvert, ou, si le client y a déjà
 * répondu (« répondu d'avance », pendant qu'on parlait d'autre chose), la réponse notée à CONFIRMER. Le point passe
 * toujours devant le client, qui peut corriger une réponse que le modèle aurait inventée, sans qu'on lui repose une
 * question à laquelle il a répondu. Vécu par Julien le 2026-11-23 : « 30 minutes je t'ai déjà dit ».
 */
export function questionDeRelance(point: Point, etat: EtatEntretien): string {
  const su = reponsesConnues(etat).get(point.code);
  // Le point des moments n'est jamais confirmé ainsi : c'est la LISTE qui ouvre les questions d'action, et un texte noté
  // sans liste (moments cités hors de leur tour) les ferait disparaître une fois le point couvert.
  return su === undefined || point.collecteDesMoments
    ? point.question
    : `J’ai déjà noté, pour ${point.sujet} : « ${su} ». C’est bien ça ? Sinon, dites-moi ce qu’il faut changer.`;
}

/**
 * L'ordre du jour tel qu'il part dans le prompt, entier et avec ce qui est déjà su : le modèle doit voir
 * qu'une réponse donnée rend une question inutile à reposer telle quelle, et revenir sur un point contredit.
 */
export function ordreDuJour(
  etat: EtatEntretien, inv: Inventaire = INVENTAIRE_VIDE, vides: readonly string[] = [],
): string {
  const gardees = reponsesConnues(etat);
  const poses = new Set(etat.poses);
  const effectif = agendaEffectif(etat, inv);
  const large = Math.max(...effectif.map((p) => p.code.length));
  return effectif
    .map((p) => {
      const su = gardees.get(p.code);
      /** « Vidé depuis » et non « à poser » : la réponse existe, c'est le champ qui a été effacé ailleurs. */
      const etatDuPoint = vides.includes(p.code) && su !== undefined
        ? 'VIDÉ DEPUIS, à reproposer'
        : su === undefined
          ? 'À POSER'
          : poses.has(p.code) ? 'couvert' : 'répondu d’avance, À FAIRE CONFIRMER';
      return `  ${p.code.padEnd(large)} [${etatDuPoint}] : ${p.aObtenir}${su ? ` -> « ${su} »` : ''}`;
    })
    .join('\n');
}

/**
 * La première adresse http(s) de la réponse au point `connaissance`, ou `null`. Un repli pour les entretiens
 * menés avant le champ dédié `connaissanceUrl`. La ponctuation finale est retirée : « ...son site
 * https://exemple.fr. » donnerait sinon une adresse qui ne résout pas.
 */
const URL_DANS_LE_TEXTE = /https?:\/\/[^\s<>"'),]+/;

/**
 * Une adresse de site dans un message du client : une adresse complète, ou un nom de domaine nu (« www.mutac.com »,
 * « mutac.fr »), rendu avec `https://`. `null` sinon.
 */
const DOMAINE_NU = /(?:^|[\s(«"'])((?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24})(\/[^\s<>"'),]*)?(?=$|[\s.,;:!?)»"'])/i;
/** Un nom de fichier n'est pas un domaine (« tarifs.pdf »). */
const FICHIER = /\.(pdf|docx?|xlsx?|csv|txt|pptx?|png|jpe?g|gif|zip)$/i;
export function adresseDansLeMessage(message: string): string | null {
  const complete = URL_DANS_LE_TEXTE.exec(message);
  if (complete) return complete[0].replace(/[.,;:!?]+$/, '');
  const nu = DOMAINE_NU.exec(message);
  return nu && !FICHIER.test(nu[1]!) ? `https://${nu[1]}${nu[2] ?? ''}`.replace(/[.,;:!?]+$/, '') : null;
}

/**
 * 🔴 UN SITE NOMMÉ SANS SON ADRESSE FAIT DEMANDER L'ADRESSE, UNE FOIS (MUTAC, 2026-11-26 : « les pages de notre site », et
 * l'entretien est passé au point suivant). La consigne au modèle le demandait déjà ; c'est désormais le SERVEUR qui pose
 * `QUESTION_ADRESSE`, au tour où le client répond au point (`tour-entretien.ts`), et une seule fois : la couverture ne
 * change pas, donc un client sans site ne tourne pas en boucle et les entretiens déjà finis ne se rouvrent pas.
 */
const PARLE_DU_SITE = /\bsites?\b|\bpages?\b|\bweb\b|www\./i;
const PLUS_TARD = /plus tard|pas encore|pas maintenant|je ne sais|je l.ajouterai|rien pour l/i;
export const QUESTION_ADRESSE = 'Quelle est l’adresse de votre site ? Par exemple https://www.votre-site.fr. '
  + 'J’en importerai les pages dans la base de connaissance de votre agent.';
export function siteSansAdresse(etat: EtatEntretien): boolean {
  const dit = etat.reponses.find((r) => r.point === 'connaissance')?.valeur ?? '';
  return PARLE_DU_SITE.test(dit) && !PLUS_TARD.test(dit)
    && !(etat.connaissanceUrl ?? '').trim() && urlDeConnaissance(etat) === null;
}

export function urlDeConnaissance(etat: EtatEntretien): string | null {
  const dit = etat.reponses.find((r) => r.point === 'connaissance')?.valeur ?? '';
  const trouve = URL_DANS_LE_TEXTE.exec(dit);
  return trouve ? trouve[0].replace(/[.,;:!?]+$/, '') : null;
}

/** Les possibilités à montrer pour le point du tour, si on en a. */
export function pistesDe(point: Point): string {
  return point.pistes && point.pistes.length > 0 ? point.pistes.join(' | ') : '(aucune piste toute faite : fais-le parler)';
}

/**
 * Le message pose-t-il une question ? Test volontairement grossier, dans un seul sens : sans point
 * d'interrogation, aucune question à coup sûr. Il ne sert qu'à déclencher un repli (le serveur pose la
 * question), jamais à refuser un message : un faux négatif ajoute une question, un faux positif laisserait
 * l'entretien mort.
 */
export function poseUneQuestion(message: string): boolean {
  return message.includes('?');
}
