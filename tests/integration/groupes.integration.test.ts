import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgGroupesStore } from '../../src/inbox/groupes.pg';
import { REGLES_PAR_DEFAUT } from '../../src/inbox/assignment';

const url = process.env.DATABASE_URL ?? '';

/**
 * LES GROUPES DE L'INBOX EN BASE (migrations 0334 à 0338, plan `docs/superpowers/plans/2026-12-02-groupes-affectation.md`,
 * lot 2) : l'isolation entre espaces du magasin, et ce que les contraintes de la migration garantissent seules.
 *
 * Pourquoi en intégration : l'isolation vit dans le SQL (un membre n'entre que si le groupe ET le membre sont de
 * l'espace, dans la même requête), et la cascade `on delete set null` vers les conversations n'existe qu'en base.
 */
describe.skipIf(!url)('PgGroupesStore et la migration 0334', () => {
  let pool: Pool;
  let store: PgGroupesStore;
  let a = '';
  let b = '';
  let agentA = '';
  let managerA = '';
  let agentB = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgGroupesStore(pool);
    const espace = async (nom: string) => (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    const membre = async (t: string, email: string, role: string, name: string) => (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash, name) values ($1, $2, $3, 'x', $4) returning id`, [t, email, role, name],
    )).rows[0]!.id;
    a = await espace('itest-groupes-a');
    b = await espace('itest-groupes-b');
    agentA = await membre(a, 'itest-groupes-agent-a@example.test', 'agent', 'Alice');
    managerA = await membre(a, 'itest-groupes-manager-a@example.test', 'manager', 'Marc');
    agentB = await membre(b, 'itest-groupes-agent-b@example.test', 'agent', 'Bruno');
  });

  afterAll(async () => {
    if (a) await pool.query('delete from tenants where id = $1', [a]);
    if (b) await pool.query('delete from tenants where id = $1', [b]);
    await pool.end();
  });

  it('créer, lister, renommer : le nom ramené à ses bords, la règle par défaut `aucune`', async () => {
    const g = await store.creer(a, '  Sinistres ');
    if (g === 'nom_pris') throw new Error('nom pris');
    expect(g).toMatchObject({ nom: 'Sinistres', regle: 'aucune', conversations: 0, membres: [] });
    const renomme = await store.modifier(a, g.id, { nom: 'Sinistres auto', regle: 'hasard' });
    expect(renomme).toMatchObject({ nom: 'Sinistres auto', regle: 'hasard' });
    expect((await store.lister(a)).map((x) => x.nom)).toContain('Sinistres auto');
  });

  it('🔴 un nom pris dans l’espace, à la casse et aux blancs près : `nom_pris` ; le même nom dans un autre espace : permis', async () => {
    expect(await store.creer(a, 'Résiliations')).not.toBe('nom_pris');
    expect(await store.creer(a, '  résiliations  ')).toBe('nom_pris');
    expect(await store.creer(b, 'Résiliations')).not.toBe('nom_pris');
  });

  it('🔴 isolation : le groupe de A est invisible et intouchable depuis B', async () => {
    const g = await store.creer(a, 'Isolé');
    if (g === 'nom_pris') throw new Error('nom pris');
    expect(await store.un(b, g.id)).toBeNull();
    expect(await store.modifier(b, g.id, { regle: 'hasard' })).toBeNull();
    expect(await store.poserMembre(b, g.id, agentB)).toBe(false);
    expect(await store.supprimer(b, g.id)).toBeNull();
    expect((await store.un(a, g.id))?.regle).toBe('aucune');
  });

  it('🔴 un membre d’un AUTRE espace n’entre pas dans un groupe de A', async () => {
    const g = await store.creer(a, 'Sans intrus');
    if (g === 'nom_pris') throw new Error('nom pris');
    expect(await store.poserMembre(a, g.id, agentB)).toBe(false);
    expect((await store.un(a, g.id))?.membres).toEqual([]);
  });

  it('membres : entrée à 100, poids changé ensuite, gardé si on le repose sans poids, retrait', async () => {
    const g = await store.creer(a, 'Poids');
    if (g === 'nom_pris') throw new Error('nom pris');
    expect(await store.poserMembre(a, g.id, agentA)).toBe(true);
    expect(await store.poserMembre(a, g.id, managerA, 0)).toBe(true);
    expect((await store.un(a, g.id))?.membres).toEqual([
      { userId: agentA, nom: 'Alice', role: 'agent', poids: 100, desactive: false },
      { userId: managerA, nom: 'Marc', role: 'manager', poids: 0, desactive: false },
    ]);
    expect(await store.poserMembre(a, g.id, agentA, 40)).toBe(true);
    expect(await store.poserMembre(a, g.id, agentA)).toBe(true);
    expect((await store.un(a, g.id))?.membres.find((m) => m.userId === agentA)?.poids).toBe(40);
    expect(await store.retirerMembre(a, g.id, managerA)).toBe(true);
    expect(await store.retirerMembre(a, g.id, managerA)).toBe(false);
  });

  it('🔴 la contrainte : un poids de 101 est refusé par la base', async () => {
    const g = await store.creer(a, 'Borne');
    if (g === 'nom_pris') throw new Error('nom pris');
    await expect(store.poserMembre(a, g.id, agentA, 101)).rejects.toMatchObject({ code: '23514' });
  });

  it('🔴 supprimer un groupe rend ses conversations au pot commun, et le dit', async () => {
    const g = await store.creer(a, 'À supprimer');
    if (g === 'nom_pris') throw new Error('nom pris');
    const conv = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, assigned_group) values ($1, '33600000901', $2) returning id`, [a, g.id],
    )).rows[0]!.id;
    expect((await store.un(a, g.id))?.conversations).toBe(1);
    expect(await store.supprimer(a, g.id)).toEqual({ rendues: 1 });
    const apres = await pool.query<{ assigned_group: string | null; assigned_to: string | null }>(
      `select assigned_group, assigned_to from conversations where id = $1`, [conv],
    );
    expect(apres.rows[0]).toEqual({ assigned_group: null, assigned_to: null });
  });

  it('🔴 la contrainte d’exclusivité : jamais une personne ET un groupe sur la même conversation', async () => {
    const g = await store.creer(a, 'Exclusif');
    if (g === 'nom_pris') throw new Error('nom pris');
    await expect(pool.query(
      `insert into conversations (tenant_id, wa_id, assigned_to, assigned_group) values ($1, '33600000902', $2, $3)`, [a, agentA, g.id],
    )).rejects.toMatchObject({ code: '23514', constraint: 'conversations_cible_unique_check' });
  });

  it('un membre supprimé de l’espace sort de ses groupes', async () => {
    const g = await store.creer(a, 'Départ');
    if (g === 'nom_pris') throw new Error('nom pris');
    const parti = (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash) values ($1, 'itest-groupes-parti@example.test', 'agent', 'x') returning id`, [a],
    )).rows[0]!.id;
    expect(await store.poserMembre(a, g.id, parti)).toBe(true);
    await pool.query('delete from users where id = $1', [parti]);
    expect((await store.un(a, g.id))?.membres).toEqual([]);
  });

  it('les règles de l’espace : défauts = le comportement d’avant, valeurs inconnues refusées', async () => {
    await pool.query(`insert into tenant_settings (tenant_id) values ($1) on conflict do nothing`, [a]);
    const r = await pool.query(
      `select agents_peuvent_reaffecter, managers_hors_groupes, visibilite_agents, visibilite_agents_non_affectees,
              visibilite_managers, visibilite_managers_non_affectees from tenant_settings where tenant_id = $1`, [a],
    );
    expect(r.rows[0]).toEqual({
      agents_peuvent_reaffecter: false, managers_hors_groupes: true, visibilite_agents: 'entreprise',
      visibilite_agents_non_affectees: true, visibilite_managers: 'entreprise', visibilite_managers_non_affectees: true,
    });
    await expect(pool.query(`update tenant_settings set visibilite_agents = 'tout' where tenant_id = $1`, [a]))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('🔴 les six règles de l’espace : défauts sans ligne, écriture partielle, rien chez le voisin (lots 3 et 4)', async () => {
    const seul = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-groupes-regles') returning id`)).rows[0]!.id;
    try {
      // Sans ligne de réglages : les défauts, le comportement d'avant.
      expect(await store.reglesAffectation(seul)).toEqual(REGLES_PAR_DEFAUT);
      // Une seule règle nommée : la ligne naît, les autres gardent leur défaut.
      expect(await store.poserReglesAffectation(seul, { agentsPeuventReaffecter: true })).toEqual({ ...REGLES_PAR_DEFAUT, agentsPeuventReaffecter: true });
      const vue = { managersHorsGroupes: false, visibiliteAgents: 'siennes' as const, visibiliteAgentsNonAffectees: false, visibiliteManagers: 'groupes' as const };
      expect(await store.poserReglesAffectation(seul, vue)).toEqual({ ...REGLES_PAR_DEFAUT, agentsPeuventReaffecter: true, ...vue });
      expect(await store.reglesAffectation(seul)).toEqual({ ...REGLES_PAR_DEFAUT, agentsPeuventReaffecter: true, ...vue });
      // L'espace voisin n'a pas bougé.
      expect(await store.reglesAffectation(a)).toEqual(REGLES_PAR_DEFAUT);
      // Une valeur de visibilité refusée par la base (CHECK de 0334) : rien n'est écrit.
      await expect(store.poserReglesAffectation(seul, { visibiliteAgents: 'tout' as never })).rejects.toMatchObject({ code: '23514' });
    } finally {
      await pool.query('delete from tenants where id = $1', [seul]);
    }
  });
});
