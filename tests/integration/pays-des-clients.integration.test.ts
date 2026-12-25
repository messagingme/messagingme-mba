import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { pgSsl } from '../../src/db/ssl';
import { paysDepuisNumeros, PgPaysDesClients } from '../../src/account/pays-des-clients.pg';

/**
 * LES PAYS DU GLOBE DE LA VITRINE, SUR UNE VRAIE BASE : quel numéro allume un pays, et lequel non. La base est partagée
 * par toute la suite, donc chaque cas prend un pays que personne d'autre n'y emploie.
 *
 * ⚠️ CI SEULEMENT : le `DATABASE_URL` local n'est pas une base jetable.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('les pays des clients', () => {
  let pool: Pool;
  const espaces: string[] = [];
  const fournis: string[] = [];

  /** Un espace, ses membres et son numéro ; `delie` et `le` posent les dates du numéro. */
  const espace = async (numero: string, membres: { email: string; desactive?: boolean; invite?: boolean }[], o: { delie?: boolean; le?: Date } = {}): Promise<void> => {
    const t = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-globe') returning id`)).rows[0]!.id;
    espaces.push(t);
    for (const m of membres) {
      await pool.query(
        `insert into users (tenant_id, email, password_hash, role, disabled_at, invitation_en_attente) values ($1, $2, 'x', 'admin', $3, $4)`,
        [t, `${randomUUID()}${m.email}`, m.desactive ? new Date() : null, m.invite ?? false],
      );
    }
    const waba = `itest-globe-${randomUUID()}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [waba, t]);
    await pool.query(
      `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, delie_le, created_at) values ($1, $2, $3, $4, $5, $6)`,
      [`pn-${randomUUID()}`, t, waba, numero, o.delie ? new Date() : null, o.le ?? new Date()],
    );
  };
  const allumes = async (): Promise<string[]> => (await new PgPaysDesClients(pool).lire()).pays.map((p) => p.iso);

  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 }); });
  afterAll(async () => {
    if (fournis.length) await pool.query('delete from numeros_fournis where numero = any($1)', [fournis]);
    if (espaces.length) await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('un numéro relié d’un client allume son pays, et le plus récent est le dernier arrivé', async () => {
    await espace('+354 611 1234', [{ email: '@client.example' }], { le: new Date('2099-01-01') });
    await espace('+356 9696 1234', [{ email: '@client.example' }], { le: new Date('2099-01-02') });
    const vus = await new PgPaysDesClients(pool).lire();
    expect(vus.pays).toEqual(expect.arrayContaining([{ iso: 'IS', indicatif: '354' }, { iso: 'MT', indicatif: '356' }]));
    expect(vus.dernier).toBe('MT');
  });

  it('un client dont l’équipe est aussi membre reste un client', async () => {
    await espace('+370 612 34567', [{ email: '@messagingme.fr' }, { email: '@client.example' }]);
    expect(await allumes()).toContain('LT');
  });

  it('🔴 un numéro délié, un espace de l’équipe, un client seulement invité ou désactivé et un numéro que nous fournissons n’allument rien', async () => {
    await espace('+371 2123 4567', [{ email: '@client.example' }], { delie: true });
    await espace('+372 5123 4567', [{ email: '@messagingme.fr' }]);
    await espace('+373 621 12 345', [{ email: '@MessagingMe.fr' }, { email: '@client.example', invite: true }, { email: '@client.example', desactive: true }]);
    await espace('+374 77 123456', [{ email: '@client.example' }]);
    fournis.push('37477123456');
    await pool.query(`insert into numeros_fournis (numero, didww_did_id) values ('37477123456', $1)`, [`itest-${randomUUID()}`]);
    // Chacun de ces numéros a bien un pays : sinon il n'allumerait rien de toute façon, et ce test ne prouverait rien.
    expect(paysDepuisNumeros(['+371 2123 4567', '+372 5123 4567', '+373 621 12 345', '+374 77 123456']).pays.map((p) => p.iso)).toEqual(['LV', 'EE', 'MD', 'AM']);
    const vus = await allumes();
    for (const iso of ['LV', 'EE', 'MD', 'AM']) expect(vus, iso).not.toContain(iso);
  });
});
