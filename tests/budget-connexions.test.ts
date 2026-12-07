import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import {
  Places, avecBudget, limiterParRequete, poserBudgetDeConnexions, LIMITE_PAR_REQUETE, type PoolAQuery,
} from '../src/db/budget-requete';
import { pool } from '../src/db/pool';
import { buildServer } from '../src/server';
import { config } from '../src/config';
import { FakeQueue } from './fake-queue';

/**
 * LE BUDGET DE CONNEXIONS D'UNE REQUÊTE (incidents 12 à 14) : un appel qui lance des dizaines de lectures à la fois ne
 * prend plus tout le pool de la copie. Ce qui est éprouvé : la file elle-même, l'enveloppe de `pool.query` (ce qu'elle
 * compte, ce qu'elle laisse passer), le câblage sur le VRAI pool et le VRAI serveur, et la borne d'attente qui empêche
 * une requête de se bloquer elle-même.
 */

/** Un faux pool dont chaque requête attend qu'on la libère : on lit combien sont en vol à la fois. */
function faussePool() {
  let enVol = 0;
  let max = 0;
  const enAttente: Array<() => void> = [];
  const p = {
    query: (..._args: unknown[]): Promise<{ rows: unknown[] }> => {
      enVol += 1;
      max = Math.max(max, enVol);
      return new Promise((fin) => { enAttente.push(() => { enVol -= 1; fin({ rows: [] }); }); });
    },
  };
  return {
    pool: p,
    get max() { return max; },
    get enVol() { return enVol; },
    /** Libère toutes les requêtes en vol, puis laisse les suivantes partir ; jusqu'à ce que plus rien n'attende. */
    async toutLiberer(): Promise<void> {
      for (let tour = 0; tour < 100; tour += 1) {
        await new Promise((r) => setImmediate(r));
        const lot = enAttente.splice(0);
        if (lot.length === 0 && enVol === 0) return;
        for (const f of lot) f();
      }
    },
  };
}

describe('la file de places', () => {
  it('🔴 au plus `max` travaux à la fois, les suivants dans l’ordre d’arrivée', async () => {
    const places = new Places(2);
    const ordre: number[] = [];
    const liberations: Array<() => void> = [];
    const travaux = [0, 1, 2, 3].map((i) => places.avec(() => new Promise<void>((fin) => {
      ordre.push(i);
      liberations.push(fin);
    })));
    await new Promise((r) => setImmediate(r));
    expect(ordre).toEqual([0, 1]);
    expect(places.occupees).toBe(2);
    expect(places.enAttente).toBe(2);
    liberations[0]!();
    await new Promise((r) => setImmediate(r));
    expect(ordre).toEqual([0, 1, 2]);
    liberations[1]!(); liberations[2]!();
    await new Promise((r) => setImmediate(r));
    liberations[3]!();
    await Promise.all(travaux);
    expect(places.occupees).toBe(0);
    expect(places.enAttente).toBe(0);
  });

  it('🔴 un travail en échec rend sa place', async () => {
    const places = new Places(1);
    await expect(places.avec(async () => { throw new Error('panne'); })).rejects.toThrow('panne');
    await expect(places.avec(async () => 'suivant')).resolves.toBe('suivant');
    expect(places.occupees).toBe(0);
  });

  it('🔴 passé le délai, le travail part SANS place, et ne fausse pas le compte en finissant', async () => {
    const places = new Places(1, 20);
    let libererPremier!: () => void;
    const premier = places.avec(() => new Promise<void>((fin) => { libererPremier = fin; }));
    // Le second attend sa place ; le délai expire : il part quand même, sans la prendre.
    await expect(places.avec(async () => 'parti')).resolves.toBe('parti');
    expect(places.enAttente).toBe(0);
    expect(places.occupees).toBe(1);
    libererPremier();
    await premier;
    expect(places.occupees).toBe(0);
  });
});

describe('la file après une expiration', () => {
  it('🔴 une attente expirée ne vole aucune place : le suivant reçoit celle qui se libère, et le compte revient à zéro', async () => {
    const places = new Places(1, 20);
    let libererPremier!: () => void;
    const premier = places.avec(() => new Promise<void>((fin) => { libererPremier = fin; }));
    await places.avec(async () => 'parti sans place');
    let troisiemeParti = false;
    const troisieme = places.avec(async () => { troisiemeParti = true; });
    await new Promise((r) => setTimeout(r, 5));
    expect(troisiemeParti).toBe(false);
    libererPremier();
    await premier;
    await troisieme;
    expect(troisiemeParti).toBe(true);
    expect(places.occupees).toBe(0);
    expect(places.enAttente).toBe(0);
  });
});

describe('l’enveloppe de `pool.query`', () => {
  it('🔴 sous un budget : douze lectures lancées ensemble, jamais plus de quatre en vol, toutes servies', async () => {
    const f = faussePool();
    limiterParRequete(f.pool as unknown as PoolAQuery);
    const lectures = avecBudget(new Places(4), () => Array.from({ length: 12 }, (_, i) => f.pool.query(`select ${i}`)));
    await f.toutLiberer();
    expect(await Promise.all(lectures)).toHaveLength(12);
    expect(f.max).toBe(4);
  });

  it('hors requête (worker, balayage) : rien n’est compté', async () => {
    const f = faussePool();
    limiterParRequete(f.pool as unknown as PoolAQuery);
    const lectures = Array.from({ length: 12 }, () => f.pool.query('select 1'));
    await f.toutLiberer();
    await Promise.all(lectures);
    expect(f.max).toBe(12);
  });

  it('la forme à rappel et un objet soumis passent tels quels, rendus inchangés', async () => {
    const vus: unknown[][] = [];
    const brut = { query: (...args: unknown[]) => { vus.push(args); return 'rendu-tel-quel'; } };
    limiterParRequete(brut as unknown as PoolAQuery);
    const rappel = (): void => {};
    const soumis = { submit: () => {} };
    avecBudget(new Places(1), () => {
      expect(brut.query('select 1', [], rappel)).toBe('rendu-tel-quel');
      expect(brut.query(soumis)).toBe('rendu-tel-quel');
    });
    expect(vus).toEqual([['select 1', [], rappel], [soumis]]);
  });

  it('🔴 une requête en échec rend sa place : les suivantes de la même requête HTTP passent', async () => {
    let n = 0;
    const p = { query: async () => { n += 1; if (n === 1) throw new Error('refus'); return { rows: [n] }; } };
    limiterParRequete(p as unknown as PoolAQuery);
    await avecBudget(new Places(1), async () => {
      await expect(p.query()).rejects.toThrow('refus');
      await expect(p.query()).resolves.toEqual({ rows: [2] });
    });
  });

  it('posée deux fois, elle ne compte pas deux fois', async () => {
    const f = faussePool();
    limiterParRequete(f.pool as unknown as PoolAQuery);
    limiterParRequete(f.pool as unknown as PoolAQuery);
    const lectures = avecBudget(new Places(2), () => Array.from({ length: 4 }, () => f.pool.query('select 1')));
    await f.toutLiberer();
    await Promise.all(lectures);
    expect(f.max).toBe(2);
  });

  it('🔴 une requête HTTP ne se bloque jamais elle-même : l’attente bornée laisse passer la requête dont dépendent les autres', async () => {
    // Le cas d'une transaction qui tient un verrou de ligne et lance un `pool.query` avant de le rendre, pendant que
    // les places sont prises par des écritures qui attendent ce verrou : ici, deux requêtes qui attendent la troisième.
    let leverVerrou!: () => void;
    const verrou = new Promise<void>((r) => { leverVerrou = r; });
    const p = {
      query: async (texte: string) => {
        if (texte === 'attend-le-verrou') await verrou;
        if (texte === 'leve-le-verrou') leverVerrou();
        return { rows: [] };
      },
    };
    limiterParRequete(p as unknown as PoolAQuery);
    const fini = avecBudget(new Places(2, 30), () => Promise.all([
      p.query('attend-le-verrou'), p.query('attend-le-verrou'), p.query('leve-le-verrou'),
    ]));
    const delai = new Promise<'bloque'>((r) => setTimeout(() => r('bloque'), 1_000));
    expect(await Promise.race([fini.then(() => 'fini' as const), delai])).toBe('fini');
  });
});

describe('🔴 le câblage, sur le VRAI pool et le VRAI serveur', () => {
  it('le pool applicatif est limité à sa création', () => {
    expect((pool as unknown as Record<symbol, unknown>)[LIMITE_PAR_REQUETE]).toBe(true);
  });

  it('le serveur pose un budget neuf par requête : douze lectures d’une route, au plus le budget en vol', async () => {
    expect(config.DB_CONNEXIONS_PAR_REQUETE, 'à 0 le budget est désactivé, et ce test ne dirait plus rien').toBeGreaterThan(0);
    const f = faussePool();
    limiterParRequete(f.pool as unknown as PoolAQuery);
    const app = buildServer({ queue: new FakeQueue() });
    app.get('/essai-lectures', async () => {
      const lectures = Array.from({ length: 12 }, () => f.pool.query('select 1'));
      await f.toutLiberer();
      await Promise.all(lectures);
      return { ok: true };
    });
    expect((await app.inject({ method: 'GET', url: '/essai-lectures' })).statusCode).toBe(200);
    await app.close();
    expect(f.max).toBe(config.DB_CONNEXIONS_PAR_REQUETE);
  });

  it('deux requêtes simultanées ont chacune leur budget', async () => {
    const f = faussePool();
    limiterParRequete(f.pool as unknown as PoolAQuery);
    const app = Fastify();
    poserBudgetDeConnexions(app, 3);
    let pretes = 0;
    let toutesPretes!: () => void;
    const lancees = new Promise<void>((r) => { toutesPretes = r; });
    app.get('/essai', async () => {
      const lectures = Array.from({ length: 6 }, () => f.pool.query('select 1'));
      pretes += 1;
      if (pretes === 2) toutesPretes();
      await Promise.all(lectures);
      return { ok: true };
    });
    const reponses = [app.inject({ method: 'GET', url: '/essai' }), app.inject({ method: 'GET', url: '/essai' })];
    await lancees;
    await new Promise((r) => setImmediate(r));
    expect(f.enVol).toBe(6);
    await f.toutLiberer();
    expect((await Promise.all(reponses)).map((r) => r.statusCode)).toEqual([200, 200]);
    await app.close();
    expect(f.max).toBe(6);
  });

  it('à 0, aucun budget n’est posé : le levier d’urgence', async () => {
    const f = faussePool();
    limiterParRequete(f.pool as unknown as PoolAQuery);
    const app = Fastify();
    poserBudgetDeConnexions(app, 0);
    app.get('/essai', async () => {
      const lectures = Array.from({ length: 12 }, () => f.pool.query('select 1'));
      await f.toutLiberer();
      await Promise.all(lectures);
      return { ok: true };
    });
    expect((await app.inject({ method: 'GET', url: '/essai' })).statusCode).toBe(200);
    await app.close();
    expect(f.max).toBe(12);
  });
});
