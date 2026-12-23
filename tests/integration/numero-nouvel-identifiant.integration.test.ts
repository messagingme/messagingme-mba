import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgEmbeddedSignupStore, SecondNumeroRefuseError, TenantConflictError } from '../../src/account/es-store.pg';
import { PgNumeroDelieStore } from '../../src/account/numero-delie.pg';

// Ne PAS lancer ce fichier en local contre le DATABASE_URL du .env (CLAUDE.md du dépôt) : la CI monte un Postgres jetable.
const url = process.env.DATABASE_URL ?? '';

/**
 * LE MÊME NUMÉRO SOUS UN NOUVEL IDENTIFIANT META, après une coexistence coupée. Aucune clé étrangère ne pointe
 * `phone_numbers.id` : seule une base prouve que ce qui portait l'ancien identifiant a suivi, et que l'espace voisin non.
 */
describe.skipIf(!url)('numéro revenu sous un nouvel identifiant (Postgres réel)', () => {
  let pool: Pool;
  let es: PgEmbeddedSignupStore;
  let delie: PgNumeroDelieStore;
  let t: string;
  let voisin: string;
  let s: string;
  const espaces: string[] = [];

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    es = new PgEmbeddedSignupStore(pool, { creditOffertMicroEur: 0, creditOffertBusinessMicroEur: 0 });
    delie = new PgNumeroDelieStore(pool);
  });
  afterAll(async () => {
    for (const id of espaces) await pool.query('delete from tenants where id = $1', [id]).catch(() => {});
    await pool.query(`delete from webhook_events where phone_number_id like 'pn-ni-%'`).catch(() => {});
    await pool.end().catch(() => {});
  });

  const lier = (tenantId: string, wabaId: string, phoneNumberId: string, displayPhoneNumber: string | null) =>
    es.linkTenant({ tenantId, wabaId, phoneNumberId, displayPhoneNumber, verifiedName: 'Maison', coexistence: true });
  const numeros = async (id: string) => (await pool.query<{ id: string; waba_id: string; delie_le: Date | null; status: string | null; hubspot_connected: boolean }>(
    'select id, waba_id, delie_le, status, hubspot_connected from phone_numbers where tenant_id = $1', [id],
  )).rows;

  beforeEach(async () => {
    s = randomUUID().slice(0, 8);
    const creer = async (nom: string) => (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    t = await creer('itest-ni');
    voisin = await creer('itest-ni-voisin');
    espaces.push(t, voisin);
    await lier(t, `w-ni-a-${s}`, `pn-ni-a-${s}`, '+33500000201');
    await lier(voisin, `w-ni-v-${s}`, `pn-ni-v-${s}`, '+33500000299');
    await es.saveCredentials(`w-ni-a-${s}`, t, 'chiffre-ancien', null);
    await pool.query(`update phone_numbers set status = 'CONNECTED', hubspot_connected = true where tenant_id = $1`, [t]);
  });

  it('🔴 à la PREMIÈRE liaison, l’anglais cède à la langue du pays du numéro, pour les seuls administrateurs de cet espace', async () => {
    const espace = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-ni-langue') returning id`)).rows[0]!.id;
    espaces.push(espace);
    const personne = async (nom: string, langue: string, role: string, ou: string[]) => {
      const email = `itest-ni-${nom}-${s}@exemple.test`;
      const id = (await pool.query<{ id: string }>('insert into identities (email, langue) values ($1, $2) returning id', [email, langue])).rows[0]!.id;
      for (const e of ou) await pool.query('insert into users (tenant_id, identity_id, email, role) values ($1, $2, $3, $4)', [e, id, email, role]);
      return id;
    };
    const ids = {
      admin: await personne('admin', 'en', 'admin', [espace]),
      italien: await personne('italien', 'it', 'admin', [espace]),
      agent: await personne('agent', 'en', 'agent', [espace]),
      partage: await personne('partage', 'en', 'admin', [espace, voisin]),
      voisine: await personne('voisine', 'en', 'admin', [voisin]),
    };
    const langues = async () => Object.fromEntries((await pool.query<{ id: string; langue: string }>(
      'select id, langue from identities where id = any($1::uuid[])', [Object.values(ids)])).rows.map((r) => [Object.entries(ids).find(([, id]) => id === r.id)![0], r.langue]));
    try {
      await lier(espace, `w-ni-l-${s}`, `pn-ni-l-${s}`, '+49 1512 3456789');
      expect(await langues()).toEqual({ admin: 'de', italien: 'it', agent: 'en', partage: 'en', voisine: 'en' });
      // Revenue à l'anglais dans « Mon compte », la personne y reste : une reconnexion ne repasse pas dessus.
      await pool.query(`update identities set langue = 'en' where id = $1`, [ids.admin]);
      await lier(espace, `w-ni-l-${s}`, `pn-ni-l-${s}`, '+49 1512 3456789');
      expect((await langues()).admin).toBe('en');
      // Même après une déconnexion, qui efface la ligne du numéro : le journal garde la première connexion.
      await pool.query(`insert into audit_log (tenant_id, action, target_kind, target_id) values ($1::uuid, 'numero.connecte', 'tenant', $1::text)`, [espace]);
      await pool.query('delete from phone_numbers where tenant_id = $1', [espace]);
      await lier(espace, `w-ni-l-${s}`, `pn-ni-l-${s}`, '+49 1512 3456789');
      expect((await langues()).admin).toBe('en');
    } finally {
      await pool.query('delete from users where identity_id = any($1::uuid[])', [Object.values(ids)]);
      await pool.query('delete from identities where id = any($1::uuid[])', [Object.values(ids)]);
    }
  });

  it('🔴 un numéro fourni par nous ne dit rien de la langue du client', async () => {
    const espace = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-ni-fourni') returning id`)).rows[0]!.id;
    espaces.push(espace);
    const email = `itest-ni-fourni-${s}@exemple.test`;
    const id = (await pool.query<{ id: string }>(`insert into identities (email, langue) values ($1, 'en') returning id`, [email])).rows[0]!.id;
    const numero = `3399${String(Date.now()).slice(-7)}`;
    try {
      await pool.query(`insert into users (tenant_id, identity_id, email, role) values ($1, $2, $3, 'admin')`, [espace, id, email]);
      await pool.query(`insert into numeros_fournis (numero, didww_did_id, statut, tenant_id, attribue_le) values ($1, $2, 'attribue', $3, now())`, [numero, `did-ni-${s}`, espace]);
      await lier(espace, `w-ni-f-${s}`, `pn-ni-f-${s}`, `+${numero}`);
      expect((await pool.query<{ langue: string }>('select langue from identities where id = $1', [id])).rows[0]!.langue).toBe('en');
    } finally {
      await pool.query('delete from numeros_fournis where numero = $1', [numero]);
      await pool.query('delete from users where identity_id = $1', [id]);
      await pool.query('delete from identities where id = $1', [id]);
    }
  });

  it('🔴 coupé puis rendu sous un autre identifiant : la ligne et ce qui la citait suivent, le voisin ne bouge pas', async () => {
    const [ancien, neuf] = [`pn-ni-a-${s}`, `pn-ni-b-${s}`];
    for (const [espace, pn] of [[t, ancien], [voisin, `pn-ni-v-${s}`]] as const) {
      await pool.query(
        `insert into campaigns (tenant_id, phone_number_id, name, category, template_name, template_language, status, param_mapping, channel)
         values ($1, $2, 'itest-ni', 'marketing', 'tpl', 'fr', 'running', '[]'::jsonb, 'whatsapp')`, [espace, pn]);
      await pool.query(`insert into conversations (tenant_id, wa_id) values ($1, '33600000201')`, [espace]);
      await pool.query(`insert into webhook_events (meta_message_id, payload, phone_number_id) values ($1, '{"from":"33600000201"}'::jsonb, $2)`, [`m-${pn}`, pn]);
      await pool.query(
        `insert into budget_meta_reservations (tenant_id, phone_number_id, pays, categorie, montant_micro_eur, mois) values ($1, $2, 'FR', 'service', 0, '2026-12')`, [espace, pn]);
      await pool.query(`insert into mba_liste (tenant_id, wa_id, phone_number_id, entree_id) values ($1, '33600000201', $2, 'e1')`, [espace, pn]);
      await pool.query(`insert into tenant_settings (tenant_id, mba_enabled, repondeur_mode) values ($1, true, 'mba')
        on conflict (tenant_id) do update set mba_enabled = true, repondeur_mode = 'mba'`, [espace]);
    }
    // La demande d'historique de l'ancien compte (0365) tient au numéro par une clé étrangère.
    await pool.query('insert into whatsapp_historiques (phone_number_id, tenant_id) values ($1, $2)', [ancien, t]);
    await delie.couperCoexistence(t, null);

    // Meta rend le numéro avec ses espaces : c'est le même.
    expect(await lier(t, `w-ni-b-${s}`, neuf, '+33 5 00 00 02 01')).toBe(true);
    // Toujours délié tant que le jeton neuf n'est pas gardé : rien ne part avec l'ancien.
    expect(await numeros(t)).toEqual([{ id: neuf, waba_id: `w-ni-b-${s}`, delie_le: expect.any(Date), status: null, hubspot_connected: true }]);
    // L'ancien compte et son jeton sont partis : l'espace n'a plus qu'un compte.
    expect((await pool.query('select id from waba where tenant_id = $1', [t])).rows).toEqual([{ id: `w-ni-b-${s}` }]);
    expect(await es.getCredentialsByWaba(`w-ni-a-${s}`)).toBeNull();

    await es.saveCredentials(`w-ni-b-${s}`, t, 'chiffre-neuf', null);
    expect(await delie.leverCoupure(t)).toBe(true);

    const compte = async (sql: string, p: unknown[]) => (await pool.query(sql, p)).rowCount;
    for (const table of ['campaigns', 'budget_meta_reservations']) {
      expect(await compte(`select 1 from ${table} where tenant_id = $1 and phone_number_id = $2`, [t, neuf]), table).toBe(1);
      expect(await compte(`select 1 from ${table} where tenant_id = $1 and phone_number_id = $2`, [voisin, `pn-ni-v-${s}`]), table).toBe(1);
    }
    expect(await compte('select 1 from webhook_events where phone_number_id = $1', [neuf])).toBe(1);
    expect(await compte('select 1 from webhook_events where phone_number_id = $1', [`pn-ni-v-${s}`])).toBe(1);
    expect(await compte('select 1 from conversations where tenant_id = $1', [t])).toBe(1);
    // 🔴 La levée ne relance pas la campagne : ses modèles peuvent manquer au nouveau compte. C'est au client de le faire.
    expect((await pool.query('select status, pause_reason from campaigns where tenant_id = $1', [t])).rows).toEqual([{ status: 'paused', pause_reason: null }]);
    // L'agent de Meta restait sur l'ancien compte.
    const reglages = async (id: string) => (await pool.query('select mba_enabled, repondeur_mode from tenant_settings where tenant_id = $1', [id])).rows[0];
    expect(await reglages(t)).toEqual({ mba_enabled: false, repondeur_mode: 'equipe' });
    expect(await reglages(voisin)).toEqual({ mba_enabled: true, repondeur_mode: 'mba' });
    expect(await compte('select 1 from mba_liste where tenant_id = $1', [t])).toBe(0);
    expect(await compte('select 1 from mba_liste where tenant_id = $1', [voisin])).toBe(1);

    // Rejouer la fenêtre est sans effet.
    expect(await lier(t, `w-ni-b-${s}`, neuf, '+33500000201')).toBe(true);
    expect(await numeros(t)).toHaveLength(1);
  });

  it('🔴 refusé, sans rien écrire : pas de coupure, un autre numéro, un numéro illisible, une ligne de crédit en cours', async () => {
    const avant = await numeros(t);
    await expect(lier(t, `w-ni-c-${s}`, `pn-ni-c-${s}`, '+33500000201')).rejects.toBeInstanceOf(SecondNumeroRefuseError);
    expect(await numeros(t)).toEqual(avant);

    await delie.couperCoexistence(t, null);
    const coupe = await numeros(t);
    for (const affiche of ['+33500000202', null, '']) {
      await expect(lier(t, `w-ni-c-${s}`, `pn-ni-c-${s}`, affiche), String(affiche))
        .rejects.toMatchObject({ name: 'SecondNumeroRefuseError', actuel: { affiche: '+33500000201', coupe: true } });
    }
    await pool.query(`insert into lignes_credit_whatsapp (tenant_id, phone_number_id, waba_id, origine) values ($1, $2, $3, 'ops')`, [t, `pn-ni-a-${s}`, `w-ni-a-${s}`]);
    await expect(lier(t, `w-ni-c-${s}`, `pn-ni-c-${s}`, '+33500000201')).rejects.toBeInstanceOf(SecondNumeroRefuseError);
    expect(await numeros(t)).toEqual(coupe);
    expect((await pool.query('select id from waba where id = $1', [`w-ni-c-${s}`])).rows).toEqual([]);
  });

  it('🔴 un identifiant ou un compte déjà pris par un autre espace reste refusé, l’espace intact', async () => {
    await delie.couperCoexistence(t, null);
    const coupe = await numeros(t);
    await expect(lier(t, `w-ni-d-${s}`, `pn-ni-v-${s}`, '+33500000201')).rejects.toBeInstanceOf(TenantConflictError);
    await expect(lier(t, `w-ni-v-${s}`, `pn-ni-d-${s}`, '+33500000201')).rejects.toBeInstanceOf(TenantConflictError);
    expect(await numeros(t)).toEqual(coupe);
    expect(await numeros(voisin)).toHaveLength(1);
  });
});
