import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { PgEssaisStore } from '../../src/offres/essai.pg';
import { PgAbonnementsOffreStore } from '../../src/offres/abonnements-offre.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE COMPTE CONTRE UNE VRAIE BASE (migration des comptes, spec `2026-12-29-plusieurs-numeros-design.md`, lot 1) : un espace
 * ajouté a l'offre de son principal, et 🔴 rien ne change pour un espace seul (`agences-offre.integration.test.ts` tient
 * déjà chaque formule d'un client direct et celle d'un client d'agence, sur la même fonction).
 */
describe.skipIf(!url)('les comptes : l’offre d’un espace ajouté est celle de son principal', () => {
  let pool: Pool;
  const espaces: string[] = [];

  const espace = async (): Promise<string> => {
    const id = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-comptes') returning id`)).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  /** Pose `ajoute` dans le compte de `principal`, sans passer par aucun magasin : ce test juge la base seule. */
  const ajouter = (principal: string, ajoute: string) =>
    pool.query('update tenants set compte_id = $1, compte_ajoute_le = now() where id = $2', [principal, ajoute]);
  const abonner = (tenantId: string, formule: string, finiLe: Date | null = null) => pool.query(
    `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, fini_le, fin_raison, statut, formule)
     values ($1, $2, 'mois', true, $3, $4, $5, $6)`,
    [`sub_comptes${tenantId.split('-').join('')}${formule}`, tenantId, finiLe, finiLe ? 'resiliation' : null, finiLe ? 'resilie' : 'actif', formule],
  );
  const essayer = (tenantId: string, formule: string, fin: string) => pool.query(
    `update tenants set essai_formule = $2, essai_debut_le = now() - interval '30 days', essai_fin_le = now() + $3::interval where id = $1`,
    [tenantId, formule, fin],
  );
  const offre = async (id: string): Promise<string> =>
    (await pool.query<{ o: string }>('select offre_de_l_espace($1::uuid) as o', [id])).rows[0]!.o;
  const compte = async (id: string): Promise<string | null> =>
    (await pool.query<{ c: string | null }>('select compte_de_l_espace($1::uuid) as c', [id])).rows[0]!.c;
  const refus = async (sql: string, p: unknown[]): Promise<string | null> => {
    try { await pool.query(sql, p); return null; } catch (e) { return (e as { constraint?: string }).constraint ?? 'autre'; }
  };

  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl() }); });
  afterAll(async () => {
    await pool.query('delete from abonnements_offre where tenant_id = any($1::uuid[])', [espaces]);
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('le compte d’un espace : lui-même s’il est seul ou principal, son principal s’il est ajouté, rien s’il est inconnu', async () => {
    const principal = await espace();
    const ajoute = await espace();
    await ajouter(principal, ajoute);
    expect(await compte(principal)).toBe(principal);
    expect(await compte(ajoute)).toBe(principal);
    expect(await compte(await espace())).not.toBeNull();
    expect(await compte('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('un espace ajouté a l’offre de son principal, dans chaque formule', async () => {
    const attendu = async (preparer: (principal: string) => Promise<unknown>, o: string) => {
      const principal = await espace();
      const ajoute = await espace();
      await ajouter(principal, ajoute);
      await preparer(principal);
      expect(await offre(ajoute)).toBe(o);
      // Le principal garde la sienne, qu'on lui ait ajouté un espace ou non.
      expect(await offre(principal)).toBe(o);
    };
    await attendu(async () => undefined, 'base');
    await attendu((p) => abonner(p, 'solo'), 'solo');
    await attendu((p) => abonner(p, 'pro'), 'pro');
    await attendu((p) => abonner(p, 'pro', new Date()), 'base');
    await attendu((p) => essayer(p, 'solo', '5 days'), 'solo');
    await attendu((p) => essayer(p, 'pro', '5 days'), 'pro');
    await attendu((p) => essayer(p, 'pro', '-1 day'), 'base');
    await attendu((p) => pool.query('update tenants set offre_business = true where id = $1', [p]), 'business');
    await attendu((p) => pool.query('update tenants set offre_entreprise = true where id = $1', [p]), 'entreprise');
  });

  it('🔴 ce qu’un espace ajouté a en propre ne compte pas : ni son abonnement, ni son essai, ni une offre posée à la main', async () => {
    const principal = await espace();
    const ajoute = await espace();
    await ajouter(principal, ajoute);
    await abonner(ajoute, 'pro');
    await essayer(ajoute, 'pro', '5 days');
    await pool.query('update tenants set offre_business = true where id = $1', [ajoute]);
    expect(await offre(ajoute)).toBe('base');
  });

  it('🔴 un seul étage, sans boucle : un espace ajouté à un espace lui-même ajouté rend l’offre PROPRE de son parent direct', async () => {
    // Donnée fautive, posée exprès : aucun magasin n'écrit deux étages, la fonction doit quand même répondre en un saut.
    const [a, b, c] = [await espace(), await espace(), await espace()];
    await abonner(a, 'pro');
    await ajouter(a, b);
    await ajouter(b, c);
    expect(await offre(b)).toBe('pro');
    expect(await offre(c)).toBe('base');
    // Et un cercle : chacun rend l'offre propre de l'autre, et la fonction rend la main.
    const [x, y] = [await espace(), await espace()];
    await abonner(x, 'pro');
    await abonner(y, 'solo');
    await ajouter(x, y);
    await ajouter(y, x);
    expect(await offre(x)).toBe('solo');
    expect(await offre(y)).toBe('pro');
  });

  it('le principal supprimé : son espace ajouté redevient un espace seul, en Free, sans erreur', async () => {
    const principal = await espace();
    const ajoute = await espace();
    await abonner(principal, 'pro');
    await ajouter(principal, ajoute);
    expect(await offre(ajoute)).toBe('pro');
    await pool.query('delete from tenants where id = $1', [principal]);
    expect(await compte(ajoute)).toBe(ajoute);
    expect(await offre(ajoute)).toBe('base');
  });

  it('PgOffresStore : l’espace ajouté d’un Pro a les limites du compte, achats compris, et dit de quel compte il est', async () => {
    const principal = await espace();
    const ajoute = await espace();
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule, sieges, packs_contacts)
       values ($1, $2, 'mois', true, 'actif', 'pro', 2, 1)`,
      [`sub_comptes${principal.split('-').join('')}achats`, principal],
    );
    await ajouter(principal, ajoute);
    const offres = new PgOffresStore(pool);
    const o = await offres.offreDe(ajoute);
    expect(o.offre).toBe('pro');
    expect(o.pro).toEqual({ sieges: 2, packsContacts: 1, periodicite: 'mois' });
    expect(o.droits.limites).toMatchObject({ utilisateurs: 5, contacts: 2000, numeros: 4 });
    expect(o.compte).toEqual({ principalId: principal, ajoute: true });
    expect((await offres.offreDe(principal)).compte).toEqual({ principalId: principal, ajoute: false });
    const seul = await espace();
    expect((await offres.offreDe(seul)).compte).toEqual({ principalId: seul, ajoute: false });
  });

  it('PgOffresStore : les réglages d’une Entreprise se lisent sur le principal, numéros compris', async () => {
    const principal = await espace();
    const ajoute = await espace();
    await pool.query('update tenants set offre_entreprise = true, entreprise_utilisateurs = 12, entreprise_numeros = 6 where id = $1', [principal]);
    // Ce que l'espace ajouté porterait en propre ne compte pas.
    await pool.query('update tenants set entreprise_utilisateurs = 99, entreprise_numeros = 99 where id = $1', [ajoute]);
    await ajouter(principal, ajoute);
    const o = await new PgOffresStore(pool).offreDe(ajoute);
    expect(o.offre).toBe('entreprise');
    expect(o.droits.limites).toMatchObject({ utilisateurs: 12, numeros: 6 });
  });

  it('les contraintes : un espace n’est pas son propre principal, un réglage de numéros est positif', async () => {
    const e = await espace();
    expect(await refus('update tenants set compte_id = id where id = $1', [e])).toBe('tenants_compte_pas_soi_chk');
    expect(await refus('update tenants set entreprise_numeros = 0 where id = $1', [e])).toBe('tenants_entreprise_numeros_chk');
    expect(await refus('update tenants set entreprise_numeros = 6 where id = $1', [e])).toBeNull();
  });

  it('l’accès tenu par le compte : une colonne des comptes, fausse par défaut et jamais vide', async () => {
    const c = (await pool.query<{ column_default: string; is_nullable: string }>(
      `select column_default, is_nullable from information_schema.columns where table_name = 'users' and column_name = 'membre_du_compte'`,
    )).rows[0];
    expect(c).toEqual({ column_default: 'false', is_nullable: 'NO' });
  });

  it('l’index du rang sert « les espaces de ce compte, dans l’ordre de leur ajout », et lui seul', async () => {
    const def = (await pool.query<{ indexdef: string }>(`select indexdef from pg_indexes where indexname = 'tenants_compte_idx'`)).rows[0]?.indexdef ?? '';
    expect(def).toContain('(compte_id, compte_ajoute_le, id)');
    expect(def).toContain('WHERE (compte_id IS NOT NULL)');
  });

  it('🔴 une fois par compte : le numéro inclus est celui du principal, l’essai ne se pose pas dans un numéro ajouté, et « a déjà eu un abonnement » se lit sur le compte', async () => {
    const principal = await espace();
    const ajoute = await espace();
    await abonner(principal, 'pro');
    await ajouter(principal, ajoute);
    const offres = new PgOffresStore(pool);
    expect((await offres.offreDe(principal)).droits.limites.numeroInclus).toBe(true);
    expect((await offres.offreDe(ajoute)).droits.limites.numeroInclus).toBe(false);
    // L'essai : rien ne se pose dans le numéro ajouté (la route et l'outil l'ont refusé avant, ce qui arriverait ici lève).
    await expect(new PgEssaisStore(pool).demarrer(ajoute, 'solo', 7)).rejects.toThrow();
    expect((await pool.query<{ essai_formule: string | null }>('select essai_formule from tenants where id = $1', [ajoute])).rows[0]!.essai_formule).toBeNull();
    // Un espace seul démarre le sien comme avant.
    const seul = await espace();
    expect((await new PgEssaisStore(pool).demarrer(seul, 'solo', 7)).pose).toBe(true);
    // « A déjà eu un abonnement » : celui d'un numéro du compte vaut pour tout le compte, même fini.
    const abonnements = new PgAbonnementsOffreStore(pool);
    expect(await abonnements.dejaDansLeCompte(principal)).toBe(true);
    expect(await abonnements.dejaDansLeCompte(ajoute)).toBe(true);
    expect(await abonnements.dejaDansLeCompte(await espace())).toBe(false);
    const [p2, a2] = [await espace(), await espace()];
    await abonner(a2, 'solo', new Date('2026-01-01T00:00:00Z'));
    await ajouter(p2, a2);
    expect(await abonnements.dejaDansLeCompte(p2)).toBe(true);
  });
});
