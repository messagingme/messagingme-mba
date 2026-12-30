import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { APPELS_HEURE_D_AGENCE, DROITS } from '../../src/offres/offres';

const url = process.env.DATABASE_URL ?? '';

/**
 * 0367 CONTRE UNE VRAIE BASE : l'offre d'un espace marchand et celle de l'espace de son agence, et 🔴 aucun client direct
 * qui change d'offre parce que les agences existent.
 */
describe.skipIf(!url)('0367 : l’offre des agences et de leurs marchands', () => {
  let pool: Pool;
  const espaces: string[] = [];

  const espace = async (): Promise<string> => {
    const id = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0367') returning id`)).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  const agence = async (tenantId: string): Promise<string> =>
    (await pool.query<{ id: string }>(`insert into agences (tenant_id, nom) values ($1, 'Agence') returning id`, [tenantId])).rows[0]!.id;
  const marchand = async (agenceId: string, formule: string): Promise<string> => {
    const id = await espace();
    await pool.query(`update tenants set agence_id = $2, formule_agence = $3, formule_agence_le = now() where id = $1`, [id, agenceId, formule]);
    return id;
  };
  const suspendre = (agenceId: string, le: Date | null) => pool.query('update agences set suspendue_le = $2 where id = $1', [agenceId, le]);
  const abonner = (tenantId: string, formule: string, finiLe: Date | null = null) => pool.query(
    `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, fini_le, fin_raison, statut, formule)
     values ($1, $2, 'mois', true, $3, $4, $5, $6)`,
    [`sub_0367${tenantId.split('-').join('')}${formule}`, tenantId, finiLe, finiLe ? 'resiliation' : null, finiLe ? 'resilie' : 'actif', formule],
  );
  const essayer = (tenantId: string, formule: string, fin: string) => pool.query(
    `update tenants set essai_formule = $2, essai_debut_le = now() - interval '30 days', essai_fin_le = now() + $3::interval where id = $1`,
    [tenantId, formule, fin],
  );
  const offre = async (id: string): Promise<string> =>
    (await pool.query<{ o: string }>('select offre_de_l_espace($1::uuid) as o', [id])).rows[0]!.o;
  const refus = async (sql: string, p: unknown[]): Promise<string | null> => {
    try { await pool.query(sql, p); return null; } catch (e) { return (e as { constraint?: string }).constraint ?? 'autre'; }
  };

  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl() }); });
  afterAll(async () => {
    // L'agence et ses marchands partent dans la même instruction : la clé se contrôle à sa fin.
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 un client direct garde son offre, agences présentes ou non', async () => {
    const attendu = async (preparer: (id: string) => Promise<unknown>, o: string) => {
      const id = await espace();
      await preparer(id);
      expect(await offre(id)).toBe(o);
    };
    await marchand(await agence(await espace()), 'pro');
    await attendu(async () => undefined, 'base');
    await attendu((id) => abonner(id, 'solo'), 'solo');
    await attendu((id) => abonner(id, 'pro'), 'pro');
    await attendu((id) => abonner(id, 'pro', new Date()), 'base');
    await attendu((id) => essayer(id, 'solo', '5 days'), 'solo');
    await attendu((id) => essayer(id, 'pro', '5 days'), 'pro');
    await attendu((id) => essayer(id, 'pro', '-1 day'), 'base');
    await attendu((id) => pool.query(`update tenants set essai_formule = 'pro', essai_debut_le = now(), essai_fin_le = 'infinity' where id = $1`, [id]), 'pro');
    await attendu((id) => pool.query('update tenants set offre_business = true where id = $1', [id]), 'business');
    await attendu((id) => pool.query('update tenants set offre_entreprise = true where id = $1', [id]), 'entreprise');
    expect(await offre('00000000-0000-4000-8000-000000000000')).toBe('base');
  });

  it('un marchand suit la formule de son agence ; agence suspendue, il est en Free, puis la retrouve', async () => {
    const a = await agence(await espace());
    const ids = { base: await marchand(a, 'base'), solo: await marchand(a, 'solo'), pro: await marchand(a, 'pro') };
    for (const [formule, id] of Object.entries(ids)) expect(await offre(id), formule).toBe(formule);
    await suspendre(a, new Date());
    for (const [formule, id] of Object.entries(ids)) expect(await offre(id), `${formule}, suspendue`).toBe('base');
    await suspendre(a, null);
    for (const [formule, id] of Object.entries(ids)) expect(await offre(id), `${formule}, reprise`).toBe(formule);
  });

  it('la suspension d’une agence ne touche pas les marchands d’une autre', async () => {
    const [a, b] = [await agence(await espace()), await agence(await espace())];
    const chezB = await marchand(b, 'pro');
    await suspendre(a, new Date());
    expect(await offre(chezB)).toBe('pro');
  });

  it('chez un marchand, un abonnement ou un essai à lui ne compte pas ; une Entreprise posée à la main, si', async () => {
    const m = await marchand(await agence(await espace()), 'base');
    await abonner(m, 'pro');
    await essayer(m, 'pro', '5 days');
    expect(await offre(m)).toBe('base');
    await pool.query('update tenants set offre_entreprise = true where id = $1', [m]);
    expect(await offre(m)).toBe('entreprise');
  });

  it('🔴 l’espace d’une agence a l’offre qu’il paie, comme tout espace : être une agence ne donne pas le Pro', async () => {
    const t = await espace();
    const a = await agence(t);
    expect(await offre(t)).toBe('base');
    await abonner(t, 'solo');
    expect(await offre(t)).toBe('solo');
    await suspendre(a, new Date());
    expect(await offre(t)).toBe('solo');
  });

  it('🔴 l’équipe d’une agence ne se compte pas, quelle que soit sa formule ; suspendue, elle retrouve les limites de sa formule', async () => {
    const t = await espace();
    const a = await agence(t);
    const store = new PgOffresStore(pool);
    const limites = async () => (({ utilisateurs, admins }) => ({ utilisateurs, admins }))((await store.offreDe(t)).droits.limites);
    expect(await limites()).toEqual({ utilisateurs: null, admins: null });
    await suspendre(a, new Date());
    expect(await limites()).toEqual({ utilisateurs: DROITS.base.limites.utilisateurs, admins: DROITS.base.limites.admins });
    // Les droits de la grille, eux, n'ont pas bougé.
    expect(DROITS.base.limites.utilisateurs).not.toBeNull();
  });

  it('🔴 les plafonds d’appels vendus ne valent pas pour l’espace d’une agence, suspendue ou non ; un client direct garde la grille', async () => {
    const t = await espace();
    const store = new PgOffresStore(pool);
    const appels = async () => (({ appelsMois, appelsJour, appelsHeure }) => ({ appelsMois, appelsJour, appelsHeure }))((await store.offreDe(t)).droits.limites);
    // Un client direct en Free : la grille, donc le plafond du jour et l'heure qui se vendent.
    expect(await appels()).toEqual({ appelsMois: DROITS.base.limites.appelsMois, appelsJour: DROITS.base.limites.appelsJour, appelsHeure: DROITS.base.limites.appelsHeure });
    expect(DROITS.base.limites.appelsJour).not.toBeNull();
    // Devenu l'espace d'une agence, il ne peut acheter aucune formule : aucun plafond du jour, l'heure d'avant.
    const a = await agence(t);
    expect(await appels()).toEqual({ appelsMois: null, appelsJour: null, appelsHeure: APPELS_HEURE_D_AGENCE });
    // Suspendue, l'agence ne peut toujours rien acheter (`refusDAchat`) : la règle tient.
    await suspendre(a, new Date());
    expect(await appels()).toEqual({ appelsMois: null, appelsJour: null, appelsHeure: APPELS_HEURE_D_AGENCE });
  });

  it('🔴 le lien avec l’agence, tel que les gardes des achats le lisent ; un client direct n’en a aucun', async () => {
    const t = await espace();
    const a = await agence(t);
    const m = await marchand(a, 'solo');
    const store = new PgOffresStore(pool);
    expect(await store.offreDe(t)).toMatchObject({ offre: 'base', agence: { role: 'agence', suspendue: false } });
    expect(await store.offreDe(m)).toMatchObject({ offre: 'solo', agence: { role: 'marchand', nom: 'Agence' } });
    await suspendre(a, new Date());
    expect((await store.offreDe(t)).agence).toEqual({ role: 'agence', suspendue: true, supportPrioritaire: false });
    expect(await store.offreDe(m)).toMatchObject({ offre: 'base', agence: { role: 'marchand', nom: 'Agence' } });
    expect((await store.offreDe(await espace())).agence).toBeNull();
    expect((await store.offreDe('00000000-0000-4000-8000-000000000000')).agence).toBeNull();
  });

  it('une formule sans agence, une agence sans formule ou une formule inconnue sont refusées', async () => {
    const a = await agence(await espace());
    const t = await espace();
    const pose = 'update tenants set agence_id = $2, formule_agence = $3, formule_agence_le = $4 where id = $1';
    for (const [quoi, p] of [
      ['formule sans agence', [t, null, 'pro', new Date()]],
      ['agence sans formule', [t, a, null, new Date()]],
      ['agence sans date', [t, a, 'pro', null]],
      ['formule inconnue', [t, a, 'business', new Date()]],
    ] as const) expect(await refus(pose, [...p]), quoi).toBe('tenants_formule_agence_chk');
    expect(await refus(pose, [t, a, 'pro', new Date()])).toBeNull();
  });

  it('une agence par espace, et une agence qui a des marchands ne se supprime pas seule', async () => {
    const t = await espace();
    const a = await agence(t);
    expect(await refus(`insert into agences (tenant_id, nom) values ($1, 'Double')`, [t])).toBe('agences_tenant_unique');
    await marchand(a, 'base');
    expect(await refus('delete from tenants where id = $1', [t])).toBe('tenants_agence_fk');
  });

  it('un compte existant n’est pas un compte d’agence', async () => {
    const t = await espace();
    const r = await pool.query<{ m: boolean }>(
      `insert into users (tenant_id, email, role) values ($1, 'itest-0367@example.test', 'admin') returning membre_agence as m`, [t],
    );
    expect(r.rows[0]!.m).toBe(false);
  });
});
