import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * 0348 CONTRE UNE VRAIE BASE (intégration WooCommerce, lot 2, tâche 1) : les deux tables, leurs bornes sous leur nom et
 * leurs cascades, et les trois CHECK relâchés, qui acceptent `woocommerce` et refusent toujours l'inconnu.
 */
describe.skipIf(!url)('0348 appliquée', () => {
  let pool: Pool;
  let T = '';
  let W = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    T = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0348') returning id`)).rows[0]!.id;
    W = (await pool.query<{ id: string }>(
      `insert into workflows (tenant_id, name, graph, rayon) values ($1, 'Commande payée', '{"nodes":[],"edges":[]}'::jsonb, 'woocommerce') returning id`, [T],
    )).rows[0]!.id;
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = $1', [T]);
    await pool.end();
  });

  const refus = async (sql: string, p: unknown[]): Promise<string | null> => {
    try { await pool.query(sql, p); return null; } catch (e) {
      const x = e as { code?: string; constraint?: string };
      return `${x.code ?? 'inconnu'}${x.constraint ? ` ${x.constraint}` : ''}`;
    }
  };

  it('🔴 les rayons et l’origine d’une fiche acceptent woocommerce et refusent toujours l’inconnu', async () => {
    expect(await refus(`insert into workflows (tenant_id, name, graph, rayon) values ($1, 'x', '{}'::jsonb, 'magento')`, [T])).toBe('23514 workflows_rayon_chk');
    expect(await refus(`insert into contacts (tenant_id, phone_e164, nee_de) values ($1, $2, 'woocommerce')`, [T, `+33600${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`])).toBeNull();
    expect(await refus(`insert into contacts (tenant_id, phone_e164, nee_de) values ($1, $2, 'magento')`, [T, `+33601${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`])).toBe('23514 contacts_nee_de_check');
  });

  it('🔴 une ligne par espace et par automation ; une automation inconnue est refusée ; elle part avec son scénario', async () => {
    const poser = (evt: string) => refus(`insert into woocommerce_lignes (tenant_id, evenement, workflow_id) values ($1, $2, $3)`, [T, evt, W]);
    expect(await poser('commande_payee')).toBeNull();
    expect(await poser('commande_payee')).toBe('23505 woocommerce_lignes_pkey');
    expect(await poser('panier_abandonne')).toBe('23514 woocommerce_lignes_evenement_check');
    expect((await pool.query(`select actif from woocommerce_lignes where tenant_id = $1`, [T])).rows[0]).toEqual({ actif: false });
    await pool.query('delete from workflows where id = $1', [W]);
    expect((await pool.query(`select 1 from woocommerce_lignes where tenant_id = $1`, [T])).rowCount).toBe(0);
  });

  it('🔴 un événement se réserve une fois par clé ; clé, automation et issue sont bornées', async () => {
    const reserver = (cle: string, evt = 'commande_payee', issue: string | null = null) => refus(
      `insert into woocommerce_evenements (tenant_id, cle, evenement, issue) values ($1, $2, $3, $4)`, [T, cle, evt, issue],
    );
    const cle = `woocommerce:https://b.exemple.fr:commande_payee:${randomUUID()}`;
    expect(await reserver(cle)).toBeNull();
    expect(await reserver(cle)).toBe('23505 woocommerce_evenements_pkey');
    expect(await reserver('')).toBe('23514 woocommerce_evenements_cle_check');
    expect(await reserver('x'.repeat(401))).toBe('23514 woocommerce_evenements_cle_check');
    expect(await reserver(`${cle}-2`, 'commande_annulee')).toBe('23514 woocommerce_evenements_evenement_check');
    expect(await reserver(`${cle}-3`, 'commande_payee', '')).toBe('23514 woocommerce_evenements_issue_check');
  });

  it('les deux colonnes de la boutique existent, nulles par défaut', async () => {
    const r = await pool.query<{ column_name: string; is_nullable: string; column_default: string | null }>(
      `select column_name, is_nullable, column_default from information_schema.columns
        where table_name = 'woocommerce_boutiques' and column_name in ('relue_jusqua', 'dernier_evenement_le') order by column_name`,
    );
    expect(r.rows).toEqual([
      { column_name: 'dernier_evenement_le', is_nullable: 'YES', column_default: null },
      { column_name: 'relue_jusqua', is_nullable: 'YES', column_default: null },
    ]);
  });
});
