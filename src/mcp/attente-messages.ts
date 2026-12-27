/**
 * ATTENDRE LE PROCHAIN MESSAGE ENTRANT D'UN ESPACE (`wait_for_messages`, plan 2026-12-27). Une IA sans serveur à elle ne
 * reçoit pas nos webhooks : sans cet outil, elle relit `list_conversations` en boucle. Le modèle est
 * `watch_whatsapp_connection` : une lecture par pas, aucune connexion tenue entre deux pas, la main rendue avant la coupure
 * du proxy.
 *
 * 🔴 LE REPÈRE NE PERD NI NE RÉPÈTE UN MESSAGE. Une ligne porte l'heure du DÉBUT de son écriture : une écriture ralentie
 * (un verrou de migration sur `conversation_messages`, cinq secondes au plus) devient visible APRÈS une ligne plus récente
 * déjà rendue. Avancer le repère jusqu'au dernier message rendu la perdrait sans erreur. Le repère reste donc toujours
 * `MARGE_REPERE_MS` derrière l'horloge de la base, et porte les identifiants déjà rendus dans cette marge, que la lecture
 * écarte. En rafale (plus de `VUS_MAX` messages dans la marge), la marge se resserre aux `VUS_MAX` derniers, pour qu'une IA
 * puisse recopier le repère : là seulement, un message visible plus tard que cette marge resserrée serait sauté.
 */
import { createHash } from 'node:crypto';
import type { EntrantDuFil } from '../inbox/store.pg';
import { idPublic } from '../api/conversations-v1';
import { RefusOutil } from './saisie';

/** Une lecture toutes les deux secondes, comme `watch_whatsapp_connection`. */
export const PAS_ATTENTE_MESSAGES_MS = 2_000;
/** L'attente rend la main avant la coupure du proxy. */
export const DELAI_ATTENTE_MESSAGES_MS = 25_000;
/** De combien le repère reste derrière l'horloge de la base : plus que le `lock_timeout` d'une migration (5 s). */
export const MARGE_REPERE_MS = 15_000;
/** Le nombre de messages rendus par appel ; au-delà, `more` dit de rappeler tout de suite. */
export const MESSAGES_MAX = 50;
/** Le nombre d'identifiants que le repère porte au plus (hors messages de même date) : au-delà, près de sept messages par seconde. */
export const VUS_MAX = 100;
/** `since` ne remonte pas plus loin : au-delà de la fenêtre de 24 heures, plus rien ne se répond librement. */
export const DEPUIS_MAX_MS = 24 * 3_600_000;
/**
 * Les attentes ouvertes en même temps sur UNE copie de l'API. 🔴 Sous le seuil de requêtes simultanées qui lance la
 * seconde copie (`ops/scaleway/conteneur-api.json`, tenu par `tests/mcp-attente-messages.test.ts`) : des IA qui attendent
 * ne doivent ni faire grossir l'API, ni prendre la place des requêtes de la console.
 */
export const ATTENTES_MAX_PAR_COPIE = 20;
/** Les attentes d'UN espace sur une copie : vingt clés d'un même espace ne prennent pas toutes les places. */
export const ATTENTES_MAX_PAR_ESPACE = 5;
/** Le délai annoncé à qui n'a pas pu attendre. */
export const RAPPEL_SI_PLEIN_S = 20;

const PREFIXE = 'w1.';
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
/** Le début d'un identifiant de message, celui que le repère porte (`court`). */
export const COURT = 12;
const COURT_RE = /^[0-9a-f]{12}$/;
const VUS_LUS_MAX = 300;
/** La longueur d'un repère, annoncée dans le schéma de l'outil : `VUS_LUS_MAX` identifiants courts, et de la marge. */
export const REPERE_MAX = 6_000;

/** `vus` : le début (`court`) de l'identifiant de chaque message déjà rendu qui reste au-dessus de `apres`. */
export interface Repere { apres: string; vus: string[] }

/** L'instant d'une date, à la microseconde : la forme de `EntrantDuFil.curseur`, qui se compare comme du texte. */
export const instantDe = (ms: number): string => new Date(ms).toISOString().replace('Z', '000Z');

/**
 * Les douze premiers chiffres d'un identifiant de message (48 bits tirés au hasard par `gen_random_uuid`) : assez pour
 * écarter un message déjà rendu dans une marge de quelques secondes, et trois fois plus court à recopier pour une IA.
 */
export const court = (id: string): string => id.replace(/-/g, '').slice(0, COURT);

/** Une recopie fautive qui garderait la forme (un chiffre de la date changé) décalerait le repère sans rien dire. */
const somme = (corps: string): string => createHash('sha256').update(corps).digest('hex').slice(0, 6);

export function ecrireRepere(r: Repere): string {
  const corps = Buffer.from(`${r.apres}|${r.vus.join(',')}`, 'utf8').toString('base64url');
  return `${PREFIXE}${corps}.${somme(corps)}`;
}

/** `null` : forgé, abîmé, mal recopié ou d'une autre forme. Refusé avant toute lecture, comme le curseur de `list_conversations`. */
export function lireRepere(brut: unknown): Repere | null {
  if (typeof brut !== 'string' || brut.length > REPERE_MAX || !brut.startsWith(PREFIXE)) return null;
  const [corps, controle, ...deTrop] = brut.slice(PREFIXE.length).split('.');
  if (deTrop.length > 0 || corps === undefined || controle === undefined) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(corps) || controle !== somme(corps)) return null;
  const [apres, liste, ...reste] = Buffer.from(corps, 'base64url').toString('utf8').split('|');
  if (reste.length > 0 || apres === undefined || liste === undefined || !INSTANT_RE.test(apres)) return null;
  // La forme ne suffit pas : un 30 février passe la regex, et Postgres lèverait 22008 au cast. L'instant se relit à l'identique.
  const t = Date.parse(apres);
  if (!Number.isFinite(t) || t < 0 || instantDe(t).slice(0, 23) !== apres.slice(0, 23)) return null;
  const vus = liste === '' ? [] : liste.split(',');
  if (vus.length > VUS_LUS_MAX || vus.some((v) => !COURT_RE.test(v))) return null;
  return { apres, vus };
}

export interface DepsAttenteMessages {
  /**
   * `PgInboxStore.entrantsDepuis`. `apres` nul : à partir de maintenant, l'heure de la base. `dejaRendus` : les messages
   * déjà rendus (`court`), relus même quand un filtre les écarte désormais, pour rester dans le repère.
   */
  entrantsDepuis(
    tenantId: string,
    o: { apres: string | null; limite: number; dejaRendus: readonly string[]; conversationId?: string; aTraiter?: boolean },
  ): Promise<{ maintenant: string; messages: EntrantDuFil[] }>;
  attendre(ms: number): Promise<void>;
  maintenant(): number;
}

export interface EntreeAttente {
  /** Le repère rendu par l'appel précédent, tel quel. */
  cursor?: unknown;
  /** Le début, au premier appel seulement. */
  depuis?: Date;
  conversationId?: string;
  aTraiter?: boolean;
}

export interface AttenteMessagesMcp {
  /** `acces` : la clé d'API ou l'autorisation OAuth qui appelle (`ContexteMcp.acces`), pour n'ouvrir qu'une attente à la fois. */
  attendre(tenantId: string, acces: string, entree: EntreeAttente): Promise<Record<string, unknown>>;
}

const SUITE_REPONDRE = 'Pour répondre à un message : reply_in_open_window avec son conversation_id. handled_by dit qui tient déjà '
  + 'la conversation : app_workflow, un scénario ou un agent IA de l’espace y répond ; mba, l’agent de Meta ; app_human, '
  + 'l’équipe. Ne réponds par-dessus que si c’est ton rôle. ';
const RAPPEL = 'Rappelle wait_for_messages avec ce cursor pour attendre la suite.';
const SUITE_PLEIN = 'Cette lecture n’a pas attendu : trop d’attentes sont ouvertes en ce moment, pour cet espace ou sur la plateforme, ou cet accès en a déjà une. '
  + `Rappelle wait_for_messages avec ce cursor dans ${RAPPEL_SI_PLEIN_S} secondes, pas avant, et n’ouvre qu’une attente à la fois.`;

/**
 * Ce qu'une lecture rend à l'IA, et le repère d'après. Pure : la lecture est faite, l'horloge est celle de la base.
 * `lus` : du plus ancien au plus récent. 🔴 La lecture demande une ligne de plus que `MESSAGES_MAX` et que les déjà-vus
 * (`limiteDeLecture`) : c'est cette ligne qui dit qu'il en reste.
 */
export const limiteDeLecture = (repere: Repere | null): number => MESSAGES_MAX + (repere?.vus.length ?? 0) + 1;

export function depouiller(
  repere: Repere, lus: readonly EntrantDuFil[], maintenant: string,
): { nouveaux: EntrantDuFil[]; suivant: Repere; encore: boolean } {
  const vus = new Set(repere.vus);
  const nouveaux: EntrantDuFil[] = [];
  let traites = 0;
  for (const m of lus) {
    if (!vus.has(court(m.id))) {
      if (nouveaux.length === MESSAGES_MAX) break;
      nouveaux.push(m);
    }
    traites += 1;
  }
  // Il en reste : la lecture a rendu plus de nouveaux messages qu'un appel n'en donne.
  const encore = traites < lus.length;
  const dernier = lus[traites - 1];
  let apres = instantDe(Date.parse(maintenant) - MARGE_REPERE_MS);
  // Ce qui n'a pas été rendu reste au-dessus du repère.
  if (encore && dernier !== undefined && dernier.curseur < apres) apres = dernier.curseur;
  if (apres < repere.apres) apres = repere.apres;
  const parcourus = lus.slice(0, traites);
  let gardes = parcourus.filter((m) => m.curseur >= apres);
  if (gardes.length > VUS_MAX) {
    // La rafale : le repère se resserre aux derniers messages, ceux de même date compris.
    apres = gardes[gardes.length - VUS_MAX]!.curseur;
    gardes = gardes.filter((m) => m.curseur >= apres);
  }
  // 🔴 Tout n'a pas été parcouru : un message DÉJÀ rendu peut se trouver après la coupure (plus récent que la rafale qui
  // vient d'arriver en retard). Il reste dans le repère, sinon l'appel suivant le rendrait une seconde fois.
  const dejaParcourus = new Set(parcourus.map((m) => court(m.id)));
  const reportes = encore ? repere.vus.filter((id) => !dejaParcourus.has(id)) : [];
  // Bornés à ce que `lireRepere` relit : au pire un message rendu deux fois, jamais un repère refusé.
  const vusSuivants = [...reportes, ...gardes.map((m) => court(m.id))].slice(-VUS_LUS_MAX);
  return { nouveaux, suivant: { apres, vus: vusSuivants }, encore };
}

export function creerAttenteMessages(deps: DepsAttenteMessages): AttenteMessagesMcp {
  // Les attentes ouvertes sur cette copie de l'API : un registre par processus, donc par copie.
  const ouvertes = new Set<string>();
  const prendre = (tenantId: string, acces: string): (() => void) | null => {
    const cle = `${tenantId}|${acces}`;
    if (ouvertes.size >= ATTENTES_MAX_PAR_COPIE || ouvertes.has(cle)) return null;
    // Vingt entrées au plus : les compter coûte moins qu'un second registre à tenir d'accord avec le premier.
    if ([...ouvertes].filter((c) => c.startsWith(`${tenantId}|`)).length >= ATTENTES_MAX_PAR_ESPACE) return null;
    ouvertes.add(cle);
    return () => { ouvertes.delete(cle); };
  };

  return {
    async attendre(tenantId, acces, entree) {
      const donne = entree.cursor !== undefined && entree.cursor !== null;
      if (donne && entree.depuis !== undefined) {
        throw new RefusOutil('since ne se donne qu’au premier appel : ensuite, cursor seul', 'invalid_args');
      }
      const lu = donne ? lireRepere(entree.cursor) : null;
      if (donne && lu === null) {
        throw new RefusOutil('cursor illisible : repassez tel quel le cursor rendu par l’appel précédent', 'invalid_args');
      }
      // `since` borné des deux côtés : une date hors du calendrier de la base finirait en panne, pas en refus.
      const ecart = entree.depuis === undefined ? 0 : deps.maintenant() - entree.depuis.getTime();
      if (ecart > DEPUIS_MAX_MS || ecart < -300_000) {
        throw new RefusOutil('since : 24 heures en arrière au plus, et pas dans le futur', 'invalid_args');
      }
      // Sans repère : `since`, sinon l'heure de la base, que la première lecture donne.
      let repere: Repere | null = lu ?? (entree.depuis === undefined ? null : { apres: instantDe(entree.depuis.getTime()), vus: [] });
      const filtre = {
        ...(entree.conversationId === undefined ? {} : { conversationId: entree.conversationId }),
        ...(entree.aTraiter === true ? { aTraiter: true } : {}),
      };
      const rendre = prendre(tenantId, acces);
      const debut = deps.maintenant();
      try {
        for (;;) {
          const { maintenant, messages } = await deps.entrantsDepuis(
            tenantId, { apres: repere?.apres ?? null, limite: limiteDeLecture(repere), dejaRendus: repere?.vus ?? [], ...filtre },
          );
          repere ??= { apres: maintenant, vus: [] };
          const { nouveaux, suivant, encore } = depouiller(repere, messages, maintenant);
          const fini = deps.maintenant() - debut + PAS_ATTENTE_MESSAGES_MS > DELAI_ATTENTE_MESSAGES_MS;
          if (nouveaux.length > 0 || rendre === null || fini) {
            const suite = (nouveaux.length === 0 ? 'Rien de nouveau. ' : SUITE_REPONDRE)
              + (rendre === null ? SUITE_PLEIN
                : encore ? 'D’autres messages attendent : rappelle wait_for_messages tout de suite avec ce cursor.' : RAPPEL);
            return {
              messages: nouveaux.map((m) => ({
                message_id: idPublic(m.metaMessageId, m.id),
                conversation_id: m.conversationId,
                contact_id: m.contactId,
                contact: m.profileName ?? m.waId,
                phone: m.waId,
                channel: m.channel,
                type: m.type,
                body: m.body ?? m.buttonPayload,
                at: m.createdAt,
                handled_by: m.controlOwner,
              })),
              cursor: ecrireRepere(suivant),
              more: encore,
              ...(rendre === null ? { retry_after_seconds: RAPPEL_SI_PLEIN_S } : {}),
              suite,
            };
          }
          // Rien de neuf : le pas suivant repart du repère d'après, sans relire ce que celui-ci a déjà dépassé.
          repere = suivant;
          await deps.attendre(PAS_ATTENTE_MESSAGES_MS);
        }
      } finally {
        rendre?.();
      }
    },
  };
}
