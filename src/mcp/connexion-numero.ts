import { causeDeCoupure } from '../meta/raison-coupure';
import { creditPaieMeta } from '../../web/lib/partage/credit-whatsapp';
import { ETAPES_NUMERO_FOURNI, SI_SEUL_TEXT_MESSAGE } from '../../web/lib/partage/etapes-numero-fourni';
import { ETAPES_COMPTE_FOURNI, ETAPES_RELIER_APPLICATION } from '../../web/lib/partage/etapes-application';
import { ETAPES_CARTE_META } from '../../web/lib/partage/etapes-meta';
import type { DestinationNumeroFourni } from '../../web/lib/partage/parcours-numero';
import { DUREE_LIEN_NUMERO_MS, type LienNumero } from '../auth/token';
import { lireEtatLigne, tousGardentLApplication, type SourcesEtatLigne } from '../credit-whatsapp/etat-ligne';
import { journaliser } from '../lib/journal';
import { empreinteEtat, modeDeReprise, type EtatConnexion } from '../otp/etat-connexion';
import { RefusOutil } from './saisie';

/** Une lecture de l'état toutes les deux secondes : le code arrive à l'écran comme sur la page (trois secondes). */
export const PAS_ATTENTE_MS = 2_000;
/** L'attente rend la main avant la coupure du proxy. */
export const DELAI_ATTENTE_MS = 25_000;
const EMPREINTE_RE = /^[0-9a-f]{16}$/;

type CreditConnexionNumero = SourcesEtatLigne & {
  option: SourcesEtatLigne['option'] & { numeroAvecCarte(tenantId: string): Promise<boolean> };
};

export interface DepsConnexionNumeroMcp {
  signerLien(lien: LienNumero): Promise<string>;
  etat(tenantId: string): Promise<EtatConnexion>;
  urlConsole: string;
  attendre(ms: number): Promise<void>;
  maintenant(): number;
  /** Notre numéro WhatsApp d'aide, à dire à qui bloque dans la fenêtre de Meta ; `null` : aucun (`numeroMontre`). */
  numeroAide(tenantId: string): Promise<string | null>;
  creditWhatsapp: CreditConnexionNumero;
}

/** Ce que le lien dit de qui l'a demandé : le nom de l'IA (`nomDIa`, `null` : inconnu), et si notre numéro payant se tait. */
export interface DemandeurDuLien { ia: string | null; sansVente: boolean }

export interface AccompagnementConnexionNumeroMcp {
  /** `filiereHeritee` : l'argument `filiere` d'une IA restée sur une ancienne liste d'outils (`lienDuServeur`). */
  demarrer(tenantId: string, userId: string, demandeur: DemandeurDuLien, entree: { filiereHeritee?: unknown }): Promise<Record<string, unknown>>;
  suivre(tenantId: string, userId: string, demandeur: DemandeurDuLien, entree: { etatConnu?: unknown; filiereHeritee?: unknown }): Promise<Record<string, unknown>>;
}

/**
 * La personne ne voit pas le résultat d'un outil : le lien n'existe pour elle que recopié. À l'essai réel 99
 * (2026-10-13), Claude a écrit « j'ai généré le lien » sans le lien, puis l'a donné dans un bloc de code, qu'un terminal
 * ne replie pas et coupe au bord de l'écran. À l'onboarding du 2026-11-07, il a annoncé le lien et l'heure où il expire
 * sans l'écrire : l'adresse est donc DANS la phrase qui dit de l'écrire, pas seulement dans le champ `url` d'à côté.
 */
const lienEnEntier = (url: string): string => 'Écris ce lien EN ENTIER à la personne, seul sur sa ligne, en texte simple : '
  + `${url} . Elle ne voit pas le résultat de cet outil, un résumé (« j’ai généré le lien », « le lien expire à… ») ne lui `
  + 'donne rien, et un bloc de code le couperait dans un terminal. Dis-lui de garder la page ouverte jusqu’au bout. ';

/** L'adresse du lien de connexion : la page `/brancher` de la console, le jeton après le `#` (jamais envoyé au serveur). */
export const adresseDuLien = (urlConsole: string, jeton: string): string => `${urlConsole.replace(/\/+$/, '')}/brancher#${jeton}`;

/**
 * LE FILET DU LIEN (onboarding du 2026-11-07) : tant que rien n'a bougé, chaque réponse de l'attente redit d'écrire le
 * lien, une seule fois, et en porte un neuf (`lien`, valable une heure).
 */
export function rappelDuLien(lien: string): string {
  // « un lien de connexion », pas « ce lien » : chaque réponse sans signe en porte un neuf, et ils se valent (jaune de la
  // relecture du lot 1) ; sans cette précision, l'IA réécrirait chaque nouveau lien toutes les 25 secondes.
  return ' La personne ne voit pas les résultats de tes outils. Si ton dernier message ne contenait pas un lien de connexion '
    + 'EN ENTIER (celui de start_whatsapp_connection ou un précédent : ils se valent), écris-lui maintenant, seul sur sa '
    + `ligne et en texte simple, celui-ci, valable une heure : ${lien} . S’il en contenait un, ne le répète pas.`;
}

/**
 * OÙ LE LIEN OUVRE LA PAGE. Une seule fonction pour `start_whatsapp_connection` et pour le lien neuf de l'attente : deux
 * règles ouvriraient deux étapes différentes pour le même espace. Sans mode, la page pose ses questions. Un mode n'est
 * signé que pour une reprise que l'ÉTAT prouve, jamais sur la foi de l'IA :
 *  - une coexistence coupée par Meta, qui se refait par la même fenêtre ;
 *  - un numéro fourni déjà attribué, à l'étape qui lui reste (`modeDeReprise`) : une autre étape ferait perdre son code ;
 *  - un compte de l'application qui a été relié par QR code (relié, endormi, appareil retiré), dont le même numéro passe
 *    par Meta. Un QR code préparé et jamais scanné (`en_attente`) ne prouve ni que le numéro est dans l'application, ni que
 *    la personne le veut encore : la page pose ses questions, qui mènent à la même fenêtre dès qu'elle répond qu'il y sert.
 *    Un compte banni ou retiré ne tient plus son numéro : les questions aussi, pour un autre numéro.
 *
 * `filiereHeritee` : « application », envoyée par une IA restée sur une ancienne liste d'outils, n'est lue que pour un QR
 * code préparé et pas encore scanné (`en_attente`) : le lien rouvre alors ce QR code au lieu de la fenêtre de Meta.
 */
export function lienDuServeur(e: EtatConnexion, filiereHeritee?: unknown): Pick<LienNumero, 'mode' | 'filiere'> {
  if (qrEnCours(e, filiereHeritee)) return { mode: e.fourni === null ? 'apporte' : 'fourni', filiere: 'application' };
  if (e.connecte?.coupee === true) return { mode: 'coexistence' };
  const reprise = modeDeReprise(e);
  if (reprise !== null) return { mode: reprise };
  const compte = e.application?.statut;
  return compte !== undefined && A_ETE_RELIE.includes(compte) ? { mode: 'coexistence' } : {};
}

/** Les statuts d'un compte de l'application qui a été relié par QR code. Une liste, pas son contraire : un statut neuf ne signe rien. */
const A_ETE_RELIE: ReadonlyArray<NonNullable<EtatConnexion['application']>['statut']> = ['relie', 'sommeil', 'deconnecte'];

const qrEnCours = (e: EtatConnexion, filiereHeritee: unknown): boolean =>
  filiereHeritee === 'application' && e.application?.statut === 'en_attente';

/** Des étapes numérotées sur une ligne : Claude les remet une par ligne, dans la langue de la personne. */
const numerotees = (etapes: readonly string[]): string => etapes.map((t, i) => `${i + 1}) ${t}`).join(' ');

/**
 * L'APPEL, PAS LE SMS (lot 2c, décision de Julien du 2026-11-09 : « il faut lourdement insister ») : l'étape `insiste`
 * des étapes du numéro fourni, redite à part après elles, puis la seule exception, dite discrètement. Citées après un
 * deux-points, sans guillemets autour : elles portent déjà les leurs.
 */
const ETAPE_APPEL = ETAPES_NUMERO_FOURNI.filter((e) => e.insiste).map((e) => e.fr).join(' ');
/** La suite d'une attente revient à chaque tour : l'insistance n'accompagne que des étapes redonnées (jaune 1 du lot). */
const INSISTE_APPEL_SI_REDONNEES = `Si tu les redonnes, insiste lourdement, et redis-le à part après elles : ${ETAPE_APPEL} `
  + `Ajoute seulement ensuite, en passant : ${SI_SEUL_TEXT_MESSAGE.fr} `;

/**
 * La consigne du lien : l'écrire, laisser la page poser ses questions, attendre. La page porte tout le reste (les
 * prérequis chez Meta, qui paie, les étapes) : l'IA qui l'expliquerait avant choisirait la voie à la place de la personne.
 */
const consigneDuLien = (url: string, reprise: boolean): string => lienEnEntier(url)
  + (reprise
    ? 'Dis-lui que la page reprend là où la connexion s’est arrêtée. '
    : 'Dis-lui que la page lui pose quelques questions, puis ouvre la bonne fenêtre de Meta : ne les lui pose pas toi-même, et ne choisis rien à sa place. ')
  + 'Appelle ensuite watch_whatsapp_connection, et continue de l’appeler sans rendre la main jusqu’à ce que le numéro soit connecté.';

/**
 * L'ATTENTE NE REND PAS LA MAIN (vidéo 2 de l'aide, 2026-11-13) : après deux minutes sans paiement, Claude a terminé son
 * tour en demandant « faites-moi signe », puis le code est arrivé sans que personne le lise. Tour fini, Claude ne peut plus
 * rien écrire avant un message de la personne, qui est sur la page ou dans la fenêtre de Meta, pas dans le terminal : le
 * code n'est arrivé que parce que Julien l'a réclamé.
 */
const RAPPEL_ATTENTE = 'Rappelle watch_whatsapp_connection avec etat_connu égal à cette empreinte pour attendre la suite, '
  + 'sans rendre la main : dès que tu la rends, tu ne peux plus rien écrire avant son prochain message, et elle est sur la '
  + 'page ou dans la fenêtre de Meta, pas ici. Ne lui demande pas de te faire signe pendant cette attente. Ne t’arrête '
  + 'qu’après une quarantaine d’appels de suite sans changement (un quart d’heure environ), en lui disant de t’écrire '
  + 'quand elle reprend.';

/**
 * L'application WhatsApp a appelé le numéro fourni, hors de la voie de l'application (lot 1 du 2026-11-17, vécu cette
 * nuit-là) : la personne l'a tapé dans une application WhatsApp sur son téléphone. Son code n'est jamais transmis.
 */
const APPEL_DE_L_APPLICATION = 'Le numéro a été saisi dans une application WhatsApp sur un téléphone : c’est elle qui vient '
  + 'd’appeler, et son code n’est pas transmis. Dis-le à la personne simplement : ce numéro ne se met pas dans '
  + 'l’application, il se saisit dans la fenêtre de Meta, ouverte depuis la page, où il faut choisir « Appel téléphonique » ; '
  + `le code de Meta s’affichera alors sur la page et ici. ${RAPPEL_ATTENTE}`;

/**
 * Ce que le numéro fourni mis dans l'application permet dès le premier jour. 🔴 Plus de « Meta refuse souvent un numéro
 * tout neuf, revenez dans quelques jours » (Julien, 2026-11-11 : « on a testé qu'un nouveau numéro peut être coex sans
 * problème, on ne dit pas de connerie sur ce sujet ») : la console, la vitrine et le plugin l'ont retiré aussi.
 */
const NUMERO_NEUF = 'dès le premier jour, elle répond à ses clients depuis l’application.';
/**
 * La dernière étape du numéro fourni mis dans l'application : le bouton de la page, la même fenêtre qu'en coexistence.
 * Son libellé est celui de `COEXISTENCE_BOUTON` (`web/lib/fenetre-meta.ts`), que `tests/mcp-numero.test.ts` tient égal.
 */
const GARDER_APRES_COMPTE = 'Une fois le compte créé dans l’application, « Ouvrir la fenêtre de Meta » sur la '
  + 'page : dans la fenêtre de Meta, saisir ce numéro et confirmer dans l’application, sur le téléphone.';

/**
 * Le compte de l'application est CRÉÉ (un code capté depuis l'attribution, que `codeDeLEspace` ne montre plus après 15
 * minutes) : il ne reste qu'à le garder. Vécu par Johan le 2026-11-06 : la suite redonnait les étapes de création du compte
 * et « le code arrivera aussi ici », et il a tourné en rond jusqu'à ce que Julien lui dise de demander la coexistence.
 */
const compteCree = (fourni: string): string => `Le numéro ${fourni} a déjà reçu son code de vérification : son compte de `
  + 'l’application WhatsApp Business est créé. Ne redonne PAS les étapes de création du compte. Il ne reste qu’une étape, '
  + 'garder l’application : sur la page, « Ouvrir la fenêtre de Meta », puis, dans la fenêtre de Meta, '
  + 'saisir ce numéro et confirmer dans l’application, sur le téléphone. Si la page n’est plus ouverte, ou si l’heure du '
  + 'lien est passée, le lien neuf de cette réponse ouvre directement cette fenêtre : écris-le-lui en entier. Si l’application '
  + `redemande un code, il arrivera ici. Rappelle-lui : ${NUMERO_NEUF} ${RAPPEL_ATTENTE}`;

/**
 * Un numéro fourni déjà vérifié une fois, dont on ne sait pas où il est allé (aucune destination retenue : un numéro
 * attribué avant la migration 0280, ou une réponse que la page n'a pas pu retenir). Le lien n'a pas de mode à signer : la
 * page rouvre ce numéro sur la voie que le navigateur a gardée, sinon la fenêtre de Meta, sans poser de question. S'il est en
 * fait dans l'application, Meta le refuse dans cette fenêtre et la page n'a pas de sortie pour lui : le Support le reprend.
 */
const destinationInconnue = (fourni: string): string => `Le numéro ${fourni} a déjà reçu un code de vérification, mais `
  + 'il n’est pas encore relié. Le lien de connexion rouvre la page sur ce numéro : la personne y reprend la fenêtre de Meta. '
  + 'Si Meta y refuse ce numéro parce qu’il sert déjà dans l’application WhatsApp Business de son téléphone, ne lui fais pas '
  + `recommencer : écris au Support avec contact_support, en donnant ce numéro. ${RAPPEL_ATTENTE}`;

/**
 * META A COUPÉ LA COEXISTENCE (`account_update`, `src/webhooks/coupures-coexistence.ts`) : le numéro reste relié chez nous,
 * délié, et rien ne part. L'IA le dit, sans le mot « coexistence » face à la personne, et la refait avec elle : le lien de
 * cette réponse rouvre la même fenêtre. Elle ne renvoie pas à `start_whatsapp_connection` : l'état reste coupé jusqu'au
 * bout, et l'attente qui suit ce lien y renverrait sans fin.
 */
const coexistenceCoupee = (raison: string | null | undefined): string => 'Meta a coupé la liaison du numéro avec l’application '
  + `WhatsApp Business : plus aucun message ne part par Messaging Me. ${causeDeCoupure(raison).fr} Dis-le à la personne si ce n’est pas déjà fait, sans le mot `
  + '« coexistence » : qu’elle ouvre l’application WhatsApp Business sur son téléphone, puis le lien de connexion : la fenêtre de Meta refait la '
  + 'liaison, l’application gardée, et les campagnes mises en pause reprennent (sauf si Meta crée un nouveau compte : elle vérifie alors ses modèles, '
  + `puis relance elle-même ses campagnes). La liaison est refaite quand coexistence vaut true. ${RAPPEL_ATTENTE}`;

/** Ce qui suit un compte de l'application qui ne tient plus : le même numéro par Meta, sans nouveau QR code (Julien, 2026-10-30). */
const PASSER_PAR_META = 'La suite : garder l’application WhatsApp Business et relier le même numéro par Meta, avec le lien de '
  + 'connexion, la fenêtre de Meta créant le compte Meta Business en chemin. Dis-le à la personne si ce n’est pas déjà fait. Ne propose pas de nouveau QR code. '
  + RAPPEL_ATTENTE;

/** Ce que l'IA dit ensuite, et si la réponse porte un lien neuf (`rappelDuLien`) : quand la personne ne l'a peut-être jamais eu. */
interface Suite { texte: string; avecLien: boolean }
const sansLien = (texte: string): Suite => ({ texte, avecLien: false });
const avecLien = (texte: string): Suite => ({ texte, avecLien: true });

/** Ce que Claude dit ensuite sur le numéro fourni mis dans l'application, tant qu'il n'est pas relié. `null` : la suite commune. */
function suiteFourniApplication(e: EtatConnexion): Suite | null {
  if (e.connecte) return null;
  if (e.code) {
    return sansLien('Écris ce code en entier à la personne, en texte simple : elle le saisit dans l’application WhatsApp Business, '
      + `pour y créer le compte avec ce numéro (pas dans la fenêtre de Meta). Puis : ${GARDER_APRES_COMPTE} Rappelle-lui : ${NUMERO_NEUF} `
      + RAPPEL_ATTENTE);
  }
  if (e.fourni && e.codeDejaCapte) return avecLien(compteCree(e.fourni));
  if (e.fourni) {
    return sansLien(`Le numéro ${e.fourni} est attribué. Redonne à la personne les étapes de la page si elle ne les a plus : `
      + `${numerotees([...ETAPES_COMPTE_FOURNI.map((x) => x.fr), GARDER_APRES_COMPTE])} Le code arrivera aussi ici. ${RAPPEL_ATTENTE}`);
  }
  return null;
}

/** La suite d'un compte de l'application, selon son statut. `null` : rien de propre à lui. */
function suiteApplication(e: EtatConnexion, qr: boolean): Suite | null {
  switch (e.application?.statut) {
    case 'relie':
      // L'état ne dit pas si ce numéro passe en plus par Meta : les deux cas se disent, l'IA sait si elle a donné ce lien.
      return sansLien('Le numéro de l’application WhatsApp Business est relié par QR code. Si la personne vient de le relier ainsi, le '
        + 'branchement est fini : relis get_setup_state avant d’annoncer la suite. Le crédit offert au premier numéro arrive '
        + 'quelques secondes après : s’il est encore à 0, relis une fois quelques secondes plus tard. Si tu lui as donné un '
        + 'lien pour passer ce même numéro par Meta, ce n’est pas fini : dans la fenêtre de Meta, elle saisit ce numéro, puis '
        + `confirme dans l’application, sur son téléphone ; attends que coexistence vaille true. ${RAPPEL_ATTENTE}`);
    case 'en_attente':
      // Sans la filière héritée, un QR code jamais scanné n'engage à rien : la suite commune, et le lien des questions.
      if (!qr) return null;
      return sansLien(e.code
        ? 'Écris ce code en entier à la personne, en texte simple : elle le saisit dans l’application WhatsApp Business, '
          + `puis scanne le QR code de la page. ${RAPPEL_ATTENTE}`
        : 'Dis à la personne de scanner le QR code de la page avec le téléphone qui porte le numéro : '
          + `${numerotees(ETAPES_RELIER_APPLICATION.slice(0, 2).map((x) => x.fr))} ${RAPPEL_ATTENTE}`);
    case 'banni':
      return avecLien('WhatsApp a coupé ce numéro : il ne peut plus être relié. Dis-le à la personne si ce n’est pas déjà fait, avec la suite : un autre '
        + `numéro, par le lien de connexion et la fenêtre de Meta, qui crée le compte Meta Business en chemin. ${RAPPEL_ATTENTE}`);
    case 'deconnecte':
      return avecLien(`L’appareil a été retiré depuis le téléphone : plus rien ne passe. ${PASSER_PAR_META}`);
    case 'sommeil':
      return avecLien(`Le numéro dort (aucun message depuis longtemps). ${PASSER_PAR_META}`);
    default:
      return null;
  }
}

/**
 * QUI PAIE META POUR LE NUMÉRO CONNECTÉ (lot 3v-2b) : sa carte (la suite d'avant), la ligne de crédit (sa ligne posée, ou
 * l'option payée qui l'attend, pour un numéro qui ne garde pas l'application : `creditPaieMeta`, la règle de
 * `get_setup_state`), ou sa carte quand même : connecté avec elle alors que la ligne aurait pu le prendre (l'option payée,
 * ou une Entreprise), il ne passera jamais sur la ligne, Meta refusant sa reconnexion (`numeroAvecCarte`, décision de
 * Julien du 2026-11-13).
 */
type PaiementDuNumero = 'carte' | 'credit' | 'attente' | 'avec_carte';
const RELIRE_APRES_CONNEXION = 'Relis ensuite get_setup_state avant d’annoncer la suite : la connexion change l’état de '
  + 'l’espace. Le crédit IA offert au premier numéro arrive quelques secondes après : s’il est encore à 0, relis une fois '
  + 'quelques secondes plus tard.';
const CONNECTE_PAR_LE_CREDIT = 'Le numéro est connecté : le branchement est fini. Ses messages se paient par la ligne '
  + 'de crédit, sans carte chez Meta : ne lui demande aucune carte. Si le solde de cette ligne de crédit est à zéro (get_credit '
  + 'le dit, dans credit_whatsapp ; jamais en Entreprise, où elle est illimitée), propose-lui de la recharger (buy_credit avec '
  + `credit « whatsapp ») avant ses premiers modèles. ${RELIRE_APRES_CONNEXION}`;
/** L'option payée, la ligne pas encore posée (pose refusée, ou la pose automatique coupée) : la recharge attend la ligne. */
const CONNECTE_EN_ATTENTE = 'Le numéro est connecté sans carte chez Meta : ne lui demande aucune carte. Sa ligne de crédit '
  + 's’ouvre sous 24 h ouvrées au plus ; la recharge de la ligne de crédit vient ensuite (get_credit le montrera), '
  + `elle n’est pas possible avant. ${RELIRE_APRES_CONNEXION}`;
/** La carte chez Meta paie : ses étapes, celles de la console. */
const AJOUTER_SA_CARTE = 'Dis-lui tout de suite d’ajouter sa carte chez Meta, sans laquelle les modèles ne partent pas : '
  + numerotees(ETAPES_CARTE_META.map((e) => e.fr));
/** Le texte (1) de la console, dit à la personne : le Support est la seule suite (décision de Julien du 2026-11-13). */
const CONNECTE_AVEC_CARTE = 'Le numéro est connecté avec sa carte chez Meta : le branchement est fini, mais la ligne de '
  + 'crédit ne peut pas le prendre en charge (Meta refuse de le reconnecter sans carte). Dis-le à la personne : pour '
  + `changer, elle écrit au Support de la console. C’est donc sa carte chez Meta qui paie ses messages. ${AJOUTER_SA_CARTE} `
  + RELIRE_APRES_CONNEXION;
const SUITES_CONNECTE: Readonly<Record<Exclude<PaiementDuNumero, 'carte'>, string>> = {
  credit: CONNECTE_PAR_LE_CREDIT, attente: CONNECTE_EN_ATTENTE, avec_carte: CONNECTE_AVEC_CARTE,
};

/** Lu seulement quand le numéro est connecté. Une lecture qui échoue garde la suite d'avant, la carte, et se journalise. */
async function paiementDuNumero(deps: DepsConnexionNumeroMcp, tenantId: string): Promise<PaiementDuNumero> {
  try {
    const wa = deps.creditWhatsapp;
    const [etat, numeros, offre] = await Promise.all([lireEtatLigne(wa, tenantId), wa.vue.numeros(tenantId), wa.option.offre(tenantId)]);
    const avecApplication = tousGardentLApplication(numeros);
    // La ligne aurait pu prendre ce numéro : l'option payée l'attend, ou une Entreprise (sa ligne se pose à la connexion).
    // Ailleurs, la règle ne se lit pas : aucune course à attendre pour un numéro connecté, comme toujours, avec sa carte.
    const ligneAttendue = !avecApplication && (etat === 'en_attente' || (etat === 'a_prendre' && offre === 'entreprise'));
    const avecCarte = ligneAttendue && await wa.option.numeroAvecCarte(tenantId);
    if (avecCarte) return 'avec_carte';
    if (!creditPaieMeta(etat, avecApplication, avecCarte)) return 'carte';
    return etat === 'en_attente' ? 'attente' : 'credit';
  } catch (err) {
    journaliser('error', 'mcp_paiement_du_numero_illisible', { tenantId, err });
    return 'carte';
  }
}

/**
 * 🔴 LA COURSE DE LA CONNEXION SANS CARTE (rouge de la relecture du lot 3v-2b) : le numéro est relié (`linkTenant`) AVANT
 * d'être marqué arrivé par la fenêtre du partenaire et d'avoir sa ligne (quelques secondes d'appels à Meta) ; entre les
 * deux, `numeroAvecCarte` le lit connecté avec sa carte. On relit donc tant qu'elle le dit, jusqu'à la fin de l'attente
 * et au moins cinq pas : un vrai numéro connecté avec sa carte le reste jusqu'au bout.
 */
async function paiementStable(deps: DepsConnexionNumeroMcp, tenantId: string, debut: number): Promise<PaiementDuNumero> {
  const limite = Math.max(debut + DELAI_ATTENTE_MS, deps.maintenant() + 5 * PAS_ATTENTE_MS);
  let p = await paiementDuNumero(deps, tenantId);
  while (p === 'avec_carte' && deps.maintenant() + PAS_ATTENTE_MS <= limite) {
    await deps.attendre(PAS_ATTENTE_MS);
    p = await paiementDuNumero(deps, tenantId);
  }
  return p;
}

const RIEN_ENCORE = 'Rien n’a encore bougé. Si la personne revient sans avoir avancé, redonne-lui le lien en entier. '
  + RAPPEL_ATTENTE;

/** Le bouton de la page après une fenêtre de Meta sans retour (`web/components/ContactPerdu.tsx`, tenu égal par un test). */
export const BOUTON_REPRENDRE = 'Reprendre la connexion';

/**
 * LA FENÊTRE DE META EST REVENUE SANS RETOUR (`EtatConnexion.fenetreSansRetour`, 2026-12-15) : la page affiche son encadré,
 * Claude le dit aussi. Avant, il attendait un quart d'heure sans rien voir, puis rendait la main, pendant que la personne
 * refaisait tout le parcours après avoir redémarré son navigateur (Geral, 2026-12-14).
 * 🔴 UN SEUL TEXTE, QUI NE PARLE PAS D'ABANDON (2026-12-29) : après le code, WhatsApp renvoie vers notre page alors qu'il
 * reste à finir chez Meta (`numero.page_retrouvee`). C'est le chemin normal, et rien ne le distingue d'un départ. Le bouton n'a
 * pas le même nom partout (« Rouvrir la fenêtre de Meta » sur un ordinateur, après une fermeture) : les deux sont dits.
 */
const fenetreSansRetour = (numeroAide: string | null): string => 'Le numéro n’est pas encore relié : il reste à finir chez Meta. C’est courant : après le code, '
  + 'WhatsApp propose de revenir à la page de connexion, avant la fin. Dis-le à la personne simplement, sans parler de panne ni d’abandon : si '
  + `la fenêtre de Meta est encore ouverte, qu’elle y retourne et aille au bout ; sinon, sur la page, « ${BOUTON_REPRENDRE} », ou le bouton qui ouvre la fenêtre de Meta. `
  + 'Inutile de redémarrer le navigateur ou de tout '
  + 'refaire. Si la page n’est plus ouverte, ou si l’heure du lien est passée, rappelle start_whatsapp_connection '
  + 'et écris-lui le lien neuf en entier. '
  + (numeroAide === null ? '' : `Si elle reste bloquée, elle peut nous écrire sur WhatsApp au ${numeroAide} : dis-le-lui. `)
  + RAPPEL_ATTENTE;

/**
 * LA FENÊTRE A ÉTÉ OUVERTE SUR LE CHEMIN API POUR UN NUMÉRO DE L'APPLICATION (`EtatConnexion.numeroDeLApplication`,
 * 2026-12-17) : Meta l'a fermée sur #3441072 (« ce partenaire ne relie pas encore les numéros de l'application »), ce qui
 * est faux pour nous dès que la fenêtre est ouverte en coexistence. L'espace 7jgxyw a écrit au support, persuadé que
 * Messaging Me n'était pas autorisé par Meta, parce que rien ne lui disait de garder l'application. Le lien de cette réponse
 * pose les questions : la personne y répond que son numéro sert dans l'application, ou en saisit un autre.
 */
const NUMERO_DE_L_APPLICATION = 'Meta a refusé le numéro (erreur 3441072) : il sert dans l’application WhatsApp Business, et la '
  + 'fenêtre avait été ouverte pour un numéro qui ne sert dans aucune application. Rien n’est bloqué chez Meta : ce numéro se '
  + 'relie en gardant l’application, ses contacts et ses conversations. Dis-le à la personne si ce n’est pas déjà fait : sur la page, '
  + '« Garder mon application WhatsApp Business » rouvre la bonne fenêtre ; si la page n’est plus ouverte, le lien de connexion repose les '
  + 'questions, et elle y répond que son numéro sert dans l’application WhatsApp Business. Si elle veut au contraire relier un autre numéro, '
  + 'qui ne sert dans aucune application WhatsApp, la même page le permet. ' + RAPPEL_ATTENTE;

/**
 * TOUT EST FAIT CHEZ META, ET RIEN N'EST RELIÉ CHEZ NOUS (`EtatConnexion.finiChezMeta`) : la page n'a jamais reçu le code. La
 * personne se croit au bout : c'est à l'IA de lui dire qu'il reste un bouton.
 */
const FINI_CHEZ_META = 'Tout est fait du côté de Meta, mais notre page n’a pas reçu la fin de la connexion : le numéro n’est pas encore relié. '
  + `Dis-le à la personne simplement, sans parler de panne : qu’elle rouvre la page et touche « ${BOUTON_REPRENDRE} », ou le bouton qui ouvre la `
  + 'fenêtre de Meta. Meta reprend en général ce qui est déjà rempli. Si elle a déjà rouvert la fenêtre, qu’elle '
  + 'aille au bout. Si la page n’est plus ouverte, ou si l’heure du lien est passée, rappelle start_whatsapp_connection et écris-lui le '
  + `lien neuf en entier. ${RAPPEL_ATTENTE}`;

/**
 * L'annonce de Meta est-elle le DERNIER signe ? Un code reçu, ou un numéro refusé parce qu'il sert dans l'application, venus
 * APRÈS elle disent que la personne a recommencé, et leur suite est plus précise. Une fenêtre fermée ou une page quittée, non :
 * c'est justement ainsi que le retour s'est perdu.
 */
const finiChezMetaEnSuspens = (e: EtatConnexion): boolean => e.finiChezMeta !== undefined
  && !(e.code !== null && e.code.recuLe > e.finiChezMeta)
  && !(e.numeroDeLApplication !== undefined && e.numeroDeLApplication > e.finiChezMeta);

/** Un refus sur un numéro de l'application que rien n'a suivi : pas de code arrivé APRÈS lui. */
const numeroDeLApplicationEnSuspens = (e: EtatConnexion): boolean => e.numeroDeLApplication !== undefined
  && !(e.code !== null && e.code.recuLe > e.numeroDeLApplication);

/**
 * Un échec de la fenêtre que rien n'a suivi : pas de code arrivé APRÈS lui (un code reçu ensuite dit que la personne a
 * repris, et c'est lui qu'il faut lui écrire).
 */
const sansRetourEnSuspens = (e: EtatConnexion): boolean => e.fenetreSansRetour !== undefined
  && !(e.code !== null && e.code.recuLe > e.fenetreSansRetour);

/**
 * Le refus d'un numéro de l'application est-il le DERNIER signe de la fenêtre ? Il reste dit une heure, et l'attente ne
 * reçoit plus de mode qui dise que la personne l'a suivi : une fenêtre rouverte APRÈS lui (« Garder mon application ») et
 * revenue sans réponse l'emporte, sinon « Reprendre la connexion » ne serait jamais dit pendant cette heure.
 */
const refusDuNumeroEnDernier = (e: EtatConnexion): boolean => numeroDeLApplicationEnSuspens(e)
  && !(sansRetourEnSuspens(e) && (e.fenetreSansRetour ?? '') > (e.numeroDeLApplication ?? ''));

/**
 * Ce que l'IA dit ensuite, selon l'étape que l'ÉTAT prouve, jamais selon un mode qu'elle aurait demandé. À l'essai 99, elle
 * attendait en silence pendant que la personne ne savait plus où aller, et annonçait le crédit lu avant la connexion (0 €)
 * alors que le crédit offert venait d'arriver.
 * `numeroAide` : lu seulement pour la fenêtre revenue sans réponse.
 */
function suiteDe(e: EtatConnexion, filiereHeritee: unknown, paiement: PaiementDuNumero, numeroAide: string | null): Suite {
  // Avant tout le reste, coexistence comprise (p1xel, 2026-12-15) : l'état ne la dit que tant qu'aucun numéro n'est relié.
  // L'annonce de Meta d'abord : tout est fait chez elle, il ne reste qu'un bouton.
  if (finiChezMetaEnSuspens(e)) return sansLien(FINI_CHEZ_META);
  // Le refus d'un numéro de l'application en API (2026-12-17) passe avant la reprise : sa sortie est une autre fenêtre.
  if (refusDuNumeroEnDernier(e)) return avecLien(NUMERO_DE_L_APPLICATION);
  if (sansRetourEnSuspens(e)) return sansLien(fenetreSansRetour(numeroAide));
  if (e.connecte?.coupee === true) return avecLien(coexistenceCoupee(e.connecte.raisonCoupure));
  const qr = qrEnCours(e, filiereHeritee);
  const fourniApplication = !qr && e.destination === 'application' ? suiteFourniApplication(e) : null;
  if (fourniApplication) return fourniApplication;
  // Un numéro fourni dont l'étape est connue passe avant le compte de l'application, comme dans `lienDuServeur`.
  const application = qr || modeDeReprise(e) === null ? suiteApplication(e, qr) : null;
  if (application) return application;
  if (e.fourni && !e.connecte && !e.code && e.codeDejaCapte && e.destination === undefined) return avecLien(destinationInconnue(e.fourni));
  const commune = suiteCommune(e, paiement);
  return commune === null ? avecLien(RIEN_ENCORE) : sansLien(commune);
}

/** Les suites qui ne dépendent ni d'un compte de l'application ni d'une reprise. `null` : aucun signe de la personne. */
function suiteCommune(e: EtatConnexion, paiement: PaiementDuNumero): string | null {
  if (e.connecte?.aActiver) {
    return 'Le numéro est relié, mais Meta ne l’a pas encore activé : la vérification n’est pas allée au bout. Dis-le à la '
      + 'personne, puis termine la vérification avec elle : request_number_code (Meta envoie un code au numéro, par appel ou '
      + 'par SMS), puis activate_number avec le code qu’elle te donne. Elle peut aussi la terminer dans l’Accueil de la '
      + 'console (« Activer le numéro »).';
  }
  if (e.connecte) {
    if (paiement !== 'carte') return SUITES_CONNECTE[paiement];
    // Le crédit offert est écrit après la liaison, une fois Meta interrogé (relecture du lot) : quelques secondes.
    return `Le numéro est connecté : le branchement est fini. ${AJOUTER_SA_CARTE} Relis ensuite `
      + 'get_setup_state avant d’annoncer la suite : la connexion change l’état de l’espace. Le crédit offert au premier '
      + 'numéro arrive quelques secondes après : s’il est encore à 0, relis une fois quelques secondes plus tard.';
  }
  if (e.code) {
    return 'Écris ce code en entier à la personne, en texte simple : elle le saisit dans la fenêtre de Meta (il s’affiche '
      + `aussi sur la page), puis va jusqu’au dernier écran, « Finish ». ${RAPPEL_ATTENTE}`;
  }
  if (e.fourni && e.appelApplication) return APPEL_DE_L_APPLICATION;
  if (e.fourni) {
    return `Le numéro ${e.fourni} est attribué. Redonne à la personne les étapes de la page si elle ne les a plus : `
      + `${numerotees(ETAPES_NUMERO_FOURNI.map((x) => x.fr))} ${INSISTE_APPEL_SI_REDONNEES}Le code arrivera aussi ici. ${RAPPEL_ATTENTE}`;
  }
  if (e.abonnement?.statut === 'actif') {
    // Payé, mais la réserve s'est vidée entre-temps : la page dit « en préparation », Claude aussi.
    return 'Le paiement est reçu, mais le numéro est encore en préparation : la page l’affichera dès qu’il est prêt. '
      + `Dis-le à la personne, sans lui redonner le lien. ${RAPPEL_ATTENTE}`;
  }
  return null;
}

/** L'état tel que Claude le lit. Le code en clair n'y figure qu'à part (`code`), quand il est arrivé. */
function vueEtat(e: EtatConnexion): Record<string, unknown> {
  return {
    ...(e.application ? { filiere: 'application', compte_application: e.application.statut } : {}),
    numero_fourni: e.fourni,
    code_recu_le: e.code?.recuLe ?? null,
    connecte: e.connecte !== null && !e.connecte.aActiver && e.connecte.coupee !== true,
    a_activer: e.connecte?.aActiver === true,
    abonnement: e.abonnement?.statut ?? null,
    prochaine_echeance: e.abonnement?.periodeFin ?? null,
    inclus_dans_le_pro: e.inclusDansLePro,
    numero_connecte: e.connecte ? (e.connecte.chiffres ? `+${e.connecte.chiffres}` : null) : null,
    // Relié en coexistence (plan 2026-10-24) : le numéro reste dans l'application WhatsApp Business. Coupée par Meta, elle
    // ne compte plus : l'attente dure jusqu'à ce qu'elle soit refaite.
    coexistence: e.connecte?.coexistence === true && e.connecte.coupee !== true,
    ...(e.connecte?.coupee === true ? { coexistence_coupee: true } : {}),
    ...(e.fenetreSansRetour !== undefined ? { fenetre_sans_retour_le: e.fenetreSansRetour } : {}),
    ...(e.numeroDeLApplication !== undefined ? { numero_de_l_application_le: e.numeroDeLApplication } : {}),
    ...(e.finiChezMeta !== undefined ? { fini_chez_meta_le: e.finiChezMeta } : {}),
  };
}
export function creerAccompagnementConnexionNumeroMcp(
  deps: DepsConnexionNumeroMcp,
): AccompagnementConnexionNumeroMcp {
  const signer = async (tenantId: string, userId: string, d: DemandeurDuLien, ou: Pick<LienNumero, 'mode' | 'filiere'>): Promise<string> =>
    adresseDuLien(deps.urlConsole, await deps.signerLien({
      tenantId, userId, ...ou, ...(d.ia === null ? {} : { ia: d.ia }), ...(d.sansVente ? { sansVente: true as const } : {}),
    }));
  /** Un complément : illisible, la consigne s'en passe, comme la page (`GET /embedded-signup/config`). */
  const numeroAide = (tenantId: string): Promise<string | null> => deps.numeroAide(tenantId).catch((err: unknown) => {
    journaliser('error', 'mcp_aide_whatsapp_illisible', { tenantId, err });
    return null;
  });
  return {
    async demarrer(tenantId, userId, demandeur, entree) {
      const etat = await deps.etat(tenantId);
      // Relié par QR code, ou coexistence coupée par Meta : ce même numéro se relie de nouveau par la fenêtre de Meta.
      const relie = etat.application !== undefined || etat.connecte?.coupee === true ? null : etat.connecte;
      if (relie?.aActiver) {
        throw new RefusOutil('Un numéro est déjà relié à cet espace, mais Meta ne l’a pas encore activé : il reste à finir sa '
          + 'vérification : request_number_code puis activate_number, ou l’Accueil de la console (« Activer le numéro »).', 'conflict');
      }
      if (relie) throw new RefusOutil('Cet espace a déjà un numéro WhatsApp connecté : il n’y a rien à brancher.', 'conflict');
      const ou = lienDuServeur(etat, entree.filiereHeritee);
      const url = await signer(tenantId, userId, demandeur, ou);
      return {
        url,
        expire_le: new Date(deps.maintenant() + DUREE_LIEN_NUMERO_MS).toISOString(),
        consigne: consigneDuLien(url, ou.mode !== undefined),
      };
    },

    async suivre(tenantId, userId, demandeur, entree) {
      const connu = entree.etatConnu;
      if (connu !== undefined && (typeof connu !== 'string' || !EMPREINTE_RE.test(connu))) {
        throw new RefusOutil('etat_connu : l’empreinte rendue par l’appel précédent (16 caractères hexadécimaux)', 'invalid_args');
      }
      const debut = deps.maintenant();
      for (;;) {
        const e = await deps.etat(tenantId);
        const empreinte = empreinteEtat(e);
        const change = connu === undefined || empreinte !== connu;
        if (change || deps.maintenant() - debut + PAS_ATTENTE_MS > DELAI_ATTENTE_MS) {
          const suite = suiteDe(
            e, entree.filiereHeritee,
            e.connecte && !e.connecte.aActiver ? await paiementStable(deps, tenantId, debut) : 'carte',
            sansRetourEnSuspens(e) ? await numeroAide(tenantId) : null,
          );
          const lien = suite.avecLien ? await signer(tenantId, userId, demandeur, lienDuServeur(e, entree.filiereHeritee)) : null;
          return {
            change,
            etat: vueEtat(e),
            code: e.code?.code ?? null,
            empreinte,
            lien,
            suite: lien === null ? suite.texte : suite.texte + rappelDuLien(lien),
          };
        }
        await deps.attendre(PAS_ATTENTE_MS);
      }
    },
  };
}
