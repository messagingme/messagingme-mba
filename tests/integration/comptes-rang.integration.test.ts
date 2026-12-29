import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgComptesStore } from '../../src/comptes/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE RANG D'UN ESPACE DANS SON COMPTE, sur une vraie base (spec `2026-12-29-plusieurs-numeros-design.md`, lot 1) : 0 pour
 * le principal, puis l'ordre des ajouts. C'est lui que le gel compare à la limite de numéros de la formule.
 */
describe.skipIf(!url)('les comptes : le rang d’un espace dans son compte', () => {
  let pool: Pool;
  let comptes: PgComptesStore;
  const espaces: string[] = [];

  const espace = async (): Promise<string> => {
    const id = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-comptes-rang') returning id`)).rows[0]!.id;
    espaces.push(id);
    return id;
  };
  /** Un espace ajouté au compte, à l'instant `le` (une date fixe : l'horloge du banc est trop grossière pour s'y fier). */
  const ajouter = async (principal: string, le: string): Promise<string> => {
    const id = await espace();
    await pool.query('update tenants set compte_id = $1, compte_ajoute_le = $2::timestamptz where id = $3', [principal, le, id]);
    return id;
  };

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    comptes = new PgComptesStore(pool);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('0 pour un espace seul, pour un principal et pour un espace inconnu', async () => {
    const principal = await espace();
    await ajouter(principal, '2026-01-01T10:00:00Z');
    expect(await comptes.rang(await espace())).toBe(0);
    expect(await comptes.rang(principal)).toBe(0);
    expect(await comptes.rang('00000000-0000-4000-8000-000000000000')).toBe(0);
  });

  it('🔴 1, 2, 3 dans l’ordre des AJOUTS, pas celui de la création des espaces', async () => {
    const principal = await espace();
    // Créés dans un ordre, ajoutés dans un autre : seul l'ajout compte.
    const troisieme = await ajouter(principal, '2026-03-01T10:00:00Z');
    const premier = await ajouter(principal, '2026-01-01T10:00:00Z');
    const deuxieme = await ajouter(principal, '2026-02-01T10:00:00Z');
    expect([await comptes.rang(premier), await comptes.rang(deuxieme), await comptes.rang(troisieme)]).toEqual([1, 2, 3]);
  });

  it('🔴 deux espaces ajoutés au même instant se départagent par leur identifiant, toujours dans le même ordre', async () => {
    const principal = await espace();
    const [a, b] = [await ajouter(principal, '2026-01-01T10:00:00Z'), await ajouter(principal, '2026-01-01T10:00:00Z')];
    const [petit, grand] = a < b ? [a, b] : [b, a];
    expect([await comptes.rang(petit), await comptes.rang(grand)]).toEqual([1, 2]);
  });

  it('les espaces d’un autre compte ne comptent pas', async () => {
    const [un, autre] = [await espace(), await espace()];
    await ajouter(autre, '2025-01-01T10:00:00Z');
    await ajouter(autre, '2025-02-01T10:00:00Z');
    expect(await comptes.rang(await ajouter(un, '2026-01-01T10:00:00Z'))).toBe(1);
  });
});
