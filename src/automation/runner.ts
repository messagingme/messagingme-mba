import { besoinsDesClauses, evaluateConditionGroup } from '../workflow/conditions';
import { estUnRefusNormalDeDepart, raisonDuPlafondHoraire, texteDuRefusDeDepart } from './refus-de-depart';
import type { BesoinsContexte, EvalContext } from '../workflow/conditions';
import { matchesTrigger, isInCooldown, typeDeLancementDe, antiRebondParDefaut, plafondHoraireDe, POSSESSEUR_LIEN_CHAINE, POSSESSEUR_PUBLICITE, POSSESSEUR_WIDGET } from './match';
import type { SourceOffres } from '../offres/offre.pg';
import type { AutomationRow, AutomationEvent, AutomationTriggerKind } from './match';
import type { DemandeAutomatisme } from '../workflow/lancements';
import { NumeroBloqueError } from '../meta/numero-delie';
import { marqueurAvantDate } from './avant-date';
import { CreditWhatsappRefus, CreditWhatsappRefusApresEffets } from '../credit-whatsapp/refus';
import { messageDe } from '../lib/erreur';
import { appliquerConsentement } from '../api/consentement';
import type { DepsConsentement, IssueConsentement } from '../api/consentement';

/** La source de l'accord écrit par une automation attestée : la fiche dit quelle automation l'a posé. */
export function sourceAccordAutomation(automationId: string): string {
  return `automation:${automationId}`;
}

/**
 * L'écriture de l'accord d'une automation, telle que le câblage la donne au runner : la fiche du numéro, puis le
 * consentement partagé (`appliquerConsentement`, autorité `api` : un STOP rend `refuse`, il ne se lève jamais par
 * machine), journalisé avec l'origine `automation`. `consentement` vient de `depsConsentementDe`, jamais d'une
 * construction à la main. Le dépôt est appelé sur son objet (`this` gardé).
 */
export function ecrivainDAccord(
  contacts: { findIdByWaId(tenantId: string, waId: string): Promise<string | null> },
  consentement: DepsConsentement,
): AutomationRunnerDeps['ecrireAccord'] {
  return async (tenantId, waId, source) => {
    const contactId = await contacts.findIdByWaId(tenantId, waId);
    if (contactId === null) return 'inconnu';
    return appliquerConsentement(consentement, tenantId, contactId, 'opted_in', source, 'automation');
  };
}

/**
 * Déclenche les scénarios abonnés à un événement. IO injectée, testable sans base ; le matching pur vit dans
 * `./match`, l'évaluation des conditions dans `workflow/conditions`.
 *
 * Trois filtres, du moins cher au plus cher : le déclencheur correspond (pur), le contact n'est pas en
 * anti-rebond (une requête par candidate), le `conditionGroup` est satisfait (contexte construit une fois, et
 * seulement si besoin).
 */
export interface AutomationRunnerDeps {
  /**
   * Ce contact est-il bloqué ? Un contact bloqué ne déclenche plus aucune automation : son message est
   * enregistré et lisible, mais rien ne part vers lui. Absente : aucun contact n'est bloqué.
   */
  contacts?: { isBlockedByWaId(tenantId: string, waId: string): Promise<boolean> };
  /** Les automations de l'espace et leurs déclenchements. */
  automations: {
    /** Automations actives du tenant pour ces types de déclencheur (index partiel `enabled`). */
    listEnabled(tenantId: string, kinds: readonly AutomationTriggerKind[]): Promise<AutomationRow[]>;
    /** Dernier déclenchement de cette automation pour ce contact. null = jamais déclenché. */
    lastFiredAt(automationId: string, waId: string): Promise<Date | null>;
    /**
     * Enregistre le déclenchement (upsert), avant le démarrage. `marqueur` retient pour quelle occurrence on a
     * tiré (seul `avant_date`) : avec lui c'est un claim, `false` si un autre tour a déjà tiré pour cette
     * occurrence. Sans marqueur, l'écriture est inconditionnelle et rend toujours `true`.
     */
    markFired(automationId: string, waId: string, marqueur?: string): Promise<boolean>;
    /**
     * Annule le déclenchement enregistré quand le scénario n'a pas démarré (`false` ou une raison) : les gardes de
     * l'exécuteur agissent avant tout envoi, et consommer l'anti-rebond avalerait la prochaine vraie demande du
     * client. Aussi sur un `NumeroDelieError`, sauf pour `avant_date` (voir le `catch` de `runAutomations`).
     */
    clearFired(automationId: string, waId: string): Promise<void>;
    /** Déclenchements de cette automation depuis `since`, pour le plafond horaire. Absent : aucun plafond. */
    firedSince?(automationId: string, since: Date): Promise<number>;
    /**
     * Les `n` automations du client les plus anciennes (allumées, sans propriétaire, la population que compte la limite
     * de l'offre) : sous une limite, seules elles tirent encore (le gel, lot 6, B2a). Lue seulement pour un espace limité.
     */
    plusAnciennes(tenantId: string, n: number): Promise<ReadonlySet<string>>;
  };
  /**
   * L'offre de l'espace (`OffresEnCache`, lot 6) : le gel au retour en Base. Une offre illisible se lit Entreprise, donc
   * ne gèle rien.
   */
  offres: SourceOffres;
  /**
   * État du contact pour évaluer un `conditionGroup`. null = contact introuvable : les automations à condition
   * sont ignorées (on ne déclenche pas sur un filtre non vérifié). Non appelé si aucune candidate n'a de
   * condition. `besoins` : les champs système qu'une condition teste (dernier message reçu, langue détectée), lus
   * seulement si l'une des candidates en porte une, comme pour un bloc Condition de scénario.
   */
  evalContext(tenantId: string, waId: string, besoins?: BesoinsContexte): Promise<EvalContext | null>;
  /**
   * Démarre le scénario. `true` = parti ; `false` ou une chaîne (la raison du refus) = pas parti (fil détenu,
   * bloc absent, scénario supprimé).
   *
   * La demande est construite ICI, type de lancement compris (`typeDeLancementDe`) : le câblage la transmet telle
   * quelle à l'entrée des lancements (`src/workflow/lancements.ts`), qui en tire la reprise du fil, la publication
   * des étiquettes et la garde de fenêtre. Un seul objet, et pas des paramètres : une flèche à moins de paramètres
   * reste assignable à un contrat qui en déclare plus, et le dernier serait avalé en silence.
   */
  startWorkflow(demande: DemandeAutomatisme): Promise<boolean | string>;
  /**
   * Écrit l'accord marketing sur la fiche, pour une automation attestée (`accordMarketing`, décision 6 du 2026-11-02).
   * Requise : un câblage qui l'oublierait laisserait chaque attestation sans effet, sans bruit. Le câblage passe par
   * `ecrivainDAccord`, jamais par une écriture d'autorité `scenario`, qui lèverait un STOP.
   */
  ecrireAccord(tenantId: string, waId: string, source: string): Promise<IssueConsentement | 'inconnu'>;
  /**
   * Consigne au journal des échecs de scénario le refus de démarrage d'une automation (le scénario rend une raison, rien
   * n'est parti), sauf les refus normaux (`src/automation/refus-de-depart.ts`) : l'écran des erreurs de la console le
   * montre, et le suivi après séance le compte. Requise : un câblage qui l'oublierait perdrait le journal en silence.
   * Appelée au mieux : son échec n'empêche ni l'effacement du tir, ni les automations suivantes.
   */
  journaliserRefusDeDepart(e: { tenantId: string; waId: string; workflowId: string; erreur: string }): Promise<void>;
  /** Anti-rebond appliqué aux automations qui n'ont rien réglé (`cooldownSeconds` null). */
  defaultCooldownSeconds: number;
  /**
   * Plafond de déclenchements par automation et par heure, par défaut pour l'instance. L'anti-rebond est par
   * contact et ne borne rien à l'échelle d'une population : ce plafond est la seule chose qui borne la facture
   * d'un événement de masse. Le `maxFiresPerHour` propre d'une automation l'emporte, plus strict comme plus
   * large, et un webhook entrant n'y est pas soumis (`plafondHoraireDe`).
   */
  maxFiresPerHour?: number;
  now?: () => number;
}

/**
 * Ce qui restreint un tour d'évaluation, quand l'appelant en sait plus que le déclencheur : le routage d'un
 * lead publicitaire exige que seule l'automation de la publicité soit évaluée (une automation `ctwa_ad` sans
 * pub précise veut dire « n'importe quelle pub »). Aucun filtre n'est dispensé : l'automation nommée passe
 * quand même l'anti-rebond, sa condition et son plafond.
 */
export interface OptionsRun {
  /** `null` = aucune restriction. */
  seuleAutomation: string | null;
}

const SANS_RESTRICTION: OptionsRun = { seuleAutomation: null };

/** Les types de déclencheur qu'un événement donné peut activer (évite de charger des automations hors sujet). */
export function kindsFor(ev: AutomationEvent): AutomationTriggerKind[] {
  if (ev.kind === 'message') return ['keyword', 'new_contact', 'ctwa_ad'];
  if (ev.kind === 'tag_added') return ['tag_added'];
  if (ev.kind === 'hubspot_deal_stage') return ['hubspot_deal_stage'];
  if (ev.kind === 'webhook') return ['webhook'];
  if (ev.kind === 'avant_date') return ['avant_date'];
  if (ev.kind === 'risque_eleve') return ['risque_eleve'];
  if (ev.kind === 'agent_action') return ['agent_action'];
  if (ev.kind === 'calendly') return [ev.declencheur];
  if (ev.kind === 'calendly_sans_rdv') return ['calendly_sans_rdv'];
  // Une analyse sert deux déclencheurs : « conversation analysée » (chaque analyse) et « un champ devient »
  // (seulement quand la copie sur la fiche change). Branche explicite : un genre ajouté demain ne compile pas
  // tant qu'il n'a pas la sienne.
  if (ev.kind === 'analysis') return ['conversation_analyzed', 'analyse_devient'];
  const _jamais: never = ev;
  return [];
}

/** Ce que lit le choix des candidates : les automations allumées, et l'offre pour le gel. */
type DepsCandidates = {
  automations: Pick<AutomationRunnerDeps['automations'], 'listEnabled' | 'plusAnciennes'>;
  offres: SourceOffres;
};

/**
 * 🔴 LE GEL AU RETOUR EN BASE (lot 6, livraison B2a, spec § 7, décision de Julien du 2026-10-07) : ce que l'offre laisse
 * encore tirer. Une chaîne et une publicité se taisent quand leur fonction est fermée ; un widget (qui démarre un scénario
 * du client) se tait sans `scenarios`, comme tout autre démarrage d'un scénario du client (décision de Julien) ; une
 * automation du client tire si l'offre n'a pas de limite, sinon seulement parmi les plus anciennes, dans la limite.
 * Rien n'est éteint en base : au réabonnement, tout retire. La liste des plus anciennes n'est lue que pour un espace
 * limité qui a une candidate du client. ⚠️ Un propriétaire inconnu demain se range avec le client, mais la liste des
 * plus anciennes ne compte que les automations SANS propriétaire : sous une limite, il ne tirerait jamais. À déclarer ici.
 */
async function permisesParLOffre(tenantId: string, candidates: AutomationRow[], deps: DepsCandidates): Promise<AutomationRow[]> {
  const { droits } = await deps.offres.offreDe(tenantId);
  const limite = droits.limites.automations;
  const duClient = (a: AutomationRow) => a.possedePar !== POSSESSEUR_LIEN_CHAINE && a.possedePar !== POSSESSEUR_PUBLICITE
    && a.possedePar !== POSSESSEUR_WIDGET;
  const anciennes = limite !== null && candidates.some(duClient) ? await deps.automations.plusAnciennes(tenantId, limite) : null;
  const enPause: string[] = [];
  const permises = candidates.filter((a) => {
    let permise: boolean;
    if (a.possedePar === POSSESSEUR_LIEN_CHAINE) permise = droits.fonctions.has('chaines');
    else if (a.possedePar === POSSESSEUR_PUBLICITE) permise = droits.fonctions.has('publicites');
    else if (a.possedePar === POSSESSEUR_WIDGET) permise = droits.fonctions.has('scenarios');
    else permise = limite === null || (anciennes?.has(a.id) ?? false);
    if (!permise) enPause.push(a.id);
    return permise;
  });
  if (enPause.length > 0) {
    // Une automation n'a aucun écran pour ce refus : ce journal est le seul endroit où il se lit. Une ligne par
    // événement, pas une par automation : un espace qui en a beaucoup en pause écrirait sinon à chaque message.
    // eslint-disable-next-line no-console
    console.log(`automations en pause, hors de l'offre de l'espace ${tenantId} : ${enPause.join(', ')}`);
  }
  return permises;
}

/**
 * Les automations qu'un événement peut faire tirer : allumées, dont le déclencheur correspond, permises par l'offre (le
 * gel). L'anti-rebond, la condition et le plafond restent au runner. Lue aussi par `POST /hubspot/deal-stage`, qui ne
 * crée la fiche d'un lead inconnu que si l'une correspond (décision 7 du 2026-11-02) : une seule définition, sinon la
 * route créerait des fiches pour une automation que le runner écarterait.
 */
export async function automationsCandidates(
  tenantId: string,
  ev: AutomationEvent,
  deps: DepsCandidates,
  opts: OptionsRun = SANS_RESTRICTION,
): Promise<AutomationRow[]> {
  // La restriction s'applique avant la mise en correspondance : « seule celle-là » ne doit pas dépendre de la
  // configuration des automations écartées.
  const candidates = (await deps.automations.listEnabled(tenantId, kindsFor(ev)))
    .filter((a) => opts.seuleAutomation === null || a.id === opts.seuleAutomation)
    .filter((a) => a.enabled && matchesTrigger(a, ev));
  return candidates.length === 0 ? [] : permisesParLOffre(tenantId, candidates, deps);
}

/** Consigne, au mieux, qu'une automation n'est pas partie (`journaliserRefusDeDepart`) : son échec n'arrête rien. */
async function journaliserRefus(
  deps: Pick<AutomationRunnerDeps, 'journaliserRefusDeDepart'>, a: AutomationRow, contact: { tenantId: string; waId: string }, raison: string,
): Promise<void> {
  try {
    await deps.journaliserRefusDeDepart({ ...contact, workflowId: a.workflowId, erreur: texteDuRefusDeDepart(a.name, raison) });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`automation ${a.id} : refus de départ non journalisé :`, messageDe(err));
  }
}

/**
 * Évalue les automations d'un tenant contre un événement et démarre celles qui passent les trois filtres ;
 * renvoie le nombre de scénarios démarrés. Isolation par automation : une automation qui échoue ne doit ni
 * empêcher les autres, ni faire échouer l'appelant (le job webhook est partagé).
 */
export async function runAutomations(
  tenantId: string,
  ev: AutomationEvent,
  deps: AutomationRunnerDeps,
  opts: OptionsRun = SANS_RESTRICTION,
): Promise<number> {
  const now = deps.now ?? (() => Date.now());
  // 🔴 Contact bloqué : son message reste enregistré, mais il ne déclenche plus rien. C'est le seul point
  // d'entrée des automations, donc la seule garde nécessaire côté scénarios.
  if (deps.contacts && (await deps.contacts.isBlockedByWaId(tenantId, ev.waId))) return 0;
  const permises = await automationsCandidates(tenantId, ev, deps, opts);
  if (permises.length === 0) return 0;

  // Contexte contact construit une seule fois, et seulement si une candidate porte une condition.
  let ctx: EvalContext | null = null;
  let ctxLoaded = false;

  // La fenêtre de service 24 h n'est prouvée ouverte que par un message entrant WhatsApp : le scénario peut
  // alors ouvrir par un message rapide ou un formulaire. Un message RCS ne passe pas par Meta et n'ouvre aucune
  // fenêtre : sans le test du canal, le message rapide partirait en 131047. Le chat du site, lui, n'a pas de fenêtre.
  const windowOpen = ev.kind === 'message' && ev.channel !== 'rcs';

  let started = 0;
  for (const a of permises) {
    try {
      // Pas d'anti-rebond pour `avant_date` : l'unicité y est tenue par le marqueur d'occurrence, et l'anti-rebond
      // empêcherait un rendez-vous reporté à l'intérieur du délai de redonner son rappel. Ni pour une relance Calendly :
      // une par invitation (le marqueur), et le balayage écarte déjà un contact relancé dans le délai.
      if (ev.kind !== 'avant_date' && ev.kind !== 'calendly_sans_rdv') {
        const last = await deps.automations.lastFiredAt(a.id, ev.waId);
        // Le défaut dépend du déclencheur : 30 jours pour « risque élevé » (`antiRebondParDefaut`).
        if (isInCooldown(last, a.cooldownSeconds, antiRebondParDefaut(a.triggerKind, deps.defaultCooldownSeconds), now())) continue;
      }

      if (a.conditionGroup) {
        if (!ctxLoaded) {
          // Construit une fois pour toutes les candidates : il charge ce que l'UNE d'elles demande.
          const besoins: BesoinsContexte = {
            derniereSaisie: false,
            ...besoinsDesClauses(permises.flatMap((x) => x.conditionGroup?.clauses ?? [])),
          };
          ctx = await deps.evalContext(tenantId, ev.waId, besoins);
          ctxLoaded = true;
        }
        // Contact introuvable : on ne peut pas vérifier le filtre, donc on ne déclenche pas.
        if (!ctx || !evaluateConditionGroup(a.conditionGroup, ctx)) continue;
      }

      // 🔴 Plafond par automation, vérifié après l'anti-rebond (moins cher) et avant tout démarrage : il borne le
      // fan-out facturé d'un événement de masse. Celui de l'automation l'emporte sur celui de l'instance (un lien
      // de chaîne doit accueillir des milliers d'abonnés sans desserrer la garde des autres) ; `null` = celui de
      // l'instance, `0` = aucun plafond, choix explicite. Un webhook entrant se compte à la porte (`plafondHoraireDe`).
      const plafond = plafondHoraireDe(a, deps.maxFiresPerHour ?? 0);
      if (deps.automations.firedSince && plafond > 0) {
        const depuis = new Date(now() - 3600_000);
        if ((await deps.automations.firedSince(a.id, depuis)) >= plafond) {
          // Le message porte le plafond réellement appliqué, pour qu'on cherche le réglage au bon endroit.
          // eslint-disable-next-line no-console
          console.error(`automation ${a.id} (${a.name}) : plafond de ${plafond} déclenchements/heure atteint, déclenchement ignoré`);
          // Et au journal que le client lit : sans cette ligne, des contacts ne reçoivent rien et lui seul ne le sait pas.
          await journaliserRefus(deps, a, { tenantId, waId: ev.waId }, raisonDuPlafondHoraire(plafond));
          continue;
        }
      }

      // 🔴 L'accord d'une automation attestée s'écrit ICI : après l'anti-rebond, la condition et le plafond (jamais sur un
      // contact que l'automation ne touche pas), avant `markFired` (un échec lève dans le `catch`, et l'anti-rebond n'est
      // pas consommé sans envoi). Un STOP n'est jamais levé (`refuse`) : le scénario part quand même, et l'exécuteur
      // écarte la personne désabonnée.
      if (a.accordMarketing !== null) {
        const issue = await deps.ecrireAccord(tenantId, ev.waId, sourceAccordAutomation(a.id));
        if (issue === 'refuse' || issue === 'inconnu' || issue === 'absente') {
          // eslint-disable-next-line no-console
          console.log(`automation ${a.id} : accord marketing non écrit (${issue === 'refuse' ? 'contact désabonné' : 'fiche introuvable'})`);
        }
      }

      // Pas de garde « un parcours attend déjà » : `runFrom` clôt le parcours actif avant de persister le nouveau,
      // donc un nouveau déclenchement tranche au lieu de bloquer. Sauf devant un parcours d'ÉVÉNEMENT (lot 4, décision 28) :
      // une automation « Autres » lui cède la place (colonne `devantUnEvenement`), et rien ne démarre. Ce qui freine un scénario qui repose son propre
      // déclencheur, c'est l'anti-rebond, et seulement s'il est non nul : une automation réglée à 0, sans plafond,
      // sur un scénario qui repose son propre tag, boucle.

      // On marque avant de démarrer, pour que l'anti-rebond ait quelque chose à lire même si le démarrage lève à
      // mi-chemin (un envoi a pu partir). Sans marqueur, `markFired` enregistre et ne refuse jamais.
      // 🔴 Pour `avant_date`, c'est un claim : si la file prend du retard, le balayage republie la même échéance,
      // et sans lui deux rappels facturés partiraient. Quand le scénario ne démarre pas, `clearFired` efface le
      // marqueur, et la tentative suivante regagne le claim. Le marqueur d'un rappel porte sa date ET le réglage de
      // l'automation (lot D, `marqueurDuRappel`) : celui que le balayage compare (`estDu`). ⚠️ Le réglage se lit ICI, au
      // tir, pas à la publication : une échéance publiée sous l'ancien réglage et consommée après un changement part une
      // fois, marquée du nouveau, et ce nouveau réglage ne rappellera pas ce contact pour cette date. Un rappel manqué
      // dans cette fenêtre (la file qui se vide pendant le clic), jamais un double : les échéances en vol d'une même date
      // portent le même marqueur, et le claim les déduplique.
      const marqueur = ev.kind === 'avant_date'
        ? marqueurAvantDate(a.triggerConfig, ev.valeur)
        : ev.kind === 'calendly_sans_rdv' ? ev.invitationId : undefined;
      if (!(await deps.automations.markFired(a.id, ev.waId, marqueur))) {
        // eslint-disable-next-line no-console
        console.log(`automation ${a.id} : rappel déjà tiré pour cette échéance chez ${ev.waId}, ignoré`);
        continue;
      }
      const issue = await deps.startWorkflow({
        // Seuls la chaîne, la publicité et le widget reprennent la main (l'agent de Meta tenant souvent le fil, un
        // clic ne lancerait sinon rien, en silence), et le clic sur une publicité ou sur un widget ne la prend pas à
        // un opérateur qui la tient : tout est dans le type.
        type: typeDeLancementDe(a),
        tenantId,
        workflowId: a.workflowId,
        waId: ev.waId,
        blocDeDepart: a.startNodeId,
        fenetreOuverte: windowOpen,
        // Le message qui déclenche : le parcours naît en l'ayant reçu, et une pause en secondes l'utilise, sur WhatsApp, pour
        // « en train d'écrire… ». Un message RCS n'est pas un identifiant de Meta.
        messageDeclencheur: ev.kind === 'message' && ev.channel !== 'rcs' ? ev.messageId ?? null : null,
      });
      // `false` ou une chaîne = pas parti ; tester la simple vérité JS compterait une chaîne comme un succès, et
      // l'anti-rebond avalerait la prochaine vraie demande. Tout le reste = parti, comme le moteur de campagne.
      const parti = issue !== false && typeof issue !== 'string';
      if (parti) {
        started += 1;
      } else {
        // Les gardes de l'exécuteur ont refusé avant tout envoi : rien n'est parti, garder le tir ferait taire la
        // prochaine vraie demande du client pendant tout l'anti-rebond.
        await deps.automations.clearFired(a.id, ev.waId);
        if (typeof issue === 'string') {
          // eslint-disable-next-line no-console
          console.log(`automation ${a.id} : scénario non démarré pour ${ev.waId} : ${issue}`);
          // Hors des refus normaux, la raison va aussi au journal des échecs de scénario : l'écran des erreurs de la console
          // la montre, le suivi après séance la compte (plan `2026-12-16-automations-non-parties.md`).
          if (!estUnRefusNormalDeDepart(issue)) {
            await journaliserRefus(deps, a, { tenantId, waId: ev.waId }, issue);
          }
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`automation ${a.id} ignorée:`, messageDe(err));
      /**
       * Le numéro délié efface le tir, contrairement aux autres exceptions (où l'on ne sait pas si un message est
       * parti) : `runFrom` vérifie le numéro avant tout effet du parcours dès qu'il enverra par WhatsApp. Reste
       * étroit : la garde est en cache 5 s, un « délier » tombé entre la vérification et un envoi plus loin laisse
       * partir ce qui précède.
       *
       * Sauf `avant_date`, qui garde son tir : son balayage republierait chaque minute un rappel dont le marqueur a
       * disparu. Tenu par `tests/automation-runner.test.ts` et `tests/numero-delie-parcours.test.ts`.
       */
      // Même chose pour un refus du Crédit WhatsApp : levé avant tout appel à Meta, rien n'est parti par ce message. Sauf
      // s'il est levé APRÈS un effet du scénario (un e-mail, un appel d'API) : effacé, le tir suivant referait cet effet.
      const creditAvantTout = err instanceof CreditWhatsappRefus && !(err instanceof CreditWhatsappRefusApresEffets);
      if ((err instanceof NumeroBloqueError || creditAvantTout) && ev.kind !== 'avant_date') {
        await deps.automations.clearFired(a.id, ev.waId).catch(() => {});
      }
    }
  }
  return started;
}
