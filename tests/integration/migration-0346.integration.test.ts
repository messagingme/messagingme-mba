import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * 0346 CONTRE UNE VRAIE BASE (intégration Google Sheets, tâche 1 du plan 2026-12-04-integration-google-sheets.md) : les
 * deux tables, leurs bornes sous leur nom, et leurs cascades. Chaque contrainte s'éprouve par une insertion acceptée et
 * une refusée : une regex ne se compile qu'à l'évaluation (0227 s'était appliquée, puis chaque insertion échouait).
 */
describe.skipIf(!url)('0346 appliquée', () => {
  let pool: Pool;
  let tenantId: string;
  let autreId: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0346') returning id`)).rows[0]!.id;
    autreId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0346-autre') returning id`)).rows[0]!.id;
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1)', [[tenantId, autreId]]);
    await pool.end();
  });

  /** Le code SQLSTATE et la contrainte d'un refus, ou null si l'insertion passe. */
  const refus = async (sql: string, p: unknown[]): Promise<string | null> => {
    try { await pool.query(sql, p); return null; } catch (e) {
      const x = e as { code?: string; constraint?: string };
      return `${x.code ?? 'inconnu'}${x.constraint ? ` ${x.constraint}` : ''}`;
    }
  };
  const connecter = (tenant: string, etat = 'valide', refuseLe: string | null = null) => refus(
    `insert into google_connexions (tenant_id, email, jeton_chiffre, etat, refuse_le) values ($1, 'ecole@exemple.fr', 'chiffre', $2, $3)`,
    [tenant, etat, refuseLe],
  );
  const SHEET = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abc';
  const choisir = (tenant: string, id = SHEET, nom = 'Leads Eduservices') => refus(
    `insert into google_sheets (tenant_id, spreadsheet_id, nom) values ($1, $2, $3)`, [tenant, id, nom],
  );

  it('🔴 une connexion par espace ; un état inconnu, et un refus sans date ou une date sans refus, sont refusés', async () => {
    expect(await connecter(tenantId)).toBeNull();
    expect(await connecter(tenantId)).toBe('23505 google_connexions_pkey');
    expect(await connecter(autreId, 'inconnu')).toBe('23514 google_connexions_etat_check');
    expect(await connecter(autreId, 'refuse')).toBe('23514 google_connexions_refus_date');
    expect(await connecter(autreId, 'valide', '2026-12-05T00:00:00Z')).toBe('23514 google_connexions_refus_date');
    expect(await connecter(autreId, 'refuse', '2026-12-05T00:00:00Z')).toBeNull();
    const etat = (await pool.query<{ etat: string }>('select etat from google_connexions where tenant_id = $1', [tenantId])).rows[0]?.etat;
    expect(etat).toBe('valide');
  });

  it('🔴 une Sheet exige la connexion de son espace ; son identifiant et son nom sont bornés, la regex s’évalue', async () => {
    const sansConnexion = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0346-sans') returning id`)).rows[0]!.id;
    try {
      expect(await choisir(sansConnexion)).toBe('23503 google_sheets_tenant_id_fkey');
    } finally {
      await pool.query('delete from tenants where id = $1', [sansConnexion]);
    }
    expect(await choisir(tenantId)).toBeNull();
    expect(await choisir(tenantId)).toBe('23505 google_sheets_pkey');
    expect(await choisir(tenantId, 'court')).toBe('23514 google_sheets_spreadsheet_id_check');
    expect(await choisir(tenantId, '1AbCdEfGhIj/../etc')).toBe('23514 google_sheets_spreadsheet_id_check');
    expect(await choisir(tenantId, 'x'.repeat(201))).toBe('23514 google_sheets_spreadsheet_id_check');
    expect(await choisir(tenantId, `${SHEET}2`, '')).toBe('23514 google_sheets_nom_check');
    // La même Sheet dans un autre espace connecté : une autre ligne (deux campus écrivent dans le même fichier).
    expect(await choisir(autreId)).toBeNull();
  });

  it('🔴 débrancher emporte les Sheets de l’espace, et elles seules ; supprimer l’espace emporte sa connexion', async () => {
    await pool.query('delete from google_connexions where tenant_id = $1', [autreId]);
    const restes = await pool.query<{ tenant_id: string }>('select tenant_id from google_sheets where spreadsheet_id = $1', [SHEET]);
    expect(restes.rows.map((r) => r.tenant_id)).toEqual([tenantId]);
    const passager = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0346-passager') returning id`)).rows[0]!.id;
    expect(await connecter(passager)).toBeNull();
    expect(await choisir(passager)).toBeNull();
    await pool.query('delete from tenants where id = $1', [passager]);
    const c = await pool.query('select 1 from google_connexions where tenant_id = $1', [passager]);
    const s = await pool.query('select 1 from google_sheets where tenant_id = $1', [passager]);
    expect([c.rowCount, s.rowCount]).toEqual([0, 0]);
  });
});
