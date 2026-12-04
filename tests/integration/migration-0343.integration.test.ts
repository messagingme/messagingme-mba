import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * 0343 CONTRE UNE VRAIE BASE (intégration Calendly, tâche 1 du plan 2026-12-04-integration-calendly.md) : les trois
 * tables, leurs bornes, leurs cascades, et la source `calendly` du journal des appels. Ce que le code en fait (le
 * rangement, le recalcul de la fiche, la purge) est tenu par les tests des tâches suivantes.
 */
describe.skipIf(!url)('0343 appliquée', () => {
  let pool: Pool;
  let tenantId: string;
  let contactId: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0343') returning id`)).rows[0]!.id;
    contactId = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164) values ($1, '+33600000343') returning id`, [tenantId],
    )).rows[0]!.id;
  });

  afterAll(async () => {
    await pool.query(`delete from calendly_comptes where cible_uri like 'https://api.calendly.com/itest-0343/%'`);
    await pool.query('delete from tenants where id = $1', [tenantId]);
    await pool.end();
  });

  const code = async (sql: string, p: unknown[]): Promise<string | null> => {
    try { await pool.query(sql, p); return null; } catch (e) { return (e as { code?: string }).code ?? 'inconnu'; }
  };
  const compte = async (cible: string, portee = 'organization'): Promise<string> => (await pool.query<{ id: string }>(
    `insert into calendly_comptes (portee, cible_uri, organisation_uri, nom) values ($1, $2, $2, 'Itest') returning id`,
    [portee, `https://api.calendly.com/itest-0343/${cible}`],
  )).rows[0]!.id;
  const rdv = (invite: string, compteId: string) => code(
    `insert into calendly_rdv (invite_uri, tenant_id, contact_id, compte_id, invite_id, debut, actif)
     values ($1, $2, $3, $4, $5, now() + interval '1 day', true)`,
    [`https://api.calendly.com/itest-0343/invites/${invite}`, tenantId, contactId, compteId, invite],
  );

  it('🔴 un compte par portée et par cible ; une portée inconnue et un état inconnu sont refusés', async () => {
    await compte('orga-a');
    expect(await code(
      `insert into calendly_comptes (portee, cible_uri, organisation_uri, nom) values ('organization', $1, $1, 'x')`,
      ['https://api.calendly.com/itest-0343/orga-a'],
    )).toBe('23505');
    // La même cible sous l'autre portée est un autre compte (un administrateur et son propre agenda).
    await compte('orga-a', 'user');
    expect(await code(
      `insert into calendly_comptes (portee, cible_uri, organisation_uri, nom) values ('group', $1, $1, 'x')`,
      ['https://api.calendly.com/itest-0343/groupe'],
    )).toBe('23514');
    expect(await code(
      `insert into calendly_comptes (portee, cible_uri, organisation_uri, nom, abonnement_etat) values ('user', $1, $1, 'x', 'inconnu')`,
      ['https://api.calendly.com/itest-0343/etat'],
    )).toBe('23514');
    const etat = (await pool.query<{ abonnement_etat: string }>(
      `select abonnement_etat from calendly_comptes where cible_uri = $1 and portee = 'organization'`,
      ['https://api.calendly.com/itest-0343/orga-a'],
    )).rows[0]?.abonnement_etat;
    expect(etat).toBe('aucun');
  });

  it('🔴 un branchement par espace et par compte, et un invité par ligne', async () => {
    const c = await compte('orga-b');
    expect(await code(
      `insert into calendly_branchements (tenant_id, compte_id, jeton_chiffre) values ($1, $2, 'v1.x')`, [tenantId, c],
    )).toBeNull();
    expect(await code(
      `insert into calendly_branchements (tenant_id, compte_id, jeton_chiffre) values ($1, $2, 'v1.y')`, [tenantId, c],
    )).toBe('23505');
    expect(await rdv('inv-1', c)).toBeNull();
    expect(await rdv('inv-1', c)).toBe('23505');
  });

  it('🔴 supprimer un compte emporte ses branchements et ses RDV ; supprimer un espace emporte les siens', async () => {
    const c = await compte('orga-c');
    await pool.query(`insert into calendly_branchements (tenant_id, compte_id, jeton_chiffre) values ($1, $2, 'v1.x')`, [tenantId, c]);
    expect(await rdv('inv-c', c)).toBeNull();
    await pool.query('delete from calendly_comptes where id = $1', [c]);
    const restes = await pool.query(
      `select (select count(*) from calendly_branchements where compte_id = $1)::int as b,
              (select count(*) from calendly_rdv where compte_id = $1)::int as r`,
      [c],
    );
    expect(restes.rows[0]).toEqual({ b: 0, r: 0 });

    const autreEspace = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0343-b') returning id`)).rows[0]!.id;
    const d = await compte('orga-d');
    await pool.query(`insert into calendly_branchements (tenant_id, compte_id, jeton_chiffre) values ($1, $2, 'v1.x')`, [autreEspace, d]);
    await pool.query('delete from tenants where id = $1', [autreEspace]);
    const branchements = await pool.query('select 1 from calendly_branchements where tenant_id = $1', [autreEspace]);
    expect(branchements.rowCount).toBe(0);
    // Le compte, lui, survit : il peut servir d'autres espaces, la surveillance nettoie un compte sans branchement.
    const survivant = await pool.query('select 1 from calendly_comptes where id = $1', [d]);
    expect(survivant.rowCount).toBe(1);
  });

  it('🔴 la source calendly du journal des appels : admise, la contrainte posée NOT VALID', async () => {
    const def = (await pool.query<{ def: string; valide: boolean }>(
      `select pg_get_constraintdef(oid) as def, convalidated as valide from pg_constraint
        where conname = 'agent_tool_calls_source_check'`,
    )).rows[0];
    expect(def?.def).toContain("'calendly'");
    expect(def?.def).toContain("'signaux'");
    expect(def?.valide).toBe(false);
  });

  it('les bornes de texte : un nom vide est refusé', async () => {
    expect(await code(
      `insert into calendly_comptes (portee, cible_uri, organisation_uri, nom) values ('user', $1, $1, '')`,
      ['https://api.calendly.com/itest-0343/vide'],
    )).toBe('23514');
  });
});
