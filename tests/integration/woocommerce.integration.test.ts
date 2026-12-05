import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgWooStore } from '../../src/woocommerce/store.pg';

/**
 * LE MAGASIN WOOCOMMERCE EN BASE (plan 2026-12-05, lot 1, tâche 3) : le jeton à usage unique, même sous deux retours
 * simultanés (cas 2 de « À surveiller »), une boutique dans un seul espace, une plateforme par espace, et ce que la
 * coupure efface.
 */
const url = process.env.DATABASE_URL ?? '';
const CLE = randomBytes(32).toString('hex');
const CLES = { cle: 'ck_test', secret: 'cs_test' };
const empreinte = (): string => createHash('sha256').update(randomUUID()).digest('hex');

describe.skipIf(!url)('le magasin WooCommerce, en base', () => {
  let pool: Pool;
  let store: PgWooStore;
  let T = '';
  let AUTRE = '';
  const adresse = `https://itest-${randomUUID().slice(0, 8)}.exemple.fr`;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgWooStore(pool, CLE);
    T = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-woo') returning id`)).rows[0]!.id;
    AUTRE = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-woo-autre') returning id`)).rows[0]!.id;
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1)', [[T, AUTRE]]);
    await pool.end();
  });

  const ouvrir = async (tenant: string, e: string, dansMs = 30 * 60_000): Promise<void> => {
    await store.ouvrirAutorisation(tenant, { empreinte: e, adresse, origine: 'claude_code', par: null, expireLe: new Date(Date.now() + dansMs) });
  };

  it('🔴 un jeton ne sert qu’une fois, même sous deux retours simultanés ; inconnu et expiré sont dits', async () => {
    const e = empreinte();
    await ouvrir(T, e);
    const [a, b] = await Promise.all([store.recevoirAutorisation(e, CLES), store.recevoirAutorisation(e, CLES)]);
    expect([a.issue, b.issue].sort()).toEqual(['deja', 'recue']);
    expect([a, b].find((x) => x.issue === 'recue')).toEqual({ issue: 'recue', tenantId: T });
    expect(await store.recevoirAutorisation(empreinte(), CLES)).toEqual({ issue: 'inconnue' });
    const vieille = empreinte();
    await ouvrir(T, vieille, -1_000);
    expect(await store.recevoirAutorisation(vieille, CLES)).toEqual({ issue: 'expiree' });
  });

  it('les clés reçues se relisent par l’espace ET l’empreinte, puis disparaissent à la fin de la demande', async () => {
    const e = empreinte();
    await ouvrir(T, e);
    await store.recevoirAutorisation(e, CLES);
    expect(await store.autorisationRecue(AUTRE, e)).toBeNull();
    expect(await store.autorisationRecue(T, e)).toMatchObject({ adresse, cles: CLES, finie: false });
    await store.finirAutorisation(T, e, 'les clés n’ouvrent pas cette boutique');
    expect(await store.autorisationRecue(T, e)).toMatchObject({ cles: null, finie: true });
    expect(await store.autorisation(T)).toMatchObject({ echec: 'les clés n’ouvrent pas cette boutique' });
    const brut = (await pool.query<{ cles_chiffrees: string | null }>(
      `select cles_chiffrees from woocommerce_autorisations where empreinte = $1 and tenant_id = $2`, [e, T],
    )).rows[0]!;
    expect(brut.cles_chiffrees).toBeNull();
  });

  it('🔴 une boutique dans un seul espace ; reprise seulement si l’autre espace l’a coupée', async () => {
    expect(await store.connecter(T, { adresse, cles: CLES, nom: 'Boutique', devise: 'EUR', email: null, origine: 'console', par: null })).toBe('connectee');
    expect(await store.connecter(AUTRE, { adresse, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null })).toBe('boutique_ailleurs');
    const brut = (await pool.query<{ cles_chiffrees: string }>(`select cles_chiffrees from woocommerce_boutiques where tenant_id = $1`, [T])).rows[0]!;
    expect(brut.cles_chiffrees).not.toContain('ck_test');
    expect(await store.couper(T, 'débranchée')).toBe(true);
    expect(await store.couper(T, 'débranchée')).toBe(false);
    expect((await store.acces(T))?.cles).toBeNull();
    expect(await store.connecter(AUTRE, { adresse, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null })).toBe('connectee');
    expect(await store.lire(T)).toBeNull();
    await pool.query('delete from woocommerce_boutiques where tenant_id = $1', [AUTRE]);
  });

  it('🔴 un rebranchement de la même adresse garde le chemin et le secret des webhooks ; une autre adresse les change', async () => {
    await store.connecter(T, { adresse, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null });
    await store.noterWebhooks(T, [11, 12]);
    const avant = (await store.acces(T))!;
    await store.connecter(T, { adresse, cles: { cle: 'ck_2', secret: 'cs_2' }, nom: null, devise: null, email: null, origine: 'claude_code', par: null });
    const meme = (await store.acces(T))!;
    expect(meme).toMatchObject({ reception: avant.reception, secretWebhooks: avant.secretWebhooks, webhooks: [11, 12], cles: { cle: 'ck_2', secret: 'cs_2' } });
    await store.connecter(T, { adresse: `${adresse}/autre`, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null });
    const autre = (await store.acces(T))!;
    expect(autre.reception).not.toBe(avant.reception);
    expect(autre.secretWebhooks).not.toBe(avant.secretWebhooks);
    expect(autre.webhooks).toEqual([]);
    expect(await store.parReception(avant.reception)).toBeNull();
    expect(await store.parReception(autre.reception)).toEqual({ tenantId: T, etat: 'connectee', secret: autre.secretWebhooks });
  });

  it('🔴 l’e-mail de sécurité se réserve une fois par branchement ; un rebranchement de la MÊME boutique branchée ne le réarme pas', async () => {
    expect(await store.reserverAvis(T)).toBe(true);
    expect(await store.reserverAvis(T)).toBe(false);
    await store.connecter(T, { adresse: `${adresse}/autre`, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null });
    expect(await store.reserverAvis(T)).toBe(false);
    await store.connecter(T, { adresse: `${adresse}/troisieme`, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null });
    expect(await store.reserverAvis(T)).toBe(true);
    await store.couper(T, 'test');
    await store.connecter(T, { adresse: `${adresse}/troisieme`, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null });
    expect(await store.reserverAvis(T)).toBe(true);
  });

  it('une demande reçue jamais close perd ses clés à la demande suivante, au-delà d’une heure ; les branchements du jour se comptent', async () => {
    const vieille = empreinte();
    await ouvrir(T, vieille);
    await store.recevoirAutorisation(vieille, CLES);
    await pool.query(`update woocommerce_autorisations set recue_le = now() - interval '2 hours' where empreinte = $1`, [vieille]);
    const avant = await store.branchementsDuJour(T);
    await ouvrir(T, empreinte());
    expect(await store.autorisationRecue(T, vieille)).toMatchObject({ cles: null, finie: true });
    const reussie = empreinte();
    await ouvrir(T, reussie);
    await store.recevoirAutorisation(reussie, CLES);
    await store.finirAutorisation(T, reussie, null);
    expect(await store.branchementsDuJour(T)).toBe(avant + 1);
    expect(await store.branchementsDuJour(AUTRE)).toBe(0);
  });

  it('🔴 une plateforme par espace : une boutique Shopify, même coupée, refuse WooCommerce', async () => {
    const S = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-woo-shopify') returning id`)).rows[0]!.id;
    try {
      await pool.query(
        `insert into shopify_boutiques (tenant_id, domaine, client_id, secret_chiffre, etat) values ($1, $2, 'cid', 'x', 'coupee')`,
        [S, `itest-${randomUUID().slice(0, 8)}.myshopify.com`],
      );
      expect(await store.connecter(S, { adresse: `${adresse}/shopify`, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null }))
        .toBe('autre_plateforme');
      expect(await store.lire(S)).toBeNull();
    } finally {
      await pool.query('delete from tenants where id = $1', [S]);
    }
  });

  it('l’attestation est un historique : la dernière ligne fait foi', async () => {
    await store.attester(T, { adresse, coche: true, texte: 'J’atteste', par: null, origine: 'console' });
    await store.attester(T, { adresse, coche: false, texte: 'J’atteste', par: null, origine: 'claude_code' });
    expect(await store.attestation(T)).toMatchObject({ coche: false, texte: 'J’atteste', adresse });
    expect(await store.attestation(AUTRE)).toBeNull();
  });
});
