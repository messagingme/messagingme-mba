import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAgencesStore } from '../../src/agences/store.pg';
import { PgUserAuthStore } from '../../src/auth/store';
import { signSession, verifySession } from '../../src/auth/token';
import { PgMisesEnLigne } from '../../src/mise-en-ligne/store.pg';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { PgEssaisStore } from '../../src/offres/essai.pg';
import { PgSuppressionEspaceStore } from '../../src/ops/suppression-espace.pg';
import { buildServer } from '../../src/server';
import { PgUserStore } from '../../src/user/store.pg';
import { FakeQueue } from '../fake-queue';

const url = process.env.DATABASE_URL ?? '';
const SANS_IA = { mode: 'aucune' } as const;

/**
 * 0367 : LES ESPACES MARCHANDS D'UNE AGENCE, sur une vraie base. L'isolation, le plafond de Free sous deux créations
 * simultanées, la suspension, et ce que la suppression d'un marchand laisse à l'agence.
 *
 * ⚠️ Ne PAS le lancer contre une vraie base : la CI monte un Postgres jetable pour ça (job `integration`).
 */
describe.skipIf(!url)('0367 : les clients d’une agence', () => {
  let pool: Pool;
  let users: PgUserStore;
  let agences: PgAgencesStore;
  let offres: PgOffresStore;
  const suffixe = randomBytes(4).toString('hex');
  const espaces: string[] = [];
  let n = 0;

  async function direct(): Promise<{ tenantId: string; userId: string; email: string }> {
    const email = `chef.${++n}.${suffixe}@agence.invalid`;
    const r = await users.createTenantWithAdmin('itest-0367-clients', { email, name: null, passwordHash: 'scrypt$aa$bb' });
    espaces.push(r.tenantId);
    return { ...r, email };
  }
  async function agence(plafondFree = 20) {
    const e = await direct();
    const r = await agences.regler(e.tenantId, { nom: 'Agence', plafondFree, suspendue: false });
    if (typeof r === 'string') throw new Error(r);
    // De quoi payer ses clients : ce qu'elle doit avoir en crédit est dans `agence-credit.integration.test.ts`.
    await pool.query('insert into agent_credits (tenant_id, solde_micro_eur) values ($1, 1000000000)', [e.tenantId]);
    return { ...e, id: r.apres.id };
  }
  async function client(agenceId: string, formule: 'base' | 'solo' | 'pro' = 'solo', nom = 'Boutique'): Promise<string> {
    const r = await agences.creerMarchand(agenceId, nom, formule, SANS_IA);
    if (typeof r === 'string' || 'manque' in r) throw new Error(JSON.stringify(r));
    espaces.push(r.id);
    return r.id;
  }
  const offreDe = async (t: string): Promise<string> => (await offres.offreDe(t)).offre;

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    users = new PgUserStore(pool);
    agences = new PgAgencesStore(pool);
    offres = new PgOffresStore(pool);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.query('delete from identities where email like $1', [`%.${suffixe}@agence.invalid`]);
    await pool.end();
  });

  it('🔴 un client n’est reconnu que de SON agence : ni d’une autre, ni un client direct, ni l’espace de l’agence, ni un inconnu', async () => {
    const [a, b, d] = [await agence(), await agence(), await direct()];
    const [ma, mb] = [await client(a.id), await client(b.id)];
    expect((await agences.contexte(a.tenantId, ma))?.estClient).toBe(true);
    for (const id of [mb, d.tenantId, a.tenantId, b.tenantId, randomUUID(), null]) expect((await agences.contexte(a.tenantId, id))?.estClient, String(id)).toBe(false);
    // Un espace sans agence, celui d'un marchand compris, n'a pas de clients.
    for (const t of [d.tenantId, ma]) expect(await agences.contexte(t, ma)).toBeNull();
    // Ni par la clé d'API de l'agence (`X-Client-Id`), qui lit la même appartenance et l'arrêt de l'espace du client.
    expect(await agences.statutDuClient(a.tenantId, ma)).toBe('active');
    for (const id of [mb, d.tenantId, a.tenantId, b.tenantId, randomUUID()]) expect(await agences.statutDuClient(a.tenantId, id), id).toBeNull();
    for (const t of [b.tenantId, d.tenantId, ma]) expect(await agences.statutDuClient(t, ma), t).toBeNull();
    await pool.query("update tenants set status = 'locked' where id = $1", [mb]);
    expect(await agences.statutDuClient(b.tenantId, mb)).toBe('locked');
    // Et l'écriture relit l'appartenance : elle ne tient pas qu'à la route.
    for (const id of [mb, d.tenantId, a.tenantId]) expect(await agences.changerFormule(a.id, id, 'pro')).toBe('inconnu');
    expect(await offreDe(mb)).toBe('solo');
  });

  it('🔴 par Claude, une personne de l’agence n’entre que chez SES clients, avec le compte qu’elle y a, tant qu’elle l’a', async () => {
    const [a, b, d] = [await agence(), await agence(), await direct()];
    const [ma, mb] = [await client(a.id, 'solo', 'Boutique de A'), await client(b.id)];
    const chezLui = (await users.list(ma)).find((u) => u.email === a.email)!.id;
    expect(await agences.entrer(a.tenantId, ma, a.userId)).toEqual({ id: ma, nom: 'Boutique de A', userId: chezLui });
    expect((await agences.entrer(a.tenantId, ma.toUpperCase(), a.userId))?.id).toBe(ma);
    for (const id of [mb, d.tenantId, a.tenantId, b.tenantId, randomUUID()]) expect(await agences.entrer(a.tenantId, id, a.userId), id).toBeNull();
    // Une personne d'ailleurs, ou d'une autre agence, au nom de celle-ci ; un marchand au nom du sien.
    for (const u of [b.userId, d.userId, chezLui, randomUUID()]) expect(await agences.entrer(a.tenantId, ma, u), u).toBeNull();
    expect(await agences.entrer(ma, ma, chezLui)).toBeNull();
    // Son compte chez le client coupé, l'espace suspendu, elle-même retirée de l'agence : elle n'entre plus.
    const pose = async (sql: string, id: string): Promise<void> => { await pool.query(sql, [id]); };
    await pose('update users set disabled_at = now() where id = $1', chezLui);
    expect(await agences.entrer(a.tenantId, ma, a.userId)).toBeNull();
    await pose('update users set disabled_at = null where id = $1', chezLui);
    await pose(`update tenants set status = 'locked' where id = $1`, ma);
    expect(await agences.entrer(a.tenantId, ma, a.userId)).toBeNull();
    await pose(`update tenants set status = 'active' where id = $1`, ma);
    await pose('update users set disabled_at = now() where id = $1', a.userId);
    expect(await agences.entrer(a.tenantId, ma, a.userId)).toBeNull();
  });

  it('🔴 le oui que l’agence prépare chez son client s’exécute sous SON autorisation, et s’arrête quand elle est révoquée ; celle d’une autre agence ne vaut rien', async () => {
    const [a, b] = [await agence(), await agence()];
    const m = await client(a.id);
    const chezLui = (await users.list(m)).find((u) => u.email === a.email)!.id;
    const ouis = new PgMisesEnLigne(pool);
    const autorisation = async (tenant: string, user: string): Promise<string> => (await pool.query<{ id: string }>(
      `insert into oauth_autorisations (tenant_id, user_id, client_id, scopes, resource) values ($1, $2, 'https://claude.ai/itest', '{mcp:write}', 'https://api.test/mcp') returning id`, [tenant, user],
    )).rows[0]!.id;
    const essayer = async (autorisationId: string, avant: () => Promise<unknown> = async () => {}): Promise<boolean | undefined> => {
      const empreinte = randomUUID();
      const { id } = await ouis.inserer(m, { proposeePar: chezLui, autorisationId, libelle: 'itest', recapitulatif: ['itest'], actions: [{ type: 'repondeur', scenario: randomUUID(), nom: 'itest', delaiS: 86_400 }], empreinte, expireLe: new Date(Date.now() + 60_000) });
      expect(await ouis.accepter(m, id, chezLui, empreinte)).toBe('ok');
      await avant();
      return (await ouis.reclamer(m, id, randomUUID(), 60))?.accesValide;
    };
    const sienne = await autorisation(a.tenantId, a.userId);
    expect(await essayer(sienne)).toBe(true);
    expect(await essayer(await autorisation(b.tenantId, b.userId))).toBe(false);
    expect(await essayer(sienne, () => pool.query('update oauth_autorisations set revoque_le = now() where id = $1', [sienne]))).toBe(false);
  });

  it('un client ouvert a sa formule, les gens de l’agence, et sa ligne dans la liste', async () => {
    const a = await agence();
    const m = await client(a.id, 'pro', 'Zeta');
    await client(a.id, 'base', 'alpha');
    await users.createPending(m, `marchand.${++n}.${suffixe}@agence.invalid`, 'admin');
    const pn = `itest-0367-${randomUUID()}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [pn, m]);
    await pool.query(`insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ($1, $2, $1, '+33 6 00 00 00 00', 'CONNECTED')`, [pn, m]);
    expect(await offreDe(m)).toBe('pro');
    const liste = (await agences.marchands([a.id])).get(a.id)!;
    expect(liste.map((c) => [c.nom, c.formule, c.utilisateurs])).toEqual([['alpha', 'base', 0], ['Zeta', 'pro', 1]]);
    expect(liste[0]).toMatchObject({ numero: null, ia: { mode: 'aucune', donneMicroEur: 0, resteMicroEur: 0, coutDuMoisMicroEur: 0 }, creditMessagesMicroEur: 0, code: expect.stringMatching(/.+/) });
    expect(liste[1]!.numero).toEqual({ numero: '+33 6 00 00 00 00', etat: 'relie', statutMeta: 'CONNECTED' });
    expect((await users.list(m)).find((u) => u.email === a.email)).toMatchObject({ role: 'admin', agence: true });
  });

  it('🔴 le plafond de Free : la suivante est refusée, à la création comme au changement ; Solo et Pro passent', async () => {
    const a = await agence(1);
    const gratuit = await client(a.id, 'base');
    expect(await agences.creerMarchand(a.id, 'De trop', 'base', SANS_IA)).toBe('plafond_free');
    const solo = await client(a.id, 'solo');
    expect(await agences.changerFormule(a.id, solo, 'base')).toBe('plafond_free');
    expect(await offreDe(solo)).toBe('solo');
    expect(await agences.changerFormule(a.id, gratuit, 'pro')).toEqual({ avant: 'base' });
    expect(await agences.changerFormule(a.id, solo, 'base')).toEqual({ avant: 'solo' });
  });

  it('🔴 deux créations simultanées à une place du plafond : une seule passe', async () => {
    const a = await agence(20);
    for (let i = 0; i < 19; i += 1) await client(a.id, 'base');
    const r = await Promise.all([agences.creerMarchand(a.id, 'Vingtième', 'base', SANS_IA), agences.creerMarchand(a.id, 'De trop', 'base', SANS_IA)]);
    for (const x of r) if (typeof x !== 'string' && 'id' in x) espaces.push(x.id);
    expect(r.filter((x) => x === 'plafond_free')).toHaveLength(1);
    expect((await agences.marchands([a.id])).get(a.id)).toHaveLength(20);
  });

  it('🔴 la même formule redemandée ne repousse pas la date qui fait courir la conservation', async () => {
    const a = await agence();
    const m = await client(a.id);
    await pool.query(`update tenants set formule_agence_le = now() - interval '10 days' where id = $1`, [m]);
    const le = async () => (await pool.query<{ le: Date }>('select formule_agence_le as le from tenants where id = $1', [m])).rows[0]!.le.getTime();
    const avant = await le();
    expect(await agences.changerFormule(a.id, m, 'solo')).toEqual({ avant: 'solo' });
    expect(await le()).toBe(avant);
    await agences.changerFormule(a.id, m, 'pro');
    expect(await le()).toBeGreaterThan(avant);
  });

  it('🔴 suspendre passe tous ses espaces en Free et arrête les écritures ; reprendre rend à chacun sa formule', async () => {
    const [a, b] = [await agence(), await agence()];
    const [m1, m2, autre] = [await client(a.id, 'solo'), await client(a.id, 'pro'), await client(b.id, 'pro')];
    const s1 = await agences.regler(a.tenantId, { nom: 'Agence', plafondFree: 20, suspendue: true });
    for (const t of [a.tenantId, m1, m2]) expect(await offreDe(t)).toBe('base');
    expect(await offreDe(autre)).toBe('pro');
    expect(await agences.creerMarchand(a.id, 'Non', 'pro', SANS_IA)).toBe('suspendue');
    expect(await agences.changerFormule(a.id, m1, 'pro')).toBe('suspendue');
    // Un second réglage garde la date de la suspension.
    const s2 = await agences.regler(a.tenantId, { nom: 'Agence renommée', plafondFree: 5, suspendue: true });
    if (typeof s1 === 'string' || typeof s2 === 'string') throw new Error('réglage refusé');
    expect(s2.apres).toMatchObject({ nom: 'Agence renommée', plafondFree: 5, suspendueLe: s1.apres.suspendueLe });
    expect(s2.avant?.suspendueLe).toBe(s1.apres.suspendueLe);
    await agences.regler(a.tenantId, { nom: 'Agence', plafondFree: 20, suspendue: false });
    expect([await offreDe(a.tenantId), await offreDe(m1), await offreDe(m2)]).toEqual(['base', 'solo', 'pro']);
  });

  it('🔴 ouvrir une agence : jamais sur l’espace d’un marchand ; un abonnement payé encore vivant est signalé', async () => {
    const a = await agence();
    const m = await client(a.id);
    expect(await agences.regler(m, { nom: 'Sous-agence', plafondFree: 20, suspendue: false })).toBe('marchand');
    expect(await agences.regler(randomUUID(), { nom: 'x', plafondFree: 20, suspendue: false })).toBe('inconnu');
    const abonne = await direct();
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, livemode, statut, periodicite) values ($1, $2, true, 'actif', 'mois')`, [`sub_itest0367${suffixe}`, abonne.tenantId],
    );
    expect(await agences.regler(abonne.tenantId, { nom: 'Abonnée', plafondFree: 20, suspendue: false })).toMatchObject({ avant: null, abonnementVivant: true });
    const toutes = await agences.toutes();
    expect(toutes.find((g) => g.tenantId === abonne.tenantId)).toMatchObject({ abonnementVivant: true, espace: 'itest-0367-clients' });
    expect(toutes.find((g) => g.tenantId === a.tenantId)).toMatchObject({ abonnementVivant: false });
  });

  it('🔴 aucun essai ne s’ouvre dans l’espace d’un marchand', async () => {
    const m = await client((await agence()).id, 'base');
    await expect(new PgEssaisStore(pool).demarrer(m, 'pro', 14)).rejects.toThrow();
    expect((await pool.query('select essai_debut_le from tenants where id = $1', [m])).rows[0]).toEqual({ essai_debut_le: null });
    expect(await offreDe(m)).toBe('base');
  });

  it('🔴 un membre de l’agence entre dans l’espace qu’elle vient d’ouvrir, sans bouger l’échéance de sa session', async () => {
    const a = await agence();
    const m = await client(a.id);
    const secret = randomBytes(32).toString('hex');
    const app = buildServer({
      queue: new FakeQueue(),
      auth: {
        users: new PgUserAuthStore(pool), secret, comptes: users,
        getUserState: async (id) => { const s = await users.getAuthState(id); return s && { ...s, horsOffre: null }; },
      },
      me: { getById: async () => null, accueilAFaire: async () => false, marquerAccueil: async () => {} },
    });
    const jeton = await signSession({ userId: a.userId, tenantId: a.tenantId, role: 'admin' }, secret);
    const headers = { authorization: `Bearer ${jeton}` };
    const liste = await app.inject({ method: 'GET', url: `/tenants/${a.tenantId}/espaces`, headers });
    expect(liste.json<{ espaces: Array<{ tenantId: string }> }>().espaces.map((e) => e.tenantId).sort()).toEqual([a.tenantId, m].sort());
    const res = await app.inject({ method: 'POST', url: `/tenants/${a.tenantId}/changer-espace`, headers, payload: { tenantId: m } });
    expect(res.statusCode).toBe(200);
    const nouvelle = res.json<{ token: string }>().token;
    expect(await verifySession(nouvelle, secret)).toMatchObject({ tenantId: m, role: 'admin' });
    const exp = (j: string): number => JSON.parse(Buffer.from(j.split('.')[1]!, 'base64url').toString()).exp;
    expect(exp(nouvelle)).toBe(exp(jeton));
    await app.close();
  });

  it('🔴 supprimer un marchand garde l’identité des gens de l’agence ; supprimer l’agence nomme d’abord ses marchands', async () => {
    const a = await agence();
    const m = await client(a.id, 'solo', 'Boutique à supprimer');
    const magasin = new PgSuppressionEspaceStore(pool, [], { lire: async () => null } as never);
    expect((await magasin.bilan(a.tenantId))!.marchands).toEqual([{ tenantId: m, nom: 'Boutique à supprimer' }]);
    const bilan = (await magasin.bilan(m))!;
    expect(bilan.marchands).toEqual([]);
    expect(bilan.adresses).toEqual({ effacees: [], gardees: [a.email] });
    await pool.query(`update tenants set status = 'locked' where id = $1`, [m]);
    expect(await magasin.purger(m, { par: 'exploitant@exemple.test', etapes: [] })).toMatchObject({ fait: true, comptes: { identitesEffacees: 0, identitesGardees: 1 } });
    expect((await users.list(a.tenantId)).map((u) => u.email)).toEqual([a.email]);
    expect((await pool.query('select 1 from identities where email = $1', [a.email])).rowCount).toBe(1);
    expect((await magasin.bilan(a.tenantId))!.marchands).toEqual([]);
  });
});
