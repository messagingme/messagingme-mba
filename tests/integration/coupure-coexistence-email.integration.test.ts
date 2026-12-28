import '../../src/charger-env';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgNumeroDelieStore } from '../../src/account/numero-delie.pg';
import { creerEmetteurEmails } from '../../src/emails-produit/emission';
import { PgEmailsProduitStore } from '../../src/emails-produit/store.pg';
import { balayerCoupures, direLaCoupure, PgCoupuresADire, type AvisDeCoupure } from '../../src/emails-produit/coupure-coexistence';
import { traiterCoupuresCoexistence } from '../../src/webhooks/coupures-coexistence';

/**
 * QUELLE COUPURE EST À DIRE, sur une vraie base, composée comme le worker : l'étape du webhook, le store du numéro, le journal
 * des e-mails et le balayage. Le temps passe en vieillissant la coupure ET les e-mails déjà nés, du même nombre de minutes.
 *
 * ⚠️ CI SEULEMENT : le `DATABASE_URL` local est l'ancienne production.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('l’e-mail d’une coexistence coupée par Meta', () => {
  let pool: Pool;
  let numeros: PgNumeroDelieStore;
  let emails: PgEmailsProduitStore;
  let coupures: PgCoupuresADire;
  let crees: string[] = [];
  let identites: string[] = [];
  let t1 = '';
  let t2 = '';

  const admin = async (tenant: string) => {
    const id = (await pool.query<{ id: string }>('insert into identities (email) values ($1) returning id', [`itest-coupure-${randomUUID()}@example.test`])).rows[0]!.id;
    identites.push(id);
    await pool.query(
      `insert into users (tenant_id, email, role, identity_id, last_login_at) values ($1, (select email from identities where id = $2), 'admin', $2, now())`,
      [tenant, id],
    );
  };
  const espace = async (): Promise<string> => {
    const id = (await pool.query<{ id: string }>("insert into tenants (name) values ('itest-coupure-email') returning id")).rows[0]!.id;
    crees.push(id);
    await pool.query('insert into waba (id, tenant_id) values ($1, $2)', [`waba-${id}`, id]);
    await pool.query("insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, coexistence) values ($1, $2, $3, '+33500000077', true)", [`pn-${id}`, id, `waba-${id}`]);
    await admin(id);
    return id;
  };

  const emetteur = creerEmetteurEmails({
    adminsConnectes: (t) => emails.adminsConnectes(t), reserver: (r) => emails.reserver(r), fuseau: async () => 'Europe/Paris', enfiler: async () => {},
  });
  const avis: AvisDeCoupure = {
    // Le balayage parcourt tous les espaces : seuls ceux de ce fichier reçoivent un e-mail.
    emettre: async (e) => (crees.includes(e.tenantId) ? emetteur.emettre(e) : { destinataires: 0, reserves: 0 }),
    pageNumero: 'https://console.test/connecter-whatsapp',
  };
  /** Meta l'annonce : l'étape du webhook, sur les vrais stores. */
  const annonce = (tenant: string, evenement: string, raison: string | null = null) => traiterCoupuresCoexistence(
    [{ comptes: [`waba-${tenant}`], evenement, raison, valeur: {} }],
    {
      espaceDuCompte: async () => tenant,
      couperCoexistence: (t, r) => numeros.couperCoexistence(t, r),
      leverCoupure: (t) => numeros.leverCoupure(t),
      prevenir: async (t, c, r) => { await direLaCoupure(avis, t, c, r); },
      finiChezMeta: async () => {},
    },
  );
  const passer = () => balayerCoupures({ ...avis, coupures, adminsConnectes: (t) => emails.adminsConnectes(t) });
  const attendre = async (tenant: string, minutes: number) => {
    await pool.query('update phone_numbers set coexistence_coupee_le = coexistence_coupee_le - make_interval(mins => $2) where tenant_id = $1', [tenant, minutes]);
    await pool.query('update emails_produit_envois set cree_le = cree_le - make_interval(mins => $2) where tenant_id = $1', [tenant, minutes]);
  };
  const recus = async (tenant: string) => (await pool.query<{ cause: string }>(
    "select variables->>'cause' as cause from emails_produit_envois where tenant_id = $1 and cle = 'coexistence_coupee' order by cree_le", [tenant],
  )).rows.map((l) => l.cause);

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 });
    numeros = new PgNumeroDelieStore(pool);
    emails = new PgEmailsProduitStore(pool);
    coupures = new PgCoupuresADire(pool);
  });
  const nettoyer = async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    await pool.query('delete from identities where id = any($1::uuid[])', [identites]);
    crees = [];
    identites = [];
  };
  beforeEach(async () => { await nettoyer(); t1 = await espace(); t2 = await espace(); });
  afterAll(async () => { await nettoyer(); await pool.end(); });

  it('🔴 un compte parti : rien au moment même ni à 29 minutes, un e-mail à 31, et un seul ; l’espace d’à côté, rien', async () => {
    await annonce(t1, 'ACCOUNT_OFFBOARDED');
    await passer();
    expect(await recus(t1)).toEqual([]);
    await attendre(t1, 29);
    await passer();
    expect(await recus(t1)).toEqual([]);
    await attendre(t1, 2);
    expect(await passer()).toBe(1);
    expect(await passer()).toBe(0);
    expect(await recus(t1)).toEqual(['INCONNUE']);
    expect(await recus(t2)).toEqual([]);
    // L'e-mail de l'un ne tait pas la coupure de l'autre.
    await annonce(t2, 'ACCOUNT_OFFBOARDED');
    await attendre(t2, 31);
    expect(await passer()).toBe(1);
    expect([(await recus(t1)).length, (await recus(t2)).length]).toEqual([1, 1]);
  });

  it('🔴 la raison que Meta a donnée part avec l’e-mail', async () => {
    await annonce(t1, 'ACCOUNT_OFFBOARDED', 'BUSINESS_DOWNGRADE');
    await attendre(t1, 31);
    await passer();
    expect(await recus(t1)).toEqual(['BUSINESS_DOWNGRADE']);
  });

  it('🔴 revenu avant trente minutes : aucun e-mail ; recoupé et resté coupé, un seul ; une seconde coupure, un second', async () => {
    await annonce(t1, 'ACCOUNT_OFFBOARDED');
    await attendre(t1, 20);
    await annonce(t1, 'ACCOUNT_RECONNECTED');
    await attendre(t1, 20);
    await passer();
    expect(await recus(t1)).toEqual([]);
    await annonce(t1, 'ACCOUNT_OFFBOARDED');
    await passer();
    expect(await recus(t1)).toEqual([]);
    await attendre(t1, 31);
    await passer();
    expect(await recus(t1)).toHaveLength(1);
    await attendre(t1, 10);
    await annonce(t1, 'ACCOUNT_RECONNECTED');
    await annonce(t1, 'ACCOUNT_OFFBOARDED');
    await passer();
    expect(await recus(t1)).toHaveLength(1);
    await attendre(t1, 31);
    await passer();
    expect(await recus(t1)).toHaveLength(2);
  });

  it('🔴 PARTNER_REMOVED prévient tout de suite, et le balayage ne le redit pas, même à l’administrateur arrivé depuis', async () => {
    await annonce(t1, 'PARTNER_REMOVED', 'PRIMARY_INACTIVITY');
    expect(await recus(t1)).toEqual(['PRIMARY_INACTIVITY']);
    await admin(t1);
    await attendre(t1, 31);
    expect(await passer()).toBe(0);
    expect(await recus(t1)).toHaveLength(1);
  });

  it('🔴 un compte parti, puis l’accès retiré : un seul e-mail, que le retrait vienne avant les trente minutes ou après', async () => {
    await annonce(t1, 'ACCOUNT_OFFBOARDED');
    await attendre(t1, 5);
    await annonce(t1, 'PARTNER_REMOVED', 'PRIMARY_INACTIVITY');
    expect(await recus(t1)).toHaveLength(1);
    await attendre(t1, 31);
    await passer();
    expect(await recus(t1)).toHaveLength(1);
    await annonce(t2, 'ACCOUNT_OFFBOARDED');
    await attendre(t2, 31);
    await passer();
    await annonce(t2, 'PARTNER_REMOVED', 'PRIMARY_INACTIVITY');
    expect(await recus(t2)).toEqual(['INCONNUE']);
  });

  it('🔴 rien au-delà de vingt-quatre heures', async () => {
    await annonce(t1, 'ACCOUNT_OFFBOARDED');
    await attendre(t1, 24 * 60 + 1);
    await passer();
    expect(await recus(t1)).toEqual([]);
    await annonce(t2, 'ACCOUNT_OFFBOARDED');
    await attendre(t2, 24 * 60 - 1);
    await passer();
    expect(await recus(t2)).toHaveLength(1);
  });

  it('🔴 un espace verrouillé et celui d’un marchand ne sont pas à dire, ni un numéro sorti de la coexistence', async () => {
    const aDire = async () => (await coupures.aDire(30 * 60_000, 24 * 60 * 60_000)).filter((c) => crees.includes(c.tenantId)).map((c) => c.tenantId);
    await annonce(t1, 'ACCOUNT_OFFBOARDED');
    await attendre(t1, 31);
    expect(await aDire()).toEqual([t1]);
    await pool.query("update tenants set status = 'locked' where id = $1", [t1]);
    expect(await aDire()).toEqual([]);
    await pool.query("update tenants set status = 'active' where id = $1", [t1]);
    await pool.query('update phone_numbers set coexistence = false where tenant_id = $1', [t1]);
    expect(await aDire()).toEqual([]);
    await pool.query('update phone_numbers set coexistence = true where tenant_id = $1', [t1]);
    const agence = (await pool.query<{ id: string }>("insert into agences (tenant_id, nom) values ($1, 'Agence') returning id", [t2])).rows[0]!.id;
    await pool.query("update tenants set agence_id = $2, formule_agence = 'pro', formule_agence_le = now() where id = $1", [t1, agence]);
    expect(await aDire()).toEqual([]);
    // Le marchand part avant son agence.
    await pool.query('delete from tenants where id = $1', [t1]);
  });
});
