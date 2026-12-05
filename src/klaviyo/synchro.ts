import { z } from 'zod';
import type { Pool } from 'pg';
import type { RetryOpts } from '../meta/http';
import type { HttpGet } from '../lib/http-get';
import { estUnFixe, normalizePhone } from '../crm/phone';
import { nomComplet } from '../shopify/donnees';
import { LimiteOffreError } from '../offres/refus';
import { SYNCHRO_PERIMEE_MINUTES } from '../shopify/etiquettes-garde';
import { TRACE_DES_EFFACEMENTS_DEPUIS } from '../shopify/reprise';
import type { PgContactStore } from '../crm/contact-store.pg';
import { journaliser } from '../lib/journal';
import { messageDe } from '../lib/erreur';
import { SEGMENTS_KLAVIYO_MAX } from './bornes';
import { listerSegments, pageProfils, testerCle, type ProfilKlaviyo, type RefusKlaviyo } from './client';
import {
  BAIL_KLAVIYO_SECONDES, type AttestationKlaviyo, type EtatKlaviyo, type EtatSignauxKlaviyo, type IssueSynchroKlaviyo,
  type MagasinKlaviyo, type OrigineAttestationKlaviyo, type PageKlaviyoAEcrire, type SegmentKlaviyoEnBase,
} from './klaviyo.pg';
import type { CauseRefusSignauxKlaviyo } from '../signaux/integration-klaviyo.pg';

/**
 * LA SYNCHRONISATION DES SEGMENTS KLAVIYO (lot B, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-b-segments.md`,
 * tâche 4) et les gestes du marchand qui la commandent (brancher, choisir ses segments, « Synchroniser maintenant »,
 * débrancher), calqués sur les segments Shopify (`src/shopify/etiquettes.ts`, lot 6c).
 *
 * UN PASSAGE DU JOB : le bail pris (pg-boss ne déduplique rien), la clé et l'attestation EN VIGUEUR lues d'abord (sans elle,
 * rien n'est lu), la liste des segments relue (complète), puis chaque segment SUIVI, page de 100 profils par page, repris à
 * son curseur. Le passage dure au plus `PASSAGE_KLAVIYO_MS`, puis se réenfile. La synchronisation est ABOUTIE quand le
 * dernier segment suivi est lu en entier.
 *
 * 🔴 CE QU'UNE PAGE FAIT DES PROFILS (l'attestation du marchand vaut consentement, décision de Julien du 2026-11-24 pour
 * Shopify, reprise ici) : un profil sans mobile utilisable (`numeroUtilisable` : absent, invalide, fixe) est COMPTÉ, jamais
 * gardé ; un mobile qui a déjà sa fiche ACTIVE s'y relie, sans la toucher ; un mobile inconnu fonde une fiche consentante
 * (`upsertManyByPhone`), dans les places de l'offre (au-delà : COMPTÉ « hors limite »). 🔴 Jamais fondée : la fiche d'un
 * numéro effacé de l'espace (`numeros_effaces`, quelle que soit la date : Klaviyo ne dit pas quand le profil a consenti de
 * nouveau ; « un contact supprimé n'est JAMAIS recréé », décision de Julien du 2026-11-24), d'un numéro de la liste de
 * refus (une fiche effacée en STOP), ni aucune dans un espace qui a purgé une fiche avant que la trace des effacements
 * existe (`TRACE_DES_EFFACEMENTS_DEPUIS`). Ces profils-là ne sont pas comptés : ils restent hors du segment.
 *
 * 🔴 UN REFUS DE LA CLÉ (401, 403) arrête tout : la clé est marquée refusée (la carte le dit, la relecture quotidienne ne relance plus), les
 * segments en lecture se disent partiels, aucun membre n'est effacé. Une panne de Klaviyo clôt la synchronisation en
 * erreur, membres gardés ; un segment introuvable (404, supprimé depuis la lecture de la liste) est sauté.
 */

export const FILE_KLAVIYO = 'klaviyo-segments';
/** Un passage du job ; au-delà, il se réenfile, et la lecture reprend au curseur de chaque segment. */
export const PASSAGE_KLAVIYO_MS = 120_000;
/** Les espaces relancés par un passage du balayage horaire ; les suivants attendent le passage d'après. */
export const DUES_KLAVIYO_PAR_BALAYAGE = 200;

export const schemaJobKlaviyo = z.object({ tenantId: z.string().uuid() });
export type JobKlaviyo = z.infer<typeof schemaJobKlaviyo>;

/**
 * LA PHRASE QUE LE MARCHAND COCHE, historisée MOT POUR MOT (`klaviyo_attestations`) : le serveur la choisit selon la langue
 * reçue, jamais depuis un texte du client. Changer une phrase change ce qui s'atteste à partir de ce jour.
 */
export const TEXTE_ATTESTATION_KLAVIYO: Readonly<Record<'fr' | 'en', string>> = {
  fr: 'J’atteste que les profils des segments Klaviyo que je suis ont accepté de recevoir mes messages WhatsApp, offres comprises, et j’en assume la responsabilité.',
  en: 'I confirm that the profiles in the Klaviyo segments I follow have agreed to receive my WhatsApp messages, offers included, and I take responsibility for it.',
};

export const PAS_BRANCHE = 'Klaviyo n’est pas branché sur cet espace : collez une clé privée dans Tools > Intégrations > Klaviyo.';
export const CLE_REFUSEE = 'Klaviyo a refusé la clé privée (révoquée ou supprimée) : collez une nouvelle clé dans Tools > Intégrations > '
  + 'Klaviyo. Rien n’a été effacé.';
export const DROITS_MANQUANTS = 'La clé privée Klaviyo n’a pas le droit de lire les segments et les profils : créez une clé avec les droits '
  + 'Segments et Profiles en lecture, puis collez-la dans Tools > Intégrations > Klaviyo. Rien n’a été effacé.';
/** Au branchement : la clé est bonne, ses droits ne suffisent pas. */
export const DROITS_AU_BRANCHEMENT = 'Cette clé Klaviyo n’a pas le droit de lire les segments : créez une clé avec les droits Segments et '
  + 'Profiles en lecture (Settings > API keys), puis collez-la ici.';
export const SANS_ATTESTATION = 'Le consentement des profils Klaviyo n’est pas attesté : rebranchez la clé en cochant l’attestation. Rien n’a été lu.';
export const CLE_ILLISIBLE = 'La clé Klaviyo enregistrée est illisible : collez-la de nouveau dans Tools > Intégrations > Klaviyo.';
const panne = (statut: number): string => `Klaviyo n’a pas répondu (${statut === 0 ? 'réseau' : `statut ${statut}`}) : la synchronisation `
  + 'reprendra à la prochaine demande, ou d’elle-même dans les 24 heures. Les segments gardent leurs membres.';

export interface DepsSynchroKlaviyo {
  magasin: MagasinKlaviyo;
  http: HttpGet;
  /** Chiffre une clé reçue (`ENCRYPTION_KEY`) ; lève si l'instance ne sait pas chiffrer. */
  chiffrer(cle: string): string;
  /** Déchiffre la clé enregistrée ; lève si elle est illisible. */
  dechiffrer(cleChiffree: string): string;
  /** Les fiches ACTIVES de ces numéros (numéro vers identifiant). */
  fichesParNumeros(tenantId: string, numeros: readonly string[]): Promise<Map<string, string>>;
  /** Les numéros dont une fiche effacée a dit STOP (la liste de refus). */
  numerosEnRefus(tenantId: string, numeros: readonly string[]): Promise<Set<string>>;
  /** Les numéros effacés de l'espace (la trace des effacements), et la date. */
  effacements(tenantId: string, numeros: readonly string[]): Promise<Map<string, Date>>;
  /** L'espace a-t-il purgé une fiche avant que la trace des effacements existe ? */
  purgesAvantTrace(tenantId: string): Promise<boolean>;
  /** La limite de contacts de l'offre (`null` : sans limite) et les fiches qu'elle compte. */
  places(tenantId: string): Promise<{ limite: number | null; comptees: number }>;
  enfiler(job: JobKlaviyo, dansSecondes: number): Promise<void>;
  retry?: RetryOpts;
  maintenant?: () => number;
}

/**
 * LE CÂBLAGE COMMUN de l'API (les gestes) et du worker (le job, le balayage) : écrit une fois, pour qu'ils ne divergent pas.
 * Les magasins passent ENTIERS, leurs méthodes s'appellent sur eux : elles lisent `this`.
 */
export function cablerSynchroKlaviyo(o: {
  pool: Pick<Pool, 'query'>;
  magasin: MagasinKlaviyo;
  contacts: Pick<PgContactStore, 'fichesParNumeros' | 'numerosEnRefus' | 'effacementsDesNumeros' | 'placesContacts'>;
  http: HttpGet;
  chiffrer: (cle: string) => string;
  dechiffrer: (cleChiffree: string) => string;
  /** `queue.enqueue` de la file `FILE_KLAVIYO`, différé à `quand` s'il est donné. */
  enfiler: (job: JobKlaviyo, quand: Date | undefined) => Promise<void>;
}): DepsSynchroKlaviyo {
  return {
    magasin: o.magasin,
    http: o.http,
    chiffrer: (cle) => o.chiffrer(cle),
    dechiffrer: (c) => o.dechiffrer(c),
    fichesParNumeros: (tenantId, numeros) => o.contacts.fichesParNumeros(tenantId, numeros),
    numerosEnRefus: (tenantId, numeros) => o.contacts.numerosEnRefus(tenantId, numeros),
    effacements: (tenantId, numeros) => o.contacts.effacementsDesNumeros(tenantId, numeros),
    // Une seule ligne suffit (`exists`) ; une fiche purgée porte `anonymized_at`, la date de sa purge.
    purgesAvantTrace: async (tenantId) => (await o.pool.query<{ oui: boolean }>(
      'select exists (select 1 from contacts where tenant_id = $1 and anonymized_at < $2) as oui', [tenantId, TRACE_DES_EFFACEMENTS_DEPUIS],
    )).rows[0]?.oui === true,
    places: async (tenantId) => {
      const p = await o.contacts.placesContacts(tenantId, []);
      return { limite: p.limite, comptees: p.comptees };
    },
    enfiler: (job, dansSecondes) => o.enfiler(job, dansSecondes > 0 ? new Date(Date.now() + dansSecondes * 1000) : undefined),
  };
}

/** Un mobile que WhatsApp peut porter, en E.164 ; `null` sinon. Klaviyo garde `phone_number` en E.164. */
export function numeroUtilisable(brut: string | null): string | null {
  if (brut === null) return null;
  const e164 = normalizePhone(brut, 'FR').e164;
  return e164 !== undefined && !estUnFixe(e164) ? e164 : null;
}

/** La trace du consentement des fiches créées : l'attestation qui le fonde, par sa date. */
export function sourceDuConsentementKlaviyo(a: Pick<AttestationKlaviyo, 'le'>): string {
  return `synchronisation Klaviyo, attestation du ${a.le.toISOString().slice(0, 10)}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// La vue : la carte de la console, la route, et l'outil de Claude (lot B2).
// ---------------------------------------------------------------------------------------------------------------------

export interface SegmentKlaviyoVue {
  segmentId: string; nom: string; suivi: boolean; absent: boolean; luLe: string | null; partiel: boolean;
  membres: number; fiches: number; sansMobile: number; horsLimite: number;
}

export interface IntegrationKlaviyoVue {
  branchee: boolean;
  /** `cle_refusee` : Klaviyo a refusé la clé (401, 403), une nouvelle est attendue. */
  etat: 'branchee' | 'cle_refusee' | null;
  brancheeLe: string | null;
  /** L'attestation EN VIGUEUR (cochée), ou `null`. */
  attestation: { texte: string; email: string | null; le: string } | null;
  /**
   * La phrase à cocher, dans chaque langue : la console l'affiche telle que le serveur l'historisera au branchement, sans
   * en garder une copie qui pourrait diverger.
   */
  texteAttestation: Readonly<Record<'fr' | 'en', string>>;
  synchro: {
    synchroLe: string | null;
    enCours: boolean;
    /** Le refus de la dernière synchronisation, tant qu'une nouvelle ne tourne pas. */
    refus: { code: Exclude<IssueSynchroKlaviyo, 'lue'>; message: string } | null;
    profilsLus: number;
    fichesCreees: number;
  };
  segments: SegmentKlaviyoVue[];
  segmentsMax: number;
  /**
   * La remontée des signaux WhatsApp vers Klaviyo (lot C) ; `null` sans branchement. Son ANNONCE : une API plus ancienne ne
   * la porte pas, et la console ne montre la section que si elle est là.
   */
  signaux: SignauxKlaviyoVue | null;
}

export interface SignauxKlaviyoVue {
  actifs: boolean;
  resume: boolean;
  /** La suspension (clé refusée, droit d'écrire des événements manquant), et le geste qui la lève. */
  refus: { cause: CauseRefusSignauxKlaviyo; message: string; le: string } | null;
  envoyes: number;
  envoyesLe: string | null;
  /** Les signaux d'une fiche sans profil Klaviyo connu, jamais poussés. */
  sansProfil: number;
  sansProfilLe: string | null;
}

/** La remontée suspendue sur un 401 : la clé ne vaut plus rien, la synchronisation des segments le dira aussi. */
export const SIGNAUX_CLE_REFUSEE = 'Klaviyo a refusé la clé : les événements WhatsApp ne partent plus. Collez une nouvelle clé privée dans '
  + 'Tools > Intégrations > Klaviyo.';
/** Sur un 403 : la clé lit les segments, mais n'a pas le droit d'écrire des événements. */
export const SIGNAUX_DROITS_MANQUANTS = 'La clé Klaviyo n’a pas le droit d’écrire des événements : les événements WhatsApp ne partent plus. '
  + 'Créez une clé avec Events en accès complet (Full Access), en plus de Segments et Profiles en lecture, puis collez-la ici.';
const MESSAGES_SIGNAUX: Readonly<Record<CauseRefusSignauxKlaviyo, string>> = { cle: SIGNAUX_CLE_REFUSEE, droits: SIGNAUX_DROITS_MANQUANTS };

const vueSignaux = (s: EtatSignauxKlaviyo): SignauxKlaviyoVue => ({
  actifs: s.actifs,
  resume: s.resume,
  refus: s.refus === null ? null : { cause: s.refus, message: MESSAGES_SIGNAUX[s.refus], le: (s.refusLe ?? new Date(0)).toISOString() },
  envoyes: s.envoyes,
  envoyesLe: s.envoyesLe?.toISOString() ?? null,
  sansProfil: s.sansProfil,
  sansProfilLe: s.sansProfilLe?.toISOString() ?? null,
});

const vueSegment = (s: SegmentKlaviyoEnBase): SegmentKlaviyoVue => ({ ...s, luLe: s.luLe?.toISOString() ?? null });

/** La vue de l'état : en cours tant qu'un job tient la synchronisation ou qu'elle a progressé depuis moins d'un quart d'heure. */
export function vueKlaviyo(
  e: EtatKlaviyo | null, segments: readonly SegmentKlaviyoEnBase[], a: AttestationKlaviyo | null, maintenant: number,
): IntegrationKlaviyoVue {
  const enCours = e !== null && e.enCoursDepuis !== null
    && (e.tenue || maintenant - e.majLe.getTime() < SYNCHRO_PERIMEE_MINUTES * 60_000);
  const refus = !enCours && e !== null && e.issue !== null && e.issue !== 'lue' ? { code: e.issue, message: e.message ?? '' } : null;
  return {
    branchee: e !== null,
    etat: e?.etat ?? null,
    brancheeLe: e?.brancheeLe.toISOString() ?? null,
    attestation: a?.coche ? { texte: a.texte, email: a.email, le: a.le.toISOString() } : null,
    texteAttestation: TEXTE_ATTESTATION_KLAVIYO,
    synchro: { synchroLe: e?.synchroLe?.toISOString() ?? null, enCours, refus, profilsLus: e?.profilsLus ?? 0, fichesCreees: e?.fichesCreees ?? 0 },
    segments: e === null ? [] : segments.map(vueSegment),
    segmentsMax: SEGMENTS_KLAVIYO_MAX,
    signaux: e === null ? null : vueSignaux(e.signaux),
  };
}

export async function lireKlaviyo(deps: Pick<DepsSynchroKlaviyo, 'magasin' | 'maintenant'>, tenantId: string): Promise<IntegrationKlaviyoVue> {
  const [e, segments, a] = await Promise.all([deps.magasin.etat(tenantId), deps.magasin.segments(tenantId), deps.magasin.attestation(tenantId)]);
  return vueKlaviyo(e, segments, a, (deps.maintenant ?? Date.now)());
}

// ---------------------------------------------------------------------------------------------------------------------
// Les gestes du marchand.
// ---------------------------------------------------------------------------------------------------------------------

export type RefusKlaviyoGeste = { ok: false; statut: 400 | 409 | 422 | 503; message: string };
export type IssueKlaviyo<T> = { ok: true; valeur: T } | RefusKlaviyoGeste;
const refus = (statut: RefusKlaviyoGeste['statut'], message: string): RefusKlaviyoGeste => ({ ok: false, statut, message });

/** Une clé privée Klaviyo : `pk_`, sans espace ; la forme seulement, Klaviyo juge le reste. */
const FORME_CLE = /^pk_[A-Za-z0-9_-]{6,200}$/;

/**
 * BRANCHER (ou remplacer la clé) : la clé ESSAYÉE chez Klaviyo AVANT d'être gardée (un refus se dit tout de suite, rien
 * n'est écrit), l'attestation exigée et historisée, puis la clé CHIFFRÉE, et une première synchronisation qui lit la
 * liste des segments.
 */
export async function brancherKlaviyo(
  deps: DepsSynchroKlaviyo, tenantId: string,
  b: { cle: string; attestation: boolean; langue: 'fr' | 'en'; par: string | null; origine: OrigineAttestationKlaviyo },
): Promise<IssueKlaviyo<IntegrationKlaviyoVue>> {
  const cle = b.cle.trim();
  if (!FORME_CLE.test(cle)) {
    return refus(400, 'Collez la clé PRIVÉE de Klaviyo : elle commence par pk_. Elle se crée dans Klaviyo, Settings > API keys, '
      + 'avec les droits Segments et Profiles en lecture.');
  }
  if (b.attestation !== true) {
    return refus(400, 'Cochez l’attestation : les profils des segments que vous suivrez ont accepté de recevoir vos messages WhatsApp.');
  }
  // 🔴 Un seul réessai, court : la route répond pendant que l'admin attend, et Cloudflare coupe une requête au-delà de
  // 100 s (sa page remplacerait la phrase lisible). Le job, lui, garde les réessais complets.
  const essai = await testerCle(deps.http, cle, { maxRetries: 1, maxDelayMs: 2_000, ...deps.retry });
  if (!essai.ok) {
    if (essai.cause === 'cle') return refus(422, 'Klaviyo refuse cette clé : vérifiez qu’elle est complète et toujours active dans Settings > API keys.');
    if (essai.cause === 'droits') return refus(422, DROITS_AU_BRANCHEMENT);
    // Une panne passagère de Klaviyo sort en 422, jamais en 5xx : Cloudflare en remplacerait la phrase (règle des intégrations).
    return refus(422, `Klaviyo ne répond pas (${essai.statut === 0 ? 'réseau' : `statut ${essai.statut}`}) : réessayez dans un instant.`);
  }
  let chiffree: string;
  try {
    chiffree = deps.chiffrer(cle);
  } catch {
    return refus(503, 'Le chiffrement des secrets n’est pas configuré sur cette instance : impossible d’enregistrer la clé.');
  }
  await deps.magasin.attester(tenantId, { coche: true, texte: TEXTE_ATTESTATION_KLAVIYO[b.langue], par: b.par, origine: b.origine });
  await deps.magasin.brancher(tenantId, chiffree);
  // La clé est gardée : une file en panne ne la défait pas, la synchronisation partira à la demande suivante, ou d’elle-même dans les 24 heures.
  await synchroniserKlaviyo(deps, tenantId).catch(() => undefined);
  return { ok: true, valeur: await lireKlaviyo(deps, tenantId) };
}

/** DÉBRANCHER : la clé, les segments, leurs membres et les liens des profils partent ; l'historique des attestations reste. */
export async function debrancherKlaviyo(deps: Pick<DepsSynchroKlaviyo, 'magasin'>, tenantId: string): Promise<boolean> {
  return deps.magasin.debrancher(tenantId);
}

/**
 * « SYNCHRONISER MAINTENANT » : une synchronisation, sauf si une autre tourne déjà (`lancee: false`). 🔴 Un job qui n'a pas
 * pu être enfilé efface sa demande : sinon la synchronisation se dirait en cours un quart d'heure sans que rien ne tourne.
 */
export async function synchroniserKlaviyo(
  deps: Pick<DepsSynchroKlaviyo, 'magasin' | 'enfiler' | 'maintenant'>, tenantId: string,
): Promise<IssueKlaviyo<IntegrationKlaviyoVue & { lancee: boolean }>> {
  const e = await deps.magasin.etat(tenantId);
  if (e === null) return refus(409, PAS_BRANCHE);
  if (e.etat === 'cle_refusee') return refus(409, CLE_REFUSEE);
  const le = await deps.magasin.demander(tenantId);
  if (le !== null) {
    try {
      await deps.enfiler({ tenantId }, 0);
    } catch (err) {
      journaliser('warn', 'klaviyo_synchro_non_enfilee', { tenantId, erreur: messageDe(err) });
      await deps.magasin.annulerDemande(tenantId, le).catch(() => undefined);
      throw err;
    }
  }
  return { ok: true, valeur: { ...(await lireKlaviyo(deps, tenantId)), lancee: le !== null } };
}

/**
 * LE CHOIX DES SEGMENTS SUIVIS : exactement ces segments, `SEGMENTS_KLAVIYO_MAX` au plus, chacun connu (lu dans la liste du
 * compte) et encore chez Klaviyo ; puis une synchronisation pour les lire. Un choix vide arrête le suivi de tous.
 */
export async function suivreSegmentsKlaviyo(
  deps: Pick<DepsSynchroKlaviyo, 'magasin' | 'enfiler' | 'maintenant'>, tenantId: string, segmentIds: readonly string[],
): Promise<IssueKlaviyo<IntegrationKlaviyoVue & { lancee: boolean }>> {
  const ids = [...new Set(segmentIds)];
  if (ids.length > SEGMENTS_KLAVIYO_MAX) return refus(422, `${SEGMENTS_KLAVIYO_MAX} segments suivis au plus : retirez-en avant d’en ajouter.`);
  const e = await deps.magasin.etat(tenantId);
  if (e === null) return refus(409, PAS_BRANCHE);
  const { inconnus } = await deps.magasin.suivre(tenantId, ids);
  if (inconnus.length > 0) {
    return refus(409, `Segment inconnu de cet espace ou supprimé chez Klaviyo : ${inconnus.slice(0, 5).join(', ')}. La liste se relit à `
      + 'chaque synchronisation : lancez-en une, puis choisissez parmi les segments lus.');
  }
  // Le choix est écrit : une clé refusée ne le défait pas, la prochaine lecture le lira.
  // Une file en panne ne le défait pas non plus.
  const s = ids.length > 0 && e.etat === 'branchee' ? await synchroniserKlaviyo(deps, tenantId).catch(() => null) : null;
  return s?.ok ? s : { ok: true, valeur: { ...(await lireKlaviyo(deps, tenantId)), lancee: false } };
}

/**
 * LA RELECTURE DE LA NUIT, par le balayage horaire du worker : les espaces branchés hors Free qui suivent un segment, dont la
 * dernière demande date de plus de 24 h. Rend le nombre enfilé ; un job qui n'a pas pu l'être efface sa demande.
 */
export async function relancerKlaviyoDues(deps: Pick<DepsSynchroKlaviyo, 'magasin' | 'enfiler'>): Promise<number> {
  let n = 0;
  for (const d of await deps.magasin.dues(DUES_KLAVIYO_PAR_BALAYAGE)) {
    try {
      await deps.enfiler({ tenantId: d.tenantId }, 0);
      n += 1;
    } catch (err) {
      journaliser('warn', 'klaviyo_synchro_non_enfilee', { tenantId: d.tenantId, erreur: messageDe(err) });
      await deps.magasin.annulerDemande(d.tenantId, d.le).catch(() => undefined);
    }
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------------
// Le job.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * UN PASSAGE DU JOB. Une synchronisation tenue par un autre passage : on repasse voir après une partie de son bail (s'il
 * meurt, on la reprend). 🔴 TOUTE panne libère le bail AVANT de remonter : pg-boss rejoue le job, et la lecture reprend tout
 * de suite au curseur de chaque segment au lieu d'attendre la fin du bail.
 */
export async function traiterKlaviyo(deps: DepsSynchroKlaviyo, data: unknown): Promise<void> {
  const j = schemaJobKlaviyo.safeParse(data);
  if (!j.success) {
    journaliser('warn', 'klaviyo_synchro_illisible', { erreur: j.error.issues[0]?.message ?? 'invalide' });
    return;
  }
  const { tenantId } = j.data;
  const prise = await deps.magasin.prendre(tenantId);
  if (!prise) {
    const e = await deps.magasin.etat(tenantId);
    if (e?.enCoursDepuis && e.tenue) await deps.enfiler(j.data, Math.ceil(BAIL_KLAVIYO_SECONDES / 3));
    return;
  }
  try {
    await passage(deps, tenantId, prise.jeton);
  } catch (err) {
    await deps.magasin.relacher(tenantId, prise.jeton).catch(() => undefined);
    throw err;
  }
}

async function passage(deps: DepsSynchroKlaviyo, tenantId: string, jeton: string): Promise<void> {
  const finir = (issue: IssueSynchroKlaviyo, message: string | null) => deps.magasin.finir(tenantId, jeton, issue, message);
  const cleChiffree = await deps.magasin.cleChiffree(tenantId);
  // Débranché depuis la demande : la ligne n'existe plus, il n'y a rien à clore.
  if (cleChiffree === null) return;
  if ((await deps.magasin.etat(tenantId))?.etat === 'cle_refusee') { await finir('cle_refusee', CLE_REFUSEE); return; }
  if (!(await deps.magasin.attestation(tenantId))?.coche) { await finir('sans_attestation', SANS_ATTESTATION); return; }
  let cle: string;
  try {
    cle = deps.dechiffrer(cleChiffree);
  } catch {
    await finir('erreur', CLE_ILLISIBLE);
    return;
  }
  const arreter = async (r: RefusKlaviyo): Promise<void> => {
    if (r.cause === 'panne') { await finir('erreur', panne(r.statut)); return; }
    await deps.magasin.refuserCle(tenantId, cleChiffree);
    await finir('cle_refusee', r.cause === 'cle' ? CLE_REFUSEE : DROITS_MANQUANTS);
  };

  const liste = await listerSegments(deps.http, cle, deps.retry);
  if (!liste.ok) { await arreter(liste); return; }
  if (!(await deps.magasin.ecrireSegments(tenantId, jeton, liste.segments))) return;

  const maintenant = deps.maintenant ?? Date.now;
  const debut = maintenant();
  // La suite d'abord, le bail ensuite : un plantage entre les deux laisse un job qui attend la fin du bail, jamais une
  // synchronisation commencée sans job.
  const reenfiler = async (): Promise<void> => { await deps.enfiler({ tenantId }, 0); await deps.magasin.relacher(tenantId, jeton); };
  const purgesAvantTrace = await deps.purgesAvantTrace(tenantId);
  const sauf: string[] = [];
  for (;;) {
    const seg = await deps.magasin.prochainSegment(tenantId, jeton, sauf);
    if (seg === 'perdu') return;
    if (seg === null) break;
    let apres = seg.curseur;
    for (;;) {
      if (maintenant() - debut >= PASSAGE_KLAVIYO_MS) { await reenfiler(); return; }
      const page = await pageProfils(deps.http, cle, seg.segmentId, apres, deps.retry);
      if (!page.ok && page.cause === 'panne' && page.statut === 404) { sauf.push(seg.segmentId); break; }
      // Une page qui rend son propre curseur ferait lire le même segment sans fin, de passage en passage : une panne.
      if (page.ok && page.suivant !== null && page.suivant === apres) { await finir('erreur', panne(200)); return; }
      if (!page.ok) { await arreter(page); return; }
      // 🔴 L'attestation relue avant d'écrire : retirée pendant le passage, plus aucune fiche ne naît consentante sur sa foi.
      const attestation = await deps.magasin.attestation(tenantId);
      if (!attestation?.coche) { await finir('sans_attestation', SANS_ATTESTATION); return; }
      const aEcrire = await preparerPage(deps, tenantId, page.profils, { purgesAvantTrace, source: sourceDuConsentementKlaviyo(attestation) });
      const ecrit = await ecrireEnPlace(deps, tenantId, jeton, seg.segmentId, { ...aEcrire, apres, suivant: page.suivant });
      if (ecrit === 'perdu') return;
      // Segment quitté pendant la lecture, ou page déjà écrite : le prochain segment le dira.
      if (ecrit === 'ignoree' || page.suivant === null) break;
      apres = page.suivant;
    }
  }
  await finir('lue', null);
}

/**
 * Une page de profils devenue une page à écrire : chaque mobile utilisable relié à sa fiche active, ou à la fiche qu'elle
 * fonde (dans les places de l'offre, jamais pour un numéro effacé ou en refus) ; le reste compté.
 */
export async function preparerPage(
  deps: Pick<DepsSynchroKlaviyo, 'fichesParNumeros' | 'numerosEnRefus' | 'effacements' | 'places'>, tenantId: string,
  profils: readonly ProfilKlaviyo[], o: { purgesAvantTrace: boolean; source: string },
): Promise<Omit<PageKlaviyoAEcrire, 'apres' | 'suivant'>> {
  const avecNumero = profils.flatMap((p) => {
    const numero = numeroUtilisable(p.telephone);
    return numero === null ? [] : [{ profileId: p.id, numero, nom: nomComplet(p.prenom, p.nom) }];
  });
  const numeros = [...new Set(avecNumero.map((p) => p.numero))];
  const existantes = numeros.length > 0 ? await deps.fichesParNumeros(tenantId, numeros) : new Map<string, string>();
  const nouveaux = numeros.filter((n) => !existantes.has(n));
  const enRefus = nouveaux.length > 0 && !o.purgesAvantTrace ? await deps.numerosEnRefus(tenantId, nouveaux) : new Set<string>();
  const effaces = nouveaux.length > 0 && !o.purgesAvantTrace ? await deps.effacements(tenantId, nouveaux) : new Map<string, Date>();
  const creables = o.purgesAvantTrace ? [] : nouveaux.filter((n) => !enRefus.has(n) && !effaces.has(n));
  let libres = Infinity;
  if (creables.length > 0) {
    const p = await deps.places(tenantId);
    if (p.limite !== null) libres = Math.max(0, p.limite - p.comptees);
  }
  const aCreer = new Set(creables.slice(0, libres));
  const horsLimite = new Set(creables.filter((n) => !aCreer.has(n)));
  return {
    lus: profils.length,
    sansMobile: profils.length - avecNumero.length,
    horsLimite: avecNumero.filter((p) => horsLimite.has(p.numero)).length,
    aCreer: [...aCreer].map((numero) => ({ numero, nom: avecNumero.find((p) => p.numero === numero && p.nom !== null)?.nom ?? null })),
    liens: avecNumero.filter((p) => existantes.has(p.numero) || aCreer.has(p.numero)).map((p) => ({ profileId: p.profileId, numero: p.numero })),
    source: o.source,
  };
}

/**
 * L'écriture d'une page. 🔴 Une autre écriture a pris les dernières places entre le compte et la page (`LimiteOffreError`,
 * qui annule la page entière) : la page se réécrit sans aucune création, ses fiches neuves comptées hors limite.
 */
async function ecrireEnPlace(
  deps: Pick<DepsSynchroKlaviyo, 'magasin'>, tenantId: string, jeton: string, segmentId: string, p: PageKlaviyoAEcrire,
): Promise<Awaited<ReturnType<MagasinKlaviyo['ecrirePage']>>> {
  try {
    return await deps.magasin.ecrirePage(tenantId, jeton, segmentId, p);
  } catch (err) {
    if (!(err instanceof LimiteOffreError) || p.aCreer.length === 0) throw err;
    const refusees = new Set(p.aCreer.map((f) => f.numero));
    const liens = p.liens.filter((l) => !refusees.has(l.numero));
    return deps.magasin.ecrirePage(tenantId, jeton, segmentId, { ...p, aCreer: [], liens, horsLimite: p.horsLimite + (p.liens.length - liens.length) });
  }
}
