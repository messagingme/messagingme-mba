import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore, type ContactFilters } from '../../src/crm/contact-store.pg';
import { PgShopifyStore } from '../../src/shopify/store.pg';
import { PgVentesStore } from '../../src/shopify/ventes.pg';
import { PgJoignabiliteStore } from '../../src/shopify/joignabilite.pg';
import { PgReprisesStore } from '../../src/shopify/reprises.pg';
import { PgTrackedLinkStore } from '../../src/links/tracked-links.pg';
import { PgWooStore } from '../../src/woocommerce/store.pg';
import { cablerRepriseWoo } from '../../src/woocommerce/reprise';
import { CLES_SEGMENT as S, filtreSegment as seg } from '../../web/lib/partage/segments';

/**
 * LE LOT 3 DE WOOCOMMERCE EN BASE (plan 2026-12-07) : ce qu'aucun faux ne prouve. Une boutique WooCommerce est la boutique
 * de l'espace pour le suivi des segments, la dépense (sa devise), les achats d'une fiche (son expédition), nos UTM sur les
 * liens tracés ; et une page du rattrapage crée la fiche de l'acheteur par le chemin de l'import, étiquetée « WooCommerce ».
 * Espace jetable, détruit ici.
 */
const url = process.env.DATABASE_URL ?? '';
const CLE = randomBytes(32).toString('hex');

describe.skipIf(!url)('le lot 3 de WooCommerce, en base', () => {
  let pool: Pool;
  let contacts: PgContactStore;
  let T = '';
  let fiche = '';
  const adresse = `https://itest-${randomUUID().slice(0, 8)}.exemple.fr`;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    contacts = new PgContactStore(pool);
    T = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-woo-lot3') returning id`)).rows[0]!.id;
    const woo = new PgWooStore(pool, CLE);
    expect(await woo.connecter(T, { adresse, cles: { cle: 'ck', secret: 'cs' }, nom: 'Boutique', devise: 'EUR', email: null, origine: 'console', par: null }))
      .toBe('connectee');
    fiche = (await pool.query<{ id: string }>(`insert into contacts (tenant_id, phone_e164) values ($1, '+33600400001') returning id`, [T])).rows[0]!.id;
    const shopify = new PgShopifyStore(pool, CLE);
    const details = (montant: string, devise: string) => ({ payeeLe: new Date('2026-12-06T10:00:00Z'), montant, devise, test: false });
    await shopify.lierCommande(T, 'wc:1', null, fiche, details('40.00', 'EUR'));
    await shopify.lierCommande(T, 'wc:2', null, fiche, details('500.00', 'USD'));
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = $1', [T]);
    await pool.end();
  });

  it('🔴 le suivi des segments : la boutique WooCommerce, sa devise, sa date de suivi', async () => {
    expect(await contacts.suiviSegments(T)).toEqual({
      boutique: { plateforme: 'woocommerce', devise: 'EUR', commandesDepuis: expect.any(Date), coupeeLe: null },
    });
  });

  it('🔴 les critères de commande lisent ses commandes ; la dépense ne somme que la devise de la boutique', async () => {
    const qui = async (f: ContactFilters): Promise<string[]> => (await contacts.query(T, f, 50, 0)).map((c) => c.id);
    expect(await qui({ fieldFilters: [seg(S.commandes, { min: 2 })] })).toEqual([fiche]);
    // 500 USD ne comptent pas : 40 EUR seulement.
    expect(await qui({ fieldFilters: [seg(S.depense, { min: 100 })] })).toEqual([]);
    expect(await qui({ fieldFilters: [seg(S.depense, { min: 40 })] })).toEqual([fiche]);
  });

  it('🔴 les achats de la fiche : la boutique WooCommerce, ses commandes, leur expédition à la date de WooCommerce', async () => {
    await new PgJoignabiliteStore(pool).noterExpedition(T, 'wc:1', new Date('2026-12-06T15:30:00Z'));
    const a = await new PgVentesStore(pool).achatsDuContact(T, fiche);
    expect(a?.boutique).toEqual({ plateforme: 'woocommerce', nom: 'Boutique', domaine: adresse, devise: 'EUR', commandesDepuis: expect.any(String), coupeeLe: null });
    expect(a?.resume).toMatchObject({ commandes: 2, depense: '40' });
    expect(a?.commandes.find((c) => c.commandeId === 'wc:1')?.expedieeLe).toBe('2026-12-06T15:30:00.000Z');
  });

  it('🔴 la purge garde l’expédition d’une commande WooCommerce 400 jours ; une commande Shopify jamais vue payée part à 60', async () => {
    await pool.query(
      `insert into shopify_joignabilite (tenant_id, commande_id, expediee_le, cree_le) values
         ($1, 'wc:90', now() - interval '70 days', now() - interval '70 days'),
         ($1, '9090', now() - interval '70 days', now() - interval '70 days')`,
      [T],
    );
    await new PgJoignabiliteStore(pool).purger();
    const restent = (await pool.query<{ commande_id: string }>(
      `select commande_id from shopify_joignabilite where tenant_id = $1 and commande_id in ('wc:90', '9090')`, [T],
    )).rows.map((r) => r.commande_id);
    expect(restent).toEqual(['wc:90']);
  });

  it('🔴 nos UTM sur les liens tracés d’un espace à la boutique WooCommerce branchée', async () => {
    const liens = new PgTrackedLinkStore(pool);
    const code = randomBytes(6).toString('hex');
    await pool.query(
      `insert into tracked_links (code, tenant_id, template_name, template_language, button_index, destination) values ($1, $2, 'noel', 'fr', 0, $3)`,
      [code, T, `${adresse}/promo`],
    );
    expect(await liens.getByCode(code)).toMatchObject({ boutique: true, modele: 'noel' });
    await pool.query(`update woocommerce_boutiques set etat = 'coupee' where tenant_id = $1`, [T]);
    expect(await liens.getByCode(code)).toMatchObject({ boutique: false });
    await pool.query(`update woocommerce_boutiques set etat = 'connectee' where tenant_id = $1`, [T]);
  });

  it('🔴 une page du rattrapage : la fiche de l’acheteur créée consentante, « WooCommerce », née de WooCommerce ; la commande rattachée', async () => {
    const d = cablerRepriseWoo({
      pool, reprises: new PgReprisesStore(pool), boutiques: new PgShopifyStore(pool, CLE), contacts, woo: new PgWooStore(pool, CLE),
      enfiler: async () => undefined, offre: async () => 'pro',
    });
    const source = `rattrapage WooCommerce, attestation du 2026-12-07 pour ${adresse}`;
    expect(await d.moteur.ecrirePage(T, {
      fiches: [{ numero: '+33600400002', nom: 'Camille Martin' }], source,
      liaisons: [{ commandeId: 'wc:3', clientId: null, numero: '+33600400002', details: { payeeLe: new Date('2026-11-10T10:00:00Z'), montant: '12.00', devise: 'EUR', test: false } }],
    })).toEqual({ creees: 1 });
    const c = (await pool.query<{ id: string; opt_in_status: string; opt_in_source: string; tags: string[]; nee_de: string | null; profile_name: string | null }>(
      `select id, opt_in_status, opt_in_source, tags, nee_de, profile_name from contacts where tenant_id = $1 and phone_e164 = '+33600400002'`, [T],
    )).rows[0]!;
    expect(c).toMatchObject({ opt_in_status: 'opted_in', opt_in_source: source, tags: ['WooCommerce'], nee_de: 'woocommerce', profile_name: 'Camille Martin' });
    const o = (await pool.query<{ contact_id: string }>(`select contact_id from shopify_commandes where tenant_id = $1 and commande_id = 'wc:3'`, [T])).rows[0];
    expect(o?.contact_id).toBe(c.id);
  });
});
