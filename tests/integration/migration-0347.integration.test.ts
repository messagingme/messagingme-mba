import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * 0347 CONTRE UNE VRAIE BASE (intégration WooCommerce, lot 1, tâche 1 du plan 2026-12-05-woocommerce-lot-1-branchement.md) :
 * les trois tables, leurs bornes sous leur nom, et leurs cascades. Chaque contrainte s'éprouve par une insertion acceptée
 * et une refusée : une regex ne se compile qu'à l'évaluation (0227 s'était appliquée, puis chaque insertion échouait).
 */
describe.skipIf(!url)('0347 appliquée', () => {
  let pool: Pool;
  let tenantId: string;
  let autreId: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0347') returning id`)).rows[0]!.id;
    autreId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0347-autre') returning id`)).rows[0]!.id;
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
  const RECEPTION = 'a'.repeat(32);
  const brancher = (tenant: string, b: { adresse?: string; reception?: string; devise?: string | null; etat?: string } = {}) => refus(
    `insert into woocommerce_boutiques (tenant_id, adresse, secret_webhooks_chiffre, reception, devise, etat, origine)
     values ($1, $2, 'chiffre', $3, $4, $5, 'console')`,
    [tenant, b.adresse ?? 'https://boutique.exemple.fr', b.reception ?? RECEPTION, b.devise === undefined ? 'EUR' : b.devise, b.etat ?? 'connectee'],
  );

  it('🔴 une boutique par espace et dans un seul espace ; l’adresse, la réception, la devise et l’état sont bornés', async () => {
    expect(await brancher(autreId, { adresse: 'http://boutique.exemple.fr' })).toBe('23514 woocommerce_boutiques_adresse_check');
    expect(await brancher(autreId, { adresse: 'https://boutique.exemple.fr/' })).toBe('23514 woocommerce_boutiques_adresse_check');
    expect(await brancher(autreId, { adresse: 'https://boutique.exemple.fr?x=1' })).toBe('23514 woocommerce_boutiques_adresse_check');
    expect(await brancher(autreId, { adresse: `https://${'a'.repeat(300)}.fr` })).toBe('23514 woocommerce_boutiques_adresse_check');
    expect(await brancher(autreId, { reception: 'A'.repeat(32) })).toBe('23514 woocommerce_boutiques_reception_check');
    expect(await brancher(autreId, { reception: 'a'.repeat(31) })).toBe('23514 woocommerce_boutiques_reception_check');
    expect(await brancher(autreId, { devise: 'eur' })).toBe('23514 woocommerce_boutiques_devise_check');
    expect(await brancher(autreId, { devise: 'EURO' })).toBe('23514 woocommerce_boutiques_devise_check');
    expect(await brancher(autreId, { etat: 'pause' })).toBe('23514 woocommerce_boutiques_etat_check');
    expect(await brancher(tenantId)).toBeNull();
    expect(await brancher(tenantId, { adresse: 'https://autre.exemple.fr', reception: 'b'.repeat(32) })).toBe('23505 woocommerce_boutiques_pkey');
    expect(await brancher(autreId, { reception: 'c'.repeat(32) })).toBe('23505 woocommerce_boutiques_adresse_unique');
    expect(await brancher(autreId, { adresse: 'https://autre.exemple.fr' })).toBe('23505 woocommerce_boutiques_reception_unique');
    // WordPress installé dans un sous-dossier : le chemin est gardé, sans barre finale. Une devise absente passe.
    expect(await brancher(autreId, { adresse: 'https://exemple.fr/boutique', reception: 'd'.repeat(32), devise: null })).toBeNull();
  });

  it('🔴 une autorisation : l’empreinte est un SHA-256 en hexadécimal, l’origine et l’échec sont bornés', async () => {
    const demander = (empreinte: string, origine = 'claude_code', echec: string | null = null) => refus(
      `insert into woocommerce_autorisations (empreinte, tenant_id, adresse, origine, expire_le, echec)
       values ($1, $2, 'https://boutique.exemple.fr', $3, now() + interval '30 minutes', $4)`,
      [empreinte, tenantId, origine, echec],
    );
    expect(await demander('e'.repeat(63))).toBe('23514 woocommerce_autorisations_empreinte_check');
    expect(await demander('E'.repeat(64))).toBe('23514 woocommerce_autorisations_empreinte_check');
    expect(await demander('e'.repeat(64), 'mcp')).toBe('23514 woocommerce_autorisations_origine_check');
    expect(await demander('e'.repeat(64), 'console', '')).toBe('23514 woocommerce_autorisations_echec_check');
    expect(await demander('e'.repeat(64))).toBeNull();
    expect(await demander('e'.repeat(64))).toBe('23505 woocommerce_autorisations_pkey');
  });

  it('🔴 une attestation : historique, origine bornée ; la suppression de l’espace emporte les trois tables', async () => {
    const attester = (origine: string) => refus(
      `insert into woocommerce_attestations (tenant_id, adresse, coche, texte, origine) values ($1, 'https://boutique.exemple.fr', true, 'J’atteste', $2)`,
      [tenantId, origine],
    );
    expect(await attester('mcp')).toBe('23514 woocommerce_attestations_origine_check');
    expect(await attester('console')).toBeNull();
    expect(await attester('console')).toBeNull();
    const parti = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0347-parti') returning id`)).rows[0]!.id;
    await pool.query(
      `insert into woocommerce_boutiques (tenant_id, adresse, secret_webhooks_chiffre, reception, origine) values ($1, 'https://parti.exemple.fr', 'x', $2, 'console')`,
      [parti, 'f'.repeat(32)],
    );
    await pool.query(
      `insert into woocommerce_autorisations (empreinte, tenant_id, adresse, origine, expire_le) values ($1, $2, 'https://parti.exemple.fr', 'console', now())`,
      ['f'.repeat(64), parti],
    );
    await pool.query(
      `insert into woocommerce_attestations (tenant_id, adresse, coche, texte, origine) values ($1, 'https://parti.exemple.fr', true, 'x', 'console')`,
      [parti],
    );
    await pool.query('delete from tenants where id = $1', [parti]);
    const restes = await pool.query<{ n: string }>(
      `select (select count(*) from woocommerce_boutiques where tenant_id = $1)
            + (select count(*) from woocommerce_autorisations where tenant_id = $1)
            + (select count(*) from woocommerce_attestations where tenant_id = $1) as n`,
      [parti],
    );
    expect(Number(restes.rows[0]!.n)).toBe(0);
  });
});
