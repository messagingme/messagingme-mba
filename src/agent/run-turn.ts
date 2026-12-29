import type { AgentBrain, UsageTour } from './brain';
import type { AccesCreditIa } from './acces-credit';
import { PlafondModeleAtteint } from '../llm/errors';
import { TourInterrompu } from './brain';
import type { FicheAgent } from './agent-store';
import type { AgentSession, AgentSessionStatus, AgentSessionStore } from './session-store';
import type { AgentTurnJob } from './turn-job';
import type { DernierRecu, RelaisDuTour } from './relais';
import { nonLusApresLaReponse } from './memoire';
import { SORTIE_ECHEC, SORTIE_PLAFOND } from '../../web/lib/partage/sorties-agent';
import { restToState } from '../workflow/executor';
import type { SendRefusal } from '../workflow/executor';
import type { RunState } from '../workflow/run-store.pg';
import type { SortiesMuettes } from '../workflow/branche-humain';
import { messageDe } from '../lib/erreur';
import { estAdresseDeVisiteur } from '../crm/identity';

/** Ce que `runTurn` a besoin de savoir du run, et rien de plus. */
export interface EtatRun {
  status: string;
  currentNode: string | null;
}

/** Résultat d'un envoi : une chaîne non vide vaut refus, le reste vaut succès (`SendRefusal` de l'exécuteur). */
export type ResultatEnvoi = SendRefusal;

export interface RunTurnDeps {
  sessions: Pick<AgentSessionStore,
    'prendreLeTour' | 'clore' | 'ajouterAuTranscript' | 'ajouterCout' | 'finirLeTour' | 'sortieAppliquee' | 'vieillirLeTour' | 'byRun'>;
  brain: AgentBrain;
  /** Relit le run par son id. `null` = introuvable, donc traité comme un run mort. */
  lireRun(tenantId: string, runId: string): Promise<EtatRun | null>;
  /** La fiche d'agent entière (plafonds et inactivité, une seule lecture). `null` = introuvable : on sort en
   *  erreur. */
  agents: { byId(tenantId: string, agentId: string): Promise<FicheAgent | null> };
  /**
   * Écrit l'état du run après un tour qui attend, et pose l'échéance d'inactivité.
   *
   * 🔴 Écriture conditionnelle : seulement si le run attend toujours sur `nodeId`. Pendant les secondes du
   * tour, un opérateur a pu tuer ce run ; l'écrire le ressusciterait, et le balayeur déclencherait plus tard
   * la branche « pas de réponse » d'un parcours fermé exprès (`runs.setStateSiEncoreSur`, garde en SQL).
   * Absente : le parcours attend sans limite.
   */
  majRun?(tenantId: string, runId: string, nodeId: string, state: RunState): Promise<void>;
  /**
   * La conversation telle que le cerveau doit la lire : la mémoire de l'agent. Lue en base plutôt que reçue,
   * `advance` ne portant pas le texte entrant ; `recordInbound` tourne toujours avant, le fil est à jour.
   * Bornée par `depuis`, que le tour pose à `MEMOIRE_JOURS` en arrière (le câblage borne le nombre). Une entrée peut
   * porter son instant (`at`) : le cerveau y lit ce qui précède la session. Absente : l'agent parle sans mémoire.
   */
  lireConversation?(tenantId: string, waId: string, depuis: string): Promise<unknown[]>;
  /**
   * Transcrit les vocaux récents du contact restés sans transcription (`transcrireVocauxPourAgent`,
   * `src/agent/vocaux.ts`), juste AVANT `lireConversation` : la mémoire lit alors ce qu'ils ont dit au lieu de `[audio]`.
   * Ne lève jamais. Absent (aucune clé du Gateway ou aucun modèle de transcription) : les vocaux restent `[audio]`.
   */
  transcrireVocaux?(tenantId: string, waId: string, maintenant: number): Promise<void>;
  /**
   * L'accès de l'espace au Crédit IA (`PgAccesCreditIaStore`) : un solde prépayé positif, ou une Entreprise (illimitée)
   * sous son plafond de sécurité du mois. Absent : aucun plafond de workspace.
   */
  acces?: { acces(tenantId: string): Promise<AccesCreditIa>; illimite(tenantId: string): Promise<boolean> };
  /**
   * Prévient les admins que le crédit est épuisé (`src/repondeur/alerte-credit.ts`, une fois par jour et par espace),
   * quand le tour sort faute de CRÉDIT PRÉPAYÉ : le solde de l'espace, ou le plafond de sa clé chez le Gateway. Pas sur
   * un plafond de la conversation (tours, appels, budget de la fiche), qui ne dit rien du crédit, ni sur le plafond de
   * sécurité d'une Entreprise, qui prévient Julien et pas le client. Ne lève jamais. Absente : aucune alerte.
   */
  alerterCreditEpuise?(tenantId: string): Promise<void>;
  /**
   * L'alerte à l'exploitation (Telegram, limitée par clé) : la clé Vercel d'une Entreprise à son plafond avant celui du
   * mois, qu'aucun client ne peut régler (relecture du lot B).
   */
  alerterExploitation?(cle: string, texte: string): void;
  /** Retire du solde ce que ce tour a coûté. Absent -> rien n'est débité. */
  debiterTenant?(tenantId: string, montantMicroEur: number, sessionId: string): Promise<void>;
  /** Le fil est-il encore à nous ? Absent -> considéré comme oui (suites à deps minimales). */
  mayAct?(tenantId: string, waId: string): Promise<boolean>;
  /**
   * 🔴 Quelles sorties de CE bloc finissent sans que personne ne parle au contact ? `sansSource` : la conversation passe à
   * l'équipe en silence, l'agent le dit donc lui-même (`src/agent/sans-source.ts`). `humain` : le répondeur de l'espace (`workflows.systeme`), ou
   * un parcours dont la sortie `humain` du bloc finit muette (`brancheHumainMuette`, une recette de l'API par exemple :
   * essai réel du 2026-11-02). Le cerveau y garde la phrase de l'escalade (`ContexteTourAgent.repondeur`). Requise : un
   * câblage qui l'oublierait laisserait ces contacts sans aucune réponse à leur demande d'humain.
   */
  sortiesMuettes(tenantId: string, workflowId: string, runId: string, nodeId: string): Promise<SortiesMuettes>;
  /**
   * 🔴 Ce contact a-t-il demandé à ne plus rien recevoir ? La réponse de l'agent ne passe pas par
   * `WorkflowExecutor.apply` mais par `deps.envoyer` : elle a donc sa propre garde. Lue au rang des plafonds,
   * avant le modèle, pour ne pas payer un appel dont on jetterait la réponse. Requise : les tests déclarent
   * `jamaisDesabonne` (`tests/consentement.ts`) au lieu de l'omettre. Le câblage y lit aussi le blocage
   * (`machineSeTaitParWaId`) : un contact bloqué pendant une session ne reçoit plus les réponses de l'agent.
   */
  estDesabonne(tenantId: string, waId: string): Promise<boolean>;
  /**
   * 🔴 Le numéro de l'espace est-il bloqué (délié, ou suspendu faute de paiement, lot 4) ? Lu au rang des plafonds,
   * avant le modèle : un tour dont la réponse ne pourrait pas partir ne se paie pas (`creerNumeroBloqueDeLEspace`).
   * Requise : un câblage qui l'oublierait débiterait le crédit du client pour rien.
   */
  numeroBloque(tenantId: string): Promise<boolean>;
  /**
   * 🔴 Ce contact est-il le numéro d'un autre espace dont la MACHINE vient d'écrire (`src/agent/nos-machines.pg.ts`) ?
   * Deux agents de Messaging Me se répondaient en boucle (2026-10-30) : l'agent se tait alors, au rang des plafonds,
   * sans modèle ni débit. Requise : un câblage qui l'oublierait rouvrirait la boucle.
   */
  ecritParNosMachines(tenantId: string, waId: string): Promise<boolean>;
  /**
   * 🔴 Le message arrivé pendant ce tour (`src/agent/relais.ts`) : le tour qu'il demandait est refusé, un seul est en cours
   * par conversation, et c'est celui-ci qui le rattrape à sa fin. Requise : un câblage qui l'oublierait laisserait ce
   * message sans réponse.
   */
  relais: RelaisDuTour;
  /** Envoie le texte de l'agent, par la même dépendance que le reste du scénario (DRY_RUN honoré, message
   *  journalisé dans le fil). */
  envoyer(tenantId: string, waId: string, texte: string): Promise<ResultatEnvoi>;
  /** Mesure du bloc (Analytics). Optionnelle. */
  mesures?: { record(input: { tenantId: string; workflowId: string; nodeId: string; waId: string; kind: 'sent' | 'failed' }): Promise<void> };
  /** Clôt la session et reprend le scénario par la branche `sortie`. Fournie par le câblage. */
  sortir?(input: { tenantId: string; waId: string; runId: string; sessionId: string; sortie: string }): Promise<void>;
  now?: () => number;
}

/** Le repos d'un parcours après un tour qui attend. Sous-ensemble de `WalkRest` : un tour ne rend que cette
 *  forme, jamais un sommeil ni une fin de chaîne. */
export interface ReposApresTour {
  status: 'waiting';
  nodeId: string;
  /** Échéance d'inactivité. Absente, jamais zéro : voir `reposApresReponse`. */
  timeoutInMs?: number;
}

/** Ce que le tour a fait, pour le journal et les tests. Jamais une exception sur un cas métier. */
export interface ResultatTour {
  fait: 'rejeu' | 'occupe' | 'run_mort' | 'plafond' | 'main_perdue' | 'desabonne' | 'numero_bloque' | 'nos_machines' | 'rien_a_lire' | 'repondu' | 'sorti' | 'scenario_lance' | 'erreur';
  sortie?: string;
  /**
   * Le repos posé sur le parcours, quand le tour s'est terminé en attente. Pour le journal et les tests
   * seulement : l'écriture est faite ici, un appelant qui la referait poserait l'échéance sans la garde du
   * bloc attendu.
   */
  repos?: ReposApresTour;
}

/**
 * Le repos d'un parcours après que l'agent a répondu et attend. Le piège est le zéro : `restToState` écrit
 * un `resume_at` dès que `timeoutInMs` est défini, donc `0` réveillerait le parcours dans la seconde et
 * sortirait l'agent par `timeout`. Une inactivité nulle ou négative veut dire « sans limite » et s'écrit en
 * omettant le champ.
 */
export function reposApresReponse(nodeId: string, inactiviteMinutes: number): ReposApresTour {
  const ms = Math.round(inactiviteMinutes * 60_000);
  return Number.isFinite(ms) && ms > 0
    ? { status: 'waiting', nodeId, timeoutInMs: ms }
    : { status: 'waiting', nodeId };
}

/** Budget de temps d'un tour. Au-delà, on préfère une sortie propre à une conversation qui pend. */
export const DEADLINE_MS = 30_000;

/**
 * 🔴 LA MÉMOIRE D'UN AGENT, pour TOUS les agents (lot 5, amendement du plan du 2026-10-05) : les derniers messages
 * échangés avec le contact, sur trente jours, quelle que soit la conversation (le câblage en garde trente, les plus
 * récents). La borne était l'ouverture de la session : le message qui déclenche un parcours est enregistré AVANT
 * qu'elle s'ouvre, et le premier tour parlait donc à froid, sans le message auquel il répondait.
 */
export const MEMOIRE_JOURS = 30;

/**
 * Persiste le repos du parcours par `restToState`, qui porte le piège du zéro. Best-effort : l'agent a déjà
 * parlé, faire échouer le tour renverrait le job en file, donc le message. On dégrade vers une attente sans
 * échéance.
 */
async function poserEcheance(
  job: AgentTurnJob, repos: ReposApresTour, maintenant: number, deps: RunTurnDeps,
): Promise<void> {
  if (!deps.majRun) return;
  try {
    await deps.majRun(job.tenantId, job.runId, job.nodeId, restToState(repos, maintenant));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`agent: échéance d'inactivité non posée sur le run ${job.runId}`, messageDe(err));
  }
}

/**
 * Le tour est fini et la session reste vivante : on retire la marque de tour en vol, sur les deux seules
 * sorties concernées (l'agent attend, ou un humain a pris la main) ; les autres passent par `clore`. Sans
 * ça, le balayage tuerait une conversation saine. Best-effort, comme `poserEcheance`.
 */
async function finirLeTour(job: AgentTurnJob, sessionId: string, deps: RunTurnDeps): Promise<void> {
  if (!deps.sessions.finirLeTour) return;
  try {
    await deps.sessions.finirLeTour(job.tenantId, sessionId);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`agent: marque de tour non effacée sur la session ${sessionId}`, messageDe(err));
  }
}

/**
 * Enregistre ce qu'un tour a coûté : le solde prépayé du workspace d'abord, le compteur de la session
 * ensuite, avec ses jetons.
 *
 * 🔴 Deux tables, pas d'atomicité possible : le solde passe en premier parce que c'est de l'argent (un raté
 * y fait consommer sans facturer), quand un raté sur la session ne relâche qu'un plafond. Traces distinctes.
 * Best-effort : lever ferait retourner le job en file, donc repayer l'appel et réenvoyer le message.
 */
async function enregistrerCout(
  job: AgentTurnJob, sessionId: string, usage: UsageTour | undefined, deps: RunTurnDeps,
): Promise<void> {
  const coutMicroEur = usage?.coutMicroEur ?? 0;
  if (!usage || !(coutMicroEur > 0)) return;
  if (deps.debiterTenant) {
    try {
      await deps.debiterTenant(job.tenantId, coutMicroEur, sessionId);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`agent: SOLDE DU WORKSPACE NON DÉBITÉ (${coutMicroEur} micro-eur, session ${sessionId})`, messageDe(err));
    }
  }
  try {
    await deps.sessions.ajouterCout(job.tenantId, sessionId, usage);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`agent: coût du tour non enregistré sur la session ${sessionId}`, messageDe(err));
  }
}

/**
 * Clore puis faire sortir : la seule séquence qui converge.
 *
 * Un crash (ou un simple échec de `deps.sortir`) entre les deux écritures laissait la session close et le
 * run en attente sans échéance, introuvable. L'ordre ne s'inverse pas : `sortirDuBlocAgent` fait avancer le
 * parcours, qui peut retomber sur un autre bloc agent et réutiliser la session encore vivante, tours et
 * budget consommés. La réparation passe par la marque : on clôt en laissant `tour_commence_le`, on fait
 * sortir, puis on l'efface. Une panne au milieu laisse l'état que le balayage réclame ; `sortirDuBlocAgent`
 * est idempotente.
 */
async function cloreEtSortir(
  job: AgentTurnJob,
  sessionId: string,
  statut: AgentSessionStatus,
  sortie: string,
  deps: RunTurnDeps,
  suivi?: SuiviDuTour,
): Promise<void> {
  // `sortieDue` seulement s'il y a quelqu'un pour l'appliquer : sans `sortir` câblé, laisser la marque
  // ferait tourner le balayage sur une ligne que personne ne dénouera jamais.
  const close = await deps.sessions.clore(job.tenantId, sessionId, statut, sortie, { sortieDue: deps.sortir !== undefined });
  if (suivi && close === false) suivi.prisParUnAutre = true;
  if (!deps.sortir) return;
  await deps.sortir({ tenantId: job.tenantId, waId: job.waId, runId: job.runId, sessionId, sortie });
  await deps.sessions.sortieAppliquee?.(job.tenantId, sessionId);
}

/** Ce que le tour retient pour le message arrivé pendant lui. */
interface SuiviDuTour {
  /** Le dernier message du contact que ce tour a lu. `undefined` : il n'est pas allé jusqu'à la conversation. */
  lu?: DernierRecu | null;
  /** La session était déjà close quand ce tour a voulu la clore : un autre a pris la conversation, et ce message avec. */
  prisParUnAutre?: boolean;
}

const SESSION_CLOSE_PAR_LE_TOUR: ReadonlySet<ResultatTour['fait']> = new Set(['sorti', 'erreur', 'plafond', 'scenario_lance']);

/**
 * Un message est-il arrivé pendant ce tour ? Relu une fois la marque de tour retirée : le job de ce message, refusé avant,
 * n'est plus qu'un filet ; arrivé après, il prend son tour tout seul, et les deux demandes portent le même numéro, donc une
 * seule passe. Rien quand un humain a pris la main (`main_perdue`), ni quand la machine se tait devant un refus, un numéro
 * bloqué ou une autre machine : ce message n'attend pas l'agent. `resultat` nul : le tour a levé.
 *
 * Best-effort : le tour a parlé, lever remettrait son job en file.
 */
async function rattraperLeMessageArrive(
  job: AgentTurnJob, session: AgentSession, resultat: ResultatTour | null, suivi: SuiviDuTour, deps: RunTurnDeps,
): Promise<void> {
  const suivant = { ...job, raison: 'message' as const, tours: session.tours };
  try {
    /**
     * 🔴 Un visiteur du site passé sur WhatsApp pendant le tour (`PgSuites.relier`) a emporté sa session et son fil. Le tour a lu
     * `mayAct` sur l'ancienne adresse, qui ne porte plus rien : sa réponse a été jetée (`main_perdue`), et le message écrit
     * sur WhatsApp, refusé pendant lui. Le tour se rejoue à la nouvelle adresse.
     */
    if (estAdresseDeVisiteur(job.waId)) {
      const actuelle = await deps.sessions.byRun(job.tenantId, job.runId);
      if (actuelle && actuelle.waId !== job.waId) return await deps.relais.redemander({ ...suivant, waId: actuelle.waId });
    }
    if (suivi.lu === undefined || suivi.prisParUnAutre) return;
    // `rien_a_lire` : le tour s'est tu sur un message sans corps, la session vit, et un texte arrivé pendant lui attend l'agent.
    const vivante = resultat === null || resultat.fait === 'repondu' || resultat.fait === 'rien_a_lire';
    if (!vivante && !SESSION_CLOSE_PAR_LE_TOUR.has(resultat.fait)) return;
    const arrive = await deps.relais.dernierRecu(job.tenantId, job.waId);
    if (arrive === null || arrive.id === suivi.lu?.id) return;
    if (vivante) await deps.relais.redemander(suivant);
    else await deps.relais.confier(job.tenantId, job.waId, arrive);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`agent: MESSAGE ARRIVÉ PENDANT LE TOUR NON RATTRAPÉ (session ${session.id})`, messageDe(err));
  }
}

export async function runTurn(demande: AgentTurnJob, deps: RunTurnDeps): Promise<ResultatTour> {
  // 1. Prendre le tour (verrou optimiste). `null` vaut rejeu : pg-boss est at-least-once, et un réveil
  // différé peut arriver après que le contact a fait avancer le tour. `occupe` : un autre tour est en cours dans la
  // session, c'est lui qui rattrape ce message ; le job n'est gardé qu'au cas où il mourrait.
  const session = await deps.sessions.prendreLeTour(demande.tenantId, demande.sessionId, demande.tours, demande.filet === true);
  if (session === 'occupe') {
    await deps.relais.garder(demande);
    return { fait: 'occupe' };
  }
  if (!session) return { fait: 'rejeu' };
  // 🔴 L'adresse de la session, pas celle de la demande : un visiteur du Live Chat passé sur WhatsApp entre les deux
  // (`PgSuites.relier`) y a emporté sa conversation, et ce tour prend le rang de celui que son message WhatsApp a demandé.
  const { filet: _filet, ...sansFilet } = demande;
  const job: AgentTurnJob = { ...sansFilet, waId: session.waId };
  const suivi: SuiviDuTour = {};
  let resultat: ResultatTour;
  try {
    resultat = await jouerLeTour(job, session, suivi, deps);
  } catch (err) {
    // 🔴 Un tour qui lève (la base, ou Meta à l'envoi) laisse sa marque : pg-boss le rejoue, le numéro a avancé, donc rien
    // ne repart. Sans ce geste, la marque refuserait aussi la relance du contact, seule à pouvoir ranimer la conversation.
    try {
      await deps.sessions.vieillirLeTour?.(job.tenantId, session.id);
    } catch (panne) {
      // eslint-disable-next-line no-console
      console.error(`agent: marque du tour en échec non vieillie (session ${session.id})`, messageDe(panne));
    }
    await rattraperLeMessageArrive(job, session, null, suivi, deps);
    throw err;
  }
  await rattraperLeMessageArrive(job, session, resultat, suivi, deps);
  return resultat;
}

/** Combien de fois la passe des vocaux se rejoue quand un message arrive pendant elle. */
const PASSES_VOCAUX = 2;

/**
 * Les vocaux transcrits, puis le dernier message que le tour aura lu.
 *
 * 🔴 Noté AVANT chaque passe : un vocal arrivé pendant qu'on transcrit le précédent se lirait `[audio]`, et passerait pour lu.
 * La passe se rejoue donc quand un message est arrivé pendant elle ; s'il en arrive encore, il reste non lu, et le tour
 * suivant le prend. Noté avant la lecture de la conversation aussi : après, un message arrivé entre les deux serait perdu.
 */
async function preparerLaLecture(job: AgentTurnJob, session: AgentSession, maintenant: number, suivi: SuiviDuTour, deps: RunTurnDeps): Promise<void> {
  const dernier = async (): Promise<DernierRecu | null | undefined> => {
    try {
      return await deps.relais.dernierRecu(job.tenantId, job.waId);
    } catch (err) {
      // Le tour se joue quand même ; un message arrivé pendant lui ne serait pas rattrapé.
      // eslint-disable-next-line no-console
      console.error(`agent: dernier message du contact illisible pour la session ${session.id}`, messageDe(err));
      return undefined;
    }
  };
  suivi.lu = await dernier();
  if (!deps.transcrireVocaux) return;
  for (let passe = 1; passe <= PASSES_VOCAUX; passe += 1) {
    try {
      await deps.transcrireVocaux(job.tenantId, job.waId, maintenant);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`agent: vocaux non transcrits pour la session ${session.id}`, messageDe(err));
    }
    const ensuite = await dernier();
    if (ensuite === undefined || ensuite?.id === suivi.lu?.id || passe === PASSES_VOCAUX) return;
    suivi.lu = ensuite;
  }
}

async function jouerLeTour(
  job: AgentTurnJob, session: AgentSession, suivi: SuiviDuTour, deps: RunTurnDeps,
): Promise<ResultatTour> {
  const maintenant = deps.now ? deps.now() : Date.now();

  // 2. Relire le run : exiger qu'il attende toujours sur ce bloc rend sûr tout chemin qui tue un run
  // `waiting` sans connaître les sessions d'agent, présent ou futur.
  const run = await deps.lireRun(job.tenantId, job.runId);
  if (!run || run.status !== 'waiting' || run.currentNode !== job.nodeId) {
    await deps.sessions.clore(job.tenantId, session.id, 'erreur');
    return { fait: 'run_mort' };
  }

  // 3. Les plafonds, avant d'appeler le cerveau : on ne paie pas un appel dont on jettera la réponse, et une
  // injection qui fait boucler l'agent brûlerait le compte prépayé.
  const fiche = await deps.agents.byId(job.tenantId, session.agentId);
  // 🔴 Un agent désactivé (ou en brouillon) ne répond plus, comme le promet le bloc du builder (« ce bloc ne répondra pas
  // tant qu'il ne l'est pas de nouveau ») : même sortie qu'une fiche introuvable, par la branche d'échec, qui remonte la
  // conversation à l'équipe quand elle n'est pas câblée (relance de panier avec agent IA, décision 7 du 2026-11-20).
  if (!fiche || fiche.status !== 'active') {
    // Même traitement que les autres échecs : sortir par la branche d'échec plutôt que laisser le run en attente.
    // eslint-disable-next-line no-console
    console.error(`agent: fiche introuvable ou agent inactif pour l'agent ${session.agentId}, session ${session.id} close`);
    await cloreEtSortir(job, session.id, 'erreur', SORTIE_ECHEC, deps);
    return { fait: 'erreur', sortie: SORTIE_ECHEC };
  }
  // 🔴 Le crédit, lu avec les autres plafonds, donc avant l'appel au modèle. Prépayé vide, ou Entreprise à son plafond
  // de sécurité du mois : tous les agents du workspace s'arrêtent, par la même branche que les autres plafonds.
  const acces: AccesCreditIa = deps.acces ? await deps.acces.acces(job.tenantId) : 'ok';
  if (acces !== 'ok'
    || session.tours > fiche.plafonds.maxTours
    || session.appelsOutils > fiche.plafonds.maxAppelsOutils
    || session.coutMicroEur >= fiche.plafonds.budgetMicroEur) {
    // Faute de crédit prépayé, et seulement alors : les admins l'apprennent par e-mail (une fois par jour). Le plafond
    // d'une Entreprise prévient Julien (`src/agent/plafond-ia.ts`), pas le client.
    if (acces === 'epuise') await deps.alerterCreditEpuise?.(job.tenantId);
    await cloreEtSortir(job, session.id, 'plafond', SORTIE_PLAFOND, deps);
    return { fait: 'plafond', sortie: SORTIE_PLAFOND };
  }

  /**
   * 3bis. Le refus du contact, au même rang que les plafonds. La machine se tait, sans clore la session ni
   * sortir par l'échec : le message reste dans l'Inbox, où un opérateur peut encore répondre à la main (et
   * accuser réception du désabonnement). Même forme que `mayAct` : échéance posée, tour fini proprement.
   */
  if (await deps.estDesabonne(job.tenantId, job.waId)) {
    const repos = reposApresReponse(job.nodeId, fiche.inactiviteMinutes);
    await poserEcheance(job, repos, maintenant, deps);
    await finirLeTour(job, session.id, deps);
    return { fait: 'desabonne', repos };
  }

  /**
   * 3ter. Le numéro bloqué (lot 4), de la même façon : sa réponse ne partirait pas, donc ni modèle ni débit. La session
   * reste ouverte et le parcours attend : une fois l'abonnement renouvelé, le prochain message relance l'agent. Un
   * visiteur du site n'est pas concerné : sa réponse ne passe pas par ce numéro.
   */
  if (!estAdresseDeVisiteur(job.waId) && await deps.numeroBloque(job.tenantId)) {
    const repos = reposApresReponse(job.nodeId, fiche.inactiviteMinutes);
    await poserEcheance(job, repos, maintenant, deps);
    await finirLeTour(job, session.id, deps);
    return { fait: 'numero_bloque', repos };
  }

  /**
   * 3quater. Une machine de Messaging Me écrit à une autre (2026-10-30) : l'agent se tait de la même façon, pour que deux
   * agents ne se répondent pas en boucle sur le crédit de leurs clients. Le prochain message tapé par une personne depuis
   * ce numéro le relance.
   */
  if (await deps.ecritParNosMachines(job.tenantId, job.waId)) {
    const repos = reposApresReponse(job.nodeId, fiche.inactiviteMinutes);
    await poserEcheance(job, repos, maintenant, deps);
    await finirLeTour(job, session.id, deps);
    return { fait: 'nos_machines', repos };
  }

  /**
   * Quelles sorties de ce bloc laisseraient le contact sans un mot ? Lu HORS du `try` du cerveau, comme la fiche et le solde : un
   * raté de la base fait rejouer le job par pg-boss, au lieu de clore la session en erreur et de sortir par `echec`.
   */
  const muettes = await deps.sortiesMuettes(job.tenantId, job.workflowId, job.runId, job.nodeId);

  // La conversation est lue après les plafonds. Une lecture qui échoue ne tue pas le tour : l'agent parlera
  // sans mémoire, dégradé mais utilisable. Hors du `try` du cerveau : rien ici ne lève (chaque lecture a le sien).
  let transcript: unknown[] = [];
  let lue = false;
  if (deps.lireConversation) {
    // Les vocaux d'abord : leur transcription rangée, la lecture qui suit la trouve (`entreeDeMemoire`).
    await preparerLaLecture(job, session, maintenant, suivi, deps);
    try {
      transcript = await deps.lireConversation(job.tenantId, job.waId, new Date(maintenant - MEMOIRE_JOURS * 86_400_000).toISOString());
      if (session.derniereReponse) transcript = nonLusApresLaReponse(transcript, session.derniereReponse);
      lue = true;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`agent: conversation illisible pour la session ${session.id}, tour sans mémoire`, messageDe(err));
    }
  }

  /**
   * 3quinquies. Rien à lire (2026-12-29) : la conversation a été lue et elle est vide. La mémoire ne garde que les messages
   * qui ont un corps, et un premier message peut ne pas en avoir (celui que Meta ne transmettait pas, ce jour-là). Un
   * modèle appelé avec sa seule consigne refuse (Claude Haiku, deux fois en production ce jour-là : sortie par l'échec et
   * alerte) ou salue dans le vide. La machine se tait donc, comme devant un refus du contact : ni modèle ni débit, la
   * session reste ouverte et le prochain message lisible relance l'agent. Une lecture EN ÉCHEC n'entre pas ici.
   */
  if (lue && transcript.length === 0) {
    // eslint-disable-next-line no-console
    console.warn(`agent: rien à lire pour la session ${session.id}, le tour se tait`);
    const repos = reposApresReponse(job.nodeId, fiche.inactiviteMinutes);
    await poserEcheance(job, repos, maintenant, deps);
    await finirLeTour(job, session.id, deps);
    return { fait: 'rien_a_lire', repos };
  }

  // 4. Le cerveau, sous une échéance dure.
  let decision;
  try {
    // 🔴 L'échéance du cerveau part d'ICI, après la transcription des vocaux : prise en tête du tour, la passe la
    // mangeait, et un vocal long faisait sortir la conversation par l'échec (relecture du 2026-12-10). `DEADLINE_MS`
    // reste le budget du seul cerveau ; la passe a le sien (`BUDGET_VOCAUX_MS`, `src/agent/vocaux.ts`).
    const debutCerveau = deps.now ? deps.now() : Date.now();
    decision = await deps.brain.penser({
      agentId: session.agentId,
      tenantId: job.tenantId,
      transcript,
      deadline: debutCerveau + DEADLINE_MS,
      // Où en est ce tour : les identifiants que les outils exigent et les compteurs des plafonds. Le
      // cerveau réel lève s'il manque : un tour sans contexte exécuterait les outils d'une conversation dans une
      // autre.
      tour: {
        sessionId: session.id,
        runId: job.runId,
        workflowId: job.workflowId,
        waId: job.waId,
        appelsDejaFaits: session.appelsOutils,
        coutDejaMicroEur: session.coutMicroEur,
        // La mémoire déborde la session : l'annonce d'IA, elle, ne compte que ce qui suit son ouverture.
        sessionOuverteLe: session.ouvertLe,
        repondeur: muettes.humain,
        sansSourceMuette: muettes.sansSource,
      },
    });
  } catch (err) {
    // 🔴 Un aller-retour déjà facturé se paie, même quand le suivant échoue : `TourInterrompu` porte ce qui a
    // été dépensé.
    if (err instanceof TourInterrompu) await enregistrerCout(job, session.id, err.usage, deps);
    // Un plafond atteint chez le Gateway n'est pas un échec : même branche que le solde épuisé, vu de l'autre
    // côté. L'erreur peut voyager emballée dans `TourInterrompu`.
    const cause = err instanceof TourInterrompu ? err.erreur : err;
    if (cause instanceof PlafondModeleAtteint) {
      // Le plafond de la clé de l'espace est le crédit acheté, vu par le Gateway : c'est un crédit épuisé. Sauf pour une
      // Entreprise, dont la clé garde un mois de plafond d'avance (`src/agent/plafond-ia.ts`) : l'atteindre dit une clé
      // pas remontée à temps, ce que le journal dit, et pas un client à prévenir.
      if (deps.acces && await deps.acces.illimite(job.tenantId)) {
        // eslint-disable-next-line no-console
        console.error(`agent: plafond de la clé Vercel atteint pour l'Entreprise ${job.tenantId}, avant son plafond du mois`);
        deps.alerterExploitation?.(`cle-entreprise:${job.tenantId}`, `la clé Vercel de l’Entreprise ${job.tenantId} est à son plafond avant celui du mois : ses agents se taisent. Remonter sa clé (le balayage horaire, ou /ops > Offre).`);
      } else {
        await deps.alerterCreditEpuise?.(job.tenantId);
      }
      await cloreEtSortir(job, session.id, 'plafond', SORTIE_PLAFOND, deps, suivi);
      return { fait: 'plafond', sortie: SORTIE_PLAFOND };
    }
    // eslint-disable-next-line no-console
    console.error(`agent: le tour a échoué pour la session ${session.id}`, messageDe(err));
    await cloreEtSortir(job, session.id, 'erreur', SORTIE_ECHEC, deps, suivi);
    return { fait: 'erreur', sortie: SORTIE_ECHEC };
  }

  // Le coût est enregistré juste après la décision : tous les chemins qui suivent l'ont déjà engagé chez le
  // fournisseur.
  await enregistrerCout(job, session.id, decision.usage, deps);

  /**
   * 🔴 4bis. UN OUTIL A LANCÉ UN SCÉNARIO (RC4, `mba_lancer_scenario`) : il a pris la conversation, et la dépendance de
   * l'outil a déjà clos la session et le parcours de l'agent (`creerGestesEnvoiAgent`). Plus rien à faire ici : ni
   * envoi (c'est le scénario qui parle), ni échéance (le parcours n'attend plus), ni sortie du bloc. Faire sortir le
   * bloc ferait repartir le parcours de l'agent DERRIÈRE le scénario lancé, ou avancer un autre parcours qui attend
   * sur un bloc agent.
   */
  if (decision.scenarioLance) return { fait: 'scenario_lance' };

  // 5. Relire `mayAct` juste avant d'envoyer : un opérateur a pu prendre la main pendant le tour. On ne clôt
  // pas la session (gel transitoire), mais on pose l'échéance d'inactivité, qu'`advance` vient d'effacer,
  // pour que le balayage ramasse un fil jamais rendu. Sauf quand c'est ce tour qui vient de passer la main
  // (`mainPriseParCeTour`, qui vient de l'écriture et non d'une relecture) : sinon la dernière phrase de
  // l'agent serait jetée.
  if (deps.mayAct && !decision.mainPriseParCeTour && !(await deps.mayAct(job.tenantId, job.waId))) {
    const repos = reposApresReponse(job.nodeId, fiche.inactiviteMinutes);
    await poserEcheance(job, repos, maintenant, deps);
    await finirLeTour(job, session.id, deps);
    return { fait: 'main_perdue', repos };
  }

  // 6 et 7. Envoyer, puis mesurer. `texte: null` est nominal : c'est le bloc aval qui parle.
  if (decision.texte !== null && decision.texte !== '') {
    const res = await deps.envoyer(job.tenantId, job.waId, decision.texte);
    const refuse = typeof res === 'string' && res !== '';
    if (deps.mesures) {
      await deps.mesures.record({
        tenantId: job.tenantId, workflowId: job.workflowId, nodeId: job.nodeId, waId: job.waId,
        kind: refuse ? 'failed' : 'sent',
      });
    }
    if (refuse) {
      // Le contact n'a rien reçu : sortie par la branche d'échec, le scénario reprend avec le repli du client.
      // eslint-disable-next-line no-console
      console.error(`agent: envoi refusé pour ${job.waId} : ${res}`);
      await cloreEtSortir(job, session.id, 'erreur', SORTIE_ECHEC, deps, suivi);
      return { fait: 'erreur', sortie: SORTIE_ECHEC };
    }
    // `lu` : ce que cette réponse a lu du contact, pour que le tour suivant replace le reste après elle.
    await deps.sessions.ajouterAuTranscript(job.tenantId, session.id, {
      role: 'agent', texte: decision.texte, ...(suivi.lu ? { lu: suivi.lu.le } : {}),
    });
  }

  // 8. Sortir, ou attendre sous échéance : le run reste `waiting` (une réponse du contact le reprend) et
  // porte un `resume_at` que le balayeur de réveil consomme, le mécanisme du bloc Question.
  if (decision.sortie === null) {
    const repos = reposApresReponse(job.nodeId, fiche.inactiviteMinutes);
    await poserEcheance(job, repos, maintenant, deps);
    await finirLeTour(job, session.id, deps);
    return { fait: 'repondu', repos };
  }
  await cloreEtSortir(job, session.id, 'sortie', decision.sortie, deps, suivi);
  return { fait: 'sorti', sortie: decision.sortie };
}
