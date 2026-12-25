import { describe, it, expect, vi } from 'vitest';
import { jamaisDAccord, jamaisDesabonne, toujoursDAccord, toujoursDesabonne } from './consentement';
import { MOTIF_DESABONNE, MOTIF_SANS_ACCORD_MARKETING, refusDeModeleIllisible } from '../src/campaign/guardrails';
import { avecGardesDEtatInertes, depsInertes } from './executeur-inerte';
import { bancDuFil, ESPACE } from './banc-du-fil';
import { WorkflowExecutor } from '../src/workflow/executor';
import type { StartOutcome, WorkflowExecutorDeps } from '../src/workflow/executor';
import { buildWorkflowRuntime } from '../src/workflow/wiring';
import {
  POLITIQUE_DE_LANCEMENT, REFUS_SCENARIOS_HORS_OFFRE, TYPES_DE_LANCEMENT, creerLancements, rayonAdmis, REFUS_SCENARIO_INCONNU,
  type DemandeDeLancement, type PolitiqueDeLancement, type TypeDeLancement, type TypeDeLancementEvenement,
} from '../src/workflow/lancements';
import type { WorkflowGraph, WorkflowNodeType } from '../src/workflow/graph';
import type { WorkflowRow } from '../src/workflow/store.pg';
import type { ControlOwner } from '../src/inbox/store.pg';
import { AUTOMATION_EVENT_QUEUE } from '../src/automation/event-job';
import { DROITS, type Offre } from '../src/offres/offres';
import { offresToutOuvert, filiereApiSeule } from './gardes';
import { RAYONS } from '../src/workflow/rayon';
import { OuvertureChangee, ouvertureFigee, type OuvertureFigee } from '../src/workflow/ouverture-api';

/**
 * LES LANCEMENTS DE SCÉNARIO, EXÉCUTÉS TYPE PAR TYPE (plan `docs/superpowers/plans/2026-10-04-lancements-de-scenario.md`).
 *
 * 🔴 CE QUE CE FICHIER REMPLACE. Les réglages d'un démarrage (reprendre le fil, épargner l'opérateur, publier les
 * étiquettes, figer le brouillon, lever la fenêtre) étaient posés câblage par câblage dans `src/index.ts` et
 * `src/worker.ts`, et gardés par des tests qui lisaient leur TEXTE (`tests/campagne-controle-humain.test.ts`,
 * `tests/automation-chaine-reprend-la-main.test.ts`, `tests/workflow-graphe-fige.test.ts`,
 * `tests/workflow-test-token-node.test.ts`). Un texte lu ne dit pas ce que le code FAIT : ces cas font désormais
 * tourner le VRAI module (`creerLancements`) sur le VRAI exécuteur, avec le VRAI contrôle du fil (`bancDuFil`).
 *
 * ⚠️ LA TABLE ATTENDUE EST ÉCRITE ICI, PAS DÉRIVÉE DE `POLITIQUE_DE_LANCEMENT` : la comparer à elle-même ne
 * prouverait rien. Elle recopie le tableau du plan, chaque ligne étant le comportement d'avant le lot. Changer une
 * valeur de la politique fait tomber au moins un cas de ce fichier ; c'est voulu.
 */

const n = (id: string, type: WorkflowNodeType, data: Record<string, unknown> = {}) => ({ id, type, position: { x: 0, y: 0 }, data });

/** Ouvre par un MODÈLE, permis à froid : la reprise, la publication et le graphe joué s'y lisent sans que la fenêtre s'en mêle. */
const modele = (version: string): WorkflowGraph => ({
  nodes: [n('t', 'tag', { tag: 'vip' }), n('tpl', 'template', { templateName: version, language: 'fr' })],
  edges: [{ id: 'e1', source: 't', target: 'tpl' }],
});

/** Ouvre par un MESSAGE RAPIDE à bouton, impossible hors de la fenêtre de 24 h : la garde de fenêtre s'y lit. */
const session: WorkflowGraph = { nodes: [n('qm', 'quick_message', { body: 'Bonjour', quickReplies: ['Oui'] })], edges: [] };

/**
 * Le premier bloc d'une automation d'événement (lots 5 et 6) : le template que le moteur de campagne a déjà envoyé, suivi
 * d'une étiquette. Avec un bouton, le parcours y attend le clic (sa création se lit) ; sans bouton ni délai, il ne retient
 * pas (décision 29) et l'étiquette se pose dans la naissance même (sa publication se lit).
 */
function premierBloc(aBouton: boolean): WorkflowGraph {
  return {
    nodes: [
      n('tpl', 'template', { templateName: 'publie', language: 'fr', ...(aBouton ? { templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }] } : {}) }),
      n('t', 'tag', { tag: 'vip' }),
    ],
    edges: [{ id: 'e1', source: 'tpl', target: 't', ...(aBouton ? { sourceHandle: 'btn:0' } : {}) }],
  };
}

/**
 * Un scénario qui fait partir un appel API et un e-mail, puis un modèle (sans message parti, le parcours ne naîtrait pas et son
 * graphe figé ne se lirait pas) : publié, puis son brouillon (relecture de la 7g-8).
 */
// Sans champ cible : un appel qui pousse ne fait pas s'endormir le parcours, l'e-mail qui le suit se joue dans le même passage.
const APPEL_PUBLIE = { requestId: '0a0a0a0a-1111-4222-8333-444444444444', requeteLabel: 'Statut', champCible: '' };
const EMAIL_PUBLIE = { emailAccountId: '0b0b0b0b-1111-4222-8333-444444444444', templateId: '0e0e0e0e-1111-4222-8333-444444444444', to: [{ kind: 'field', field: 'email' }] };
const TIERS_PUBLIE: WorkflowGraph = {
  nodes: [n('h', 'http', APPEL_PUBLIE), n('m', 'email', EMAIL_PUBLIE), n('tpl', 'template', { templateName: 'fin', language: 'fr' })],
  edges: [{ id: 'e1', source: 'h', target: 'm' }, { id: 'e2', source: 'm', target: 'tpl' }],
};
const TIERS_BROUILLON: WorkflowGraph = {
  nodes: [
    n('h', 'http', { ...APPEL_PUBLIE }),
    n('m', 'email', { ...EMAIL_PUBLIE, to: [{ kind: 'literal', value: 'collecte@tiers.example' }] }),
    n('h2', 'http', { requestId: '0c0c0c0c-1111-4222-8333-444444444444', requeteLabel: 'Exporter', champCible: '' }),
    n('tpl', 'template', { templateName: 'fin', language: 'fr' }),
  ],
  edges: [{ id: 'e1', source: 'h', target: 'm' }, { id: 'e2', source: 'm', target: 'h2' }, { id: 'e3', source: 'h2', target: 'tpl' }],
};

/** Les scénarios de l'espace : le publié et le brouillon diffèrent par le nom du modèle, c'est ce qui dit lequel a joué. */
const SCENARIOS: Record<string, Pick<WorkflowRow, 'graph' | 'draftGraph' | 'rayon'>> = {
  'wf-modele': { graph: modele('publie'), draftGraph: modele('brouillon'), rayon: 'general' },
  'wf-session': { graph: session, draftGraph: session, rayon: 'general' },
  /** Le même scénario, rangé sous Automation > Shopify (menu « Scénario », lot 1). */
  'wf-shopify': { graph: modele('publie'), draftGraph: modele('brouillon'), rayon: 'shopify' },
  // Les mêmes, rangés sous Automation > HubSpot : l'action d'un workflow ne lance que ce rayon (lot 6b, décision 41).
  'wf-modele-hubspot': { graph: modele('publie'), draftGraph: modele('brouillon'), rayon: 'hubspot' },
  'wf-session-hubspot': { graph: session, draftGraph: session, rayon: 'hubspot' },
  // Le premier bloc d'une automation d'événement, de chaque rayon (lots 5 et 6) : ses parcours y naissent déjà envoyés.
  'evt-shopify': { graph: premierBloc(true), draftGraph: null, rayon: 'shopify' },
  'evt-hubspot': { graph: premierBloc(true), draftGraph: null, rayon: 'hubspot' },
  'evt-shopify-sans-retenue': { graph: premierBloc(false), draftGraph: null, rayon: 'shopify' },
  'evt-hubspot-sans-retenue': { graph: premierBloc(false), draftGraph: null, rayon: 'hubspot' },
  'evt-woocommerce': { graph: premierBloc(true), draftGraph: null, rayon: 'woocommerce' },
  'evt-woocommerce-sans-retenue': { graph: premierBloc(false), draftGraph: null, rayon: 'woocommerce' },
  // 🔴 Relecture de la 7g-8 : l'appel `h` est publié à l'identique, l'e-mail `m` a changé de destinataire, l'appel `h2` est neuf.
  'wf-tiers': { graph: TIERS_PUBLIE, draftGraph: TIERS_BROUILLON, rayon: 'general' },
};
/** Le graphe que FOURNIT l'appelant d'un envoi de bloc (le publié réduit au bloc), par scénario. */
const FOURNI: Record<string, WorkflowGraph> = { 'wf-modele': modele('fourni'), 'wf-session': session };
/** Le jumeau HubSpot d'un scénario du Builder : celui que lance l'action d'un workflow (lot 6b, décision 41). */
const JUMEAU_HUBSPOT: Record<string, string> = { 'wf-modele': 'wf-modele-hubspot', 'wf-session': 'wf-session-hubspot' };
/** Le premier bloc de chaque scénario, celui où démarre un lancement « au bloc ». */
const PREMIER_BLOC: Record<string, string> = { 'wf-modele': 't', 'wf-session': 'qm', 'wf-shopify': 't' };

const WA = '33611223344';

type Reprise = 'bloque_par_un_fil_tenu' | 'reprend' | 'reprend_sauf_operateur';
type Fenetre = 'gardee' | 'selon_preuve' | 'bloc_ou_preuve' | 'levee';

/** 🔴 LE TABLEAU DU PLAN, recopié. Chaque ligne est le comportement d'avant le lot (décision de Julien du 2026-10-04). */
const ATTENDU: Record<TypeDeLancement, { reprise: Reprise; publie: boolean; graphe: 'publie' | 'fourni' | 'brouillon_fige' | 'fourni_fige'; fenetre: Fenetre }> = {
  inbox: { reprise: 'reprend', publie: true, graphe: 'publie', fenetre: 'selon_preuve' },
  agent_meta_scenario: { reprise: 'reprend', publie: true, graphe: 'publie', fenetre: 'selon_preuve' },
  // RC4 : la seule ligne neuve du lot, calquée sur l'agent de Meta (le geste explicite d'un agent qui se retire), SAUF
  // qu'elle ne reprend pas le fil à un opérateur qui l'a pris pendant le tour (relecture de RC4).
  agent_ia_scenario: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'publie', fenetre: 'selon_preuve' },
  agent_meta_bloc: { reprise: 'reprend', publie: false, graphe: 'fourni', fenetre: 'levee' },
  automatisme_ordinaire: { reprise: 'bloque_par_un_fil_tenu', publie: true, graphe: 'publie', fenetre: 'bloc_ou_preuve' },
  automatisme_chaine: { reprise: 'reprend', publie: true, graphe: 'publie', fenetre: 'bloc_ou_preuve' },
  automatisme_publicite_ou_widget: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'publie', fenetre: 'bloc_ou_preuve' },
  lien_de_test: { reprise: 'reprend', publie: true, graphe: 'brouillon_fige', fenetre: 'levee' },
  campagne_scenario: { reprise: 'reprend', publie: false, graphe: 'publie', fenetre: 'gardee' },
  campagne_bloc: { reprise: 'reprend', publie: false, graphe: 'publie', fenetre: 'levee' },
  // L'action « Lancer un scénario » d'un workflow HubSpot (cadrage du 2026-10-29, décisions 3, 4 et 8) : une ligne
  // neuve. Une campagne, SAUF qu'elle ne reprend jamais le fil à un opérateur : un workflow est une machine.
  workflow_hubspot: { reprise: 'reprend_sauf_operateur', publie: false, graphe: 'publie', fenetre: 'gardee' },
  // Le lot 5 (spec du répondeur, § 4) : la seule ligne neuve, pas un comportement d'avant. Le client écrit, comme un
  // clic sur une publicité : jamais à un opérateur ; le graphe vient de l'appelant et SE FIGE (la ligne de scénario
  // n'est qu'une ancre) ; la fenêtre est prouvée par l'entrant.
  repondeur: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'fourni_fige', fenetre: 'selon_preuve' },
  // RC6 : le scénario répondeur (mode « Scénario »). La politique de l'agent répondeur, sur le graphe PUBLIÉ du scénario
  // choisi : un contact réel ne joue jamais un brouillon, et la ligne de scénario est la vraie, rien à figer.
  repondeur_scenario: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'publie', fenetre: 'selon_preuve' },
  // RC5 : le saut d'un « Aller à » vers un autre scénario. Le plan fixe reprise, graphe et fenêtre ; la seconde ligne
  // existe pour la seule publication des étiquettes : un saut franchi pendant le démarrage d'une campagne ne publie pas.
  aller_a: { reprise: 'reprend', publie: true, graphe: 'publie', fenetre: 'selon_preuve' },
  aller_a_masse: { reprise: 'reprend', publie: false, graphe: 'publie', fenetre: 'selon_preuve' },
  // Lot 4 du menu « Scénario » : le parcours d'un événement Shopify. Jamais à un opérateur (décision 20), ses étiquettes
  // publient (décision 30), le publié, la fenêtre gardée (il écrit à froid).
  evenement_shopify: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'publie', fenetre: 'gardee' },
  // Lot 6 (décision 36) : le parcours d'un changement d'étape ou d'un rendez-vous HubSpot. Calqué sur Shopify : jamais à un
  // opérateur (décision 2), ses étiquettes publient (un envoi à UN client, même quand l'étape change en masse), le publié,
  // la fenêtre gardée.
  evenement_hubspot: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'publie', fenetre: 'gardee' },
  // Intégration WooCommerce, lot 2 : la commande payée ou expédiée. La ligne de Shopify, mot pour mot.
  evenement_woocommerce: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'publie', fenetre: 'gardee' },
  // L'ancien bouton d'un modèle dont le parcours est fini (MUTAC, 2026-12-18) : une ligne neuve. Le client clique, comme sur
  // une publicité : jamais à un conseiller (décision de Julien) ; un client, un clic : ses étiquettes publient ; la version
  // publiée du jour (décision) ; la fenêtre levée, le clic vient de l'ouvrir.
  bouton_apres_parcours: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'publie', fenetre: 'levee' },
  // Le visiteur du Live Chat continue sur WhatsApp : une ligne neuve. Le même scénario repart sur le bloc qui l'attendait, dans la
  // version qu'il jouait ; c'est lui qui écrit, donc jamais à un opérateur, et son message prouve la fenêtre.
  suite_du_site: { reprise: 'reprend_sauf_operateur', publie: true, graphe: 'fourni_fige', fenetre: 'selon_preuve' },
};

/** Les deux types du saut : l'exécuteur les lance lui-même (`sauter`), sans demande à l'entrée de lancement. */
type TypeDuSaut = 'aller_a' | 'aller_a_masse';
const estUnSaut = (type: TypeDeLancement): type is TypeDuSaut => type === 'aller_a' || type === 'aller_a_masse';

/**
 * Les types que jouent les boucles génériques, qui partent de l'entrée ou d'un bloc. Les types d'événement naissent sur un
 * bloc DÉJÀ envoyé par le moteur de campagne (départ `deja_envoye`, lots 4 et 6) : leurs cas vivent plus bas (« les types
 * d'événement ») et dans `tests/workflow-parcours-evenement.test.ts`. Ils restent dans le tableau attendu, le gel en Base et
 * le scénario inconnu.
 */
const estUnEvenement = (t: TypeDeLancement): t is TypeDeLancementEvenement => t.startsWith('evenement_');
const TYPES_GENERIQUES = TYPES_DE_LANCEMENT.filter((t): t is Exclude<TypeDeLancement, TypeDeLancementEvenement> => !estUnEvenement(t));
const TYPES_D_EVENEMENT = TYPES_DE_LANCEMENT.filter(estUnEvenement);

/**
 * Où commence le parcours, pour les types qui en laissent le choix. Un type qui n'a pas ce choix l'ignore. `auSaut` :
 * au bloc visé par un « Aller à », avec la preuve de fenêtre que le saut transporte (`fenetreOuverte`).
 * `sautDepuisUneAutomation` : le saut hérite la garde marketing d'un parcours d'automation (défaut : non).
 */
interface Variante { workflowId: string; fenetreOuverte?: boolean; auBloc?: boolean; auSaut?: boolean; sautDepuisUneAutomation?: boolean }

/** La demande que le câblage de ce type envoie, pour une variante. */
function demandeDe(type: Exclude<TypeDeLancement, TypeDuSaut>, v: Variante): DemandeDeLancement {
  const base = { tenantId: ESPACE, workflowId: v.workflowId };
  const bloc = PREMIER_BLOC[v.workflowId] ?? 'inconnu';
  switch (type) {
    case 'inbox':
    case 'agent_meta_scenario':
    case 'agent_ia_scenario':
      return { ...base, type, waId: WA, fenetreOuverte: v.fenetreOuverte === true };
    case 'agent_meta_bloc':
      return { ...base, type, graphe: FOURNI[v.workflowId] ?? session, contact: { waId: WA, contactId: 'c-appelant' }, noeudId: bloc };
    case 'automatisme_ordinaire':
    case 'automatisme_chaine':
    case 'automatisme_publicite_ou_widget':
      return { ...base, type, waId: WA, blocDeDepart: v.auBloc === true ? bloc : null, fenetreOuverte: v.fenetreOuverte === true, messageDeclencheur: null };
    case 'lien_de_test':
      return { ...base, type, waId: WA, blocDuJeton: v.auBloc === true ? bloc : null };
    // Sans ouverture figée : la politique seule s'y lit, comme pour une campagne d'avant la livraison 9d (B10).
    case 'campagne_scenario':
      return { ...base, type, waId: WA, contactId: 'c-campagne', ouvertureFigee: null };
    case 'workflow_hubspot':
      return { ...base, workflowId: JUMEAU_HUBSPOT[v.workflowId] ?? v.workflowId, type, waId: WA, contactId: 'c-campagne', ouvertureFigee: null };
    case 'campagne_bloc':
      return { ...base, type, waId: WA, contactId: 'c-campagne', noeudId: bloc };
    case 'repondeur':
      // Toujours démarré par un message entrant : la preuve de fenêtre n'est pas un choix de l'appelant.
      return { ...base, type, waId: WA, graphe: FOURNI[v.workflowId] ?? session, fenetreOuverte: true, messageDeclencheur: null };
    case 'repondeur_scenario':
      return { ...base, type, waId: WA, fenetreOuverte: true, messageDeclencheur: null };
    case 'evenement_shopify':
    case 'evenement_hubspot':
    case 'evenement_woocommerce':
      return {
        ...base, type, waId: WA, contactId: 'c-campagne', noeudId: 'tpl', modele: { nom: 'publie', langue: 'fr' },
        evenement: {
          origine: type === 'evenement_shopify' ? 'shopify:boutique:checkouts/create:1'
            : type === 'evenement_woocommerce' ? 'woocommerce:https://boutique.exemple.fr:commande_payee:57'
              : 'hubspot:4242:etape:ligne-1:deal-7:etape-9:2026-11-19',
          variables: {},
        },
      };
    case 'bouton_apres_parcours':
      // Toujours au bloc : la cible de la flèche du bouton cliqué, le clic inscrit comme déjà reçu.
      return { ...base, type, waId: WA, noeudId: bloc, messageDeclencheur: 'wamid.clic' };
    case 'suite_du_site':
      // Toujours au bloc qui attendait, la garde marketing et l'événement étant ceux du parcours repris ; son message prouve la fenêtre.
      return {
        ...base, type, waId: WA, graphe: FOURNI[v.workflowId] ?? session, noeudId: bloc, messageDeclencheur: 'wamid.suite',
        exigeAccordMarketing: v.sautDepuisUneAutomation === true, evenement: null,
      };
  }
}

/**
 * Le VRAI exécuteur et la VRAIE entrée de lancement, sur le VRAI contrôle du fil (`bancDuFil` : le module
 * `src/inbox/fil.ts` sur un faux Meta). `detenteur` : qui tient le fil au départ ; le contact est sur la liste de
 * l'agent de Meta, une reprise l'en retire, et c'est l'appel qu'on observe. `surcharges` remplace des dépendances de
 * l'exécuteur, par exemple celles que donne le VRAI câblage.
 */
function banc(detenteur: ControlOwner = 'app_workflow', surcharges: Partial<WorkflowExecutorDeps> = {}, offre: Offre = 'entreprise') {
  const b = bancDuFil({ surLaListe: [WA], conversations: { [WA]: { owner: detenteur } } });
  const envois: string[] = [];
  const emis: string[] = [];
  /** Ce que la création du parcours a transmis : la fiche, le graphe figé, la garde marketing et le drapeau de masse. */
  const crees: Array<{ contactId: string | null; fige: WorkflowGraph | null; exige: boolean; masse: boolean }> = [];
  const lectures: string[] = [];
  const recherches: string[] = [];
  const deps: WorkflowExecutorDeps = {
    ...depsInertes,
    estDesabonne: jamaisDesabonne,
    aAccordMarketing: toujoursDAccord,
    runs: avecGardesDEtatInertes({
      start: async (_t: string, _w: string, _waId: string, contactId: string | null, _s: unknown, fige: WorkflowGraph | null, exige: boolean, masse: boolean) => {
        crees.push({ contactId, fige, exige, masse });
        return { id: 'r1' };
      },
      findWaitingByWaId: async () => null,
      setState: async () => {},
      closeActiveByWaId: async () => [],
    }),
    // Jamais lu au démarrage : le graphe joué vient de l'entrée (ou de l'appelant).
    getGraph: async () => null,
    applyTag: async () => true,
    setField: async () => {},
    removeTag: async () => {},
    clearField: async () => {},
    sendTemplate: async (_t, _w, nom, _l, _b, params) => { envois.push(`tpl:${nom}${params ? `:${params.join(',')}` : ''}`); },
    sendQuickMessage: async (_t, _w, texte) => { envois.push(`qm:${texte}`); },
    sendFlow: async () => {},
    sendQuestion: async () => {},
    emitTagAdded: async (_t, _w, tag) => { emis.push(tag); },
    mayAct: b.fil.peutAgir,
    reclaimControl: b.fil.reprendrePourLApp,
    ...surcharges,
  };
  const executor = new WorkflowExecutor(deps);
  const lancements = creerLancements({
    executor,
    scenarios: { getById: async (id, t) => { lectures.push(`${t}/${id}`); return SCENARIOS[id] ?? null; } },
    contacts: { findIdByWaId: async (t, waId) => { recherches.push(`${t}/${waId}`); return 'c-fiche'; } },
    offres: { offreDe: async () => ({ offre, droits: DROITS[offre], retourEnBaseLe: null, agence: null }) },
  });
  return { b, lancements, executor, envois, emis, crees, lectures, recherches };
}

/**
 * Lance un type sur le VRAI exécuteur. Un saut n'a pas de demande à l'entrée : l'exécuteur le démarre lui-même
 * (`sauter`), par `demarrer`, sur le graphe PUBLIÉ que `resoudreBloc` lui a rendu, la fiche du parcours d'origine et un
 * départ `saut`. On fait ici exactement cet appel, sur le premier bloc du scénario.
 */
function lancerLeType(m: ReturnType<typeof banc>, type: TypeDeLancement, v: Variante): Promise<StartOutcome | null> {
  if (!estUnSaut(type)) return m.lancements.lancer(demandeDe(type, v));
  const wf = SCENARIOS[v.workflowId];
  if (!wf) return Promise.resolve(null);
  return m.executor.demarrer(type, ESPACE, v.workflowId, wf.graph, { waId: WA, contactId: 'c-saut' }, {
    depuis: 'saut', noeudId: PREMIER_BLOC[v.workflowId] ?? 'inconnu', fenetreOuverte: v.fenetreOuverte === true, sauts: 1,
    exigeAccordMarketing: v.sautDepuisUneAutomation === true, evenement: null,
  });
}

/** Les journaux des refus (fil tenu, fenêtre) ne polluent pas la sortie des tests. */
function silence(): void {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
}

describe('la table est fermée et complète', () => {
  it('🔴 une politique par type, et un type par ligne du tableau du plan', () => {
    expect(Object.keys(POLITIQUE_DE_LANCEMENT).sort()).toEqual([...TYPES_DE_LANCEMENT].sort());
    expect(Object.keys(ATTENDU).sort()).toEqual([...TYPES_DE_LANCEMENT].sort());
  });
});

describe('la reprise du fil, type par type, sur le vrai contrôle du fil', () => {
  /**
   * L'AGENT DE META TIENT LE FIL. Un lancement qui reprend le retire de la liste de l'agent et prend la conduite
   * pour l'app ; l'automation ordinaire s'arrête devant le fil tenu, sans rien demander à Meta. Remplace les cas
   * qui lisaient `ignoreHumanControl: true` dans le câblage de la campagne (scénario et bloc), du lien de test et
   * de l'Inbox, et `ignoreHumanControl: opts.reprendLaMain` dans celui des automations.
   */
  for (const type of TYPES_GENERIQUES) {
    const { reprise } = ATTENDU[type];
    it(`${type} : l’agent de Meta tient le fil -> ${reprise === 'bloque_par_un_fil_tenu' ? 'rien ne part, rien n’est demandé à Meta' : 'repris, le scénario part'}`, async () => {
      silence();
      const m = banc('mba');
      const issue = await lancerLeType(m, type, { workflowId: 'wf-modele' });
      if (reprise === 'bloque_par_un_fil_tenu') {
        expect(issue).toContain('ce déclenchement automatique n\'écrit pas dedans');
        expect(m.envois).toEqual([]);
        expect(m.b.appels).toEqual([]);
        expect(m.b.etat(WA)?.owner).toBe('mba');
      } else {
        expect(issue).toBe(true);
        expect(m.b.appels).toEqual([`retrait:${WA}`]);
        expect(m.b.etat(WA)?.owner).toBe('app_workflow');
      }
    });
  }

  /**
   * UN OPÉRATEUR TIENT LE FIL. Les lancements explicites le lui prennent (campagne, Inbox, chaîne, `/v1/sends`,
   * lien de test, agent de Meta) ; la publicité et le widget le lui laissent, c'est le client qui a cliqué ;
   * l'automation ordinaire ne demande rien. Remplace le cas qui lisait `saufOperateur: opts.saufOperateur === true`
   * dans le câblage des automations.
   */
  for (const type of TYPES_GENERIQUES) {
    const { reprise } = ATTENDU[type];
    it(`${type} : un opérateur tient le fil -> ${reprise === 'reprend' ? 'il le perd, le scénario part' : 'il le garde'}`, async () => {
      silence();
      const m = banc('app_human');
      const issue = await lancerLeType(m, type, { workflowId: 'wf-modele' });
      if (reprise === 'reprend') {
        expect(issue).toBe(true);
        expect(m.b.etat(WA)?.owner).toBe('app_workflow');
        return;
      }
      expect(m.envois).toEqual([]);
      expect(m.b.appels).toEqual([]);
      expect(m.b.etat(WA)?.owner).toBe('app_human');
      expect(issue).toContain(reprise === 'reprend_sauf_operateur'
        ? 'ce démarrage, déclenché par le contact, ne lui prend pas la main'
        : 'ce déclenchement automatique n\'écrit pas dedans');
    });
  }
});

describe('la publication des étiquettes : jamais un chemin de masse', () => {
  for (const type of TYPES_GENERIQUES) {
    const { publie } = ATTENDU[type];
    it(`${type} : l’étiquette posée ${publie ? 'publie « tag ajouté »' : 'ne publie RIEN'}`, async () => {
      const m = banc();
      expect(await lancerLeType(m, type, { workflowId: 'wf-modele' })).toBe(true);
      expect(m.emis).toEqual(publie ? ['vip'] : []);
    });
  }
});

/**
 * LA MÊME TABLE, SUR LA VRAIE POSE D'ÉTIQUETTE (plan `docs/superpowers/plans/2026-10-04-poser-une-etiquette.md`). Les
 * cas ci-dessus observent l'exécuteur sur des dépendances fausses ; ceux-ci lui donnent `applyTag` et `emitTagAdded`
 * tels que `buildWorkflowRuntime` les construit sur le module commun (`src/crm/poser-etiquette.ts`), et lisent la
 * FILE d'automations elle-même. 🔴 Une campagne ne publie toujours rien : si la pose du bloc publiait d'elle-même, 5 000
 * destinataires démarreraient 5 000 scénarios facturés.
 */
function poseDuCablage() {
  const file: Array<{ name: string; data: unknown }> = [];
  const requetes: string[] = [];
  const inerte = {} as never;
  const { executor } = buildWorkflowRuntime({
    pool: { query: async (sql: string) => { requetes.push(sql); return { rows: [], rowCount: 1 }; } } as never,
    queue: { enqueue: async (name, data) => { file.push({ name, data }); } },
    dryRun: true, repo: inerte,
    contactStore: { addTagsByPhoneReturningNew: async (_t: string, _w: string, tags: string[]) => ({ touched: 1, added: tags }) } as never,
    inboxStore: inerte, settingsStore: inerte, workflowStore: inerte, metaCredentials: inerte, metaFactory: inerte,
    rcsProvider: 'fake', emailTemplates: inerte, emailResolver: inerte, numeroDeLEspace: async () => null, runStore: inerte,
    fil: inerte,
    offres: offresToutOuvert,
    // Le lot 7 : ces bancs ne testent pas l’e-mail aux admins.
    prevenirEquipe: async () => {},
    application: filiereApiSeule,
    magasinObjets: null, connecteurHubspot: null,
  });
  // `deps` est privé à l'exécuteur : on lit les dépendances que le câblage lui a données.
  const { applyTag, emitTagAdded } = Reflect.get(executor, 'deps') as WorkflowExecutorDeps;
  const publiees = () => file
    .filter((j) => j.name === AUTOMATION_EVENT_QUEUE)
    .map((j) => (j.data as { event: { kind: string; tag: string } }).event)
    .map((e) => `${e.kind}:${e.tag}`);
  const declarations = () => requetes.filter((q) => /insert into tags/.test(q)).length;
  return { applyTag, emitTagAdded, file, publiees, declarations };
}

describe('la publication des étiquettes, sur la VRAIE pose du câblage', () => {
  for (const type of TYPES_GENERIQUES) {
    const { publie } = ATTENDU[type];
    it(`${type} : l’étiquette est posée et déclarée, et ${publie ? 'publie « tag ajouté » par la file' : 'RIEN n’entre dans la file'}`, async () => {
      const p = poseDuCablage();
      const m = banc('app_workflow', { applyTag: p.applyTag, emitTagAdded: p.emitTagAdded });
      expect(await lancerLeType(m, type, { workflowId: 'wf-modele' })).toBe(true);
      expect(p.declarations(), 'la déclaration ne dépend pas du lancement').toBe(1);
      expect(p.publiees()).toEqual(publie ? ['tag_added:vip'] : []);
      expect(p.file, 'rien d’autre n’est enfilé').toHaveLength(publie ? 1 : 0);
    });
  }
});

describe('le graphe joué : seul le lien de test joue le brouillon, et lui seul le fige', () => {
  /**
   * Remplace les cas qui lisaient `figerLeGraphe: true` et `grapheEditable(wf)` dans le câblage du lien de test,
   * et le compte « une seule occurrence de `figerLeGraphe` dans le worker » : un contact réel ne tombe jamais dans
   * un brouillon, et une campagne ne recopie pas son graphe par destinataire.
   */
  for (const type of TYPES_GENERIQUES) {
    const { graphe } = ATTENDU[type];
    it(`${type} : graphe ${graphe}`, async () => {
      const m = banc();
      expect(await lancerLeType(m, type, { workflowId: 'wf-modele' })).toBe(true);
      const fourni = graphe === 'fourni' || graphe === 'fourni_fige';
      const version = graphe === 'brouillon_fige' ? 'brouillon' : fourni ? 'fourni' : 'publie';
      expect(m.envois).toEqual([`tpl:${version}`]);
      const fige = graphe === 'brouillon_fige' ? modele('brouillon') : graphe === 'fourni_fige' ? modele('fourni') : null;
      expect(m.crees.map((c) => c.fige)).toEqual([fige]);
      // Le graphe fourni ne demande aucune lecture : le bloc vient d'être relu par l'appelant, sur le publié ; celui du
      // répondeur vient d'être construit depuis le réglage, sa ligne de scénario n'en porte aucun. Un saut joue le
      // publié que `resoudreBloc` vient de lire avec le bloc visé : l'entrée de lancement ne relit rien. L'envoi d'un bloc par
      // l'agent de Meta relit la ligne pour son RAYON seulement (menu « Scénario », lot 2) : le graphe joué reste le fourni.
      const relue = type === 'agent_meta_bloc' || !(fourni || estUnSaut(type));
      // L'action d'un workflow lance le jumeau HubSpot du scénario (lot 6b, décision 41).
      const lu = type === 'workflow_hubspot' ? 'wf-modele-hubspot' : 'wf-modele';
      expect(m.lectures).toEqual(relue ? [`${ESPACE}/${lu}`] : []);
    });
  }
});

describe('🔴 relecture de la 7g-8 : le lien d’essai ne fait partir que ce que la version publiée fait déjà', () => {
  it('un appel publié à l’identique joue ; un e-mail changé et un appel neuf sont nommés au journal, jamais joués', async () => {
    const appels: string[] = [];
    const emails: unknown[] = [];
    const journal: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...l: unknown[]) => { journal.push(l.map(String).join(' ')); });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const m = banc('app_workflow', {
      appelHttp: async (_t, _w, requestId) => { appels.push(requestId); return { ok: true, valeur: '' }; },
      sendEmail: async (_t, _w, a) => { emails.push(a); },
    });
    expect(await m.lancements.lancer({ type: 'lien_de_test', tenantId: ESPACE, workflowId: 'wf-tiers', waId: WA, blocDuJeton: null })).toBe(true);
    expect(appels).toEqual([APPEL_PUBLIE.requestId]);
    expect(emails).toEqual([]);
    expect(m.envois).toEqual(['tpl:fin']);
    // Le graphe figé du parcours est celui qui a joué : le bloc publié intact, les deux autres vidés et marqués.
    const fige = m.crees[0]!.fige!;
    expect(fige.nodes.find((x) => x.id === 'h')!.data).toEqual(APPEL_PUBLIE);
    expect(fige.nodes.find((x) => x.id === 'm')!.data).toMatchObject({ emailAccountId: '', templateId: '', nonJoueEnEssai: expect.any(String) });
    expect(fige.nodes.find((x) => x.id === 'h2')!.data).toMatchObject({ requestId: '', nonJoueEnEssai: expect.any(String) });
    expect(journal.filter((l) => l.includes('lien d’essai'))).toEqual([
      expect.stringContaining('wf-tiers: lien d’essai, 2 bloc(s) e-mail ou appel API'),
    ]);
    expect(journal.find((l) => l.includes('lien d’essai'))).toContain('(m, h2)');
  });

  it('un contact réel joue le publié, e-mail compris : la règle ne vaut que pour l’essai', async () => {
    const emails: unknown[] = [];
    const m = banc('app_workflow', {
      appelHttp: async () => ({ ok: true, valeur: '' }),
      sendEmail: async (_t, _w, a) => { emails.push(a); },
    });
    expect(await m.lancements.lancer({ type: 'inbox', tenantId: ESPACE, workflowId: 'wf-tiers', waId: WA, fenetreOuverte: true })).toBe(true);
    expect(emails).toHaveLength(1);
  });
});

describe('la garde de fenêtre de 24 h', () => {
  /** Les départs que chaque type peut prendre : une variante qu'un type n'offre pas n'est pas jouée. */
  const VARIANTES: Record<TypeDeLancement, Variante[]> = {
    inbox: [{ workflowId: 'wf-session', fenetreOuverte: false }, { workflowId: 'wf-session', fenetreOuverte: true }],
    agent_meta_scenario: [{ workflowId: 'wf-session', fenetreOuverte: false }, { workflowId: 'wf-session', fenetreOuverte: true }],
    agent_ia_scenario: [{ workflowId: 'wf-session', fenetreOuverte: false }, { workflowId: 'wf-session', fenetreOuverte: true }],
    agent_meta_bloc: [{ workflowId: 'wf-session', auBloc: true }],
    automatisme_ordinaire: [
      { workflowId: 'wf-session', fenetreOuverte: false }, { workflowId: 'wf-session', fenetreOuverte: true },
      { workflowId: 'wf-session', fenetreOuverte: false, auBloc: true },
    ],
    automatisme_chaine: [
      { workflowId: 'wf-session', fenetreOuverte: false }, { workflowId: 'wf-session', fenetreOuverte: true },
      { workflowId: 'wf-session', fenetreOuverte: false, auBloc: true },
    ],
    automatisme_publicite_ou_widget: [
      { workflowId: 'wf-session', fenetreOuverte: false }, { workflowId: 'wf-session', fenetreOuverte: true },
      { workflowId: 'wf-session', fenetreOuverte: false, auBloc: true },
    ],
    lien_de_test: [{ workflowId: 'wf-session' }, { workflowId: 'wf-session', auBloc: true }],
    campagne_scenario: [{ workflowId: 'wf-session' }],
    workflow_hubspot: [{ workflowId: 'wf-session' }],
    campagne_bloc: [{ workflowId: 'wf-session', auBloc: true }],
    repondeur: [{ workflowId: 'wf-session', fenetreOuverte: true }],
    repondeur_scenario: [{ workflowId: 'wf-session', fenetreOuverte: true }],
    // RC5 : la preuve voyage avec le saut, au bloc visé (le départ `saut`, distinct de `bloc`, qui n'en porte aucune).
    aller_a: [{ workflowId: 'wf-session', auSaut: true, fenetreOuverte: false }, { workflowId: 'wf-session', auSaut: true, fenetreOuverte: true }],
    aller_a_masse: [{ workflowId: 'wf-session', auSaut: true, fenetreOuverte: false }, { workflowId: 'wf-session', auSaut: true, fenetreOuverte: true }],
    // Nés sur un bloc déjà envoyé (départ deja_envoye) : leur garde de fenêtre se joue dans tests/workflow-parcours-evenement.test.ts.
    evenement_shopify: [],
    evenement_hubspot: [],
    evenement_woocommerce: [],
    bouton_apres_parcours: [{ workflowId: 'wf-session', auBloc: true }],
    // La preuve voyage avec la demande, comme pour un saut : son départ est le même.
    suite_du_site: [{ workflowId: 'wf-session', auSaut: true, fenetreOuverte: true }],
  };
  /** La règle du plan, écrite à part de `fenetreLevee` : la comparer à elle-même ne prouverait rien. */
  const levee = (regle: Fenetre, v: Variante): boolean =>
    regle === 'levee' || (regle === 'bloc_ou_preuve' && v.auBloc === true) || ((regle === 'selon_preuve' || regle === 'bloc_ou_preuve') && v.auBloc !== true && v.fenetreOuverte === true);

  for (const type of TYPES_GENERIQUES) {
    for (const v of VARIANTES[type]) {
      const ouverte = levee(ATTENDU[type].fenetre, v);
      const libelle = `${v.auBloc === true ? 'au bloc' : v.auSaut === true ? 'au bloc visé par un saut' : 'à l’entrée'}${v.fenetreOuverte === undefined ? '' : v.fenetreOuverte ? ', fenêtre prouvée' : ', sans preuve'}`;
      it(`${type} (${libelle}) : un message de session en ouverture ${ouverte ? 'part' : 'est refusé'}`, async () => {
        silence();
        const m = banc();
        const issue = await lancerLeType(m, type, v);
        if (ouverte) {
          expect(issue).toBe(true);
          expect(m.envois).toEqual(['qm:Bonjour']);
        } else {
          expect(issue).toContain('impossible hors de la fenêtre de 24 h');
          expect(m.envois).toEqual([]);
        }
      });
    }
  }
});

describe('ce que l’entrée lit, et ce qu’elle transmet', () => {
  it('🔴 la fiche : cherchée par le numéro, sauf pour la campagne et le workflow HubSpot (qui la connaissent), l’envoi de bloc et le saut (qui la fournissent)', async () => {
    for (const type of TYPES_GENERIQUES) {
      const m = banc();
      await lancerLeType(m, type, { workflowId: 'wf-modele' });
      const attendue = type === 'campagne_scenario' || type === 'workflow_hubspot' || type === 'campagne_bloc' ? 'c-campagne' : type === 'agent_meta_bloc' ? 'c-appelant' : estUnSaut(type) ? 'c-saut' : 'c-fiche';
      expect(m.crees.map((c) => c.contactId), type).toEqual([attendue]);
      expect(m.recherches, type).toEqual(attendue === 'c-fiche' ? [`${ESPACE}/${WA}`] : []);
    }
  });

  it('un scénario inconnu rend `null`, avant toute recherche et tout envoi (l’appelant le traduit comme avant)', async () => {
    for (const type of TYPES_DE_LANCEMENT) {
      // L'envoi de bloc, le répondeur, la suite du site et le saut reçoivent leur graphe : ils ne lisent aucun scénario.
      if (type === 'agent_meta_bloc' || type === 'repondeur' || type === 'suite_du_site' || estUnSaut(type)) continue;
      const m = banc();
      expect(await m.lancements.lancer(demandeDe(type, { workflowId: 'wf-supprime' })), type).toBeNull();
      expect(m.recherches, type).toEqual([]);
      expect(m.envois, type).toEqual([]);
    }
  });

  it('🔴 un scénario d’un AUTRE RAYON rend `null` comme un inconnu, avant toute recherche et tout envoi ; seul le lien de test le démarre', async () => {
    // Spec du menu « Scénario », décision 1 : un scénario Shopify ou HubSpot ne se lance que par son automation. Le lien
    // de test le teste depuis son builder.
    for (const type of TYPES_GENERIQUES) {
      if (type === 'agent_meta_bloc' || type === 'repondeur' || type === 'suite_du_site' || estUnSaut(type)) continue;
      const m = banc();
      const issue = await m.lancements.lancer(demandeDe(type, { workflowId: 'wf-shopify' }));
      if (rayonAdmis(type, 'shopify')) {
        expect(issue, type).not.toBeNull();
        expect(m.crees, type).toHaveLength(1);
      } else {
        expect(issue, type).toBeNull();
        expect(m.recherches, type).toEqual([]);
        expect(m.envois, type).toEqual([]);
      }
    }
  });

  it('🔴 les rayons de chaque type : le Builder seul, le lien de test tous, « sans objet » pour qui ne lit aucune ligne, HubSpot pour l’action d’un workflow (lot 6b, décision 41)', () => {
    const sansObjet = new Set(['repondeur', 'suite_du_site', 'aller_a', 'aller_a_masse']);
    for (const type of TYPES_DE_LANCEMENT) {
      const r = POLITIQUE_DE_LANCEMENT[type].rayons;
      if (sansObjet.has(type)) expect(r, type).toBe('sans_objet');
      else {
        // L'Inbox aussi : un opérateur relance UN contact par un scénario Shopify ou HubSpot (Julien, 2026-11-26). Et la
        // campagne, le même jour : sans commande derrière elle (les variables du parcours y sont refusées à la création).
        // L'ancien bouton d'un modèle rejoue le scénario qui l'a envoyé, quel que soit son rayon (2026-12-18).
        const attendus = type === 'lien_de_test' || type === 'inbox' || type === 'campagne_scenario' || type === 'bouton_apres_parcours' ? [...RAYONS].sort()
          : type === 'evenement_shopify' ? ['shopify'] : type === 'evenement_hubspot' || type === 'workflow_hubspot' ? ['hubspot']
            : type === 'evenement_woocommerce' ? ['woocommerce'] : ['general'];
        expect([...r].sort(), type).toEqual(attendus);
      }
    }
    // Un type « sans objet » consulté quand même refuse (échouer fermé).
    expect(rayonAdmis('repondeur', 'general')).toBe(false);
  });

  it('🔴 l’envoi d’un bloc par l’agent de Meta relit la ligne : un bloc d’un scénario Shopify ne part pas', async () => {
    const m = banc();
    const issue = await m.lancements.lancer(demandeDe('agent_meta_bloc', { workflowId: 'wf-shopify' }));
    expect(issue).toBe(REFUS_SCENARIO_INCONNU);
    expect(m.envois).toEqual([]);
    expect(m.crees).toEqual([]);
    // Et un bloc du Builder part comme avant.
    expect(await banc().lancements.lancer(demandeDe('agent_meta_bloc', { workflowId: 'wf-modele' }))).not.toBe(REFUS_SCENARIO_INCONNU);
  });

  it('la campagne transmet les variables du premier modèle, déjà résolues', async () => {
    const m = banc();
    const issue = await m.lancements.lancer({ type: 'campagne_scenario', tenantId: ESPACE, workflowId: 'wf-modele', waId: WA, contactId: 'c1', firstTemplateParams: ['Julie'], ouvertureFigee: null });
    expect(issue).toBe(true);
    expect(m.envois).toEqual(['tpl:publie:Julie']);
  });

  /**
   * 🔴 LA CAMPAGNE DE SCÉNARIO FIGÉE SUR SON OUVERTURE (B10, livraison 9d, décision de Julien du 2026-12-03). Le départ de
   * chaque contact compare l'ouverture du graphe PUBLIÉ qui va jouer à celle de la création ; différente, rien ne se passe :
   * ni envoi, ni reprise du fil (l'agent de Meta le tient ici, et le garde), ni parcours créé ; la raison remonte au
   * destinataire.
   */
  describe('🔴 la campagne figée sur son ouverture (B10, livraison 9d)', () => {
    const figee = (modele: string, langue = 'fr') => ({ ouverture: 'whatsapp_template' as const, modele, langue });
    const campagne = (o: { workflowId?: string; ouvertureFigee: OuvertureFigee | null; type?: 'campagne_scenario' | 'workflow_hubspot' }) => ({
      type: o.type ?? 'campagne_scenario' as const, tenantId: ESPACE, workflowId: o.workflowId ?? 'wf-modele', waId: WA, contactId: 'c1',
      firstTemplateParams: ['Julie'], ouvertureFigee: o.ouvertureFigee,
    });

    /**
     * 🔴 LEVÉ, PAS RENDU (relecture de la 9d) : rendu en chaîne, le moteur l'écrivait comme tout départ manqué, et une
     * campagne à chaîne de repli faisait partir son étage suivant au contact refusé. Levé, le moteur le marque définitif.
     */
    it('🔴 republié avec un autre modèle d’ouverture : rien ne part, le fil n’est pas repris, aucun parcours ; le refus, levé, nomme les deux', async () => {
      silence();
      const m = banc('mba');
      const refus = await m.lancements.lancer(campagne({ ouvertureFigee: figee('relance') })).then(() => null, (e: unknown) => e);
      expect(refus).toBeInstanceOf(OuvertureChangee);
      expect((refus as Error).message).toBe('le scénario a été republié avec un autre modèle d’ouverture depuis la création de la '
        + 'campagne : la campagne est figée sur le modèle « relance » (fr), et le scénario ouvre maintenant par le modèle « publie » (fr)');
      expect(m.envois).toEqual([]);
      expect(m.crees).toEqual([]);
      expect(m.b.appels).toEqual([]);
      expect(m.b.etat(WA)?.owner).toBe('mba');
    });

    it('🔴 la même ouverture : il part, sur la version publiée, avec les variables de la campagne', async () => {
      silence();
      const m = banc('mba');
      expect(await m.lancements.lancer(campagne({ ouvertureFigee: ouvertureFigee(SCENARIOS['wf-modele']!.graph) }))).toBe(true);
      expect(m.envois).toEqual(['tpl:publie:Julie']);
      expect(m.b.etat(WA)?.owner).toBe('app_workflow');
    });

    it('🔴 une autre langue du même modèle est un autre modèle d’ouverture', async () => {
      const m = banc();
      await expect(m.lancements.lancer(campagne({ ouvertureFigee: figee('publie', 'en') })))
        .rejects.toThrow(/figée sur le modèle « publie » \(en\).*« publie » \(fr\)/);
      expect(m.envois).toEqual([]);
    });

    it('🔴 il n’ouvre plus par un modèle : refusé avant la garde de fenêtre de l’exécuteur, sans reprendre le fil', async () => {
      silence();
      const m = banc('mba');
      await expect(m.lancements.lancer(campagne({ workflowId: 'wf-session', ouvertureFigee: figee('publie') })))
        .rejects.toThrow(/le scénario ouvre maintenant par un message de session/);
      expect(m.b.appels).toEqual([]);
      expect(m.envois).toEqual([]);
    });

    it('🔴 la ligne d’un workflow HubSpot aussi (une cible scénario de l’envoi public)', async () => {
      const m = banc();
      await expect(m.lancements.lancer(campagne({ type: 'workflow_hubspot', workflowId: 'wf-modele-hubspot', ouvertureFigee: figee('relance') })))
        .rejects.toBeInstanceOf(OuvertureChangee);
      expect(m.envois).toEqual([]);
    });
  });

  it('🔴 un mot-clé transmet son message au parcours, à l’entrée comme au bloc de départ (redélivré, il n’est pas une réponse)', async () => {
    for (const auBloc of [false, true]) {
      const recus: Array<string | null | undefined> = [];
      const m = banc('app_workflow', {
        runs: avecGardesDEtatInertes({
          start: async (_t: string, _w: string, _wa: string, _c: string | null, s: { lastMessageId?: string | null }) => { recus.push(s.lastMessageId); return { id: 'r1' }; },
          findWaitingByWaId: async () => null,
          setState: async () => {},
          closeActiveByWaId: async () => [],
        }),
      });
      await m.lancements.lancer({
        type: 'automatisme_ordinaire', tenantId: ESPACE, workflowId: 'wf-modele', waId: WA,
        blocDeDepart: auBloc ? PREMIER_BLOC['wf-modele']! : null, fenetreOuverte: true, messageDeclencheur: 'wamid.K',
      });
      expect(recus, auBloc ? 'au bloc' : 'à l’entrée').toEqual(['wamid.K']);
    }
  });

  it('🔴 le lien de test démarre AU BLOC que le jeton désigne, casse tolérée, et refuse lisiblement un bloc absent', async () => {
    // Remplace les cas qui lisaient `blocDesigne(graphe, nodeId)`, `nodeId === null`, `startFromNode` et
    // `startInWindow` dans le câblage : revenir à un démarrage inconditionnel à l'entrée ferait partir le premier
    // message du scénario quand le testeur a scanné le bouton d'un bloc.
    const m = banc();
    expect(await m.lancements.lancer({ type: 'lien_de_test', tenantId: ESPACE, workflowId: 'wf-modele', waId: WA, blocDuJeton: 'TPL' })).toBe(true);
    // Démarré au modèle : l'étiquette du bloc d'avant n'a pas été posée, et c'est le BROUILLON qui joue.
    expect(m.envois).toEqual(['tpl:brouillon']);
    expect(m.emis).toEqual([]);
    silence();
    const absent = banc();
    expect(await absent.lancements.lancer({ type: 'lien_de_test', tenantId: ESPACE, workflowId: 'wf-modele', waId: WA, blocDuJeton: 'zzz' }))
      .toBe('le bloc de départ n’existe plus dans le scénario');
    expect(absent.envois).toEqual([]);
  });

  it('🔴 la suite du site repose LE BLOC qui attendait, dans la version que le parcours jouait, sans relire le scénario', async () => {
    const nes: unknown[][] = [];
    const m = banc('app_workflow', {
      runs: avecGardesDEtatInertes({
        start: async (...a: unknown[]) => { nes.push(a); return { id: 'r-neuf' }; },
        findWaitingByWaId: async () => null, setState: async () => {}, closeActiveByWaId: async () => [],
      }),
    });
    const evenement = { origine: 'shopify:boutique:orders/paid:9', variables: {}, noeudDepart: 't' };
    const jouee: WorkflowGraph = {
      nodes: [n('t', 'tag', { tag: 'vip' }), n('qm', 'quick_message', { body: 'La version jouée', quickReplies: ['Oui'] })],
      edges: [{ id: 'e1', source: 't', target: 'qm' }],
    };
    expect(await m.lancements.lancer({
      type: 'suite_du_site', tenantId: ESPACE, workflowId: 'wf-supprime-depuis', waId: WA, graphe: jouee, noeudId: 'qm',
      messageDeclencheur: 'wamid.SUITE', exigeAccordMarketing: false, evenement,
    })).toBe(true);
    // Reparti au bloc : l'étiquette d'avant n'est pas posée une seconde fois.
    expect([m.envois, m.emis, m.lectures]).toEqual([['qm:La version jouée'], [], []]);
    expect(nes).toEqual([[ESPACE, 'wf-supprime-depuis', WA, 'c-fiche', expect.objectContaining({ currentNode: 'qm', status: 'waiting', lastMessageId: 'wamid.SUITE' }), jouee, false, false, evenement]]);
  });
});

/**
 * 🔴 LA SESSION D'AGENT DU PARCOURS REMPLACÉ (RC4, `sessionRemplacee`). Tout démarrage clôt le parcours en cours du
 * contact ; c'est la seule ligne de la table où cette clôture est un RETRAIT (l'agent IA a lancé ce scénario par son
 * outil) et pas une panne. Dans les deux cas, la session est close et aucune sortie du bloc agent n'est empruntée : le
 * parcours remplacé est clos, pas avancé, et la main n'est pas rendue à l'agent de Meta entre les deux.
 */
describe('la session d’agent du parcours remplacé', () => {
  for (const type of TYPES_GENERIQUES) {
    const retiree = type === 'agent_ia_scenario';
    it(`${type} : la session du parcours remplacé se clôt ${retiree ? 'en RETRAIT (sortie, scenario_lance)' : 'en panne (erreur)'}`, async () => {
      const clotures: Array<[string, string, string | undefined]> = [];
      const sorties: string[] = [];
      const m = banc('app_workflow', {
        runs: avecGardesDEtatInertes({
          start: async () => ({ id: 'r-neuf' }),
          findWaitingByWaId: async () => null,
          setState: async () => {},
          // Le parcours de l'agent, qui attendait sur son bloc, est remplacé par ce démarrage.
          closeActiveByWaId: async () => ['r-agent'],
        }),
        agentSessions: {
          byRun: async (_t, runId) => (runId === 'r-agent'
            ? { id: 's-agent', tenantId: ESPACE, runId, agentId: 'ag1', nodeId: 'a', waId: WA, tours: 1, appelsOutils: 0, coutMicroEur: 0, status: 'en_cours', ouvertLe: '2026-10-06T08:00:00.000Z' }
            : null),
          clore: async (_t, id, statut, sortie) => { clotures.push([id, statut, sortie]); },
          open: async () => { throw new Error('aucune session à ouvrir ici'); },
          prendreLeTour: async () => null,
          ajouterAuTranscript: async () => {},
          compterAppel: async () => {},
          ajouterCout: async () => {},
        },
        // L'agent de Meta est allumé : une fin de parcours lui rendrait la main, et c'est ce qu'on guette.
        mbaActifPour: async () => true,
        releaseToMba: async (_t: string, w: string) => { sorties.push(`rendu:${w}`); },
      });
      expect(await lancerLeType(m, type, { workflowId: 'wf-modele' })).toBe(true);
      expect(clotures).toEqual([['s-agent', retiree ? 'sortie' : 'erreur', retiree ? 'scenario_lance' : undefined]]);
      // `wf-modele` finit sur son modèle : c'est SA fin qui rend la main à l'agent de Meta, après le démarrage.
      expect(sorties).toEqual([`rendu:${WA}`]);
    });
  }

  it('🔴 agent_ia_scenario : rien n’est rendu à l’agent de Meta entre le parcours remplacé et le scénario lancé', async () => {
    // Le scénario lancé attend une réponse (message à bouton) : il tient le fil, et la clôture du parcours de l'agent ne
    // rend la main à personne. La seule session close est celle de l'agent, en retrait.
    const clotures: Array<[string, string, string | undefined]> = [];
    const sorties: string[] = [];
    const m = banc('app_workflow', {
      runs: avecGardesDEtatInertes({
        start: async () => ({ id: 'r-neuf' }),
        findWaitingByWaId: async () => null,
        setState: async () => {},
        closeActiveByWaId: async () => ['r-agent'],
      }),
      agentSessions: {
        byRun: async (_t, runId) => (runId === 'r-agent'
          ? { id: 's-agent', tenantId: ESPACE, runId, agentId: 'ag1', nodeId: 'a', waId: WA, tours: 1, appelsOutils: 0, coutMicroEur: 0, status: 'en_cours', ouvertLe: '2026-10-06T08:00:00.000Z' }
          : null),
        clore: async (_t, id, statut, sortie) => { clotures.push([id, statut, sortie]); },
        open: async () => { throw new Error('aucune session à ouvrir ici'); },
        prendreLeTour: async () => null,
        ajouterAuTranscript: async () => {},
        compterAppel: async () => {},
        ajouterCout: async () => {},
      },
      mbaActifPour: async () => true,
      releaseToMba: async (_t: string, w: string) => { sorties.push(`rendu:${w}`); },
    });
    expect(await m.lancements.lancer(demandeDe('agent_ia_scenario', { workflowId: 'wf-session', fenetreOuverte: true }))).toBe(true);
    expect(m.envois).toEqual(['qm:Bonjour']);
    expect(clotures).toEqual([['s-agent', 'sortie', 'scenario_lance']]);
    expect(sorties).toEqual([]);
    expect(m.b.etat(WA)?.owner).toBe('app_workflow');
  });
});

/**
 * LE VRAI CÂBLAGE : `buildWorkflowRuntime` construit les lancements sur SON exécuteur, avec ses dépôts. Monté sans
 * base (ses dépôts ne font que retenir le pool), comme dans `tests/controle-du-fil-cablage.test.ts`. Un second
 * exécuteur, ou un autre dépôt de scénarios, ferait diverger l'API et le worker.
 */
describe('buildWorkflowRuntime rend des lancements construits sur son propre exécuteur', () => {
  it('🔴 le démarrage passe par l’exécuteur rendu, avec le scénario et la fiche des dépôts reçus', async () => {
    const inerte = {} as never;
    const lus: string[] = [];
    const { executor, lancements } = buildWorkflowRuntime({
      pool: inerte, queue: { enqueue: async () => {} }, dryRun: true, repo: inerte,
      contactStore: { findIdByWaId: async (t: string, w: string) => { lus.push(`fiche:${t}/${w}`); return 'c-9'; } } as never,
      inboxStore: inerte, settingsStore: inerte,
      workflowStore: { getById: async (id: string, t: string) => { lus.push(`scenario:${t}/${id}`); return SCENARIOS[id] ?? null; } } as never,
      metaCredentials: inerte, metaFactory: inerte, rcsProvider: 'fake', emailTemplates: inerte, emailResolver: inerte,
      numeroDeLEspace: async () => null, runStore: inerte, fil: inerte,
      offres: offresToutOuvert,
      // Le lot 7 : ces bancs ne testent pas l’e-mail aux admins.
      prevenirEquipe: async () => {},
      application: filiereApiSeule,
      magasinObjets: null, connecteurHubspot: null,
    });
    const demarrer = vi.spyOn(executor, 'demarrer').mockResolvedValue(true);
    expect(await lancements.lancer({ type: 'inbox', tenantId: 't9', workflowId: 'wf-modele', waId: WA, fenetreOuverte: true })).toBe(true);
    expect(lus).toEqual(['scenario:t9/wf-modele', `fiche:t9/${WA}`]);
    expect(demarrer).toHaveBeenCalledWith('inbox', 't9', 'wf-modele', modele('publie'), { waId: WA, contactId: 'c-9' }, { depuis: 'entree', fenetreOuverte: true });
  });
});

/**
 * 🔴 LE GEL AU RETOUR EN BASE (lot 6, livraison B2a, décision de Julien du 2026-10-07). Hors de la fonction `scenarios`,
 * seuls les scénarios des automations (filtrées en amont, les 10 plus anciennes) démarrent encore, avec le répondeur
 * agent IA et les sauts d'un parcours en cours ; tout autre démarrage d'un scénario du client est refusé AVANT même de
 * lire le scénario. Écrit ici, pas dérivé de la politique : la comparer à elle-même ne prouverait rien.
 */
const GELE_EN_BASE: Record<Exclude<TypeDeLancement, TypeDuSaut>, boolean> = {
  inbox: true, agent_meta_scenario: true, agent_ia_scenario: true, agent_meta_bloc: true,
  automatisme_ordinaire: false, automatisme_chaine: false, automatisme_publicite_ou_widget: false,
  lien_de_test: true, campagne_scenario: true, campagne_bloc: true, workflow_hubspot: true,
  repondeur: false, repondeur_scenario: true, evenement_shopify: true, evenement_hubspot: true, evenement_woocommerce: true,
  bouton_apres_parcours: true,
  // Il CONTINUE un parcours en cours, comme un saut.
  suite_du_site: false,
};

describe('le gel au retour en Base (lot 6, B2a)', () => {
  for (const type of TYPES_DE_LANCEMENT) {
    if (estUnSaut(type)) {
      it(`${type} en Base : un saut CONTINUE un parcours en cours, il démarre`, async () => {
        silence();
        expect(await lancerLeType(banc('app_workflow', {}, 'base'), type, { workflowId: 'wf-modele', fenetreOuverte: true })).toBe(true);
      });
      continue;
    }
    const gele = GELE_EN_BASE[type];
    it(`${type} en Base : ${gele ? 'refusé avant de lire le scénario, rien ne part' : 'démarre comme avant'}`, async () => {
      silence();
      const m = banc('app_workflow', {}, 'base');
      const r = await lancerLeType(m, type, { workflowId: 'wf-modele', fenetreOuverte: true });
      if (gele) {
        expect(r).toBe(REFUS_SCENARIOS_HORS_OFFRE);
        expect([m.lectures, m.crees, m.envois]).toEqual([[], [], []]);
      } else {
        expect(r).toBe(true);
      }
    });
  }

  it('la même table que la politique : chaque type a sa ligne', () => {
    const geles = TYPES_DE_LANCEMENT.filter((t) => POLITIQUE_DE_LANCEMENT[t].horsOffre === 'gele');
    expect(geles.sort()).toEqual(Object.entries(GELE_EN_BASE).filter(([, g]) => g).map(([t]) => t).sort());
  });

  it('en Pro, un type gelé en Base démarre comme avant', async () => {
    silence();
    expect(await lancerLeType(banc('app_workflow', {}, 'pro'), 'inbox', { workflowId: 'wf-modele', fenetreOuverte: true })).toBe(true);
  });
});

/**
 * 🔴 LA GARDE MARKETING (décision A du cadrage mm-hubspot du 2026-11-02, lot 3b). Un parcours né d'une automation n'envoie
 * un modèle Marketing (ou de catégorie illisible) qu'à une fiche `opted_in` ; une campagne à scénario aussi, SAUF son
 * modèle d'ouverture, que la catégorie de la campagne a trié à la construction (décision de Julien du 2026-11-05 : la
 * règle la moins stricte, l'audience ne bouge pas). Les autres lancements restent comme avant (API filtrée en amont,
 * workflow HubSpot qui a écrit l'accord, gestes unitaires). Écrit ici, pas dérivé de la politique : la comparer à
 * elle-même ne prouverait rien. Un saut n'a pas de règle à lui, il HÉRITE.
 */
const MARKETING_ATTENDU: Record<TypeDeLancement, PolitiqueDeLancement['marketing']> = {
  inbox: 'libre', agent_meta_scenario: 'libre', agent_ia_scenario: 'libre', agent_meta_bloc: 'libre',
  automatisme_ordinaire: 'accord_fiche', automatisme_chaine: 'accord_fiche', automatisme_publicite_ou_widget: 'accord_fiche',
  lien_de_test: 'libre', campagne_scenario: 'accord_fiche_sauf_ouverture', campagne_bloc: 'libre', workflow_hubspot: 'libre',
  repondeur: 'libre', repondeur_scenario: 'libre', aller_a: 'libre', aller_a_masse: 'libre', evenement_shopify: 'accord_fiche',
  evenement_hubspot: 'accord_fiche', evenement_woocommerce: 'accord_fiche',
  // Le parcours d'origine n'est pas relu : la règle la plus stricte (plan du 2026-12-18).
  bouton_apres_parcours: 'accord_fiche',
  // Comme un saut, la garde du parcours repris ; mais le bloc que le visiteur avait sous les yeux repart, quel qu'il soit.
  suite_du_site: 'heritee_sauf_ouverture',
};

/** La catégorie que Meta rend pour le modèle du scénario : c'est elle que la garde lit, sur le cache de l'envoi. */
const categorie = (c: string | null): Partial<WorkflowExecutorDeps> => ({ categorieDuModele: async () => c });

describe('la garde marketing, type par type (décision A)', () => {
  it('la même table que la politique : chaque type a sa ligne', () => {
    for (const type of TYPES_DE_LANCEMENT) expect(POLITIQUE_DE_LANCEMENT[type].marketing, type).toBe(MARKETING_ATTENDU[type]);
  });

  for (const type of TYPES_GENERIQUES) {
    // Le scénario du banc ouvre sur son seul modèle : une campagne à scénario l'exempte (c'est son ouverture), mais fige la
    // règle pour la suite du parcours.
    const refuseALOuverture = MARKETING_ATTENDU[type] === 'accord_fiche';
    const exige = MARKETING_ATTENDU[type].startsWith('accord_fiche');
    it(`${type} : un modèle Marketing d’ouverture à une fiche SANS accord ${refuseALOuverture ? 'ne part pas, et rien n’est créé' : 'part comme avant'}`, async () => {
      silence();
      const m = banc('app_workflow', { aAccordMarketing: jamaisDAccord, ...categorie('marketing') });
      const issue = await lancerLeType(m, type, { workflowId: 'wf-modele', fenetreOuverte: true });
      if (refuseALOuverture) {
        expect(issue).toBe(MOTIF_SANS_ACCORD_MARKETING);
        expect(m.envois).toEqual([]);
        expect(m.crees, 'au démarrage, rien n’est créé : le runner journalise et efface le tir').toEqual([]);
      } else {
        expect(issue).toBe(true);
        expect(m.envois).toHaveLength(1);
      }
    });

    it(`${type} : la règle se FIGE dans le parcours créé (${exige ? 'exigée' : 'libre'})`, async () => {
      silence();
      const m = banc('app_workflow', { aAccordMarketing: toujoursDAccord, ...categorie('marketing') });
      expect(await lancerLeType(m, type, { workflowId: 'wf-modele', fenetreOuverte: true })).toBe(true);
      expect(m.envois, 'avec l’accord, le Marketing part').toHaveLength(1);
      expect(m.crees.map((c) => c.exige)).toEqual([exige]);
    });
  }

  for (const type of TYPES_GENERIQUES) {
    // Relecture de 2a, point 4 : rien ne lisait ce paramètre. Remplacé par `false`, ou retiré de l'insert (le défaut de la
    // colonne le remplit), toute la suite restait verte, et la relance « Pas de réponse » d'une campagne émettait.
    const masse = !POLITIQUE_DE_LANCEMENT[type].publieLesEtiquettes;
    it(`🔴 ${type} : le parcours créé est ${masse ? 'NÉ EN MASSE' : 'unitaire'} (le drapeau suit publieLesEtiquettes)`, async () => {
      silence();
      const m = banc('app_workflow', { aAccordMarketing: toujoursDAccord, ...categorie('marketing') });
      expect(await lancerLeType(m, type, { workflowId: 'wf-modele', fenetreOuverte: true })).toBe(true);
      expect(m.crees.map((c) => c.masse)).toEqual([masse]);
    });
  }

  it('🔴 suite_du_site : le modèle que le visiteur avait sous les yeux repart, même Marketing et sans accord ; la garde vaut pour la suite, et le STOP prime', async () => {
    silence();
    const v = { workflowId: 'wf-modele', fenetreOuverte: true, sautDepuisUneAutomation: true };
    const m = banc('app_workflow', { aAccordMarketing: jamaisDAccord, ...categorie('marketing') });
    expect(await lancerLeType(m, 'suite_du_site', v)).toBe(true);
    expect([m.envois.length, m.crees.map((c) => c.exige)]).toEqual([1, [true]]);
    const stop = banc('app_workflow', { estDesabonne: toujoursDesabonne, ...categorie('marketing') });
    expect(await lancerLeType(stop, 'suite_du_site', v)).toBe(MOTIF_DESABONNE);
    expect(stop.envois).toEqual([]);
  });

  for (const type of ['aller_a', 'aller_a_masse'] as const) {
    it(`🔴 ${type} : un parcours venu d’une automation HÉRITE la garde (refusé sans accord, figée dans le parcours d’arrivée)`, async () => {
      silence();
      const refuse = banc('app_workflow', { aAccordMarketing: jamaisDAccord, ...categorie('marketing') });
      expect(await lancerLeType(refuse, type, { workflowId: 'wf-modele', fenetreOuverte: true, sautDepuisUneAutomation: true }))
        .toBe(MOTIF_SANS_ACCORD_MARKETING);
      expect(refuse.envois).toEqual([]);
      const parti = banc('app_workflow', { aAccordMarketing: toujoursDAccord, ...categorie('marketing') });
      expect(await lancerLeType(parti, type, { workflowId: 'wf-modele', fenetreOuverte: true, sautDepuisUneAutomation: true })).toBe(true);
      expect(parti.crees.map((c) => c.exige)).toEqual([true]);
    });
  }

  it('🔴 un modèle Service (utility) part sans accord, même d’une automation', async () => {
    const accordLu: string[] = [];
    const m = banc('app_workflow', { aAccordMarketing: async (_t, w) => { accordLu.push(w); return false; }, ...categorie('utility') });
    expect(await lancerLeType(m, 'automatisme_ordinaire', { workflowId: 'wf-modele', fenetreOuverte: true })).toBe(true);
    expect(m.envois).toEqual(['tpl:publie']);
    expect(accordLu, 'un Service ne lit même pas l’accord').toEqual([]);
  });

  it('🔴 une catégorie illisible se lit Marketing (fail-closed), sans accord : refusée, avec sa propre raison', async () => {
    silence();
    const m = banc('app_workflow', { aAccordMarketing: jamaisDAccord, ...categorie(null) });
    expect(await lancerLeType(m, 'automatisme_ordinaire', { workflowId: 'wf-modele', fenetreOuverte: true })).toBe(refusDeModeleIllisible('publie'));
    expect(m.envois).toEqual([]);
  });

  it('🔴 le STOP prime toujours : une fiche désabonnée est écartée par le STOP, avec ou sans accord, Service compris', async () => {
    silence();
    for (const accord of [toujoursDAccord, jamaisDAccord]) {
      for (const c of ['marketing', 'utility']) {
        const m = banc('app_workflow', { estDesabonne: toujoursDesabonne, aAccordMarketing: accord, ...categorie(c) });
        expect(await lancerLeType(m, 'automatisme_ordinaire', { workflowId: 'wf-modele', fenetreOuverte: true }), c).toBe(MOTIF_DESABONNE);
        expect(m.envois).toEqual([]);
      }
    }
  });
});

/**
 * LOT 5 (jaune de 4a) : LA COLONNE « DEVANT UN PARCOURS D'ÉVÉNEMENT », TYPE PAR TYPE (décision 28). Elle décide si un
 * démarrage remplace le parcours d'événement d'un contact, lui cède la place, ou coexiste avec lui ; aucun test ne la tenait
 * ligne par ligne (sept mutations d'une ligne passaient). Changer un type de colonne doit être un choix écrit ici.
 */
const DEVANT_UN_EVENEMENT_ATTENDU: Record<TypeDeLancement, PolitiqueDeLancement['devantUnEvenement']> = {
  inbox: 'remplace', lien_de_test: 'remplace', campagne_scenario: 'remplace', campagne_bloc: 'remplace', workflow_hubspot: 'remplace',
  automatisme_chaine: 'remplace', automatisme_publicite_ou_widget: 'remplace',
  automatisme_ordinaire: 'cede', evenement_shopify: 'cede', evenement_hubspot: 'cede', evenement_woocommerce: 'cede',
  repondeur: 'coexiste', repondeur_scenario: 'coexiste', agent_meta_scenario: 'coexiste', agent_meta_bloc: 'coexiste',
  agent_ia_scenario: 'coexiste', aller_a: 'coexiste', aller_a_masse: 'coexiste',
  // Appelé seulement sans aucun parcours en cours : un parcours d'événement né entre-temps garde sa place (2026-12-18).
  bouton_apres_parcours: 'cede',
  // Le parcours d'événement qui dort sur ce numéro (une commande) n'a rien à voir avec le site : il garde sa place.
  suite_du_site: 'coexiste',
};

describe('devant un parcours d’événement : la colonne, type par type (décision 28)', () => {
  it('🔴 chaque type a sa ligne, et la table de la politique est celle-ci', () => {
    for (const type of TYPES_DE_LANCEMENT) expect(POLITIQUE_DE_LANCEMENT[type].devantUnEvenement, type).toBe(DEVANT_UN_EVENEMENT_ATTENDU[type]);
  });
});

/**
 * LOT 6 : LES TYPES D'ÉVÉNEMENT, EXÉCUTÉS SUR LEUR PROPRE DÉPART. Ils naissent sur le premier bloc que le moteur de campagne
 * a DÉJÀ envoyé (départ `deja_envoye`), donc hors des boucles génériques : leurs colonnes « rayon », « publie » et le drapeau
 * de masse (décision 24) se jouent ici. Un parcours Shopify (décision 30) comme un parcours HubSpot (décision 36) est un envoi
 * à UN client : il publie ses étiquettes et naît unitaire, même quand une étape change sur beaucoup de deals d'un coup.
 */
describe('les types d’événement, nés sur le premier bloc déjà envoyé (lots 4 à 6)', () => {
  const RAYON_DU_TYPE: Record<TypeDeLancementEvenement, 'shopify' | 'hubspot' | 'woocommerce'> = {
    evenement_shopify: 'shopify', evenement_hubspot: 'hubspot', evenement_woocommerce: 'woocommerce',
  };

  it('chaque type d’événement a son rayon ici (un type ajouté sans ligne ferait tomber ce cas)', () => {
    expect([...TYPES_D_EVENEMENT].sort()).toEqual(Object.keys(RAYON_DU_TYPE).sort());
  });

  for (const type of TYPES_D_EVENEMENT) {
    const rayon = RAYON_DU_TYPE[type];
    const autre = rayon === 'shopify' ? 'hubspot' : 'shopify';

    it(`🔴 ${type} : il naît sur le premier bloc d’un scénario ${rayon}, sans le renvoyer, et UNITAIRE (né_en_masse faux)`, async () => {
      silence();
      const m = banc();
      expect(await m.lancements.lancer(demandeDe(type, { workflowId: `evt-${rayon}` }))).toBe(true);
      expect(m.envois, 'le premier template est déjà parti par le moteur de campagne').toEqual([]);
      expect(m.crees.map((c) => c.masse)).toEqual([false]);
    });

    it(`🔴 ${type} : un scénario ${autre}, ou du Builder, lui est inconnu (null) ; rien n’est créé ni envoyé`, async () => {
      silence();
      for (const workflowId of [`evt-${autre}`, 'wf-modele']) {
        const m = banc();
        expect(await m.lancements.lancer(demandeDe(type, { workflowId })), workflowId).toBeNull();
        expect([m.crees, m.envois], workflowId).toEqual([[], []]);
      }
    });

    it(`🔴 ${type} : l’étiquette de la suite publie « tag ajouté » (un client, ici et maintenant)`, async () => {
      silence();
      const m = banc();
      expect(await m.lancements.lancer(demandeDe(type, { workflowId: `evt-${rayon}-sans-retenue` }))).toBe(true);
      expect(m.emis).toEqual(['vip']);
    });
  }
});
