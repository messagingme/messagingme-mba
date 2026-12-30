import { randomUUID } from 'node:crypto';
import { DELAI_SCENARIO_MAX_S, DELAI_SCENARIO_MIN_S } from '../../web/lib/partage/repondeur-modes';
import type { EtatVue, ResultatAction, VueMiseEnLigne } from '../../web/lib/partage/mise-en-ligne';
import { EN_VALIDATION_CHEZ_META } from '../api/modele-envoi';
import { makeJournal, type AuditSink } from '../audit/journal';
import { canonique } from '../campaign/confirmation';
import { estUuid } from '../http/scope';
import { refus, type Issue } from '../lib/issue';
import { journaliser } from '../lib/journal';
import { sha256Hex } from '../lib/signature';
import { corpsRefusFonction, refusFonction } from '../offres/refus';
import type { Fonction } from '../offres/offres';
import { choisirRepondeur, type DepsReglageRepondeur } from '../repondeur/reglage';
import type { WorkflowGraph, WorkflowNode } from '../workflow/graph';
import { refusDAchat } from '../agences/achats';
import { refusDAchatDuCompte } from '../comptes/achats';
import { modelesDuGraphe, type DepsPublication } from '../workflow/modeles-de-bloc';
import { blocsQuiRetiennentPerdus } from '../workflow/recette-graphe';
import { ceQuiPart, type DepsCeQuiPart } from './ce-qui-part';
import { controlesDePublication } from '../workflow/publication';
import { publierScenario, type ScenariosAPublier } from '../workflow/publier';
import type { WorkflowRow } from '../workflow/store.pg';
import type { VersionScenario, VersionScenarioLue } from '../workflow/versions.pg';
import type { LigneMiseEnLigne, PgMisesEnLigne } from './store.pg';
import {
  ACTIONS_D_ACHAT, ACTION_INCONNUE, estDemandeEnvoi, estEnvoiGarde, executerEnvoi, libelleEnvoi, personneDe, recapitulatifEnvoi, releverEnvoi,
  type ContexteExecution, type DemandeEnvoi, type DepsEnvoisAuOui, type EnvoiGarde,
} from './envois';
import {
  QUITTE_MBA, executerRepondeur, heures, libelleRepondeur, quiRepond, recapitulatifRepondeur, releverRepondeur,
  type DemandeRepondeur, type RepondeurGarde,
} from './repondeur';
import { coerceConfigAvantDate, minutesDuDelai } from '../automation/avant-date';
import type { ReglageAutomation } from '../automation/reglage';
import { borneBasseDesDates, echeancesDuOui, enteteEcheances, estPlafonnee, ligneRegleQuittee, lignesEcheances, rappelsAVenir } from '../automation/echeances';
import { echeancesDesComptes, lignesRelances, seuilsDeRelance, type EcheancesRelance } from '../calendly/echeances-relance';
import { coerceConfigRelance, type ConfigRelance } from '../calendly/relance';

/**
 * LE OUI DE MISE EN LIGNE (lot 1 du CSM virtuel, B2, plan `docs/superpowers/plans/2026-11-24-csm-lot1-c-clic-et-versions.md`,
 * décisions de Julien du 24 novembre). Le CSM prépare une mise en ligne et la montre ; un admin connecté clique sur UN
 * bouton qui nomme l'effet, et ce clic vaut accord. Le serveur garantit, sans que le client le voie :
 *  - le clic est celui d'un admin connecté : il passe par la route de la console, qu'aucun jeton OAuth n'ouvre (le CSM
 *    n'a aucun outil qui clique) ;
 *  - il vaut pour ce qui a été montré : le clic relit l'état et recalcule l'empreinte, et ce qui part est ce qui a été
 *    montré (le graphe gardé), pas un brouillon modifié depuis ;
 *  - un bouton pas cliqué expire en 24 heures ; cliqué, il sert une fois, et un second clic rend le résultat ;
 *  - un admin retiré ou un accès révoqué avant l'exécution la bloque ;
 *  - tout part au journal : le clic, puis le résultat ; chaque action laisse aussi sa propre trace (publication, répondeur).
 * Le libellé du bouton et le récapitulatif sont écrits ICI, à partir des actions : le CSM ne choisit pas les mots du
 * bouton qui vaut accord.
 *
 * L'exécution court dans la requête du clic, sous un bail (deux exécutions ne courent jamais ensemble). Une exécution
 * coupée (une panne, un redémarrage) se reprend par la même route : la page le dit, un admin reclique, et l'exécution
 * repart après le dernier résultat écrit. Chaque action est rejouable sans double effet (republier le même graphe ne
 * fait pas de version, rebrancher le même répondeur ne change rien).
 */

/** Le contrat de la vue, partagé avec la page de la console (`web/lib/partage/mise-en-ligne.ts`). */
export { TYPES_ACTION, type EtatVue, type ResultatAction, type TypeAction, type VueMiseEnLigne } from '../../web/lib/partage/mise-en-ligne';

export const DUREE_MISE_EN_LIGNE_MS = 24 * 60 * 60 * 1000;
export const ACTIONS_MAX = 10;
/** Le bail d'une exécution, renouvelé à chaque action : une exécution tuée se reprend deux minutes après au pire. */
export const BAIL_EXECUTION_S = 120;

/**
 * Ce que le CSM demande : une publication (`propose_go_live`), un envoi (B8, par ses outils), ou un robot qui répondra au
 * client (B1, `set_default_responder`, `./repondeur.ts`).
 */
export type DemandeAction =
  | { type: 'publier'; scenario: string }
  | { type: 'restaurer'; scenario: string; version: number }
  | { type: 'repondeur'; scenario: string; delaiHeures?: number }
  | DemandeEnvoi
  | DemandeRepondeur;

/** Une demande SEULE dans sa mise en ligne, préparée par son outil : un envoi (B8), ou le répondeur de `set_default_responder` (B1). */
const estSeule = (d: DemandeAction): d is DemandeEnvoi | DemandeRepondeur => d.type === 'configuration_repondeur' || estDemandeEnvoi(d);

/** Une publication, le répondeur compris : ce que `propose_go_live` demande. */
type DemandePublication = Exclude<DemandeAction, DemandeEnvoi | DemandeRepondeur>;

/** Ce qui est gardé de chaque action : ce qui a été montré, et qui partira tel quel. */
export type ActionGardee =
  | { type: 'publier'; scenario: string; nom: string; graphe: WorkflowGraph }
  | { type: 'restaurer'; scenario: string; nom: string; version: number; publieeLe: string; graphe: WorkflowGraph }
  | { type: 'repondeur'; scenario: string; nom: string; delaiS: number }
  | EnvoiGarde
  | RepondeurGarde;

export interface DepsMisesEnLigne {
  store: Pick<PgMisesEnLigne, 'inserer' | 'lire' | 'accepter' | 'reclamer' | 'noterResultat' | 'prolonger' | 'terminer' | 'relacher' | 'trouverProposee' | 'remplacerProposees' | 'ouvertes'>;
  /** Les scénarios de l'espace, système exclu (`PgWorkflowStore`, passé entier : ses méthodes lisent `this`). */
  scenarios: ScenariosAPublier & { getById(id: string, tenantId: string): Promise<WorkflowRow | null> };
  /** Les versions publiées (`PgVersionsScenario`, passé entier : ses méthodes lisent `this`). */
  versions: {
    lire(tenantId: string, workflowId: string, numero: number): Promise<VersionScenarioLue | null>;
    lister(tenantId: string, workflowId: string): Promise<VersionScenario[]>;
  };
  /** Le jugement des templates de bloc et le ménage : les dépendances de la publication de la console. */
  publication: DepsPublication;
  /**
   * « Qui répond au client » : le même réglage que la carte de l'Accueil et `set_default_responder`, pour l'action
   * `repondeur` d'une publication et pour le robot que `set_default_responder` prépare (B1, `configuration_repondeur`).
   */
  repondeur: DepsReglageRepondeur;
  /** Les envois au oui (B8) : le câblage des campagnes et des autres gestes, les MÊMES objets que la console. */
  envois: DepsEnvoisAuOui;
  audit: AuditSink;
  maintenant(): number;
  /**
   * Ce que les blocs d'un scénario font partir hors de WhatsApp, que la page nomme avant le clic (7g-8) : les appels
   * déclarés de Connecteurs API, les boîtes d'envoi et les modèles d'e-mail (`depsCeQuiPart`).
   */
  tiers: DepsCeQuiPart;
}

const INCONNUE = 'mise en ligne introuvable dans cet espace';
const EXPIREE = 'ce bouton a expiré (24 heures après sa préparation) : demandez à votre IA de préparer à nouveau la mise en ligne.';
const MODIFIEE = 'ce qui vous a été montré a changé depuis : demandez à votre IA de vous remontrer la mise en ligne.';
const REMPLACEE = 'une demande plus récente règle la même automation, ou qui répond au client : ce bouton est remplacé. Utilisez le '
  + 'dernier bouton que votre IA vous a donné.';
/** Le refus d'un bouton qui ne sert plus : remplacé par une demande plus récente, ou échu. */
const refusEchu = (l: { remplacee: boolean }) => (l.remplacee
  ? refus(409, REMPLACEE, { code: 'remplacee' })
  : refus(409, EXPIREE, { code: 'expiree' }));
const CLIC_RETIRE = 'l’administrateur qui a accepté ne l’est plus : rien d’autre n’a été fait.';
const ACCES_REVOQUE = 'l’accès qui a préparé cette mise en ligne a été révoqué, ou sa personne retirée : rien d’autre n’a été fait.';
const SCENARIO_INCONNU = 'scénario introuvable dans cet espace';

/** Le graphe sans la position de ses blocs : la règle de `forme` du store (déplacer un bloc n'est pas publier). */
const sansPositions = (g: WorkflowGraph): unknown => ({ edges: g.edges, nodes: g.nodes.map(({ position: _p, ...reste }) => reste) });
const memeForme = (a: WorkflowGraph, b: WorkflowGraph): boolean => canonique(sansPositions(a)) === canonique(sansPositions(b));

/** Le code du refus d'un template encore en validation : le clic le dit à part, le même bouton resservira. */
const MODELE_EN_VALIDATION = 'modele_en_validation';

/**
 * 🔴 UN TEMPLATE EN VALIDATION CHEZ META NE SE MET PAS EN LIGNE AU OUI (décision de Julien du 2026-12-08). Claude écrit le
 * brouillon d'un scénario dont un template attend Meta (`templateResolu`, `src/workflow/scenarios-api.ts`) : c'est le
 * bouton qui attend l'approbation, relue chez Meta hors de tout cache à la préparation ET au clic (`relever`), sinon le
 * scénario partirait en ligne et chaque envoi serait refusé (`statutQuiBloque`, `src/workflow/envois-bloc.ts`). Seule
 * l'ATTENTE se juge ici : un template refusé, en pause ou supprimé passe comme avant (relecture du lot, une restauration
 * de secours ne doit pas buter sur un template sans rapport). Un template de BLOC (une ligne de `modeles_de_bloc`) n'est
 * pas lu : la publication le juge et PROGRAMME la mise en ligne tant qu'il est en validation (`jugerPublication`). Un
 * statut illisible (Meta injoignable) : 503, et le bouton reste valable (`accepter`).
 */
async function modeleEnValidation(deps: DepsPublication, tenant: string, g: WorkflowGraph): Promise<Issue<never> | null> {
  const paires = modelesDuGraphe(g);
  if (paires.length === 0) return null;
  const deBloc = new Set((await deps.lignes.desModeles(tenant, paires)).map((l) => `${l.modele}|${l.langue}`));
  const lus = await Promise.all(paires.filter((p) => !deBloc.has(`${p.modele}|${p.langue}`))
    .map(async (p) => ({ ...p, lu: await deps.statutModele(tenant, p.modele, p.langue).catch(() => null) })));
  for (const { modele, langue, lu } of lus) {
    const nom = `le template « ${modele} » (${langue})`;
    if (lu === null) return refus(503, `${nom} ne se lit pas chez Meta pour le moment`);
    if (lu !== 'inconnu' && EN_VALIDATION_CHEZ_META.has(lu.statut.trim().toUpperCase())) {
      return refus(409, `${nom} attend encore l’approbation de Meta : la mise en ligne se prépare une fois qu’il est approuvé`, { code: MODELE_EN_VALIDATION });
    }
  }
  return null;
}

interface Releve {
  gardees: ActionGardee[];
  /** L'état relu autour de chaque action (ce qui est en ligne, le répondeur actuel) : il entre dans l'empreinte. */
  contexte: unknown[];
}

/**
 * Relit l'état de chaque action, dans l'ordre qui tient (les publications, dans l'ordre demandé, puis le répondeur),
 * sans rien écrire. La proposition et le clic passent par elle : le clic refuse ce que la proposition aurait refusé.
 */
async function relever(deps: DepsMisesEnLigne, tenant: string, demandes: readonly DemandeAction[]): Promise<Issue<Releve>> {
  if (demandes.length === 0 || demandes.length > ACTIONS_MAX) return refus(400, `une mise en ligne porte de 1 à ${ACTIONS_MAX} actions`);
  // Un envoi (B8), comme le répondeur de `set_default_responder` (B1), est SEUL dans sa mise en ligne : son bouton nomme un
  // seul effet, et sa reprise ne mêle rien d'autre.
  const seule = demandes.find(estSeule);
  if (seule !== undefined) {
    if (demandes.length !== 1) return refus(400, 'un envoi est seul dans sa mise en ligne');
    const offre = await deps.repondeur.offres.offreDe(tenant);
    // Un achat chez un marchand (0367) : refusé à la préparation et relu au clic. Une formule se refuse aussi à l'espace d'une
    // agence, comme par l'outil (`achatDeLOutil`).
    // Et depuis un numéro ajouté à un compte : ces quatre actions touchent la formule, qui se règle depuis le principal.
    const achat = ACTIONS_D_ACHAT.has(seule.type) ? refusDAchat(offre.agence, seule.type === 'changer_formule') ?? refusDAchatDuCompte(offre.compte) : null;
    if (achat !== null) return achat;
    // Ce que le scénario d'une campagne, ou le scénario répondeur, fait partir hors de WhatsApp (B10, livraison 9c) : nommé
    // par les MÊMES dépôts que la page d'une publication (`tiers`).
    const r = seule.type === 'configuration_repondeur'
      ? await releverRepondeur(deps.repondeur, tenant, offre.droits.fonctions, seule.choix, deps.tiers)
      : await releverEnvoi(deps.envois, tenant, offre.droits.fonctions, seule, deps.maintenant(), deps.tiers);
    return r.ok ? { ok: true, valeur: { gardees: [r.valeur], contexte: [] } } : r;
  }
  // L'offre, pour TOUTE action (publier, restaurer, répondeur : la fonction des scénarios, comme « Publier » de la
  // console) ; relue au clic aussi : un espace redescendu en Base depuis la préparation est refusé.
  if (!(await deps.repondeur.offres.offreDe(tenant)).droits.fonctions.has('scenarios')) return refusFonction('scenarios');
  const publications = demandes.filter((d): d is DemandePublication => !estSeule(d));
  const ordonnees = [...publications.filter((d) => d.type !== 'repondeur'), ...publications.filter((d) => d.type === 'repondeur')];
  const publiesIci = new Set<string>();
  const gardees: ActionGardee[] = [];
  const contexte: unknown[] = [];
  for (const d of ordonnees) {
    if (!estUuid(d.scenario)) return refus(404, SCENARIO_INCONNU);
    const wf = await deps.scenarios.getById(d.scenario, tenant);
    // Le constructeur seul : un scénario d'automation (Shopify, HubSpot) se publie dans son écran.
    if (!wf || wf.rayon !== 'general') return refus(404, SCENARIO_INCONNU);
    if (d.type === 'repondeur') {
      if (gardees.some((g) => g.type === 'repondeur')) return refus(400, 'une mise en ligne branche le répondeur une fois au plus');
      const reglage = await deps.repondeur.reglages.get(tenant);
      const delaiS = d.delaiHeures === undefined ? reglage.repondeurDelaiScenarioS : d.delaiHeures * 3600;
      if (!Number.isInteger(delaiS) || delaiS < DELAI_SCENARIO_MIN_S || delaiS > DELAI_SCENARIO_MAX_S) {
        return refus(400, `le délai du scénario va de ${DELAI_SCENARIO_MIN_S / 3600} à ${DELAI_SCENARIO_MAX_S / 3600} heures`);
      }
      const publieIci = publiesIci.has(wf.id);
      if (!publieIci && wf.graph.nodes.length === 0) {
        return refus(409, `le scénario « ${wf.name} » n’est pas publié : ajoutez sa publication à cette mise en ligne`);
      }
      gardees.push({ type: 'repondeur', scenario: wf.id, nom: wf.name, delaiS });
      contexte.push({
        repondeur: {
          mode: reglage.repondeurMode, agent: reglage.repondeurAgentId, scenario: reglage.repondeurWorkflowId,
          adresse: reglage.repondeurAdresseId, delaiS: reglage.repondeurDelaiScenarioS,
        },
        ...(publieIci ? {} : { enLigne: sansPositions(wf.graph) }),
      });
      continue;
    }
    if (publiesIci.has(wf.id)) return refus(400, `le scénario « ${wf.name} » est publié deux fois dans cette mise en ligne`);
    let gardee: ActionGardee;
    if (d.type === 'publier') {
      if (!wf.draftGraph) return refus(409, `le scénario « ${wf.name} » n’a pas de brouillon à publier`);
      gardee = { type: 'publier', scenario: wf.id, nom: wf.name, graphe: wf.draftGraph };
    } else {
      if (!Number.isInteger(d.version) || d.version < 1) return refus(400, 'numéro de version invalide');
      const v = await deps.versions.lire(tenant, wf.id, d.version);
      if (!v) return refus(404, `le scénario « ${wf.name} » n’a pas de version ${d.version}`);
      if (memeForme(v.graph, wf.graph)) return refus(409, `la version ${d.version} du scénario « ${wf.name} » est déjà celle en ligne`);
      gardee = { type: 'restaurer', scenario: wf.id, nom: wf.name, version: v.numero, publieeLe: v.publieeLe, graphe: v.graph };
    }
    // Les contrôles du graphe, ceux de « Publier » (`controlesDePublication`) : le jugement des templates de bloc chez
    // Meta, lui, se fait à l'exécution, comme à la publication.
    const controle = await controlesDePublication(gardee.graphe, wf.id, () => deps.scenarios.list(tenant, 'general'), 'general');
    if (controle !== null) return refus(422, `le scénario « ${wf.name} » ne peut pas être publié : ${controle.message}`, { code: controle.code });
    const attente = await modeleEnValidation(deps.publication, tenant, gardee.graphe);
    if (attente !== null) return attente;
    gardees.push(gardee);
    // 🔴 Ce que la page nomme de ce qui part (relecture de la 7g-8) : relu au clic avec le reste, un appel, une boîte ou un
    // modèle changé depuis la préparation (ses variables, sa méthode, son système) change l'empreinte, et le clic est refusé.
    contexte.push({ enLigne: sansPositions(wf.graph), tiers: await ceQuiPart(deps.tiers, tenant, gardee.graphe) });
    publiesIci.add(wf.id);
  }
  return { ok: true, valeur: { gardees, contexte } };
}

/** L'empreinte de ce qui est montré : les graphes sans leurs positions (déplacer un bloc ne change pas ce qui part). */
const empreinteDe = (r: Releve): string => sha256Hex(canonique({
  actions: r.gardees.map((g) => ('graphe' in g ? { ...g, graphe: sansPositions(g.graphe) } : g)),
  contexte: r.contexte,
}));

const demandeDe = (g: ActionGardee): DemandeAction => {
  switch (g.type) {
    case 'publier': return { type: 'publier', scenario: g.scenario };
    case 'restaurer': return { type: 'restaurer', scenario: g.scenario, version: g.version };
    case 'repondeur': return { type: 'repondeur', scenario: g.scenario, delaiHeures: g.delaiS / 3600 };
    case 'campagne': return { type: 'campagne', campagne: g.campagne };
    case 'consentement_contacts': return { type: 'consentement_contacts', contacts: g.contacts, accord: g.accord };
    // Le PDF de la personne, déjà recopié à la préparation : le clic l'envoie par son code, sans relire aucune adresse.
    case 'modele': return {
      type: 'modele', modele: g.modele, langue: g.langue, valeurs: g.valeurs, declarePar: g.declarePar, ...personneDe(g),
      ...(g.document === undefined ? {} : { document: { code: g.document.code, nom: g.document.nom } }),
    };
    case 'envoi_scenario': return { type: 'envoi_scenario', scenario: g.scenario, valeurs: g.valeurs, declarePar: g.declarePar, ...personneDe(g) };
    case 'poussee_optout': return { type: 'poussee_optout', requete: g.requete };
    case 'effacement_messages': return { type: 'effacement_messages', conversation: g.conversation };
    case 'suppression_agent': return { type: 'suppression_agent', agent: g.agent };
    case 'renvoi_destinataire': return { type: 'renvoi_destinataire', campagne: g.campagne, destinataireId: g.destinataireId };
    case 'quantite_offre': return { type: 'quantite_offre', objet: g.objet, depuis: g.depuis, cible: g.cible };
    case 'resiliation_pro': return { type: 'resiliation_pro', resilier: g.resilier };
    case 'demarrer_pro': return { type: 'demarrer_pro' };
    case 'changer_formule': return { type: 'changer_formule', vers: g.vers, periodicite: g.periodicite };
    case 'revocation_cle': return { type: 'revocation_cle', cle: g.cle };
    case 'revocation_application': return { type: 'revocation_application', autorisation: g.autorisation, courante: g.courante };
    // Une invitation effacée (trop ancienne) se relit vide : le relevé la refuse, rien n'est envoyé.
    case 'invitation_membre': return { type: 'invitation_membre', email: g.destinataire?.email ?? '', role: g.role, nom: g.destinataire?.nom ?? '' };
    case 'promotion_admin': return { type: 'promotion_admin', membre: g.membre };
    case 'reactivation_membre': return { type: 'reactivation_membre', membre: g.membre };
    case 'retrait_membre': return { type: 'retrait_membre', membre: g.membre };
    case 'delier_numero': return { type: 'delier_numero' };
    case 'relier_numero': return { type: 'relier_numero' };
    case 'deconnexion_numero': return { type: 'deconnexion_numero' };
    case 'configuration_webhook': return { type: 'configuration_webhook', webhook: g.webhook, changements: g.changements };
    case 'suppression_webhook': return { type: 'suppression_webhook', webhook: g.webhook };
    case 'retrait_secret_webhook': return { type: 'retrait_secret_webhook', webhook: g.webhook };
    case 'suppression_boite_email': return { type: 'suppression_boite_email', boite: g.boite };
    case 'modification_modele_email': return { type: 'modification_modele_email', modele: g.modele, changements: g.changements };
    case 'suppression_modele_email': return { type: 'suppression_modele_email', modele: g.modele };
    case 'publication_formulaire': return { type: 'publication_formulaire', formulaire: g.formulaire };
    case 'retrait_formulaire': return { type: 'retrait_formulaire', formulaire: g.formulaire };
    case 'configuration_automation': return { type: 'configuration_automation', automation: g.automation, changements: g.changements };
    // Le compte des contacts en cours que la page a montré : le clic le relit (relecture de la 7g-6, une baisse passe).
    case 'suppression_scenario': return { type: 'suppression_scenario', scenario: g.scenario, enCoursMontre: g.enCours };
    case 'suppression_widget': return { type: 'suppression_widget', widget: g.widget };
    case 'publication_chaine': return { type: 'publication_chaine', texte: g.texte, media: g.media, lien: g.lien };
    case 'publication_mba': return { type: 'publication_mba' };
    case 'configuration_connecteur': return { type: 'configuration_connecteur', systeme: g.systeme, changements: g.changements };
    // Le délai d'un scénario, résolu à la préparation : le clic rejoue celui qui a été montré.
    case 'configuration_repondeur': return { type: 'configuration_repondeur', choix: g.choix };
  }
};

/** Le bouton nomme l'effet (décision du 24 novembre) : « Activer sur WhatsApp » dès que le parcours répondra. */
export function libelleDe(gardees: readonly ActionGardee[]): string {
  const premiere = gardees.length === 1 ? gardees[0] : undefined;
  if (premiere?.type === 'configuration_repondeur') return libelleRepondeur(premiere);
  const envoi = gardees.length === 1 && estEnvoiGarde(gardees[0]!) ? gardees[0] : undefined;
  if (envoi !== undefined && estEnvoiGarde(envoi)) return libelleEnvoi(envoi);
  if (gardees.some((g) => g.type === 'repondeur')) return 'Activer sur WhatsApp';
  const seule = gardees.length === 1 ? gardees[0] : undefined;
  if (seule?.type === 'restaurer') return `Restaurer la version ${seule.version}`;
  return 'Publier les modifications';
}

const blocs = (g: WorkflowGraph): string => `${g.nodes.length} bloc${g.nodes.length > 1 ? 's' : ''}`;
const jour = (iso: string): string => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

/**
 * Qui répond au client aujourd'hui, en mots, et ce que le clic fait à l'agent de Meta : le récapitulatif dit ce que le
 * clic remplace. Le mode qui s'applique sous l'offre (`quiRepond`, la règle du répondeur préparé de B1) ; quitter le mode
 * `mba` vide la liste de l'agent de Meta, et la page le dit avant le clic (leçon de la livraison 7.3 du lot 7).
 */
async function repondeurActuel(deps: DepsMisesEnLigne, tenant: string): Promise<{ qui: string; quitteMba: boolean }> {
  const [r, offre] = await Promise.all([deps.repondeur.reglages.get(tenant), deps.repondeur.offres.offreDe(tenant)]);
  return { qui: await quiRepond(deps.repondeur, tenant, r, offre.droits.fonctions), quitteMba: r.repondeurMode === 'mba' };
}

const NOMS_DE_BLOC: Partial<Record<WorkflowNode['type'], [string, string]>> = {
  wait: ['Attente', 'Attentes'], question: ['Question', 'Questions'], template: ['template', 'templates'], flow: ['Formulaire', 'Formulaires'],
  agent: ['agent IA', 'agents IA'], quick_message: ['message à réponses rapides', 'messages à réponses rapides'],
};

/**
 * 🔴 Les blocs du scénario EN LIGNE où un contact peut attendre et que ce qui part n'a plus sous le même id (retirés, ou
 * modifiés et déplacés par une recette, `blocsQuiRetiennentPerdus`) : un contact qui y attend au clic sort du scénario
 * à son réveil ou à sa réponse. Le récapitulatif le dit ; `null` quand rien n'est perdu. Le constructeur seul, comme
 * `relever` l'a déjà exigé.
 */
async function contactsEnCoursPerdus(deps: DepsMisesEnLigne, tenant: string, scenario: string, graphe: WorkflowGraph): Promise<string | null> {
  const wf = await deps.scenarios.getById(scenario, tenant);
  const perdus = wf && wf.rayon === 'general' ? blocsQuiRetiennentPerdus(wf.graph, graphe) : [];
  if (perdus.length === 0) return null;
  const parType = new Map<string, number>();
  for (const n of perdus) parType.set(n.type, (parType.get(n.type) ?? 0) + 1);
  const detail = [...parType].map(([type, n]) => `${n} ${NOMS_DE_BLOC[type as WorkflowNode['type']]?.[n > 1 ? 1 : 0] ?? type}`).join(', ');
  const s = perdus.length > 1 ? 's' : '';
  return `Attention : ${perdus.length} bloc${s} où un contact peut attendre (${detail}) n’${perdus.length > 1 ? 'y sont' : 'y est'} plus sous le même `
    + `identifiant, retiré${s} ou modifié${s} et déplacé${s} : un contact qui y attend au moment du clic sort du scénario.`;
}

/**
 * Les échéances qu'un oui déplace (pilote Calendly du CSM, lot B ; brief, étape 3) : une automation « avant ou après une
 * date » qui restera allumée après le clic. Comptées à la PRÉPARATION, dans le récapitulatif seulement : elles bougent
 * avec l'heure, et dans l'empreinte elles rendraient chaque clic « modifié ». Une lecture qui échoue ne bloque pas la page :
 * elle le dit.
 */
async function echeancesAuOui(
  deps: DepsMisesEnLigne, tenant: string, g: Extract<ActionGardee, { type: 'configuration_automation' }>,
): Promise<string[]> {
  const enRappel = (r: Omit<ReglageAutomation, 'name'>) =>
    r.enabled && r.triggerKind === 'avant_date' ? coerceConfigAvantDate(r.triggerConfig) : null;
  // Le réglage de départ est celui que le relevé vient de lire : la page part du même état que l'empreinte.
  const avantBrut = enRappel(g.reglageDeDepart);
  const apres = enRappel(g.reglage);
  // La règle d'avant est QUITTÉE quand le clic change de déclencheur ou de champ : ses rappels à venir ne partiront plus.
  const quittee = avantBrut !== null && (apres === null || avantBrut.fieldKey !== apres.fieldKey) ? avantBrut : null;
  if (apres === null && quittee === null) return [];
  const a = deps.envois.automations;
  try {
    const now = deps.maintenant();
    const timeZone = await a.fuseau(tenant);
    const lignes: string[] = [];
    if (apres !== null) {
      // Un autre champ : les rappels d'avant ne se comparent pas, c'est une règle neuve.
      const avant = quittee === null ? avantBrut : null;
      const regles = avant === null ? [apres] : [apres, avant];
      const dates = await a.datesDuChamp(tenant, g.automation, apres.fieldKey, borneBasseDesDates(now, regles, a.toleranceMinutes));
      const ech = echeancesDuOui({ dates, avant, apres, now, toleranceMinutes: a.toleranceMinutes, timeZone });
      lignes.push(...lignesEcheances(ech, timeZone, avant !== null, estPlafonnee(dates.length), now));
    }
    if (quittee !== null) {
      const anciennes = await a.datesDuChamp(tenant, g.automation, quittee.fieldKey, borneBasseDesDates(now, [quittee], a.toleranceMinutes));
      const perdus = rappelsAVenir(anciennes, quittee, now, timeZone);
      if (perdus > 0) {
        if (lignes.length === 0) lignes.push(enteteEcheances(now, timeZone));
        lignes.push(ligneRegleQuittee(perdus, estPlafonnee(anciennes.length)));
      }
    }
    return lignes;
  } catch (e) {
    journaliser('warn', 'echeances_au_oui_illisibles', { tenantId: tenant, automation: g.automation, erreur: e instanceof Error ? e.message : String(e) });
    return ['Les rappels à venir n’ont pas pu être comptés à la préparation.'];
  }
}

/**
 * Ce qu'un oui fait aux invitations en attente d'une relance Calendly (pilote Calendly du CSM, lot C) : la relance qui
 * restera allumée après le clic, ou celle qu'il quitte. Comme les échéances des dates : comptées à la préparation, hors
 * de l'empreinte, et une lecture qui échoue le dit sans bloquer la page.
 */
async function relancesAuOui(
  deps: DepsMisesEnLigne, tenant: string, g: Extract<ActionGardee, { type: 'configuration_automation' }>,
): Promise<string[]> {
  const enRelance = (r: Omit<ReglageAutomation, 'name'>) =>
    r.enabled && r.triggerKind === 'calendly_sans_rdv' ? coerceConfigRelance(r.triggerConfig) : null;
  const avantBrut = enRelance(g.reglageDeDepart);
  const apres = enRelance(g.reglage);
  // La relance d'avant est QUITTÉE quand le clic change de déclencheur ou de bloc d'invitation : ses relances en attente ne
  // partiront plus (un autre bloc a ses propres invitations, comptées comme pour un allumage).
  const memeBloc = (x: ConfigRelance, y: ConfigRelance): boolean =>
    x.invitationWorkflowId === y.invitationWorkflowId && x.invitationNodeId === y.invitationNodeId;
  const quittee = avantBrut !== null && (apres === null || !memeBloc(avantBrut, apres)) ? avantBrut : null;
  if (apres === null && quittee === null) return [];
  const a = deps.envois.automations;
  const delaiMs = (c: ConfigRelance): number => minutesDuDelai(c.delai, c.unite) * 60_000;
  try {
    const now = deps.maintenant();
    const toleranceMs = a.toleranceMinutes * 60_000;
    let ech: EcheancesRelance | null = null;
    if (apres !== null) {
      // Un autre bloc : ses invitations se comptent comme pour un allumage (aucune règle d'avant sur elles).
      const avantMs = quittee === null && avantBrut !== null ? delaiMs(avantBrut) : null;
      const seuils = seuilsDeRelance(now, toleranceMs, delaiMs(apres), avantMs);
      ech = echeancesDesComptes(await a.compterRelances(tenant, g.automation, apres, seuils), seuils, delaiMs(apres), avantMs);
    }
    let quittees = 0;
    if (quittee !== null) {
      // Ses invitations encore dues : à délai inchangé, celles à venir et celles dans la tolérance.
      const c = await a.compterRelances(tenant, g.automation, quittee, seuilsDeRelance(now, toleranceMs, delaiMs(quittee), null));
      quittees = c.aVenir + c.aussitot;
    }
    if (ech === null && quittees === 0) return [];
    const ctx = {
      changement: apres !== null && quittee === null && avantBrut !== null,
      nouveauBloc: apres !== null && quittee !== null,
      plafondParHeure: g.plafondParHeure,
    };
    return lignesRelances(ech, quittees, await a.fuseau(tenant), ctx, now);
  } catch (e) {
    journaliser('warn', 'relances_au_oui_illisibles', { tenantId: tenant, automation: g.automation, erreur: e instanceof Error ? e.message : String(e) });
    return ['Les relances en attente n’ont pas pu être comptées à la préparation.'];
  }
}

/**
 * Le récapitulatif de la page du oui, et si la mise en ligne n'est que la publication d'UN scénario qui ne fait rien partir
 * hors de WhatsApp et ne perd aucun contact en cours (`publicationSimple`, parité des deux CSM, lot 6) : seule celle-là peut
 * se faire depuis l'éditeur du scénario, sans la page qui dit le reste avant le clic.
 */
async function recapitulatifDe(
  deps: DepsMisesEnLigne, tenant: string, gardees: readonly ActionGardee[],
): Promise<{ lignes: string[]; publicationSimple: boolean }> {
  const lignes: string[] = [];
  let simple = gardees.length === 1;
  for (const g of gardees) {
    switch (g.type) {
      case 'configuration_automation':
        lignes.push(...recapitulatifEnvoi(g), ...(await echeancesAuOui(deps, tenant, g)), ...(await relancesAuOui(deps, tenant, g)));
        break;
      case 'publier': {
        const perdus = await contactsEnCoursPerdus(deps, tenant, g.scenario, g.graphe);
        // 🔴 Ce qui part vers un tiers se nomme au lieu du nombre de blocs (7g-8) : les appels, les e-mails, leurs données.
        const part = await ceQuiPart(deps.tiers, tenant, g.graphe);
        const tiers = part.length > 0 ? `il fait partir hors de WhatsApp ${part.join(' ; ')}` : null;
        simple = simple && tiers === null && perdus === null;
        if (tiers !== null) lignes.push(`Le scénario « ${g.nom} » est publié${perdus === null ? ' tel qu’il a été préparé' : ''}, et ${tiers}.${perdus === null ? '' : ` ${perdus}`}`);
        else if (perdus !== null) lignes.push(`Le scénario « ${g.nom} » est publié (${blocs(g.graphe)}). ${perdus}`);
        else lignes.push(`Le scénario « ${g.nom} » est publié tel qu’il a été préparé (${blocs(g.graphe)}).`);
        break;
      }
      case 'restaurer': {
        simple = false;
        const perdus = await contactsEnCoursPerdus(deps, tenant, g.scenario, g.graphe);
        const part = await ceQuiPart(deps.tiers, tenant, g.graphe);
        lignes.push(`Le scénario « ${g.nom} » revient à sa version ${g.version}, publiée le ${jour(g.publieeLe)} (${blocs(g.graphe)}).`
          + `${part.length > 0 ? ` Il fait partir hors de WhatsApp ${part.join(' ; ')}.` : ''}${perdus === null ? '' : ` ${perdus}`}`);
        break;
      }
      case 'repondeur': {
        simple = false;
        const actuel = await repondeurActuel(deps, tenant);
        lignes.push(`Le scénario « ${g.nom} » répond à qui vous écrit sur WhatsApp sans être déjà pris en charge, au plus une `
          + `fois toutes les ${heures(g.delaiS)} par contact. Aujourd’hui, c’est ${actuel.qui} qui répond.`);
        if (actuel.quitteMba) lignes.push(QUITTE_MBA);
        break;
      }
      // Le robot que `set_default_responder` prépare (B1) : tout est dans ce qui est gardé, relu au même moment.
      case 'configuration_repondeur':
        simple = false;
        lignes.push(...recapitulatifRepondeur(g));
        break;
      case 'campagne':
      case 'consentement_contacts':
      case 'modele':
      case 'envoi_scenario':
      case 'poussee_optout':
      case 'effacement_messages':
      case 'suppression_agent':
      case 'renvoi_destinataire':
      case 'quantite_offre':
      case 'resiliation_pro':
      case 'demarrer_pro':
      case 'changer_formule':
      case 'revocation_cle':
      case 'revocation_application':
      case 'invitation_membre':
      case 'promotion_admin':
      case 'reactivation_membre':
      case 'retrait_membre':
      case 'delier_numero':
      case 'relier_numero':
      case 'deconnexion_numero':
      case 'configuration_webhook':
      case 'suppression_webhook':
      case 'retrait_secret_webhook':
      case 'suppression_boite_email':
      case 'modification_modele_email':
      case 'suppression_modele_email':
      case 'publication_formulaire':
      case 'retrait_formulaire':
      case 'suppression_scenario':
      case 'suppression_widget':
      case 'publication_chaine':
      case 'publication_mba':
      case 'configuration_connecteur':
        simple = false;
        lignes.push(...recapitulatifEnvoi(g));
        break;
    }
  }
  return { lignes, publicationSimple: simple };
}

export function vueDe(l: LigneMiseEnLigne): VueMiseEnLigne {
  const etat: EtatVue = l.etat === 'proposee' ? (l.remplacee ? 'remplacee' : l.expiree ? 'expiree' : 'proposee')
    : l.etat === 'acceptee' ? (l.enCours ? 'en_cours' : 'interrompue')
      : l.etat;
  return {
    id: l.id,
    libelle: l.libelle,
    recapitulatif: l.recapitulatif,
    etat,
    expireLe: l.expireLe,
    accepteeLe: l.accepteeLe,
    termineeLe: l.termineeLe,
    actions: l.actions.map((a, i) => ({
      type: a.type,
      nom: a.nom,
      ...('scenario' in a ? { scenario: a.scenario } : {}),
      ...(a.type === 'campagne' || a.type === 'renvoi_destinataire' ? { campagne: a.campagne } : {}),
      ...(a.type === 'effacement_messages' ? { conversation: a.conversation } : {}),
      ...(a.type === 'restaurer' ? { version: a.version } : {}),
      resultat: l.resultat[i] ?? null,
    })),
  };
}

/**
 * Prépare une mise en ligne et la garde, sans rien publier ni brancher. `personne` : celle du jeton OAuth (le CSM agit
 * en son nom) et l'accès par lequel elle l'a fait.
 */
export async function proposer(
  deps: DepsMisesEnLigne, tenant: string, personne: { userId: string; autorisationId: string | null }, demandes: readonly DemandeAction[],
): Promise<Issue<VueMiseEnLigne>> {
  const r = await relever(deps, tenant, demandes);
  if (!r.ok) return r;
  const { gardees } = r.valeur;
  const empreinte = empreinteDe(r.valeur);
  // 🔴 Un envoi à une personne préparé deux fois (un appel rejoué) rend le MÊME bouton : deux boutons, ce seraient deux
  // clics possibles, donc deux envois. Le même, c'est la même personne qui prépare, sur la même empreinte, pas encore cliqué.
  const seule = gardees.length === 1 ? gardees[0] : undefined;
  // Un post de chaîne aussi (lot 7 du CSM, livraison 7.11) : il part à tous les abonnés, deux boutons le publieraient deux fois.
  if (seule?.type === 'modele' || seule?.type === 'envoi_scenario' || seule?.type === 'publication_chaine') {
    const deja = await deps.store.trouverProposee(tenant, personne.userId, empreinte);
    if (deja !== null) return lireVue(deps, tenant, deja);
  }
  const recap = await recapitulatifDe(deps, tenant, gardees);
  const { id } = await deps.store.inserer(tenant, {
    proposeePar: personne.userId,
    autorisationId: personne.autorisationId,
    libelle: libelleDe(gardees),
    recapitulatif: recap.lignes,
    actions: gardees,
    empreinte,
    expireLe: new Date(deps.maintenant() + DUREE_MISE_EN_LIGNE_MS),
  });
  // Une correction rend caduque la proposition précédente sur la même automation (pilote Calendly du CSM, lot B), et sur le
  // répondeur de l'espace, qui est UN (B1) : préparé par `set_default_responder` ou par l'action `repondeur` d'une publication.
  const automations = gardees.flatMap((g) => (g.type === 'configuration_automation' ? [g.automation] : []));
  const repondeur = gardees.some((g) => g.type === 'configuration_repondeur' || g.type === 'repondeur');
  const remplacees = await deps.store.remplacerProposees(tenant, id, { automations, repondeur });
  const v = await lireVue(deps, tenant, id);
  if (!v.ok) return v;
  return {
    ok: true,
    valeur: { ...v.valeur, ...(remplacees.length > 0 ? { remplacees } : {}), ...(recap.publicationSimple ? { publicationSimple: true } : {}) },
  };
}

/** Une mise en ligne de l'espace, telle que la page et l'outil la montrent. */
export async function lireVue(deps: Pick<DepsMisesEnLigne, 'store'>, tenant: string, id: string): Promise<Issue<VueMiseEnLigne>> {
  if (!estUuid(id)) return refus(404, INCONNUE);
  const l = await deps.store.lire(tenant, id);
  return l ? { ok: true, valeur: vueDe(l) } : refus(404, INCONNUE);
}

/**
 * 🔴 LE CLIC D'UN ADMIN (la route de la console, jamais un outil MCP). Proposée : relit l'état, recalcule l'empreinte et
 * accepte en une requête, puis exécute. Acceptée et interrompue : reprend. Faite ou échouée : rend le résultat, sans
 * rien refaire.
 */
export async function accepter(deps: DepsMisesEnLigne, tenant: string, id: string, admin: { userId: string }): Promise<Issue<VueMiseEnLigne>> {
  if (!estUuid(id)) return refus(404, INCONNUE);
  const l = await deps.store.lire(tenant, id);
  if (!l) return refus(404, INCONNUE);
  if (l.etat === 'proposee') {
    if (l.expiree) return refusEchu(l);
    const r = await relever(deps, tenant, l.actions.map(demandeDe));
    // Une lecture chez un tiers en panne (503, lot « parité du lot 1 ») n'est pas un changement : le bouton reste valable.
    if (!r.ok && r.statut === 503) {
      return refus(503, `${r.erreur} : rien n’est parti, et ce bouton reste valable. Recliquez dans un instant.`, { code: 'indisponible' });
    }
    // Un template encore en validation chez Meta (relecture du lot du 2026-12-08) : rien de ce qui a été montré n'a changé,
    // et le même bouton resservira une fois le template approuvé.
    if (!r.ok && r.details?.code === MODELE_EN_VALIDATION) {
      return refus(409, `${r.erreur}. Rien n’est parti, et ce bouton reste valable : recliquez à ce moment-là.`, { code: MODELE_EN_VALIDATION });
    }
    if (!r.ok) {
      return refus(409, `ce qui vous a été montré n’est plus possible : ${r.erreur.replace(/\.$/, '')}. Demandez à votre IA de préparer à nouveau la mise en ligne.`, { code: 'impossible' });
    }
    const issue = await deps.store.accepter(tenant, id, admin.userId, empreinteDe(r.valeur));
    if (issue === 'inconnue') return refus(404, INCONNUE);
    // Remplacée entre la lecture et le clic : la relire pour dire laquelle des deux causes.
    if (issue === 'expiree') return refusEchu((await deps.store.lire(tenant, id)) ?? { remplacee: false });
    if (issue === 'modifiee') return refus(409, MODIFIEE, { code: 'modifiee' });
    if (issue === 'ok') {
      await makeJournal(deps.audit)(tenant, { auth: admin }, 'mise_en_ligne.acceptee', { kind: 'mise_en_ligne', id }, {
        libelle: l.libelle, actions: l.actions.length,
      });
    }
    // `deja` : un autre clic est passé entre la lecture et l'acceptation ; on rejoint son exécution.
  }
  await executer(deps, tenant, id);
  return lireVue(deps, tenant, id);
}

/**
 * 🔴 LA REPRISE PAR L'IDENTIFIANT DU OUI (B8 : `launch_campaign`). Elle n'accepte JAMAIS : une mise en
 * ligne que personne n'a cliquée est refusée, et seul le clic de la console accepte (`accepter`). Acceptée et coupée,
 * elle reprend l'exécution après le dernier résultat écrit, comme un nouveau clic ; faite ou échouée, elle rend le
 * résultat sans rien refaire ; en cours, elle rend l'état.
 */
export async function reprendre(deps: DepsMisesEnLigne, tenant: string, id: string): Promise<Issue<VueMiseEnLigne>> {
  if (!estUuid(id)) return refus(404, INCONNUE);
  const l = await deps.store.lire(tenant, id);
  if (!l) return refus(404, INCONNUE);
  if (l.etat === 'proposee') {
    return l.expiree
      ? refusEchu(l)
      : refus(409, 'pas encore accepté : un administrateur de l’espace doit cliquer sur le bouton de la page du oui', { code: 'en_attente_du_clic' });
  }
  await executer(deps, tenant, id);
  return lireVue(deps, tenant, id);
}

/**
 * Exécute les actions qui restent, dans l'ordre, sous le bail. Une action refusée arrête tout (`echouee`) ; une panne
 * rend le bail et laisse la mise en ligne acceptée, à reprendre. Rien n'est fait sans le bail.
 */
async function executer(deps: DepsMisesEnLigne, tenant: string, id: string): Promise<void> {
  const jeton = randomUUID();
  const prise = await deps.store.reclamer(tenant, id, jeton, BAIL_EXECUTION_S);
  if (!prise) return;
  const journal = makeJournal(deps.audit);
  const auteur = { auth: { userId: prise.accepteePar } };
  const echouer = async (index: number, code: string): Promise<void> => {
    if (await deps.store.terminer(tenant, id, jeton, 'echouee')) {
      await journal(tenant, auteur, 'mise_en_ligne.echouee', { kind: 'mise_en_ligne', id }, { action: index + 1, code });
    }
  };
  // 🔴 Une exécution coupée APRÈS avoir noté un refus, avant de conclure : la reprise conclut sur ce refus, elle ne repart
  // jamais après lui (le répondeur se brancherait sur une publication refusée).
  const refusee = prise.resultat.findIndex((r) => !r.ok);
  if (refusee !== -1) {
    const r = prise.resultat[refusee]!;
    await echouer(refusee, r.ok ? 'refus' : r.code);
    return;
  }
  if (!prise.clicValide || !prise.accesValide) {
    const r: ResultatAction = { ok: false, code: 'acces_revoque', message: prise.clicValide ? ACCES_REVOQUE : CLIC_RETIRE };
    if (await deps.store.noterResultat(tenant, id, jeton, r, BAIL_EXECUTION_S)) await echouer(prise.resultat.length, r.code);
    return;
  }
  // L'offre, relue à CHAQUE exécution, une reprise comprise : une action dont la fonction n'est plus ouverte (un espace
  // redescendu en Free depuis le clic) est refusée, comme au relevé.
  const fonctions = (await deps.repondeur.offres.offreDe(tenant)).droits.fonctions;
  for (let i = prise.resultat.length; i < prise.actions.length; i++) {
    let r: ResultatAction;
    const fonction = fonctionDe(prise.actions[i]!);
    try {
      // La clé d'un envoi à une personne : la même à chaque reprise de CETTE action, jamais celle d'une autre.
      const ctx: ContexteExecution = {
        miseEnLigne: id, cle: `oui:${id}:${i + 1}`, accepteeLe: prise.accepteeLe, maintenant: deps.maintenant(),
        // Une action longue (la publication de l'agent de Meta, livraison 7.5) garde le bail geste par geste.
        prolonger: (bailS = BAIL_EXECUTION_S) => deps.store.prolonger(tenant, id, jeton, bailS),
      };
      r = fonction !== null && !fonctions.has(fonction)
        ? { ok: false, code: 'plan_feature_unavailable', message: corpsRefusFonction(fonction).error }
        : await executerAction(deps, tenant, prise.actions[i]!, auteur, ctx);
    } catch (err) {
      // Une panne n'est pas un refus : le bail se rend, la mise en ligne reste acceptée, un admin la reprend.
      journaliser('error', 'mise_en_ligne_interrompue', { tenantId: tenant, id, action: i + 1, erreur: err instanceof Error ? err.message : String(err) });
      await deps.store.relacher(tenant, id, jeton);
      return;
    }
    if (!(await deps.store.noterResultat(tenant, id, jeton, r, BAIL_EXECUTION_S))) return;
    if (!r.ok) {
      await echouer(i, r.code);
      return;
    }
  }
  if (await deps.store.terminer(tenant, id, jeton, 'faite')) {
    await journal(tenant, auteur, 'mise_en_ligne.faite', { kind: 'mise_en_ligne', id }, { actions: prise.actions.length });
  }
}

/**
 * La fonction de l'offre qu'exige une action : les scénarios pour une publication et un scénario envoyé à une personne,
 * la console pour une campagne, l'Inbox pour l'effacement des messages d'une conversation ; un modèle envoyé et la
 * suppression d'un agent IA, aucune (toutes les offres).
 */
function fonctionDe(a: ActionGardee): Fonction | null {
  // Exhaustif, sans `default` : un type d'action de plus ne compile pas tant que sa fonction n'est pas dite ici. La poussée
  // des désabonnements est ouverte à toutes les offres (une Free redescendue d'un Pro doit pouvoir la couper).
  switch (a.type) {
    case 'modele':
    case 'poussee_optout':
    // Un agent IA se supprime dans toutes les offres, comme depuis sa page.
    case 'suppression_agent':
    // Les gestes payants de l'offre (B10, livraison 6a) : la vue et les fonctions de la page Offre refusent hors de leur offre.
    case 'quantite_offre':
    case 'resiliation_pro':
    case 'demarrer_pro':
    case 'changer_formule':
    // Les révocations du compte (B10, livraison 6b) : les clés et les applications se gèrent dans toutes les offres.
    case 'revocation_cle':
    case 'revocation_application':
    // L'équipe (B10, livraison 6c) : Compte & équipe est ouvert à toutes les offres ; la limite de membres refuse seule.
    case 'invitation_membre':
    case 'promotion_admin':
    case 'reactivation_membre':
    case 'retrait_membre':
    // Le numéro (B10, livraison 6d) : l'Accueil le délie, le relie et le déconnecte dans toutes les offres.
    case 'delier_numero':
    case 'relier_numero':
    case 'deconnexion_numero':
    // Les bulles (B10, livraison 7e-2) : l'écran Widgets et ses outils sont ouverts à toutes les offres.
    case 'suppression_widget':
      return null;
    case 'campagne':
    // Le renvoi à un destinataire (B10, livraison 5a) : une campagne, donc la console, comme son bouton.
    case 'renvoi_destinataire':
    // Le consentement en masse (B10, livraison 7g-4) : l'action en masse de la liste des contacts, un geste de la console.
    case 'consentement_contacts':
    // Les webhooks entrants (B10, livraison 7a) : l'écran Webhooks est un module de la console, fermé en Free
    // (`MODULES_OUVERTS_AU_FREE` ne l'ouvre pas).
    case 'configuration_webhook':
    case 'suppression_webhook':
    case 'retrait_secret_webhook':
    // Les automations (B10, livraison 7d) : l'écran Automation est un module de la console, fermé en Free.
    case 'configuration_automation':
    // Les systèmes connectés (lot « parité du lot 1 », point 6) : la page Connecteurs API, un module de la console.
    case 'configuration_connecteur':
      return 'console';
    // La chaîne WhatsApp (lot 7 du CSM, livraison 7.11) : la fonction du menu Chaîne, comme ses routes et ses outils.
    case 'publication_chaine':
      return 'chaines';
    // L'e-mail (B10, livraison 7b) : la fonction de ses écrans (E-mail SMTP, Modèles), à partir de la formule Pro.
    case 'suppression_boite_email':
    case 'modification_modele_email':
    case 'suppression_modele_email':
      return 'email';
    // Les formulaires WhatsApp (B10, livraison 7c) : la fonction de l'écran Formulaires, celle des scénarios.
    case 'publication_formulaire':
    case 'retrait_formulaire':
    // Un scénario de la console supprimé (B10, livraison 7g-6) : la fonction du Builder, comme son bouton « Supprimer ».
    case 'suppression_scenario':
      return 'scenarios';
    case 'effacement_messages':
      return 'inbox';
    // L'agent de Meta (lot 7 du CSM virtuel, livraison 7.5) : la fonction de son onglet Outils, Business et Entreprise.
    case 'publication_mba':
      return 'agent_meta';
    case 'publier':
    case 'restaurer':
    case 'repondeur':
    case 'envoi_scenario':
      return 'scenarios';
    // Le robot que `set_default_responder` prépare (B1) : la fonction de son mode, comme `choisirRepondeur` la juge ; un agent
    // IA répond dans toutes les offres.
    case 'configuration_repondeur':
      return a.choix.mode === 'mba' ? 'agent_meta' : a.choix.mode === 'scenario' ? 'scenarios' : null;
    default: {
      // Une action que cette version ne connaît pas (écrite par une image plus récente) : aucune fonction ici, et
      // `executerAction` la refuse fermée (`action_inconnue`). Le `never` refuse la compilation d'un type oublié plus haut.
      const inconnue: never = a;
      void inconnue;
      return null;
    }
  }
}

async function executerAction(
  deps: DepsMisesEnLigne, tenant: string, a: ActionGardee, auteur: { auth: { userId: string } }, ctx: ContexteExecution,
): Promise<ResultatAction> {
  // Le robot que `set_default_responder` prépare (B1), par le MÊME réglage que l'action `repondeur` ci-dessous.
  if (a.type === 'configuration_repondeur') return executerRepondeur(deps.repondeur, tenant, a, auteur, deps.tiers);
  if (estEnvoiGarde(a)) return executerEnvoi(deps.envois, tenant, a, auteur, deps.audit, ctx);
  if (a.type === 'repondeur') {
    const r = await choisirRepondeur(deps.repondeur, tenant, { mode: 'scenario', workflowId: a.scenario, delaiS: a.delaiS },
      { userId: auteur.auth.userId, origine: 'mcp' });
    if (!r.ok) return { ok: false, code: typeof r.details?.code === 'string' ? r.details.code : `refus_${r.statut}`, message: r.erreur };
    return { ok: true, etat: 'branche' };
  }
  // 🔴 Une action que cette version ne sait pas exécuter (écrite par une image plus récente, relue après un retour arrière)
  // échoue fermée : prise pour une publication, elle publierait le brouillon de son scénario sans aucun contrôle.
  const type: string = a.type;
  if (type !== 'publier' && type !== 'restaurer') {
    return { ok: false, code: 'action_inconnue', message: ACTION_INCONNUE };
  }
  const avant = await deps.scenarios.getById(a.scenario, tenant);
  if (!avant || avant.rayon !== 'general') return { ok: false, code: 'not_found', message: `le scénario « ${a.nom} » n’existe plus` };
  const issue = await publierScenario({ scenarios: deps.scenarios, publication: deps.publication, journal: makeJournal(deps.audit) }, tenant, avant, a.graphe, auteur);
  if (issue.type === 'refus') return { ok: false, code: issue.code ?? `refus_${issue.statut}`, message: issue.message };
  return { ok: true, etat: issue.type === 'programme' ? 'programme' : 'publie' };
}
