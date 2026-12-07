import type { AVERTISSEMENTS, EtapeMiseEnService, EtatMiseEnService } from '../mcp/mise-en-service';

/**
 * LES TROIS MODES DE CONVERSATION ET LE BILAN DE SANTÉ (lot 2 du CSM virtuel, livraison 1 ; cadrage, « Les trois modes de
 * conversation »). Un seul agent, trois modes : la personne ne choisit pas, le CSM le lit au démarrage dans le résultat de
 * `get_setup_state`, et ces deux fonctions PURES le disent, sans rien lire d'autre ni rien recalculer de l'outil.
 *
 * 🔴 CHAQUE ÉTAPE ET CHAQUE AVERTISSEMENT DE L'OUTIL Y A SA PLACE, par un `satisfies Record` : une étape ou un
 * avertissement neuf de `get_setup_state` ne compile pas tant qu'on n'a pas décidé de son mode ou de sa place au bilan.
 */

/**
 * 1. Brancher : le numéro (Business Manager ou pas, l'application WhatsApp Business gardée ou non, son numéro ou un numéro
 * fourni, le code de vérification). 2. Prendre en main : numéro branché, mise en service incomplète (le paiement des
 * messages, le crédit IA, le répondeur, l'agent IA, les premiers scénarios, la bulle). 3. Projet : mise en service
 * terminée, un entretien de conseil sur un besoin précis, à partir du catalogue de solutions.
 */
export type ModeDeSeance = 'brancher' | 'prendre_en_main' | 'projet';

/**
 * L'étape de la séance : celle de `get_setup_state`, plus les premiers scénarios, que le cadrage voulait ajouter à l'outil
 * et que `bien_demarrer.scenario_ou_campagne` dit déjà (un scénario publié ou une campagne lancée).
 */
export type EtapeDeSeance = EtapeMiseEnService | 'premiers_scenarios';

/** Le mode de chaque étape. */
export const MODE_DE_L_ETAPE = {
  connecter_numero: 'brancher',
  activer_numero: 'brancher',
  creer_agent: 'prendre_en_main',
  completer_agent: 'prendre_en_main',
  activer_agent: 'prendre_en_main',
  choisir_repondeur: 'prendre_en_main',
  poser_bulle: 'prendre_en_main',
  premiers_scenarios: 'prendre_en_main',
  pret: 'projet',
} as const satisfies Record<EtapeDeSeance, ModeDeSeance>;

export type Avertissement = (typeof AVERTISSEMENTS)[number];

/**
 * La place d'un avertissement dans la séance. `alerte` : le bilan de santé, qui passe avant la demande de la personne quel
 * que soit le mode (une carte chez Meta à régler, un crédit épuisé, un numéro coupé). `etape` : l'étape de la mise en
 * service le mène déjà, le bilan ne le redit pas. `relire` : une lecture a échoué ; le CSM le dit et relit avant de
 * conclure sur cette source.
 */
export type PlaceAuBilan = 'alerte' | 'etape' | 'relire';

export const PLACE_DE_L_AVERTISSEMENT = {
  // `activer_numero`, le mode 1, le mène : l'état du compte, le code, puis l'activation.
  numero_a_activer: 'etape',
  // Le Crédit IA à zéro : l'agent IA et la traduction s'arrêtent. Le recharger est un paiement, fait par la personne.
  credit_epuise: 'alerte',
  // Le répondeur choisi ne joue plus sous l'offre (l'agent de Meta en Free) : les contacts n'ont plus la réponse voulue.
  repondeur_gele_par_l_offre: 'alerte',
  carte_meta_a_regler: 'alerte',
  lecture_manquee: 'relire',
  // Le Crédit WhatsApp ne couvre plus le prix d'un message : plus rien ne part du numéro, réponses comprises.
  credit_whatsapp_epuise: 'alerte',
  numero_coupe: 'alerte',
  // Le compte de l'application dort faute de messages : la personne en est prévenue par courriel, le CSM le redit.
  numero_en_sommeil: 'alerte',
  // Une Entreprise à son plafond de sécurité du mois : son IA s'arrête ; Messaging Me le relève, rien à acheter.
  plafond_ia_atteint: 'alerte',
} as const satisfies Record<Avertissement, PlaceAuBilan>;

/** `pret` sans scénario publié ni campagne lancée devient les premiers scénarios ; une checklist illisible laisse `pret`. */
export function etapeDeSeance(etat: Pick<EtatMiseEnService, 'etape_suivante' | 'bien_demarrer'>): EtapeDeSeance {
  return etat.etape_suivante === 'pret' && etat.bien_demarrer?.scenario_ou_campagne === false ? 'premiers_scenarios' : etat.etape_suivante;
}

/**
 * Le mode de la séance au démarrage. Il se lit sur ce que l'outil a pu lire : une lecture manquée se dit et se relit
 * d'abord (`bilanDeSante`). Il change en cours de route (« et pour mon agenda ? » mène au projet), ce que mène la méthode.
 */
export function modeDeSeance(etat: Pick<EtatMiseEnService, 'etape_suivante' | 'bien_demarrer'>): ModeDeSeance {
  return MODE_DE_L_ETAPE[etapeDeSeance(etat)];
}

/** `Object.hasOwn`, pas `in` : « constructor » ou « toString » ne sont pas des avertissements connus. */
const estConnu = (code: string): code is Avertissement => Object.hasOwn(PLACE_DE_L_AVERTISSEMENT, code);

export interface BilanDeSante {
  /** Les avertissements à dire d'abord, tels que l'outil les rend et dans son ordre. */
  alertes: string[];
  /**
   * Les sources que l'outil n'a pas pu lire (`lecture_manquee:<source>`, la checklist, le nom de l'espace, les boutons en
   * attente) : à relire.
   */
  aRelire: string[];
}

/**
 * Le bilan de santé, à dire avant la demande de la personne, quel que soit le mode. Un avertissement que ce module ne
 * connaît pas (un serveur plus récent que la compétence) est une alerte : le taire serait pire que le dire en trop.
 */
export function bilanDeSante(
  etat: Pick<EtatMiseEnService, 'avertissements' | 'bien_demarrer' | 'nom_espace' | 'boutons_en_attente'>,
): BilanDeSante {
  const alertes: string[] = [];
  const aRelire: string[] = [];
  for (const a of etat.avertissements) {
    const [code = '', source] = a.split(':');
    const place: PlaceAuBilan = estConnu(code) ? PLACE_DE_L_AVERTISSEMENT[code] : 'alerte';
    if (place === 'alerte') alertes.push(a);
    else if (place === 'relire') aRelire.push(source ?? code);
  }
  // Les lectures que l'outil rend à côté de ses avertissements, `null` quand elles ont échoué (`lireMiseEnService`).
  if (etat.bien_demarrer === null) aRelire.push('bien_demarrer');
  if (etat.nom_espace === null) aRelire.push('espace');
  if (etat.boutons_en_attente === null) aRelire.push('boutons_en_attente');
  return { alertes, aRelire };
}
