import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgAuditStore } from '../../src/audit/store.pg';

/**
 * 🔴 LE CERTIFICAT D'EFFACEMENT (décision de Julien du 2026-12-09, plan
 * `docs/superpowers/plans/2026-12-09-certificat-effacement.md`), sur une vraie base : la purge écrit son numéro
 * d'effacement à côté de l'empreinte du numéro et le rend ; la ligne du journal qui le porte se retrouve depuis le numéro ;
 * le numéro n'est plus dans aucune table que la purge vide ; un numéro jamais effacé n'a pas de certificat.
 *
 * ⚠️ Ne PAS le lancer en local : le `DATABASE_URL` du `.env` local pointe sur une base de production. La CI monte un
 * Postgres jetable pour ça (job `integration`), et le banc PGlite le joue sans base.
 */
const url = process.env.DATABASE_URL ?? '';
const NUMERO = '+33699970001';
const CHIFFRES = NUMERO.slice(1);

describe.skipIf(!url)('le certificat d’effacement', () => {
  let pool: Pool;
  let t = '';
  let store: PgContactStore;
  let audit: PgAuditStore;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgContactStore(pool);
    audit = new PgAuditStore(pool);
    t = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-certificat') returning id`)).rows[0]!.id;
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  it('🔴 relie le numéro à la ligne du journal qui l’a effacé, et ne le trouve plus nulle part', async () => {
    const contactId = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, opt_in_status) values ($1, $2, 'opted_out') returning id`, [t, NUMERO],
    )).rows[0]!.id;
    await pool.query(`insert into conversations (tenant_id, wa_id, last_message_at) values ($1, $2, now())`, [t, CHIFFRES]);

    // Avant : le numéro est là, et il n'a pas de certificat.
    const avant = await store.certificatEffacement(t, NUMERO);
    expect(avant.efface).toBe(false);
    expect(avant.presences.find((p) => p.table === 'contacts')?.lignes).toBe(1);
    expect(avant.presences.find((p) => p.table === 'conversations')?.lignes).toBe(1);

    const bilan = await store.purgeMany(t, [contactId]);
    expect(bilan.effacement).toMatch(/^[0-9a-f-]{36}$/);
    // La ligne que la route écrit après la purge, avec le numéro d'effacement rendu.
    await audit.record(t, { userId: null, email: 'admin@client.fr' }, 'contact.purged', { kind: 'contact', id: contactId }, {
      lot: 1, effacement: bilan.effacement,
    });

    const c = await store.certificatEffacement(t, NUMERO);
    expect(c.efface).toBe(true);
    expect(c.effaceLe).toBeInstanceOf(Date);
    expect(c.effacement).toBe(bilan.effacement);
    expect(c.journal).toMatchObject({ action: 'contact.purged', contacts: 1 });
    const ligne = (await pool.query<{ id: string }>(
      `select id::text as id from audit_log where tenant_id = $1 and action = 'contact.purged'`, [t],
    )).rows[0]!;
    expect(c.journal?.id).toBe(ligne.id);
    // Toutes les tables que la purge vide : zéro ligne pour ce numéro.
    expect(c.presences.length).toBeGreaterThan(5);
    expect(c.presences.filter((p) => p.lignes > 0)).toEqual([]);
    // Il avait dit STOP : la liste de refus le garde, sous son empreinte.
    expect(c.stopGarde).toBe(true);
  });

  it('un numéro jamais effacé dans cet espace n’a pas de certificat', async () => {
    const c = await store.certificatEffacement(t, '+33699970099');
    expect(c).toMatchObject({ efface: false, effaceLe: null, effacement: null, journal: null, stopGarde: false });
  });

  it('🔴 le certificat est propre à l’espace : le même numéro dans un autre espace n’y est pas effacé', async () => {
    const autre = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-certificat-autre') returning id`)).rows[0]!.id;
    try {
      expect((await store.certificatEffacement(autre, NUMERO)).efface).toBe(false);
    } finally {
      await pool.query('delete from tenants where id = $1', [autre]);
    }
  });
});
