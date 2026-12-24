import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { alignerMembres } from '../../src/agences/membres.pg';
import { PgAuthTokenStore } from '../../src/auth/token-store.pg';
import { PgMfaStore } from '../../src/auth/mfa-store.pg';
import { PgUserAuthStore } from '../../src/auth/store';
import { enTransaction } from '../../src/db/transaction';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { PgOauthStore } from '../../src/oauth/store.pg';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { LimiteOffreError } from '../../src/offres/refus';
import { PgUserStore } from '../../src/user/store.pg';

const url = process.env.DATABASE_URL ?? '';
const JOUR = 24 * 60 * 60 * 1000;

/**
 * 0367 : LES GENS DE L'AGENCE CHEZ SES MARCHANDS, sur une vraie base. Leur compte suit l'équipe de l'agence dans la même
 * transaction, n'occupe aucune place, et le marchand n'y touche pas.
 *
 * ⚠️ Ne PAS le lancer contre une vraie base : la CI monte un Postgres jetable pour ça (job `integration`).
 */
describe.skipIf(!url)('0367 : les comptes de l’agence dans ses espaces marchands', () => {
  let pool: Pool;
  let users: PgUserStore;
  let jetons: PgAuthTokenStore;
  const suffixe = randomBytes(4).toString('hex');
  const espaces: string[] = [];
  let n = 0;
  const adresse = (nom: string): string => `${nom}.${++n}.${suffixe}@agence.invalid`;

  async function espace(email: string): Promise<{ tenantId: string; userId: string }> {
    const r = await users.createTenantWithAdmin('itest-0367-membres', { email, name: 'Prénom', passwordHash: 'scrypt$aa$bb' });
    espaces.push(r.tenantId);
    return r;
  }
  /** Une agence, son espace et son premier administrateur. */
  async function agence() {
    const chef = adresse('chef');
    const e = await espace(chef);
    const id = (await pool.query<{ id: string }>(`insert into agences (tenant_id, nom) values ($1, 'Agence') returning id`, [e.tenantId])).rows[0]!.id;
    return { id, chef, ...e };
  }
  /** Un espace marchand de l'agence, sans utilisateur à lui, équipe alignée comme à sa création. */
  async function marchand(agenceId: string, formule = 'base'): Promise<string> {
    const id = (await pool.query<{ id: string }>(
      `insert into tenants (name, agence_id, formule_agence, formule_agence_le) values ('itest-0367-marchand', $1, $2, now()) returning id`, [agenceId, formule],
    )).rows[0]!.id;
    espaces.push(id);
    await enTransaction(pool, (c) => alignerMembres(c, agenceId));
    return id;
  }
  /** Un membre invité dans un espace, puis son invitation acceptée. */
  async function rejoindre(tenantId: string, email: string, role = 'agent'): Promise<string> {
    const u = await users.createPending(tenantId, email, role);
    await users.accepterInvitation(await jetons.create('invite', u.id, JOUR), 'scrypt$cc$dd');
    return u.id;
  }
  const chez = async (tenantId: string) => (await users.list(tenantId)).map((u) => ({ email: u.email, role: u.role, disabled: u.disabled, agence: u.agence }));
  const compteDe = async (tenantId: string, email: string) => (await users.list(tenantId)).find((u) => u.email === email)!;

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    users = new PgUserStore(pool);
    jetons = new PgAuthTokenStore(pool);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.query(`delete from identities where email like $1`, [`%.${suffixe}@agence.invalid`]);
    await pool.end();
  });

  it('un membre de l’agence qui accepte son invitation entre dans chaque espace marchand, administrateur ; avant, il n’ouvre rien', async () => {
    const a = await agence();
    const m1 = await marchand(a.id);
    const m2 = await marchand(a.id, 'pro');
    expect(await chez(m1)).toEqual([{ email: a.chef, role: 'admin', disabled: false, agence: true }]);
    const paul = adresse('paul');
    const invite = await users.createPending(a.tenantId, paul, 'agent');
    // Aligner pendant que l'invitation attend n'ouvre rien : la personne n'a pas accepté.
    await enTransaction(pool, (c) => alignerMembres(c, a.id));
    expect((await chez(m1)).map((u) => u.email)).toEqual([a.chef]);
    await users.accepterInvitation(await jetons.create('invite', invite.id, JOUR), 'scrypt$cc$dd');
    for (const m of [m1, m2]) expect((await compteDe(m, paul))).toMatchObject({ role: 'admin', disabled: false, agence: true, pending: false });
    // Rejouer ne crée ni ne change rien.
    const avant = await users.list(m1);
    await enTransaction(pool, (c) => alignerMembres(c, a.id));
    expect(await users.list(m1)).toEqual(avant);
    // La personne se connecte une fois, et choisit parmi ses trois espaces.
    const identite = await new PgUserAuthStore(pool).findIdentity(paul);
    expect(identite?.comptes.map((c) => c.tenantId).sort()).toEqual([a.tenantId, m1, m2].sort());
  });

  it('🔴 un membre retiré de l’agence perd sa session et l’accès de Claude chez chaque marchand, à l’appel suivant', async () => {
    const a = await agence();
    const m = await marchand(a.id, 'pro');
    for (const geste of ['desactiver', 'supprimer'] as const) {
      const email = adresse(geste);
      const uid = await rejoindre(a.tenantId, email);
      const chezLui = await compteDe(m, email);
      const oauth = new PgOauthStore(pool);
      const acces = randomBytes(32).toString('hex');
      await pool.query(
        `insert into oauth_autorisations (tenant_id, user_id, client_id, scopes, resource, acces_hash, acces_expire_le)
         values ($1, $2, 'https://claude.ai/oauth/claude-code-client-metadata', '{mcp:read}', 'https://api.exemple.invalid/mcp', $3, now() + interval '1 hour')`, [m, chezLui.id, acces],
      );
      expect((await users.getAuthState(chezLui.id))?.disabled, geste).toBe(false);
      expect((await oauth.resoudreAcces(acces))?.valide, geste).toBe(true);
      expect(geste === 'desactiver' ? await users.setDisabled(a.tenantId, uid, true) : await users.deleteUser(a.tenantId, uid), geste).toBe('ok');
      expect((await users.getAuthState(chezLui.id))?.disabled, geste).toBe(true);
      expect((await oauth.resoudreAcces(acces))?.valide, geste).toBe(false);
      if (geste === 'desactiver') {
        // Réactivé dans l'agence, il revient chez le marchand.
        expect(await users.setDisabled(a.tenantId, uid, false)).toBe('ok');
        expect((await users.getAuthState(chezLui.id))?.disabled).toBe(false);
      }
    }
  });

  it('🔴 un compte que la personne avait déjà chez le marchand reste le sien, et un client direct n’est jamais touché', async () => {
    const a = await agence();
    const m = await marchand(a.id, 'pro');
    const lea = adresse('lea');
    const sien = await rejoindre(m, lea, 'agent');
    const direct = await espace(adresse('direct'));
    await rejoindre(direct.tenantId, lea, 'agent');
    const avant = await users.list(direct.tenantId);
    const uid = await rejoindre(a.tenantId, lea);
    expect(await compteDe(m, lea)).toMatchObject({ id: sien, role: 'agent', agence: false, disabled: false });
    expect(await users.deleteUser(a.tenantId, uid)).toBe('ok');
    expect(await compteDe(m, lea)).toMatchObject({ id: sien, disabled: false });
    expect(await users.list(direct.tenantId)).toEqual(avant);
  });

  it('🔴 un marchand en Free invite son utilisateur malgré trois comptes de l’agence ; le deuxième est refusé, et l’usage affiché dit pareil', async () => {
    const a = await agence();
    await rejoindre(a.tenantId, adresse('b'));
    await rejoindre(a.tenantId, adresse('c'));
    const m = await marchand(a.id);
    expect((await chez(m)).filter((u) => u.agence)).toHaveLength(3);
    const offres = new PgOffresStore(pool);
    expect((await offres.usage(m)).membres).toBe(0);
    const limites = new PgUserStore(pool, async (t) => ({ ...(await offres.offreDe(t)).droits.limites }));
    const lui = await limites.createPending(m, adresse('marchand'), 'admin');
    expect((await offres.usage(m)).membres).toBe(1);
    await expect(limites.createPending(m, adresse('second'), 'admin')).rejects.toBeInstanceOf(LimiteOffreError);
    // Le gel : l'utilisateur du marchand est le premier de son espace, et un compte de l'agence n'a aucun rang.
    expect(await limites.rangMembre(m, lui.id)).toEqual({ estAdmin: true, adminsAvant: 0, autresAvant: 0, admins: 1 });
    expect(await limites.rangMembre(m, (await compteDe(m, a.chef)).id)).toBeNull();
  });

  it('🔴 l’équipe d’une agence en Free (0384) : autant d’invités qu’elle veut, tous administrateurs ; un espace Free, lui, garde sa limite', async () => {
    const offres = new PgOffresStore(pool);
    const store = new PgUserStore(pool, async (t) => {
      const o = await offres.offreDe(t);
      return { ...o.droits.limites, offre: o.offre, agence: o.agence?.role === 'agence' };
    });
    const a = await agence();
    for (const nom of ['un', 'deux', 'trois']) expect((await store.createPending(a.tenantId, adresse(nom), 'agent')).role).toBe('admin');
    const libre = await espace(adresse('libre'));
    await expect(store.createPending(libre.tenantId, adresse('quatre'), 'admin')).rejects.toBeInstanceOf(LimiteOffreError);
  });

  it('🔴 le marchand ne touche à aucun compte de l’agence : nom, rôle, état, suppression, lien d’invitation, second facteur', async () => {
    const a = await agence();
    const m = await marchand(a.id, 'pro');
    const cible = await compteDe(m, a.chef);
    // En Pro, le refus passe avant « les rôles se règlent en Business ».
    const pro = new PgUserStore(pool, async () => ({ utilisateurs: 3, admins: null, offre: 'pro' }));
    expect(await pro.setName(m, cible.id, 'Autre')).toBe('compte_agence');
    expect(await pro.setRole(m, cible.id, 'agent')).toBe('compte_agence');
    expect(await pro.setDisabled(m, cible.id, true)).toBe('compte_agence');
    expect(await pro.setDisabled(m, cible.id, false)).toBe('compte_agence');
    expect(await pro.deleteUser(m, cible.id)).toBe('compte_agence');
    expect(await jetons.remplacerInvitation(m, cible.id, JOUR)).toEqual({ refus: 'compte_agence' });
    expect(await new PgMfaStore(pool, randomBytes(32).toString('hex')).reinitialiserDansEspace(m, cible.id, [])).toBe('compte_agence');
    expect(await compteDe(m, a.chef)).toEqual(cible);
    // Depuis un autre espace, le compte n'existe pas : le refus ne dit rien de lui.
    expect(await pro.setName(a.tenantId, cible.id, 'Autre')).toBe('not_found');
  });

  it('🔴 dans l’agence, le second facteur d’un collègue se réinitialise malgré ses comptes chez les marchands ; un autre espace à lui l’interdit toujours', async () => {
    const a = await agence();
    await marchand(a.id);
    const collegue = adresse('collegue');
    const id = await rejoindre(a.tenantId, collegue);
    const mfa = new PgMfaStore(pool, randomBytes(32).toString('hex'));
    expect(await mfa.reinitialiserDansEspace(a.tenantId, id, [])).toBe('ok');
    await espace(collegue);
    expect(await mfa.reinitialiserDansEspace(a.tenantId, id, [])).toBe('autres_espaces');
  });

  it('🔴 le tour de rôle ne rend jamais un compte de l’agence, même déjà connecté ; à la main, il s’attribue', async () => {
    const a = await agence();
    const m = await marchand(a.id, 'pro');
    const lui = await rejoindre(m, adresse('conseiller'));
    await pool.query('update users set last_login_at = now() where tenant_id = $1', [m]);
    const inbox = new PgInboxStore(pool);
    expect(await inbox.membresAffectables(m)).toEqual([lui]);
    expect((await inbox.membresPourAffectation(m)).map((u) => u.id)).toContain((await compteDe(m, a.chef)).id);
  });

  // ⚠️ La concurrence ne se prouve que sur un vrai Postgres (CI) : le banc en mémoire n'a qu'une session.
  it('🔴 un espace créé pendant qu’un membre est retiré : le membre n’y garde aucun accès', async () => {
    const a = await agence();
    for (let i = 0; i < 5; i++) {
      const email = adresse('partant');
      const uid = await rejoindre(a.tenantId, email);
      const [m] = await Promise.all([
        enTransaction(pool, async (c) => {
          const id = (await c.query<{ id: string }>(
            `insert into tenants (name, agence_id, formule_agence, formule_agence_le) values ('itest-0367-course', $1, 'base', now()) returning id`, [a.id],
          )).rows[0]!.id;
          await alignerMembres(c, a.id);
          return id;
        }),
        users.deleteUser(a.tenantId, uid),
      ]);
      espaces.push(m);
      expect((await chez(m)).filter((u) => u.email === email && !u.disabled)).toEqual([]);
    }
  });
});
