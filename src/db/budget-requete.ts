import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyInstance } from 'fastify';
import { journaliser } from '../lib/journal';

/**
 * LE BUDGET DE CONNEXIONS D'UNE REQUÊTE HTTP (incidents 12 à 14, 2026-12-06 et 07) : aucune requête ne tient plus de
 * `DB_CONNEXIONS_PAR_REQUETE` connexions du pool applicatif à la fois.
 *
 * 🔴 POURQUOI. Une requête SQL tient sa connexion une demi-milliseconde, et le pool de 12 d'une copie se remplissait
 * quand même, base et processeur au repos (mesuré dans Cockpit le 2026-12-07) : un seul appel lançait des dizaines de
 * lectures EN MÊME TEMPS (`get_setup_state`, 12 lectures et quelques-unes par agent), prenait tout le pool pour quelques
 * millisecondes, et la console arrivée à cet instant attendait derrière. Limiter le nombre d'appels du MCP aurait fait
 * payer le MCP ; ce budget borne ce qu'UNE requête prend, quelle qu'elle soit, outils et routes de demain compris. Un
 * appel qui a douze lectures à faire les fait par vagues, et il reste toujours des connexions pour les autres.
 *
 * 🔴 SEUL `pool.query` EST COMPTÉ, JAMAIS `pool.connect`. Une requête simple rend sa connexion dès qu'elle a répondu et
 * n'attend rien d'autre que le pool : la mettre en file ne peut bloquer personne. Une transaction (`enTransaction`)
 * garde son client pendant tout son travail, et rien n'empêche son code de lancer un `pool.query` avant de le rendre :
 * comptée, elle pourrait attendre une place que seule sa propre fin libère. Le client d'une transaction n'est donc
 * jamais compté, et ses `client.query` ne passent pas par ici.
 *
 * 🔴 ET L'ATTENTE DANS LA FILE EST BORNÉE (`ATTENTE_MAX_MS`) : au-delà, la requête SQL part sans place. Le budget est une
 * politesse, jamais un verrou. Le cas qu'il ferme : une transaction qui tient un verrou de ligne et lance un `pool.query`,
 * pendant que les places de la même requête HTTP sont prises par des écritures qui attendent ce verrou. Sans borne, rien
 * ne se libérerait jamais ; avec elle, la requête retrouve au pire le comportement d'avant, une demi-seconde plus tard.
 * Une expiration se journalise (`budget_connexions_expire`, une fois par minute et par copie au plus) : si elles
 * deviennent courantes, le budget ne protège plus rien, et l'attente du pool (`pool_attentes`) ne le verrait pas.
 *
 * Le budget vit dans le contexte asynchrone de la requête : tout ce qu'elle lance, y compris sans l'attendre, en hérite,
 * jusqu'à une minuterie qu'elle aurait posée (elle garde alors les places de cette requête : ses lectures restent
 * limitées, rien de plus). Hors requête (worker, balayages), rien n'est compté ; le worker ne pose jamais de budget.
 */

/**
 * Ce qu'une requête SQL attend au plus son tour dans la file de sa requête HTTP. Une vague de lectures dure quelques
 * millisecondes (0,5 ms de base plus le réseau) : une attente de cet ordre ne vient que de requêtes lentes ou bloquées.
 */
export const ATTENTE_MAX_MS = 500;

/**
 * Une file de places : au plus `max` travaux en cours, les suivants attendent leur tour, dans l'ordre d'arrivée, et au
 * plus `attenteMaxMs` : passé ce délai, le travail part sans place (il ne prend ni ne rend rien).
 */
export class Places {
  private enCours = 0;
  private readonly file: Array<() => void> = [];

  constructor(readonly max: number, private readonly attenteMaxMs = ATTENTE_MAX_MS) {}

  /** Combien de travaux tiennent une place, et combien attendent : pour les tests. */
  get occupees(): number { return this.enCours; }
  get enAttente(): number { return this.file.length; }

  async avec<T>(travail: () => Promise<T>): Promise<T> {
    let place = true;
    if (this.enCours < this.max) this.enCours += 1;
    // La place est passée de la main à la main par celui qui la rend : `enCours` ne bouge pas pendant le relais.
    else place = await this.attendre();
    try {
      return await travail();
    } finally {
      if (place) this.rendre();
    }
  }

  /** `true` quand une place a été passée, `false` quand le délai a expiré (retiré de la file, sans place). */
  private attendre(): Promise<boolean> {
    return new Promise<boolean>((fin) => {
      const tour = (): void => { clearTimeout(minuterie); fin(true); };
      const minuterie = setTimeout(() => {
        const i = this.file.indexOf(tour);
        if (i !== -1) this.file.splice(i, 1);
        signalerExpiration(this.max, this.attenteMaxMs);
        fin(false);
      }, this.attenteMaxMs);
      this.file.push(tour);
    });
  }

  private rendre(): void {
    const suivant = this.file.shift();
    if (suivant) suivant();
    else this.enCours -= 1;
  }
}

let derniereExpiration = Number.NEGATIVE_INFINITY;

/** Une ligne de journal par minute au plus : une rafale d'expirations ne doit pas inonder les journaux. */
function signalerExpiration(max: number, attenteMaxMs: number): void {
  const t = Date.now();
  if (t - derniereExpiration < 60_000) return;
  derniereExpiration = t;
  journaliser('warn', 'budget_connexions_expire', { max, attenteMaxMs });
}

const budget = new AsyncLocalStorage<Places>();

/** Exécute `f` sous un budget : le crochet de requête, et les tests. */
export function avecBudget<T>(places: Places, f: () => T): T {
  return budget.run(places, f);
}

/** Marque d'un pool déjà limité : le test de câblage la lit sur le vrai pool, et une double pose est évitée. */
export const LIMITE_PAR_REQUETE = Symbol.for('mba.pool.limiteParRequete');

/** Le sous-ensemble de `pg.Pool` que la limite enveloppe, testable sans base. */
export interface PoolAQuery {
  query: (...args: never[]) => unknown;
}

/**
 * Seule la forme à promesse est comptée. La forme à rappel (`query(texte, valeurs, cb)`) et un objet soumis
 * (`query(new Cursor(...))`, qui rend l'objet et non une promesse) passent tels quels : les envelopper changerait ce
 * qu'ils rendent. Aucun appelant de ce dépôt ne les emploie sur le pool applicatif aujourd'hui.
 */
function formePromesse(args: readonly unknown[]): boolean {
  if (typeof args[args.length - 1] === 'function') return false;
  const premier = args[0];
  return !(typeof premier === 'object' && premier !== null && typeof (premier as { submit?: unknown }).submit === 'function');
}

/**
 * Enveloppe `query` sur l'instance, au point unique de création du pool (`src/db/pool.ts`) : tous les stores en héritent.
 * Sans budget dans le contexte, l'appel part tel quel.
 */
export function limiterParRequete(pool: PoolAQuery): void {
  const marque = pool as PoolAQuery & { [LIMITE_PAR_REQUETE]?: true };
  if (marque[LIMITE_PAR_REQUETE]) return;
  const brut = (pool.query as (...args: unknown[]) => unknown).bind(pool);
  (pool as { query: (...args: unknown[]) => unknown }).query = (...args: unknown[]): unknown => {
    const places = budget.getStore();
    if (!places || !formePromesse(args)) return brut(...args);
    return places.avec(async () => brut(...args));
  };
  marque[LIMITE_PAR_REQUETE] = true;
}

/**
 * Le crochet `onRequest` : un budget neuf par requête. `max` à 0 n'en pose aucun, le levier d'urgence. `run(..., done)`
 * est la forme que Fastify documente pour `AsyncLocalStorage` (la même que `poserContexteRequete`).
 */
export function poserBudgetDeConnexions(app: FastifyInstance, max: number): void {
  if (max <= 0) return;
  app.addHook('onRequest', (_req, _reply, done) => {
    budget.run(new Places(max), done);
  });
}
