// tests/integration/visiteur-base.integration.test.ts
import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';

/**
 * Ce que la base garantit d'un visiteur du site (migrations 0374 à 0376) : une fiche peut n'avoir que son identifiant de
 * visiteur, elle doit toujours avoir au moins une adresse, et un espace n'a qu'une fiche par visiteur. Joué par le job
 * `integration`, jamais en local.
 */
const url = process.env.DATABASE_URL ?? '';
const VISITEUR = `site_${'a'.repeat(32)}`;

describe.skipIf(!url)('un visiteur du site en base (Postgres)', () => {
  let pool: Pool;
  let tenantId = '';
  let voisinId = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-visiteur') returning id`)).rows[0]!.id;
    voisinId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-visiteur-voisin') returning id`)).rows[0]!.id;
  });

  afterAll(async () => {
    if (tenantId) await pool.query('delete from tenants where id = $1', [tenantId]);
    if (voisinId) await pool.query('delete from tenants where id = $1', [voisinId]);
    await pool.end();
  });

  const creer = (t: string, visiteur: string | null) =>
    pool.query('insert into contacts (tenant_id, visiteur_id) values ($1, $2)', [t, visiteur]);

  it('une fiche entre avec son seul identifiant de visiteur, et reste refusée sans aucune adresse', async () => {
    await creer(tenantId, VISITEUR);
    await expect(creer(tenantId, null)).rejects.toMatchObject({ code: '23514', constraint: 'contacts_identity_present' });
  });

  it('un visiteur n’a qu’une fiche par espace, et deux espaces ne se gênent pas', async () => {
    await expect(creer(tenantId, VISITEUR)).rejects.toMatchObject({ code: '23505', constraint: 'contacts_tenant_visiteur_uidx' });
    await creer(voisinId, VISITEUR);
  });

  it('l’index est valide : un index construit à moitié ne garantit rien et ne sert à aucune lecture', async () => {
    const r = await pool.query<{ indisvalid: boolean; indisunique: boolean }>(
      `select indisvalid, indisunique from pg_index where indexrelid = 'contacts_tenant_visiteur_uidx'::regclass`,
    );
    expect(r.rows).toEqual([{ indisvalid: true, indisunique: true }]);
  });

  it('un message garde ce qu’il affiche de plus que son texte', async () => {
    const r = await pool.query<{ data_type: string; is_nullable: string }>(
      `select data_type, is_nullable from information_schema.columns
        where table_name = 'conversation_messages' and column_name = 'contenu'`,
    );
    expect(r.rows).toEqual([{ data_type: 'jsonb', is_nullable: 'YES' }]);
  });
});
