import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgIncidentsStore } from '../../src/ops/incidents.pg';
import { PgBossQueue } from '../../src/queue/pgboss';

const url = process.env.DATABASE_URL ?? '';
const SCHEMA = process.env.PGBOSS_SCHEMA ?? 'pgboss';

/**
 * L'INSTANTANÉ D'UN INCIDENT (plan 2026-11-21, lot 1) : du SQL sur `pgboss.job`, `pg_stat_activity` et les tables de
 * mesures, qu'aucun test unitaire ne fait tourner. Chaque lecture doit rendre des lignes, jamais « illisible », et
 * l'incident s'ouvre puis se clôt par son signal.
 */
describe.skipIf(!url)('incidents de santé (Postgres)', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 });
    // Le schéma de pg-boss doit exister pour que la lecture des files soit jugée.
    const queue = new PgBossQueue(url, SCHEMA);
    await queue.start();
    await queue.stop();
  });

  afterAll(async () => {
    await pool.query(`delete from incidents where signal like 'itest-%'`).catch(() => {});
    await pool.end().catch(() => {});
  });

  it('🔴 chaque lecture de l’instantané tourne sur un vrai Postgres, sans aucune lecture illisible', async () => {
    const inst = await new PgIncidentsStore(pool, SCHEMA).lireInstantane();
    for (const cle of ['files', 'jobs_lents', 'prets_par_groupe', 'base', 'verrous_en_attente', 'pool', 'http_lent', 'http_erreurs', 'http_par_espace', 'taches']) {
      expect(Array.isArray(inst[cle]), `${cle} : ${JSON.stringify(inst[cle])}`).toBe(true);
    }
    // La lecture de la base voit au moins sa propre connexion voisine du pool.
    expect(inst.verrous_en_attente).toEqual([{ n: expect.any(Number) }]);
  });

  it('🔴 les 5xx de l’heure, par route : la somme des tranches, sans la sonde de vie ni /ops, ni ce qui sort de l’heure (incident 22)', async () => {
    const P = 'itest-5xx';
    const ins = (decalage: string, route: string, code: number, seaux: number[]) => pool.query(
      `insert into http_latences (fenetre, process, methode, route, code, seaux, somme_ms, max_ms)
       values (date_trunc('minute', now()) - $1::interval, $2, 'POST', $3, $4, $5, 100, 40)`,
      [decalage, P, route, code, seaux],
    );
    try {
      await ins('10 minutes', '/itest/meta', 502, [2, 1, 0]);
      await ins('20 minutes', '/itest/meta', 502, [1, 0, 0]);
      await ins('10 minutes', '/itest/ok', 200, [50, 0, 0]);
      await ins('10 minutes', '/live', 503, [9, 0, 0]);
      await ins('10 minutes', '/ops/itest', 502, [9, 0, 0]);
      await ins('2 hours', '/itest/vieux', 500, [9, 0, 0]);
      const inst = await new PgIncidentsStore(pool, SCHEMA).lireInstantane();
      const lignes = (inst.http_erreurs as Array<{ process: string; route: string; code: number; requetes: number }>)
        .filter((l) => l.process === P);
      expect(lignes).toEqual([expect.objectContaining({ route: '/itest/meta', code: 502, requetes: 4, methode: 'POST', max_ms: 40 })]);
    } finally {
      await pool.query(`delete from http_latences where process = $1`, [P]);
    }
  });

  it('🔴 les jobs prêts en retard, par groupe : l’espace tenu hors des lectures se distingue, un contact n’est jamais nommé', async () => {
    // L'incident 8 rejoué : un espace a des jobs prêts depuis cinq minutes, aucun en cours, pendant que les jobs d'un
    // autre espace partent. Et un webhook groupé par contact, en retard lui aussi, dont le numéro ne doit pas sortir.
    const A = 'a0000000-0000-4000-8000-00000000000a';
    const B = 'b0000000-0000-4000-8000-00000000000b';
    const CONTACT = '33600000001:itest-pn';
    const queue = new PgBossQueue(url, SCHEMA);
    await queue.start();
    try {
      for (let i = 0; i < 3; i++) await queue.enqueue('automation-event', { tenantId: A, itest: 'groupes' }, { groupId: A });
      for (let i = 0; i < 2; i++) await queue.enqueue('automation-event', { tenantId: B, itest: 'groupes' }, { groupId: B });
      // Un job de A déjà parti il y a quatre minutes : il donne le dernier départ de A, et ne compte pas parmi les AUTRES.
      await queue.enqueue('automation-event', { tenantId: A, itest: 'groupes', parti: true }, { groupId: A });
      await queue.enqueue('webhook', { entry: [], itest: 'groupes' }, { groupId: CONTACT });
    } finally {
      await queue.stop();
    }
    await pool.query(`update ${SCHEMA}.job set start_after = now() - interval '5 minutes' where data->>'itest' = 'groupes' and group_id in ($1, $2)`, [A, CONTACT]);
    await pool.query(
      `update ${SCHEMA}.job set state = 'completed', started_on = now() - interval '4 minutes', completed_on = now() - interval '4 minutes'
        where data->>'itest' = 'groupes' and data->>'parti' = 'true'`,
    );
    await pool.query(
      `update ${SCHEMA}.job set start_after = now() - interval '2 minutes', state = 'completed',
              started_on = now() - interval '1 minute', completed_on = now() - interval '59 seconds'
        where data->>'itest' = 'groupes' and group_id = $1`, [B],
    );
    try {
      const inst = await new PgIncidentsStore(pool, SCHEMA).lireInstantane();
      const lignes = inst.prets_par_groupe as Array<Record<string, unknown>>;
      expect(Array.isArray(lignes), JSON.stringify(inst.prets_par_groupe)).toBe(true);
      expect(lignes).toContainEqual({
        file: 'automation-event', espace: A, groupe: 'espace', prets: 3, plus_vieux_pret_s: expect.any(Number),
        en_cours_meme_groupe: 0, dernier_depart_meme_groupe_s: expect.any(Number), autres_partis_depuis: 2,
      });
      const a = lignes.find((l) => l.espace === A)!;
      expect(a.plus_vieux_pret_s).toBeGreaterThanOrEqual(299);
      expect(a.dernier_depart_meme_groupe_s).toBeGreaterThanOrEqual(239);
      // B n'attend pas : il n'a rien de prêt.
      expect(lignes.some((l) => l.espace === B)).toBe(false);
      expect(lignes).toContainEqual(expect.objectContaining({ file: 'webhook', espace: null, groupe: 'contact', prets: 1 }));
      expect(JSON.stringify(inst)).not.toContain('33600000001');
    } finally {
      await pool.query(`delete from ${SCHEMA}.job where data->>'itest' = 'groupes'`);
    }
  });

  it('un incident s’ouvre avec son instantané, et le retour au vert clôt le dernier ouvert de son signal', async () => {
    const store = new PgIncidentsStore(pool, SCHEMA);
    const premier = await store.ouvrir({ source: 'sante', signal: 'itest-entrants', etat: 'orange', texte: 't1', instantane: { a: 1 } });
    const second = await store.ouvrir({ source: 'sante', signal: 'itest-entrants', etat: 'rouge', texte: 't2', instantane: null });
    await store.clore('itest-entrants', { fin: true });
    const lignes = (await pool.query<{ id: string; clos: boolean; instantane: unknown; instantane_fin: unknown }>(
      `select id, clos_le is not null as clos, instantane, instantane_fin from incidents where signal = 'itest-entrants' order by id`,
    )).rows;
    expect(lignes.map((l) => [Number(l.id), l.clos])).toEqual([[premier, false], [second, true]]);
    expect(lignes[0]!.instantane).toEqual({ a: 1 });
    expect(lignes[1]!.instantane_fin).toEqual({ fin: true });
    // Rien d'ouvert : clore ne fait rien, sans erreur.
    await store.clore('itest-rien', null);
  });

  it('🔴 le rapport s’inscrit une seule fois, et respecte les contraintes de la 0308', async () => {
    const store = new PgIncidentsStore(pool, SCHEMA);
    const id = await store.ouvrir({ source: 'charge', signal: 'itest-rapport', etat: 'alerte', texte: 't', instantane: null });
    const r = { categorie: 'plomberie' as const, issue: 2 as const, rapport: 'vingt jobs', action: 'vider en continu', fichier: 'incidents/x.md' };
    expect(await store.rapporter(id, r)).toEqual({ signal: 'itest-rapport' });
    expect(await store.rapporter(id, r)).toBeNull();
    expect(await store.rapporter(999_999_999, r)).toBeNull();
    const ligne = (await pool.query(`select categorie, issue, action, rapport_le is not null as rendu from incidents where id = $1`, [id])).rows[0];
    expect(ligne).toEqual({ categorie: 'plomberie', issue: 2, action: 'vider en continu', rendu: true });
    // La décision : une seule fois, et seulement sur une issue 2.
    expect(await store.decider(id, 'approuve')).toBe(true);
    expect(await store.decider(id, 'refuse')).toBe(false);
    const autre = await store.ouvrir({ source: 'charge', signal: 'itest-rapport', etat: 'alerte', texte: 't', instantane: null });
    await store.rapporter(autre, { categorie: 'faux_positif', issue: 1, rapport: 'r' });
    expect(await store.decider(autre, 'approuve')).toBe(false);
  });
});
