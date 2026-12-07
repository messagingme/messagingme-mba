import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAuditStore } from '../../src/audit/store.pg';
import { avecContexte } from '../../src/lib/contexte-requete';

const url = process.env.DATABASE_URL ?? '';

/**
 * L'ORIGINE DES LIGNES DU JOURNAL ET LES LIGNES AU NOM D'UN COMPTE (lot J1 du plan 2026-12-07, migration 0351).
 *
 * 🔴 POURQUOI EN INTÉGRATION : ce qui doit être prouvé est dans le SQL. Une ligne « identité » va dans CHAQUE espace de
 * la personne et JAMAIS dans celui d'une invitation qu'elle n'a pas acceptée ; l'effacement à 12 mois vide l'IP et le
 * navigateur des seules lignes anciennes, sans jamais supprimer une ligne. Un faux store rendrait ce qu'on lui fait
 * rendre. Jamais joué en local (le DATABASE_URL local pointe l'ancienne base), joué par le job `integration`.
 */
describe.skipIf(!url)('journal d’audit : origine et lignes de compte (Postgres)', () => {
  let pool: Pool;
  const tenants: string[] = [];
  let identite = '';
  let uA = '';
  let uB = '';
  let uInvite = '';
  let uRevoque = '';
  const ORIGINE = { ip: '203.0.113.5', agentUtilisateur: 'Test/1.0', canal: 'console' as const };

  const lignes = async (tenant: string) => (await pool.query<{ action: string; actor_email: string; ip: string | null; agent_utilisateur: string | null; canal: string | null }>(
    `select action, actor_email, host(ip) as ip, agent_utilisateur, canal from audit_log where tenant_id = $1 order by at`, [tenant],
  )).rows;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    for (const nom of ['a', 'b', 'c', 'd']) {
      tenants.push((await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [`itest-journal-origine-${nom}`])).rows[0]!.id);
    }
    const adresse = `itest-journal-origine-${Date.now()}@example.test`;
    identite = (await pool.query<{ id: string }>(`insert into identities (email) values ($1) returning id`, [adresse])).rows[0]!.id;
    const compte = async (tenant: string, enAttente: boolean) => (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash, identity_id, invitation_en_attente)
       values ($1, $2, 'agent', 'x', $3, $4) returning id`, [tenant, adresse, identite, enAttente],
    )).rows[0]!.id;
    uA = await compte(tenants[0]!, false);
    uB = await compte(tenants[1]!, false);
    uInvite = await compte(tenants[2]!, true);
    uRevoque = await compte(tenants[3]!, false);
    await pool.query('update users set disabled_at = now() where id = $1', [uRevoque]);
  });

  afterAll(async () => {
    for (const t of tenants) await pool.query('delete from tenants where id = $1', [t]);
    if (identite) await pool.query('delete from identities where id = $1', [identite]);
    await pool.end();
  });

  it('🔴 un geste sur le mot de passe s’écrit dans chaque espace de l’identité, jamais dans celui d’une invitation en attente ni d’un compte révoqué', async () => {
    const store = new PgAuditStore(pool);
    await avecContexte(ORIGINE, () => store.recordPourCompte(uA, 'mot_de_passe.change', {}, 'identite'));
    for (const t of [tenants[0]!, tenants[1]!]) {
      expect(await lignes(t)).toEqual([
        { action: 'mot_de_passe.change', actor_email: expect.stringContaining('itest-journal-origine'), ip: '203.0.113.5', agent_utilisateur: 'Test/1.0', canal: 'console' },
      ]);
    }
    expect(await lignes(tenants[2]!)).toEqual([]);
    expect(await lignes(tenants[3]!)).toEqual([]);
    expect([uInvite, uRevoque]).not.toContain('');
  });

  it('🔴 une connexion réussie s’écrit dans le seul espace du compte, et la lecture rend son origine', async () => {
    const store = new PgAuditStore(pool);
    await avecContexte(ORIGINE, () => store.recordPourCompte(uB, 'connexion.reussie', { methode: 'mot_de_passe' }, 'compte'));
    expect((await lignes(tenants[0]!)).map((l) => l.action)).toEqual(['mot_de_passe.change']);
    const [derniere] = await store.list(tenants[1]!, { limit: 1 });
    expect(derniere).toMatchObject({ action: 'connexion.reussie', ip: '203.0.113.5', agentUtilisateur: 'Test/1.0', canal: 'console', detail: { methode: 'mot_de_passe' } });
  });

  it('🔴 à l’échéance, l’IP et le navigateur partent des seules lignes anciennes, et aucune ligne ne disparaît', async () => {
    const store = new PgAuditStore(pool);
    await pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, at, ip, agent_utilisateur, canal)
       values ($1, 'contact.created', 'contact', 'ancien', now() - interval '400 days', '198.51.100.1', 'Ancien/1.0', 'console')`,
      [tenants[0]],
    );
    const avant = (await lignes(tenants[0]!)).length;
    expect(await store.effacerOrigine(0)).toBe(0);
    expect(await store.effacerOrigine(365)).toBeGreaterThanOrEqual(1);
    const apres = await lignes(tenants[0]!);
    expect(apres).toHaveLength(avant);
    expect(apres.find((l) => l.action === 'contact.created')).toMatchObject({ ip: null, agent_utilisateur: null, canal: 'console' });
    expect(apres.find((l) => l.action === 'mot_de_passe.change')).toMatchObject({ ip: '203.0.113.5' });
    // Idempotent : une seconde passe ne retouche rien de ce tenant.
    await store.effacerOrigine(365);
    expect(await lignes(tenants[0]!)).toEqual(apres);
  });

  it('🔴 la base refuse un canal inconnu et un navigateur trop long', async () => {
    await expect(pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, canal) values ($1, 'contact.created', 'contact', 'x', 'courrier')`, [tenants[0]],
    )).rejects.toThrow(/audit_log_canal_connu/);
    await expect(pool.query(
      `insert into audit_log (tenant_id, action, target_kind, target_id, agent_utilisateur) values ($1, 'contact.created', 'contact', 'x', repeat('x', 401))`, [tenants[0]],
    )).rejects.toThrow(/audit_log_agent_utilisateur_borne/);
  });
});
