import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgEmbeddedSignupStore } from '../../src/account/es-store.pg';

/**
 * LE CRÉDIT OFFERT À L'OUVERTURE DU CHAT DU SITE (2026-12-24), sur une vraie base. Aucun numéro ne prouve ici un vrai client : une
 * offre par espace, quel que soit le canal, et une borne par jour pour toute la plateforme, comptée sous un verrou.
 *
 * ⚠️ Ne PAS le lancer contre une vraie base : la CI monte un Postgres jetable pour ça (job `integration`).
 */
const url = process.env.DATABASE_URL ?? '';
const EURO = 1_000_000;

describe.skipIf(!url)('le crédit offert à l’ouverture du chat du site', () => {
  let pool: Pool;
  let store: PgEmbeddedSignupStore;
  const espaces: string[] = [];
  let n = 0;

  async function espace(widget: { ouvre?: 'site' | 'whatsapp'; actif?: boolean } | null = {}): Promise<string> {
    const t = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-credit-chat') returning id`)).rows[0]!.id;
    espaces.push(t);
    if (widget) {
      await pool.query(
        `insert into widgets (tenant_id, code, nom, phrase, couleur, position, ouvre, actif) values ($1, $2, 'Site', $3, '#25d366', 'bas_droite', $4, $5)`,
        [t, randomBytes(6).toString('hex'), `Bonjour ${++n}`, widget.ouvre ?? 'site', widget.actif ?? true],
      );
    }
    return t;
  }
  async function numeroVerifie(t: string): Promise<number> {
    const id = `itest-credit-chat-${randomBytes(6).toString('hex')}`;
    const affiche = `+33 7 ${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    await store.linkTenant({ tenantId: t, wabaId: `${id}-waba`, phoneNumberId: id, displayPhoneNumber: affiche, verifiedName: null, coexistence: false });
    return store.offrirCredit(t, id);
  }
  const solde = async (t: string) => Number((await pool.query<{ s: string }>('select solde_micro_eur::text as s from agent_credits where tenant_id = $1', [t])).rows[0]?.s ?? 0);
  /** Ce que la journée a déjà donné : la borne est celle de toute la plateforme, donc de toute la base de test. */
  const dejaDonnes = async () => Number((await pool.query<{ n: string }>(
    `select count(*) as n from credits_offerts where phone_number_id like 'chat:%' and offert_le >= date_trunc('day', now(), 'Europe/Paris')`)).rows[0]!.n);

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 8 });
    store = new PgEmbeddedSignupStore(pool, { creditOffertMicroEur: EURO, creditOffertBusinessMicroEur: 10 * EURO });
  });

  afterAll(async () => {
    await pool.query('delete from credits_offerts where tenant_id = any($1::uuid[])', [espaces]);
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 une fois par espace, que le numéro vienne avant ou après', async () => {
    const chatDabord = await espace();
    expect(await store.offrirCreditDuChat(chatDabord, 1000)).toEqual({ offert: EURO, dernierDuJour: false });
    expect(await store.offrirCreditDuChat(chatDabord, 1000)).toEqual({ offert: 0, dernierDuJour: false });
    expect(await numeroVerifie(chatDabord)).toBe(0);
    expect(await solde(chatDabord)).toBe(EURO);

    const numeroDabord = await espace();
    expect(await numeroVerifie(numeroDabord)).toBe(EURO);
    expect((await store.offrirCreditDuChat(numeroDabord, 1000)).offert).toBe(0);
    expect(await solde(numeroDabord)).toBe(EURO);
  });

  it('🔴 la borne du jour : la dernière offre le dit, la suivante est refusée, et reste due le lendemain', async () => {
    const borne = (await dejaDonnes()) + 2;
    const [a, b, c] = [await espace(), await espace(), await espace()];
    expect(await store.offrirCreditDuChat(a, borne)).toEqual({ offert: EURO, dernierDuJour: false });
    expect(await store.offrirCreditDuChat(b, borne)).toEqual({ offert: EURO, dernierDuJour: true });
    expect(await store.offrirCreditDuChat(c, borne)).toEqual({ offert: 0, dernierDuJour: false });
    expect(await solde(c)).toBe(0);
    await pool.query(`update credits_offerts set offert_le = now() - interval '25 hours' where tenant_id = any($1::uuid[])`, [[a, b]]);
    expect((await store.offrirCreditDuChat(c, borne)).offert).toBe(EURO);
  });

  it('🔴 des ouvertures simultanées ne dépassent pas la borne, et un même espace n’est servi qu’une fois', async () => {
    const borne = (await dejaDonnes()) + 2;
    const quatre = await Promise.all([espace(), espace(), espace(), espace()]);
    const rendus = await Promise.all(quatre.map((t) => store.offrirCreditDuChat(t, borne)));
    expect(rendus.filter((r) => r.offert > 0)).toHaveLength(2);
    expect(rendus.filter((r) => r.dernierDuJour)).toHaveLength(1);
    const un = await espace();
    const deux = await Promise.all([store.offrirCreditDuChat(un, 1000), store.offrirCreditDuChat(un, 1000)]);
    expect(deux.map((r) => r.offert).sort()).toEqual([0, EURO]);
    expect(await solde(un)).toBe(EURO);
  });

  it('rien sans un chat ouvert (aucun widget, une bulle WhatsApp, un chat éteint), rien quand l’offre est éteinte', async () => {
    for (const t of [await espace(null), await espace({ ouvre: 'whatsapp' }), await espace({ actif: false })]) {
      expect((await store.offrirCreditDuChat(t, 1000)).offert).toBe(0);
    }
    const ouvert = await espace();
    expect((await store.offrirCreditDuChat(ouvert, 0)).offert).toBe(0);
    const eteint = new PgEmbeddedSignupStore(pool, { creditOffertMicroEur: 0, creditOffertBusinessMicroEur: 0 });
    expect((await eteint.offrirCreditDuChat(ouvert, 1000)).offert).toBe(0);
    // Éteinte, elle ne marque rien : rallumée, elle est toujours due.
    expect((await store.offrirCreditDuChat(ouvert, 1000)).offert).toBe(EURO);
  });

  it('🔴 jamais dans l’espace d’un marchand, dont l’agence tient les crédits (0367)', async () => {
    const agence = await espace(null);
    const id = (await pool.query<{ id: string }>(`insert into agences (tenant_id, nom, plafond_free) values ($1, 'itest-credit-chat', 5) returning id`, [agence])).rows[0]!.id;
    const marchand = await espace();
    await pool.query(`update tenants set agence_id = $2, formule_agence = 'solo', formule_agence_le = now() where id = $1`, [marchand, id]);
    expect((await store.offrirCreditDuChat(marchand, 1000)).offert).toBe(0);
  });
});
