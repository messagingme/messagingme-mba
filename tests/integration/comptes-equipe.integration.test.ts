import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAuthTokenStore } from '../../src/auth/token-store.pg';
import { alignerEquipeDuCompte } from '../../src/comptes/equipe.pg';
import { enTransaction } from '../../src/db/transaction';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { EspaceAjouteError, PgUserStore } from '../../src/user/store.pg';
import { PgMfaStore } from '../../src/auth/mfa-store.pg';

const url = process.env.DATABASE_URL ?? '';
const JOUR = 24 * 60 * 60 * 1000;

/**
 * L'ÉQUIPE D'UN COMPTE DANS SES ESPACES AJOUTÉS, sur une vraie base (spec `2026-12-29-plusieurs-numeros-design.md`, lot 1) :
 * chaque membre du principal y a son accès, qui suit l'équipe dans la même transaction et n'occupe aucune place.
 *
 * ⚠️ Ne PAS le lancer contre une vraie base : la CI monte un Postgres jetable pour ça (job `integration`).
 */
describe.skipIf(!url)('les comptes : l’équipe du principal dans ses espaces ajoutés', () => {
  let pool: Pool;
  let users: PgUserStore;
  let jetons: PgAuthTokenStore;
  const suffixe = randomBytes(4).toString('hex');
  const espaces: string[] = [];
  let n = 0;
  const adresse = (nom: string): string => `${nom}.${++n}.${suffixe}@comptes.invalid`;

  /** Un espace principal et son premier administrateur. */
  async function principal(): Promise<{ tenantId: string; userId: string; chef: string }> {
    const chef = adresse('chef');
    const r = await users.createTenantWithAdmin('itest-comptes-equipe', { email: chef, name: 'Prénom', passwordHash: 'scrypt$aa$bb' });
    espaces.push(r.tenantId);
    return { ...r, chef };
  }
  /** Un espace ajouté au compte, équipe alignée comme à sa création. */
  async function ajouter(principalId: string): Promise<string> {
    const id = (await pool.query<{ id: string }>(
      `insert into tenants (name, compte_id, compte_ajoute_le) values ('itest-comptes-ajoute', $1, now()) returning id`, [principalId],
    )).rows[0]!.id;
    espaces.push(id);
    await enTransaction(pool, (c) => alignerEquipeDuCompte(c, principalId));
    return id;
  }
  /**
   * Un membre invité dans un espace, puis son invitation acceptée. `dejaConnue` : son adresse a déjà un mot de passe (elle
   * a rejoint un autre espace), aucun n'est reposé ; sinon l'acceptation serait refusée et le compte resterait une invitation.
   */
  async function rejoindre(tenantId: string, email: string, role = 'agent', dejaConnue = false): Promise<string> {
    const u = await users.createPending(tenantId, email, role);
    const r = await users.accepterInvitation(await jetons.create('invite', u.id, JOUR), dejaConnue ? null : 'scrypt$cc$dd');
    expect(r.statut, `l’invitation de ${email}`).toBe('acceptee');
    return u.id;
  }
  const chez = async (tenantId: string) => (await pool.query<{ email: string; role: string; desactive: boolean; tenu: boolean; identity_id: string | null }>(
    `select email, role, disabled_at is not null as desactive, membre_du_compte as tenu, identity_id from users where tenant_id = $1 order by email`, [tenantId],
  )).rows;
  const accesDe = async (tenantId: string, email: string) => (await chez(tenantId)).filter((u) => u.email === email);

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    users = new PgUserStore(pool);
    jetons = new PgAuthTokenStore(pool);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.query(`delete from identities where email like $1`, [`%.${suffixe}@comptes.invalid`]);
    await pool.end();
  });

  it('à l’ajout d’un espace, chaque membre du principal y a son accès : même personne, même rôle, tenu par le compte', async () => {
    const p = await principal();
    const agent = adresse('agent');
    await rejoindre(p.tenantId, agent, 'agent');
    // Une invitation en attente n'ouvre aucun accès.
    await users.createPending(p.tenantId, adresse('invite'), 'agent');
    const a = await ajouter(p.tenantId);
    const la = await chez(a);
    expect(la.map(({ email, role, desactive, tenu }) => ({ email, role, desactive, tenu }))).toEqual([
      { email: agent, role: 'agent', desactive: false, tenu: true },
      { email: p.chef, role: 'admin', desactive: false, tenu: true },
    ]);
    const origine = await chez(p.tenantId);
    for (const u of la) {
      expect(u.identity_id).not.toBeNull();
      expect(u.identity_id).toBe(origine.find((o) => o.email === u.email)!.identity_id);
    }
  });

  it('un membre qui rejoint le principal entre dans chaque espace ajouté, dès son invitation acceptée', async () => {
    const p = await principal();
    const [a, b] = [await ajouter(p.tenantId), await ajouter(p.tenantId)];
    const nouveau = adresse('nouveau');
    await rejoindre(p.tenantId, nouveau, 'agent');
    for (const e of [a, b]) expect(await accesDe(e, nouveau)).toEqual([expect.objectContaining({ role: 'agent', desactive: false, tenu: true })]);
  });

  it('désactivé dans le principal, son accès l’est aussi ; réactivé, il revient ; retiré, il reste désactivé et n’est jamais supprimé', async () => {
    const p = await principal();
    const a = await ajouter(p.tenantId);
    const agent = adresse('agent');
    const id = await rejoindre(p.tenantId, agent, 'agent');
    await users.setDisabled(p.tenantId, id, true);
    expect(await accesDe(a, agent)).toEqual([expect.objectContaining({ desactive: true, tenu: true })]);
    await users.setDisabled(p.tenantId, id, false);
    expect(await accesDe(a, agent)).toEqual([expect.objectContaining({ desactive: false, tenu: true })]);
    await users.deleteUser(p.tenantId, id);
    expect(await accesDe(p.tenantId, agent)).toEqual([]);
    expect(await accesDe(a, agent)).toEqual([expect.objectContaining({ desactive: true, tenu: true })]);
  });

  it('son rôle change dans le principal : il change dans chaque espace ajouté', async () => {
    const p = await principal();
    const a = await ajouter(p.tenantId);
    const agent = adresse('agent');
    const id = await rejoindre(p.tenantId, agent, 'agent');
    expect(await accesDe(a, agent)).toEqual([expect.objectContaining({ role: 'agent' })]);
    expect(await users.setRole(p.tenantId, id, 'admin')).toBe('ok');
    expect(await accesDe(a, agent)).toEqual([expect.objectContaining({ role: 'admin', tenu: true })]);
  });

  it('🔴 un compte que la personne avait déjà dans l’espace reste le sien : ni tenu par le compte, ni changé, ni désactivé', async () => {
    const p = await principal();
    const agent = adresse('agent');
    const id = await rejoindre(p.tenantId, agent, 'agent');
    // L'espace vit d'abord seul, avec le compte de cette personne, puis il entre dans le compte (le geste de l'exploitation).
    const seul = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-comptes-rattache') returning id`)).rows[0]!.id;
    espaces.push(seul);
    await rejoindre(seul, agent, 'admin', true);
    await pool.query('update tenants set compte_id = $1, compte_ajoute_le = now() where id = $2', [p.tenantId, seul]);
    await enTransaction(pool, (c) => alignerEquipeDuCompte(c, p.tenantId));
    const sien = [expect.objectContaining({ role: 'admin', desactive: false, tenu: false })];
    expect(await accesDe(seul, agent)).toEqual(sien);
    // Le chef, lui, n'y avait rien : son accès est tenu par le compte.
    expect(await accesDe(seul, p.chef)).toEqual([expect.objectContaining({ role: 'admin', tenu: true })]);
    await users.setDisabled(p.tenantId, id, true);
    expect(await accesDe(seul, agent)).toEqual(sien);
  });

  it('rejoué, l’alignement ne change rien', async () => {
    const p = await principal();
    await rejoindre(p.tenantId, adresse('agent'), 'agent');
    const a = await ajouter(p.tenantId);
    const avant = await chez(a);
    expect(avant).toHaveLength(2);
    await enTransaction(pool, (c) => alignerEquipeDuCompte(c, p.tenantId));
    expect(await chez(a)).toEqual(avant);
  });

  it('🔴 l’accès tenu par le compte ne prend aucune place dans l’espace ajouté', async () => {
    const p = await principal();
    await rejoindre(p.tenantId, adresse('agent'), 'agent');
    const a = await ajouter(p.tenantId);
    const offres = new PgOffresStore(pool);
    // Deux accès dans l'espace ajouté, tous deux tenus par le compte.
    expect((await chez(a)).map((u) => u.tenu)).toEqual([true, true]);
    // L'usage est celui du COMPTE (lot 2), d'où qu'on le lise : deux personnes. Les deux accès tenus n'en ajoutent aucune.
    expect((await offres.usage(a)).membres).toBe(2);
    expect((await offres.usage(p.tenantId)).membres).toBe(2);
  });

  it('🔴 un numéro ajouté ne touche à aucun accès tenu par le compte, et n’invite personne : tout se fait depuis le premier numéro', async () => {
    const p = await principal();
    const a = await ajouter(p.tenantId);
    const tenu = (await pool.query<{ id: string }>('select id from users where tenant_id = $1 and membre_du_compte', [a])).rows[0]!.id;
    expect(await users.setName(a, tenu, 'Autre')).toBe('acces_du_compte');
    expect(await users.setRole(a, tenu, 'agent')).toBe('acces_du_compte');
    expect(await users.setDisabled(a, tenu, true)).toBe('acces_du_compte');
    expect(await users.setDisabled(a, tenu, false)).toBe('acces_du_compte');
    expect(await users.deleteUser(a, tenu)).toBe('acces_du_compte');
    expect(await jetons.remplacerInvitation(a, tenu, JOUR)).toEqual({ refus: 'acces_du_compte' });
    const mfa = new PgMfaStore(pool, randomBytes(32).toString('hex'));
    expect(await mfa.reinitialiserDansEspace(a, tenu, [])).toBe('acces_du_compte');
    // La liste de l'espace ajouté le marque, pour l'écran et pour l'IA.
    expect((await users.list(a)).map((u) => u.duCompte)).toEqual([true]);
    expect((await users.list(p.tenantId)).map((u) => u.duCompte)).toEqual([false]);
    // Inviter depuis l'espace ajouté : refusé, rien n'est écrit. Depuis le principal : permis, et l'invité y naît.
    await expect(users.createPending(a, adresse('invite'), 'agent')).rejects.toBeInstanceOf(EspaceAjouteError);
    expect(await chez(a)).toHaveLength(1);
    // 🔴 Le second facteur du chef se réinitialise depuis le PRINCIPAL : ses accès tenus dans les numéros ajoutés ne sont
    // pas « d'autres espaces » (sinon le premier numéro ajouté enverrait toute l'équipe au support pour un téléphone perdu).
    expect(await mfa.reinitialiserDansEspace(p.tenantId, p.userId, [])).toBe('ok');
  });
});
