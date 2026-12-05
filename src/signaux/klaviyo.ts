import { z } from 'zod';
import { parseRetryAfter, withRetry, type HttpTransport, type RetryOpts } from '../meta/http';
import { API_KLAVIYO, entetesKlaviyo } from '../klaviyo/client';
import { champsDuSignal, type ValeurSignal } from './champs';
import { borneTexte, type SignalComplet } from './types';

/**
 * L'ADAPTATEUR KLAVIYO (intégration Klaviyo, lot C, plan `docs/superpowers/plans/2026-12-04-klaviyo-lot-c-signaux.md`) : le
 * dictionnaire des signaux traduit en événements de l'API Klaviyo (`POST /api/events`), un par signal, sur le profil
 * Klaviyo connu de la fiche. Le second adaptateur, à côté de Batch : ni le dictionnaire ni l'émetteur ne le nomment, et les
 * champs d'un événement sont ceux de tout outil (`champsDuSignal`).
 *
 * 🔴 JAMAIS UN PROFIL CRÉÉ : le profil se désigne par son seul `id` Klaviyo (lu dans `klaviyo_profils`, relié par les
 * segments suivis du lot B), sans e-mail, téléphone ni identifiant externe, donc sans rien dont Klaviyo puisse faire un
 * profil (il facture au profil actif). Un `id` effacé depuis chez Klaviyo rend 202 et l'événement se perd : documenté par
 * Klaviyo parmi les causes d'un 202 sans effet, ce n'est pas une erreur ici.
 * Les ÉVÉNEMENTS SEULS, pas l'état de la fiche en propriétés du profil : la documentation ne dit pas si des propriétés
 * écrites remplacent celles du marchand ou les complètent (décision 1 du plan).
 * Klaviyo est un hôte fixe, pas une adresse saisie par un client : `withRetry`, pas la garde d'adresse publique.
 */

/** La file pg-boss de cet adaptateur (déclarée dans `BASE_QUEUES`). */
export const FILE_SIGNAUX_KLAVIYO = 'signaux-klaviyo';
export const URL_EVENEMENTS_KLAVIYO = `${API_KLAVIYO}/events`;
/**
 * Au-delà, un événement part en `backfill` : Klaviyo l'enregistre sans déclencher de flow (une réponse poussée un jour plus
 * tard, après une panne, ne lance pas un flow ce matin). Klaviyo accepte tout passé après 1990 : rien n'est écarté pour son
 * âge, contrairement à Batch.
 */
export const KLAVIYO_FENETRE_FLOWS_MS = 24 * 60 * 60_000;

/** Le corps d'un événement, tel que Create Event le lit (révision épinglée dans `src/klaviyo/client.ts`). */
export interface CorpsEvenementKlaviyo {
  data: {
    type: 'event';
    attributes: {
      /** Les champs du dictionnaire et `em_event_id`. */
      properties: Record<string, ValeurSignal>;
      time: string;
      /** `em_event_id` : Klaviyo ne garde que le premier pour un même profil, une même métrique et un même `unique_id`. */
      unique_id: string;
      metric: { data: { type: 'metric'; attributes: { name: string } } };
      /** 🔴 Le seul `id` : `attributes` vide (le schéma l'exige), aucun identifiant dont Klaviyo ferait un profil. */
      profile: { data: { type: 'profile'; id: string; attributes: Record<string, never> } };
      backfill?: true;
    };
  };
}

export interface OptionsKlaviyo {
  /** L'espace a coché « Joindre le résumé de la conversation ». */
  resume: boolean;
  /** Instant (ISO) avant lequel un événement part en `backfill` ; absent : aucun. Calculé par l'appelant (traduction pure). */
  flowsDepuis?: string;
}

/**
 * Traduit des signaux complets en corps d'événements Klaviyo. Pure : aucune lecture, aucune date.
 *
 * - `profils` : le profil Klaviyo de chaque fiche (par `contactId`) que le travail a trouvé. Une fiche absente n'est pas
 *   poussée, son signal est COMPTÉ (`sansProfil`), et la carte le montre.
 * - Un même `em_event_id` ne part qu'une fois par job (Klaviyo le dédoublonnerait, autant ne pas l'appeler).
 */
export function versKlaviyo(
  signaux: readonly SignalComplet[], profils: ReadonlyMap<string, string>, o: OptionsKlaviyo,
): { evenements: CorpsEvenementKlaviyo[]; sansProfil: number } {
  const depuis = o.flowsDepuis === undefined ? Number.NEGATIVE_INFINITY : Date.parse(o.flowsDepuis);
  const vus = new Set<string>();
  const evenements: CorpsEvenementKlaviyo[] = [];
  let sansProfil = 0;
  for (const s of signaux) {
    const id = profils.get(s.contact.contactId);
    if (id === undefined) {
      sansProfil += 1;
      continue;
    }
    if (vus.has(s.id)) continue;
    vus.add(s.id);
    evenements.push({
      data: {
        type: 'event',
        attributes: {
          properties: champsDuSignal(s, o),
          time: s.le,
          unique_id: s.id,
          metric: { data: { type: 'metric', attributes: { name: s.contenu.nom } } },
          profile: { data: { type: 'profile', id, attributes: {} } },
          ...(Date.parse(s.le) < depuis ? { backfill: true as const } : {}),
        },
      },
    });
  }
  return { evenements, sansProfil };
}

/** Ce que Klaviyo reproche : `cle` (401), `droits` (403 : la clé n'a pas `events:write`), `refus` (un autre 4xx), `panne`. */
export type RefusEvenementKlaviyo = 'cle' | 'droits' | 'refus' | 'panne';

/**
 * Une réponse de Klaviyo en erreur. `retryable` (429, 5xx) : `withRetry` rejoue, puis la file. Sinon terminal.
 * Son message part dans le journal des erreurs du client : il ne nomme pas l'outil (comme `NOM_APPEL_SIGNAUX`), et le
 * travail de la file neutralise ce que Klaviyo y a écrit (`neutraliserOutil`).
 */
export class KlaviyoEvenementError extends Error {
  readonly retryAfterMs: number | undefined;
  constructor(
    readonly status: number, readonly retryable: boolean, readonly refus: RefusEvenementKlaviyo, detail: string | null, retryAfterMs?: number,
  ) {
    super(`l’outil branché a répondu ${status}${detail ? ` : ${detail}` : ''}`);
    this.name = 'KlaviyoEvenementError';
    this.retryAfterMs = retryAfterMs;
  }
}

/** Le corps d'une erreur de Klaviyo (JSON:API), lu comme une entrée externe : `safeParse`, jamais `as`. */
const reponseErreur = z.object({
  errors: z.array(z.object({ title: z.string().optional(), detail: z.string().optional() }).passthrough()).optional(),
}).passthrough();

/**
 * Pousse un événement. 2xx (202 sans corps) : accepté. Rejoue sur 429 (`Retry-After` respecté), 5xx et panne réseau ; un
 * 4xx est terminal et nommé (`refus` de l'erreur).
 */
export async function pousserEvenementKlaviyo(
  transport: HttpTransport, cle: string, corps: CorpsEvenementKlaviyo, retry: RetryOpts = {},
): Promise<void> {
  await withRetry(async () => {
    const res = await transport.post(URL_EVENEMENTS_KLAVIYO, corps, { ...entetesKlaviyo(cle), 'content-type': 'application/vnd.api+json' });
    if (res.status >= 200 && res.status < 300) return;
    const lu = reponseErreur.safeParse(res.json);
    const e = lu.success ? lu.data.errors?.[0] : undefined;
    const detail = [e?.title, e?.detail].filter((x): x is string => typeof x === 'string' && x.trim() !== '').join(' : ');
    const retryable = res.status === 429 || res.status >= 500;
    const refus: RefusEvenementKlaviyo = retryable ? 'panne' : res.status === 401 ? 'cle' : res.status === 403 ? 'droits' : 'refus';
    throw new KlaviyoEvenementError(
      res.status, retryable, refus, detail === '' ? null : borneTexte(detail), retryable ? parseRetryAfter(res.headers) : undefined,
    );
  }, retry);
}
