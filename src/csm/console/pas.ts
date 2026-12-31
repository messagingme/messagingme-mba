import type { ChatMessage, GatewayChatClient, OutilExpose, ReponseChat } from '../../agent/llm/chat-client';
import { besoinPourLaConsole, consigneDeLaConsole, famillePourLaConsole } from '../consigne';
import { etatDuBudget, solderLePas, voieDuPas, type DepsBudgetCsm, type EtatBudgetCsm } from './budget';
import type { AppelantCsm, ExecuteurOutilsCsm, ResultatOutilCsm } from './executeur';
import {
  accordAttendu, annulerLesAppelsEnAttente, APPELER_OUTIL, appelsEnAttente, argumentsEffectifs, argumentsLus, atteste, borneDuResultat,
  ECRITURES_QUI_REMPLACENT_UN_CONTENU, estLectureDeTiers,
  filVersMessages, MAX_ENTREES, MAX_PAS_PAR_MESSAGE, nomEffectif, nouvelId, OUI_MAX, poseSaQuestion, sortVersUneAdresse,
  raisonDAccord, reduireLesAnciens, RESULTAT_INCONNU, RESULTAT_REFUSE, suiteDue, texteDeLEssai, texteDuTunnel, tronquer, vueDuFil,
  type AppelDuCsm, type AppelEnAttente, type EntreeFil, type EntreeOutil, type EssaiConsole, type EtapeTunnel, type RaisonDAccord,
  type VueEntree,
} from './fil';
import {
  ARGS_DE_SEANCE, cheminDEmmener, cheminDeLaConsole, chercherOutils, decrireOutil, jamaisDansLaConsole, outilsDeSeanceExposes,
  outilsDuCsmConsole, type NomOutilDeSeance, type OutilTrouve,
} from './outils';
import type { ChangementSeance, SeanceCsm, SeanceCsmStore } from './seance-store.pg';
import { cheminDuRepere, repere } from '../reperes';
import {
  aSonEcran, boutonDeLExclusion, BOUTONS_DES_EXCLUSIONS, cibleDeLEcriture, exclusionParSesArguments, gesteDeLEcriture, lu,
  ouiDeLEcriture, type BoutonMontre,
} from './cibles';
import { OUTILS } from '../../mcp/outils';
import { outilsDuMarchand, texteDuMarchand } from '../../mcp/marchand';
import {
  carteDIntegration, demandeLEssai, elementsDuRepere, ouiAttendu, TESTID_CSM, type CibleConsole, type GesteDeOui, type RefusDuOui, type TypeObjetCsm,
} from '../../../web/lib/partage/cibles-console';
import { accompagneLeTunnel } from '../../../web/lib/partage/tunnel-csm';
import { avecLaFiche, ficheJointe, LIGNE_RENDEZ_VOUS, OUTIL_DE_L_ESCALADE } from './escalade';
import { ficheBesoinSchema } from '../fiche-besoin';
import { pageStripeDeLEcriture } from './page-stripe';
import { pageDeStripeServie } from '../../../web/lib/partage/page-stripe';
import { pageDeRendezVous } from '../../../web/lib/partage/rendez-vous';
import { NOMS_OFFRES } from '../../offres/offre-des-outils';
import { entreeDeLaFaq, indexDeLaFaq } from '../../aide/faq';
import { dire, entreeServie, ficheServie, source, type Parole } from '../../agences/parole';
import { reglesPourLaConsole } from '../../aide/regles-whatsapp';
import { indexDesFiches, lireFicheAide, type FicheIndexee } from '../../aide/fiche-disque';
import type { Devise } from '../../../web/lib/partage/devises';
import type { ClientAOuvrir, CsmDeLAgence } from './agence';

/**
 * UN PAS DU CSM DE LA CONSOLE (lot 4, livraison 4.2). Le navigateur mène la boucle, un pas par requête : un pas fait SOIT
 * UN appel d'outil en attente, SOIT un appel au modèle (80 s au plus, sa réponse bornée), suivi au besoin de sa réécriture
 * à une seule question (4.4 d), bornée par ce qui reste du pas (`PAS_MAX_MS`). Un outil répond déjà dans le délai d'une
 * requête (Claude Code les appelle par HTTP, derrière le même Cloudflare) : un seul par pas reste sous les 100 s de
 * Cloudflare, et le panneau montre chaque outil à mesure. Un panneau fermé met la séance en pause.
 *
 * 🔴 LA CONSIGNE NE CHANGE PAS D'UN PAS À L'AUTRE (relecture de la 4.2) : le cache du Gateway relit les outils et la
 * consigne au dixième du prix tant que ce préfixe est identique. Ce qui change (l'écran affiché) voyage avec le message de
 * la personne, le budget reste au panneau, et le fil n'est réduit qu'à un message neuf, jamais entre deux pas.
 *
 * 🔴 SOUS BAIL : un seul pas à la fois par séance (`SeanceCsmStore.prendreBail`), chaque écriture le porte et le prolonge,
 * et il se rend sur chaque sortie. Un pas qui le perd (une copie trop lente, reprise par une autre) n'écrit plus rien.
 * 🔴 L'ACCORD DE L'ADMIN (`raisonDAccord`) : un outil qui sort vers une adresse prise dans la conversation, un import de
 * fiches consentantes, une écriture payée sur le crédit IA (transcrire un vocal, lot 7 de la parité), une écriture qui
 * remplace ou vide des valeurs sur des fiches (un champ posé en masse, des champs vidés) ou un contenu (le brouillon d'un
 * formulaire, un message RCS, le corps d'un modèle d'e-mail, un champ vidé d'un brouillon de publicité, les mesures d'un
 * tableau, lot 8 ; ce que l'agent de Meta sait et fait, et son plafond de dépense, lot 9), et toute écriture tant qu'un texte de tiers (un message, une fiche de contact, un vocal transcrit) reste
 * dans le contexte, s'arrêtent en `a_accorder`, et ne partent que si l'admin l'accorde dans le panneau (`accorder`).
 */

/**
 * Ce que la séance a le droit d'écrire (parité des deux CSM, lot 1), donné par l'appelant, jamais stocké. `console` : la
 * personne est là, toute écriture qui a son écran (`aSonEcran`) passe ; `suivi` : la séance sans personne du suivi après
 * séance (6.2) n'écrit que sa liste et le bouton du oui (`propose_go_live`), un scénario seulement en brouillon, et ne lit
 * ni ne sort jamais vers un tiers (`refusDeLaPolitique`) ; le reste attend la personne. `agence` : la séance dans l'espace d'une
 * agence, sa consigne et ses outils à elle, et AUCUN autre (`agence.ts`).
 */
export type PolitiqueCsm = { mode: 'console' } | { mode: 'suivi'; ecritures: ReadonlySet<string> } | { mode: 'agence'; agence: CsmDeLAgence };

export interface DepsPasCsm {
  seances: SeanceCsmStore;
  /** REQUISE : un câblage qui l'oublierait ne compilerait pas (la séance de la console passe `{ mode: 'console' }`). */
  politique: PolitiqueCsm;
  budget: DepsBudgetCsm;
  /** Le client du Gateway sur NOTRE clé (`gatewayAide`) : le crédit du client paie après, par débit (`budget.ts`). */
  modele: Pick<GatewayChatClient, 'completer'>;
  nomDuModele: string;
  outils: ExecuteurOutilsCsm;
  /** L'adresse de la console (`APP_URL`), pour qu'`emmener` n'ouvre qu'elle. */
  appUrl: string;
  /**
   * La page de réservation de l'équipe (`CSM_LIEN_RENDEZ_VOUS`, 4.6 a), ou `null` : sans elle, une demande au Support part
   * sans bouton de rendez-vous, et l'équipe en propose un en réponse. Requise, pour qu'un câblage oublié ne compile pas.
   */
  lienRendezVous: string | null;
  /** Au nom de qui le CSM parle à cet espace (`AdressesDesEspaces.parole`) : `null`, au nôtre. */
  paroleDe: (tenantId: string) => Promise<Parole | null>;
  /** La devise où cet espace lit ses prix : le CSM les dit dans celle-là. */
  deviseDe: (tenantId: string) => Promise<Devise>;
  maintenant?: () => Date;
  journaliser: (message: string, detail: Record<string, unknown>) => void;
}

/** L'écran que la personne regardait quand elle a écrit ou quand le pas est parti, tel que le panneau le dit. */
export interface EcranAffiche {
  cle: string | null;
  chemin: string;
}

export type IssueCsm =
  | { issue: 'ok'; suite: boolean }
  | { issue: 'occupee' }
  | { issue: 'introuvable' }
  | { issue: 'pleine' }
  | { issue: 'budget'; cause: 'credit' | 'plafond' | 'agence' }
  | { issue: 'modele' }
  /**
   * Un geste de la console que le CSM n'attend pas : un essai que son dernier message n'a pas demandé (4.4 f), une étape
   * d'une page qu'il n'accompagne pas (4.5), un clic sur un bouton qu'il n'a pas préparé, déjà transmis ou pas abouti
   * (lot 6). Rien n'entre, rien ne se paie.
   */
  | { issue: 'non_demande' };

/** Le bail d'un pas : plus long qu'un pas (au plus une minute et demie, `PAS_MAX_MS`), prolongé à chaque écriture. */
export const BAIL_SECONDES = 150;
/** Le plafond d'une réponse du modèle : une réponse qui s'étire ne dépasse pas le délai d'un pas. */
export const SORTIE_MAX_JETONS = 4096;
/** Le délai d'un appel au modèle : sous le délai de Cloudflare (100 s), le reste du pas compris. */
export const DELAI_MODELE_MS = 80_000;
/**
 * 🔴 Le temps d'un pas qui appelle le modèle, sa réécriture comprise (relecture de la 4.4 d) : sous les 100 s de Cloudflare
 * et sous le bail. Deux appels de 80 s l'un après l'autre dépassaient les deux : le 524, puis le bail repris par un autre
 * pas, et la réponse déjà payée perdue. La réécriture n'a que ce qui reste, et ne part pas s'il reste moins de
 * `REECRITURE_MIN_MS`.
 */
export const PAS_MAX_MS = 90_000;
const REECRITURE_MIN_MS = 10_000;
/** L'espace pour le compte de qui l'appel part sur notre clé : aucun (le client du Gateway sans résolveur). */
const AUCUN_ESPACE_PAYEUR = '';

export const TEXTE_ARRET = 'Je m’arrête ici : j’ai déjà fait beaucoup de pas depuis votre dernier message. Dites-moi si je'
  + ' continue, ou ce que vous voulez changer.';
export const TEXTE_VIDE = 'Je n’ai rien à ajouter pour l’instant : dites-moi la suite.';

/** Le bail perdu en cours de pas : plus rien ne s'écrit, la requête rend 409. */
class BailPerdu extends Error {}

const maintenantDe = (deps: DepsPasCsm): Date => (deps.maintenant ? deps.maintenant() : new Date());

function remplacer(fil: readonly EntreeFil[], id: string, par: EntreeFil): EntreeFil[] {
  return fil.map((e) => (e.id === id ? par : e));
}

/** Prend le bail, fait `faire` sous lui, le rend sur chaque sortie. */
async function sousBail(
  deps: DepsPasCsm, qui: AppelantCsm,
  faire: (seance: SeanceCsm, ecrire: (c: ChangementSeance) => Promise<void>) => Promise<IssueCsm>,
): Promise<IssueCsm> {
  const jeton = await deps.seances.prendreBail(qui.tenantId, qui.userId, qui.seanceId, BAIL_SECONDES);
  if (jeton === null) {
    const s = await deps.seances.lire(qui.tenantId, qui.userId, qui.seanceId);
    return s === null || !s.ouverte ? { issue: 'introuvable' } : { issue: 'occupee' };
  }
  try {
    const seance = await deps.seances.lire(qui.tenantId, qui.userId, qui.seanceId);
    if (seance === null || !seance.ouverte) return { issue: 'introuvable' };
    const ecrire = async (c: ChangementSeance): Promise<void> => {
      if (!(await deps.seances.ecrire(qui.tenantId, qui.seanceId, jeton, c, BAIL_SECONDES))) throw new BailPerdu();
    };
    return await faire(seance, ecrire);
  } catch (err) {
    if (err instanceof BailPerdu) return { issue: 'occupee' };
    throw err;
  } finally {
    await deps.seances.rendreBail(qui.tenantId, qui.seanceId, jeton);
  }
}

/**
 * Le message de la personne : les appels qui n'ont pas commencé s'annulent (l'ordre que le modèle exige), les anciens
 * résultats se réduisent (ici seulement : entre deux pas, le fil ne change qu'à sa fin, et le cache le relit), et le
 * compte des pas repart. L'écran n'entre que vérifié : un chemin de la console, jamais un texte libre du corps.
 */
export async function ecrireMessage(deps: DepsPasCsm, qui: AppelantCsm, texte: string, ecran: EcranAffiche | null): Promise<IssueCsm> {
  const chemin = ecran === null ? null : cheminDeLaConsole(ecran.chemin, deps.appUrl);
  return ajouterDeLaPersonne(deps, qui, (_fil, le) => ({ id: nouvelId(), role: 'client', texte, ecran: chemin, le }));
}

/**
 * L'essai que la personne vient de faire dans la console (4.4 f, Julien : « le CSM voit lui-même le résultat ») : il entre
 * comme un message d'elle, et le pas suivant le fait lire au modèle. 🔴 SEULEMENT S'IL L'A DEMANDÉ : un texte du CSM depuis
 * la dernière entrée de la personne lie cet appel (`demandeLEssai`, la même règle que le panneau). Sinon rien n'entre, et
 * aucun pas ne se paie.
 */
export async function ecrireEssai(deps: DepsPasCsm, qui: AppelantCsm, essai: EssaiConsole): Promise<IssueCsm> {
  return ajouterDeLaPersonne(deps, qui, (fil, le) => (!demandeLEssai(fil, essai.requete_id) ? null : {
    id: nouvelId(), role: 'essai', requete_id: essai.requete_id, nom: essai.nom, ok: essai.ok, statut: essai.statut,
    resultat: texteDeLEssai(essai), le,
  }));
}

/**
 * L'étape que la page « Connecter WhatsApp » affiche (4.5, décision de Julien : le CSM accompagne la page, question par
 * question) : elle entre comme un geste de la personne, et le pas suivant la fait expliquer au modèle. 🔴 SEULEMENT S'IL
 * ACCOMPAGNE LA PAGE (`accompagneLeTunnel`, la même règle que le panneau) : une page parcourue sans lui ne lui coûte rien.
 */
export async function ecrireTunnel(deps: DepsPasCsm, qui: AppelantCsm, etape: EtapeTunnel): Promise<IssueCsm> {
  return ajouterDeLaPersonne(deps, qui, (fil, le) => (!accompagneLeTunnel(fil) ? null : {
    id: nouvelId(), role: 'tunnel', etape: etape.etape, question: etape.question?.texte ?? null, resultat: texteDuTunnel(etape), le,
  }));
}

/** Les états d'un bouton du oui qui se transmettent au CSM : le clic a abouti, ou s'est arrêté sur un refus d'une action. */
const OUI_TERMINES: ReadonlySet<string> = new Set(['faite', 'echouee']);
/**
 * Les états d'un bouton dont le clic a été REFUSÉ par la page (relecture du lot 6) : rien n'est parti, le bouton attend
 * encore, a expiré ou a été remplacé. Seul un clic transmis comme refusé les accepte.
 */
const OUI_INTACTS: ReadonlySet<string> = new Set(['proposee', 'expiree', 'remplacee']);

/** Ce que le CSM fait d'un clic refusé, selon le code de la page. */
const SUITE_DU_REFUS: Readonly<Record<RefusDuOui, string>> = {
  expiree: 'le bouton a expiré (24 heures après sa préparation) : préparez-le de nouveau',
  remplacee: 'un bouton plus récent le remplace : donnez-lui le dernier',
  modifiee: 'ce qui lui a été montré a changé depuis : préparez-le de nouveau, et redites ce qu’il fera',
  impossible: 'ce qui lui a été montré n’est plus possible : relisez l’espace, puis préparez-le de nouveau',
  indisponible: 'un service était indisponible : le même bouton resservira, qu’elle reclique dans un instant',
  modele_en_validation: 'un modèle attend encore l’approbation de Meta : le même bouton resservira une fois approuvé',
  autre: 'la page dit pourquoi : relisez le bouton (`get_go_live`) avant de rien proposer',
};

/**
 * Ce que le serveur RELIT du clic transmis (parité des deux CSM, lot 6), jamais ce que le navigateur en dit : l'état du
 * bouton par `get_go_live`, ou, pour le « Publier » de l'éditeur, la version en ligne du scénario par
 * `list_scenario_versions`, qui doit avoir été publiée APRÈS la préparation du bouton (`prepareLe`). `null` : rien n'a
 * abouti, ni n'a été refusé par la page (le bouton tourne encore, la lecture échoue, une publication d'avant), et rien n'entre.
 */
async function relireLeOui(
  deps: DepsPasCsm, qui: AppelantCsm, geste: GesteDeOui, ouiId: string, prepareLe: string,
): Promise<{ bouton: string; etat: string; texte: string } | null> {
  try {
    if ('go_live' in geste) {
      const r = await deps.outils.appeler(qui, 'get_go_live', { id: ouiId });
      const etat = lu(r.valeur, 'etat');
      if (r.erreur || typeof etat !== 'string') return null;
      const libelle = lu(r.valeur, 'libelle');
      const bouton = typeof libelle === 'string' ? libelle.slice(0, 200) : 'Mettre en ligne';
      if (OUI_TERMINES.has(etat)) {
        return {
          bouton, etat,
          texte: tronquer(`Le bouton « ${bouton} » de la page du oui (go_live_id ${ouiId}), cliqué : ${etat}.\n${r.texte}`, OUI_MAX),
        };
      }
      // 🔴 Un clic que la page a refusé (relecture du lot 6) : rien n'est parti, et le bouton relu le confirme.
      if (geste.refus === undefined || !OUI_INTACTS.has(etat)) return null;
      return {
        bouton, etat: 'refuse',
        texte: `La personne a cliqué le bouton « ${bouton} » de la page du oui (go_live_id ${ouiId}), et la page a refusé le`
          + ` clic : rien n’est parti, le bouton est « ${etat} ». La suite : ${SUITE_DU_REFUS[geste.refus]}.`,
      };
    }
    const r = await deps.outils.appeler(qui, 'list_scenario_versions', { scenario: geste.scenario });
    const versions = lu(r.valeur, 'versions');
    const enLigne = Array.isArray(versions) ? versions[0] : undefined;
    const publieeLe = lu(enLigne, 'publiee_le');
    const apres = typeof publieeLe === 'string' && Date.parse(publieeLe) > Date.parse(prepareLe);
    if (r.erreur || lu(enLigne, 'en_ligne') !== true || !apres) return null;
    const nom = lu(r.valeur, 'nom');
    const numero = lu(enLigne, 'numero');
    return {
      bouton: 'Publier', etat: 'publie',
      texte: `Le scénario${typeof nom === 'string' ? ` « ${nom.slice(0, 200)} »` : ''} (${geste.scenario}) vient d’être publié depuis`
        + ` son éditeur (son bouton « Publier »), sans passer par la page du oui : sa version${typeof numero === 'number' ? ` ${numero}` : ''}`
        + ` est en ligne depuis ${publieeLe}. Le bouton de la page du oui que vous aviez préparé (go_live_id ${ouiId}) ne sert`
        + ' plus pour lui. La personne a pu le retoucher dans l’éditeur avant : relisez-le (`get_scenario`) avant d’en dire le détail.',
    };
  } catch (err) {
    deps.journaliser('csm_oui_illisible', { err, tenantId: qui.tenantId, seanceId: qui.seanceId });
    return null;
  }
}

/**
 * 🔴 LE CLIC DE LA PERSONNE SUR UN BOUTON QUE LE CSM A PRÉPARÉ (parité des deux CSM, lot 6, Julien à l'essai 401 : « j'ai
 * appuyé sur Publier les modifications et le CSM aurait dû avancer ; c'est moi qui suis obligé de le relancer ») : il entre
 * comme un geste d'elle, et le pas suivant fait enchaîner le modèle. Quatre gardes : le bouton a été préparé DANS CETTE
 * SÉANCE et son clic n'est pas déjà entré (`ouiAttendu` : jamais deux fois pour le même clic, donc jamais en boucle) ;
 * le serveur relit ce qui a été fait (`relireLeOui`), jamais ce que le navigateur en dit ; rien n'entre pendant qu'un pas
 * tourne (le bail) ni quand un appel attend l'accord de l'admin (ses boutons à lui d'abord) ; et rien ne part sans son clic,
 * puisque l'entrée ne fait que dire ce qu'il a fait. Un clic refusé par la page entre aussi (`refuse`), relu de même : rien
 * n'est parti, et le CSM dit quoi faire ; il ne ferme pas le bouton, qui peut resservir.
 */
export async function ecrireOui(deps: DepsPasCsm, qui: AppelantCsm, geste: GesteDeOui): Promise<IssueCsm> {
  return ajouterDeLaPersonne(deps, qui, async (fil, le) => {
    const attendu = ouiAttendu(fil, geste);
    if (attendu === null) return null;
    const relu = await relireLeOui(deps, qui, geste, attendu.go_live, attendu.le);
    return relu === null ? null : {
      id: nouvelId(), role: 'oui', go_live: attendu.go_live, scenario: 'scenario' in geste ? geste.scenario : null,
      bouton: relu.bouton, etat: relu.etat, resultat: relu.texte, le,
    };
  }, true);
}

/**
 * Ce qui vient de la personne (un message, un essai, une étape de la page du numéro, un clic) : les appels qui n'ont pas
 * commencé s'annulent (l'ordre que le modèle exige), les anciens résultats se réduisent (ici seulement : entre deux pas, le
 * fil ne change qu'à sa fin, et le cache le relit), et le compte des pas repart. `entree` rend `null` quand le fil ne
 * l'attend pas (un geste que le CSM n'a pas demandé n'entre pas). `apresLAccord` : un geste transmis par la console attend
 * que l'admin ait répondu à l'accord en cours, au lieu d'annuler l'appel qui l'attend.
 */
async function ajouterDeLaPersonne(
  deps: DepsPasCsm, qui: AppelantCsm, entree: (fil: readonly EntreeFil[], le: string) => EntreeFil | null | Promise<EntreeFil | null>,
  apresLAccord = false,
): Promise<IssueCsm> {
  return sousBail(deps, qui, async (seance, ecrire) => {
    if (seance.fil.length >= MAX_ENTREES) return { issue: 'pleine' };
    if (apresLAccord && accordAttendu(seance.fil) !== null) return { issue: 'occupee' };
    const le = maintenantDe(deps).toISOString();
    const e = await entree(seance.fil, le);
    if (e === null) return { issue: 'non_demande' };
    const fil = reduireLesAnciens([...annulerLesAppelsEnAttente(seance.fil, le), e]);
    await ecrire({ fil, pasDepuisMessage: 0 });
    return { issue: 'ok', suite: true };
  });
}

/** L'accord ou le refus de l'admin pour l'appel qui l'attend. */
export async function accorder(deps: DepsPasCsm, qui: AppelantCsm, appelId: string, accorde: boolean): Promise<IssueCsm> {
  return sousBail(deps, qui, async (seance, ecrire) => {
    const a = accordAttendu(seance.fil);
    if (a === null || a.entree === null || a.appel.id !== appelId) return { issue: 'introuvable' };
    const entree: EntreeOutil = accorde
      ? { ...a.entree, etat: 'accorde' }
      : { ...a.entree, etat: 'refuse', resultat: RESULTAT_REFUSE, erreur: true };
    await ecrire({ fil: remplacer(seance.fil, a.entree.id, entree) });
    return { issue: 'ok', suite: true };
  });
}

/** Un pas : les appels en attente, ou un appel au modèle, ou rien quand c'est au tour de la personne. */
export async function unPas(deps: DepsPasCsm, qui: AppelantCsm): Promise<IssueCsm> {
  return sousBail(deps, qui, async (seance, ecrire) => {
    const attente = appelsEnAttente(seance.fil);
    if (attente.length > 0) return executerLesAppels(deps, qui, seance, attente, ecrire);
    if (!suiteDue(seance.fil)) return { issue: 'ok', suite: false };
    return appelerLeModele(deps, qui, seance, ecrire);
  });
}

async function executerLesAppels(
  deps: DepsPasCsm, qui: AppelantCsm, seance: SeanceCsm, attente: AppelEnAttente[], ecrire: (c: ChangementSeance) => Promise<void>,
): Promise<IssueCsm> {
  let fil = [...seance.fil];
  for (const a of attente) {
    if (a.entree?.etat === 'a_accorder') return { issue: 'ok', suite: false };
    const le = maintenantDe(deps).toISOString();
    // Une marque sans résultat : la copie qui faisait l'appel a été tuée. Il a peut-être eu lieu : on ne le rejoue pas.
    if (a.entree?.etat === 'en_cours') {
      fil = remplacer(fil, a.entree.id, { ...a.entree, etat: 'inconnu', resultat: RESULTAT_INCONNU, erreur: true, le });
      await ecrire({ fil });
      continue;
    }
    if (a.entree === null) {
      // 🔴 LES REFUS D'AVANT L'APPEL PASSENT AVANT L'ACCORD (6.2, décision 2) : un appel que le catalogue, une exclusion ou
      // la politique refusent ne passe jamais en `a_accorder`, et l'administrateur n'accorde jamais ce qui serait refusé
      // ensuite. Rien ne part : le refus s'écrit d'un coup, sans marque.
      const juge = jugerLAppel(a.appel, deps.politique, await nomsDuCatalogue(deps));
      if (juge.refus !== null) {
        // Le bouton d'une exclusion s'ouvre et s'entoure comme l'écran d'une action (cartographie des campagnes).
        const b = juge.bouton;
        fil = [...fil, {
          ...entreeOutil(a.appel, 'fait', le), resultat: tronquer(juge.refus), erreur: true,
          ...(b === undefined ? {} : { emmener: b.chemin, montrer: b.testid }),
        }];
        await ecrire({ fil });
        return { issue: 'ok', suite: true };
      }
      if (raisonDAccord(nomEffectif(a.appel), fil, argumentsLus(a.appel)) !== null) {
        fil = [...fil, entreeOutil(a.appel, 'a_accorder', le)];
        await ecrire({ fil });
        return { issue: 'ok', suite: false };
      }
    }
    // La marque, AVANT l'appel : un pas qui la retrouve sans résultat sait que l'appel est parti.
    const marque: EntreeOutil = a.entree !== null ? { ...a.entree, etat: 'en_cours', le } : entreeOutil(a.appel, 'en_cours', le);
    fil = a.entree !== null ? remplacer(fil, a.entree.id, marque) : [...fil, marque];
    await ecrire({ fil });
    const r = await executerUnAppel(deps, qui, a.appel, seance.fiche);
    const fait: EntreeOutil = {
      ...marque, etat: 'fait', resultat: tronquer(r.texte, borneDuResultat(marque.outil)), erreur: r.erreur, ecran: r.ecran,
      emmener: r.emmener ?? null, montrer: r.montrer ?? null, rendez_vous: r.rendezVous ?? null, go_live: r.goLive ?? null,
      page_stripe: r.pageStripe ?? null, client_a_ouvrir: r.clientAOuvrir ?? null, le: maintenantDe(deps).toISOString(),
    };
    fil = remplacer(fil, marque.id, fait);
    await ecrire(r.fiche !== undefined ? { fil, fiche: r.fiche } : { fil });
    // Un seul outil par pas : le suivant part au pas suivant, sous le délai de Cloudflare.
    return { issue: 'ok', suite: true };
  }
  return { issue: 'ok', suite: true };
}

function entreeOutil(appel: AppelDuCsm, etat: EntreeOutil['etat'], le: string): EntreeOutil {
  return {
    id: nouvelId(), role: 'outil', appel_id: appel.id, outil: nomEffectif(appel), etat, resultat: null, ecran: null, erreur: false,
    emmener: null, montrer: null, rendez_vous: null, go_live: null, le,
  };
}

/**
 * Ce qu'un appel rend au pas : le résultat, et pour un outil de séance l'écran à ouvrir ou la fiche notée ; pour une demande
 * au Support partie, la page de réservation que le panneau montre (4.6 a).
 */
export type ResultatDuPas = ResultatOutilCsm & {
  emmener?: string; montrer?: string; fiche?: unknown; rendezVous?: string; goLive?: string;
  /** La page de Stripe que le panneau ouvre par un bouton (lot 12). */
  pageStripe?: string;
  /** Le client que l'agence ouvre par un bouton (`agence.ts`). */
  clientAOuvrir?: ClientAOuvrir;
};

const refus = (texte: string): ResultatDuPas => ({ texte, erreur: true, ecran: null });

/** Les premières erreurs d'une validation, dites au modèle pour qu'il corrige (jamais le schéma entier). */
export function erreursDe(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues.slice(0, 5).map((i) => `${i.path.map(String).join('.') || '(racine)'} : ${i.message}`).join(' ; ');
}

function estNomDeSeance(nom: string): nom is NomOutilDeSeance {
  return Object.hasOwn(ARGS_DE_SEANCE, nom);
}

/** Le refus d'un geste que la personne fait elle-même, sur son écran : le CSM le montre et dit le geste (décision 2). */
const aFaireFaire = (nom: string, pourquoi: string): string => `Pas par vous : \`${nom}\` ${pourquoi}. La personne le fait`
  + ' elle-même : ouvrez l’écran où il se fait (`emmener`) et dites-lui le geste exact, le bouton compris.';

/** Ce qui s'entoure quand c'est un cadre à remplir plutôt que le bouton seul. */
const CADRES_A_REMPLIR: Partial<Record<TypeObjetCsm, string>> = {
  creation: 'l’encadré à remplir, dont le', conversation_repondre: 'la barre de réponse, dont le',
};

/**
 * Le refus d'une exclusion dont la console sait montrer le bouton (cartographie des campagnes, décision 3) : l'écran
 * s'ouvre et le bouton s'entoure d'eux-mêmes, et le CSM reçoit le lien du geste à écrire tel quel, comme celui d'une
 * écriture (4.4 f). Dit comme une intention : le panneau la retient pendant une saisie dans la page, et au téléphone.
 */
function aFaireMontrer(nom: string, pourquoi: string, m: BoutonMontre): string {
  const debut = `Pas par vous : \`${nom}\` ${pourquoi}. La personne le fait elle-même, sur son écran : la console l’ouvre à`
    + ` côté du panneau (${m.cible.chemin})`;
  const geste = m.lien === null
    ? ` ; l’appel ne désigne pas l’objet, donc rien n’y est entouré : lisez son identifiant (${m.bouton.lecture}) et dites-lui le`
      + ` geste exact, le bouton « ${m.bouton.libelle} » compris.`
    : ` et y entoure ${CADRES_A_REMPLIR[m.bouton.objet] ?? 'son'} bouton « ${m.bouton.libelle} ».`
      + ' Écrivez-lui ce lien tel quel, il désigne CE bouton : '
      + `[« ${m.bouton.libelle} »](${m.lien}).`;
  return `${debut}${geste} À lui dire avec le geste : ${m.bouton.note}. Rien ne change avant son clic.`;
}

/**
 * Une écriture : un outil MCP dont les annotations ne disent pas « lecture ». Exportée pour l'univers des écritures que
 * `tests/csm-cibles.test.ts` tient : celui que la politique de la console juge ici, et pas une copie.
 */
export const ECRITURES_MCP: ReadonlySet<string> = new Set(OUTILS.filter((o) => !o.annotations.readOnlyHint).map((o) => o.nom));

/** Les outils de séance qui agissent sur l'écran de la personne ou sur sa fiche : rien à y faire quand personne ne regarde. */
const SEANCE_POUR_LA_PERSONNE: ReadonlySet<string> = new Set<NomOutilDeSeance>(['noter_besoin', 'emmener', 'montrer']);

/** Les écritures de scénario qu'un suivi ne fait qu'en brouillon (`brouillon: true`) : rien ne se publie sans le clic. */
const SCENARIOS_EN_BROUILLON: ReadonlySet<string> = new Set(['create_scenario', 'update_scenario']);

/**
 * Le début de tout refus de la politique d'un suivi (6.2) : la correction le lit dans le fil pour dire que le défaut
 * demandait plus que ce que le suivi peut faire (la cause `hors_portee`), plutôt qu'une séance sans proposition.
 */
export const DEBUT_REFUS_DU_SUIVI = 'Refusé dans ce suivi, où personne ne regarde';

/**
 * Le refus de la politique de la séance pour cet outil, ou `null`. 🔴 Il vaut pour TOUT appel, direct ou par
 * `appeler_outil` : la séance sans personne du suivi n'écrit jamais hors de sa liste, quel que soit le chemin.
 * 🔴 Le suivi ne lit JAMAIS un texte de tiers et ne sort jamais (décision de Julien du 2026-12-16) : le garde-fou contre un
 * texte piégé reste entier, sans personne pour accorder quoi que ce soit. Un scénario ne s'y écrit qu'en brouillon, l'argument
 * vérifié ici, jamais supposé.
 */
function refusDeLaPolitique(politique: Exclude<PolitiqueCsm, { mode: 'agence' }>, nom: string, args: Record<string, unknown>): string | null {
  if (politique.mode === 'console') {
    if (!ECRITURES_MCP.has(nom)) return null;
    return aSonEcran(nom) ? null : aFaireFaire(nom, 'écrit dans l’espace sans que la console sache encore le montrer');
  }
  const refuse = (pourquoi: string): string => `${DEBUT_REFUS_DU_SUIVI} : \`${nom}\` ${pourquoi}`;
  if (SEANCE_POUR_LA_PERSONNE.has(nom)) return refuse('agit sur l’écran ou la fiche de la personne, et personne ne regarde.');
  if (sortVersUneAdresse(nom, args)) return refuse('sort vers une adresse, et personne n’est là pour l’accorder.');
  if (estLectureDeTiers(nom)) {
    return refuse('rend un texte écrit par des tiers (un contact, un système du client), que le suivi ne lit jamais.');
  }
  if (!ECRITURES_MCP.has(nom)) return null;
  if (nom !== 'propose_go_live' && !politique.ecritures.has(nom)) {
    return refuse(`écrit hors de ce que le suivi écrit (${[...politique.ecritures, 'propose_go_live'].join(', ')}) : la correction attend la personne.`);
  }
  if (SCENARIOS_EN_BROUILLON.has(nom) && args.brouillon !== true) {
    return refuse('ne s’écrit ici qu’en brouillon : passez `brouillon: true`, puis proposez-le par `propose_go_live`.');
  }
  return null;
}

/**
 * Un appel jugé avant de partir : refusé (le texte que le modèle lit, et pour une exclusion dont la console sait montrer le
 * bouton, l'écran et le bouton à entourer), ou l'outil et les arguments qui partiront vraiment.
 */
export type JugementDAppel = { refus: string; bouton?: CibleConsole } | { refus: null; nom: string; args: Record<string, unknown> };

const ARGUMENTS_ILLISIBLES = 'Arguments illisibles : un objet JSON est attendu.';
const EXCLUSION = 'défait, connecte, ou touche un accès ou un secret : jamais par la main du CSM';

/**
 * Une exclusion : l'outil entier (`jamaisDansLaConsole`), ou un geste sans retour d'un outil permis, que ses arguments
 * désignent (`exclusionParSesArguments` : l'arrêt d'une campagne).
 */
const estUneExclusion = (nom: string, args: Record<string, unknown>): boolean =>
  jamaisDansLaConsole(nom) || exclusionParSesArguments(nom, args);

/**
 * Le refus d'une exclusion : jamais appelée, quel que soit le chemin. Dans la console, son bouton s'ouvre et s'entoure s'il
 * est cartographié (`BOUTONS_DES_EXCLUSIONS`) ; le suivi, où personne ne regarde, garde le refus nu.
 */
function refusDExclusion(nom: string, args: Record<string, unknown>, politique: PolitiqueCsm): JugementDAppel {
  const pourquoi = (Object.hasOwn(BOUTONS_DES_EXCLUSIONS, nom) ? BOUTONS_DES_EXCLUSIONS[nom]!.raison : undefined) ?? EXCLUSION;
  const m = politique.mode === 'console' ? boutonDeLExclusion(nom, args) : null;
  return m === null ? { refus: aFaireFaire(nom, pourquoi) } : { refus: aFaireMontrer(nom, pourquoi, m), bouton: m.cible };
}

/**
 * 🔴 LES REFUS D'AVANT L'APPEL, EN UNE SEULE FONCTION PURE (6.2, décision 2) : des arguments illisibles, un nom hors du
 * catalogue, une exclusion, une écriture hors du socle appelée par son nom (le renvoi à `appeler_outil`), puis la politique de
 * la séance. Le pas la consulte AVANT l'accord (`executerLesAppels`), et de nouveau sur l'appel qui part, accordé compris
 * (`executerUnAppel`) : c'est ce qui part vraiment qui est jugé, par la même fonction, jamais par une copie de ses
 * contrôles. `catalogue` : les noms de `tools/list`.
 */
export function jugerLAppel(appel: AppelDuCsm, politique: PolitiqueCsm, catalogue: ReadonlySet<string>): JugementDAppel {
  let args: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(appel.arguments === '' ? '{}' : appel.arguments);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return { refus: ARGUMENTS_ILLISIBLES };
    args = v as Record<string, unknown>;
  } catch {
    return { refus: ARGUMENTS_ILLISIBLES };
  }
  let nom = appel.outil;
  // 🔴 Chez une agence, sa liste et rien d'autre : ni recherche ni outil générique, donc aucun geste chez un client.
  if (politique.mode === 'agence') {
    return catalogue.has(nom) ? { refus: null, nom, args }
      : { refus: `Pas un de vos outils : \`${nom}\`. Ce qui se règle chez un client se fait dans son espace : \`ouvrir_client\`.` };
  }
  if (nom === APPELER_OUTIL) {
    // L'outil générique (tâche 1.3), dans cet ordre : un nom du catalogue, jamais une exclusion, puis la politique.
    const lu = ARGS_DE_SEANCE.appeler_outil.safeParse(args);
    if (!lu.success) return { refus: `Appel illisible, rien n’est parti : ${erreursDe(lu.error.issues)}.` };
    if (estNomDeSeance(lu.data.nom) || !catalogue.has(lu.data.nom)) {
      return { refus: `Pas un outil du catalogue : ${lu.data.nom}. Cherchez-le par \`chercher_outils\` ; un outil de séance s’appelle directement.` };
    }
    if (estUneExclusion(lu.data.nom, lu.data.arguments)) return refusDExclusion(lu.data.nom, lu.data.arguments, politique);
    nom = lu.data.nom;
    args = lu.data.arguments;
  } else if (!estNomDeSeance(nom)) {
    if (estUneExclusion(nom, args)) return refusDExclusion(nom, args, politique);
    if (!outilsDuCsmConsole().includes(nom)) {
      if (!catalogue.has(nom)) return { refus: `Outil inconnu, ou fermé à l’accompagnement de la console : ${nom}.` };
      // Hors de la liste, une ÉCRITURE se lit d'abord (sa description dit ce qu'elle remplace) et passe par `appeler_outil`,
      // jamais « inconnu » (vigilance 5). Une LECTURE part telle quelle : la renvoyer à `appeler_outil` coûtait un à deux pas
      // à 24 séances sur 77 (relevé du 2026-12-25). Les mêmes gardes la jugent (`nomEffectif`), et un argument inconnu se refuse.
      if (ECRITURES_MCP.has(nom)) {
        return { refus: `\`${nom}\` n’est pas dans votre liste : lisez-le (\`lire_outil\`), puis appelez-le par \`appeler_outil\`.` };
      }
    }
  }
  const politiqueRefuse = refusDeLaPolitique(politique, nom, args);
  return politiqueRefuse === null ? { refus: null, nom, args } : { refus: politiqueRefuse };
}

/** Les outils que le CSM voit : chez le client d'une agence, ceux qui vendent n'y sont pas (`src/mcp/marchand.ts`). */
const outilsVus = (outils: readonly OutilExpose[], parole: Parole | null): readonly OutilExpose[] =>
  (parole === null ? outils : outilsDuMarchand(outils, 'parameters', parole));

/** Les noms du catalogue de `tools/list` (gardé par l'exécuteur pour la vie du processus) ; chez une agence, sa liste entière. */
async function nomsDuCatalogue(deps: DepsPasCsm): Promise<ReadonlySet<string>> {
  if (deps.politique.mode === 'agence') return new Set((await deps.politique.agence.outils()).map((o) => o.name));
  return new Set((await deps.outils.catalogue()).map((o) => o.name));
}

async function executerUnAppel(deps: DepsPasCsm, qui: AppelantCsm, appel: AppelDuCsm, fiche: unknown): Promise<ResultatDuPas> {
  // 🔴 Le même jugement qu'avant l'accord, sur l'appel qui part (accordé compris) : jamais une copie de ses contrôles.
  const juge = jugerLAppel(appel, deps.politique, await nomsDuCatalogue(deps));
  if (juge.refus !== null) {
    const b = juge.bouton;
    return b === undefined ? refus(juge.refus) : { ...refus(juge.refus), emmener: b.chemin, ...(b.testid === null ? {} : { montrer: b.testid }) };
  }
  const { nom, args } = juge;
  if (deps.politique.mode === 'agence' && deps.politique.agence.siens.has(nom)) {
    try {
      return await deps.politique.agence.appeler(qui, nom, args);
    } catch (err) {
      deps.journaliser('csm_outil_en_panne', { err, tenantId: qui.tenantId, outil: nom });
      return refus('L’outil est en panne : réessayez plus tard, ou continuez sans lui.');
    }
  }
  if (estNomDeSeance(nom)) return await outilDeSeance(deps, qui, nom, args);
  const escalade = nom === OUTIL_DE_L_ESCALADE;
  // Une fiche notée mais illisible (une énumération du code a changé depuis) ne part pas : la demande part seule, et le
  // journal le dit (relecture de la 4.6 a : elle disparaissait sans trace).
  if (escalade && fiche !== null && fiche !== undefined && !ficheBesoinSchema.safeParse(fiche).success) {
    deps.journaliser('csm_fiche_non_jointe', { tenantId: qui.tenantId, seanceId: qui.seanceId, raison: 'fiche illisible' });
  }
  let parole: Parole | null;
  let r: ResultatOutilCsm;
  try {
    // 🔴 Lue avant l'outil : sa panne ne fait pas croire qu'une écriture faite a échoué, ni qu'elle a peut-être eu lieu.
    parole = await deps.paroleDe(qui.tenantId);
    // 4.6 a : la demande au Support part avec la fiche de besoin de la séance, jointe ici ; le fil et l'accord gardent les
    // arguments du modèle.
    r = await deps.outils.appeler(qui, nom, escalade ? avecLaFiche(args, fiche) : args);
  } catch (err) {
    deps.journaliser('csm_outil_en_panne', { err, tenantId: qui.tenantId, outil: nom });
    return refus('L’outil est en panne : réessayez plus tard, ou continuez sans lui.');
  }
  if (parole !== null) r = { ...r, texte: texteDuMarchand(nom, r.texte, parole) };
  const res = avecSaPageStripe(nom, avecSaCible(nom, args, r));
  // Partie, et l'équipe propose des rendez-vous : le panneau montre le bouton sous la demande, le modèle le dit sans adresse.
  // Chez le client d'une agence, la demande est partie à l'agence : notre page de réservation n'y a pas sa place.
  const rendezVous = escalade && !res.erreur && parole === null ? pageDeRendezVous(deps.lienRendezVous) : null;
  return rendezVous === null ? res : { ...res, texte: `${LIGNE_RENDEZ_VOUS}\n${res.texte}`, rendezVous };
}

/**
 * 🔴 CHAQUE ACTION MONTRÉE LÀ OÙ ELLE SE FAIT (4.4 c, Julien à l'essai 369) : une écriture réussie ouvre l'écran où elle se
 * fait et y fait entourer l'élément le plus précis (`cibles.ts`), sans attendre que le modèle y pense (il ne l'avait pas
 * fait). Un refus, une lecture ou un outil sans cible n'ouvre rien. Le modèle lit une ligne qui le dit, en tête du résultat
 * (la fin d'un long résultat est coupée) : il n'a pas à rouvrir l'écran, il en parle. ⚠️ Dite comme une intention
 * (relecture de la 4.4 c) : le panneau la retient pendant une saisie dans la page, et au téléphone.
 */
function avecSaCible(outil: string, args: Record<string, unknown>, r0: ResultatOutilCsm): ResultatDuPas {
  // Le geste que l'action laisse à la personne, liens exacts compris (4.4 f), même sur un refus (l'essai d'un appel qui
  // écrit revient à la personne) ; en tête lui aussi, sous la ligne de l'écran.
  const geste = gesteDeLEcriture(outil, args, r0.valeur, r0.erreur ? r0.texte : null);
  const r: ResultatOutilCsm = geste === null ? r0 : { ...r0, texte: `${geste}\n${r0.texte}` };
  if (r.erreur) return r;
  // Le bouton du oui préparé, gardé sur la ligne de l'outil (lot 6) : son clic se transmettra au CSM.
  const oui = ouiDeLEcriture(outil, r.valeur);
  const avecOui: ResultatDuPas = oui === null ? r : { ...r, goLive: oui };
  const c = cibleDeLEcriture(outil, args, r.valeur);
  if (c === null) return avecOui;
  const dit = c.testid !== null && c.testid.startsWith(TESTID_CSM.scenarioPublier(''))
    ? `La console ouvre l’éditeur du scénario à côté du panneau (${c.chemin}) et y entoure son bouton « Publier » : la`
      + ' personne publie là d’un clic, ou par le lien de la page du oui, que vous lui écrivez aussi. Son clic, sur l’un ou'
      + ' l’autre, vous sera transmis.'
    : c.testid === null
      ? `La console ouvre l’écran de cette action à côté du panneau (${c.chemin}) ; la ligne de l’action porte aussi un « voir ».`
      : `La console ouvre l’écran de cette action à côté du panneau (${c.chemin}) et y entoure ce qui a été fait, si l’écran le montre ; la ligne de l’action porte aussi un « voir ».`;
  return { ...avecOui, texte: `${dit}\n${r.texte}`, emmener: c.chemin, ...(c.testid === null ? {} : { montrer: c.testid }) };
}

/**
 * La page de Stripe qu'une écriture a rendue, en bouton sous sa ligne (parité des deux CSM, lot 12) : le modèle lit le nom du
 * bouton à la place de l'adresse, qu'il n'a pas à recopier. Un refus n'ouvre rien.
 */
function avecSaPageStripe(outil: string, r: ResultatDuPas): ResultatDuPas {
  const p = r.erreur ? null : pageStripeDeLEcriture(outil, r.valeur, r.texte);
  if (p === null) return r;
  return { ...r, texte: p.texte, ...(p.page === null ? {} : { pageStripe: p.page }) };
}

/**
 * Un outil du catalogue, tel que le modèle le lit : l'offre en clair (« Free », jamais « base ») ; pour une exclusion dont
 * la console sait montrer le bouton, l'écran et le bouton du geste (cartographie des campagnes, décision 3), et pour un
 * geste sans retour d'un outil permis, l'appel qui le fait (`si` : `{ action: 'stop' }` pour l'arrêt d'une campagne).
 */
function pourLeModele(t: OutilTrouve): Record<string, unknown> {
  const b = Object.hasOwn(BOUTONS_DES_EXCLUSIONS, t.nom) ? BOUTONS_DES_EXCLUSIONS[t.nom] : undefined;
  const geste = b === undefined || (!t.aFaireFaire && b.seulement === undefined) ? undefined
    : { ecran: b.ecran, bouton: b.libelle, ...(b.seulement === undefined ? {} : { si: { [b.seulement.argument]: b.seulement.valeur } }) };
  return {
    nom: t.nom, titre: t.titre, ligne: t.ligne, offre: NOMS_OFFRES.fr[t.offre], ecran: t.ecran, a_faire_faire: t.aFaireFaire,
    ...(t.parametres === undefined ? {} : { parametres: t.parametres }),
    ...(geste === undefined ? {} : { geste }),
  };
}

/**
 * 🔴 Lu juste avant de décider (essai 417 rejoué en production) : le CSM lisait « à faire faire », ouvrait l'écran par
 * `emmener` et n'y entourait que l'entrée du menu. C'est l'appel, toujours refusé avant de partir, qui entoure le bon endroit.
 */
export const APPELER_POUR_MONTRER = 'Appelez-le quand même (`appeler_outil`) : rien ne part, la console ouvre l’écran, y entoure'
  + ' ce que la personne remplit ou clique, et vous rend le lien à lui écrire. N’ouvrez pas l’écran par `emmener`.';

/**
 * Ce que `lire_outil` rend d'un outil du catalogue : sa ligne de recherche, sa description entière et ses paramètres. Sa
 * borne est la sienne (`borneDuResultat`), au-dessus du plus gros outil, mesuré : un schéma coupé se lirait de travers.
 */
export function lectureDeLOutil(o: OutilExpose): string {
  const t = pourLeModele(decrireOutil(o));
  const aMontrer = t.a_faire_faire === true && t.geste !== undefined ? { pour_le_montrer: APPELER_POUR_MONTRER } : {};
  return JSON.stringify({ ...t, ...aMontrer, description: o.description, parametres: o.parameters });
}

/** L'index des fiches d'aide tel que le modèle le lit (`lire_fiche` sans clé, et le refus d'une clé inconnue). */
const texteDeLIndexDesFiches = (index: ReadonlyArray<FicheIndexee>): string => [
  'Les fiches d’aide de Messaging Me, une par ligne : sa clé, puis son titre.',
  ...index.map((f) => `- \`${f.cle}\` : ${f.titre}`),
].join('\n');

/**
 * Une fiche d'aide, ou l'index des fiches, lus sur le disque (`lire_fiche`, parité des deux CSM, lot 2). La clé a passé son
 * schéma (sa forme, sa longueur) : une clé hors du format n'arrive jamais ici, et ne touche pas au disque. Un disque
 * illisible n'arrête pas la séance : le CSM continue sans la fiche, et le journal le dit.
 */
async function lireUneFiche(deps: DepsPasCsm, qui: AppelantCsm, cle: string | undefined, parole: Parole | null): Promise<ResultatDuPas> {
  const index = async (): Promise<string> => source(texteDeLIndexDesFiches((await indexDesFiches()).filter((f) => ficheServie(f.cle, parole))), parole);
  try {
    if (cle === undefined) return { texte: await index(), erreur: false, ecran: null };
    const f = ficheServie(cle, parole) ? await lireFicheAide(cle, 'fr') : null;
    if (f !== null) return { texte: source(`# ${f.titre}\n\n${f.corps}`, parole), erreur: false, ecran: null };
    return refus(`Pas une fiche d’aide : ${cle}. Passez la clé exacte d’une fiche de l’index :\n${await index()}`);
  } catch (err) {
    deps.journaliser('csm_fiche_illisible', { err, tenantId: qui.tenantId, seanceId: qui.seanceId, cle: cle ?? null });
    return refus('Les fiches d’aide n’ont pas pu être lues : continuez sans elles.');
  }
}

async function outilDeSeance(
  deps: DepsPasCsm, qui: AppelantCsm, nom: NomOutilDeSeance, args: Record<string, unknown>,
): Promise<ResultatDuPas> {
  const parole = await deps.paroleDe(qui.tenantId);
  const faq = (): string => source(indexDeLaFaq((id) => entreeServie(id, parole)), parole);
  switch (nom) {
    case 'noter_besoin': {
      const lu = ARGS_DE_SEANCE.noter_besoin.safeParse(args);
      if (!lu.success) return refus(`Fiche refusée, rien n’a changé : ${erreursDe(lu.error.issues)}.`);
      return { texte: 'Fiche notée : le panneau l’affiche à la personne.', erreur: false, ecran: null, fiche: lu.data };
    }
    case 'lire_besoin': {
      const lu = ARGS_DE_SEANCE.lire_besoin.safeParse(args);
      if (!lu.success) return refus(`Besoin inconnu : ${erreursDe(lu.error.issues)}.`);
      return { texte: source(besoinPourLaConsole(lu.data.besoin, { vend: parole === null, devise: await deps.deviseDe(qui.tenantId) }) ?? 'Besoin inconnu.', parole), erreur: false, ecran: null };
    }
    case 'lire_outils_du_client': {
      const lu = ARGS_DE_SEANCE.lire_outils_du_client.safeParse(args);
      if (!lu.success) return refus(`Famille inconnue : ${erreursDe(lu.error.issues)}.`);
      return { texte: source(famillePourLaConsole(lu.data.famille), parole), erreur: false, ecran: null };
    }
    case 'emmener': {
      const lu = ARGS_DE_SEANCE.emmener.safeParse(args);
      if (!lu.success) return refus(`Écran illisible : ${erreursDe(lu.error.issues)}.`);
      // Chez le client d'une agence, le modèle a lu l'adresse de SA console.
      const chemin = cheminDEmmener(parole === null ? lu.data.vers : lu.data.vers.replace(parole.console, () => parole.notreConsole), deps.appUrl);
      if (chemin === null) {
        return refus('Rien ouvert : seule la console s’ouvre, par la clé d’un écran de la carte ou une adresse de la console.');
      }
      const ouvert = `Écran ouvert à côté du panneau : ${chemin}. S'il reste une saisie non enregistrée sur la page, il attend que la personne clique « voir ».`;
      const carte = carteDIntegration(chemin);
      if (carte === null) return { texte: ouvert, erreur: false, ecran: null, emmener: chemin };
      return {
        texte: `${ouvert} Si la carte est affichée, elle y est entourée${elementsDuRepere(carte.testid).length > 1 ? ' ; pas encore branchée, l’encadré à y remplir' : ''}.`
          + ` Pour la nommer, écrivez ce lien tel quel, jamais celui de l’écran : [sa carte](objet:integration:${carte.cle}). Ce que la`
          + ' personne y remplit ou y coche (une attestation) se fait sur la carte : ne le lui demandez pas dans la conversation.',
        erreur: false, ecran: null, emmener: chemin, montrer: carte.testid,
      };
    }
    case 'montrer': {
      const lu = ARGS_DE_SEANCE.montrer.safeParse(args);
      if (!lu.success) return refus(`Repère illisible : ${erreursDe(lu.error.issues)}.`);
      const r = repere(lu.data.repere)!;
      const chemin = cheminDuRepere(r);
      return {
        texte: chemin === null ? `Bouton entouré sur la page ouverte : ${r.quoi}.` : `Écran ouvert (${chemin}), bouton entouré : ${r.quoi}.`,
        erreur: false, ecran: null, ...(chemin === null ? {} : { emmener: chemin }), montrer: r.testid,
      };
    }
    case 'chercher_outils': {
      const lu = ARGS_DE_SEANCE.chercher_outils.safeParse(args);
      if (!lu.success) return refus(`Recherche refusée : ${erreursDe(lu.error.issues)}.`);
      const trouves = chercherOutils(lu.data.mots, outilsVus(await deps.outils.catalogue(), parole));
      const consigne = trouves.length === 0
        ? 'Aucun outil ne répond à ces mots : essayez d’autres mots-clés, en anglais.'
        : 'Lisez un outil (lire_outil) avant de l’appeler (appeler_outil) ; une lecture dont `parametres` donne les noms s’appelle sans'
          + ' la lire quand ils suffisent.';
      return { texte: JSON.stringify({ outils: trouves.map(pourLeModele), consigne }), erreur: false, ecran: null };
    }
    // Appelé par le pas avant d'arriver ici (`executerUnAppel`) : jamais un outil de séance qui s'appelle lui-même.
    case 'appeler_outil':
      return refus('Pas un outil du catalogue : appeler_outil. Un outil de séance s’appelle directement.');
    case 'lire_outil': {
      const lu = ARGS_DE_SEANCE.lire_outil.safeParse(args);
      if (!lu.success) return refus(`Nom illisible : ${erreursDe(lu.error.issues)}.`);
      const o = outilsVus(await deps.outils.catalogue(), parole).find((x) => x.name === lu.data.nom);
      if (o === undefined) return refus(`Outil inconnu du catalogue : ${lu.data.nom}. Cherchez-le par chercher_outils.`);
      return { texte: lectureDeLOutil(o), erreur: false, ecran: null };
    }
    // Parité des deux CSM, lot 2 : les savoirs. 🔴 Un identifiant ou un thème inconnu est refusé AVEC l'index, jamais
    // approché d'une entrée voisine (vigilance 2) : le CSM choisit dans ce qui existe, ou dit qu'il ne sait pas.
    case 'lire_faq': {
      const lu = ARGS_DE_SEANCE.lire_faq.safeParse(args);
      // Un identifiant hors de la liste (une question posée en clair comprise) : le schéma le refuse, et l'index revient.
      if (!lu.success) {
        return refus(`Pas une entrée de la FAQ : passez l’identifiant exact d’une entrée de l’index, jamais une question en `
          + `clair ; sans entrée qui réponde, dites que la FAQ n’en parle pas. ${erreursDe(lu.error.issues)}.\n${faq()}`);
      }
      if (lu.data.identifiant === undefined) return { texte: faq(), erreur: false, ecran: null };
      const entree = entreeServie(lu.data.identifiant, parole) ? entreeDeLaFaq(lu.data.identifiant) : null;
      return entree === null ? refus(`Pas une entrée de la FAQ.\n${faq()}`) : { texte: source(entree, parole), erreur: false, ecran: null };
    }
    case 'lire_regles': {
      const lu = ARGS_DE_SEANCE.lire_regles.safeParse(args);
      if (!lu.success) return refus(`Thème inconnu : ${erreursDe(lu.error.issues)}. Passez l’identifiant d’un thème :\n${source(reglesPourLaConsole(), parole)}`);
      return { texte: source(reglesPourLaConsole(lu.data.theme), parole), erreur: false, ecran: null };
    }
    case 'lire_fiche': {
      const lu = ARGS_DE_SEANCE.lire_fiche.safeParse(args);
      if (!lu.success) {
        return refus(`Clé de fiche illisible, rien n’est lu : ${erreursDe(lu.error.issues)}. L’index des fiches et leurs clés : \`lire_fiche\` sans clé.`);
      }
      return lireUneFiche(deps, qui, lu.data.cle, parole);
    }
  }
}

/**
 * La consigne du pas : celle de la console, et la date, rien d'autre. 🔴 Elle reste IDENTIQUE d'un pas à l'autre (le jour
 * change une fois par jour) : la marque de cache posée sur elle fait relire au dixième du prix tout ce qui la précède,
 * les schémas des outils compris (relecture de la 4.2 : l'état de la séance, écrit ici au centime, les faisait réécrire à
 * chaque pas au prix fort).
 */
export function consigneDuPas(maintenant: Date, parole: Parole | null = null, devise: Devise = 'eur'): string {
  const jour = maintenant.toISOString().slice(0, 10);
  // Essai 426 : « Julien a écrit ce matin (8h12 UTC) », alors qu'il était 9 h 12. L'écart est donné : le modèle ne le devine pas.
  const aParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' })
    .formatToParts(new Date(`${jour}T12:00:00Z`)).find((p) => p.type === 'timeZoneName')?.value;
  return `${source(consigneDeLaConsole({ vend: parole === null, devise }), parole)}\n\nNous sommes le ${jour} (UTC). Les outils rendent les heures en UTC ; aujourd’hui, Paris est à`
    + ` ${aParis}. Dites toujours l’heure du fuseau de l’espace (Paris, sauf si \`get_business_hours\` en donne un autre), jamais`
    + ' celle d’UTC.';
}

/** La consigne de la séance : celle de la console, ou celle d'une agence ; dans les deux, seule la date change, une fois par jour. */
function consigneDeLaSeance(deps: DepsPasCsm, parole: Parole | null, devise: Devise): string {
  const maintenant = maintenantDe(deps);
  return deps.politique.mode === 'agence' ? `${deps.politique.agence.consigne}\n\nNous sommes le ${maintenant.toISOString().slice(0, 10)}.`
    : consigneDuPas(maintenant, parole, devise);
}

/** Un appel au modèle coupé par son délai : il a pu être facturé, on ne sait pas combien. */
const estCoupe = (err: unknown): boolean => err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');

async function appelerLeModele(
  deps: DepsPasCsm, qui: AppelantCsm, seance: SeanceCsm, ecrire: (c: ChangementSeance) => Promise<void>,
): Promise<IssueCsm> {
  const le = (): string => maintenantDe(deps).toISOString();
  if (seance.pasDepuisMessage >= MAX_PAS_PAR_MESSAGE) {
    await ecrire({ fil: [...seance.fil, { id: nouvelId(), role: 'csm', texte: TEXTE_ARRET, appels: [], le: le() }] });
    return { issue: 'ok', suite: false };
  }
  const [parole, devise] = await Promise.all([deps.paroleDe(seance.tenantId), deps.deviseDe(seance.tenantId)]);
  const messages: ChatMessage[] = [
    { role: 'system', content: consigneDeLaSeance(deps, parole, devise), cache_control: { type: 'ephemeral' } },
    ...filVersMessages(seance.fil),
  ];
  const voie = await voieDuPas(deps.budget, seance.tenantId);
  if (voie.voie === 'aucune') return { issue: 'budget', cause: voie.cause };
  let reponse: ReponseChat;
  const debut = Date.now();
  let outils: OutilExpose[] = [];
  try {
    outils = deps.politique.mode === 'agence' ? [...await deps.politique.agence.outils()]
      : [...outilsVus([...await deps.outils.lister(), ...outilsDeSeanceExposes()], parole)];
    reponse = await deps.modele.completer({
      tenantId: AUCUN_ESPACE_PAYEUR,
      modele: deps.nomDuModele,
      messages,
      outils,
      signal: AbortSignal.timeout(DELAI_MODELE_MS),
      cacheAuto: true,
      maxTokens: SORTIE_MAX_JETONS,
    });
  } catch (err) {
    // Coupé par son délai, l'appel a pu être facturé : la réservation reste comptée (on ne sait pas combien il a coûté).
    // Sinon, il n'a rien coûté : elle se rend. L'échec compte comme un pas : des relances ne tournent pas sans fin.
    if (!estCoupe(err)) await solderLePas(deps.budget, seance.tenantId, voie, 0, deps.journaliser);
    deps.journaliser('csm_modele_en_echec', { err, tenantId: seance.tenantId, seanceId: seance.id, coupe: estCoupe(err) });
    await ecrire({ fil: seance.fil, pasDepuisMessage: seance.pasDepuisMessage + 1 });
    return { issue: 'modele' };
  }
  await solderLePas(deps.budget, seance.tenantId, voie, reponse.usage.coutDollars, deps.journaliser);
  // Nos identifiants, jamais ceux du fournisseur : deux appels au même identifiant feraient partir le second sur l'accord
  // du premier (relecture de la 4.2). Le fil les garde, et le modèle les relit tels quels au pas suivant.
  const appels: AppelDuCsm[] = reponse.appelsOutils.map((a) => ({ id: nouvelId(), outil: a.nom, arguments: a.argumentsJson }));
  let texte = reponse.texte !== null && reponse.texte.trim() !== '' ? reponse.texte : (appels.length === 0 ? TEXTE_VIDE : null);
  const usage = { entree: reponse.usage.tokensIn, caches: reponse.usage.tokensCaches, dollars: reponse.usage.coutDollars };
  // 🔴 UNE QUESTION PAR MESSAGE (4.4 d, Julien : « les questions une par une ») : un message à la personne qui en pose
  // plusieurs se réécrit une fois avant d'être écrit au fil ; elle ne répond sinon qu'à l'une.
  const rendLaMain = poseSaQuestion({ texte, appels });
  if ((appels.length === 0 || rendLaMain) && texte !== null && questionsPosees(texte) > 1) {
    const r = await reecrireAUneQuestion(deps, seance, messages, outils, texte, PAS_MAX_MS - (Date.now() - debut));
    if (r !== null) {
      usage.entree += r.usage.entree;
      usage.caches += r.usage.caches;
      usage.dollars += r.usage.dollars;
      if (r.texte !== null) texte = r.texte;
    }
  }
  if (texte !== null) texte = dire(texte, parole);
  const fil: EntreeFil[] = [...seance.fil, { id: nouvelId(), role: 'csm', texte, appels, le: le(), usage }];
  await ecrire({ fil, pasDepuisMessage: seance.pasDepuisMessage + 1 });
  // Sa fiche se note dans CE pas : le panneau n'ouvre l'écran dont un message parle que lorsque la main est rendue.
  if (rendLaMain) return executerLesAppels(deps, qui, { ...seance, fil }, appelsEnAttente(fil), ecrire);
  return { issue: 'ok', suite: appels.length > 0 };
}

/**
 * Les questions qu'un message pose à la personne : les `?` de fin de phrase, hors de ce qu'il MONTRE tel quel (un bloc ou
 * un morceau de code, une adresse, une citation « … », "…" ou “…”, une ligne `>` : une FAQ proposée, ce que l'agent
 * dira). Un `?` dans `?demo=` n'en est pas un. ⚠️ Limite connue : une question suivie de puces SANS `?` (« quel ton :
 * - vouvoiement - prénom ») compte pour une ; la consigne de la console la nomme.
 */
export function questionsPosees(texte: string): number {
  const nu = texte.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ').replace(/https?:\/\/\S+/g, ' ')
    .replace(/«[^»]*»/g, ' ').replace(/"[^"\n]*"/g, ' ').replace(/“[^”\n]*”/g, ' ').replace(/^>.*$/gm, ' ');
  return (nu.match(/\?(?=[\s)\]*_"’”»]|$)/g) ?? []).length;
}

/** Ce que le modèle lit quand son message pose plusieurs questions : la règle, et rien d'autre à faire. */
const CONSIGNE_UNE_QUESTION = 'Votre message ci-dessus pose plusieurs questions, et la règle est UNE seule question par message : '
  + 'la personne ne répond sinon qu’à l’une. Réécrivez ce message en entier, avec la même information, en ne posant que la '
  + 'question la plus utile maintenant (les autres viendront ensuite, une à une) ; sans liste de questions ni sous-questions, '
  + 'sans appeler d’outil, et sans dire que vous le réécrivez. Ce que vous montrez (une FAQ proposée, ce que l’agent dira, '
  + 'un modèle) se recopie tel quel, entre « ».';

/**
 * La réécriture d'un message qui pose plusieurs questions (4.4 d) : un appel de plus, sur le MÊME préfixe (consigne, outils
 * et fil, relus en cache au dixième du prix), réservé et soldé comme celui d'un pas, sans compter dans `pasDepuisMessage` ;
 * `null` si le temps qui reste au pas (`resteMs`) ou le budget ne le permettent pas, ou si la réservation ou l'appel
 * échouent : le brouillon part tel quel, sa réponse déjà payée n'est jamais perdue. `texte` est `null` quand la réécriture
 * n'en pose pas moins, ou appelle un outil.
 */
async function reecrireAUneQuestion(
  deps: DepsPasCsm, seance: SeanceCsm, messages: ChatMessage[], outils: OutilExpose[], brouillon: string, resteMs: number,
): Promise<{ texte: string | null; usage: { entree: number; caches: number; dollars: number } } | null> {
  if (resteMs < REECRITURE_MIN_MS) return null;
  let voie: Awaited<ReturnType<typeof voieDuPas>>;
  try {
    voie = await voieDuPas(deps.budget, seance.tenantId);
  } catch (err) {
    deps.journaliser('csm_reecriture_en_echec', { err, tenantId: seance.tenantId, seanceId: seance.id, coupe: false });
    return null;
  }
  if (voie.voie === 'aucune') return null;
  let r: ReponseChat;
  try {
    r = await deps.modele.completer({
      tenantId: AUCUN_ESPACE_PAYEUR,
      modele: deps.nomDuModele,
      messages: [...messages, { role: 'assistant', content: brouillon }, { role: 'user', content: CONSIGNE_UNE_QUESTION }],
      outils,
      signal: AbortSignal.timeout(Math.min(DELAI_MODELE_MS, resteMs)),
      cacheAuto: true,
      maxTokens: SORTIE_MAX_JETONS,
    });
  } catch (err) {
    if (!estCoupe(err)) await solderLePas(deps.budget, seance.tenantId, voie, 0, deps.journaliser);
    deps.journaliser('csm_reecriture_en_echec', { err, tenantId: seance.tenantId, seanceId: seance.id, coupe: estCoupe(err) });
    return null;
  }
  await solderLePas(deps.budget, seance.tenantId, voie, r.usage.coutDollars, deps.journaliser);
  const usage = { entree: r.usage.tokensIn, caches: r.usage.tokensCaches, dollars: r.usage.coutDollars };
  const texte = r.texte?.trim() ?? '';
  const meilleur = texte !== '' && r.appelsOutils.length === 0 && questionsPosees(texte) < questionsPosees(brouillon);
  return { texte: meilleur ? texte : null, usage };
}
/** Ce que le panneau lit d'une séance : le fil sans les résultats, la fiche, ce qui attend, et le budget. */
export interface VueSeanceCsm {
  id: string;
  fil: VueEntree[];
  fiche: unknown;
  en_cours: boolean;
  suite_due: boolean;
  /**
   * L'appel qui attend l'accord : son outil, ses arguments en JSON compact (bornés), et sa destination à part, l'adresse
   * qu'il ouvrirait (`url`), qu'aucun remplissage des arguments ne pousse hors de la vue ; `null` quand l'appel n'en porte
   * pas (un essai de connecteur : son adresse est celle du système, que le panneau nomme). Pour une demande au Support,
   * `fiche_jointe` : la fiche de besoin telle qu'elle partira avec, ou `null` si rien ne part avec (4.6 a).
   */
  accord: {
    appel_id: string; outil: string; arguments: string; destination: string | null; raison: RaisonDAccord; fiche_jointe: string | null;
    /** L'appel enregistre l'attestation du marchand, au nom de l'admin (`atteste`). */
    attestation: boolean;
    /** Le nom actuel de l'objet dont le contenu serait remplacé (lot 8), que l'équipe écrit ; `null` s'il ne se lit pas. */
    objet: string | null;
    /** Les noms de ce que l'appel cite par identifiant (`nomsCites`), pour que l'accord se lise ; vide si rien ne se lit. */
    noms: Record<string, string>;
    /** Allumer cette relance de panier éteint l’autre, allumée aujourd’hui ; `null` : illisible. */
    autre_relance: boolean | null;
  } | null;
  budget: EtatBudgetCsm;
  /**
   * L'outil que le prochain pas exécutera, pour que le panneau dise l'activité en clair (« Je crée le scénario… »)
   * pendant qu'il tourne ; `null` quand le prochain pas appelle le modèle, ou s'arrêtera sur un accord.
   */
  prochain_outil: string | null;
  /** Fermée, elle n'accepte plus rien : le panneau en ouvre une neuve. */
  ouverte: boolean;
}

/** Les arguments montrés à l'admin pour un accord : bornés (le modèle les a écrits). */
const ARGUMENTS_MONTRES_MAX = 4000;

/** L'adresse qu'un appel qui sort ouvrirait, lue dans ses arguments ; `null` sans `url` lisible. */
function destinationDe(appel: AppelDuCsm): string | null {
  const url = argumentsLus(appel).url;
  return typeof url === 'string' ? url.slice(0, ARGUMENTS_MONTRES_MAX) : null;
}

/**
 * Les essais de connecteur partent vers l'adresse du SYSTÈME, jamais vers une adresse de leurs arguments : leur destination se
 * lit en base, et une `url` glissée dans les arguments ne la remplace pas à l'écran.
 */
const ESSAIS_DE_CONNECTEUR: ReadonlySet<string> = new Set(['test_connector_system', 'test_connector_call']);

/** L'adresse d'un essai de connecteur, lue en base par l'exécuteur ; une lecture qui échoue ne cache pas l'accord. */
async function destinationDuConnecteur(deps: DepsPasCsm, tenantId: string, appel: AppelDuCsm): Promise<string | null> {
  try {
    const v: unknown = JSON.parse(argumentsEffectifs(appel));
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
    const adresse = await deps.outils.destination(tenantId, nomEffectif(appel), v as Record<string, unknown>);
    return adresse === null ? null : adresse.slice(0, ARGUMENTS_MONTRES_MAX);
  } catch (err) {
    deps.journaliser('csm_destination_illisible', { err, tenantId, outil: nomEffectif(appel) });
    return null;
  }
}

/** La longueur au plus d'un nom montré à l'accord, et l'attente au plus de sa lecture : l'accord s'affiche sans lui. */
const NOM_MONTRE_MAX = 200;
export const NOM_ATTENDU_MS = 3000;

/**
 * Ce que l'accord lit d'un appel par l'exécuteur, en base ou chez Meta (lot 9) ; une lecture qui échoue ou qui traîne rend
 * `null` et ne cache pas l'accord : la vue ne s'ouvrirait plus, « Refuser » compris.
 */
async function luPourLAccord<T>(deps: DepsPasCsm, tenantId: string, appel: AppelDuCsm, lire: (nom: string, args: Record<string, unknown>) => Promise<T>): Promise<T | null> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  try {
    const delai = new Promise<never>((_, rejeter) => {
      minuterie = setTimeout(() => rejeter(new Error(`pas de réponse en ${NOM_ATTENDU_MS} ms`)), NOM_ATTENDU_MS);
    });
    return await Promise.race([lire(nomEffectif(appel), argumentsLus(appel)), delai]);
  } catch (err) {
    deps.journaliser('csm_nom_illisible', { err, tenantId, outil: nomEffectif(appel) });
    return null;
  } finally {
    clearTimeout(minuterie);
  }
}

/** Le nom actuel de l'objet qu'un appel remplacerait ; chez une agence, le client dont l'appel règle l'IA. */
async function nomDeLObjet(deps: DepsPasCsm, tenantId: string, appel: AppelDuCsm): Promise<string | null> {
  const { politique } = deps;
  const nom = (await luPourLAccord(deps, tenantId, appel, (n, args) => (politique.mode === 'agence'
    ? politique.agence.nomDuClient(tenantId, args) : deps.outils.nomActuel(tenantId, n, args))))?.trim() ?? '';
  return nom === '' ? null : nom.slice(0, NOM_MONTRE_MAX);
}

/** Les arguments en JSON compact avant d'être coupés : des espaces de remplissage ne poussent pas l'adresse hors de la vue. */
function argumentsMontres(texte: string): string {
  let compact = texte;
  try {
    compact = JSON.stringify(JSON.parse(texte));
  } catch {
    // Des arguments illisibles se montrent tels quels.
  }
  // Coupés, ils le DISENT : l'admin accorde ce qu'il voit, et le pas exécute les arguments entiers (relecture de la 4.3).
  // 🔴 Et les adresses de la partie coupée se montrent quand même (relecture du lot 9) : le fichier d'un scénario, téléchargé
  // à l'écriture, y resterait caché derrière un long texte.
  if (compact.length <= ARGUMENTS_MONTRES_MAX) return compact;
  const cachees = [...new Set([...compact.matchAll(/https?:[^"\s]+/gi)]
    .filter((m) => m.index + m[0].length > ARGUMENTS_MONTRES_MAX).map((m) => m[0]))];
  const suite = cachees.length === 0 ? '' : `, dont ${cachees.length} adresse(s) : ${cachees.join(' ')}`;
  return `${compact.slice(0, ARGUMENTS_MONTRES_MAX)}… [${compact.length - ARGUMENTS_MONTRES_MAX} caractères de plus${suite}]`;
}

/** Le premier appel en attente, s'il part au prochain pas : accordé, ou sans accord à demander (le pas le prend dans l'ordre). */
function prochainOutil(fil: readonly EntreeFil[]): string | null {
  const a = appelsEnAttente(fil)[0];
  if (a === undefined) return null;
  const part = a.entree?.etat === 'accorde' || (a.entree === null && raisonDAccord(nomEffectif(a.appel), fil, argumentsLus(a.appel)) === null);
  return part ? nomEffectif(a.appel) : null;
}

export async function vueDeLaSeance(deps: DepsPasCsm, seance: SeanceCsm): Promise<VueSeanceCsm> {
  const a = accordAttendu(seance.fil);
  const destination = a === null ? null
    : ESSAIS_DE_CONNECTEUR.has(nomEffectif(a.appel)) ? await destinationDuConnecteur(deps, seance.tenantId, a.appel)
      : destinationDe(a.appel);
  const raison: RaisonDAccord | null = a === null ? null : raisonDAccord(nomEffectif(a.appel), seance.fil, argumentsLus(a.appel));
  const nomme = raison === 'allumage' || (raison === 'cout' && deps.politique.mode === 'agence')
    || (raison === 'ecrasement' && a !== null && ECRITURES_QUI_REMPLACENT_UN_CONTENU.has(nomEffectif(a.appel)))
    || ((raison === null || raison === 'ecriture_apres_lecture') && deps.politique.mode !== 'agence');
  // Illisible, `null` : le panneau dit l'autre relance au conditionnel, comme avec une API d'avant.
  const [objet, noms, autreRelance] = a === null ? [null, null, false] : await Promise.all([
    nomme ? nomDeLObjet(deps, seance.tenantId, a.appel) : null,
    // Une agence ne règle rien dans un espace : ses appels ne citent que ses clients.
    deps.politique.mode === 'agence' ? null : luPourLAccord(deps, seance.tenantId, a.appel, (_n, args) => deps.outils.nomsCites(seance.tenantId, args)),
    raison !== 'allumage' ? false : luPourLAccord(deps, seance.tenantId, a.appel, (n, args) => deps.outils.eteintLAutreRelance(seance.tenantId, n, args)),
  ]);
  return {
    id: seance.id,
    // La page de réservation se relit à l'affichage (relecture de la 4.6 a) : changée ou retirée sur le conteneur, les
    // boutons déjà montrés suivent, au lieu de garder l'ancienne adresse pendant la rétention de la séance.
    // La page de Stripe, elle, disparaît quand Stripe ne la sert plus (lot 12).
    fil: vueDuFil(seance.fil).map((e) => (e.role !== 'outil' ? e : {
      ...e,
      rendez_vous: e.rendez_vous === null ? null : pageDeRendezVous(deps.lienRendezVous),
      page_stripe: pageDeStripeServie(e.page_stripe, maintenantDe(deps).getTime() - Date.parse(e.le)),
    })),
    fiche: seance.fiche ?? null,
    en_cours: seance.bailJusqua !== null && seance.bailJusqua.getTime() > maintenantDe(deps).getTime(),
    suite_due: suiteDue(seance.fil),
    accord: a === null ? null : {
      // L'administrateur accorde ce qui partira vraiment : sous `appeler_outil`, l'outil appelé et ses arguments (tâche 1.1).
      appel_id: a.appel.id, outil: nomEffectif(a.appel), arguments: argumentsMontres(argumentsEffectifs(a.appel)), destination,
      // Un appel en attente d'accord qui ne sort pas et n'importe rien est une écriture après une lecture de tiers.
      raison: raison ?? 'ecriture_apres_lecture', objet, noms: noms ?? {},
      autre_relance: autreRelance,
      // 🔴 L'appel enregistre l'attestation du marchand (un rattrapage, un message allumé, elle seule) : l'accord le dit.
      attestation: atteste(argumentsLus(a.appel)),
      fiche_jointe: nomEffectif(a.appel) === OUTIL_DE_L_ESCALADE ? ficheJointe(argumentsEffectifs(a.appel), seance.fiche) : null,
    },
    budget: await etatDuBudget(deps.budget, seance.tenantId),
    prochain_outil: prochainOutil(seance.fil),
    ouverte: seance.ouverte,
  };
}
