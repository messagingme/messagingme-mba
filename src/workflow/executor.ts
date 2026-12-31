import { randomUUID } from 'node:crypto';
import { walk, entryNode, nextNode, nextNodeByHandle, nextNodeSansHandle, aSortieNonLivre, etapeOffreUnChoix, actionOf, waitMode, problemeLienBouton, lienPourLeContact, pauseEnSecondes, questionRows, valeurPourCible, delaiSansReponseMs } from './engine';
import type { WalkOptions, WalkStep } from './engine';
import type { WorkflowAction, WalkRest, WorkflowButton, SendEmailAction, QuestionRow, LienBouton, LienAEnvoyer, ActionSheets } from './engine';
import type { WorkflowGraph, WorkflowNode, WorkflowNodeType } from './graph';
import { CHAMP_MAINTENANT } from '../../web/lib/partage/fonction-js';
import { renderText } from '../crm/render';
import type { ParamSource } from '../crm/template';
import { besoinsDesClauses, clausesDuBloc, type BesoinsContexte, type EvalContext } from './conditions';
import type { RunState, WorkflowRunRow, RunChannel, RunStatus } from './run-store.pg';
import { evenementValide, PLAFOND_ATTENTE_EVENEMENT_MS, variablesDuTexte, type EvenementDuParcours } from './evenement';
import type { RcsSender } from '../rcs/sender';
import type { RcsOutbound, RcsSuggestion } from '../rcs/types';
import { rcsSuggestionSchema, apercuRcsSortant } from '../rcs/schema';
import { aDesVariables, appliquerVariables } from '../rcs/variables';
import { aDesLiensTracables } from '../links/rcs-liens';
import type { AgentSessionStatus, AgentSessionStore } from '../agent/session-store';

import { BAIL_AVANCE_S, renouvelerLeBail, type GardeDuTour } from './bail-avance';
import { REVEIL_COURT_MAX_MS, type ReveilCourt } from './reveil-court';
import { SORTIE_HUMAIN, SORTIE_SANS_SOURCE, SORTIE_TIMEOUT } from '../../web/lib/partage/sorties-agent';
import { SORTIE_FORMULAIRE_REMPLI } from '../../web/lib/partage/sorties-formulaire';
import { SORTIE_NON_LIVRE } from '../../web/lib/partage/sortie-non-livre';
import { handleClicLien } from '../../web/lib/partage/sortie-clic-lien';
import type { AgentTurnJob } from '../agent/turn-job';
import { MOTIF_DESABONNE, MOTIF_SANS_ACCORD_MARKETING, estUnRefusDAccordMarketing, refusDeModeleIllisible } from '../campaign/guardrails';
import { CreditWhatsappRefus, CreditWhatsappRefusApresEffets } from '../credit-whatsapp/refus';
import { messageDe, texteDe } from '../lib/erreur';
import {
  MOTIF_SCENARIO_LANCE, POLITIQUE_DE_LANCEMENT, REFUS_DEJA_NE, REFUS_EVENEMENT_EN_COURS, REFUS_EVENEMENT_INVALIDE, accordMarketingExige, fenetreLevee, grapheAFiger, ouvertureExemptee,
  type DepartDuParcours, type PolitiqueDeLancement, type TypeDeLancement,
} from './lancements';
import { MAX_SAUTS_SANS_PAUSE, nomDuBloc } from './aller-a';
import { genreParAdresse } from '../medias/fichier';
import { classerPiece, mentionDePiece, reglagesQuestion } from './question-piece';
import type { PgPiecesQuestion } from './pieces-question.pg';
import { SORTIE_FICHIER, type GenrePiece } from '../../web/lib/partage/question-piece';
import { MESURE_STOP } from '../../web/lib/partage/mesure-stop';
import { estUnStop } from '../crm/consentement';
import { sousActions } from '../../web/lib/partage/actions-bloc';
import { extraireDuJson } from '../../web/lib/partage/extraire-json';
import type { UserFieldType } from '../crm/types';
import { canalDuFil, estAdresseDeVisiteur } from '../crm/identity';

/**
 * Résultat d'un démarrage : `true` = parti, une chaîne = pas parti, avec la raison exacte (pour que la
 * campagne affiche la cause qui s'applique, pas toutes les causes possibles).
 */
export type StartOutcome = true | string;

/** Le bloc de scénario qui a envoyé un message, tel que les mesures des blocs le retrouvent (`blocDuMessage`). */
type BlocDuMessage = { workflowId: string; nodeId: string };

/** Ce texte porte-t-il une variable `{{champ}}` de la fiche ? Grammaire de `renderText`. Sans `g` : `test` sans état. */
const VARIABLE_DU_CORPS = /\{\{\s*[\w.-]+\s*\}\}/;

/**
 * Ce que rend une dep d'envoi : `void` (parti), une chaîne portant la raison d'un non-envoi, ou
 * `{ messageId }`. La raison d'un refus décidé dans le worker (visuel de carousel non re-téléversé, variable
 * introuvable, template illisible) remonte ainsi jusqu'au destinataire, au lieu d'un « envoyé » à l'écran.
 */
export type SendRefusal = void | string | { messageId: string };

/**
 * L'identifiant Meta d'un envoi réussi, quand la dépendance le remonte. `void` reste un succès et une chaîne
 * non vide un refus ; `{ messageId }` permet de rattacher plus tard un accusé de livraison ou de lecture au
 * bloc qui a envoyé (les statuts Meta ne parlent que d'un identifiant de message).
 */
export function messageIdDe(issue: SendRefusal): string | undefined {
  return typeof issue === 'object' && issue !== null && typeof issue.messageId === 'string' ? issue.messageId : undefined;
}

/**
 * Les actions qui font partir un message, et elles seules.
 *
 * 🔴 Cette liste est la définition de « envoyer » pour la garde d'opt-out : en oublier une laisserait partir
 * ce canal vers un contact qui a dit STOP, sans erreur. Un test la compare aux `kind` que le dispatch
 * d'`apply` traite comme des envois. Le RCS y est couvert par `sendQuickMessage`, que le canal du parcours
 * fait partir en RCS (cf. `envoyerQuickEnRcs`).
 */
/**
 * La chaîne jouée a-t-elle rangé le dernier message du contact dans un champ (« écrire le champ = dernier message ») ?
 * Alors il ne part pas au répondeur, qui le commenterait hors contexte. Un bloc Action en compte une par action
 * (`sousActions`) : la deuxième peut être celle qui recueille la saisie.
 */
function aRecueilliLaSaisie(graph: WorkflowGraph, actions: ReadonlyArray<{ nodeId: string }>): boolean {
  return actions.some(({ nodeId }) => {
    const n = graph.nodes.find((x) => x.id === nodeId);
    if (!n) return false;
    return n.type === 'action'
      ? sousActions(n.data).some((sa) => sa.actionKind === 'set_field' && sa.valueKind === 'derniere_saisie')
      : n.data.valueKind === 'derniere_saisie';
  });
}

export const EST_UN_ENVOI: ReadonlySet<string> = new Set([
  'sendTemplate', 'sendQuickMessage', 'sendQuestion', 'sendFlow', 'sendEmail',
]);

/** Les envois qui partent toujours par WhatsApp, quel que soit le canal du parcours (cf. `apply`). */
const TOUJOURS_WHATSAPP: ReadonlySet<string> = new Set(['sendTemplate', 'sendFlow', 'sendQuestion']);

/**
 * Ce parcours fera-t-il partir un message par WhatsApp ? `runFrom` le demande avant tout effet, pour refuser
 * un numéro délié avant l'e-mail ou l'appel API qui précéderaient l'envoi refusé.
 *
 * Même règle que `apply` : modèle, formulaire et question partent toujours par WhatsApp ; un message rapide
 * suit le canal du parcours, qui ne change en cours de liste que par un envoi WhatsApp (déjà compté ici).
 * Un e-mail seul, un RCS seul, des actions seules : « non », le scénario tourne sur un numéro délié. « Non » aussi pour tout
 * parcours du chat du site, modèle compris : ses messages s'écrivent dans le fil du visiteur (`src/chat-site/envois.ts`).
 */
export function envoieParWhatsApp(steps: readonly WalkStep[], canalEntrant: RunChannel): boolean {
  return canalEntrant !== 'site' && steps.some(({ action: a }) => TOUJOURS_WHATSAPP.has(a.kind) || (a.kind === 'sendQuickMessage' && canalEntrant === 'whatsapp'));
}

/**
 * Les effets d'un parcours d'événement qui naît sur un bloc DÉJÀ envoyé (départ `deja_envoye`, lot 4) : la marche part de
 * ce bloc, donc son template vient en tête ; il est retiré, le moteur de campagne l'a envoyé. Rien d'autre ne change.
 */
export function sansLEnvoiDuBloc(steps: readonly WalkStep[], noeudId: string): WalkStep[] {
  const [premier, ...suite] = steps;
  return premier !== undefined && premier.nodeId === noeudId && premier.action.kind === 'sendTemplate' ? suite : [...steps];
}

/**
 * Le graphe que ce parcours joue : le sien s'il en porte un (parcours de test démarré sur le brouillon), le
 * publié sinon. Point de passage unique pour tous les points de reprise (`resume`, `runEnAttenteSur`,
 * `advance`) : sinon un test changerait de version en cours de route. `grapheFige` à null est le cas normal.
 */
export async function grapheDuRun(
  run: { grapheFige: WorkflowGraph | null },
  lirePublie: () => Promise<WorkflowGraph | null>,
): Promise<WorkflowGraph | null> {
  return run.grapheFige ?? await lirePublie();
}

export interface WorkflowExecutorDeps {
  runs: {
    /**
     * Crée le parcours. `grapheFige` et `exigeAccordMarketing` sont des paramètres à part, pas des champs de
     * `RunState` : ils s'écrivent une seule fois, ici, et les écritures d'état les auraient ignorés en silence.
     * ⚠️ Une fausse implémentation à six paramètres reste assignable : seul l'aller-retour sur le vrai store prouve
     * l'écriture (`tests/integration/run-accord-marketing.integration.test.ts`, `run-evenement.integration.test.ts`).
     * `evenement` (lot 4) : un second parcours d'événement actif pour le contact est refusé par la base ; un parcours
     * ordinaire (`null`) ne peut pas l'être, d'où les deux surcharges.
     */
    start(tenantId: string, workflowId: string, waId: string, contactId: string | null, state: RunState, grapheFige: WorkflowGraph | null, exigeAccordMarketing: boolean, neEnMasse: boolean, evenement: null): Promise<{ id: string }>;
    start(tenantId: string, workflowId: string, waId: string, contactId: string | null, state: RunState, grapheFige: WorkflowGraph | null, exigeAccordMarketing: boolean, neEnMasse: boolean, evenement: EvenementDuParcours | null): Promise<{ id: string } | { refus: 'evenement_actif' | 'deja_ne' | 'evenement_invalide' }>;
    findWaitingByWaId(tenantId: string, waId: string): Promise<WorkflowRunRow | null>;
    setState(id: string, state: RunState): Promise<void>;
    /**
     * Clôt les parcours actifs du contact (`waiting` ou `sleeping`), parcours d'événement compris : le démarrage qui
     * REMPLACE (`devantUnEvenement`). Requise : elle tient l'invariant « au plus un parcours d'événement, et des parcours
     * ordinaires » (lot 4). Sans elle, l'ancien parcours resterait invisible de `findWaitingByWaId` mais réveillable par
     * `claimDueQuestions`.
     */
    closeActiveByWaId(tenantId: string, waId: string): Promise<string[]>;
    /**
     * Le parcours d'événement (lot 4, décisions 21 et 28) : une seule place active par contact, tenue par l'index unique
     * de 0298. `parcoursDEvenementActif` la lit ; un démarrage qui COEXISTE (répondeur, outil d'agent, saut) ou qui CÈDE
     * (automation « Autres ») ne clôt que les parcours ordinaires (`closeOrdinairesByWaId`) ; un parcours d'événement qui
     * se réveille clôt tous les autres (`cloreAutresActifs`) ; le lot 5 arrête les parcours d'une origine (une commande
     * née du panier) ou d'un préfixe d'origine (une ligne éteinte, la boutique en pause ou coupée). Les fixtures passent
     * `avecGardesDEtatInertes`.
     */
    parcoursDEvenementActif(tenantId: string, waId: string): Promise<{ id: string } | null>;
    /**
     * Décision 35 : le parcours d'événement de ce contact s'il DORT dans une Attente (`sleeping`), avec son origine, par
     * laquelle on l'arrête. Fixtures : `avecGardesDEtatInertes` (aucun).
     */
    parcoursDEvenementEndormi(tenantId: string, waId: string): Promise<{ id: string; origine: string } | null>;
    /** La même origine déjà née pour ce contact (le prédicat de la naissance idempotente, index 0300). */
    evenementDejaNe(tenantId: string, waId: string, origine: string): Promise<boolean>;
    closeOrdinairesByWaId(tenantId: string, waId: string): Promise<string[]>;
    cloreAutresActifs(tenantId: string, waId: string, saufId: string): Promise<string[]>;
    cloreParOrigine(tenantId: string, origine: string): Promise<string[]>;
    cloreParScenarios(tenantId: string, workflowIds: readonly string[]): Promise<string[]>;
    /** Lot 5 : les parcours d’événement actifs dont l’origine commence par ce préfixe, pour un contact ou tous. */
    cloreParPrefixe(tenantId: string, prefixe: string, waId?: string): Promise<string[]>;
    /**
     * Le parcours de ce contact qui attend sur CE bloc de CE scénario : un clic se route par le message qu'il cite quand
     * deux parcours attendent (un parcours d'événement et un ordinaire qui coexiste, lot 4). `null` = aucun.
     */
    findWaitingSurBloc(tenantId: string, waId: string, workflowId: string, nodeId: string): Promise<WorkflowRunRow | null>;
    /**
     * Écrit l'état seulement si le parcours vit encore. `false` = il a été clos entre-temps, et l'écriture
     * l'aurait ressuscité avec une échéance. Requise ; les fixtures passent `avecGardesDEtatInertes`
     * (`tests/executeur-inerte.ts`).
     */
    setStateSiVivant(tenantId: string, id: string, state: RunState): Promise<boolean>;
    /**
     * Écriture conditionnelle : n'écrit que si le run attend toujours sur `nodeId` (`false` = quelqu'un
     * d'autre l'a fait avancer). `token` : le jeton du tour, pour qu'un porteur de bail périmé n'écrive pas
     * par-dessus celui qui l'a repris ; `null` = aucune réservation. Requise ; fixtures :
     * `avecGardesDEtatInertes`.
     */
    setStateSiEncoreSur(tenantId: string, id: string, nodeId: string | null, state: RunState, token?: string | null): Promise<boolean>;
    /**
     * Réserve le tour d'avance avant tout envoi. `null` = un autre traitement le tient, l'appelant sort sans
     * rien faire : c'est ce qui ferme le double envoi. 🔴 Requise, comme ses deux voisines : optionnelles, un
     * câblage qui les oublierait compilait et envoyait deux fois la réponse à deux messages simultanés du même
     * contact (piste 8 du rapport d'architecture du 2026-10-02). Les fixtures passent `avecGardesDEtatInertes`
     * (`tests/executeur-inerte.ts`), qui accorde toujours le tour.
     */
    reserverAvance(tenantId: string, id: string, nodeId: string | null, bailSecondes: number, siDernierMessage?: { lastMessageId: string | null }): Promise<string | null>;
    /**
     * Prolonge le bail tant que l'avance travaille (`false` = tour repris, on cesse de battre ; cf.
     * `bail-avance.ts`). Requise ; fixtures : `avecGardesDEtatInertes`.
     */
    prolongerAvance(id: string, token: string, bailSecondes: number): Promise<boolean>;
    /**
     * Rend le tour. Le jeton garantit qu'un porteur de bail périmé ne libère pas le verrou d'un autre. Requise ;
     * fixtures : `avecGardesDEtatInertes`.
     */
    libererAvance(id: string, token: string): Promise<void>;
  };
  getGraph(workflowId: string, tenantId: string): Promise<WorkflowGraph | null>;
  /** Pose un tag. Rend idéalement `true` si le tag était réellement nouveau : c'est ce qui décide d'émettre
   *  « tag ajouté » (reposer un tag présent n'est pas un événement). `void` (fakes) est traité comme nouveau. */
  applyTag(tenantId: string, waId: string, tag: string): Promise<void | boolean>;
  setField(tenantId: string, waId: string, key: string, value: string): Promise<void>;
  /**
   * La pièce rangée par un bloc Question (spec du 2026-11-02) : la mention écrite dans le champ et le message de Meta
   * qu'elle désigne. Requise : sans elle, un champ porterait une mention qu'aucun Appel API ne saurait ouvrir.
   */
  piecesQuestion: Pick<PgPiecesQuestion, 'noter'>;
  /** Le fuseau de l'espace, qui date la mention d'une pièce (le même que celui des conditions horaires). */
  fuseau(tenantId: string): Promise<string>;
  /** Retire un tag du contact (bloc Action « retirer un tag »). */
  removeTag(tenantId: string, waId: string, tag: string): Promise<void>;
  /** Vide un champ du contact = retire la clé (bloc Action « vider un champ »). */
  clearField(tenantId: string, waId: string, key: string): Promise<void>;
  /**
   * Pose le consentement marketing du contact (bloc « Action » d'un scénario). Requise : le câblage de
   * production la fournit toujours, et les fixtures qui ne la regardent pas passent `consentementNonEcrit`.
   */
  setOptIn(tenantId: string, waId: string, value: 'opted_in' | 'opted_out'): Promise<void>;
  /**
   * Enregistre une mesure par bloc (Analytics > Mes tableaux). Requise : le câblage de production la fournit
   * toujours, et les fixtures qui ne mesurent rien passent `aucuneMesure`.
   */
  recordNodeEvent(e: {
    tenantId: string; workflowId: string; nodeId: string; waId: string;
    kind: 'sent' | 'failed' | 'reply_button' | 'reply_text'; handle?: string; metaMessageId?: string;
  }): Promise<void>;
  /**
   * Le bloc qui a envoyé ce message (sa mesure `sent`, `workflow_node_events.meta_message_id`), dans cet espace ; `null`
   * s'il est inconnu. Sert à reconnaître un clic sur un ANCIEN message (relecture de 2a, point 2). Requise ; les fixtures
   * passent `aucunBlocConnu`, qui garde le comportement d'avant.
   */
  blocDuMessage(tenantId: string, metaMessageId: string): Promise<{ workflowId: string; nodeId: string } | null>;
  /**
   * Le parcours d'un événement a-t-il encore lieu d'être (lot 4, § 5.4.5) ? Le lot 5 y répond (`src/shopify/parcours-voulu.ts` :
   * la boutique coupée ou en pause, la ligne éteinte, le panier devenu commande). Lue avant tout effet d'une reprise d'un
   * parcours d'événement : faux, il se clôt sans passer à l'équipe. Fixtures : `depsInertes`.
   */
  parcoursEncoreVoulu(tenantId: string, run: { workflowId: string; evenement: EvenementDuParcours | null }): Promise<boolean>;
  /**
   * `buttons` = boutons du template (payload contrôlé sur les quick-reply). `explicitParams` = variables du
   * corps déjà résolues (campagne workflow, 1er template), sinon résolution via les hints. `sources` = les
   * choix du bloc, qui priment sur les hints à leur position (ignorés quand `explicitParams` est fourni). Rend
   * `void` si parti, une chaîne portant la raison si rien n'est parti (voir `SendRefusal`).
   */
  sendTemplate(
    tenantId: string, waId: string, templateName: string, language: string, buttons: WorkflowButton[], explicitParams?: string[],
    sources?: Array<{ position: number; source: ParamSource }>,
    /** Les variables du parcours d'événement (lot 4), lues par la source `variable` ; jamais par `explicitParams`. */
    variables?: Readonly<Record<string, string>>,
    /**
     * Le PDF choisi dans le bloc pour un en-tête Document (`documentUrl` de l'action), à la place du fichier d'exemple du
     * template. Lu par les deux branches, `explicitParams` compris : une campagne à scénario envoie le même bloc.
     */
    documentDuBloc?: string,
  ): Promise<SendRefusal>;
  /**
   * Ce contact a-t-il demandé à ne plus être contacté ?
   *
   * 🔴 C'est la garde d'opt-out des envois qui passent par cet exécuteur (scénario, automation). L'agent IA
   * répond sans passer par `apply` et porte sa propre garde (`src/agent/run-turn.ts`). L'ACCORD marketing est une
   * autre question, posée à part (`aAccordMarketing`) : la campagne et l'API publique le filtrent en amont
   * (`optInAllows`), un parcours d'automation le relit à chaque modèle Marketing, une campagne à scénario à chaque modèle
   * Marketing après son ouverture (`PolitiqueDeLancement.marketing`).
   * Requise : optionnelle, un câblage qui l'oublie compilerait et écrirait au contact qui a répondu STOP. Les tests
   * passent `jamaisDesabonne` (`tests/consentement.ts`). Le câblage y lit aussi le blocage (`machineSeTaitParWaId`) : un
   * contact bloqué se tait comme un STOP, parcours en cours compris.
   */
  estDesabonne(tenantId: string, waId: string): Promise<boolean>;
  /**
   * La catégorie Meta d'un modèle, en minuscules (`marketing`, `utility`...), lue sur le MÊME cache court que l'envoi
   * (`templateVarInfo`) : aucun appel à Meta de plus. `null` = illisible (modèle introuvable, WhatsApp injoignable,
   * catégorie absente), et la garde marketing la traite comme Marketing, avec sa propre raison (`refusDeModeleIllisible`). Appelée seulement par un parcours qui exige
   * l'accord. Requise ; fixtures : `categorieIllisible` (`tests/executeur-inerte.ts`).
   */
  categorieDuModele(tenantId: string, nom: string, langue: string): Promise<string | null>;
  /**
   * 🔴 La fiche porte-t-elle l'accord marketing (`opted_in`) ? Lue EN DIRECT, au plus une fois par liste d'effets, par la
   * garde d'un parcours qui l'exige : un accord posé ou retiré depuis le déclenchement (bloc « consentement » du
   * scénario, STOP, case de l'automation) est vu. Un contact inconnu n'a pas l'accord. Requise : optionnelle, un câblage
   * qui l'oublierait laisserait partir le Marketing. Fixtures : `toujoursDAccord` (le comportement d'avant la garde) ou
   * `jamaisDAccord` (celle qui prouve le refus), `tests/consentement.ts`.
   */
  aAccordMarketing(tenantId: string, waId: string): Promise<boolean>;
  /**
   * Lève `NumeroDelieError` si le numéro WhatsApp de l'espace est délié, `NumeroSuspenduError` s'il est suspendu
   * (lot 4) ; ne fait rien sinon, y compris sans numéro (l'envoi dira alors pourquoi il ne part pas).
   *
   * Elle précède la garde, qui vit au point de passage des envois (`MetaClientFactory.clientForTenant`) et ne
   * se pose qu'au moment de l'envoi WhatsApp : un scénario « e-mail, puis modèle » enverrait l'e-mail,
   * buterait sur le modèle, et renverrait l'e-mail à la reprise. Chaque point qui applique des effets l'appelle
   * donc avant `apply`, dès que la liste contient un envoi WhatsApp (`envoieParWhatsApp`) : le démarrage
   * (`runFrom`) ET les trois reprises (`resume`, `advance`, `envoyerBlocDepuisAgent`), sans quoi le bail de
   * 15 minutes ou le message suivant du contact rejouerait l'e-mail tant que dure une suspension (relecture du
   * lot 4, `tests/numero-bloque-reprise.test.ts`). Elle lève aussi le refus certain du Crédit WhatsApp
   * (`CreditWhatsappRefus`, `MetaClientFactory.verifierAvantEffets`). Requise (no-op en `DRY_RUN`) ; fixtures :
   * `numeroJamaisDelie`.
   */
  verifierNumeroWhatsApp(tenantId: string): Promise<void>;
  /** Envoie un message hors template : interactif (texte + réponses rapides, ou un bouton de lien), image
   *  légendée, ou simple texte. Toujours en fenêtre 24 h (atteint après une réponse du contact, ou par
   *  un démarrage à un bloc dont l'appelant a vérifié la fenêtre).
   *
   *  `mediaUrl` = visuel hébergé chez nous, téléversé chez Meta et posé en en-tête (ou image légendée sans
   *  bouton). `lien` = bouton de lien, exclusif des réponses rapides (l'action arrive alors avec `buttons`
   *  vide), son adresse déjà remplie pour ce contact (`lienPourLeContact`), et `sansVariable` quand l'adresse saisie
   *  n'en portait aucune (elle seule peut passer par notre redirection de suivi).
   *
   *  Sixième paramètre : une implémentation qui n'en déclare que cinq compile et avale le lien en silence
   *  (une flèche à moins de paramètres reste assignable). La vraie implémentation (`src/workflow/envois-bloc.ts`)
   *  et son câblage sont exécutés par `tests/workflow-envois-bloc.test.ts`. */
  sendQuickMessage(tenantId: string, waId: string, body: string, buttons: WorkflowButton[], mediaUrl?: string, lien?: LienAEnvoyer): Promise<SendRefusal>;
  /** Envoie un formulaire (message interactif type flow) hors template. Même contrainte de fenêtre 24 h que
   *  sendQuickMessage. */
  sendFlow(tenantId: string, waId: string, flowId: string, body: string, cta: string): Promise<SendRefusal>;
  /**
   * Envoie une question : liste interactive WhatsApp quand `rows` porte au moins un libellé, simple texte
   * sinon. Même contrainte de fenêtre 24 h. `rows` arrive entier : le câblage filtre à l'envoi en préservant
   * l'index, qui est la sortie de scénario (`row:<i>`).
   */
  sendQuestion(tenantId: string, waId: string, body: string, buttonLabel: string, rows: QuestionRow[]): Promise<SendRefusal>;
  /** Envoie l'email du bloc « Envoi de mail » (boîte SMTP, modèle, destinataires, rendu des variables).
   *  Best-effort : `apply` l'appelle sous try/catch, et un échec (boîte ou modèle supprimé, SMTP injoignable,
   *  destinataire vide) n'interrompt jamais le parcours, contrairement aux canaux WhatsApp/RCS. Rend la
   *  raison de l'échec (chaîne non vide), qui est mesurée, ou rien si le mail est parti. Optionnelle :
   *  absente, no-op. */
  sendEmail?(tenantId: string, waId: string, action: SendEmailAction): Promise<string | void>;
  /**
   * Canal RCS, toujours câblé en production. Un espace sans agent RCS (`agentIdFor` rend `null`) : un bloc
   * `rcs_message` n'envoie rien et part toujours sur sa sortie « non joignable ». Fixtures : `rcsSansAgent`.
   */
  rcs: {
    sender: RcsSender;
    /** Agent RCS du tenant (`rcs_agents.agent_id`). null = tenant sans agent configuré. */
    agentIdFor(tenantId: string): Promise<string | null>;
    /**
     * Table de substitution des variables `{{champ}}` du contact. Optionnelle : absente, le message part avec
     * ses accolades (visible, donc préférable à un envoi bloqué). Appelée seulement si le message porte une
     * variable.
     */
    varsFor?(tenantId: string, waId: string): Promise<Record<string, string | null>>;
    /**
     * Journalise l'envoi RCS dans le fil de conversation, comme les envois WhatsApp d'un scénario, pour que
     * l'opérateur voie la question et pas seulement la réponse. Best-effort : un échec de journal ne fait
     * jamais échouer un envoi déjà parti.
     */
    recordOutbound(tenantId: string, waId: string, msg: { body: string; messageId: string }): Promise<void>;
    /**
     * Jeton public du contact qui porte ce numéro, pour savoir qui a cliqué sur un lien du message. `null` =
     * liens tracés mais anonymes. Un scénario envoie à une personne à la fois : une lecture unitaire suffit.
     */
    jetonPour(tenantId: string, waId: string): Promise<string | null>;
  };
  /** Horloge (tests). Absente -> Date.now(). Sert à l'échéance d'un bloc Attente. */
  now?: () => number;
  /**
   * Le réveil des pauses de moins d'une minute (`reveil-court.ts`), armé après chaque écriture réussie d'un
   * sommeil : le balayage ne passe qu'une fois par minute. Requis ; fixtures : `reveilCourtInerte`.
   */
  reveilCourt: Pick<ReveilCourt, 'armer'>;
  /**
   * « En train d'écrire… » sur un message reçu du contact, à l'entrée d'une pause en secondes. Marque aussi ce
   * message comme lu chez Meta (coches bleues, accepté par Julien le 2026-10-17). Best-effort : l'exécuteur avale un
   * refus. Requis ; fixtures : `saisieInerte`.
   */
  signalerSaisie(tenantId: string, messageId: string): Promise<void>;
  /**
   * La fenêtre de service 24 h est-elle ouverte pour ce contact ? Utilisée à la reprise d'un parcours
   * endormi : elle court depuis le dernier message du contact, donc même une attente courte peut la voir se
   * fermer. Dans le doute, fermée : mieux vaut ne pas envoyer que se faire refuser par Meta et compter l'envoi
   * comme parti. Fixtures : `fenetreToujoursFermee`.
   */
  isWindowOpen: (tenantId: string, waId: string) => Promise<boolean>;
  /**
   * Rend la main à l'app sur un fil (inverse d'`escalateToHuman`), au lancement voulu d'un parcours : sans
   * ça, le scénario se bloquerait à la première réponse du contact. Rend `false` quand Meta a refusé de retirer
   * le contact de la liste de son agent : un démarrage condamné doit échouer tout de suite, avec sa raison, au
   * lieu d'un parcours gelé pendant que l'agent de Meta répond. `void` (tests) vaut succès ; fixtures : `repriseSansObjection`.
   * `saufOperateur` : un démarrage que le client déclenche (clic sur une publicité, arrivée par un widget) ne prend
   * pas le fil à un opérateur qui le tient, et `'operateur'` le dit (`src/inbox/fil.ts`).
   */
  reclaimControl: (tenantId: string, waId: string, opts?: { saufOperateur?: boolean }) => Promise<boolean | void | 'operateur'>;
  /**
   * Le scénario a-t-il le droit d'écrire dans ce fil ? false dès qu'un opérateur (`app_human`) ou l'agent de
   * Meta (`mba`) le détient. Requis ; fixtures : `filToujoursANous`.
   */
  mayAct(tenantId: string, waId: string): Promise<boolean>;
  /**
   * Construit le contexte d'évaluation d'un contact (fields/tags/opt-in/attributs, fuseau et horaires du
   * tenant, `now`) pour les conditions et les valeurs dynamiques. null si le contact est introuvable : les
   * conditions prennent 'false' et une valeur dynamique est vide (fixtures : `contexteIntrouvable`).
   * `besoins` : la dernière saisie, la date du dernier message reçu et la langue détectée coûtent chacune une
   * requête, lue seulement si le graphe la réclame.
   */
  evalContext(tenantId: string, waId: string, besoins?: BesoinsContexte): Promise<EvalContext | null>;
  /**
   * Remonte la conversation à un humain (`control_owner = app_human`), sinon le bloc inbox serait un arrêt
   * silencieux. `assigneA` : le membre désigné par le bloc, `null` = au pot commun. Fixtures :
   * `personneNeReprend`.
   *
   * `escalade` est obligatoire : il dit si quelqu'un attend une réponse (bloc « passer à un humain », bouton
   * sans suite, envoi refusé alors que le contact vient d'écrire). La conversation entre alors dans « À
   * traiter » tout de suite, et le balayage ne rend plus le fil à l'agent de Meta tant que personne n'a
   * répondu. `false` pour les échecs de réveil : le contact n'attend rien, et rendre ces fils collants les
   * soustrairait à l'agent pour toujours.
   *
   * `workflowId` : le scénario qui remonte la conversation, requis. Le câblage en tire la cause que la frise du
   * panneau Détail de l'Inbox affiche à côté du passage à l'équipe et de l'affectation qu'il pose (« automatique :
   * scénario Bienvenue », migrations 0192 et 0194) : un affectataire nommé par un bloc n'a pas d'auteur humain, et
   * chaque passage, `escalade` ou non, ouvre une demande du Quantitatif > Performance.
   *
   * `prevenir` (lot 7) : ce passage peut-il écrire aux admins « une conversation attend votre équipe » ? Vrai pour la
   * réponse d'un contact et pour un démarrage UNITAIRE (`politique.publieLesEtiquettes`, la même politique que les
   * événements d'automation) ; faux pour un démarrage de masse (campagne, « Aller à » de masse), un réveil ou un saut,
   * qui tombent pour des milliers de contacts à la fois. Requis : chaque appel décide, aucun n'hérite d'un défaut.
   */
  escalateToHuman(
    tenantId: string, waId: string, assigneA: string | null, escalade: boolean, workflowId: string, prevenir: boolean,
    /**
     * Le groupe désigné par le bloc (lot 3 des groupes), exclusif avec `assigneA` : sa règle choisit la personne, ou il
     * garde la conversation. Absent pour tout passage qui n'est pas un bloc « Assigner à un groupe/agent ».
     */
    groupeA?: string | null,
  ): Promise<void>;
  /**
   * Joue un appel de la bibliothèque (Tools > Connecteurs API) pour ce contact, et rend ce qu'il faut ranger
   * dans un champ. Injectée, comme tout ce qui touche le réseau. Absente -> le bloc « Appel HTTP » ne fait
   * rien. `ok: false` = l'appel n'a pas abouti, et l'exécuteur vide le champ cible. `champCible` est REQUIS et
   * décide de la lecture (`src/workflow/appel-http.ts`) : vide, l'appel pousse (le corps n'est pas lu, seul le succès
   * compte) ; un champ `json` reçoit la réponse entière ; tout autre, les champs de réponse du connecteur.
   */
  appelHttp?(tenantId: string, waId: string, requestId: string, champCible: string): Promise<{ ok: boolean; valeur: string }>;
  /**
   * L'écriture dans Google Sheets (plan `2026-12-04-integration-google-sheets.md`) : FIGE les valeurs au passage (les
   * champs du moment, le dernier résumé, le téléphone, le nom de l'espace, la date) et ENFILE le travail d'écriture ; le
   * parcours continue sans l'attendre. Refusée (au journal) pour un espace sans la console. Absente -> rien.
   */
  ecrireDansSheets?(tenantId: string, waId: string, action: ActionSheets, ou: { workflowId: string | null; nodeId: string }): Promise<void>;
  /**
   * Exécute le JavaScript d'un bloc « Fonction JS » dans un bac à sable. Injectée : elle charge un module
   * WebAssembly que les tests de scénario n'ont pas à payer. Absente -> le bloc ne fait rien.
   */
  executerJs?(code: string, valeur: string, champSource?: string): Promise<{ ok: boolean; valeur: string }>;
  /**
   * Les types des champs de l'espace, par clé, lus UNE fois pour toutes les lignes d'un bloc « Extraire du JSON » : une
   * valeur que le type de sa cible refuse (`validateFieldValue`) vide la cible au lieu de s'y écrire. Requise : sans elle,
   * un texte partirait dans un champ nombre sans que rien ne le dise.
   */
  typesDesChamps(tenantId: string): Promise<Record<string, UserFieldType>>;
  /**
   * Table de substitution des variables `{{champ}}` du contact, pour les messages WhatsApp d'un scénario
   * (message rapide, question) : la même que pour le RCS et les modèles d'e-mail (`contactVars`), pour
   * qu'une accolade veuille dire la même chose partout. Optionnelle, appelée seulement si le message porte
   * une accolade ; absente, le message part avec ses accolades. Sans rapport avec les variables
   * positionnelles `{{1}}` d'un template Meta.
   */
  varsFor?(tenantId: string, waId: string): Promise<Record<string, string | null>>;
  /**
   * État des conversations tenues par un bloc agent. Optionnel bien que toujours câblé en production :
   * absent, aucun bloc agent ne peut être servi, et aucune valeur inerte ne reproduit cette absence (une
   * fausse session s'ouvrirait et enfilerait un tour).
   */
  agentSessions?: AgentSessionStore;
  /**
   * Enfile un tour d'agent (fixtures : `aucunTourEnfile`, le run reste en attente sur le bloc). Un tour dure
   * de 3 à 20 s : il ne peut pas se jouer dans le handler de webhook, qui tiendrait la connexion Meta ouverte.
   */
  enqueueAgentTurn(job: AgentTurnJob): Promise<void>;
  /**
   * L'agent de Meta est-il le RÉPONDEUR de ce tenant (mode `mba`, `leMbaRepond`, RC6) ? Il décide qu'une étape sans
   * choix cesse de bloquer le parcours, et qu'on rende le fil à Meta en fin de chaîne. 🔴 Allumé en veille (un autre
   * mode), il vaut `false` : aucune fin de parcours ne lui confie un contact : le bloc « Envoyer au MBA » le fait
   * (`confierAuMbaParLeBloc`), et hors de l'exécuteur la campagne dont l'étage le désigne (0263, la remise). Fixtures : `agentDeMetaEteint`.
   */
  mbaActifPour(tenantId: string): Promise<boolean>;
  /**
   * Le bloc « Envoyer au MBA » (RC6, `vers_mba`) : le parcours vient de finir, et l'agent de Meta prend le contact dans
   * TOUS les modes (`ControleDuFil.envoyerAuMba`), avec le message du contact resté sans réponse pour y répondre tout de suite (rien si le scénario a parlé après lui) ;
   * éteint, la conversation va à l'équipe et la frise le dit. `workflowId` : le scénario, que la frise et le journal des
   * échecs nomment. Requise ; fixtures : `aucunEnvoiAuMba`.
   */
  confierAuMbaParLeBloc(tenantId: string, waId: string, workflowId: string): Promise<void>;
  /**
   * Rend le fil à l'agent de Meta (le contact sur sa liste, puis `release`) quand le parcours se termine sans
   * attendre de choix : chaîne finie, ou réponse à côté des boutons attendus.
   *
   * Tout envoi est supposé prendre le contrôle du fil, template compris : on relâche donc systématiquement.
   * Si c'est faux pour un template, on relâche dans le vide (une erreur journalisée) ; le pari inverse
   * laisserait l'agent muet sur tous les destinataires d'une campagne. Best-effort ; fixtures :
   * `filJamaisRendu`.
   */
  releaseToMba(tenantId: string, waId: string): Promise<void>;
  /**
   * Transmet à l'agent de Meta le message « à côté » du client, une fois le fil rendu : sans lui, l'agent ne
   * parlerait qu'au message suivant et la question resterait sans réponse. Appelée seulement par la branche
   * « il a écrit » d'`advance`, sur un vrai message WhatsApp. Best-effort ; fixtures : `rienATransmettre`.
   */
  transmettreHorsParcours(tenantId: string, waId: string, messageId: string): Promise<void>;
  /**
   * Le pendant de `transmettreHorsParcours` quand l'agent de Meta est éteint (lot 5) : le message « à côté » d'un
   * parcours qui vient de finir va à l'agent IA répondeur de l'espace, s'il y en a un, qui démarre en l'ayant reçu.
   * Sans lui, ce message serait perdu : l'avance l'a reçu, donc la remise « personne ne suit » du même job le laisse
   * au parcours. C'est `ControleDuFil.remettreSiPersonneNeSuit`, avec ses gardes ; sans répondeur, il ne fait rien.
   * Requise ; fixtures : `aucunRepondeurHorsParcours`.
   */
  confierAuRepondeur(tenantId: string, waId: string, messageId: string): Promise<void>;
  /**
   * 🔴 Décision 34 : le clic qu'un parcours d'événement rend (il cite un message qui n'est pas le sien) ; décision 35 : un
   * message pendant son Attente. `confie` : la voie de ce message coexiste avec le parcours (agent IA, scénario
   * répondeur, application), qui l'a reçu et continue d'attendre ou de dormir. `ne_coexiste_pas` : l'agent de Meta ou
   * l'équipe, l'exécuteur arrête d'abord le parcours. `entree` : l'entrée réelle du message (`EntrantAvance`), que la
   * remise lit comme pour tout message. C'est `ControleDuFil.remettreLeClicHorsParcours`. Requise ; fixtures :
   * `aucunRobotQuiCoexiste`.
   */
  remettreLeClicHorsParcours(
    tenantId: string, waId: string, messageId: string, entree: { rouverte: boolean; attenteLevee: boolean; redelivre: boolean },
  ): Promise<'confie' | 'ne_coexiste_pas'>;
  /**
   * Publie « ce tag vient d'être posé » pour les automations. Seulement sur un démarrage unitaire (réponse
   * d'un contact, automation, test), jamais depuis une campagne : voir `apply`. Fixtures : `aucunEvenement`.
   */
  emitTagAdded(tenantId: string, waId: string, tag: string): Promise<void>;
  /**
   * Note dans la frise du panneau Détail qu'un agent IA a terminé, avec sa règle d'arrêt (`sortie_agent`, migration
   * 0209, `PgInboxStore.noterSortieAgent`). Appelée par `sortirDuBlocAgent`, le point de passage de TOUTES les sorties
   * d'un bloc agent (le tour, l'escalade, le balayage des tours bloqués) : agent de scénario comme répondeur. Requise ;
   * fixtures : `aucuneSortieNotee`.
   */
  noterSortieAgent(tenantId: string, waId: string, sortie: string): Promise<void>;
  /**
   * Le bloc d'un AUTRE scénario qu'un « Aller à » vise (RC5) : son scénario, son identifiant et le graphe PUBLIÉ qui le
   * porte, ou `null` (bloc disparu, scénario dépublié, code inconnu). 🔴 Scopée à l'espace : un code d'un autre espace
   * rend `null`, c'est le seul contrôle. `depuisWorkflowId` : le scénario d'origine du saut ; la cible ne se cherche que
   * dans SON rayon (menu « Scénario », décision 1), un scénario d'un autre rayon n'existe pas pour un « Aller à ».
   * Requise ; fixtures : `aucunBlocAilleurs`.
   */
  resoudreBloc(tenantId: string, code: string, depuisWorkflowId: string): Promise<{ workflowId: string; nodeId: string; graph: WorkflowGraph } | null>;
  /**
   * Écrit au journal des échecs de scénario (`workflow_advance_failures`, que Sécurité > Journal des erreurs montre sous
   * « échec de scénario ») ce qu'un parcours n'a pas pu faire : un saut qui n'a pas eu lieu (cible disparue, boucle,
   * scénario d'arrivée qui refuse de démarrer), et un envoi refusé sur une réponse ou un réveil (`journaliserRefus`).
   * Au mieux : un journal ne fait jamais échouer ce qu'il observe. Requise ; fixtures : `aucunEchecJournalise`.
   */
  journaliserEchec(e: {
    tenantId: string; waId: string; workflowId: string; runId: string | null; messageId: string | null; erreur: string;
  }): Promise<void>;
}

/** Message RCS porté par un bloc. null = bloc non configuré : on ne devine pas un contenu, on part en repli. */
function rcsOutboundOf(node: WorkflowNode | undefined): RcsOutbound | null {
  if (!node) return null;
  const text = String(node.data.text ?? '').trim();
  if (!text) return null;
  // Les boutons passent par le même schéma que la bibliothèque et l'assistant de campagne. Un bouton malformé
  // est écarté plutôt qu'envoyé au provider, qui refuserait le message entier.
  // 🔴 Un bouton COMPOSÉ dans le bloc naît sans `postbackData` (`RcsButtonsEditor`) : le schéma l'écartait, et le
  // message partait sans lui. Une réponse voit son postback réécrit à l'envoi (`normaliserPostbacks`) ; les autres
  // formes n'ont besoin que d'une valeur. Réparé ici, les blocs déjà enregistrés partent aussi avec leurs boutons.
  const boutons = Array.isArray(node.data.suggestions)
    ? node.data.suggestions
      .map((b, i) => (b !== null && typeof b === 'object' && !(b as { postbackData?: unknown }).postbackData
        ? { ...(b as object), postbackData: `bouton_${i}` } : b))
      .map((b) => rcsSuggestionSchema.safeParse(b)).filter((r) => r.success).map((r) => r.data)
    : [];
  // Visuel d'en-tête -> le message devient une carte, comme dans la bibliothèque (`web/lib/rcs.ts`, même
  // limite de 4 boutons). Dans la carte, les boutons s'affichent pleine largeur ; au-delà de quatre, le
  // surplus retombe en pastilles sous le message plutôt que d'être perdu.
  const image = String(node.data.imageUrl ?? '').trim();
  if (image !== '') {
    const dansLaCarte = boutons.slice(0, 4);
    const enPastilles = boutons.slice(4);
    return {
      kind: 'card',
      card: {
        description: text,
        mediaUrl: image,
        mediaHeight: 'TALL',
        ...(dansLaCarte.length ? { suggestions: dansLaCarte } : {}),
      },
      ...(enPastilles.length ? { suggestions: enPastilles } : {}),
    };
  }
  return { kind: 'text', text, ...(boutons.length ? { suggestions: boutons } : {}) };
}

/** Un envoi refusé par `apply`, avec le bloc qui le portait : ce qui va au journal des échecs de scénario. */
interface RefusDeBloc {
  nodeId: string;
  raison: string;
}

/** La raison d'un message de session retenu au réveil d'un parcours, la fenêtre de 24 h fermée (`resume`). */
const FENETRE_FERMEE_AU_REVEIL = 'la fenêtre de 24 h était fermée au réveil du parcours, et ce bloc n’écrit que dans les '
  + '24 h qui suivent un message du contact : il fallait un modèle';
/** La même, pour un bloc agent réveillé fenêtre fermée : aucun modèle ne le remplace, il écrit du texte libre. */
const FENETRE_FERMEE_AGENT = 'la fenêtre de 24 h était fermée au réveil du parcours, et un agent IA écrit du texte '
  + 'libre, impossible plus de 24 h après le dernier message du contact';

/**
 * Le STOP d'un contact en RCS (`rcs_optout_at`), que `envoyerQuickEnRcs` rend comme un refus. Une RÈGLE, comme le STOP
 * WhatsApp que `estDesabonne` lit avant l'envoi : `apply` ne le pousse pas au journal des échecs.
 */
export const MOTIF_DESABONNE_RCS = 'le contact s’est désabonné du RCS';

/**
 * Les deux refus d'un démarrage dont un opérateur (ou l'agent de Meta) tient le fil (`runFrom`) : celui d'un lancement qui
 * reprend la main sauf à un opérateur (chaîne, publicité, widget), et celui d'une automation ordinaire. Exportés pour que le
 * journal des automations non parties les reconnaisse comme des refus normaux (`src/automation/refus-de-depart.ts`).
 */
export const REFUS_FIL_TENU_OPERATEUR =
  "la conversation est tenue par un opérateur : ce démarrage, déclenché par le contact, ne lui prend pas la main. Le message l'attend dans l'Inbox.";
/** Le refus d'un envoi RCS à un contact que le RCS ne joint pas : sa messagerie, pas ce qui a été mis en ligne. */
export const REFUS_RCS_INJOIGNABLE = "le contact n'est pas joignable en RCS";
/**
 * Le refus d'un démarrage qui reprend la main quand l'agent de Meta n'a pas lâché le contact (`reclaimControl` rend `false`
 * quand Meta refuse ou ne répond pas) : une panne de Meta, que le suivi après séance ne compte pas comme un défaut.
 */
export const REFUS_MBA_NON_RETIRE =
  "le contact n'a pas pu être retiré de la liste de l'agent de Meta : le scénario n'a pas démarré, l'agent aurait répondu à sa place dès la première réponse du contact.";
/** Le bloc « Envoyer au MBA » d'un parcours qui vit dans le chat du site : la suite revient à l'équipe, et c'est la vie normale d'un scénario commun aux deux canaux. */
export const REFUS_MBA_HORS_WHATSAPP =
  'bloc « Envoyer au MBA » : l’agent de Meta ne répond que sur WhatsApp, la conversation du site est passée à l’équipe';
export const REFUS_FIL_TENU_AUTOMATIQUE =
  "la conversation est tenue par un opérateur (ou par MBA) : ce déclenchement automatique n'écrit pas dedans. Rends la main depuis l'Inbox pour la rouvrir.";

/** Anti-boucle de `walkResolved` : une chaîne de blocs RCS tous non joignables finit par s'arrêter. Le walk
 *  a déjà son propre `visited` par appel, ce plafond borne l'enchaînement de walks. */
const MAX_RCS_ENCHAINES = 20;

/**
 * Ce que la porte d'entrée sait du message qui fait avancer un parcours. `type`, `texte` et `media` servent au bloc
 * Question qui range sa réponse (spec du 2026-11-02) : `texte` n'est rempli que pour un message écrit (`type` `text`),
 * `media` que pour un fichier, avec le type MIME annoncé par WhatsApp. Absents : rien n'est rangé, comme avant.
 */
export interface EntrantAvance {
  reaction: boolean;
  /** Le message que cite un clic (`context.id`) : un clic sur un message envoyé par un AUTRE bloc se lit comme une réponse
   *  écrite (`boutonDuBlocCourant`). Absent : le comportement d'avant. */
  messageCite?: string;
  formulaire?: boolean;
  type?: string;
  texte?: string | null;
  /**
   * Décisions 34 et 35 : ce que la remise saurait de ce message, pour celui que la remise hors parcours confie à une voie
   * qui coexiste. `rouverte` : il a sorti la conversation de « Traité » ou d'Archivé ; `attenteLevee` : il a levé
   * « En attente » ; `redelivre` : Meta l'avait déjà livré. Absents : non (RCS, reprises internes).
   */
  rouverte?: boolean;
  attenteLevee?: boolean;
  redelivre?: boolean;
  media?: { mime: string | null };
  /**
   * L'accusé de Meta d'un template dont la sortie « En cas d'échec » est branchée (Julien, 2026-11-20) : `livre` reprend
   * par la suite libre, `non_livre` par `SORTIE_NON_LIVRE`. Ce n'est PAS un message du contact : ni mesuré comme une
   * réponse, ni transmis à l'agent de Meta, ni remis hors parcours. `bloc` est celui qui a envoyé le message, déjà lu
   * par l'appelant : il désigne le parcours visé comme le message cité d'un clic.
   */
  livraison?: { issue: 'livre' | 'non_livre'; bloc: BlocDuMessage };
  /**
   * Le contact a clique sur un bouton lien du template envoye par `bloc` (Julien, 2026-11-30) : notre redirection
   * (`GET /r/:code/:jeton`) a vu le clic passer, et le parcours qui attend sur ce bloc repart par la sortie
   * « A clique sur le lien » de ce bouton. Comme `livraison`, ce N'EST PAS un message du contact : ni mesure de
   * reponse, ni transmission a l'agent de Meta, ni remise hors parcours (`signalDeBloc`).
   */
  clicLien?: { bloc: BlocDuMessage };
}

/**
 * Le BLOC que vise un signal exterieur, quand l'entree n'est pas un message du contact : l'accuse de Meta
 * (`livraison`) ou le clic sur un bouton lien trace (`clicLien`). `undefined` pour un vrai message.
 *
 * UNE SEULE DEFINITION, et toutes les gardes d'`advance` la lisent : « est-ce que ca se mesure comme une reponse ? »,
 * « est-ce que ca se transmet a l'agent de Meta ? », « est-ce que ca se remet hors parcours ? » ont la meme reponse
 * pour les deux, et une liste tenue a la main aurait oublie le second signal au premier ajout. La relance d'un ancien
 * bouton (`./bouton-apres-parcours.ts`) la lit aussi : un signal n'est jamais un clic du contact.
 */
export function signalDeBloc(entrant: EntrantAvance): BlocDuMessage | undefined {
  return entrant.livraison?.bloc ?? entrant.clicLien?.bloc;
}

/** L'entrée réelle d'un message, telle que la remise hors parcours la reçoit (décisions 34 et 35). */
function entreeReelle(entrant: EntrantAvance): { rouverte: boolean; attenteLevee: boolean; redelivre: boolean } {
  return { rouverte: entrant.rouverte === true, attenteLevee: entrant.attenteLevee === true, redelivre: entrant.redelivre === true };
}

/** Le genre de la pièce reçue, s'il est l'un de ceux que le bloc Question attend ; sinon `null`. */
function pieceAttendue(node: WorkflowNode, entrant: EntrantAvance): GenrePiece | null {
  const { genres } = reglagesQuestion(node);
  if (genres === null || entrant.media === undefined) return null;
  const genre = classerPiece(entrant.type ?? '', entrant.media.mime);
  return genre !== null && genres.includes(genre) ? genre : null;
}

/**
 * L'attente bornée d'un parcours d'événement (lot 4, décision 29) : un repos `waiting` sans échéance (template à boutons
 * sans délai, message à boutons, formulaire, question sans délai) reçoit le plafond ; au réveil, `reprendre` le clôt. Le
 * bloc agent (son inactivité a sa propre échéance), le sommeil et les autres repos ne changent pas.
 */
export function plafonnerAttente(rest: WalkRest, state: RunState, evenement: boolean, now: number): RunState {
  if (!evenement || rest.status !== 'waiting' || rest.timeoutInMs !== undefined) return state;
  return { ...state, resumeAt: new Date(now + PLAFOND_ATTENTE_EVENEMENT_MS) };
}

/** Le bloc a-t-il une échéance à lui (délai « pas de réponse » d'un template ou d'une question, inactivité d'un agent) ? */
export function aUneEcheancePropre(node: WorkflowNode | undefined): boolean {
  if (!node) return false;
  if (node.type === 'agent') return true;
  return (node.type === 'template' || node.type === 'question') && delaiSansReponseMs(node) > 0;
}

export function restToState(rest: WalkRest, now: number): RunState {
  if (rest.status === 'waiting') {
    // Bloc Question à échéance : le run reste `waiting` (une réponse du contact doit pouvoir le reprendre, et
    // `findWaitingByWaId` ne voit que `waiting`) et porte en plus un `resume_at` pour le balayeur de réveil.
    if (rest.timeoutInMs !== undefined) {
      return { currentNode: rest.nodeId, status: 'waiting', resumeAt: new Date(now + rest.timeoutInMs) };
    }
    return { currentNode: rest.nodeId, status: 'waiting' };
  }
  // Sommeil : le bloc Attente reste la position courante, avec l'échéance. Le réveil repart de son successeur
  // (repasser le bloc rendormirait le parcours en boucle).
  if (rest.status === 'sleeping') return { currentNode: rest.nodeId, status: 'sleeping', resumeAt: new Date(now + rest.resumeInMs) };
  if (rest.status === 'inbox') return { currentNode: null, status: 'inbox' };
  // Bloc agent : le run attend sur le bloc, pour que `findWaitingByWaId` retrouve le parcours au message
  // suivant. Cas explicite : le `return` final le clorait en `done` au moment où l'agent prend la main.
  if (rest.status === 'agent_turn') return { currentNode: rest.nodeId, status: 'waiting' };
  // « Aller à » vers un autre scénario : CE parcours est fini, la suite est un autre parcours (`sauter`), démarré APRÈS
  // cette écriture. Cas explicite pour qu'un statut ajouté demain ne tombe pas ici par défaut sans qu'on l'ait voulu.
  if (rest.status === 'aller_a') return { currentNode: null, status: 'done' };
  // « Envoyer au MBA » (RC6) : CE parcours est fini, l'agent de Meta prend le contact APRÈS cette écriture.
  if (rest.status === 'vers_mba') return { currentNode: null, status: 'done' };
  return { currentNode: null, status: 'done' };
}

/** Les champs système que les Conditions d'un graphe testent, dans n'importe laquelle de leurs familles. */
function besoinsDesConditions(graph: WorkflowGraph): ReturnType<typeof besoinsDesClauses> {
  return besoinsDesClauses(graph.nodes.filter((n) => n.type === 'condition').flatMap((n) => clausesDuBloc(n.data)));
}

/**
 * Orchestre l'exécution d'un workflow : applique les actions du moteur pur et persiste l'état du run. IO
 * injectée -> testable sans base ni réseau. `runFrom` démarre un run pour un contact, `advance` fait avancer
 * le run en attente quand le contact répond (idempotent par message, dédup at-least-once).
 */
export class WorkflowExecutor {
  constructor(private readonly deps: WorkflowExecutorDeps) {}

  /** Horloge injectable (tests). Sert au calcul de l'échéance d'un bloc Attente. */
  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /**
   * Construit le contexte d'évaluation seulement si le graphe en a besoin (condition, valeur dynamique,
   * attente datée) : les scénarios tag/template purs évitent deux requêtes par étape. Une erreur de
   * `evalContext` est absorbée -> ctx undefined -> conditions 'false' (fail-closed).
   */
  private async buildCtx(tenantId: string, waId: string, graph: WorkflowGraph): Promise<EvalContext | undefined> {
    // Les valeurs dynamiques d'un bloc « poser un champ » : `maintenant` et `derniere_saisie`.
    // Un bloc Action en compte une par action (`sousActions`) : chacune peut en réclamer une.
    const valeurDynamique = (n: { type: string; data: Record<string, unknown> }): string | null => {
      const dyn = (d: Record<string, unknown>) => d.valueKind === 'now' || d.valueKind === 'derniere_saisie';
      if (n.type === 'field' && dyn(n.data)) return String(n.data.valueKind);
      if (n.type !== 'action') return null;
      const sa = sousActions(n.data).filter((x) => x.actionKind === 'set_field' && dyn(x));
      // `derniere_saisie` d'abord : c'est elle qui coûte une requête de plus (`besoins.derniereSaisie`).
      const choisie = sa.find((x) => x.valueKind === 'derniere_saisie') ?? sa[0];
      return choisie ? String(choisie.valueKind) : null;
    };
    // Un bloc Attente daté en a besoin aussi : sans contexte, `waitResumeInMs` rend 0, le bloc devient un
    // passe-plat, et « attendre jusqu'aux heures ouvrées » envoie à 1 h du matin.
    const needsCtx = graph.nodes.some((n) => n.type === 'condition' || valeurDynamique(n) !== null
      || (n.type === 'wait' && waitMode(n) !== 'delai'));
    if (!needsCtx) return undefined;
    // Une requête de plus seulement si un bloc réclame la dernière saisie, ou si une Condition teste le dernier
    // message reçu, la langue détectée ou le statut de la conversation (champs système), dans n'importe laquelle de ses familles.
    const besoins: BesoinsContexte = {
      derniereSaisie: graph.nodes.some((n) => valeurDynamique(n) === 'derniere_saisie'),
      ...besoinsDesConditions(graph),
    };
    try {
      const ctx = (await this.deps.evalContext(tenantId, waId, besoins)) ?? undefined;
      // Un bloc « Extraire du JSON » : les types des champs, pour que la copie de travail valide comme l'exécuteur.
      if (ctx && graph.nodes.some((n) => n.type === 'extraire')) ctx.typesChamps = await this.deps.typesDesChamps(tenantId);
      return ctx;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`workflow: evalContext a échoué pour ${waId}, conditions -> 'false' (fail-closed)`, err);
      return undefined;
    }
  }

  /**
   * `apply` : applique les actions d'un parcours. `emitEvents` = ce démarrage est-il unitaire (un contact,
   * ici et maintenant) ? Seuls ces chemins publient les événements d'automation (« tag ajouté »).
   *
   * 🔴 Ce n'est pas la dep `applyTag` qui publie : le même exécuteur sert les campagnes, et 5 000
   * destinataires dont le graphe pose un tag déclencheraient 5 000 scénarios et autant de messages facturés.
   * Défaut `false` : on n'émet que si l'appelant prouve qu'il est unitaire.
   *
   * `firstTemplateParams` : variables du corps déjà résolues. Un walk depuis un seul point d'entrée s'arrête
   * au 1er bloc bloquant, donc produit au plus un `sendTemplate` : ces params ne s'appliquent qu'à lui.
   */
  /**
   * Un message rapide envoyé sur le canal RCS. Le bloc dit l'intention, le parcours porte le canal : un
   * message rapide derrière un bloc RCS doit partir en RCS, pas en WhatsApp vers un contact qui n'y a jamais
   * écrit (refusé par Meta, fenêtre de 24 h). Les libellés deviennent des boutons réponse, dans le même
   * ordre, pour que le clic revienne sur la bonne sortie (`btn:<i>`).
   */
  private async envoyerQuickEnRcs(
    tenantId: string,
    waId: string,
    a: { body: string; buttons: WorkflowButton[]; mediaUrl?: string; lien?: LienBouton },
  ): Promise<SendRefusal> {
    const rcs = this.deps.rcs;
    const agentId = await rcs.agentIdFor(tenantId);
    if (!agentId) return "le canal RCS n'est pas activé sur cet espace";
    // Le bouton de lien a un équivalent RCS natif (`openUrl`) : l'ignorer ferait partir le message sans son
    // bouton. Libellé borné à 20 comme côté WhatsApp (le RCS en accepte 25), pour un rendu identique sur les
    // deux canaux. `postbackData` hors de l'espace `btn:<i>` : un clic sur un lien ne correspond à aucune
    // branche du scénario.
    //
    // 🔴 Une adresse à variable ne part qu'en WhatsApp (`lienPourLeContact`). En RCS, le lien passe par notre
    // redirection de suivi (`/r/`) : rempli par un champ que le contact peut écrire lui-même (réponse à une
    // Question, dernier message), il ferait de notre domaine un redirecteur ouvert. Même raison que les modèles,
    // dont un champ ne se place qu'après le nom du site (`web/lib/champs-url.ts`).
    if (a.lien?.url.includes('{{')) {
      return 'sur un parcours RCS, l’adresse du bouton de lien ne peut pas porter de variable : elle ne part qu’en WhatsApp';
    }
    const probleme = a.lien ? problemeLienBouton(a.lien) : null;
    if (probleme) return probleme;
    // Une vidéo ou un PDF ne partent qu'en WhatsApp (spec médias, § 3.5) : leur adresse n'est pas publique, et une carte
    // RCS ne porte pas de document. Refus nommé AVANT la carte, plutôt qu'un message amputé de son fichier.
    const genre = a.mediaUrl ? genreParAdresse(a.mediaUrl) : null;
    if (genre === 'video' || genre === 'document') {
      return 'la vidéo et le PDF ne partent qu’en WhatsApp : ce message rapide ne peut pas partir sur un parcours RCS';
    }
    const suggestions: RcsSuggestion[] = a.lien
      ? [{ kind: 'openUrl' as const, text: a.lien.texte.trim().slice(0, 20), url: a.lien.url.trim(), postbackData: 'lien' }]
      : a.buttons
        .filter((b) => b.type === 'QUICK_REPLY' && b.text.trim() !== '')
        .slice(0, 11)
        .map((b, i) => ({ kind: 'reply' as const, text: b.text.trim(), postbackData: `btn:${i}` }));
    // Un visuel exige une carte RCS (le texte nu n'en porte pas), sinon l'image disparaîtrait en silence. Les
    // boutons restent sous le message (11 max) plutôt que dans la carte (4 max).
    const brut: RcsOutbound = a.mediaUrl
      ? { kind: 'card', card: { description: a.body, mediaUrl: a.mediaUrl }, ...(suggestions.length ? { suggestions } : {}) }
      : { kind: 'text', text: a.body, ...(suggestions.length ? { suggestions } : {}) };
    // Variables résolues comme pour un bloc RCS : le contact doit lire son prénom, pas des accolades.
    const msg = rcs.varsFor && aDesVariables(brut) ? appliquerVariables(brut, await rcs.varsFor(tenantId, waId)) : brut;
    const out = await rcs.sender.sendTo(tenantId, agentId, waId, msg, randomUUID(), await this.jetonRcs(tenantId, waId, msg));
    if (!('skipped' in out)) await this.journaliserRcs(tenantId, waId, msg, out.messageId);
    if ('skipped' in out) {
      return out.skipped === 'rcs_optout'
        ? MOTIF_DESABONNE_RCS
        : REFUS_RCS_INJOIGNABLE;
    }
    return { messageId: out.messageId };
  }

  /**
   * Un message rapide envoyé en WhatsApp. Le corps et l'adresse du bouton de lien (`lienPourLeContact`) prennent les
   * valeurs de la fiche du contact, LUE UNE FOIS pour les deux, et seulement si l'un d'eux porte une accolade : une
   * campagne envoie ce bloc à des milliers de contacts. Un refus de l'adresse (variable sans valeur, adresse
   * invalide) arrête l'envoi AVANT Meta, avec sa raison.
   */
  private async envoyerQuickEnWhatsapp(
    tenantId: string,
    waId: string,
    a: { body: string; buttons: WorkflowButton[]; mediaUrl?: string; lien?: LienBouton },
    /** Les variables du parcours d'événement, sous leur préfixe (`variablesDuTexte`, lot 4). */
    varsEvenement: Record<string, string> = {},
  ): Promise<SendRefusal> {
    const corpsAVariable = VARIABLE_DU_CORPS.test(a.body);
    const veutDesVariables = corpsAVariable || a.lien?.url.includes('{{') === true;
    const vars = veutDesVariables && (this.deps.varsFor || Object.keys(varsEvenement).length > 0)
      ? { ...(this.deps.varsFor ? await this.deps.varsFor(tenantId, waId) : {}), ...varsEvenement }
      : undefined;
    let lien: LienAEnvoyer | undefined;
    if (a.lien) {
      const pret = lienPourLeContact(a.lien, vars);
      if ('refus' in pret) return pret.refus;
      lien = a.lien.url.includes('{{') ? pret.lien : { ...pret.lien, sansVariable: true };
    }
    const corps = vars && corpsAVariable ? renderText(a.body, vars, { html: false }) : a.body;
    return this.deps.sendQuickMessage(tenantId, waId, corps, a.buttons, a.mediaUrl, lien);
  }

  /**
   * `journaliserRcs` : écrit l'envoi RCS dans le fil de conversation. Best-effort strict : le message est
   * déjà parti, un incident de journal ne doit jamais le faire passer pour un échec.
   */
  /**
   * Le jeton public du destinataire, pour attribuer les clics des liens de ce message. Lu seulement si le
   * message porte un lien traçable : pas de requête ni d'identifiant public pour qui n'a rien à cliquer.
   * Best-effort : un échec de lecture rend un lien anonyme, jamais un envoi raté.
   */
  private async jetonRcs(tenantId: string, waId: string, msg: RcsOutbound): Promise<string | undefined> {
    if (!aDesLiensTracables(msg)) return undefined;
    return (await this.deps.rcs.jetonPour(tenantId, waId).catch(() => null)) ?? undefined;
  }

  private async journaliserRcs(tenantId: string, waId: string, msg: RcsOutbound, messageId: string): Promise<void> {
    try {
      await this.deps.rcs.recordOutbound(tenantId, waId, { body: apercuRcsSortant(msg), messageId });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`journal du message RCS ignoré pour ${waId}:`, messageDe(err));
    }
  }

  private async apply(
    tenantId: string,
    waId: string,
    steps: WalkStep[],
    /**
     * La garde marketing du parcours (`accordMarketingExige` à sa naissance, `workflow_runs.accord_marketing_exige`
     * ensuite). REQUIS, sans défaut : chaque point d'application (`runFrom` et les trois reprises) dit la sienne.
     * `sauf_ouverture` : exigée, sauf pour le PREMIER modèle de la liste (l'ouverture d'une campagne à scénario, le bloc que la
     * suite du site repose, `ouvertureExemptee`) ; seul `runFrom` le passe, une reprise n'a pas d'ouverture.
     */
    exigeAccordMarketing: boolean | 'sauf_ouverture',
    firstTemplateParams?: string[],
    emitEvents = false,
    workflowId?: string,
    /** Canal courant du parcours. Décide où part un message rapide, et évolue avec les envois. */
    canalEntrant: RunChannel = 'whatsapp',
    /**
     * Le tour est-il encore à nous ? Posée avant chaque effet, pas une fois à l'entrée : une liste d'effets
     * peut durer plusieurs minutes. Absente pour les chemins qui ne réservent pas de tour (`demarrer`, `runFrom`).
     */
    garde?: GardeDuTour,
    /** L'événement du parcours (lot 4) : ses variables pour la source `variable` d'un template et le texte préfixé. */
    evenement: EvenementDuParcours | null = null,
  ): Promise<{ refus: string | null; partis: number; canal: RunChannel; refusCredit: CreditWhatsappRefus | null; refusDesBlocs: RefusDeBloc[] }> {
    const varsEvenement = variablesDuTexte(evenement);
    let canal: RunChannel = canalEntrant;
    const posedTags: string[] = [];
    // Un walk peut produire plusieurs envois (un message rapide sans bouton ne bloque pas). On retient la
    // première raison de refus et on compte ce qui est parti : un refus n'est décisif que si rien n'est parti.
    let refus: string | null = null;
    let partis = 0;
    /**
     * Chaque envoi refusé, avec son bloc : ce que `advance` et `resume` écrivent au journal des échecs de scénario
     * (`journaliserRefus`). Ni le STOP (WhatsApp ou RCS) ni l'absence d'accord marketing (ni le modèle illisible traité comme
     * tel, qui en suit le parcours), des règles et pas des pannes
     * (décision de Julien du 2026-11-06), ni un tour perdu, où un autre traitement reprend le message : ceux-là ne passent
     * que par `refus`.
     */
    const refusDesBlocs: RefusDeBloc[] = [];
    /** Le refus du Crédit WhatsApp converti en refus d'étape ci-dessous : `runFrom` le relève quand rien n'est parti. */
    let refusCredit: CreditWhatsappRefus | null = null;
    /**
     * Les effets qu'une reprise rejouerait en double : un envoi parti (WhatsApp, RCS ou e-mail) et un appel d'API. Tant
     * qu'il n'y en a aucun, un refus du Crédit WhatsApp remonte tel quel (le parcours reste sur son bloc et repart entier
     * après un crédit) ; après, il devient un refus d'étape (écart 10 du plan du Crédit WhatsApp).
     */
    let irreversibles = 0;
    /** Réponse de la garde d'opt-out, lue au plus une fois par liste d'effets. `null` = pas encore posée. */
    let desabonne: boolean | null = null;
    /** L'accord marketing de la fiche, lu au plus une fois par liste, au premier modèle qui le demande. */
    let accord: boolean | null = null;
    /** Un modèle Marketing vient d'être refusé faute d'accord : les envois qui suivent dans la liste ne partent pas. */
    let refusMarketing = false;
    /** L'ouverture exemptée (`sauf_ouverture`) n'a pas encore été vue : le premier modèle de la liste la consomme. */
    let ouvertureAExempter = exigeAccordMarketing === 'sauf_ouverture';
    for (const { nodeId, action: a } of steps) {
      // On s'arrête ici, entre deux effets, si le tour n'est plus à nous : le jeton clôture l'écriture d'état
      // mais ne peut rien contre un message déjà remis à Meta. Sans ce point de contrôle, un porteur déchu
      // finirait sa liste d'envois en parallèle du nouveau porteur, et le contact recevrait les deux.
      const perdu = garde?.perduPourquoi() ?? null;
      if (perdu !== null) {
        // eslint-disable-next-line no-console
        console.warn(`workflow ${workflowId ?? '?'}: effets INTERROMPUS pour ${waId} au bloc ${nodeId} (${perdu}), ${partis} envoi(s) déjà partis`);
        refus ??= `tour perdu pendant les effets (${perdu})`;
        break;
      }
      /**
       * Après un refus du Crédit WhatsApp (refus d'étape, ci-dessous), les envois, e-mails et appels d'API qui suivent ne
       * partent pas : le crédit ne couvrirait pas les envois, et le reste du bloc est refusé avec eux. Les étiquettes et
       * les champs se posent encore, comme après un désabonnement : le parcours avance, et une condition plus loin les lit.
       */
      if (refusCredit !== null && (EST_UN_ENVOI.has(a.kind) || a.kind === 'appelHttp' || a.kind === 'googleSheets')) {
        if (EST_UN_ENVOI.has(a.kind)) await this.mesurer(tenantId, workflowId, nodeId, waId, 'failed');
        continue;
      }
      /**
       * 🔴 Un contact désabonné ne reçoit aucun envoi automatique : vérifié ici, point de passage commun du
       * scénario et de l'automation. On saute l'envoi sans arrêter le parcours (`continue`, pas `break`) : un
       * tag « a dit stop » doit encore se poser, on refuse de lui parler, pas de tenir sa fiche à jour. Lu une
       * seule fois par liste d'effets.
       */
      if (EST_UN_ENVOI.has(a.kind)) {
        desabonne ??= await this.deps.estDesabonne(tenantId, waId);
        if (desabonne) {
          refus ??= MOTIF_DESABONNE;
          await this.mesurer(tenantId, workflowId, nodeId, waId, 'failed');
          continue;
        }
      }
      /**
       * 🔴 LA GARDE MARKETING (décision A du cadrage mm-hubspot du 2026-11-02), seulement pour un parcours qui l'exige (né
       * d'une automation ou d'une campagne à scénario, ou d'un saut qui en vient ; l'ouverture d'une campagne exceptée) : un modèle Marketing, ou de catégorie illisible, ne part qu'à une fiche
       * `opted_in`. Après le STOP, qui prime toujours. Le bloc est sauté, et les ENVOIS qui le suivent dans la liste aussi
       * (comme après un refus du Crédit WhatsApp) : un « Marketing, puis message rapide » n'enverrait sinon que la suite,
       * orpheline. Les étiquettes et les champs se posent encore. La décision vient du chemin (le paramètre), jamais de
       * `sendTemplate`, que les campagnes et l'API empruntent pour un modèle qu'elles ont trié sur leur propre règle.
       * Jamais sur le chat du site : le modèle s'affiche à quelqu'un qui est en train d'écrire, il ne va le chercher nulle part.
       */
      if (refusMarketing && EST_UN_ENVOI.has(a.kind)) {
        await this.mesurer(tenantId, workflowId, nodeId, waId, 'failed');
        continue;
      }
      // Le premier modèle de la liste consomme l'exemption, qu'il soit Marketing ou non : le SUIVANT est gardé.
      const ouverture = a.kind === 'sendTemplate' && ouvertureAExempter;
      if (a.kind === 'sendTemplate') ouvertureAExempter = false;
      if (exigeAccordMarketing !== false && a.kind === 'sendTemplate' && !ouverture && !estAdresseDeVisiteur(waId)) {
        const categorie = await this.deps.categorieDuModele(tenantId, a.templateName, a.language);
        if (categorie === null || categorie === 'marketing') {
          accord ??= await this.deps.aAccordMarketing(tenantId, waId);
          if (!accord) {
            // Illisible : le même refus, avec sa propre raison (un modèle peut-être disparu chez Meta, pas une règle).
            refus ??= categorie === null ? refusDeModeleIllisible(a.templateName) : MOTIF_SANS_ACCORD_MARKETING;
            refusMarketing = true;
            await this.mesurer(tenantId, workflowId, nodeId, waId, 'failed');
            continue;
          }
        }
      }
      if (a.kind === 'tag') {
        const nouveau = await this.deps.applyTag(tenantId, waId, a.tag);
        // `false` = le contact portait déjà ce tag : rien n'a changé, donc rien à annoncer.
        if (nouveau !== false) posedTags.push(a.tag);
      }
      else if (a.kind === 'removeTag') await this.deps.removeTag(tenantId, waId, a.tag);
      else if (a.kind === 'field') await this.deps.setField(tenantId, waId, a.key, a.value);
      /**
       * Un échec vide le champ, il ne le laisse pas tel quel : la suite branche une condition sur ce champ, et
       * une valeur périmée ferait prendre la bonne branche pour de mauvaises raisons. Un champ vide se teste.
       * Best-effort : un connecteur en panne n'arrête pas le parcours (l'échec est journalisé au câblage).
       */
      else if (a.kind === 'appelHttp') {
        // Le test du `kind` d'abord, la dépendance ensuite : `a.kind === 'appelHttp' && this.deps.appelHttp`
        // ferait tomber un appel HTTP sans câblage dans la branche suivante, donc le traiter comme un template.
        // Même forme que `sendEmail`.
        if (this.deps.appelHttp) {
          // Sans champ cible, l'appel pousse : rien à ranger, et surtout aucun `setField('')` sur une clé vide.
          const pousse = a.champCible === '';
          const r = await this.deps.appelHttp(tenantId, waId, a.requestId, a.champCible);
          // Même raté, l'appel a pu créer quelque chose chez le client : le rejouer n'est jamais sans effet.
          irreversibles += 1;
          if (!pousse) await this.deps.setField(tenantId, waId, a.champCible, r.ok ? r.valeur : '');
        }
      }
      /**
       * La valeur d'entrée est relue ici, pas prise au walk : « Appel API » range une réponse dans un champ,
       * puis « Fonction JS » la transforme, et une photo prise au walk servirait la valeur d'avant l'appel. Un
       * champ source absent donne une chaîne vide (la fonction du client décide). Échec : champ cible vidé.
       */
      else if (a.kind === 'fonctionJs') {
        if (this.deps.executerJs) {
          /**
           * `now` est l'instant du passage, pas un champ de la fiche (il change à chaque passage), en ISO UTC, la
           * seule forme que `new Date(valeur)` relit sans ambiguïté dans le bac à sable.
           */
          // Le contexte n'est lu que pour un vrai champ : « maintenant » ne touche pas la base.
          const evalCtxFields = a.champSource === CHAMP_MAINTENANT
            ? null
            : (await this.deps.evalContext(tenantId, waId))?.fields;
          const entree = a.champSource === CHAMP_MAINTENANT
            ? new Date().toISOString()
            : (() => {
              const brut = evalCtxFields?.[a.champSource];
              return brut === null || brut === undefined ? '' : String(brut);
            })();
          const r = await this.deps.executerJs(a.code, entree, a.champSource);
          await this.deps.setField(tenantId, waId, a.champCible, r.ok ? r.valeur : '');
        }
      }
      /**
       * La source est relue ici, pas prise au walk, comme pour la Fonction JS : un Appel API qui la précède vient de
       * l'écrire. Chaque valeur passe la validation du type de sa cible, puis sa forme canonique ; refusée, la cible est
       * vidée (décision 13 de la spec). Une cible inconnue du référentiel (champ socle pas encore matérialisé) reçoit la
       * valeur telle quelle, comme un bloc Action.
       */
      else if (a.kind === 'extraireJson') {
        const brut = (await this.deps.evalContext(tenantId, waId))?.fields?.[a.champSource];
        const types = await this.deps.typesDesChamps(tenantId);
        for (const r of extraireDuJson(typeof brut === 'string' ? brut : '', a.lignes)) {
          await this.deps.setField(tenantId, waId, r.champCible, valeurPourCible(r.valeur, Object.hasOwn(types, r.champCible) ? types[r.champCible] : undefined));
        }
      }
      else if (a.kind === 'clearField') await this.deps.clearField(tenantId, waId, a.key);
      /**
       * L'écriture dans Google Sheets : figée et enfilée, jamais attendue. Ni la garde STOP ni le crédit WhatsApp (ce n'est
       * pas un message), mais une ligne écrite chez Google ne se reprend pas : un effet irréversible, comme un appel d'API.
       */
      else if (a.kind === 'googleSheets') {
        if (this.deps.ecrireDansSheets) {
          await this.deps.ecrireDansSheets(tenantId, waId, a, { workflowId: workflowId ?? null, nodeId });
          irreversibles += 1;
        }
      }
      else if (a.kind === 'optIn') await this.deps.setOptIn(tenantId, waId, a.value);
      // Best-effort strict, contrairement aux canaux WhatsApp/RCS : un envoi email raté est journalisé mais
      // n'arrête jamais le parcours ni ne compte comme un refus.
      else if (a.kind === 'sendEmail') {
        // Dep absente (suites à deps minimales) : no-op total, sans mesure (mesurer inventerait un « envoyé »).
        if (this.deps.sendEmail) {
          let echec: string | null = null;
          try {
            const dit = await this.deps.sendEmail(tenantId, waId, a);
            if (typeof dit === 'string' && dit !== '') echec = dit;
          } catch (err) {
            echec = texteDe(err);
          }
          if (echec !== null) {
            // eslint-disable-next-line no-console
            console.error(`workflow sendEmail: ${echec} (${waId}), on continue le parcours`);
          } else {
            irreversibles += 1;
          }
          // Un mail raté ne devient jamais un refus du parcours, mais il se mesure comme tout bloc de message.
          await this.mesurer(tenantId, workflowId, nodeId, waId, echec === null ? 'sent' : 'failed');
        }
      }
      else {
        /**
         * Les variables `{{champ}}` du contact, pour les deux blocs WhatsApp à corps libre (message rapide,
         * question) : même grammaire et même table que le RCS et les modèles d'e-mail (`contactVars`). La fiche
         * n'est lue que si le message en porte. Le corps est substitué ici, l'adresse d'un bouton de lien par
         * `lienPourLeContact` ; jamais les libellés de boutons : 20 caractères chez Meta, un prénom long ferait
         * refuser le message entier (même règle que le RCS).
         */
        const corpsAvecVariables = async (texte: string): Promise<string> => {
          if (!VARIABLE_DU_CORPS.test(texte) || (!this.deps.varsFor && Object.keys(varsEvenement).length === 0)) return texte;
          return renderText(texte, { ...(this.deps.varsFor ? await this.deps.varsFor(tenantId, waId) : {}), ...varsEvenement }, { html: false });
        };
        // Jamais `refus ??= await …` : `??=` n'évalue pas sa droite quand la gauche est remplie, et l'envoi
        // serait sauté. On envoie toujours, on ne garde que la 1re raison.
        let issue: SendRefusal;
        try {
          issue = a.kind === 'sendQuickMessage'
            // Le canal du parcours décide, pas le type du bloc. Voir `envoyerQuickEnRcs`.
            ? (canal === 'rcs'
              ? await this.envoyerQuickEnRcs(tenantId, waId, a)
              : await this.envoyerQuickEnWhatsapp(tenantId, waId, a, varsEvenement))
            // Une question part toujours en WhatsApp : la liste interactive n'a aucun équivalent RCS. Pas de
            // branche `canal === 'rcs'`, qui promettrait un repli inexistant.
            : a.kind === 'sendQuestion'
              ? await this.deps.sendQuestion(tenantId, waId, await corpsAvecVariables(a.body), a.buttonLabel, a.rows)
              : a.kind === 'sendFlow'
                ? await this.deps.sendFlow(tenantId, waId, a.flowId, a.body, a.cta)
                : await this.deps.sendTemplate(tenantId, waId, a.templateName, a.language, a.buttons, firstTemplateParams, a.sources, evenement?.variables, a.documentUrl);
        } catch (err) {
          /**
           * 🔴 Le Crédit WhatsApp à sec APRÈS un effet de cette liste : l'exception laisserait le parcours sur son bloc, et la
           * reprise renverrait (et ferait payer) ce qui est déjà parti. Il devient un refus d'étape : les envois et les appels
           * de la suite ne partent pas (ses étiquettes et ses champs se posent), et l'appelant écrit l'état comme pour tout refus (le parcours avance si un message
           * est parti, sinon il est clos et remonté à un humain ; au démarrage, `runFrom` relève le refus). Avant tout effet,
           * il remonte tel quel : la campagne se met en pause et le bloc repart entier après un crédit.
           */
          if (!(err instanceof CreditWhatsappRefus) || irreversibles === 0) throw err;
          refus ??= err.message;
          refusCredit ??= err;
          refusDesBlocs.push({ nodeId, raison: err.message });
          await this.mesurer(tenantId, workflowId, nodeId, waId, 'failed');
          // Pas `break` : les étiquettes et les champs qui suivent se posent encore (voir le haut de la boucle).
          continue;
        }
        // Une `const` : le rétrécissement par l'alias `rate` ne vaut que sur elle.
        const dit = issue;
        const rate = typeof dit === 'string' && dit !== '';
        // Un template, un formulaire ou une question partent par WhatsApp et y ramènent le parcours (c'est ainsi
        // qu'on bascule de canal). Pour la question, l'oublier gèlerait le parcours : la réponse arriverait par
        // WhatsApp sur un run marqué `rcs`, et la garde d'étanchéité l'ignorerait. Le parcours d'un visiteur du site y reste.
        if (!rate && (a.kind === 'sendTemplate' || a.kind === 'sendFlow' || a.kind === 'sendQuestion')) canal = canalDuFil(waId);
        if (rate) {
          if (refus === null) refus = dit;
          // Le STOP en RCS est une règle, comme le STOP WhatsApp : il reste hors du journal.
          if (dit !== MOTIF_DESABONNE_RCS) refusDesBlocs.push({ nodeId, raison: dit });
        } else {
          partis += 1;
          irreversibles += 1;
        }
        // Mesure par bloc, après l'envoi, sur son issue réelle : compter avant gonflerait les « envoyés » de ce
        // que Meta a refusé. L'identifiant du message permettra à un accusé de lecture de retrouver ce bloc.
        await this.mesurer(tenantId, workflowId, nodeId, waId, rate ? 'failed' : 'sent', undefined, messageIdDe(dit));
      }
    }
    // Publication après toutes les actions, et seulement sur un chemin unitaire. Best-effort : la pose du tag
    // est acquise, un incident de file ne doit pas faire échouer le parcours.
    if (emitEvents && posedTags.length > 0) {
      for (const tag of posedTags) {
        try { await this.deps.emitTagAdded(tenantId, waId, tag); } catch { /* best-effort */ }
      }
    }
    return { refus, partis, canal, refusCredit, refusDesBlocs };
  }

  /**
   * Écrit au journal des échecs de scénario (`journaliserEchec`) les envois refusés d'une réponse ou d'un réveil, une
   * ligne par bloc : son nom, la raison, puis ce qui a suivi (`arret` : le parcours s'arrête et passe à l'équipe ;
   * `partiel` : d'autres messages de l'étape sont partis, et le parcours suit son cours, qui peut être sa fin). Avant le
   * 2026-11-06, la raison ne partait que dans le journal du serveur, et l'équipe recevait la conversation avec pour seule
   * cause le nom du scénario. Au mieux : un journal ne fait jamais échouer ce qu'il observe, l'arrêt et le passage à
   * l'équipe ont lieu quand même. Les appelants ne l'appellent qu'une fois l'état du parcours écrit : perdue, l'écriture
   * dit qu'un autre traitement tient le parcours, et la ligne dirait faux (ou s'écrirait deux fois).
   */
  private async journaliserRefus(
    tenantId: string,
    waId: string,
    origine: { workflowId: string; runId: string; messageId: string | null; graph: WorkflowGraph },
    refusDesBlocs: readonly RefusDeBloc[],
    suite: 'arret' | 'partiel',
  ): Promise<void> {
    // `partiel` ne dit rien de la suite : le refus a pu toucher le dernier bloc (parcours fini, main rendue), ou précéder
    // un passage à l'équipe. Seul ce qui est sûr s'écrit.
    const apres = suite === 'arret'
      ? 'Le parcours s’arrête là et la conversation passe à votre équipe.'
      : 'Les autres messages de cette étape sont partis.';
    for (const { nodeId, raison } of refusDesBlocs) {
      const bloc = origine.graph.nodes.find((x) => x.id === nodeId);
      // Une raison qui finit déjà par un point ne le double pas devant la suite.
      const erreur = `envoi refusé au bloc « ${bloc ? nomDuBloc(bloc) : nodeId} » : ${raison.replace(/[\s.]+$/u, '')}. ${apres}`;
      try {
        await this.deps.journaliserEchec({
          tenantId, waId, workflowId: origine.workflowId, runId: origine.runId, messageId: origine.messageId, erreur,
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`journal de l’envoi refusé ignoré pour ${waId}:`, messageDe(err));
      }
    }
  }

  /**
   * Enregistre une mesure par bloc, si le câblage la fournit et si l'on connaît le scénario. Best-effort
   * absolu : un compteur qui trébuche ne doit jamais faire échouer un parcours ni renvoyer un job en échec.
   */
  private async mesurer(
    tenantId: string,
    workflowId: string | undefined,
    nodeId: string,
    waId: string,
    kind: 'sent' | 'failed' | 'reply_button' | 'reply_text',
    handle?: string,
    metaMessageId?: string,
  ): Promise<void> {
    if (!workflowId) return;
    try {
      await this.deps.recordNodeEvent({
        tenantId, workflowId, nodeId, waId, kind,
        ...(handle ? { handle } : {}),
        ...(metaMessageId ? { metaMessageId } : {}),
      });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('mesure de bloc ignorée (best-effort):', messageDe(err));
    }
  }

  /**
   * Réveille un parcours au repos arrivé à échéance et le reprend. Gardes, dans l'ordre du code :
   *  1) `mayAct` : un opérateur ou MBA a pu reprendre le fil pendant le sommeil ; on n'écrit pas dessus.
   *  2) le graphe et le bloc suivant existent encore, sinon on clôt le run plutôt que de le laisser dormant.
   *  3) la fenêtre de service, relue seulement si la suite envoie un message de session : fermée -> on
   *     n'envoie pas et on remonte à un humain, plutôt que de compter un envoi fantôme.
   * Rend true si le parcours a repris, false s'il a été arrêté (clos ou remonté en inbox, jamais laissé
   * dormant, sinon il serait repris à chaque balayage).
   */
  async resume(run: {
    id: string; workflowId: string; tenantId: string; waId: string;
    contactId?: string | null; currentNode: string | null;
    /**
     * Le graphe figé du parcours, `null` pour tout parcours réel. Requis, pour que le balayage le transporte
     * jusqu'ici ; perdu, la reprise retomberait sur le publié.
     */
    grapheFige: WorkflowGraph | null;
    /**
     * La garde marketing figée à la naissance du parcours. Requise, comme `grapheFige` : perdue au balayage, un parcours
     * d'automation endormi (« attendre 2 jours, puis un modèle Marketing ») se réveillerait sans elle.
     */
    exigeAccordMarketing: boolean;
    /**
     * Le parcours est né d'un chemin de masse (`workflow_runs.ne_en_masse`, migration 0295). Requis, comme
     * `exigeAccordMarketing` : perdu au balayage, la relance « Pas de réponse » d'une campagne publierait une étiquette
     * par destinataire, donc autant de scénarios lancés et facturés.
     */
    neEnMasse: boolean;
    /**
     * L'événement dont le parcours est né (lot 4), `null` pour un parcours ordinaire. Requis, comme `neEnMasse` : perdu
     * au balayage, un parcours d'événement se réveillerait ordinaire, remplaçable et sans ses variables.
     */
    evenement: EvenementDuParcours | null;
    /** Canal courant du parcours. Absent -> WhatsApp (runs anciens). */
    channel?: RunChannel;
    /**
     * Le dernier message consommé par le parcours : celui sur lequel une nouvelle pause en secondes signale la saisie.
     * Requis, comme `neEnMasse` : `null` dit « le contact n'a rien répondu depuis la naissance du parcours », que la
     * retenue de masse lit (décision 24) ; un appelant qui l'omettrait rendrait muet un parcours de masse qui a répondu.
     */
    lastMessageId: string | null;
    /**
     * Pourquoi ce run était au repos, donc par où le reprendre : `sleeping` = bloc Attente, au bloc suivant ;
     * `waiting` = délai « pas de réponse » d'un bloc Question, d'un bloc template ou d'un agent, par la sortie
     * `timeout`. Absent -> `sleeping`.
     */
    status?: RunStatus;
  }): Promise<boolean> {
    const { tenantId, waId } = run;
    // 🔴 LA REPRISE D'UNE ÉCHÉANCE RÉSERVE LE TOUR, comme `advance` (relecture de 2a, point 1). La réclamation du balayage
    // ne pose qu'un bail sur `resume_at` : le parcours reste `waiting`, et une réponse du contact pendant que le lot attend
    // sa reprise passe par `advance`. Sans le tour, la reprise rejouerait l'instantané réclamé et enverrait la relance EN
    // PLUS de la branche choisie, puis réécrirait le parcours sur « Pas de réponse ». Refusé (une réponse est traitée, ou
    // le parcours a bougé) : on sort sans rien toucher, et le bail de la réclamation rend la ligne due si rien n'a bougé.
    // Coût assumé : une réponse arrivée PENDANT la reprise n'avance pas le parcours (elle reste dans l'Inbox), au lieu d'un
    // double envoi facturé. Le réveil d'une Attente ne réserve rien : `advance` n'atteint pas un parcours endormi.
    const parEcheance = run.status === 'waiting';
    // Sous la condition du dernier message réclamé : une réponse traitée depuis la réclamation, même si elle laisse le
    // parcours sur son bloc, fait renoncer la reprise (relecture de 2b-1).
    const jeton = parEcheance
      ? await this.deps.runs.reserverAvance(tenantId, run.id, run.currentNode ?? null, BAIL_AVANCE_S, { lastMessageId: run.lastMessageId })
      : null;
    if (parEcheance && jeton === null) {
      // eslint-disable-next-line no-console
      console.warn(`workflow ${run.workflowId}: reprise d'échéance IGNOREE pour ${waId} (run ${run.id}), un autre traitement tient le tour sur le bloc ${run.currentNode ?? 'null'}`);
      return false;
    }
    const battement = jeton === null ? null : renouvelerLeBail({
      prolonger: () => this.deps.runs.prolongerAvance(run.id, jeton, BAIL_AVANCE_S),
      perdu: () => {
        // eslint-disable-next-line no-console
        console.warn(`workflow ${run.workflowId}: bail de reprise PERDU pour ${waId} (run ${run.id}), un autre traitement a repris le tour`);
      },
      echec: (err) => {
        // eslint-disable-next-line no-console
        console.warn(`workflow ${run.workflowId}: renouvellement du bail de reprise en ECHEC pour le run ${run.id} (on continue de battre):`, err);
      },
    });
    try {
      return await this.reprendre(run, jeton, battement ?? undefined);
    } finally {
      // Comme `advance` : le battement s'arrête avant la libération, et le tour se rend même si un envoi jette.
      battement?.arreter();
      if (jeton !== null) await this.deps.runs.libererAvance(run.id, jeton).catch(() => {});
    }
  }

  /**
   * Le corps de `resume`, une fois le tour obtenu (échéance) ou sans tour (réveil d'une Attente). `jeton` : celui du tour
   * d'une échéance, `null` pour une Attente. `garde` : le battement du tour, consulté avant chaque envoi comme dans
   * `advance` : un bail perdu arrête les envois suivants.
   */
  private async reprendre(run: Parameters<WorkflowExecutor['resume']>[0], jeton: string | null, garde: GardeDuTour | undefined): Promise<boolean> {
    const { tenantId, waId } = run;
    const parEcheance = run.status === 'waiting';
    /**
     * L'écriture de l'état. Échéance : seulement si le parcours attend encore sur son bloc, avec le jeton du tour
     * (`setStateSiEncoreSur`) ; `false` = il a été clos ou remplacé pendant la reprise, la suite s'arrête. Attente : comme
     * avant, une clôture inconditionnelle (`clore`) ou une écriture qui garde la vie (`ecrireVivant`).
     */
    const surLeBloc = (state: RunState): Promise<boolean> => this.deps.runs.setStateSiEncoreSur(tenantId, run.id, run.currentNode ?? null, state, jeton);
    const clore = async (state: RunState): Promise<boolean> => {
      if (jeton !== null) return surLeBloc(state);
      await this.deps.runs.setState(run.id, state);
      return true;
    };
    const ecrireVivant = (state: RunState): Promise<boolean> => (jeton !== null ? surLeBloc(state) : this.ecrireSiVivant(tenantId, run.id, state));
    if (run.evenement !== null && !(await this.deps.parcoursEncoreVoulu(tenantId, run))) {
      // eslint-disable-next-line no-console
      console.log(`workflow ${run.workflowId}: parcours d’événement ${run.id} plus voulu pour ${waId}, clos au réveil`);
      await this.cloreSessionDuRun(tenantId, run.id, 'erreur');
      await clore({ currentNode: null, status: 'done' });
      return false;
    }
    // Lot 5 (jaune de 4a) : les gardes qui CLÔTURENT sans rien envoyer (graphe absent, plafond d'un parcours d'événement)
    // passent avant la reprise du fil : se clore ne demande pas de retirer le contact de la liste de l'agent de Meta.
    const graph = await grapheDuRun(run, () => this.deps.getGraph(run.workflowId, tenantId));
    if (!graph || !run.currentNode) {
      await this.cloreSessionDuRun(tenantId, run.id, 'erreur');
      await clore({ currentNode: null, status: 'done' });
      return false;
    }
    // 🔴 L'ATTENTE BORNÉE D'UN PARCOURS D'ÉVÉNEMENT (décision 29). Un bloc sans échéance propre ne peut s'être réveillé que
    // par le plafond : le parcours se clôt sans rien envoyer, et ne suit JAMAIS une flèche `timeout` (même laissée sur un
    // template sans délai, ce que `parseGraph` tolère).
    if (parEcheance && run.evenement !== null && !aUneEcheancePropre(graph.nodes.find((n) => n.id === run.currentNode))) {
      // eslint-disable-next-line no-console
      console.log(`workflow ${run.workflowId}: parcours d’événement ${run.id} clos au plafond d’attente pour ${waId}`);
      await this.cloreSessionDuRun(tenantId, run.id, 'erreur');
      await clore({ currentNode: null, status: 'done' });
      return false;
    }
    // Un parcours d'événement reprend le fil à l'agent de Meta (jamais à un opérateur, décision 20) ; un ordinaire est clos.
    const repris = !(await this.deps.mayAct(tenantId, waId))
      ? (run.evenement !== null ? await this.deps.reclaimControl(tenantId, waId, { saufOperateur: true }) : false)
      : true;
    if (repris === false || repris === 'operateur') {
      // eslint-disable-next-line no-console
      console.log(`workflow ${run.workflowId}: fil repris par un humain ou par MBA pendant l'attente, reprise annulée pour ${waId}`);
      await this.cloreSessionDuRun(tenantId, run.id, 'erreur');
      await clore({ currentNode: null, status: 'done' });
      return false;
    }
    // D'où repartir dépend de ce qui a expiré. Bloc Attente : le successeur (repasser sur l'attente la
    // rendormirait). Bloc Question, bloc template à délai ou agent : la sortie `timeout` et elle seule, car c'est la
    // réponse qui décide de la suite : `nextNode` enverrait un contact silencieux dans la branche du premier câblage venu.
    // Une échéance consommée sur un bloc agent est une inactivité. Les autres sorties de `resume` closent la
    // session en `erreur`, parce qu'elles tuent le parcours pour une autre raison que le silence du contact.
    if (parEcheance) await this.cloreSessionDuRun(tenantId, run.id, 'inactivite', SORTIE_TIMEOUT);
    const suite = parEcheance
      ? nextNodeByHandle(graph, run.currentNode, SORTIE_TIMEOUT)
      : nextNode(graph, run.currentNode);
    if (!suite) {
      // Sortie « pas de réponse » non câblée : le parcours s'arrête, et on rend la main à l'agent de Meta,
      // qu'une question ou un template à délai retenait, sinon il ne reprendrait jamais la parole.
      if (parEcheance) {
        // eslint-disable-next-line no-console
        console.log(`workflow ${run.workflowId}: pas de réponse dans le délai sur le bloc ${run.currentNode}, sortie « pas de réponse » non câblée -> parcours clos pour ${waId}`);
      }
      if (!(await clore({ currentNode: null, status: 'done' }))) return false;
      if (parEcheance) await this.rendreLaMainAMba(tenantId, waId);
      return false;
    }
    const ctx = await this.buildCtx(tenantId, waId, graph);
    const { actions, rest, canal: apresWalk } = await this.walkResolved(tenantId, waId, graph, suite, ctx, true, run.id, run.channel ?? 'whatsapp', garde, run.evenement !== null);
    if (run.evenement !== null && (actions.length > 0 || rest.status !== 'done')) await this.prendreLaMain(tenantId, waId, run.id);

    // Fenêtre de service fermée : on écarte les seuls messages de session (131047) et on applique le reste,
    // template compris, qui n'a pas besoin de la fenêtre.
    //
    // La fenêtre est une règle de Meta : un message rapide sur un parcours RCS part par `envoyerQuickEnRcs`,
    // sans fenêtre à respecter. Et le canal ne peut pas être lu une fois pour toutes : `apply` le fait muter
    // en cours de lot (un template ou un formulaire réussi ramène le parcours sur WhatsApp). On rejoue ici la
    // même mutation ordonnée, sinon on exempterait un envoi que Meta refuserait.
    const besoinsFenetre = new Set<WorkflowAction>();
    {
      let canalSimule = apresWalk;
      for (const e of actions) {
        const a = e.action;
        // Formulaire et question sont WhatsApp par nature (aucun équivalent RCS) : toujours soumis à la
        // fenêtre, quel que soit le canal simulé.
        if (a.kind === 'sendFlow' || a.kind === 'sendQuestion') besoinsFenetre.add(a);
        else if (a.kind === 'sendQuickMessage' && canalSimule !== 'rcs') besoinsFenetre.add(a);
        if (a.kind === 'sendTemplate' || a.kind === 'sendFlow') canalSimule = 'whatsapp';
      }
    }
    const aBesoinFenetre = (a: WorkflowAction): boolean => besoinsFenetre.has(a);
    // Le bloc agent exige la fenêtre alors qu'il ne produit aucune action : son premier message est un message
    // de session. Sans ce cas, « attente puis agent » réveillerait l'agent hors fenêtre (131047, modèle déjà
    // payé). On teste l'état réel de la fenêtre, jamais une déduction sur la durée de l'attente.
    const reveilleUnAgent = rest.status === 'agent_turn';
    let aExecuter = actions;
    let fenetreFermee = false;
    if (reveilleUnAgent || actions.some((e) => aBesoinFenetre(e.action))) {
      const ouverte = await this.deps.isWindowOpen(tenantId, waId);
      if (!ouverte) {
        fenetreFermee = true;
        aExecuter = actions.filter((e) => !aBesoinFenetre(e.action));
        // eslint-disable-next-line no-console
        console.error(`workflow ${run.workflowId}: fenêtre 24 h fermée à la reprise, message de session NON envoyé à ${waId}`);
      }
    }

    // Le numéro avant tout effet, comme au démarrage : l'exception remonte au balayage sans rien avoir fait, et le
    // parcours reste dû (bail de 15 minutes) jusqu'au paiement ou au « Relier ».
    if (envoieParWhatsApp(aExecuter, apresWalk)) await this.deps.verifierNumeroWhatsApp(tenantId);
    // `emitEvents` vrai : un réveil est unitaire (un contact, ici et maintenant), comme `advance`. Sinon
    // « attendre 1 jour puis poser le tag » ne déclencherait pas l'automation branchée sur ce tag. 🔴 Sauf l'échéance
    // « Pas de réponse » d'un parcours né d'un chemin de masse dont le contact n'a pas répondu (spec, décision 24) : tous
    // ses destinataires se réveillent ensemble, et chaque étiquette publierait un « tag ajouté » par destinataire. Le
    // réveil d'une Attente n'est pas visé : le couper changerait en silence un montage « Attente puis étiquette » qui
    // nourrit aujourd'hui une automation (relecture de 2a, point 3).
    const masseMuette = parEcheance && run.neEnMasse && (run.lastMessageId ?? null) === null;
    const { refus, partis, canal, refusDesBlocs } = await this.apply(tenantId, waId, aExecuter, run.exigeAccordMarketing, undefined, !masseMuette, run.workflowId, apresWalk, garde, run.evenement);
    // Un réveil n'a pas de message reçu : la ligne du journal n'en nomme aucun.
    const origine = { workflowId: run.workflowId, runId: run.id, messageId: null, graph };
    /**
     * La fenêtre fermée ne compte pas quand la garde marketing a refusé, sans rien de parti, un modèle placé AVANT tout
     * message qui l'exigeait : ces messages auraient été sautés avec lui (`apply` saute les envois qui suivent un
     * Marketing refusé). « Attendre, Marketing, message rapide » se clôt alors comme une reprise sans accord, sans
     * remplir « À traiter » (relecture du lot 3b). Le refus marketing étant le PREMIER refus et rien n'étant parti, le
     * modèle refusé est le premier envoi WhatsApp exécuté : un e-mail parti avant ne compte ni dans `partis` ni dans
     * `refus`, il est donc écarté. Un bloc agent réveillé vient après toutes les actions.
     */
    const premierEnvoi = aExecuter.findIndex((x) => EST_UN_ENVOI.has(x.action.kind) && x.action.kind !== 'sendEmail');
    const iFenetre = actions.findIndex((x) => aBesoinFenetre(x.action));
    const premierMessageDeSession = iFenetre === -1 ? actions.length : iFenetre;
    const fenetreSansObjet = estUnRefusDAccordMarketing(refus) && partis === 0 && premierEnvoi !== -1
      && premierMessageDeSession > actions.indexOf(aExecuter[premierEnvoi]!);
    // Un message du parcours n'a pas pu atteindre le contact : on clôt et on remonte à un humain. Ce qui
    // pouvait partir (template, tags) est déjà parti.
    if (fenetreFermee && !fenetreSansObjet) {
      // 🔴 Lot 5 (appel A4) : un parcours d'événement se CLÔT sans passer à l'équipe. Le client n'a pas répondu (le builder
      // a prévenu, décision 16), et « À traiter » se remplirait d'un client par panier ; la ligne du journal reste.
      const evenement = run.evenement !== null;
      if (!(await clore({ currentNode: null, status: evenement ? 'done' : 'inbox' }))) return false;
      // Au journal des échecs : le premier bloc que la fenêtre a retenu (le bloc agent quand il est seul en cause), une
      // ligne par contact plutôt qu'une par bloc retenu, la raison étant la même ; puis les refus de la partie exécutée.
      const premier = actions.find((x) => aBesoinFenetre(x.action));
      const retenu: RefusDeBloc | null = premier
        ? { nodeId: premier.nodeId, raison: FENETRE_FERMEE_AU_REVEIL }
        : rest.status === 'agent_turn' ? { nodeId: rest.nodeId, raison: FENETRE_FERMEE_AGENT } : null;
      // Un contact qui a dit STOP (ou bloqué) n'aurait rien reçu, fenêtre ouverte ou non : pas de ligne de fenêtre, et
      // surtout pas le conseil d'un modèle. `apply` n'a lu la garde que si la partie exécutée envoyait quelque chose,
      // d'où une lecture ici, sur ce seul chemin, au mieux : en panne, la ligne s'écrit.
      const seTait = refus === MOTIF_DESABONNE || await this.deps.estDesabonne(tenantId, waId).catch(() => false);
      await this.journaliserRefus(tenantId, waId, origine, [
        ...(retenu !== null && !seTait ? [retenu] : []),
        ...refusDesBlocs,
      ], 'arret');
      // Parcours d'événement : fin de parcours ordinaire, la main revient à l'agent de Meta, personne n'est prévenu.
      if (evenement) {
        await this.rendreLaMainAMba(tenantId, waId);
        return false;
      }
      // Aucun affectataire (aucun bloc « passer à un humain » atteint) et aucune escalade : c'est un réveil,
      // le contact n'attend rien à cet instant.
      await this.deps.escalateToHuman(tenantId, waId, null, false, run.workflowId, false);
      return false;
    }
    // Refus au réveil sans qu'aucun message ne parte : laisser le run en attente le ferait repartir au bloc
    // suivant dès que le contact écrirait, sur un message jamais vu. On clôt et on remonte à un humain.
    if (refus !== null) {
      // eslint-disable-next-line no-console
      console.error(`workflow ${run.workflowId}: envoi refusé à la reprise pour ${waId} : ${refus}`);
      if (partis === 0 && estUnRefusDAccordMarketing(refus)) {
        // 🔴 Sans accord marketing, rien de parti : le parcours se CLÔT, sans passer à l'équipe. Ce refus est une règle,
        // pas une panne, et un déclencheur de masse (un deal HubSpot sur une étape peuplée) remplirait « À traiter » de
        // contacts qui n'attendent rien. Fin de parcours ordinaire : la main revient à l'agent de Meta.
        if (!(await ecrireVivant({ currentNode: null, status: 'done' }))) return false;
        await this.rendreLaMainAMba(tenantId, waId);
        return false;
      }
      if (partis === 0) {
        // Garde de vivacité : remonter une conversation déjà remplacée mettrait un opérateur sur un parcours
        // abandonné.
        if (!(await ecrireVivant({ currentNode: null, status: 'inbox' }))) return false;
        await this.journaliserRefus(tenantId, waId, origine, refusDesBlocs, 'arret');
        // Sans bloc « passer à un humain » : pas d'affectataire (pot commun), et pas d'escalade au réveil
        // (voir `escalateToHuman`).
        await this.deps.escalateToHuman(tenantId, waId, null, false, run.workflowId, false);
        return false;
      }
    }
    // Seulement si le parcours vit encore : un autre chemin a pu le clore pendant nos envois, et écrire sans
    // regarder le ressusciterait avec son échéance.
    const etat = { ...plafonnerAttente(rest, restToState(rest, this.now()), run.evenement !== null, this.now()), channel: canal };
    if (!(await ecrireVivant(etat))) return false;
    // Un envoi refusé alors qu'un autre message de l'étape est parti : la raison va au journal.
    await this.journaliserRefus(tenantId, waId, origine, refusDesBlocs, 'partiel');
    await this.apresSommeil(tenantId, run.id, etat, canal, run.lastMessageId ?? null, graph);
    if (rest.status === 'inbox') {
      await this.deps.escalateToHuman(tenantId, waId, rest.assigneA ?? null, true, run.workflowId, false, rest.groupeA ?? null);
    }
    if (rest.status === 'done') await this.rendreLaMainAMba(tenantId, waId);
    // « Envoyer au MBA » au réveil, après l'écriture qui a clos ce parcours : jamais de second rendu.
    if (rest.status === 'vers_mba') await this.envoyerAuMba(tenantId, waId, run.workflowId);
    // Bloc agent atteint au réveil : ouvrir la session et enfiler le premier tour, après les sorties anticipées
    // ci-dessus, sinon on créerait une session vivante sur un run déjà clos.
    if (rest.status === 'agent_turn') {
      await this.demarrerTourAgent(tenantId, waId, { id: run.id, workflowId: run.workflowId }, graph, rest.nodeId);
    }
    // « Aller à » vers un autre scénario au réveil, après l'écriture qui a clos ce parcours. 🔴 La preuve de fenêtre est
    // l'état RÉEL de la fenêtre, jamais une déduction : une attente a passé, et le scénario d'arrivée qui ouvrirait par un
    // message de session sans elle est refusé par sa propre garde (`runFrom`), puis la conversation va à l'équipe.
    if (rest.status === 'aller_a') {
      await this.sauter(masseMuette ? 'aller_a_masse' : 'aller_a', tenantId, { waId, contactId: run.contactId ?? null },
        { workflowId: run.workflowId, graph, noeudId: rest.nodeId, runId: run.id }, rest.cible,
        { fenetreOuverte: await this.deps.isWindowOpen(tenantId, waId), sauts: 1, exigeAccordMarketing: run.exigeAccordMarketing, evenement: run.evenement });
    }
    return true;
  }

  /**
   * `demarrerTourAgent` : un parcours vient d'atteindre un bloc agent, on ouvre sa session et on enfile le
   * premier tour. Partagé par `resume` et `runFrom` ; `advance` ne l'utilise pas (la session existe déjà).
   *
   * On enfile après l'écriture de l'état du run, à l'inverse d'`advance` : le claim du réveil est un bail,
   * et un échec ferait rejouer tout `resume`, donc renvoyer les messages déjà partis. Risque résiduel
   * assumé : si l'enfilage échoue, le run attend sur le bloc sans job, et le message suivant du contact le
   * répare (`advance` retrouve la session par `byRun`). On perd le premier message de l'agent, pas de doublon.
   */
  /**
   * 🔴 L'ARRÊT COMMANDÉ DES PARCOURS D'ÉVÉNEMENT (lot 4, appelé au lot 5) : ceux d'une ORIGINE (une commande née du panier
   * arrête le parcours du panier, décision 4), d'un PRÉFIXE d'origine (lot 5 : une ligne éteinte, la boutique en pause,
   * les autres paniers d'un contact, décisions 15 et 33 ; un saut change le scénario du parcours, jamais son origine) ou
   * de SCÉNARIOS, avec leurs sessions d'agent. Rien n'est envoyé ni passé à l'équipe : le client n'attend rien de ces
   * parcours. Rend le nombre de parcours arrêtés.
   */
  async arreterParcours(
    tenantId: string,
    cible: { origine: string } | { prefixe: string; waId?: string } | { workflowIds: readonly string[] },
    motif: string,
  ): Promise<number> {
    const clos = 'origine' in cible
      ? await this.deps.runs.cloreParOrigine(tenantId, cible.origine)
      : 'prefixe' in cible
        ? await this.deps.runs.cloreParPrefixe(tenantId, cible.prefixe, cible.waId)
        : await this.deps.runs.cloreParScenarios(tenantId, cible.workflowIds);
    for (const id of clos) await this.cloreSessionDuRun(tenantId, id, 'erreur');
    if (clos.length > 0) {
      // eslint-disable-next-line no-console
      console.log(`parcours d’événement arrêtés pour l’espace ${tenantId} (${motif}) : ${clos.length}`);
    }
    return clos.length;
  }

  /**
   * Clôt la session d'agent d'un parcours qu'on tue ou qu'on fait sortir de son bloc agent, sur toutes les
   * sorties de `resume` qui tuent le run. Sans ça, la session resterait vivante pour toujours : l'index
   * partiel « une seule session vivante par parcours » la ferait réutiliser (`byRun ?? open`), tours et coût
   * déjà consommés, et l'agent serait muet. `byRun` ne rend que la session vivante.
   */
  private async cloreSessionDuRun(
    tenantId: string, runId: string, statut: AgentSessionStatus, sortie?: string,
  ): Promise<void> {
    if (!this.deps.agentSessions) return;
    const session = await this.deps.agentSessions.byRun(tenantId, runId);
    if (session) await this.deps.agentSessions.clore(tenantId, session.id, statut, sortie);
  }

  private async demarrerTourAgent(
    tenantId: string,
    waId: string,
    run: { id: string; workflowId: string },
    graph: WorkflowGraph,
    nodeId: string,
  ): Promise<void> {
    if (!this.deps.agentSessions) return;
    const noeud = graph.nodes.find((n) => n.id === nodeId);
    const agentId = String(noeud?.data.agentId ?? '').trim();
    if (!agentId) {
      // `walk` ne rend `agent_turn` que sur un bloc configuré : si on passe ici, le graphe a changé sous nos
      // pieds, et on ne crée pas de session vers un agent inexistant.
      // eslint-disable-next-line no-console
      console.error(`workflow ${run.workflowId}: bloc agent ${nodeId} sans agentId au démarrage du tour, aucun tour enfilé`);
      return;
    }
    // Une session vivante laissée par un passage précédent ferait lever `open` sur l'index partiel « une
    // seule session vivante par parcours » : on la réutilise.
    const session = (await this.deps.agentSessions.byRun(tenantId, run.id))
      ?? (await this.deps.agentSessions.open({ tenantId, runId: run.id, agentId, nodeId, waId }));
    await this.deps.enqueueAgentTurn({
      tenantId,
      runId: run.id,
      sessionId: session.id,
      workflowId: run.workflowId,
      nodeId,
      waId,
      raison: 'demarrage',
      tours: session.tours,
    });
  }

  /**
   * `walkResolved` : `walk` + résolution des blocs RCS. Sur un bloc `rcs_message`, le walk pur rend la main
   * (`rcs_send`) car la branche dépend d'un appel réseau (le numéro est-il joignable en RCS ?) : cette IO est
   * faite ici et nulle part ailleurs.
   *
   * Envoi réussi -> le run attend une réponse sur ce bloc, comme après un template. Non joignable, opt-out,
   * agent absent, bloc sans texte -> aucun envoi, on repart par la sortie « non joignable ». Sortie non
   * câblée -> parcours terminé, jamais la sortie « envoyé ». Les actions des walks successifs sont
   * accumulées : l'appelant les applique en un lot.
   */
  /** L'agent de Meta est-il le répondeur de ce contact ? Jamais d'un visiteur du site : il ne parle que sur WhatsApp. */
  private async mbaActif(tenantId: string, waId: string): Promise<boolean> {
    return !estAdresseDeVisiteur(waId) && this.deps.mbaActifPour(tenantId);
  }

  /**
   * Comment la marche traite un bloc qui n'offre aucun choix. 🔴 Le réglage de l'ESPACE, visiteur du site compris : un même
   * scénario passe par les mêmes blocs sur les deux canaux. À qui rendre la main ensuite est une autre question (`mbaActif`).
   */
  private async optionsDeMarche(tenantId: string, waId: string): Promise<Pick<WalkOptions, 'mbaActif' | 'sansAccuse'>> {
    return { mbaActif: await this.deps.mbaActifPour(tenantId), sansAccuse: estAdresseDeVisiteur(waId) };
  }

  /**
   * Range la réponse à un bloc Question dans le champ qu'il a choisi (spec du 2026-11-02). Une pièce acceptée : la
   * mention, notée d'abord avec son message, puis écrite dans le champ ; une ligne du menu : son titre, si la case est
   * cochée ; un texte écrit : le texte. Rien d'autre, et un fichier refusé ne touche pas au champ. N'échoue jamais vers
   * l'appelant : le contact doit avancer même si l'écriture manque. Le journal ne porte jamais la valeur, qui peut être
   * une donnée du contact.
   *
   * 🔴 La mention neuve est écrite dans le champ MÊME si sa note échoue (relecture du lot) : sinon le champ garderait la
   * mention d'une pièce plus ancienne, encore notée, et l'Appel API derrière « Fichier reçu » enverrait le lien de
   * l'ancienne pièce comme celui de la nouvelle. Écrite sans note, elle n'ouvre rien. Un fuseau illisible date en UTC.
   */
  private async rangerLaReponse(
    tenantId: string, waId: string, messageId: string, node: WorkflowNode, buttonPayload: string | null,
    entrant: EntrantAvance, piece: GenrePiece | null,
  ): Promise<void> {
    const { champ, rangerLigne } = reglagesQuestion(node);
    if (champ === null) return;
    const echec = (quoi: string, err: unknown): void => {
      // eslint-disable-next-line no-console
      console.warn(`workflow: réponse du bloc ${node.id} : ${quoi} pour ${waId} (champ « ${champ} »):`, messageDe(err));
    };
    try {
      if (piece !== null) {
        const fuseau = await this.deps.fuseau(tenantId).catch((err: unknown) => { echec('fuseau illisible, mention datée en UTC', err); return 'UTC'; });
        const mention = mentionDePiece(new Date(this.now()), fuseau, piece);
        await this.deps.piecesQuestion.noter(tenantId, waId, champ, messageId, mention)
          .catch((err: unknown) => { echec('pièce NON notée, la mention écrite n’ouvrira rien', err); });
        await this.deps.setField(tenantId, waId, champ, mention);
        return;
      }
      if (typeof buttonPayload === 'string' && buttonPayload.startsWith('row:')) {
        const ligne = rangerLigne ? questionRows(node)[Number(buttonPayload.slice(4))] : undefined;
        if (ligne !== undefined && ligne.title !== '') await this.deps.setField(tenantId, waId, champ, ligne.title);
        return;
      }
      if (buttonPayload === null && typeof entrant.texte === 'string' && entrant.texte.trim() !== '') {
        await this.deps.setField(tenantId, waId, champ, entrant.texte);
      }
    } catch (err) {
      echec('réponse NON rangée', err);
    }
  }

  /**
   * Rend le fil à l'agent de Meta, sans jamais faire échouer le parcours qui l'appelle. Un release raté
   * laisse le fil à nous (l'agent reste muet, ce qui se voit dans l'Inbox), alors qu'une exception remontée
   * ferait échouer un envoi déjà parti.
   */
  private async rendreLaMainAMba(tenantId: string, waId: string, opts: { transmettre?: string } = {}): Promise<void> {
    if (!(await this.mbaActif(tenantId, waId))) {
      // Aucun appel Meta si l'agent n'est pas le répondeur (éteint, ou en veille, RC6). Le message « à côté », lui, va au
      // répondeur du mode (lot 5, RC6) ; sans message, le fil reste aux robots, et c'est le prochain message du contact
      // qui relance le répondeur.
      if (opts.transmettre !== undefined) {
        try {
          await this.deps.confierAuRepondeur(tenantId, waId, opts.transmettre);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error(`message hors parcours non confié au répondeur pour ${waId}:`, messageDe(err));
        }
      }
      return;
    }
    try {
      await this.deps.releaseToMba(tenantId, waId);
      // Après le release, jamais avant : tant que nous tenons le fil, l'agent de Meta n'a pas la parole.
      if (opts.transmettre !== undefined) {
        await this.deps.transmettreHorsParcours(tenantId, waId, opts.transmettre);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`release vers MBA ignoré pour ${waId}:`, messageDe(err));
    }
  }

  /**
   * Le bloc « Envoyer au MBA » (RC6), sans jamais faire échouer le parcours qui l'appelle : il est déjà clos, et ses
   * envois déjà partis. Un échec est journalisé ; la conversation reste où le contrôle du fil l'a laissée.
   */
  private async envoyerAuMba(tenantId: string, waId: string, workflowId: string): Promise<void> {
    try {
      await this.deps.confierAuMbaParLeBloc(tenantId, waId, workflowId);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`bloc « Envoyer au MBA » en échec pour ${waId} (${workflowId}):`, messageDe(err));
    }
  }

  private async walkResolved(
    tenantId: string,
    waId: string,
    graph: WorkflowGraph,
    startNodeId: string,
    ctx: EvalContext | undefined,
    /**
     * S'endormir après un Appel API ou une Fonction JS qui range un champ (`attendreLesAppels` de `walk`). Requis : FAUX pour
     * un démarrage de MASSE (campagne, workflow HubSpot, bloc de l'agent de Meta), dont la reprise perdrait les variables
     * du modèle d'ouverture, son exemption d'accord marketing et la règle « aucun chemin de masse n'émet ».
     */
    attendreLesAppels: boolean,
    sendKey: string,
    /** Canal courant à l'entrée. Un envoi RCS réussi bascule le parcours sur `rcs` pour la suite. */
    canalEntrant: RunChannel = 'whatsapp',
    /** Même garde que dans `apply` : ce parcours envoie du RCS en ligne, il n'est pas qu'un calcul. */
    garde?: GardeDuTour,
    /** Le parcours d'un événement (lot 4, décision 29) : une étape sans choix ne le retient pas. */
    evenement = false,
  ): Promise<{ actions: WalkStep[]; rest: WalkRest; canal: RunChannel }> {
    const actions: WalkStep[] = [];
    let canal: RunChannel = canalEntrant;
    let depart = startNodeId;
    for (let i = 0; i < MAX_RCS_ENCHAINES; i++) {
      // `attendreLesAppels` : ce chemin sait reprendre un parcours endormi (réveil court), donc une Condition qui suit un
      // Appel API ou une Fonction JS lira la valeur rangée, pas celle d'avant l'appel (plan `2026-11-11-appel-api-puis-condition.md`).
      const r = walk(graph, depart, ctx, { ...await this.optionsDeMarche(tenantId, waId), attendreLesAppels, evenement });
      actions.push(...r.actions);
      if (r.rest.status !== 'rcs_send') return { actions, rest: r.rest, canal };

      const nodeId = r.rest.nodeId;
      const brut = rcsOutboundOf(graph.nodes.find((n) => n.id === nodeId));
      const agentId = await this.deps.rcs.agentIdFor(tenantId);
      let envoye = false;
      // Ce parcours envoie, jusqu'à `MAX_RCS_ENCHAINES` messages d'affilée sans repasser par l'appelant : une
      // garde posée seulement dans `apply` laisserait passer le chemin RCS.
      const perduAvantRcs = garde?.perduPourquoi() ?? null;
      if (perduAvantRcs !== null) {
        // eslint-disable-next-line no-console
        console.warn(`rcs: envoi INTERROMPU pour ${waId} au bloc ${nodeId} (${perduAvantRcs})`);
        return { actions, rest: r.rest, canal };
      }
      if (agentId && brut) {
        // Variables `{{prenom}}` du contact, lues seulement si le message en porte.
        const msg = this.deps.rcs.varsFor && aDesVariables(brut)
          ? appliquerVariables(brut, await this.deps.rcs.varsFor(tenantId, waId))
          : brut;
        const jeton = await this.jetonRcs(tenantId, waId, msg);
        // On revérifie ici : `varsFor` et `jetonRcs` sont deux requêtes pendant lesquelles le bail a pu expirer.
        // Une garde se pose immédiatement avant l'effet, pas avant le travail qui le précède.
        const perduAvantEnvoi = garde?.perduPourquoi() ?? null;
        if (perduAvantEnvoi !== null) {
          // eslint-disable-next-line no-console
          console.warn(`rcs: envoi INTERROMPU pour ${waId} au bloc ${nodeId} (${perduAvantEnvoi})`);
          return { actions, rest: r.rest, canal };
        }
        const out = await this.deps.rcs.sender.sendTo(tenantId, agentId, waId, msg, `${sendKey}:${nodeId}`, jeton);
        envoye = !('skipped' in out);
        if (!('skipped' in out)) await this.journaliserRcs(tenantId, waId, msg, out.messageId);
      }
      // Le parcours bascule sur RCS seulement si le message est vraiment parti : un envoi sauté (désabonné,
      // agent absent) part au repli WhatsApp, et le canal suit ce que le contact a reçu.
      if (envoye) {
        canal = 'rcs';
        return { actions, rest: { status: 'waiting', nodeId }, canal };
      }

      const repli = nextNodeByHandle(graph, nodeId, 'unreachable');
      if (!repli) return { actions, rest: { status: 'done' }, canal };
      depart = repli;
    }
    return { actions, rest: { status: 'done' }, canal };
  }

  /**
   * Après l'écriture RÉUSSIE d'un état, et seulement elle : si c'est une pause de moins d'une minute, le réveil court,
   * puis « en train d'écrire… » sur le message du contact. Armé sur une écriture refusée, le réveil reprendrait un
   * parcours clos (la réclamation le refuserait, mais l'indicateur, lui, serait déjà parti). L'appel à Meta n'est pas
   * attendu : sa latence ne rallonge ni la pause ni le traitement en cours.
   *
   * L'indicateur, qui marque aussi le message comme lu, ne part qu'à l'entrée d'une pause EN SECONDES (décision de
   * Julien du 2026-10-17), sur WhatsApp, et sur un vrai identifiant de message WhatsApp (`wamid.`) : `last_message_id`
   * porte aussi l'identifiant synthétique d'une sortie d'agent et ceux du RCS, que Meta refuserait. Une seule fois par
   * pause : il s'éteint à notre message suivant, ou au bout de 25 s.
   */
  private async apresSommeil(
    tenantId: string, runId: string, state: RunState, canal: RunChannel, messageEntrant: string | null, graph: WorkflowGraph,
  ): Promise<void> {
    if (state.status !== 'sleeping' || !state.resumeAt) return;
    const maintenant = this.now();
    if (state.resumeAt.getTime() - maintenant >= REVEIL_COURT_MAX_MS) return;
    this.deps.reveilCourt.armer(tenantId, runId, state.resumeAt, maintenant);
    const pause = graph.nodes.find((x) => x.id === state.currentNode);
    if (!pause || !pauseEnSecondes(pause) || canal !== 'whatsapp' || !messageEntrant?.startsWith('wamid.')) return;
    // NON attendu : ce chemin tourne souvent dans le traitement d'un message entrant, dont la file n'a que trois places
    // pour tous les espaces. Un Meta lent y retiendrait une place pour un simple agrément.
    void Promise.resolve()
      .then(() => this.deps.signalerSaisie(tenantId, messageEntrant))
      .catch((err: unknown) => {
        // eslint-disable-next-line no-console
        console.warn(`workflow: « en train d'écrire » refusé pour le parcours ${runId} : ${messageDe(err)}`);
      });
  }

  /**
   * 🔴 UN CLIC SUR UN ANCIEN MESSAGE N'EST PAS UN BOUTON DU BLOC COURANT (relecture de 2a, point 2, démontré). Les sorties
   * d'un bloc sont positionnelles (`btn:<i>`, `card:<c>:btn:<b>`, `row:<i>`) : taper « Je finalise » sur le PREMIER
   * template, une fois la relance partie, arrivait comme `btn:0` et prenait la branche du premier bouton de la relance
   * (pire cas : une branche qui désabonne, écrite sur un clic mal attribué). Le message cité par le clic est retrouvé
   * dans les mesures des blocs : envoyé par un AUTRE bloc que celui où le parcours attend, le clic se lit comme une
   * réponse écrite (la sortie libre, comme sur un bloc Formulaire). Message inconnu (envoyé avant que la mesure ne porte
   * l'identifiant, par un autre chemin, ou lecture en panne) : le comportement d'avant.
   */
  private boutonDuBlocCourant(
    run: { workflowId: string; currentNode: string | null }, bouton: string | null, origine: BlocDuMessage | null,
  ): string | null {
    if (origine === null || (origine.workflowId === run.workflowId && origine.nodeId === run.currentNode)) return bouton;
    // eslint-disable-next-line no-console
    console.log(`workflow ${run.workflowId}: clic « ${bouton ?? 'null'} » sur un message du bloc ${origine.nodeId}, le parcours attend sur ${run.currentNode ?? 'null'} : lu comme une réponse écrite`);
    return null;
  }

  /**
   * Le bloc qui a envoyé le message qu'un clic cite (`btn:`, `card:`, `row:`), lu UNE fois par avance dans les mesures des
   * blocs. `null` hors d'un clic, pour un message inconnu (envoyé avant que la mesure ne porte l'identifiant, ou par un
   * autre chemin) ou une lecture en panne : le comportement d'avant.
   */
  private async blocDuClic(
    tenantId: string, bouton: string | null, messageCite: string | undefined, vise?: BlocDuMessage,
  ): Promise<BlocDuMessage | null> {
    if (vise) return vise;
    if (bouton === null || messageCite === undefined || !/^(btn:|card:|row:)/.test(bouton)) return null;
    return this.deps.blocDuMessage(tenantId, messageCite).catch(() => null);
  }

  /**
   * Le parcours qu'un clic vise (lot 4) : celui qui attend sur le bloc du message cité, quand ce n'est pas le plus récent
   * (un parcours d'événement et un ordinaire qui coexiste attendent ensemble, décision 21). Hors d'un clic sur un message
   * connu, le plus récent, comme avant.
   */
  private async parcoursDuClic(
    tenantId: string, waId: string, run: WorkflowRunRow, origine: BlocDuMessage | null,
  ): Promise<WorkflowRunRow> {
    if (origine === null || (origine.workflowId === run.workflowId && origine.nodeId === run.currentNode)) return run;
    return (await this.deps.runs.findWaitingSurBloc(tenantId, waId, origine.workflowId, origine.nodeId)) ?? run;
  }

  /**
   * 🔴 UN PARCOURS D'ÉVÉNEMENT NE REÇOIT UN CLIC QUE SUR SON MESSAGE (lot 5, relecture de 4b). Le clic cite un message d'un
   * bloc d'un AUTRE scénario (« commande expédiée » pendant que « commande payée » attend) : lu comme une réponse écrite, il
   * clôturait le parcours (décision 22). Il cite le premier message d'un événement FRÈRE, envoyé par le même bloc de départ
   * mais dont le parcours n'est pas né (place prise) : il prenait la branche de ce parcours-ci, avec l'ancien lien de
   * panier. Dans les deux cas le message n'est pas pour lui : l'avance le rend à la remise, et le parcours continue
   * d'attendre. Un parcours ordinaire, un message inconnu ou un parcours né avant le lot 5 (sans `messageId`) : comme avant.
   */
  private clicPasPourLeParcours(run: WorkflowRunRow, origine: BlocDuMessage | null, messageCite: string | undefined): boolean {
    if (run.evenement === null || origine === null) return false;
    if (origine.workflowId !== run.workflowId) return true;
    const { messageId, noeudDepart } = run.evenement;
    return messageId !== undefined && noeudDepart !== undefined && origine.nodeId === noeudDepart && messageCite !== messageId;
  }

  /**
   * Un parcours d'événement reprend la main (lot 4, décision 21) : les autres parcours actifs du contact (le répondeur qui
   * a coexisté pendant son sommeil) sont clos, avec leurs sessions d'agent.
   */
  private async prendreLaMain(tenantId: string, waId: string, runId: string): Promise<void> {
    const autres = await this.deps.runs.cloreAutresActifs(tenantId, waId, runId);
    for (const id of autres) await this.cloreSessionDuRun(tenantId, id, 'erreur');
    if (autres.length > 0) {
      // eslint-disable-next-line no-console
      console.log(`parcours d’événement ${runId} : ${autres.length} parcours clos pour ${waId}, il reprend la main`);
    }
  }

  /**
   * Écrit l'état d'un parcours en reprise d'une Attente, seulement s'il vit encore (`ecrireVivant` dans `reprendre`).
   * La reprise d'une échéance écrit, elle, par `setStateSiEncoreSur` avec le jeton du tour.
   */
  private async ecrireSiVivant(tenantId: string, runId: string, state: RunState): Promise<boolean> {
    const vivant = await this.deps.runs.setStateSiVivant(tenantId, runId, state);
    if (!vivant) {
      // eslint-disable-next-line no-console
      console.log(`workflow: parcours ${runId} clos pendant sa reprise, etat non reecrit (il a ete remplace)`);
    }
    return vivant;
  }

  /**
   * Le saut d'un bloc « Aller à » vers un AUTRE scénario (RC5). Le même scénario ne passe jamais ici : `walk` y suit le
   * saut dans le même enchaînement.
   *
   * 🔴 L'APPELANT A DÉJÀ CLOS LE PARCOURS D'ORIGINE (son état est écrit en `done`, ou son démarrage n'en a créé aucun)
   * et appliqué ses actions : ce qui suit ne peut ni renvoyer un message déjà parti, ni laisser deux parcours vivants
   * nés du même (un saut d'un parcours d'événement emporte l'événement : le parcours d'arrivée prend sa place unique).
   * Le parcours d'arrivée démarre SUR le bloc visé, par `demarrer` et donc par toutes les gardes de `runFrom` (fil,
   * fenêtre, numéro, désabonnement), avec le type `aller_a` (ou `aller_a_masse` depuis une campagne).
   *
   * 🔴 LA GARDE ANTI-BOUCLE ENTRE SCÉNARIOS : `depart.sauts` compte les sauts enchaînés sans pause, il voyage dans le
   * départ du parcours d'arrivée (un appel direct, aucune file entre les deux), et repart à 1 après chaque pause.
   * Au-delà de `MAX_SAUTS_SANS_PAUSE`, rien ne démarre.
   *
   * Un saut qui n'a pas lieu (boucle, aucune cible, cible disparue ou d'un autre espace, scénario d'arrivée qui refuse
   * de démarrer, panne) est un trou de montage, comme un bouton qui ne mène nulle part : le contact attendait une suite.
   * Il est écrit au journal des échecs, et la conversation passe à l'équipe (sans escalade : rien ne dit que le contact
   * attend à cet instant, même règle que les échecs de réveil). Rend `true`, ou la raison. Le démarrage qui a franchi
   * le saut, lui, a bien eu lieu : `runFrom` rend `true` dans les deux cas, la suite étant l'affaire du saut.
   */
  private async sauter(
    type: 'aller_a' | 'aller_a_masse',
    tenantId: string,
    contact: { waId: string; contactId: string | null },
    origine: { workflowId: string; graph: WorkflowGraph; noeudId: string; runId: string | null },
    cible: string,
    /** `exigeAccordMarketing` : la garde marketing du parcours d'origine, que le parcours d'arrivée hérite. */
    depart: { fenetreOuverte: boolean; sauts: number; messageDeclencheur?: string; exigeAccordMarketing: boolean; evenement: EvenementDuParcours | null },
  ): Promise<StartOutcome> {
    const bloc = origine.graph.nodes.find((n) => n.id === origine.noeudId);
    const nom = bloc ? nomDuBloc(bloc) : origine.noeudId;
    const echouer = async (raison: string): Promise<string> => {
      // eslint-disable-next-line no-console
      console.error(`workflow ${origine.workflowId}: « Aller à » NON franchi pour ${contact.waId} : ${raison}`);
      try {
        await this.deps.journaliserEchec({
          tenantId, waId: contact.waId, workflowId: origine.workflowId, runId: origine.runId,
          messageId: depart.messageDeclencheur ?? null, erreur: raison,
        });
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`journal de l’échec de saut ignoré pour ${contact.waId}:`, messageDe(err));
      }
      await this.deps.escalateToHuman(tenantId, contact.waId, null, false, origine.workflowId, false);
      return raison;
    };
    if (depart.sauts > MAX_SAUTS_SANS_PAUSE) {
      return echouer(`plus de ${MAX_SAUTS_SANS_PAUSE} « Aller à » enchaînés sans pause, arrêtés au bloc « ${nom} » : une boucle entre scénarios, la conversation passe à l’équipe`);
    }
    if (cible === '') return echouer(`le bloc « ${nom} » ne vise aucun bloc`);
    let arrivee: { workflowId: string; nodeId: string; graph: WorkflowGraph } | null;
    try {
      arrivee = await this.deps.resoudreBloc(tenantId, cible, origine.workflowId);
    } catch (err) {
      return echouer(`la cible du bloc « ${nom} » n’a pas pu être lue (${messageDe(err)})`);
    }
    // Une cible de ce même scénario absente du graphe joué (bloc supprimé, ou un test qui joue un brouillon où il n'est
    // plus) : on ne va pas la chercher dans une autre version du scénario.
    if (!arrivee || arrivee.workflowId === origine.workflowId) {
      return echouer(`le bloc « ${nom} » vise un bloc qui n’existe plus (${cible})`);
    }
    let issue: StartOutcome;
    try {
      issue = await this.demarrer(type, tenantId, arrivee.workflowId, arrivee.graph, contact, {
        depuis: 'saut', noeudId: arrivee.nodeId, fenetreOuverte: depart.fenetreOuverte, sauts: depart.sauts,
        exigeAccordMarketing: depart.exigeAccordMarketing, evenement: depart.evenement,
        ...(depart.messageDeclencheur !== undefined ? { messageDeclencheur: depart.messageDeclencheur } : {}),
      });
    } catch (err) {
      return echouer(`le saut du bloc « ${nom} » a échoué (${messageDe(err)})`);
    }
    /**
     * Le scénario d'arrivée ouvre par un Marketing que la garde héritée refuse : une RÈGLE, pas un trou de montage. Comme à
     * une reprise, le contact n'est pas passé à l'équipe (un déclencheur de masse remplirait « À traiter ») et le saut
     * n'entre pas au journal des échecs ; la main revient à l'agent de Meta, comme à une fin de parcours.
     */
    if (typeof issue === 'string' && estUnRefusDAccordMarketing(issue)) {
      // eslint-disable-next-line no-console
      console.log(`workflow ${origine.workflowId}: « Aller à » du bloc « ${nom} » non franchi : ${issue}`);
      await this.rendreLaMainAMba(tenantId, contact.waId);
      return issue;
    }
    if (issue !== true) return echouer(`le saut du bloc « ${nom} » n’a pas démarré le scénario visé : ${issue}`);
    return true;
  }

  /**
   * Les gardes d'un parcours d'événement qui naît (départ `deja_envoye`, lot 4), toutes en LECTURE : la place unique du
   * contact (décision 21) ; le bloc, encore un template qui envoie CE modèle dans CETTE langue (sinon ses boutons ne sont
   * plus ceux du message reçu, et un clic prendrait la mauvaise branche) ; une suite au moins (sans flèche, il n'y a rien
   * à poursuivre). `null` = il peut naître.
   */
  private async gardesDuBlocDejaEnvoye(
    tenantId: string, graph: WorkflowGraph, waId: string, noeudId: string, modele: { nom: string; langue: string },
    evenement: EvenementDuParcours | null | undefined,
  ): Promise<string | null> {
    // 🔴 Relecture de 5a (jaune 5) : un événement illisible et une origine déjà née se refusent ICI, avant la reprise du
    // fil et la suite synchrone d'un premier bloc sans choix ; `start` garde le même prédicat contre une course.
    if (!evenement || !evenementValide(evenement)) return REFUS_EVENEMENT_INVALIDE;
    if (await this.deps.runs.evenementDejaNe(tenantId, waId, evenement.origine)) return REFUS_DEJA_NE;
    if ((await this.deps.runs.parcoursDEvenementActif(tenantId, waId)) !== null) return REFUS_EVENEMENT_EN_COURS;
    const bloc = graph.nodes.find((n) => n.id === noeudId);
    if (!bloc || bloc.type !== 'template') return 'le bloc envoyé n’est plus un bloc template du scénario : aucun parcours';
    // Le bloc se lit comme `actionOf` l'envoie (nom sans ses espaces, langue absente lue « fr ») : sinon un bloc sans langue
    // ne ferait jamais naître de parcours, sans rien dire (relecture de 4a, point 2).
    if (String(bloc.data.templateName ?? '').trim() !== modele.nom || String(bloc.data.language ?? 'fr') !== modele.langue) {
      return 'le bloc n’envoie plus le template parti : aucun parcours, ses boutons ne mèneraient plus aux bonnes branches';
    }
    if (!graph.edges.some((e) => e.source === noeudId)) return 'le bloc envoyé n’a pas de suite : aucun parcours';
    return null;
  }

  /**
   * Corps commun des démarrages : parcourt depuis `startNodeId`, applique les actions, persiste l'état (sauf
   * 100 % synchrone -> done). Ses réglages viennent de la POLITIQUE du type de lancement
   * (`POLITIQUE_DE_LANCEMENT`, `src/workflow/lancements.ts`), jamais d'un appelant : seul `demarrer` l'appelle.
   *
   * `opts.fenetreLevee` est la seule façon de lever la garde fenêtre 24 h, et elle se calcule sur la politique
   * (`fenetreLevee`, même module) : un entrant récent qui prouve la fenêtre, un bloc dont l'appelant a vérifié la
   * fenêtre (cible node de /v1/sends, bloc de l'agent de Meta), un lien de test. La campagne à scénario la garde :
   * ne jamais l'inverser.
   *
   * Rend la raison lisible quand le run n'a pas démarré (bloc de départ absent, fil tenu par un humain ou MBA,
   * message de session hors fenêtre), pour que la campagne ne compte pas « envoyé » un destinataire qui n'a
   * rien reçu. `true` = le parcours a été appliqué.
   */
  private async runFrom(
    tenantId: string,
    workflowId: string,
    graph: WorkflowGraph,
    contact: { waId: string; contactId: string | null },
    startNodeId: string,
    opts: {
      politique: PolitiqueDeLancement; fenetreLevee: boolean; firstTemplateParams?: string[]; messageDeclencheur?: string;
      /** Combien d'« Aller à » ont mené ici sans pause (départ `saut`), 0 pour tout autre démarrage. */
      sauts?: number;
      /** La garde marketing de ce parcours (`accordMarketingExige`), appliquée ici puis figée dans le parcours. */
      exigeAccordMarketing: boolean;
      /** Le modèle d'ouverture part sans elle (`ouvertureExemptee`) ; jamais figé, une reprise n'a pas d'ouverture. */
      exempterOuverture?: boolean;
      /**
       * Départ `deja_envoye` (lot 4) : le bloc de départ est le template que le moteur de campagne vient d'envoyer, accepté
       * par Meta. Il n'est pas rejoué, et `modele` est ce qui est parti (le bloc doit l'envoyer encore).
       */
      dejaEnvoye?: { modele: { nom: string; langue: string } };
      /** L'événement du parcours qui naît (départ `deja_envoye`, ou saut depuis un parcours d'événement), figé dans le parcours. */
      evenement?: EvenementDuParcours | null;
    },
  ): Promise<StartOutcome> {
    const { politique } = opts;
    // 🔴 LE PARCOURS D'ÉVÉNEMENT (lot 4, décisions 3, 21 et 28). Ces gardes ne font que LIRE, avant toute reprise du fil :
    // un démarrage qui cède, ou un parcours d'événement qui n'a pas sa place, n'écrit rien.
    if (opts.dejaEnvoye) {
      const refus = await this.gardesDuBlocDejaEnvoye(tenantId, graph, contact.waId, startNodeId, opts.dejaEnvoye.modele, opts.evenement);
      if (refus !== null) {
        // eslint-disable-next-line no-console
        console.log(`workflow ${workflowId}: parcours d’événement non né pour ${contact.waId} : ${refus}`);
        return refus;
      }
    } else if (politique.devantUnEvenement === 'cede' && (await this.deps.runs.parcoursDEvenementActif(tenantId, contact.waId)) !== null) {
      // eslint-disable-next-line no-console
      console.log(`workflow ${workflowId}: un parcours d’événement tient ${contact.waId}, ce démarrage lui cède la place`);
      return REFUS_EVENEMENT_EN_COURS;
    }
    // Un scénario n'écrit jamais dans un fil détenu par un opérateur ou par MBA, sinon les deux écriraient au
    // client. Une reprise (`oui`, `sauf_operateur`) : le déclencheur est lui-même le geste explicite (un opérateur
    // qui lance une campagne ou un scénario depuis l'Inbox, un contact qui clique un bouton de chaîne), et on
    // reprend la main pour l'app, sinon le scénario se bloquerait à la première réponse. Refusée à l'automation
    // ordinaire (`non`) : un mot-clé écraserait l'opérateur qui répond. Gardé dans les deux sens par
    // `tests/workflow-lancements.test.ts`. `sauf_operateur` (la publicité, le widget) : le clic du client reprend
    // le fil à l'agent de Meta, jamais à un opérateur qui le tient ; c'est le client qui déclenche, pas l'équipe.
    /**
     * 🔴 LE STATUT DE LA CONVERSATION SE LIT AVANT LA REPRISE : elle lève « En attente » et sort la conversation d'« À
     * traiter », donc une Condition qui écarte ces contacts les laisserait tous passer, modèle facturé compris. Rien
     * d'autre du contexte ne dépend de la reprise (la fiche, les réglages, les messages). Seulement si le graphe teste ce
     * critère : ailleurs, ni l'ordre ni le nombre de lectures ne bougent.
     */
    const contexteAvantReprise = politique.reprise !== 'non' && besoinsDesConditions(graph).statutsConversation;
    const ctxAvant = contexteAvantReprise ? await this.buildCtx(tenantId, contact.waId, graph) : undefined;
    if (politique.reprise !== 'non') {
      const reprise = await this.deps.reclaimControl(tenantId, contact.waId, { saufOperateur: politique.reprise === 'sauf_operateur' });
      if (reprise === 'operateur') {
        // eslint-disable-next-line no-console
        console.log(`workflow ${workflowId}: fil tenu par un opérateur, run non démarré pour ${contact.waId}`);
        // Lot 5 (jaune de 4a) : la naissance d'un parcours d'événement n'est pas déclenchée par le contact, et sa raison va
        // dans Campagnes (`campaign_recipients.error`) : elle le dit autrement (décision 20 : le premier message est parti).
        return opts.dejaEnvoye !== undefined
          ? 'la conversation est tenue par un opérateur : le premier message est parti, sa suite ne démarre pas (décision 20).'
          : REFUS_FIL_TENU_OPERATEUR;
      }
      // Une reprise qui échoue arrête le démarrage : sinon l'agent de Meta, qui a ce contact sur sa liste, répondrait
      // à la place du scénario. La raison remonte jusqu'au destinataire (`campaign_recipients.error`).
      if (reprise === false) {
        // eslint-disable-next-line no-console
        console.warn(`workflow ${workflowId}: contact ${contact.waId} NON retiré de la liste de l'agent de Meta, run non démarré`);
        return REFUS_MBA_NON_RETIRE;
      }
    } else if (!(await this.deps.mayAct(tenantId, contact.waId))) {
      // eslint-disable-next-line no-console
      console.log(`workflow ${workflowId}: fil détenu par un humain ou par MBA, run non démarré pour ${contact.waId}`);
      return REFUS_FIL_TENU_AUTOMATIQUE;
    }
    // Bloc de départ absent du graphe (supprimé entre-temps) : `walk` rendrait un `done` vide, indiscernable
    // d'un parcours réussi sans action. On le signale, sinon la campagne compterait « envoyé ».
    if (!graph.nodes.some((n) => n.id === startNodeId)) {
      // eslint-disable-next-line no-console
      console.error(`workflow ${workflowId}: bloc de départ ${startNodeId} introuvable, run non démarré pour ${contact.waId}`);
      // Sans parler de campagne : le lien de test d'un scénario, permanent, peut aussi désigner un bloc
      // supprimé depuis.
      return 'le bloc de départ n’existe plus dans le scénario';
    }
    const ctx = contexteAvantReprise ? ctxAvant : await this.buildCtx(tenantId, contact.waId, graph);
    // `sendKey` aléatoire : le run n'existe pas encore en base. Ce qui protège d'un double envoi ici, c'est le
    // claim atomique du destinataire côté campagne, pas l'idempotence RBM.
    const { actions: marchees, rest, canal: apresWalk } = await this.walkResolved(tenantId, contact.waId, graph, startNodeId, ctx, opts.politique.publieLesEtiquettes, randomUUID(),
      canalDuFil(contact.waId), undefined, (opts.evenement ?? null) !== null);
    // Départ `deja_envoye` : le template du bloc de départ est DÉJÀ parti (le moteur de campagne l'a envoyé, Meta l'a
    // accepté) ; seule sa suite part d'ici.
    const actions = opts.dejaEnvoye ? sansLEnvoiDuBloc(marchees, startNodeId) : marchees;
    // Garde fenêtre 24 h : sans `fenetreLevee`, un message de session en ouverture serait rejeté par Meta
    // (131047). `POST /campaigns` refuse déjà un tel scénario ; ceci est le filet à l'exécution. Le bloc agent
    // ne produit aucune action mais écrit du texte libre : on teste aussi le repos, sinon l'agent enverrait hors
    // fenêtre après que le modèle a été payé. Le chat du site n'a pas de fenêtre : on écrit à un visiteur quand on veut.
    const ouvreParUnAgent = rest.status === 'agent_turn';
    if (!opts.fenetreLevee && !estAdresseDeVisiteur(contact.waId) && (ouvreParUnAgent || actions.some((e) => e.action.kind === 'sendFlow' || e.action.kind === 'sendQuickMessage' || e.action.kind === 'sendQuestion'))) {
      // eslint-disable-next-line no-console
      console.error(`workflow ${workflowId}: ouverture par un message de session (flow/message rapide/question/agent) hors fenêtre 24 h, run non démarré pour ${contact.waId}`);
      return ouvreParUnAgent
        ? "le scénario ouvre par un agent IA, qui écrit du texte libre : impossible hors de la fenêtre de 24 h"
        : "le scénario ouvre par un message rapide, une question ou un formulaire, impossible hors de la fenêtre de 24 h";
    }
    /**
     * Le numéro délié se vérifie ici, avant tout effet, dès que le parcours doit envoyer par WhatsApp : sinon
     * l'e-mail et l'appel API placés avant partiraient, l'envoi buterait, et au « Relier » le parcours
     * repartirait de zéro, e-mail compris. L'exception remonte telle quelle (campagne et automation la
     * traitent).
     *
     * Restent possibles avant ce point : un bloc RCS envoyé par `walkResolved` (aucun envoi WhatsApp ne le suit
     * dans cette liste) et la reprise du fil par `reclaimControl` (rien d'écrit au contact). Et la garde est en
     * cache 5 s par process : un « Délier » entre cette vérification et un envoi plus loin laisse partir les
     * envois d'avant.
     */
    if (envoieParWhatsApp(actions, apresWalk)) {
      await this.deps.verifierNumeroWhatsApp(tenantId);
    }
    const { refus, partis, canal, refusCredit } = await this.apply(tenantId, contact.waId, actions, opts.exigeAccordMarketing && opts.exempterOuverture === true ? 'sauf_ouverture' : opts.exigeAccordMarketing, opts.firstTemplateParams, politique.publieLesEtiquettes, workflowId, apresWalk, undefined, opts.evenement ?? null);
    // Refus alors que rien n'est parti : on ne persiste pas de run en attente (il attendrait une réponse à un
    // message jamais reçu, et le message suivant du contact le ferait avancer au bloc suivant). La raison
    // remonte telle quelle vers la campagne. Si un message est parti, le parcours vit et le refus reste au log.
    if (refus !== null) {
      // eslint-disable-next-line no-console
      console.error(`workflow ${workflowId}: envoi refusé pour ${contact.waId} : ${refus}`);
      if (partis === 0) {
        // 🔴 Le Crédit WhatsApp a refusé APRÈS un effet (un e-mail, un appel d'API) : rendu en chaîne, ce refus ferait
        // passer la campagne au destinataire suivant, effets compris, au lieu de la mettre en pause. Il est relevé, marqué
        // « après effets » (`CreditWhatsappRefusApresEffets`).
        if (refusCredit !== null) throw new CreditWhatsappRefusApresEffets(refusCredit);
        return refus;
      }
    }
    /**
     * Le parcours précédent est clos ici, et nulle part ailleurs, sur le passage commun à tous les chemins de démarrage
     * (on ne bloque personne sur un scénario). Depuis le lot 4, la colonne `devantUnEvenement` décide : un démarrage qui
     * remplace clôt tout parcours en cours ; un démarrage qui coexiste ou qui cède, et le parcours d'événement qui naît, ne
     * clôt que les parcours ordinaires.
     *
     * Après `apply`, pas au début : les gardes plus haut peuvent refuser le démarrage, et fermer à l'entrée
     * tuerait le parcours d'un contact pour un démarrage qui n'a pas eu lieu. Et seulement si quelque chose
     * remplace vraiment : un scénario fait de seules actions (rien d'envoyé, repos `done`) ne coupe pas une
     * conversation vivante. Un parcours synchrone qui a envoyé (`partis > 0`) ferme l'ancien, sinon celui-ci
     * avancerait à la prochaine réponse.
     */
    // Le canal est persisté dès la naissance : un scénario qui ouvre par un bloc RCS naît sur RCS, et son
    // message rapide suivant part en RCS. Le message qui a démarré le parcours, quand l'appelant le nomme, naît déjà
    // reçu : redélivré, `advance` le reconnaît (`lastMessageId`) au lieu de le prendre pour une réponse.
    const state = {
      ...plafonnerAttente(rest, restToState(rest, this.now()), (opts.evenement ?? null) !== null, this.now()), channel: canal,
      ...(opts.messageDeclencheur !== undefined ? { lastMessageId: opts.messageDeclencheur } : {}),
    };
    // Un « Aller à » vers un autre scénario remplace aussi, même sans rien avoir envoyé : la conversation CONTINUE
    // ailleurs, et c'est CE démarrage, avec sa politique, qui dit comment se clôt la session qu'il remplace (un agent IA
    // qui lance un scénario commençant par un saut se retire, il n'est pas interrompu).
    // « Envoyer au MBA » aussi (RC6) : l'agent de Meta prend la conversation, un parcours laissé en cours avancerait
    // par-dessus lui au message suivant.
    if (partis > 0 || state.status !== 'done' || rest.status === 'aller_a' || rest.status === 'vers_mba') {
      // Lot 4 (décisions 21 et 28) : seul un démarrage qui REMPLACE clôt aussi le parcours d'événement du contact ; un
      // démarrage qui coexiste ou qui cède (et le parcours d'événement qui naît) ne clôt que les ordinaires. Sans parcours
      // d'événement, les deux reviennent au même.
      const closPrecedent = politique.devantUnEvenement === 'remplace'
        ? await this.deps.runs.closeActiveByWaId(tenantId, contact.waId)
        : await this.deps.runs.closeOrdinairesByWaId(tenantId, contact.waId);
      // La session d'agent suit son parcours : sinon elle reste `en_cours` avec un tour jamais commencé,
      // invisible de la reprise des tours bloqués. Close comme une panne, sauf quand c'est l'agent lui-même qui a lancé
      // ce scénario (RC4, `sessionRemplacee`) : un retrait. Dans les deux cas, aucune sortie du bloc n'est empruntée.
      for (const runId of closPrecedent) {
        if (politique.sessionRemplacee === 'retiree') await this.cloreSessionDuRun(tenantId, runId, 'sortie', MOTIF_SCENARIO_LANCE);
        else await this.cloreSessionDuRun(tenantId, runId, 'erreur');
      }
      if (closPrecedent.length > 0) {
        // eslint-disable-next-line no-console
        console.log(`workflow ${workflowId}: ${closPrecedent.length} parcours en cours clos, remplacé pour ${contact.waId}`);
      }
    }
    // L'id rendu par `runs.start` est capturé : `agent_sessions.run_id` est une FK NOT NULL vers
    // `workflow_runs`, donc la session ne peut pas naître avant le run. Ordre obligatoire : apply, start, la
    // session, puis l'enfilage.
    //
    // Le figeage se demande, il n'est jamais implicite : seules les politiques du lien de test et du répondeur le
    // posent (`grapheAFiger`) ; figer le graphe de chaque destinataire d'une campagne le recopierait des milliers de fois.
    // La garde marketing, elle, se fige toujours : les reprises n'ont pas d'autre moyen de savoir d'où vient le parcours.
    const cree = state.status !== 'done'
      ? await this.deps.runs.start(tenantId, workflowId, contact.waId, contact.contactId, state, grapheAFiger(politique) ? graph : null, opts.exigeAccordMarketing,
        // Le chemin de masse se fige aussi (migration 0295, spec décision 24) : un type qui ne publie pas les étiquettes
        // (campagne, workflow HubSpot, envoi à un bloc) ne doit pas les publier non plus à son réveil « Pas de réponse ».
        !politique.publieLesEtiquettes, opts.evenement ?? null)
      : null;
    // Deux événements du même contact joués en parallèle : l'index unique (0298) n'en laisse naître qu'un. Le second n'a
    // pas de parcours, et ce n'est pas un échec (seul son premier message est parti, décision 3). Lot 5 : la même origine
    // déjà née (la relance automatique d'un envoi) ne renaît pas, et le dit autrement.
    if (cree !== null && 'refus' in cree) {
      const refus = {
        deja_ne: { journal: 'le parcours de cet événement est déjà né pour ce contact, aucun second', raison: REFUS_DEJA_NE },
        evenement_invalide: { journal: 'l’événement est illisible, aucun parcours', raison: REFUS_EVENEMENT_INVALIDE },
        evenement_actif: { journal: 'un autre parcours d’événement a pris la place de ce contact, aucun parcours', raison: REFUS_EVENEMENT_EN_COURS },
      }[cree.refus];
      // eslint-disable-next-line no-console
      console.log(`workflow ${workflowId}: ${refus.journal} (${contact.waId})`);
      return refus.raison;
    }
    if (cree) await this.apresSommeil(tenantId, cree.id, state, canal, opts.messageDeclencheur ?? null, graph);
    // Bloc `inbox` atteint -> la conversation passe explicitement à un humain. L'escalade (collante : le
    // balayage ne rend plus le fil à l'agent de Meta tant que personne n'a répondu) exige `partis > 0` : sur une
    // campagne, un scénario qui ouvre sur « passer à un humain » ferait sinon un fil collant par destinataire
    // qui n'a rien reçu, donc n'attend rien. La conversation passe quand même à `app_human`. Lot 5 (jaune de 4a) : un
    // parcours d'événement né sur un bloc DÉJÀ envoyé (`deja_envoye`) a son premier template parti, par le moteur de campagne.
    if (rest.status === 'inbox') {
      await this.deps.escalateToHuman(tenantId, contact.waId, rest.assigneA ?? null, partis > 0 || opts.dejaEnvoye !== undefined, workflowId, politique.publieLesEtiquettes, rest.groupeA ?? null);
    }
    if (rest.status === 'done') await this.rendreLaMainAMba(tenantId, contact.waId);
    // « Envoyer au MBA » dès le démarrage : aucun parcours n'est créé (`done`), le contact va à l'agent de Meta.
    if (rest.status === 'vers_mba') await this.envoyerAuMba(tenantId, contact.waId, workflowId);
    // Bloc agent en ouverture : la session naît maintenant, le run existe enfin.
    if (rest.status === 'agent_turn' && cree) {
      await this.demarrerTourAgent(tenantId, contact.waId, { id: cree.id, workflowId }, graph, rest.nodeId);
    }
    // « Aller à » vers un autre scénario sans pause depuis le démarrage : aucun parcours n'a été créé ici (`done`), le
    // saut démarre le suivant. Il hérite de ce démarrage la preuve de fenêtre (le même instant) et la retenue d'un chemin
    // de masse (`aller_a_masse` : une campagne ne publie pas les étiquettes du scénario d'arrivée), et compte un saut de
    // plus. Son issue ne change pas la nôtre (cf. `sauter`).
    if (rest.status === 'aller_a') {
      await this.sauter(politique.publieLesEtiquettes ? 'aller_a' : 'aller_a_masse', tenantId, contact,
        { workflowId, graph, noeudId: rest.nodeId, runId: null }, rest.cible,
        {
          fenetreOuverte: opts.fenetreLevee, sauts: (opts.sauts ?? 0) + 1, exigeAccordMarketing: opts.exigeAccordMarketing,
          evenement: opts.evenement ?? null,
          ...(opts.messageDeclencheur !== undefined ? { messageDeclencheur: opts.messageDeclencheur } : {}),
        });
    }
    return true;
  }

  /**
   * LE démarrage d'un parcours, et le seul : le TYPE de lancement décide des réglages (reprise du fil,
   * publication des étiquettes, graphe figé, garde de fenêtre), lus dans `POLITIQUE_DE_LANCEMENT`
   * (`src/workflow/lancements.ts`). Plus aucun appelant ne pose de réglage brut : posés câblage par câblage, ils ne
   * se gardaient qu'en lisant le texte des câblages. Les lancements de production passent par l'entrée
   * `creerLancements`, qui lit le scénario et la fiche ; les tests de l'exécuteur appellent cette méthode avec le
   * type le plus proche de ce qu'ils exercent.
   *
   * `depart` : l'entrée du graphe (défaut), ou un bloc désigné. Rend la raison du refus si le run n'a pas démarré
   * (cf. `runFrom`), y compris sur un graphe vide depuis l'entrée.
   */
  async demarrer(
    type: TypeDeLancement,
    tenantId: string, workflowId: string, graph: WorkflowGraph,
    contact: { waId: string; contactId: string | null },
    depart: DepartDuParcours = { depuis: 'entree' },
  ): Promise<StartOutcome> {
    const politique = POLITIQUE_DE_LANCEMENT[type];
    let startNodeId: string;
    if (depart.depuis === 'bloc' || depart.depuis === 'saut' || depart.depuis === 'deja_envoye') {
      // Pas de garde « ce bloc existe-t-il ? » ici : `runFrom` la porte, journalise et rend une raison lisible.
      startNodeId = depart.noeudId;
    } else {
      const entry = entryNode(graph);
      if (!entry) return 'le scénario est vide';
      startNodeId = entry;
    }
    return this.runFrom(tenantId, workflowId, graph, contact, startNodeId, {
      politique,
      fenetreLevee: fenetreLevee(politique, depart),
      exigeAccordMarketing: accordMarketingExige(politique, depart),
      exempterOuverture: ouvertureExemptee(politique, depart),
      ...(depart.depuis === 'entree' && depart.firstTemplateParams ? { firstTemplateParams: depart.firstTemplateParams } : {}),
      ...(depart.depuis !== 'deja_envoye' && depart.messageDeclencheur !== undefined ? { messageDeclencheur: depart.messageDeclencheur } : {}),
      ...(depart.depuis === 'saut' ? { sauts: depart.sauts, evenement: depart.evenement } : {}),
      // Lot 5 : le bloc de départ est gardé avec l'événement, à côté de l'identifiant Meta du premier message que le moteur
      // de campagne y a mis : un clic sur le premier message d'un événement FRÈRE (même bloc) se reconnaît sans lecture.
      ...(depart.depuis === 'deja_envoye' ? { dejaEnvoye: { modele: depart.modele }, evenement: { ...depart.evenement, noeudDepart: depart.noeudId } } : {}),
    });
  }

  /**
   * Le message RCS n'a pas pu être remis (UNDELIVERABLE / UNDELIVERED) : le parcours repart par la sortie
   * « non joignable » du bloc (cascade RCS -> WhatsApp).
   *
   * Méthode à part plutôt qu'un `advance(..., 'unreachable')` : `advance` retombe sur la première arête
   * libre, et ferait avancer d'un cran un run qui attend autre chose qu'un bloc RCS. On ne bascule en repli
   * que si le run attend sur un bloc RCS. Rejeu sans effet (dédup `lastMessageId`) : smsmode rejoue jusqu'à
   * six fois.
   */
  async rcsUndeliverable(tenantId: string, waId: string, messageId: string): Promise<boolean> {
    if (!(await this.runEnAttenteSur(tenantId, waId, 'rcs_message'))) return false;
    await this.advance(tenantId, waId, messageId, 'unreachable', 'rcs');
    return true;
  }

  /**
   * Le message RCS a été remis : le parcours repart par la sortie « envoyé », seulement si le bloc n'offre
   * aucun bouton réponse. Avec un bouton, avancer sur l'accusé (quelques secondes) ferait que le clic du
   * contact, bien plus tard, ne trouverait plus de parcours en attente. Sans bouton, sans cette reprise, un
   * bloc RCS suivi d'une relance ne repartirait jamais pour un contact qui ne répond pas.
   */
  async rcsDelivered(tenantId: string, waId: string, messageId: string): Promise<boolean> {
    const bloc = (await this.runEnAttenteSur(tenantId, waId, 'rcs_message'))?.node;
    if (!bloc) return false;
    const boutons = Array.isArray(bloc.data.suggestions) ? bloc.data.suggestions : [];
    if (boutons.some((b) => (b as { kind?: unknown }).kind === 'reply')) return false;
    await this.advance(tenantId, waId, messageId, 'sent', 'rcs');
    return true;
  }

  /**
   * Meta n'a pas livré le template `wamid` (statut `failed`), envoyé par `bloc` à `waId` (Julien, 2026-11-20) : le parcours
   * qui attend sur ce bloc repart par sa sortie « En cas d'échec ». `false` quand rien n'est fait : aucun parcours n'attend
   * sur ce bloc (il a avancé, il est clos), ou la sortie n'est pas branchée (le comportement d'avant). `true` dit que
   * l'avance a été demandée, pas qu'elle a écrit (le bail, le fil d'un opérateur la retiennent). Rejeu sans effet :
   * l'identifiant synthétique `<wamid>:non_livre` est dédupliqué par `lastMessageId`.
   */
  async templateNonLivre(
    tenantId: string, waId: string, wamid: string, bloc: BlocDuMessage, avantDAvancer?: () => Promise<unknown>,
  ): Promise<boolean> {
    const attente = await this.templateQuiAttend(tenantId, waId, bloc);
    if (!attente) return false;
    // Un parcours ordinaire dont le fil est à un opérateur ou à l'agent de Meta serait gelé par `advance` : ne rien céder
    // à la campagne pour une branche qui ne partirait pas (jaune 2 de la relecture du lot 1). Un parcours d'événement
    // reprend le fil dans `advance`, il passe.
    if (attente.run.evenement === null && !(await this.deps.mayAct(tenantId, waId))) return false;
    // Ce qui doit précéder la branche d'échec (la sortie des relances de campagne) : elle envoie, et une relance partie
    // pendant ce temps ferait deux rattrapages.
    if (avantDAvancer) await avantDAvancer();
    // eslint-disable-next-line no-console
    console.log(`workflow ${bloc.workflowId}: template du bloc ${bloc.nodeId} non livré à ${waId} (${wamid}), le parcours prend « En cas d'échec »`);
    await this.advance(tenantId, waId, `${wamid}:${SORTIE_NON_LIVRE}`, SORTIE_NON_LIVRE, 'whatsapp',
      { reaction: false, messageCite: wamid, livraison: { issue: 'non_livre', bloc } });
    return true;
  }

  /**
   * Meta a livré (ou fait lire) le template `wamid` : le parcours qui n'attendait QUE cet accusé repart par sa suite libre.
   * Seulement là où `walk` aurait continué sans attendre (agent de Meta actif ou parcours d'événement, template sans bouton
   * ni délai « pas de réponse ») : ailleurs le parcours attend la RÉPONSE du contact, comme sans la sortie, et avancer sur
   * l'accusé ferait qu'une réponse plus tard ne trouverait plus de parcours (même règle que `rcsDelivered`).
   */
  async templateLivre(tenantId: string, waId: string, wamid: string, bloc: BlocDuMessage): Promise<boolean> {
    const attente = await this.templateQuiAttend(tenantId, waId, bloc);
    if (!attente) return false;
    if (etapeOffreUnChoix(actionOf(attente.node)) || delaiSansReponseMs(attente.node) > 0) return false;
    if (attente.run.evenement === null && !(await this.mbaActif(tenantId, waId))) return false;
    await this.advance(tenantId, waId, `${wamid}:livre`, null, 'whatsapp',
      { reaction: false, messageCite: wamid, livraison: { issue: 'livre', bloc } });
    return true;
  }

  /**
   * Le contact a clique sur un bouton LIEN trace du template qu'un bloc lui a envoye (Julien, 2026-11-30) : le parcours
   * qui attend sur ce bloc repart par la sortie « A clique sur le lien » de CE bouton.
   *
   * Un bouton lien ne renvoie rien a WhatsApp, donc sans cette reprise le parcours attend un message ecrit qui ne
   * viendra pas. Notre redirection est le seul endroit ou le clic se sait : elle connait le contact (le jeton de
   * l'adresse) et le rang du bouton (la ligne du lien trace).
   *
   * `false` quand rien n'est fait, et chaque cas est voulu :
   *  - aucun parcours de ce contact n'attend sur un bloc template (il a avance, il est clos) ;
   *  - le bloc qui attend n'envoie pas CE modele-la : le clic vient d'un message qui portait un AUTRE modele ;
   *  - la sortie n'est pas branchee : c'est le comportement d'avant, le parcours continue d'attendre une reponse ecrite ;
   *  - le fil est a un operateur ou a l'agent de Meta (meme garde que `templateNonLivre`).
   *
   * Rejeu sans effet : l'identifiant synthetique `clic:<code>` est deduplique par `lastMessageId`. Un contact qui
   * recliquerait APRES que le parcours soit revenu sur ce meme bloc sans aucune autre avance entre-temps (une boucle
   * du bloc sur lui-meme) serait ignore ; tout autre chemin pose un autre identifiant au passage.
   */
  async lienTraceClique(
    tenantId: string, waId: string, code: string,
    cible: { templateName: string; langue: string; cardIndex: number | null; buttonIndex: number },
  ): Promise<boolean> {
    const attente = await this.runEnAttenteSur(tenantId, waId, 'template');
    if (!attente) return false;
    const { run, graph, node } = attente;
    /**
     * Le bloc doit envoyer CE modele : sinon un clic sur le lien d'un message qui portait autre chose ferait avancer un
     * parcours qui attend tout autre chose, et le contact recevrait une suite qui ne repond pas a son geste.
     *
     * 🔴 CE QUE CETTE GARDE NE SAIT PAS, ET C'EST UNE DECISION. Un code de lien trace est alloue par (espace, modele,
     * langue, carte, rang) et REUTILISE a chaque envoi : il ne porte aucune trace du message. Un contact qui remonte
     * son fil et appuie sur le bouton d'un envoi PLUS ANCIEN du meme modele (une campagne de lundi, par exemple) fait
     * donc avancer le parcours qui attend aujourd'hui sur ce bloc. On l'accepte : son geste porte sur le meme contenu,
     * et la parade des reponses rapides (`messageCite`, `blocDuClic`) est hors de portee ici, faute d'identifiant de
     * message dans `tracked_links`. `tests/workflow-template-clic-lien.test.ts` epingle ce comportement, pour qu'il
     * reste un choix et pas un oubli.
     */
    const nom = typeof node.data.templateName === 'string' ? node.data.templateName.trim() : '';
    const langue = String(node.data.language ?? 'fr');
    if (nom !== cible.templateName || langue !== cible.langue) return false;
    const handle = handleClicLien(cible.cardIndex, cible.buttonIndex);
    if (!nextNodeByHandle(graph, node.id, handle)) return false;
    if (run.evenement === null && !(await this.deps.mayAct(tenantId, waId))) return false;
    // eslint-disable-next-line no-console
    console.log(`workflow ${run.workflowId}: ${waId} a clique sur le lien ${code} du bloc ${node.id}, le parcours prend « ${handle} »`);
    await this.advance(tenantId, waId, `clic:${code}`, handle, canalDuFil(waId),
      { reaction: false, clicLien: { bloc: { workflowId: run.workflowId, nodeId: node.id } } });
    return true;
  }

  /** Le template `bloc` sur lequel un parcours de ce contact attend, quand sa sortie « En cas d'échec » est branchée. */
  private async templateQuiAttend(tenantId: string, waId: string, bloc: BlocDuMessage): Promise<{ run: WorkflowRunRow; node: WorkflowNode } | null> {
    const run = await this.deps.runs.findWaitingSurBloc(tenantId, waId, bloc.workflowId, bloc.nodeId);
    if (!run) return null;
    const graph = await grapheDuRun(run, () => this.deps.getGraph(run.workflowId, tenantId));
    const node = graph?.nodes.find((n) => n.id === bloc.nodeId);
    return graph && node?.type === 'template' && aSortieNonLivre(graph, node.id) ? { run, node } : null;
  }

  /**
   * Le tour d'agent a décidé de sortir : le parcours reprend par la branche `sortie:<code>` du bloc, via
   * `advance` avec un handle synthétique (comme `rcsDelivered`), pour ne pas dupliquer le chemin de reprise.
   * L'identifiant de message synthétique porte la session : rejouée, la sortie est écartée par la
   * déduplication `lastMessageId`. `false` si le contact n'attend pas sur un bloc agent.
   */
  async sortirDuBlocAgent(tenantId: string, waId: string, sessionId: string, sortie: string): Promise<boolean> {
    const attente = await this.runEnAttenteSur(tenantId, waId, 'agent');
    if (!attente) return false;
    /**
     * La frise dit la règle d'arrêt AVANT la suite du parcours : une sortie non câblée (sauf `humain`, que l'escalade
     * de l'agent passe elle-même) passe la main à l'équipe dans `advance`, et l'ordre des lignes doit être celui des gestes. Au mieux : une ligne de frise ne fait jamais
     * échouer une sortie. Un rejeu dont le parcours a déjà avancé sort plus haut, sans seconde ligne.
     */
    try {
      await this.deps.noterSortieAgent(tenantId, waId, sortie);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`workflow ${attente.run.workflowId}: sortie d'agent « ${sortie} » non notée dans la frise pour ${waId}:`, messageDe(err));
    }
    // Le canal du parcours est repassé tel quel : un bloc agent peut suivre un bloc RCS, et la garde
    // d'étanchéité d'`advance` écarterait un retour annoncé sur le mauvais tuyau.
    await this.advance(tenantId, waId, `agent:${sessionId}:${sortie}`, `sortie:${sortie}`, attente.run.channel ?? 'whatsapp');
    return true;
  }

  /**
   * Envoie un bloc depuis un outil d'agent IA (`mba_envoyer_bloc`) : `walk` + `apply` bornés, sans persister de run.
   * Pas `demarrer` : `runFrom` clorait le run de l'agent qui l'appelle, et la session d'où part cet outil.
   *
   * 🔴 LE GRAPHE EST FOURNI PAR L'APPELANT (RC4) : le bloc FIXÉ de l'outil, pris dans le graphe PUBLIÉ de son scénario
   * et réduit à lui seul (`blocSeul`, `src/agent/gestes-envoi.ts`), comme chez l'agent de Meta. Ce qui le suit dans son
   * scénario ne part pas, et le bloc peut venir d'un autre scénario que celui où l'agent parle (le répondeur n'en a
   * aucun). `workflowId` est celui du bloc, pour les journaux de l'envoi.
   *
   * Un sous-parcours qui rend la main reste refusé avant tout envoi, aucun run ne pouvant le porter (ceinture : le bloc
   * seul les écarte déjà) : `agent_turn` (une seconde session lèverait 23505 sur l'index « une seule session vivante
   * par parcours »), `inbox` (notre run resterait planté sur le bloc agent), `sleeping` (l'échéance n'est écrite nulle
   * part) et `rcs_send` (son IO partirait avant qu'on puisse refuser). Le modèle reçoit la raison.
   *
   * `emitEvents` faux : un tag posé ici ne démarre pas d'automation pendant que l'agent tient le fil.
   */
  async envoyerBlocDepuisAgent(
    tenantId: string,
    waId: string,
    input: { runId: string; workflowId: string; graphe: WorkflowGraph; noeudId: string },
  ): Promise<{ ok: boolean; raison?: string }> {
    const attente = await this.runEnAttenteSur(tenantId, waId, 'agent');
    // Le run doit être celui de l'agent qui appelle : un outil ne pousse pas un bloc pendant qu'un autre parcours tient
    // le contact, ni après que le sien a été remplacé.
    if (!attente || attente.run.id !== input.runId) {
      return { ok: false, raison: 'aucun parcours d agent en cours pour ce contact' };
    }
    if (!input.graphe.nodes.some((n) => n.id === input.noeudId)) {
      return { ok: false, raison: 'ce bloc n existe plus dans le scenario' };
    }
    if (!(await this.deps.mayAct(tenantId, waId))) {
      return { ok: false, raison: 'le fil est tenu par quelqu un d autre' };
    }
    const canal: RunChannel = attente.run.channel ?? 'whatsapp';
    const ctx = await this.buildCtx(tenantId, waId, input.graphe);
    const { actions, rest } = walk(input.graphe, input.noeudId, ctx, await this.optionsDeMarche(tenantId, waId));
    const refusDeRepos: Partial<Record<WalkRest['status'], string>> = {
      agent_turn: 'ce bloc redonne la main a un agent, impossible depuis un agent',
      inbox: 'ce bloc remonte la conversation a un humain, utilisez l outil d escalade',
      sleeping: 'ce bloc contient une attente, non disponible depuis un outil',
      rcs_send: 'ce bloc envoie en RCS, non disponible depuis un outil',
      // Un saut démarrerait un autre parcours, qui remplacerait celui de l'agent (ceinture : `blocSeul` l'écarte déjà).
      aller_a: 'ce bloc saute vers un autre bloc, non disponible depuis un outil',
      // Confier le contact à l'agent de Meta retirerait la conversation à l'agent qui appelle (RC6).
      vers_mba: 'ce bloc confie la conversation a l agent de Meta, non disponible depuis un outil',
    };
    const refuse = refusDeRepos[rest.status];
    if (refuse) return { ok: false, raison: refuse };
    // Même raison que `sleeping` : la branche « pas de réponse » d'une question à échéance ne se déclencherait
    // jamais, l'échéance n'étant portée par aucun run.
    if (rest.status === 'waiting' && rest.timeoutInMs) {
      return { ok: false, raison: 'ce bloc attend une reponse avec un delai, non disponible depuis un outil' };
    }
    if (envoieParWhatsApp(actions, canal)) await this.deps.verifierNumeroWhatsApp(tenantId);
    // La garde marketing du parcours de l'agent : un agent ouvert par un scénario d'automation reste sous sa règle.
    const { refus, partis } = await this.apply(tenantId, waId, actions, attente.run.exigeAccordMarketing, undefined, false, input.workflowId, canal, undefined, attente.run.evenement);
    if (partis === 0 && refus !== null) return { ok: false, raison: refus };
    return { ok: true };
  }

  /**
   * Le parcours en attente d'un contact et le bloc sur lequel il attend, si ce bloc est du type demandé.
   * Garde commune aux reprises qui ne viennent pas du contact (accusé RCS, sortie de tour d'agent, outil
   * d'agent) : un signal ne fait pas avancer un parcours qui attend autre chose.
   */
  private async runEnAttenteSur(
    tenantId: string, waId: string, type: WorkflowNodeType,
  ): Promise<{ run: WorkflowRunRow; graph: WorkflowGraph; node: WorkflowNode } | null> {
    const run = await this.deps.runs.findWaitingByWaId(tenantId, waId);
    if (!run || !run.currentNode) return null;
    const graph = await grapheDuRun(run, () => this.deps.getGraph(run.workflowId, tenantId));
    const node = graph?.nodes.find((n) => n.id === run.currentNode);
    return graph && node?.type === type ? { run, graph, node } : null;
  }

  /**
   * 🔴 DÉCISION 35 (Julien, 2026-11-19) : aucun parcours n'attend le contact, et son parcours d'ÉVÉNEMENT dort dans une
   * Attente. Ce qu'il écrit ou clique est servi comme le clic de la décision 34 : une voie qui coexiste (agent IA, scénario
   * répondeur, application) répond, et le parcours reprend à son réveil (`true`, le message est pris) ; l'agent de Meta ou
   * l'équipe ne partagent pas le fil : le parcours s'arrête par son origine, puis le message revient à la remise (`false`),
   * qui le leur donne, au lieu du silence jusqu'au réveil. Un parcours ORDINAIRE qui dort garde la règle du silence
   * (`src/inbox/parcours-tient-le-fil.ts`). Rien (`undefined`, la remise ordinaire) pour une réaction, qui n'appelle pas
   * de réponse et n'arrête rien, hors WhatsApp, ni quand le fil n'est pas à nous : un opérateur le garde, et le réveil en
   * décide (décision 20).
   */
  private async pendantUneAttente(
    tenantId: string, waId: string, messageId: string, canalRetour: RunChannel, entrant: EntrantAvance,
  ): Promise<boolean | void> {
    if (canalRetour !== 'whatsapp' || entrant.reaction) return;
    const endormi = await this.deps.runs.parcoursDEvenementEndormi(tenantId, waId);
    if (endormi === null || !(await this.deps.mayAct(tenantId, waId))) return;
    if ((await this.deps.remettreLeClicHorsParcours(tenantId, waId, messageId, entreeReelle(entrant))) === 'confie') {
      // eslint-disable-next-line no-console
      console.log(`parcours d’événement ${endormi.id} : un message de ${waId} pendant son Attente, confié au répondeur ; il reprendra à son réveil`);
      return true;
    }
    await this.arreterParcours(tenantId, { origine: endormi.origine }, 'un message pendant son Attente, et un répondeur qui ne partage pas le fil');
    return false;
  }

  /**
   * Avance le run en attente d'un contact quand il répond. No-op si aucun run ou message déjà traité.
   * `boutonRecu` = bouton quick-reply tapé (`btn:<index>`). Routage, dans cet ordre :
   *   1. une arête part de ce handle -> sa branche ;
   *   2. sinon une arête libre existe (chaîne linéaire, ou sortie « toute autre réponse ») -> on la suit ;
   *   3. sinon le scénario n'a rien prévu pour cette réponse : on clôt le run et l'agent reprend la parole
   *      (la 1re arête enverrait « non merci » dans la branche du bouton « Oui »).
   *
   * `canalRetour` = le tuyau d'où vient le retour. Défaut : celui de l'adresse, le chat du site pour un visiteur, WhatsApp
   * sinon (la porte Meta, webhooks/workflow-advance.ts, ne reçoit que du WhatsApp) ; les portes RCS le passent explicitement.
   *
   * `entrant.reaction` = le message est une réaction (un emoji, ou son retrait), lu sur son TYPE par la porte Meta.
   * Sur un bloc agent, elle ne réveille pas l'agent ; ailleurs, elle n'est jamais transmise comme un message « à
   * côté ». Défaut : pas une réaction (les portes RCS et les reprises internes n'en portent jamais).
   *
   * `entrant.formulaire` = le message est un formulaire renvoyé (`nfm_reply`), lu sur son contenu par la porte Meta.
   * Sur un bloc Formulaire, il prend la sortie « Formulaire rempli » ; n'importe quel formulaire compte, y compris un
   * formulaire de WhatsApp Manager, qui n'a pas notre `_ref` (décision de Julien du 2026-10-15).
   */
  async advance(
    tenantId: string, waId: string, messageId: string, boutonRecu: string | null = null, canalRetour: RunChannel = canalDuFil(waId),
    entrant: EntrantAvance = { reaction: false },
  ): Promise<boolean | void> {
    const leDernier = await this.deps.runs.findWaitingByWaId(tenantId, waId);
    // Un accusé n'est pas un message du contact : sans parcours qui attend, il n'a rien à remettre.
    if (!leDernier && signalDeBloc(entrant)) return false;
    if (!leDernier) return this.pendantUneAttente(tenantId, waId, messageId, canalRetour, entrant);
    // Lot 4 : deux parcours peuvent attendre ce contact (un parcours d'événement et un ordinaire qui coexiste, décision 21) ;
    // un clic va au parcours qui attend sur le bloc du message qu'il cite, sinon au plus récent. Le bloc cité est lu UNE fois.
    const blocCite = await this.blocDuClic(tenantId, boutonRecu, entrant.messageCite, signalDeBloc(entrant));
    const run = await this.parcoursDuClic(tenantId, waId, leDernier, blocCite);
    if (run.lastMessageId === messageId) return; // dédup at-least-once
    // Un accusé ne fait avancer que le parcours qui attend sur le bloc qui a envoyé le message, jamais le plus récent à défaut.
    const vise = signalDeBloc(entrant);
    if (vise && (run.workflowId !== vise.workflowId || run.currentNode !== vise.nodeId)) return false;
    /**
     * 🔴 DÉCISION 34 (Julien, 2026-11-19) : le clic qui n'est pas pour ce parcours d'événement ne prend aucune de ses
     * branches. Un robot qui coexiste avec lui (agent IA, scénario répondeur, application) y répond, et le parcours continue
     * d'attendre ; l'agent de Meta ou l'équipe ne partagent pas le fil : le parcours s'arrête d'abord, par son origine,
     * puis le clic revient à la remise (`false`), qui le leur donne. Jamais avalé sans réponse.
     */
    if (run.evenement !== null && !signalDeBloc(entrant) && this.clicPasPourLeParcours(run, blocCite, entrant.messageCite)) {
      if ((await this.deps.remettreLeClicHorsParcours(tenantId, waId, messageId, entreeReelle(entrant))) === 'confie') {
        // eslint-disable-next-line no-console
        console.log(`workflow ${run.workflowId}: clic « ${boutonRecu ?? 'null'} » hors du parcours d’événement ${run.id} (bloc ${blocCite?.nodeId ?? '?'}) : confié au répondeur, le parcours attend`);
        return true;
      }
      // eslint-disable-next-line no-console
      console.log(`workflow ${run.workflowId}: clic « ${boutonRecu ?? 'null'} » hors du parcours d’événement ${run.id} (bloc ${blocCite?.nodeId ?? '?'}) : le parcours s’arrête, le clic va à l’agent de Meta ou à l’équipe`);
      await this.arreterParcours(tenantId, { origine: run.evenement.origine }, 'un clic qui n’était pas pour lui, et un répondeur qui ne partage pas le fil');
      return false;
    }

    /**
     * Le tour est réservé avant tout envoi : l'écriture conditionnelle plus bas protège l'état mais arrive
     * après les envois, et deux avances concurrentes enverraient toutes les deux. Perdre la réservation est le
     * cas normal quand deux messages du même contact arrivent ensemble (le gagnant traite la suite) : on sort,
     * en le journalisant.
     */
    const jeton = await this.deps.runs.reserverAvance(tenantId, run.id, run.currentNode, BAIL_AVANCE_S);
    if (jeton === null) {
      // eslint-disable-next-line no-console
      console.warn(`workflow ${run.workflowId}: avance IGNOREE pour ${waId} (run ${run.id}), un autre traitement tient le tour sur le bloc ${run.currentNode ?? 'null'} (message ${messageId})`);
      return;
    }

    /**
     * Le bail est renouvelé tant qu'on travaille : un seul envoi Meta peut durer ~154 s, et sans battement un
     * autre traitement reprendrait le tour pendant qu'on envoie encore (cf. `bail-avance.ts`).
     */
    const battement = renouvelerLeBail({
      prolonger: () => this.deps.runs.prolongerAvance(run.id, jeton, BAIL_AVANCE_S),
      perdu: () => {
        // eslint-disable-next-line no-console
        console.warn(`workflow ${run.workflowId}: bail d'avance PERDU pour ${waId} (run ${run.id}), un autre traitement a repris le tour pendant le traitement du message ${messageId}`);
      },
      echec: (err) => {
        // eslint-disable-next-line no-console
        console.warn(`workflow ${run.workflowId}: renouvellement du bail en ECHEC pour le run ${run.id} (on continue de battre):`, err);
      },
    });
    try {
    // Le bouton tel que ce bloc le lit : un clic sur un message envoyé par un AUTRE bloc devient une réponse écrite.
    const buttonPayload = this.boutonDuBlocCourant(run, boutonRecu, blocCite);
    /**
     * 🔴 LA SORTIE `humain` D'UN AGENT, RELIÉE OU NON, NE REND JAMAIS LA MAIN À L'AGENT DE META (relecture de la 7g-9).
     * L'escalade de l'agent (`src/agent/escalade.ts`) passe le fil à l'équipe juste après cette avance, gardée
     * `only: ['app_workflow']` : un fil rendu avant elle la ferait échouer (`main_perdue`), et le contact qui demande un
     * humain ne recevrait rien, n'entrerait pas dans « À traiter », et l'agent de Meta reprendrait. Seul
     * `sortirDuBlocAgent` porte ce bouton (Meta n'envoie que `btn:`, `row:` et `card:`) ; sans l'agent de Meta,
     * `rendreLaMainAMba` ne faisait rien ici (aucun message à confier : c'est un bouton).
     */
    const sortieVersHumain = buttonPayload === `sortie:${SORTIE_HUMAIN}`;

    /**
     * Écriture de l'état, conditionnée au fait que le run n'a pas bougé pendant qu'on travaillait (et au jeton
     * du tour). Deux avances peuvent se chevaucher même avec un seul worker (l'API traite certains retours RCS
     * pendant que le worker traite un webhook du même contact) : sans cette garde, la dernière écriture
     * gagnerait et un parcours pourrait revenir sur un bloc déjà franchi. Ceinture de la réservation : sur un
     * chemin qui envoie des messages facturés, deux gardes valent mieux qu'une.
     */
    const ecrire = async (state: RunState): Promise<boolean> => {
      const ecrit = await this.deps.runs.setStateSiEncoreSur(tenantId, run.id, run.currentNode, state, jeton);
      if (!ecrit) {
        // eslint-disable-next-line no-console
        console.warn(`workflow ${run.workflowId}: avance PERDUE pour ${waId} (run ${run.id}), le parcours a bougé depuis le bloc ${run.currentNode ?? 'null'} pendant le traitement du message ${messageId}`);
      }
      return ecrit;
    };
    // Le fil est-il encore à nous ? Placé après la recherche du run pour ne pas payer une requête sur les
    // messages qui n'attendent aucun parcours. On ne clôt pas le run (un aller-retour avec un opérateur ne doit
    // pas tuer le parcours), mais on journalise : rien ne relance ce parcours au retour du contrôle
    // (`handover.ts` ne le fait pas), il ne repart qu'au prochain message du contact, donc il est en pratique
    // mort, et sans trace personne ne comprendrait pourquoi.
    // 🔴 LE PARCOURS D'UN ÉVÉNEMENT (lot 4, décisions 20 et 21), et lui seul. Plus voulu (lot 5 : la commande est passée, la
    // boutique en pause) : clos sans passer à l'équipe, et le message va au répondeur comme un texte que le scénario n'avait
    // pas prévu (chemin (a)). Le fil à l'agent de Meta : repris, puis la suite. Un opérateur le tient : le parcours S'ARRÊTE,
    // un gel garderait à vie la place unique du contact ; le message reste à la remise, qui le donne à l'équipe.
    if (run.evenement !== null) {
      if (!(await this.deps.parcoursEncoreVoulu(tenantId, run))) {
        // eslint-disable-next-line no-console
        console.log(`workflow ${run.workflowId}: parcours d’événement ${run.id} plus voulu pour ${waId}, clos`);
        await this.cloreSessionDuRun(tenantId, run.id, 'erreur');
        await ecrire({ currentNode: null, status: 'done', lastMessageId: messageId });
        const unMessage = boutonRecu === null && canalRetour === 'whatsapp' && !entrant.reaction && !signalDeBloc(entrant);
        // Lot 5 (jaune de 4a) : un texte transmis à l'agent est pris (true) ; un clic, jamais transmis, va à la remise
        // (false), qui le donne au répondeur ou à l'agent au lieu de le laisser sans réponse.
        const aNous = await this.deps.mayAct(tenantId, waId);
        if (aNous && !sortieVersHumain) await this.rendreLaMainAMba(tenantId, waId, unMessage ? { transmettre: messageId } : {});
        return aNous && unMessage;
      }
      if (!(await this.deps.mayAct(tenantId, waId))) {
        const reprise = await this.deps.reclaimControl(tenantId, waId, { saufOperateur: true });
        if (reprise === 'operateur' || reprise === false) {
          // eslint-disable-next-line no-console
          // Lot 5 (jaune de 4a) : le journal distingue un opérateur d'un refus de Meta de retirer le contact de la liste de l'agent.
          console.log(`workflow ${run.workflowId}: parcours d’événement ${run.id} arrêté, ${reprise === 'operateur' ? `le fil de ${waId} est tenu par un opérateur` : `Meta refuse de retirer ${waId} de la liste de son agent`}`);
          await this.cloreSessionDuRun(tenantId, run.id, 'erreur');
          await ecrire({ currentNode: null, status: 'done', lastMessageId: messageId });
          return false;
        }
      }
    }
    if (!(await this.deps.mayAct(tenantId, waId))) {
      // eslint-disable-next-line no-console
      console.warn(`workflow ${run.workflowId}: avance GELEE pour ${waId} (run ${run.id}), le fil ne nous appartient pas (opérateur ou Meta Business Agent) sur le bloc ${run.currentNode ?? 'null'} (message ${messageId}) ; le run reste waiting et ne repartira qu'au prochain message du contact`);
      return false;
    }
    const graph = run.currentNode ? await grapheDuRun(run, () => this.deps.getGraph(run.workflowId, tenantId)) : null;
    // Bloc RCS en attente : la réponse du contact reprend par la sortie « envoyé », pas par un payload de
    // bouton. Le repli suit la règle du bloc Condition : tant qu'une sortie typée existe, jamais la 1re arête
    // venue (« non joignable » volerait la suite d'un envoi réussi).
    const courant = graph && run.currentNode ? graph.nodes.find((n) => n.id === run.currentNode) : undefined;

    // Étanchéité des canaux : le retour doit venir du tuyau sur lequel le parcours attend. Les deux canaux
    // partagent le même espace de handles `btn:<i>` (rcs/schema.ts et meta/client.ts), donc sans cette garde un
    // tap RCS choisirait une branche d'une question WhatsApp, et inversement.
    //
    // Canal attendu : un bloc RCS attend une réponse RCS ; pour tout autre bloc, c'est le canal du parcours qui
    // fait foi (pas « bloc non-RCS = whatsapp » : un message rapide derrière un bloc RCS part en RCS et attend
    // une réponse RCS).
    //
    // Discordance -> on ne fait rien : le run reste `waiting` (un retour sur le mauvais canal ne tue pas le
    // parcours), pas de mesure, pas de `lastMessageId` (le message n'appartient pas à ce parcours). Il reste non
    // lu dans l'inbox, ce qui le porte à l'attention d'un opérateur.
    //
    // `sortie:` marque une reprise après un bloc agent, déclenchée par `sortirDuBlocAgent` seul (Meta n'envoie
    // que `btn:`, `row:` et `card:`) : elle éteint la mesure et l'interception par la branche agent (sans quoi la
    // sortie réenfilerait un tour au lieu de faire avancer le parcours).
    const sortieAgent = typeof buttonPayload === 'string' && buttonPayload.startsWith('sortie:');
    const canalAttendu: RunChannel = courant?.type === 'rcs_message' ? 'rcs' : (run.channel ?? 'whatsapp');
    if (canalRetour !== canalAttendu) {
      // eslint-disable-next-line no-console
      console.warn(`workflow ${run.workflowId}: retour ${canalRetour} ignoré pour ${waId}, le parcours attend du ${canalAttendu}`);
      return;
    }

    // Mesure de la réponse, rattachée au bloc qui l'attendait, avant toute décision de routage : ce qui compte
    // est ce que le contact a fait (un bouton non câblé reste un clic). `handle` distingue le choix (`btn:<i>`, ou
    // le handle carte/bouton d'un carousel) ; pas de payload = le contact a écrit. Les blocs RCS sont exclus :
    // leur reprise est l'issue d'un envoi, pas une réponse. Un formulaire renvoyé se mesure sous `rempli` : son
    // payload est le JSON de la réponse, jusqu'à 2 000 caractères, qui s'affichait comme un « choix » illisible.
    // La pièce attendue par un bloc Question (spec du 2026-11-02), reconnue par son type réel : acceptée, elle prend
    // la sortie « Fichier reçu », se mesure sous elle, et ne retombe JAMAIS sur la branche prévue pour le texte.
    // Un STOP écrit (la règle même qui désabonne, `estUnStop`) se mesure sous
    // `MESURE_STOP` : compté dans « A répondu (sans cliquer) », un refus passait pour un engagement (Julien, 2026-11-26).
    const pieceAcceptee = courant?.type === 'question' && !sortieAgent ? pieceAttendue(courant, entrant) : null;
    if (run.currentNode && courant?.type !== 'rcs_message' && !sortieAgent && !signalDeBloc(entrant)) {
      const aClique = typeof buttonPayload === 'string' && buttonPayload !== '';
      await this.mesurer(
        tenantId, run.workflowId, run.currentNode, waId,
        aClique ? 'reply_button' : 'reply_text',
        entrant.formulaire === true ? SORTIE_FORMULAIRE_REMPLI : aClique ? buttonPayload : pieceAcceptee !== null ? SORTIE_FICHIER
          : estUnStop({ waId, type: 'text', body: entrant.texte ?? null }) ? MESURE_STOP : undefined,
      );
    }
    // La réponse rangée dans le champ du bloc, AVANT le routage : le bloc suivant (Appel API, Condition) la lit.
    if (courant?.type === 'question' && !sortieAgent) {
      await this.rangerLaReponse(tenantId, waId, messageId, courant, buttonPayload, entrant, pieceAcceptee);
    }
    // Bloc agent : le contact répond pendant une conversation que l'agent tient, on n'entre pas dans le
    // routage. Sinon une arête libre ferait sauter l'agent dès le premier message, ou le run serait clos et le fil
    // rendu à l'agent de Meta, avec une session orpheline dans les deux cas. Placé après la mesure, qui a déjà
    // enregistré la réponse.
    if (courant?.type === 'agent' && !sortieAgent) {
      const session = await this.deps.agentSessions?.byRun(tenantId, run.id);
      if (!session || session.status !== 'en_cours') {
        // Run sur un bloc agent sans session vivante : état incohérent. On ne route pas au hasard, on remonte la
        // conversation à un humain et on laisse une trace.
        // eslint-disable-next-line no-console
        console.error(`workflow ${run.workflowId}: run ${run.id} sur un bloc agent sans session vivante, remonté en inbox`);
        await ecrire({ currentNode: null, status: 'inbox', lastMessageId: messageId });
        // Aucun bloc n'a demandé cette remontée : pas d'affectataire. L'escalade se lit sur la session close : seule
        // une fin délibérée (`status === 'sortie'`, écrit par `src/agent/escalade.ts` avant de basculer le fil) porte
        // une promesse faite au contact. Une panne (`erreur`, `plafond`, `inactivite`) ne doit pas rendre le fil
        // collant : le contact vient d'écrire, « À traiter » le porte déjà. Le cas nominal pose déjà le drapeau
        // (`src/worker.ts`) ; ceci rattrape un processus mort entre les deux gestes.
        const finDeliberee = session?.status === 'sortie';
        await this.deps.escalateToHuman(tenantId, waId, null, finDeliberee, run.workflowId, true);
        return;
      }
      /**
       * 🔴 UNE RÉACTION NE RÉVEILLE PAS L'AGENT (relecture du lot 5, J1). Un pouce levé sur sa dernière phrase n'est pas
       * une question, et l'agent de Meta n'y répond pas : un tour ici enverrait un message que la référence n'envoie
       * pas, débité du crédit. Décidé sur le TYPE (son `buttonPayload` est l'identifiant du message visé, un retrait
       * n'a même pas d'emoji).
       *
       * 🔴 RIEN N'EST ÉCRIT (relecture de la livraison B, JB1) : `setStateSiEncoreSur` réécrit `resume_at` sans
       * coalesce, donc l'échéance d'inactivité que le dernier tour a posée serait effacée, et aucun tour ne la reposerait.
       * La sortie `timeout` ne partirait jamais : run et session vivants pour toujours après un pouce. Une redélivrance
       * de la réaction rentre et ressort de même ; seule sa mesure se compte deux fois.
       */
      if (entrant.reaction) return;
      // On enfile avant de marquer le message consommé (l'effet réel d'abord, `lastMessageId` ensuite) : si
      // l'enfilage lève, une redélivrance n'est pas dédupliquée et le tour finit par partir. Dans l'autre sens
      // (enfilage réussi, `setState` en échec), un rejeu réémet un job au même `tours`, que le verrou optimiste de
      // `prendreLeTour` absorbe. Il refuse aussi ce job tant qu'un tour est en cours : ce tour relit le message à sa fin.
      //
      // 🔴 Même garde que devant un envoi : enfiler un tour commande un appel modèle facturé, et le nouveau
      // porteur du tour a commandé le sien. `return` sec, sans écrire `lastMessageId`.
      const perduAvantTour = battement.perduPourquoi();
      if (perduAvantTour !== null) {
        // eslint-disable-next-line no-console
        console.warn(`workflow ${run.workflowId}: tour d'agent NON enfilé pour ${waId} (run ${run.id}) : ${perduAvantTour}`);
        return;
      }
      await this.deps.enqueueAgentTurn({
        tenantId,
        runId: run.id,
        sessionId: session.id,
        workflowId: run.workflowId,
        nodeId: courant.id,
        waId,
        raison: 'message',
        tours: session.tours,
      });
      // `currentNode` est repassé explicitement : `setState` écrit `current_node` sans coalesce, et null perdrait
      // le bloc agent. Le run reste `waiting` sur le bloc (retrouvé au message suivant), et `lastMessageId` est
      // persisté ici : sans lui, un rejeu enfilerait un second tour facturé.
      await ecrire({
        currentNode: run.currentNode,
        status: 'waiting',
        lastMessageId: messageId,
      });
      return;
    }
    // Bloc RCS : `sent` et `unreachable` qualifient la livraison, les boutons la réponse. Un clic prime donc
    // sur `sent` ; sans clic, on reprend par `sent`.
    // Bloc Formulaire : deux issues seulement. Le formulaire renvoyé prend `rempli` ; tout le reste, bouton d'un ancien
    // message compris (il ne nomme aucune sortie de ce bloc), suit l'arête libre, « Toute autre réponse ».
    // Bloc Question : une pièce acceptée prend « Fichier reçu » et rien d'autre (sans cette arête, elle remonte à un
    // humain plus bas : la sortie libre est la branche prévue pour le texte).
    const handle = courant?.type === 'rcs_message'
      ? (buttonPayload ?? 'sent')
      : courant?.type === 'flow'
        ? (entrant.formulaire === true ? SORTIE_FORMULAIRE_REMPLI : null)
        : pieceAcceptee !== null ? SORTIE_FICHIER : buttonPayload;
    // L'échec de livraison d'un template ne retombe JAMAIS sur la suite libre : sans sa sortie, le parcours s'arrête.
    const sortieTypee = entrant.livraison?.issue === 'non_livre' || entrant.clicLien !== undefined || (graph && run.currentNode
      ? graph.edges.some((e) => e.source === run.currentNode && (e.sourceHandle === 'sent' || e.sourceHandle === 'unreachable'))
      : false);
    const next = graph && run.currentNode
      ? ((handle ? nextNodeByHandle(graph, run.currentNode, handle) : null)
        ?? (sortieTypee || pieceAcceptee !== null ? null : nextNodeSansHandle(graph, run.currentNode)))
      : null;
    if (!graph || !next) {
      // Deux situations distinctes :
      // (a) le contact a écrit au lieu de choisir : le scénario n'a rien prévu, l'agent de Meta reprend la parole ;
      // (b) le contact a fait un choix proposé qui ne mène nulle part : c'est un trou de montage, on remonte la
      //     conversation à un humain (« À traiter ») au lieu de la rendre à l'agent, même si MBA est allumé.
      // Un choix proposé = un handle que l'éditeur sait relier : `btn:<i>`, `card:<i>:btn:<j>` (carousel),
      // `row:<i>` (menu d'une question), `sortie:` (sortie d'agent non câblée, qui ne doit pas envoyer le contact
      // au bot générique au lieu d'alerter un opérateur). Tout le reste (texte libre, payload d'un vieux template,
      // accusé RCS dont la sortie n'est pas branchée) suit le chemin (a).
      // Une pièce acceptée sans arête « Fichier reçu » (un brouillon : la publication la refuse) est un choix proposé.
      const boutonSansSuite = pieceAcceptee !== null
        || (typeof buttonPayload === 'string' && /^(btn:|card:|row:|sortie:)/.test(buttonPayload));
      await ecrire({ currentNode: null, status: 'done', lastMessageId: messageId });
      // 🔴 `sortie:humain` non câblée (2026-11-25) : le parcours s'arrête, et RIEN d'autre. C'est l'escalade de l'agent
      // (`src/agent/escalade.ts`) qui passe le fil à l'équipe, juste après cette sortie, gardée `only: ['app_workflow']`.
      // Le passer ici, avant elle, lui ferait rendre `false` et jeter la dernière phrase de l'agent ; le rendre à
      // l'agent de Meta lui ferait rendre `false` aussi, et le contact n'arriverait jamais dans « À traiter ».
      if (sortieVersHumain) return;
      if (boutonSansSuite) {
        const sansSource = buttonPayload === `sortie:${SORTIE_SANS_SOURCE}`;
        // eslint-disable-next-line no-console
        console.error(`workflow ${run.workflowId}: le choix « ${pieceAcceptee !== null ? SORTIE_FICHIER : buttonPayload} » du bloc ${run.currentNode} ne mène nulle part, ${waId} ${sansSource ? 'passe à l’équipe' : 'a répondu et n’a rien reçu'}`);
        // Pas d'escalade : le contact vient de cliquer, `last_direction` est entrant et « À traiter » porte déjà
        // la conversation. Le drapeau n'ajouterait que la collance.
        // 🔴 Sauf « Aucune source » : l'agent vient de dire au contact qu'il transmet sa question (`src/agent/sans-source.ts`).
        // Le dernier message est donc SORTANT : sans la marque, la conversation ne serait pas dans « À traiter », et le
        // balayage la rendrait aux robots sans que personne n'ait répondu.
        await this.deps.escalateToHuman(tenantId, waId, null, sansSource, run.workflowId, true);
      } else {
        // (a) : son message part aussi chez l'agent de Meta, qui y répond. Seulement un vrai message du contact :
        // cette branche reçoit aussi des réactions et des rapports RCS, qui ne sont pas des messages du client. Une
        // réaction se reconnaît à son type : une réaction sans identifiant de message visé n'a pas de `buttonPayload`.
        const unMessage = buttonPayload === null && canalRetour !== 'rcs' && !entrant.reaction && !signalDeBloc(entrant);
        await this.rendreLaMainAMba(tenantId, waId, unMessage ? { transmettre: messageId } : {});
      }
      return;
    }
    const ctx = await this.buildCtx(tenantId, waId, graph);
    const { actions, rest, canal: apresWalk } = await this.walkResolved(tenantId, waId, graph, next, ctx, true, run.id, run.channel ?? 'whatsapp', battement, run.evenement !== null);
    if (run.evenement !== null) await this.prendreLaMain(tenantId, waId, run.id);
    // Le numéro avant tout effet : l'exception sort sans rien écrire, le parcours reste sur son bloc, et le message
    // suivant du contact (après le paiement ou le « Relier ») le fera avancer. Sans elle, chaque message rejouerait
    // l'e-mail ou l'appel API placés avant l'envoi refusé.
    if (envoieParWhatsApp(actions, apresWalk)) await this.deps.verifierNumeroWhatsApp(tenantId);
    // Un contact qui répond est unitaire par nature : ses tags publient.
    // La réponse du contact ne lève pas la garde marketing : un parcours né d'une automation la garde jusqu'au bout.
    const { refus, partis, canal, refusDesBlocs } = await this.apply(tenantId, waId, actions, run.exigeAccordMarketing, undefined, true, run.workflowId, apresWalk, battement, run.evenement);
    // La ligne du journal d'un envoi refusé nomme le message du contact qui l'a déclenché.
    const origine = { workflowId: run.workflowId, runId: run.id, messageId, graph };
    // Même règle qu'au réveil : un envoi refusé n'attend aucune réponse. On clôt le run (en gardant
    // `lastMessageId`, sinon le même message serait re-traité) et on remonte la conversation à un humain.
    if (refus !== null) {
      // eslint-disable-next-line no-console
      console.error(`workflow ${run.workflowId}: envoi refusé pour ${waId} : ${refus}`);
      if (partis === 0 && estUnRefusDAccordMarketing(refus)) {
        // Sans accord marketing, rien de parti : clos SANS passer à l'équipe (même règle qu'au réveil). Une fin de parcours
        // ordinaire : le message du contact, resté sans réponse, part au répondeur comme à la fin d'une chaîne (mêmes
        // conditions que plus bas, saisie recueillie comprise).
        if (!(await ecrire({ currentNode: null, status: 'done', lastMessageId: messageId }))) return;
        const aLuLaSaisie = aRecueilliLaSaisie(graph, actions);
        const unMessage = buttonPayload === null && canalRetour === 'whatsapp' && !entrant.reaction && !aLuLaSaisie && !signalDeBloc(entrant);
        if (!sortieVersHumain) await this.rendreLaMainAMba(tenantId, waId, unMessage ? { transmettre: messageId } : {});
        return;
      }
      if (partis === 0) {
        const clos = await ecrire({ currentNode: null, status: 'inbox', lastMessageId: messageId });
        // La raison au journal, juste avant le passage à l'équipe, seulement si l'écriture a pris : perdue, un autre
        // traitement tient le parcours (la redélivrance du même message écrirait sinon la ligne deux fois).
        if (clos) await this.journaliserRefus(tenantId, waId, origine, refusDesBlocs, 'arret');
        // Aucun bloc n'a demandé la remontée : pas d'affectataire. Pas d'escalade : le contact vient d'écrire,
        // « À traiter » le porte déjà (même raison qu'au bouton sans suite).
        await this.deps.escalateToHuman(tenantId, waId, null, false, run.workflowId, true);
        return;
      }
    }
    const etat = { ...plafonnerAttente(rest, restToState(rest, this.now()), run.evenement !== null, this.now()), lastMessageId: messageId, channel: canal };
    const ecrit = await ecrire(etat);
    if (ecrit) await this.apresSommeil(tenantId, run.id, etat, canal, messageId, graph);
    // Un envoi refusé alors qu'un autre message de l'étape est parti : la raison va au journal, seulement si l'écriture a
    // pris (perdue = un autre traitement tient le parcours, la ligne dirait faux).
    if (ecrit) await this.journaliserRefus(tenantId, waId, origine, refusDesBlocs, 'partiel');
    if (rest.status === 'inbox') {
      await this.deps.escalateToHuman(tenantId, waId, rest.assigneA ?? null, true, run.workflowId, true, rest.groupeA ?? null);
    }
    /**
     * « Aller à » vers un autre scénario, après l'écriture qui a clos CE parcours, et seulement si elle a réussi : perdue,
     * un autre traitement tient le parcours, et sauter en démarrerait un second. Le message qui a déclenché le saut naît
     * déjà reçu dans le parcours d'arrivée (sa redélivrance par Meta n'y serait pas prise pour une réponse). La preuve
     * de fenêtre : un vrai message WhatsApp du contact, sinon (sortie d'agent, retour RCS, réaction) l'état réel.
     * 🔴 Un SIGNAL de bloc n'en est pas un (2026-11-30) : ni l'accusé de Meta, ni le clic sur un lien tracé n'envoient
     * quoi que ce soit à WhatsApp, donc aucun des deux ne rouvre la fenêtre de service. Les prendre pour une preuve
     * faisait partir le premier message du scénario d'arrivée hors fenêtre, refusé en 131047, là où `isWindowOpen`
     * l'aurait retenu.
     */
    if (rest.status === 'aller_a' && ecrit) {
      const prouvee = canalRetour === 'whatsapp' && !sortieAgent && !entrant.reaction && signalDeBloc(entrant) === undefined;
      await this.sauter('aller_a', tenantId, { waId, contactId: run.contactId ?? null },
        { workflowId: run.workflowId, graph, noeudId: rest.nodeId, runId: run.id }, rest.cible,
        {
          fenetreOuverte: prouvee || await this.deps.isWindowOpen(tenantId, waId), sauts: 1, messageDeclencheur: messageId,
          exigeAccordMarketing: run.exigeAccordMarketing, evenement: run.evenement,
        });
    }
    // « Envoyer au MBA » (RC6), après l'écriture qui a clos CE parcours, et seulement si elle a réussi : perdue, un autre
    // traitement tient le parcours. Le message que le contact vient d'écrire est le dernier : l'agent de Meta y répond.
    if (rest.status === 'vers_mba' && ecrit) await this.envoyerAuMba(tenantId, waId, run.workflowId);
    // Chaîne terminée sans attendre de choix : l'agent reprend (`waiting` garde la main, `inbox` la donne à un
    // humain). Si le client a écrit et que la chaîne n'a rien envoyé en retour, son message part chez l'agent,
    // sinon celui-ci reprendrait sans savoir que le client vient d'écrire. Si la chaîne a répondu, l'agent
    // répondrait par-dessus : on ne transmet pas. Jamais après la sortie `humain` d'un agent (`sortieVersHumain`).
    if (rest.status === 'done' && !sortieVersHumain) {
      /**
       * Sauf si la chaîne a déjà recueilli ce message (« Votre e-mail ? », puis « écrire le champ = dernière
       * saisie ») : le transmettre ferait commenter la saisie hors contexte par l'agent. On regarde les blocs
       * réellement traversés, pas le graphe entier. Limite connue : une variable de connecteur
       * `systeme/derniere_saisie` (portée par la requête d'un bloc « Appel HTTP ») n'est pas vue, et le message
       * part quand même. Une détection incomplète laisse l'agent parler, jamais l'inverse.
       */
      const aLuLaSaisie = aRecueilliLaSaisie(graph, actions);
      const sansReponse = buttonPayload === null && canalRetour !== 'rcs' && !entrant.reaction && partis === 0 && !aLuLaSaisie;
      await this.rendreLaMainAMba(tenantId, waId, sansReponse ? { transmettre: messageId } : {});
    }
    // Transition fraîche vers un bloc agent (distincte de la branche du haut, où le run y était déjà) : la
    // réponse fait avancer le parcours jusqu'au bloc agent pour la première fois, typiquement après un template
    // de campagne. On ouvre la session et on enfile le premier tour, sinon l'agent resterait muet. Pas de garde
    // de fenêtre : `advance` n'est déclenché que par un message entrant.
    if (rest.status === 'agent_turn') {
      await this.demarrerTourAgent(tenantId, waId, { id: run.id, workflowId: run.workflowId }, graph, rest.nodeId);
    }
    // Lot 5 (jaune de 4a) : le parcours a traité ce message, même s'il vient de rendre le fil à l'agent de Meta en se
    // terminant : la remise ne doit pas le lui donner une seconde fois (deux voix).
    return true;
    } catch (err) {
      /**
       * L'erreur emporte son contexte : le journal des échecs d'avance a des colonnes `workflow_id`, `run_id` et
       * `canal` que seul ce point connaît (le handler de webhook ne connaît que le contact et le message). On
       * ré-émet la même erreur, avec sa pile, sans changer le flux.
       */
      throw Object.assign(err instanceof Error ? err : new Error(String(err)), {
        contexteAvance: { workflowId: run.workflowId, runId: run.id, canal: canalRetour },
      });
    } finally {
      // Le battement s'arrête avant la libération, dans tous les cas : un renouvellement qui survit à son avance
      // tiendrait un tour que plus personne ne travaille.
      battement.arreter();
      // Libération best-effort (au pire l'attente du bail), dans le `finally` pour que le tour soit rendu même si
      // un envoi jette, sans faire attendre le message suivant du contact.
      await this.deps.runs.libererAvance(run.id, jeton).catch(() => {});
    }
  }
}
