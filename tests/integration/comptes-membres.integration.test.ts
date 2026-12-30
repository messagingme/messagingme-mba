import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { creerGelMembres, limiteDepassee, verifierPlaceMembre } from '../../src/offres/membres';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { LimiteOffreError } from '../../src/offres/refus';
import { PgUserStore } from '../../src/user/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LES PERSONNES D'UN COMPTE, sur une vraie base (spec `2026-12-29-plusieurs-numeros-design.md`, lot 2) : la limite
 * d'utilisateurs et d'administrateurs compte les PERSONNES du compte, chacune une fois, celles du principal d'abord, puis
 * celles des numéros ajoutés dans l'ordre de leur ajout. Une personne au-delà de la formule est gelée dans tous ses numéros.
 */
describe.skipIf(!url)('les comptes : les personnes se comptent au compte', () => {
  let pool: Pool;
  let users: PgUserStore;
  const suffixe = randomBytes(4).toString('hex');
  const espaces: string[] = [];
  let n = 0;

  const espace = async (): Promise<string> => {
    const id = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-comptes-membres') returning id`)).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  const rattacher = (principal: string, ajoute: string, rang: number) =>
    pool.query('update tenants set compte_id = $1, compte_ajoute_le = $2::timestamptz where id = $3', [principal, `2026-0${rang}-01T10:00:00Z`, ajoute]);
  const adresse = (nom: string): string => `${nom}.${++n}.${suffixe}@comptes.invalid`;
  /** Un accès, créé le `jour` de janvier ; `tenu` : celui que le compte tient dans un numéro ajouté. */
  const acces = async (tenantId: string, email: string, role: 'admin' | 'agent', jour: number, tenu = false): Promise<string> =>
    (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, code, role, created_at, membre_du_compte)
       values ($1, $2, 'usr_' || md5(random()::text), $3, $4::timestamptz, $5) returning id`,
      [tenantId, email, role, `2026-01-${String(jour).padStart(2, '0')}T10:00:00Z`, tenu],
    )).rows[0]!.id;
  const solo = (principal: string) => pool.query(
    `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule) values ($1, $2, 'mois', true, 'actif', 'solo')`,
    [`sub_membres${principal.split('-').join('')}`, principal],
  );
  /**
   * Le compte des cas, en Solo (deux numéros servis) : le numéro ajouté B a un administrateur à lui, PLUS ANCIEN que ceux du
   * principal P. En Free, B serait gelé, et ses personnes ne compteraient pas pour P (dernier cas du fichier).
   */
  const compte = async () => {
    const [B, P] = [await espace(), await espace()];
    const bob = await acces(B, adresse('bob'), 'admin', 1);
    const [mailChef, mailAgent] = [adresse('chef'), adresse('agent')];
    const chef = await acces(P, mailChef, 'admin', 5);
    const agent = await acces(P, mailAgent, 'agent', 6);
    await rattacher(P, B, 1);
    await solo(P);
    // Les accès que le compte tient dans B pour l'équipe du principal (ce qu'écrit `alignerEquipeDuCompte`).
    const chefDansB = await acces(B, mailChef, 'admin', 7, true);
    const agentDansB = await acces(B, mailAgent, 'agent', 7, true);
    return { P, B, bob, chef, agent, chefDansB, agentDansB };
  };
  const SOLO = { utilisateurs: 1, admins: 1 };

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    users = new PgUserStore(pool);
  });
  afterAll(async () => {
    await pool.query('delete from abonnements_offre where tenant_id = any($1::uuid[])', [espaces]);
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('un espace seul garde le rang et la place d’aujourd’hui', async () => {
    const S = await espace();
    const [premier, agent, second] = [await acces(S, adresse('a'), 'admin', 1), await acces(S, adresse('b'), 'agent', 2), await acces(S, adresse('c'), 'admin', 3)];
    expect(await users.rangMembre(S, premier)).toEqual({ estAdmin: true, adminsAvant: 0, autresAvant: 0, admins: 2 });
    expect(await users.rangMembre(S, agent)).toEqual({ estAdmin: false, adminsAvant: 1, autresAvant: 0, admins: 2 });
    expect(await users.rangMembre(S, second)).toEqual({ estAdmin: true, adminsAvant: 1, autresAvant: 1, admins: 2 });
    expect(await users.rangMembre(S, '00000000-0000-4000-8000-000000000000')).toBeNull();
    await expect(verifierPlaceMembre(pool, S, { utilisateurs: 3, admins: null }, 'agent', null)).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(verifierPlaceMembre(pool, S, { utilisateurs: 4, admins: 2 }, 'agent', null)).resolves.toBeUndefined();
    await expect(verifierPlaceMembre(pool, S, { utilisateurs: 4, admins: 2 }, 'admin', null)).rejects.toBeInstanceOf(LimiteOffreError);
    // Celui qu'on modifie ne se compte pas lui-même.
    await expect(verifierPlaceMembre(pool, S, { utilisateurs: 3, admins: null }, 'agent', agent)).resolves.toBeUndefined();
  });

  it('🔴 dans un compte, les personnes du principal passent d’abord, même si l’accès d’un numéro ajouté est plus ancien', async () => {
    const c = await compte();
    const chef = await users.rangMembre(c.P, c.chef);
    const bob = await users.rangMembre(c.B, c.bob);
    const agent = await users.rangMembre(c.P, c.agent);
    expect(chef).toEqual({ estAdmin: true, adminsAvant: 0, autresAvant: 0, admins: 2 });
    expect(bob).toEqual({ estAdmin: true, adminsAvant: 1, autresAvant: 1, admins: 2 });
    expect(agent).toEqual({ estAdmin: false, adminsAvant: 1, autresAvant: 0, admins: 2 });
    // En Solo (une personne, un administrateur) : le chef du principal tient, les deux autres sont au-delà.
    expect(limiteDepassee(chef!, SOLO)).toBeNull();
    expect(limiteDepassee(bob!, SOLO)).toBe('admins');
    expect(limiteDepassee(agent!, SOLO)).toBe('utilisateurs');
    // L'accès tenu par le compte a le rang de SA personne : gelée, elle l'est dans tous ses numéros ; gardée, partout aussi.
    expect(await users.rangMembre(c.B, c.chefDansB)).toEqual(chef);
    expect(await users.rangMembre(c.B, c.agentDansB)).toEqual(agent);
  });

  it('🔴 la même personne dans deux numéros occupe UNE place', async () => {
    const c = await compte();
    const mail = adresse('double');
    const dansP = await acces(c.P, mail, 'agent', 8);
    const dansB = await acces(c.B, mail.toUpperCase(), 'agent', 2);
    // Quatre personnes : le chef, l'agent, bob, et la double. Les deux accès tenus par le compte ne comptent pas.
    await expect(verifierPlaceMembre(pool, c.B, { utilisateurs: 4, admins: null }, 'agent', null)).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(verifierPlaceMembre(pool, c.P, { utilisateurs: 4, admins: null }, 'agent', null)).rejects.toBeInstanceOf(LimiteOffreError);
    await expect(verifierPlaceMembre(pool, c.B, { utilisateurs: 5, admins: null }, 'agent', null)).resolves.toBeUndefined();
    // Son rang est le même, d'où qu'on le demande : celui de son accès dans le principal.
    expect(await users.rangMembre(c.B, dansB)).toEqual(await users.rangMembre(c.P, dansP));
  });

  it('🔴 les personnes d’un numéro gelé ne prennent la place de personne, et se comptent avec les autres', async () => {
    // En Free : un seul numéro servi. G, ajouté, est gelé.
    const [P, G] = [await espace(), await espace()];
    await acces(P, adresse('chef'), 'admin', 1);
    await acces(G, adresse('gus'), 'admin', 2);
    await rattacher(P, G, 1);
    await expect(verifierPlaceMembre(pool, P, { utilisateurs: 2, admins: null }, 'agent', null)).resolves.toBeUndefined();
    await expect(verifierPlaceMembre(pool, G, { utilisateurs: 2, admins: null }, 'agent', null)).rejects.toBeInstanceOf(LimiteOffreError);
  });

  it('🔴 le gel par le vrai chemin : l’administrateur du numéro ajouté est au-delà du Solo, celui du principal tient, partout', async () => {
    const c = await compte();
    const gel = creerGelMembres({ offres: new PgOffresStore(pool), rang: (t, u) => users.rangMembre(t, u) });
    expect(await gel.horsOffre(c.P, c.chef)).toBeNull();
    expect(await gel.horsOffre(c.B, c.chefDansB)).toBeNull();
    expect(await gel.horsOffre(c.B, c.bob)).toEqual({ limite: 'admins', max: 1, offre: 'solo' });
    expect(await gel.horsOffre(c.B, c.agentDansB)).toEqual({ limite: 'utilisateurs', max: 1, offre: 'solo' });
  });
});
