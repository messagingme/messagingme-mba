import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore } from '../../src/crm/contact-store.pg';

/**
 * LE CONSENTEMENT DES FICHES QUE LE OUI DE `set_contacts_consent` RELIT (B10, livraison 7g-4) : `consentementsDesFiches`
 * rend le statut des fiches VIVANTES de l'espace parmi celles désignées, par le sélecteur de l'action en masse. 🔴 Une fiche
 * supprimée ou d'un autre espace n'est jamais rendue, même nommée par son identifiant : le oui ne la compte pas, et
 * l'écriture de l'action en masse (`applyEditsMany`) ne la touche pas. Jamais joué en local (le DATABASE_URL local pointe
 * l'ancienne production) : joué par le job `integration`, et avant le push sur le banc PGlite.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('consentement en masse : les fiches que le oui relit', () => {
  let pool: Pool;
  let tenantId: string;
  let autreTenantId: string;
  let store: PgContactStore;
  const ids: Record<string, string> = {};

  const poser = async (tenant: string, phone: string, statut: 'unknown' | 'opted_in' | 'opted_out'): Promise<string> => {
    const id = (await store.upsertByPhoneReturningId({ tenantId: tenant, phoneE164: phone, profileName: phone, fields: {}, optInStatus: 'unknown', tags: [] })).id;
    await pool.query('update contacts set opt_in_status = $2 where id = $1', [id, statut]);
    return id;
  };

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-consentement-masse') returning id`)).rows[0]!.id;
    autreTenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-consentement-masse-autre') returning id`)).rows[0]!.id;
    store = new PgContactStore(pool);
    ids.abonne = await poser(tenantId, '+33600000701', 'opted_in');
    ids.inconnu = await poser(tenantId, '+33600000702', 'unknown');
    ids.stop = await poser(tenantId, '+33600000703', 'opted_out');
    ids.supprimee = await poser(tenantId, '+33600000704', 'opted_in');
    await pool.query('update contacts set deleted_at = now() where id = $1', [ids.supprimee]);
    ids.voisine = await poser(autreTenantId, '+33600000705', 'unknown');
  });

  afterAll(async () => {
    if (tenantId) await pool.query('delete from tenants where id = $1', [tenantId]);
    if (autreTenantId) await pool.query('delete from tenants where id = $1', [autreTenantId]);
    await pool.end();
  });

  it('🔴 le statut des seules fiches vivantes de l’espace : ni la supprimée, ni celle d’un autre espace', async () => {
    const lus = await store.consentementsDesFiches(tenantId, [ids.abonne!, ids.inconnu!, ids.stop!, ids.supprimee!, ids.voisine!]);
    expect(new Map(lus.map((f) => [f.id, f.statut]))).toEqual(new Map([
      [ids.abonne!, 'opted_in'], [ids.inconnu!, 'unknown'], [ids.stop!, 'opted_out'],
    ]));
  });

  it('une liste vide, ou qui ne désigne rien de l’espace, rend une liste vide', async () => {
    expect(await store.consentementsDesFiches(tenantId, [])).toEqual([]);
    expect(await store.consentementsDesFiches(tenantId, [ids.voisine!, ids.supprimee!])).toEqual([]);
  });

  it('🔴 l’écriture que le clic fait ne touche que ces fiches, et garde le STOP', async () => {
    const r = await store.applyEditsMany(tenantId, { ids: [ids.inconnu!, ids.stop!, ids.voisine!] }, { setOptIn: 'opted_in' });
    expect(r).toEqual({ affected: 1, stopsGardes: 1 });
    const apres = new Map((await store.consentementsDesFiches(tenantId, [ids.inconnu!, ids.stop!])).map((f) => [f.id, f.statut]));
    expect(apres).toEqual(new Map([[ids.inconnu!, 'opted_in'], [ids.stop!, 'opted_out']]));
    const voisine = await pool.query<{ opt_in_status: string }>('select opt_in_status from contacts where id = $1', [ids.voisine]);
    expect(voisine.rows[0]!.opt_in_status).toBe('unknown');
  });
});
