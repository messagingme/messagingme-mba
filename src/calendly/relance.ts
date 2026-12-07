import { estUniteDelai, minutesDuDelai, UNITES_DELAI, type UniteDelai } from '../automation/avant-date';
import type { AutomationRow } from '../automation/match';
import type { ExecuteurSql } from '../queue/queue';
import { texteDe } from '../lib/erreur';
import type { RefusCalendly, AbonnementCalendly } from './api';

/**
 * LA RELANCE DES INVITÉS QUI N'ONT PAS RÉSERVÉ (pilote Calendly du CSM, lot A ; spec
 * `docs/superpowers/specs/2026-12-06-relance-calendly-sans-rdv-design.md`). Le déclencheur `calendly_sans_rdv` : « pas de
 * RDV Calendly N après l'invitation ». L'invitation est l'envoi d'un BLOC désigné d'un scénario, daté par sa mesure
 * `sent` (`workflow_node_events`). IO injectée : la décision se teste sans base.
 *
 * 🔴 Juste avant de relancer, l'agenda doit être FIABLE (le brief : « un état inconnu suspend l'envoi et produit un motif
 * visible »). Sinon la relance est SUSPENDUE, avec sa cause, et réévaluée à chaque passe ; elle part dès que l'état
 * redevient fiable, et passe « abandonnée » au-delà de sa borne (`borneDeSuspensionMs`).
 *
 * 🔴 UNE RELANCE PAR CONTACT ET PAR AUTOMATION, TANT QU'IL N'A PAS RÉSERVÉ DEPUIS (relecture du lot, le rouge). Une relance
 * qui renvoie le bloc d'invitation (un « Aller à » pour redonner le bouton) crée une invitation neuve ; deux automations peuvent
 * se renvoyer l'une à l'autre. Compter par invitation, ou dans le seul délai, relançait alors chaque jour sans fin.
 *
 * 🔴 Il publie, il ne démarre rien : le scénario de relance part par `runAutomations`, avec les gardes de tous les
 * déclencheurs (contact bloqué, condition, plafond par heure, fil tenu par un opérateur), comme un rappel de date. La
 * décision et l'enfilement s'écrivent dans la MÊME transaction : une relance ne se perd jamais entre les deux.
 */

/** Plancher du délai : une relance plus rapide qu'une réservation n'a pas de sens, et la grâce ne la couvrirait plus. */
export const RELANCE_DELAI_MIN_MINUTES = 5;
/** Plafond du délai : au-delà d'un mois, ce n'est plus une relance. */
export const RELANCE_DELAI_MAX_MINUTES = 30 * 24 * 60;
/**
 * Le temps laissé à une réservation de la dernière minute pour arriver de Calendly (quelques secondes d'habitude) : une
 * invitation n'est regardée que 2 minutes après son échéance.
 */
export const RELANCE_GRACE_MS = 2 * 60_000;
/** Une relance suspendue n'attend jamais plus de 24 h après son échéance un agenda redevenu fiable. */
export const RELANCE_SUSPENSION_MAX_MS = 24 * 3600_000;
/** Les invitations regardées au plus par automation et par passe : la passe reste courte, la suite attend la minute. */
export const RELANCE_PAR_PASSE = 500;

/**
 * Jusqu'où une relance suspendue peut partir après son échéance : le délai de la relance elle-même, entre la tolérance des
 * rappels de date et 24 h. Une relance « 10 minutes » ne part pas le lendemain ; une relance « 24 heures », jusqu'au
 * lendemain.
 */
export function borneDeSuspensionMs(delaiMs: number, toleranceMs: number): number {
  return Math.max(toleranceMs, Math.min(RELANCE_SUSPENSION_MAX_MS, delaiMs));
}

/** La configuration du déclencheur, telle qu'elle vit dans `trigger_config`. */
export interface ConfigRelance {
  /** Le scénario qui envoie l'invitation (le bouton Calendly). */
  invitationWorkflowId: string;
  /** Son bloc qui l'envoie. */
  invitationNodeId: string;
  delai: number;
  unite: UniteDelai;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** La longueur d'un identifiant de bloc : ceux du Builder sont courts, la borne protège la requête. */
export const BLOC_MAX = 100;

/**
 * Coerce le jsonb opaque. null = configuration inexploitable : l'automation n'attrape rien plutôt que de relancer
 * n'importe qui. La route refuse les mêmes cas (`validateTriggerConfig`), avec le message de `raisonConfigRelance`.
 */
export function coerceConfigRelance(cfg: Record<string, unknown>): ConfigRelance | null {
  return raisonConfigRelance(cfg) === null
    ? {
      invitationWorkflowId: String(cfg.invitationWorkflowId).toLowerCase(),
      invitationNodeId: String(cfg.invitationNodeId).trim(),
      delai: cfg.delai as number,
      unite: cfg.unite as UniteDelai,
    }
    : null;
}

/** Pourquoi une configuration ne se relit pas, ou null. Le même jugement pour la route et pour le balayage. */
export function raisonConfigRelance(cfg: Record<string, unknown>): string | null {
  if (typeof cfg.invitationWorkflowId !== 'string' || !UUID.test(cfg.invitationWorkflowId)) {
    return 'invitationWorkflowId requis : le scénario qui envoie l’invitation (list_scenarios)';
  }
  const bloc = typeof cfg.invitationNodeId === 'string' ? cfg.invitationNodeId.trim() : '';
  if (bloc === '' || bloc.length > BLOC_MAX) return `invitationNodeId requis : le bloc qui envoie l’invitation (${BLOC_MAX} caractères au plus)`;
  const delai = typeof cfg.delai === 'number' ? cfg.delai : Number.NaN;
  if (!Number.isInteger(delai) || delai <= 0 || !estUniteDelai(cfg.unite)) {
    return `délai invalide : un entier positif et une unité parmi ${UNITES_DELAI.join(' | ')}`;
  }
  const minutes = minutesDuDelai(delai, cfg.unite);
  if (minutes < RELANCE_DELAI_MIN_MINUTES || minutes > RELANCE_DELAI_MAX_MINUTES) {
    return `délai invalide : de ${RELANCE_DELAI_MIN_MINUTES} minutes à ${RELANCE_DELAI_MAX_MINUTES / (24 * 60)} jours`;
  }
  return null;
}

type GrapheLu = { nodes?: ReadonlyArray<{ id: string }> } | null | undefined;

/**
 * Le bloc d'invitation dans son scénario (lu par identifiant dans l'espace, du Builder) : présent dans sa version publiée
 * OU dans son brouillon. Le CSM prépare l'invitation en brouillon avant de la mettre en ligne, au même oui que la relance.
 */
export function blocDansLeScenario(
  wf: { graph?: GrapheLu; draftGraph?: GrapheLu } | null, nodeId: string,
): 'ok' | 'scenario_inconnu' | 'bloc_inconnu' {
  if (!wf) return 'scenario_inconnu';
  const dans = (g: GrapheLu): boolean => (g?.nodes ?? []).some((n) => n.id === nodeId);
  return dans(wf.graph) || dans(wf.draftGraph) ? 'ok' : 'bloc_inconnu';
}

export type MotifIgnore = 'fiche_inconnue' | 'contact_bloque' | 'desabonne' | 'a_reserve' | 'rdv_en_cours' | 'deja_relance';
export type MotifSuspension =
  | 'hors_offre' | 'aucun_compte' | 'jeton_refuse' | 'abonnement_inactif' | 'rattrapage_en_cours' | 'livraisons_en_retard'
  | 'calendly_injoignable';

/** L'agenda de l'espace, relu juste avant de relancer. */
export type Fiabilite = { fiable: true } | { fiable: false; motif: MotifSuspension };

/** Un compte Calendly branché dans l'espace, tel que la base le connaît. */
export interface CompteAFiabiliser {
  compteId: string;
  abonnementEtat: 'aucun' | 'actif' | 'desactive';
  abonnementUri: string | null;
  /** Un rattrapage demandé et pas encore abouti : des réservations d'une coupure restent à relire. */
  rattrapageEnAttente: boolean;
  /** Le jeton de CET espace a été refusé par Calendly. */
  jetonRefuse: boolean;
}

/** L'abonnement tel que Calendly le dit à l'instant. */
export type LectureAbonnement =
  | { ok: true; etat: 'active' | 'disabled' | 'absent'; retryStartedAt: string | null }
  | { ok: false; jeton: boolean };

/**
 * La lecture de `lireAbonnement` (`src/calendly/api.ts`) en ce que la fiabilité juge : un abonnement disparu (404) est
 * « absent », un refus du jeton ou de ses droits est un jeton refusé, toute autre panne est un état inconnu.
 */
export function lectureDAbonnement(
  lu: { ok: true; abonnement: AbonnementCalendly | null } | RefusCalendly,
): LectureAbonnement {
  if (!lu.ok) return { ok: false, jeton: lu.cause === 'jeton' || lu.cause === 'droits' };
  return lu.abonnement === null
    ? { ok: true, etat: 'absent', retryStartedAt: null }
    : { ok: true, etat: lu.abonnement.etat, retryStartedAt: lu.abonnement.retryStartedAt };
}

export interface DepsFiabilite<C extends CompteAFiabiliser = CompteAFiabiliser> {
  /** L'offre ouvre-t-elle Calendly (la console, Pro et au-delà) ? Sinon ses réservations sont ignorées à la réception. */
  consoleOuverte(tenantId: string): Promise<boolean>;
  comptes(tenantId: string): Promise<C[]>;
  /** L'abonnement du compte chez Calendly, lu avec le jeton de CET espace (que porte `C`, jamais ce module). */
  lireAbonnement(tenantId: string, compte: C): Promise<LectureAbonnement>;
}

const nonFiable = (motif: MotifSuspension): Fiabilite => ({ fiable: false, motif });

/**
 * L'agenda de l'espace est-il fiable ? TOUS ses comptes doivent l'être : le contact peut réserver chez n'importe quel
 * conseiller. Ce qui se juge en base d'abord (sans appel), puis l'abonnement de chaque compte chez Calendly : actif, et
 * `retry_started_at` vide (sinon une livraison a échoué et Calendly la réessaie : une réservation peut être en route).
 * Une lecture qui échoue est un état inconnu.
 */
export async function fiabiliteDeLAgenda<C extends CompteAFiabiliser>(d: DepsFiabilite<C>, tenantId: string): Promise<Fiabilite> {
  if (!(await d.consoleOuverte(tenantId))) return nonFiable('hors_offre');
  const comptes = await d.comptes(tenantId);
  if (comptes.length === 0) return nonFiable('aucun_compte');
  if (comptes.some((c) => c.jetonRefuse)) return nonFiable('jeton_refuse');
  if (comptes.some((c) => c.abonnementEtat !== 'actif' || c.abonnementUri === null)) return nonFiable('abonnement_inactif');
  if (comptes.some((c) => c.rattrapageEnAttente)) return nonFiable('rattrapage_en_cours');
  for (const c of comptes) {
    const lu = await d.lireAbonnement(tenantId, c);
    if (!lu.ok) return nonFiable(lu.jeton ? 'jeton_refuse' : 'calendly_injoignable');
    if (lu.etat !== 'active') return nonFiable('abonnement_inactif');
    if (lu.retryStartedAt !== null) return nonFiable('livraisons_en_retard');
  }
  return { fiable: true };
}

/** Une invitation : l'envoi du bloc (sa mesure), au numéro qui l'a reçu. */
export interface Invitation {
  /** L'identifiant de la mesure `sent`. */
  id: string;
  waId: string;
  le: Date;
}

/** Ce que la base dit du contact, au moment de décider. `null` : aucune fiche pour ce numéro dans l'espace. */
export interface FaitsDuContact {
  contactId: string;
  bloque: boolean;
  desabonne: boolean;
  /** Un RDV reçu pour la fiche depuis l'invitation (actif, déplacé ou annulé depuis). */
  rdvDepuisInvitation: boolean;
  /** Un RDV actif ET à venir, quelle que soit sa date de prise (un RDV passé jamais annulé n'est plus « en cours »). */
  rdvActif: boolean;
}

export type Decision =
  | { etat: 'publiee' }
  | { etat: 'ignoree'; motif: MotifIgnore }
  | { etat: 'suspendue'; motif: MotifSuspension }
  | { etat: 'abandonnee'; motif: string };

/** Ce que les faits du contact écartent, sans l'agenda, ou null. La décision du balayage, et la relecture du job. */
export function motifDEcart(faits: FaitsDuContact | null): MotifIgnore | null {
  if (faits === null) return 'fiche_inconnue';
  if (faits.bloque) return 'contact_bloque';
  if (faits.desabonne) return 'desabonne';
  if (faits.rdvDepuisInvitation) return 'a_reserve';
  if (faits.rdvActif) return 'rdv_en_cours';
  return null;
}

/**
 * La décision pour une invitation à l'échéance, la première règle qui s'applique : ce qui se sait sans l'agenda d'abord
 * (fiche, blocage, STOP, RDV, déjà relancé), puis l'agenda, lu seulement s'il reste à trancher. Un contact qui a réservé
 * est écarté même quand l'agenda est en panne : on SAIT qu'il a réservé.
 */
export async function decider(
  faits: FaitsDuContact | null, dejaRelance: boolean, fiabilite: () => Promise<Fiabilite>,
): Promise<Decision> {
  const ecart = motifDEcart(faits);
  if (ecart !== null) return { etat: 'ignoree', motif: ecart };
  if (dejaRelance) return { etat: 'ignoree', motif: 'deja_relance' };
  const f = await fiabilite();
  if (!f.fiable) return { etat: 'suspendue', motif: f.motif };
  return { etat: 'publiee' };
}

/** Une invitation déjà suspendue, telle que la base la garde. */
export interface Suspendue extends Invitation {
  echeance: Date;
  motif: string;
}

/** L'événement d'automation d'une relance, tel que le balayage le publie. */
export interface EvenementRelance { kind: 'calendly_sans_rdv'; waId: string; automationId: string; invitationId: string }

export interface DepsRelance {
  magasin: {
    /** Les espaces qui ont au moins une automation `calendly_sans_rdv` allumée. */
    tenantsAvecRelance(): Promise<string[]>;
    /**
     * Les invitations de ce bloc envoyées dans `[depuis, jusqua]`, pas antérieures à la création de l'automation, sans
     * décision encore, les plus anciennes d'abord, `limite` au plus.
     */
    invitationsAEcheance(
      tenantId: string, automationId: string, cfg: ConfigRelance, depuis: Date, jusqua: Date, limite: number,
    ): Promise<Invitation[]>;
    /** Les relances suspendues de cette automation (avec le numéro relu sur la mesure de l'invitation). */
    suspendues(tenantId: string, automationId: string, limite: number): Promise<Suspendue[]>;
    faitsDuContact(tenantId: string, waId: string, invitationLe: Date): Promise<FaitsDuContact | null>;
    /** Cette automation a-t-elle déjà relancé cette fiche, sans qu'un RDV ait été reçu depuis ? */
    dejaRelance(tenantId: string, automationId: string, contactId: string): Promise<boolean>;
    /**
     * Écrit la décision : crée la ligne, ou fait évoluer une ligne SUSPENDUE dont la décision CHANGE. Une décision
     * `publiee` enfile sa relance (`publier`) DANS la même transaction. Rend `false` si rien n'a été écrit (une autre passe
     * l'a prise, ou la suspension est inchangée) : rien n'est alors publié. Un état final ne bouge jamais.
     */
    ecrireDecision(
      tenantId: string, automationId: string, inv: Invitation, echeance: Date, contactId: string | null, d: Decision,
      publier?: (transaction: ExecuteurSql) => Promise<void>,
    ): Promise<boolean>;
  };
  automations(tenantId: string): Promise<AutomationRow[]>;
  fiabilite(tenantId: string): Promise<Fiabilite>;
  /** Publie l'événement d'automation dans la transaction donnée : le worker le fait passer par `runAutomations`. */
  publier(tenantId: string, ev: EvenementRelance, transaction: ExecuteurSql): Promise<void>;
  /** Fenêtre de rattrapage après l'échéance (celle des rappels de date) : pour un redémarrage, pas pour un retard réel. */
  toleranceMinutes: number;
  now?: () => number;
  log?: (m: string) => void;
}

export interface BilanRelance { publiees: number; ignorees: number; suspendues: number; abandonnees: number }

/**
 * Un passage. Isolation par automation : une automation qui échoue n'empêche pas les autres, puis la passe LÈVE (le worker
 * alerte, une fois par demi-heure). La fiabilité de l'agenda se lit au plus une fois par espace et par passe, et seulement
 * quand une relance attend de partir.
 */
export async function runRelanceSweep(deps: DepsRelance): Promise<BilanRelance> {
  const now = deps.now ?? (() => Date.now());
  const journal = deps.log ?? (() => {});
  const bilan: BilanRelance = { publiees: 0, ignorees: 0, suspendues: 0, abandonnees: 0 };
  const echecs: string[] = [];

  for (const tenantId of await deps.magasin.tenantsAvecRelance()) {
    let fiabilite: Promise<Fiabilite> | null = null;
    // Une lecture qui lève (base, réseau) est un état inconnu, pas une passe en échec : la relance se suspend.
    const lireFiabilite = (): Promise<Fiabilite> => {
      fiabilite ??= deps.fiabilite(tenantId).catch((e: unknown): Fiabilite => {
        journal(`calendly-relance : agenda de ${tenantId} illisible : ${texteDe(e)}`);
        return nonFiable('calendly_injoignable');
      });
      return fiabilite;
    };

    for (const a of await deps.automations(tenantId)) {
      try {
        const cfg = coerceConfigRelance(a.triggerConfig);
        if (!cfg) {
          journal(`calendly-relance : automation ${a.id} (${a.name}) mal configurée, ignorée`);
          continue;
        }
        const delaiMs = minutesDuDelai(cfg.delai, cfg.unite) * 60_000;
        const toleranceMs = deps.toleranceMinutes * 60_000;
        const suspensionMaxMs = borneDeSuspensionMs(delaiMs, toleranceMs);
        const t = now();

        const traiter = async (inv: Invitation, echeance: Date, suspendue: Suspendue | null): Promise<void> => {
          let d: Decision;
          let contactId: string | null = null;
          if (suspendue && t > echeance.getTime() + suspensionMaxMs) {
            d = { etat: 'abandonnee', motif: suspendue.motif };
          } else {
            const faits = await deps.magasin.faitsDuContact(tenantId, inv.waId, inv.le);
            contactId = faits?.contactId ?? null;
            const deja = faits !== null && (await deps.magasin.dejaRelance(tenantId, a.id, faits.contactId));
            d = await decider(faits, deja, lireFiabilite);
          }
          const publier = d.etat === 'publiee'
            ? (transaction: ExecuteurSql) => deps.publier(
              tenantId, { kind: 'calendly_sans_rdv', waId: inv.waId, automationId: a.id, invitationId: inv.id }, transaction,
            )
            : undefined;
          if (!(await deps.magasin.ecrireDecision(tenantId, a.id, inv, echeance, contactId, d, publier))) return;
          if (d.etat === 'publiee') bilan.publiees += 1;
          else if (d.etat === 'ignoree') bilan.ignorees += 1;
          else if (d.etat === 'suspendue') bilan.suspendues += 1;
          else bilan.abandonnees += 1;
        };

        for (const s of await deps.magasin.suspendues(tenantId, a.id, RELANCE_PAR_PASSE)) await traiter(s, s.echeance, s);

        // Les invitations dont l'échéance est passée d'au moins la grâce et d'au plus la tolérance. Au-delà (le worker arrêté,
        // un délai raccourci), elles ne partent plus, comme un rappel de date : aucune ligne, rien à relancer.
        const depuis = new Date(t - delaiMs - toleranceMs);
        const jusqua = new Date(t - delaiMs - RELANCE_GRACE_MS);
        const invitations = await deps.magasin.invitationsAEcheance(tenantId, a.id, cfg, depuis, jusqua, RELANCE_PAR_PASSE);
        for (const inv of invitations) await traiter(inv, new Date(inv.le.getTime() + delaiMs), null);
      } catch (err) {
        echecs.push(a.id);
        journal(`calendly-relance : automation ${a.id} ignorée : ${texteDe(err)}`);
      }
    }
  }
  if (echecs.length > 0) {
    journal(`calendly-relance : ${bilan.publiees} publiée(s) avant l'échec`);
    throw new Error(`${echecs.length} automation(s) de relance Calendly en échec (${echecs.join(', ')})`);
  }
  return bilan;
}

/** Ce que le job relit et écrit autour du lancement d'une relance (`lancerRelance`). */
export interface DepsLancementRelance {
  /** La ligne de la relance : son heure d'invitation et son état. `null` : inconnue de cet espace. */
  relance(tenantId: string, automationId: string, invitationId: string): Promise<{ invitationLe: Date; etat: string } | null>;
  faitsDuContact(tenantId: string, waId: string, invitationLe: Date): Promise<FaitsDuContact | null>;
  /** Une relance publiée, écartée par la relecture : `ignoree`, avec le motif. */
  ecarter(tenantId: string, automationId: string, invitationId: string, motif: MotifIgnore): Promise<void>;
  /** L'issue du lancement commun, sur une relance publiée. */
  noterIssue(tenantId: string, automationId: string, invitationId: string, issue: 'relancee' | 'non_partie'): Promise<void>;
  log?: (m: string) => void;
}

export type IssueLancement = 'relancee' | 'non_partie' | 'ecartee' | 'deja_traitee';

/**
 * 🔴 LE JOB D'UNE RELANCE, juste avant de la lancer (relecture du lot) : la fiche se relit, parce qu'entre la décision du
 * balayage et ce job il peut s'écouler des minutes (une rafale dans la file de l'espace), et une réservation faite entre-temps
 * doit retenir la relance. Une relance qui n'est plus `publiee` (un job relivré après son issue) ne se relance pas. L'issue
 * ratée à l'écriture reste visible (« publiée » ancienne, dans `to_check`), jamais écrite fausse par un second passage.
 */
export async function lancerRelance(
  deps: DepsLancementRelance, tenantId: string, ev: EvenementRelance, lancer: () => Promise<number>,
): Promise<IssueLancement> {
  const r = await deps.relance(tenantId, ev.automationId, ev.invitationId);
  if (r === null || r.etat !== 'publiee') return 'deja_traitee';
  const ecart = motifDEcart(await deps.faitsDuContact(tenantId, ev.waId, r.invitationLe));
  if (ecart !== null) {
    await deps.ecarter(tenantId, ev.automationId, ev.invitationId, ecart);
    return 'ecartee';
  }
  const issue = (await lancer()) > 0 ? 'relancee' : 'non_partie';
  try {
    await deps.noterIssue(tenantId, ev.automationId, ev.invitationId, issue);
  } catch (e) {
    deps.log?.(`calendly-relance : issue « ${issue} » non écrite pour ${ev.invitationId} : ${texteDe(e)}`);
  }
  return issue;
}
