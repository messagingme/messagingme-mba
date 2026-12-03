import { decider } from './bascule';
import type { AutoRetryRecipient, CandidatBascule } from './store.pg';
import { messageDe } from '../lib/erreur';

/**
 * Auto-relance des échecs de livraison. Fonction pure (dépendances injectées), testable sans base ni horloge.
 *
 * Deux politiques exclusives : une campagne qui porte une chaîne de repli passe par la bascule d'étage
 * (`bascule.ts`) ; une campagne sans repli garde la politique de réessai ci-dessous. L'exclusion est une clause
 * SQL (`SANS_REPLI_SQL`), pas l'ordre des passes.
 *
 * Politique des campagnes sans repli :
 *  - 131049 (Meta a plafonné le marketing) : relancer une fois, le matin à l'heure de l'espace (`isMorningWindow`,
 *    `matinDansLeFuseau`), au moins 24 h et au plus 72 h après l'échec (`RELANCE_131049`, la liste de `listRetry131049`).
 *  - 131026 (non délivrable) : retenter une fois. Au second échec, marquer le contact injoignable dans HubSpot
 *    (best-effort) et chez nous, puis clore seulement si les deux ont réussi (sinon réessayé au tour suivant).
 *  - Toute relance et tout repli passent par la fenêtre de rattrapage de l'espace, sauf si la campagne s'en
 *    affranchit (`rattrapage_hors_horaires`, distinct de `business_hours_only` qui gouverne l'envoi initial).
 *
 * La relance remet en `pending` et enfile un `campaign-run` : runCampaign et son claim atomique empêchent le
 * double envoi. Un échec par destinataire n'interrompt jamais le balayage.
 *
 * Toutes les relances (réessais et bascule) ne visent qu'une campagne en cours, ou terminée hors fil de l'eau
 * (`RENVOI_OUVERT_SQL`, la règle du renvoi à la main) : le run d'un brouillon, d'une campagne programmée ou en pause
 * enverrait toute son attente. La remise en attente relit le budget qu'elle a lu (`retry_count`), qui fait d'elle le
 * verrou à l'exécution : deux tours qui se chevauchent ne réessaient pas deux fois.
 */

/**
 * La relance d'un envoi bloqué par une limite de Meta (131049), une seule fois : remis en attente le matin à l'heure de
 * son espace (son fuseau, celui de ses heures d'ouverture), de `matinDebut` h (comprise) à `matinFin` h (exclue), au
 * moins `delaiMinHeures` après l'échec et au plus `ageMaxHeures` après, puis envoyé au débit de sa campagne. Lue par le
 * balayage (`matinDansLeFuseau`, `listRetry131049`) et par les textes qui la promettent (la page du oui, la description
 * de `retry_failures`) ; la case de la console (`RELANCE_LIMITE_META`, `web/lib/campagne-chaine.ts`) et le catalogue
 * des erreurs, hors de l'image de l'API (`web/`), la recopient, tenus égaux par `tests/relance-131049.test.ts`.
 *
 * La borne d'âge (livraison 9e de B10) : en marche normale, la relance part le premier matin qui suit les 24 heures
 * d'attente, entre 24 et 46 heures après l'échec (un échec de l'après-midi attend le surlendemain matin). 72 heures
 * laissent passer un matin manqué (un redémarrage, une panne du worker), et le week-end d'une campagne aux heures
 * ouvrées dont l'échec tombe le vendredi, relancé le lundi matin ; celui d'un jeudi après-midi, ou d'un vendredi avant
 * 9 h 15 (le premier balayage du lundi après l'ouverture de 9 h passe au-delà), ne l'est jamais : un angle mort gardé,
 * plutôt qu'une borne de 96 heures (décision de la relecture). Plus vieux, le message date de plus de trois jours, et le
 * contact a oublié la campagne : il n'est jamais relancé. Sa ligne ne change pas (en échec, son code 131049,
 * `retry_count = 0`) : elle reste comptée dans les échecs de la campagne et dans les statistiques d'erreurs, et le
 * balayage ne la liste plus jamais, son âge ne faisant que croître. La borne tient aussi l'arriéré : réparée le
 * 2026-12-03 (la fenêtre du matin ne s'ouvrait jamais), la relance ne fait partir au premier matin que les échecs des
 * trois derniers jours, jamais tout ce qui s'est accumulé depuis le premier 131049.
 */
export const RELANCE_131049 = { matinDebut: 8, matinFin: 12, delaiMinHeures: 24, ageMaxHeures: 72 } as const;

/**
 * L'heure d'un instant dans un fuseau IANA, en NOMBRE, de 0 à 23 : la partie `hour` de `formatToParts`, jamais le texte
 * de `format`. En `fr-FR`, `format` rend « 10 h », que `Number` lit `NaN` : la fenêtre du matin du worker n'était
 * jamais vraie, et aucun 131049 n'a été relancé avant la livraison 9e de B10 (mesuré en production le 2026-12-03).
 * `hourCycle: 'h23'` et non `hour12: false`, qui laisse le moteur choisir h24 et rendre minuit « 24 ». Un fuseau
 * inconnu lève (`RangeError`) : l'appelant saute le destinataire, la fenêtre échoue fermé.
 */
export function heureDansLeFuseau(instant: Date, fuseau: string): number {
  return Number(formatDeLHeure(fuseau).formatToParts(instant).find((p) => p.type === 'hour')?.value);
}

/** Le format de `heureDansLeFuseau`, construit une fois par fuseau pour le processus (la liste IANA est bornée). */
const FORMATS_DE_L_HEURE = new Map<string, Intl.DateTimeFormat>();
function formatDeLHeure(fuseau: string): Intl.DateTimeFormat {
  let format = FORMATS_DE_L_HEURE.get(fuseau);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, hour: '2-digit', hourCycle: 'h23' });
    FORMATS_DE_L_HEURE.set(fuseau, format);
  }
  return format;
}

/**
 * Est-ce le matin dans ce fuseau (`RELANCE_131049`, de 8 h à midi) ? La fenêtre des relances 131049 d'un espace, dans SON
 * fuseau (relecture de la livraison 9e : à l'heure de Paris, un espace en `America/Martinique` aurait reçu ses relances
 * entre 3 h et 7 h, et jamais avec des heures ouvrées).
 */
export function matinDansLeFuseau(instant: Date, fuseau: string): boolean {
  const h = heureDansLeFuseau(instant, fuseau);
  return h >= RELANCE_131049.matinDebut && h < RELANCE_131049.matinFin;
}

export interface RetrySweepDeps {
  /**
   * Est-ce le matin pour CET espace, dans son fuseau (celui de ses heures d'ouverture) ? En production,
   * `matinDansLeFuseau`. Interrogée une fois par espace et par tour, pour les seuls espaces qui ont un 131049 à relancer.
   */
  isMorningWindow(tenantId: string): boolean | Promise<boolean>;
  list131049(): Promise<AutoRetryRecipient[]>;
  /** Le dépôt des campagnes et de leurs destinataires. */
  repo: {
    listRetry131026(): Promise<AutoRetryRecipient[]>;
    listRetry131026SecondFail(): Promise<AutoRetryRecipient[]>;
    /**
     * Remet le destinataire en pending (retry_count++), atomique, s'il a encore le budget que sa liste a lu
     * (`retryCountLu`) : la remise est le verrou à l'exécution. true si repris.
     */
    resetForRetry(id: string, retryCountLu: number): Promise<boolean>;
    /** Clôt un destinataire injoignable (terminal). À appeler après le flag HubSpot et la note, tous deux réussis. */
    markUnreachableDone(id: string): Promise<boolean>;
    /**
     * Les destinataires en échec d'une campagne qui a un repli, avec de quoi appliquer `decider`. Elle rend aussi
     * ceux du dernier étage : c'est `decider` qui tranche.
     */
    listCandidatsBascule(): Promise<CandidatBascule[]>;
    /** Fait avancer le destinataire à l'étage `rang` et le remet en `pending`, atomique. true si repris. */
    basculerEtage(id: string, rang: number): Promise<boolean>;
  };
  /** Enfile un campaign-run. Non dédupliqué : un run par destinataire relancé. */
  enqueueRun(campaignId: string): Promise<void>;
  /** Marque le contact injoignable dans HubSpot (best-effort ; throw -> on ne note ni ne clôt, réessayé au tour suivant). */
  flagUnreachable(tenantId: string, e164: string): Promise<void>;
  /**
   * Écrit chez nous ce que ce second échec vient d'apprendre, à côté de `flagUnreachable` et jamais à sa
   * place : un verdict rangé seulement chez HubSpot n'est relu par rien ici.
   */
  noterJoignabilite(tenantId: string, contactId: string, joignable: boolean): Promise<void>;
  /**
   * L'espace est-il dans ses heures d'ouverture maintenant (fuseau géré par l'appelant) ? Interrogée seulement
   * pour les campagnes qui refusent le rattrapage hors horaires, une fois par espace et par tour.
   */
  fenetreOuverte(tenantId: string): Promise<boolean>;
}

function logErr(kind: string, id: string, err: unknown): void {
  // eslint-disable-next-line no-console
  console.error(`retry-sweep: échec ${kind} sur le destinataire ${id}`, messageDe(err));
}

export async function runRetrySweep(deps: RetrySweepDeps): Promise<{ retried: number; flagged: number; bascules: number }> {
  let retried = 0;
  let flagged = 0;
  let bascules = 0;

  /**
   * A-t-on le droit de faire partir quelque chose pour ce destinataire, maintenant ?
   *
   * La garde est ici, pas dans une mise en pause : un rattrapage arrive souvent sur une campagne terminée. Ne
   * rien faire ne perd rien, le destinataire reste en échec et sera listé au tour suivant.
   *
   * Elle échoue fermé, à l'inverse de `horairesOuvres` du moteur : une lecture ratée saute le tour (le `catch`
   * par destinataire l'applique). Le cache vaut pour un tour de balayage, pas pour le process.
   */
  const fenetres = new Map<string, boolean>();
  const peutPartirMaintenant = async (r: { tenantId: string; rattrapageHorsHoraires: boolean }): Promise<boolean> => {
    if (r.rattrapageHorsHoraires) return true;
    const connue = fenetres.get(r.tenantId);
    if (connue !== undefined) return connue;
    const ouverte = await deps.fenetreOuverte(r.tenantId);
    fenetres.set(r.tenantId, ouverte);
    return ouverte;
  };

  /** Est-ce le matin pour cet espace ? Même cache par tour, même échec fermé (une lecture ratée saute le destinataire). */
  const matins = new Map<string, boolean>();
  const estLeMatin = async (tenantId: string): Promise<boolean> => {
    const connu = matins.get(tenantId);
    if (connu !== undefined) return connu;
    const matin = await deps.isMorningWindow(tenantId);
    matins.set(tenantId, matin);
    return matin;
  };

  // La bascule d'étage d'abord (la frontière avec les passes suivantes est en SQL, `SANS_REPLI_SQL`). On n'agit
  // que sur `bascule` : les réessais sont faits par les passes ci-dessous, `terminal` se joue en ne faisant rien.
  // Un étage non servable échoue avec sa raison, au vrai rang et au vrai canal, sans renvoyer le même message.
  for (const c of await deps.repo.listCandidatsBascule()) {
    try {
      const geste = decider(c);
      if (geste.type !== 'bascule') continue;
      // Le repli passe par la garde d'horaire, et avant d'écrire : basculer puis ne pas enfiler laisserait le
      // destinataire `pending` sur le nouvel étage, hors de toute liste d'échec.
      if (!(await peutPartirMaintenant(c))) continue;
      if (await deps.repo.basculerEtage(c.id, geste.rang)) { await deps.enqueueRun(c.campaignId); bascules += 1; }
    } catch (err) { logErr('bascule', c.id, err); }
  }

  // 131049 : seulement le matin de son espace, une seule relance (les listes ne rendent que retry_count=0), jamais un
  // échec de plus de 72 h (`listRetry131049`).
  // Deux gardes se cumulent : `estLeMatin` (le bon moment pour un plafond marketing) et `peutPartirMaintenant`
  // (l'espace accepte qu'on écrive maintenant). Un matin de jour férié, elles divergent.
  for (const r of await deps.list131049()) {
    try {
      if (!(await estLeMatin(r.tenantId))) continue;
      if (!(await peutPartirMaintenant(r))) continue;
      if (await deps.repo.resetForRetry(r.id, r.retryCount)) { await deps.enqueueRun(r.campaignId); retried += 1; }
    } catch (err) { logErr('131049', r.id, err); }
  }

  // 131026 : retenter une fois, sans délai depuis l'échec, mais dans la fenêtre de rattrapage.
  for (const r of await deps.repo.listRetry131026()) {
    try {
      if (!(await peutPartirMaintenant(r))) continue;
      if (await deps.repo.resetForRetry(r.id, r.retryCount)) { await deps.enqueueRun(r.campaignId); retried += 1; }
    } catch (err) { logErr('131026', r.id, err); }
  }

  // 131026 second échec : flag, puis mémoire, puis clôture en dernier (tant qu'elle n'est pas passée, le
  // destinataire est relisté, donc un échec diffère sans rien perdre). Pas de garde d'horaire : rien n'est envoyé.
  for (const r of await deps.repo.listRetry131026SecondFail()) {
    try {
      await deps.flagUnreachable(r.tenantId, r.toE164);
      await deps.noterJoignabilite(r.tenantId, r.contactId, false);
      await deps.repo.markUnreachableDone(r.id);
      flagged += 1;
    } catch (err) { logErr('131026-injoignable', r.id, err); }
  }

  return { retried, flagged, bascules };
}
