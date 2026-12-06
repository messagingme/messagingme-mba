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
    expect(await store.parReception(autre.reception)).toMatchObject({ tenantId: T, adresse: `${adresse}/autre`, etat: 'connectee', secret: autre.secretWebhooks });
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
  // ── Lot 2 : les lignes, les événements, la relecture (migration 0348). ──

  it('🔴 lot 2 : une ligne naît éteinte, garde son scénario, s’allume et s’éteint une fois', async () => {
    const wf = async (): Promise<string> => (await pool.query<{ id: string }>(
      `insert into workflows (tenant_id, name, graph, rayon) values ($1, 'Commande payée', '{"nodes":[],"edges":[]}'::jsonb, 'woocommerce') returning id`, [T],
    )).rows[0]!.id;
    const W1 = await wf();
    const W2 = await wf();
    expect(await store.poserLigne(T, { evenement: 'commande_payee', workflowId: W1, par: null })).toMatchObject({ workflowId: W1, actif: false });
    expect(await store.poserLigne(T, { evenement: 'commande_payee', workflowId: W2, par: null })).toMatchObject({ workflowId: W1 });
    expect(await store.allumerLigne(T, 'commande_payee', null)).toBe(true);
    expect(await store.allumerLigne(T, 'commande_payee', null)).toBe(false);
    expect(await store.allumerLigne(T, 'commande_expediee', null)).toBe(false);
    expect(await store.ligne(AUTRE, 'commande_payee')).toBeNull();
    expect((await store.lignes(T)).map((l) => [l.evenement, l.actif])).toEqual([['commande_payee', true]]);
    expect(await store.eteindreLigne(T, 'commande_payee', null)).toBe(true);
    expect(await store.eteindreLigne(T, 'commande_payee', null)).toBe(false);
  });

  it('🔴 lot 2 (relecture) : débrancher éteint les lignes ; rebrancher une AUTRE adresse les éteint et remet la marque à zéro', async () => {
    const ici = `${adresse}/lignes`;
    const wf = (await pool.query<{ id: string }>(
      `insert into workflows (tenant_id, name, graph, rayon) values ($1, 'Commande payée', '{"nodes":[],"edges":[]}'::jsonb, 'woocommerce') returning id`, [T],
    )).rows[0]!.id;
    const allumer = async (): Promise<void> => {
      await pool.query(`insert into woocommerce_lignes (tenant_id, evenement, workflow_id, actif) values ($1, 'commande_payee', $2, true)
                        on conflict (tenant_id, evenement) do update set actif = true`, [T, wf]);
    };
    const actif = async (): Promise<boolean | undefined> => (await store.ligne(T, 'commande_payee'))?.actif;
    expect(await store.connecter(T, { adresse: ici, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null })).toBe('connectee');
    await allumer();
    expect(await store.couper(T, 'débranchée')).toBe(true);
    expect(await actif()).toBe(false);
    expect(await store.couper(T, 'débranchée')).toBe(false);
    // La même adresse rebranchée : rien ne se rallume sans un geste.
    await store.connecter(T, { adresse: ici, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null });
    expect(await actif()).toBe(false);
    await allumer();
    await store.noterRelecture(T, new Date('2026-12-06T12:00:00Z'));
    // Une autre adresse sans débrancher : les lignes s'éteignent et la marque repart du branchement.
    await store.connecter(T, { adresse: `${ici}/autre`, cles: CLES, nom: null, devise: null, email: null, origine: 'console', par: null });
    expect(await actif()).toBe(false);
    expect((await store.boutiquesBranchees()).find((b) => b.tenantId === T)?.relueJusqua).toBeNull();
    // La même adresse, toujours branchée (un rebranchement par « Approuver ») : la ligne reste allumée.
    await allumer();
    await store.connecter(T, { adresse: `${ici}/autre`, cles: CLES, nom: null, devise: null, email: null, origine: 'claude_code', par: null });
    expect(await actif()).toBe(true);
    await pool.query('delete from woocommerce_lignes where tenant_id = $1', [T]);
    await pool.query('delete from woocommerce_boutiques where tenant_id = $1', [T]);
  });

  it('🔴 lot 2 : un événement se réserve UNE fois, même sous deux réceptions simultanées ; libéré, il se reprend', async () => {
    const cle = `woocommerce:${adresse}:commande_payee:${randomUUID()}`;
    const [a, b] = await Promise.all([store.reserverEvenement(T, cle, 'commande_payee'), store.reserverEvenement(T, cle, 'commande_payee')]);
    expect([a, b].sort()).toEqual(['en_cours', 'nouveau']);
    expect(await store.reserverEvenement(AUTRE, cle, 'commande_payee')).toBe('nouveau');
    await store.libererEvenement(T, cle);
    expect(await store.reserverEvenement(T, cle, 'commande_payee')).toBe('nouveau');
    await store.noterIssue(T, cle, 'envoye');
    expect(await store.reserverEvenement(T, cle, 'commande_payee')).toBe('servi');
    await store.libererEvenement(T, cle);
    expect(await store.reserverEvenement(T, cle, 'commande_payee')).toBe('servi');
    expect((await store.compteurs(T, 1)).envoye).toBeGreaterThanOrEqual(1);
  });

  it('🔴 lot 2 : la relecture voit les boutiques branchées de tous les espaces, et sa marque n’avance que vers l’avant', async () => {
    const ici = `${adresse}/relecture`;
    expect(await store.connecter(T, { adresse: ici, cles: CLES, nom: null, devise: 'EUR', email: null, origine: 'console', par: null })).toBe('connectee');
    const vue = (await store.boutiquesBranchees()).find((b) => b.tenantId === T)!;
    expect(vue).toMatchObject({ adresse: ici, cles: CLES, etat: 'connectee', relueJusqua: null });
    await store.noterRelecture(T, new Date('2026-12-06T12:00:00Z'));
    await store.noterRelecture(T, new Date('2026-12-06T11:00:00Z'));
    expect((await store.boutiquesBranchees()).find((b) => b.tenantId === T)?.relueJusqua).toBe(Date.parse('2026-12-06T12:00:00Z'));
    const recue = await store.parReception(vue.reception);
    expect(recue).toMatchObject({ tenantId: T, adresse: ici, etat: 'connectee' });
    expect(typeof recue?.commandesDepuis).toBe('number');
    await store.couper(T, 'débranchée');
    expect((await store.boutiquesBranchees()).some((b) => b.tenantId === T)).toBe(false);
    await pool.query('delete from woocommerce_boutiques where tenant_id = $1', [T]);
  });

});
