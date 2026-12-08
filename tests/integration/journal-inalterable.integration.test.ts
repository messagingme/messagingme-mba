import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAuditStore } from '../../src/audit/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE JOURNAL NE SE RETOUCHE PLUS, ET CELUI D'UN ESPACE SUPPRIMÉ EST ARCHIVÉ (lot J3 du plan 2026-12-07, migration 0354).
 *
 * 🔴 POURQUOI EN INTÉGRATION : la garde est un déclencheur. Un faux store ne dirait rien de ce que Postgres refuse, ni de
 * ce que la cascade de `delete from tenants` voit pendant qu'elle supprime. Joué par le job `integration` et sur le banc
 * PGlite, jamais contre la base du `.env` local.
 */
describe.skipIf(!url)('journal d’audit inaltérable et archive (Postgres)', () => {
  let pool: Pool;
  const tenants: string[] = [];

  const ligne = async (tenant: string, action: string, age = 0, origine = false): Promise<string> => (await pool.query<{ id: string }>(
    `insert into audit_log (tenant_id, action, target_kind, target_id, at, ip, agent_utilisateur, canal)
     values ($1, $2, 'contact', 'itest', now() - make_interval(days => $3), $4, $5, 'console') returning id`,
    [tenant, action, age, origine ? '203.0.113.7' : null, origine ? 'Test/1.0' : null],
  )).rows[0]!.id;

  /** Le code d'erreur de Postgres d'une requête, ou `ok`. */
  const issue = async (sql: string, params: unknown[]): Promise<string> => {
    try {
      await pool.query(sql, params);
      return 'ok';
    } catch (err) {
      return (err as { code?: string }).code ?? 'erreur';
    }
  };

  /** Vide l'archive d'un espace de ce test, sous le drapeau de purge (sans lui, le déclencheur refuse). */
  const viderArchive = async (ids: string[]): Promise<void> => {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('mba.purge_journal', 'on', true)`);
      await c.query('delete from audit_log_archive where tenant_id = any($1::uuid[])', [ids]);
      await c.query('commit');
    } finally {
      c.release();
    }
  };

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    for (const nom of ['garde', 'supprime', 'voisin', 'lecture']) {
      tenants.push((await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [`itest-journal-inalterable-${nom}`])).rows[0]!.id);
    }
  });

  afterAll(async () => {
    for (const t of tenants) await pool.query('delete from tenants where id = $1', [t]);
    await viderArchive(tenants);
    await pool.end();
  });

  it('🔴 une ligne ne se modifie pas, ne se supprime pas ; seules l’IP et le navigateur s’effacent', async () => {
    const [t] = tenants;
    const id = await ligne(t!, 'contact.created', 0, true);
    expect(await issue(`update audit_log set action = 'contact.purged' where id = $1`, [id])).toBe('42501');
    expect(await issue(`update audit_log set detail = '{"x":1}'::jsonb where id = $1`, [id])).toBe('42501');
    // Vider l'origine ET changer autre chose : refusé, la règle porte sur la ligne entière.
    expect(await issue(`update audit_log set ip = null, agent_utilisateur = null, actor_email = 'x@y.z' where id = $1`, [id])).toBe('42501');
    expect(await issue(`delete from audit_log where id = $1`, [id])).toBe('42501');
    expect(await issue(`update audit_log set ip = null, agent_utilisateur = null where id = $1`, [id])).toBe('ok');
    const r = (await pool.query<{ action: string; ip: string | null }>('select action, host(ip) as ip from audit_log where id = $1', [id])).rows[0];
    expect(r).toEqual({ action: 'contact.created', ip: null });
  });

  it('🔴 la purge de rétention passe sous son drapeau, et le drapeau ne survit pas à sa transaction', async () => {
    const [t] = tenants;
    const store = new PgAuditStore(pool);
    const vieille = await ligne(t!, 'contact.optin', 900);
    const recente = await ligne(t!, 'contact.optout', 10);
    expect(await store.purgeOlderThan(730)).toBeGreaterThanOrEqual(1);
    const restent = (await pool.query<{ id: string }>('select id from audit_log where id = any($1::uuid[])', [[vieille, recente]])).rows.map((x) => x.id);
    expect(restent).toEqual([recente]);
    // Après la purge, sur une connexion du même pool : le drapeau est tombé avec la transaction.
    expect(await issue(`delete from audit_log where id = $1`, [recente])).toBe('42501');
  });

  it('🔴 un espace supprimé : son journal part dans l’archive par la cascade, celui du voisin ne bouge pas', async () => {
    const [, supprime, voisin] = tenants;
    const a = await ligne(supprime!, 'contact.created', 0, true);
    const b = await ligne(voisin!, 'contact.created');
    expect(await issue('delete from tenants where id = $1', [supprime])).toBe('ok');
    expect((await pool.query('select 1 from audit_log where id = $1', [a])).rowCount).toBe(0);
    const archivee = (await pool.query<{ tenant_id: string; action: string; ip: string | null }>(
      'select tenant_id, action, host(ip) as ip from audit_log_archive where id = $1', [a],
    )).rows[0];
    expect(archivee).toEqual({ tenant_id: supprime, action: 'contact.created', ip: '203.0.113.7' });
    expect((await pool.query('select 1 from audit_log where id = $1', [b])).rowCount).toBe(1);
    expect((await pool.query('select 1 from audit_log_archive where id = $1', [b])).rowCount).toBe(0);
  });

  it('🔴 l’archive : rien ne s’y modifie ni ne s’en supprime hors de sa purge ; sa purge et l’effacement de l’origine passent', async () => {
    const [, supprime] = tenants;
    const store = new PgAuditStore(pool);
    // Une ligne archivée il y a plus d'un an, et une ancienne de plus de 12 mois dont l'IP doit partir.
    const vieille = (await pool.query<{ id: string }>(
      `insert into audit_log_archive (id, tenant_id, at, action, target_kind, target_id, archive_le)
       values (gen_random_uuid(), $1, now() - interval '500 days', 'contact.created', 'contact', 'itest', now() - interval '400 days') returning id`,
      [supprime],
    )).rows[0]!.id;
    const avecIp = (await pool.query<{ id: string }>(
      `insert into audit_log_archive (id, tenant_id, at, action, target_kind, target_id, ip, agent_utilisateur)
       values (gen_random_uuid(), $1, now() - interval '400 days', 'contact.optin', 'contact', 'itest', '198.51.100.9', 'Ancien/1.0') returning id`,
      [supprime],
    )).rows[0]!.id;
    expect(await issue(`update audit_log_archive set action = 'x' where id = $1`, [avecIp])).toBe('42501');
    expect(await issue(`update audit_log_archive set archive_le = now() where id = $1`, [vieille])).toBe('42501');
    expect(await issue(`delete from audit_log_archive where id = $1`, [avecIp])).toBe('42501');

    expect(await store.effacerOrigine(365)).toBeGreaterThanOrEqual(1);
    const origine = (await pool.query<{ ip: string | null; agent_utilisateur: string | null }>(
      'select host(ip) as ip, agent_utilisateur from audit_log_archive where id = $1', [avecIp],
    )).rows[0];
    expect(origine).toEqual({ ip: null, agent_utilisateur: null });

    expect(await store.purgerArchive(0)).toBe(0);
    expect(await store.purgerArchive(365)).toBeGreaterThanOrEqual(1);
    const restent = (await pool.query<{ id: string }>('select id from audit_log_archive where id = any($1::uuid[])', [[vieille, avecIp]])).rows.map((x) => x.id);
    expect(restent).toEqual([avecIp]);
  });

  it('🔴 la lecture par période et par page : bornes respectées, pages sans trou ni doublon', async () => {
    const t = tenants[3]!;
    const store = new PgAuditStore(pool);
    for (const age of [1, 2, 3, 4, 5, 40]) await ligne(t, `contact.created`, age);
    const depuis = new Date(Date.now() - 6 * 86_400_000);
    const jusqua = new Date(Date.now() - 1.5 * 86_400_000);
    // Dans la période : les lignes de 2 à 5 jours (celle d'un jour est après `jusqua`, celle de 40 avant `depuis`).
    const toutes = await store.list(t, { depuis, jusqua, limit: 1000 });
    expect(toutes).toHaveLength(4);
    const vues: string[] = [];
    let avant: { at: string; id: string } | undefined;
    for (let page = 0; page < 10; page++) {
      const lu = await store.list(t, { depuis, jusqua, limit: 3, ...(avant ? { avant } : {}) });
      vues.push(...lu.map((e) => e.id));
      if (lu.length < 3) break;
      avant = { at: lu[lu.length - 1]!.at, id: lu[lu.length - 1]!.id };
    }
    expect(vues).toEqual(toutes.map((e) => e.id));
  });

  it('🔴 des lignes à la MÊME heure (une transaction) : la page suivante les reprend toutes, même coupées au milieu', async () => {
    const t = tenants[3]!;
    const store = new PgAuditStore(pool);
    const depuis = new Date(Date.now() - 60_000);
    await pool.query(
      // Une heure AVEC des microsecondes, comme en production (le `now()` du banc n'en a pas) : c'est elle que l'écran coupe.
      `insert into audit_log (tenant_id, action, target_kind, target_id, at)
       select $1, 'contact.optin', 'contact', 'meme-heure-' || g, date_trunc('second', now()) - interval '1 second' + interval '123456 microseconds'
         from generate_series(1, 5) g`,
      [t],
    );
    const vues: string[] = [];
    let avant: { at: string; id: string } | undefined;
    for (let page = 0; page < 10; page++) {
      const lu = await store.list(t, { depuis, limit: 2, ...(avant ? { avant } : {}) });
      vues.push(...lu.map((e) => e.targetId));
      if (lu.length < 2) break;
      avant = { at: lu[lu.length - 1]!.at, id: lu[lu.length - 1]!.id };
    }
    expect([...vues].sort()).toEqual(['meme-heure-1', 'meme-heure-2', 'meme-heure-3', 'meme-heure-4', 'meme-heure-5']);
  });
});
