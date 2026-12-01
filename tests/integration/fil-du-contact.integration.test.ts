import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgSignauxStore } from '../../src/signaux/store.pg';
import { PgContactHistoryStore } from '../../src/crm/contact-history.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE FIL DE CHAQUE CONTACT (`filsDesContacts`), celui que désigne le champ `lien_conversation` de la fiche, contre un
 * VRAI Postgres (plan `docs/superpowers/plans/2026-12-01-lien-conversation.md`, tâche 2).
 *
 * ⚠️ Jamais joué en local (le `DATABASE_URL` local pointe l'ancienne production) : joué par le job `integration`.
 */
describe.skipIf(!url)('le fil de chaque contact (Postgres)', () => {
  let pool: Pool;
  let store: PgContactStore;
  let tenantId: string;
  let autreTenantId: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    store = new PgContactStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-fil-contact') returning id`)).rows[0]!.id;
    autreTenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-fil-contact-autre') returning id`)).rows[0]!.id;
  });
  afterAll(async () => {
    for (const t of [tenantId, autreTenantId]) if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  const contact = async (t: string, phone: string | null, bsuid: string | null = null): Promise<string> =>
    (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, bsuid) values ($1, $2, $3) returning id`, [t, phone, bsuid],
    )).rows[0]!.id;
  const fil = async (t: string, waId: string, contactId: string | null, il = '2026-12-01T10:00:00Z'): Promise<string> =>
    (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, contact_id, last_message_at) values ($1, $2, $3, $4) returning id`,
      [t, waId, contactId, il],
    )).rows[0]!.id;

  it('le fil rattaché par contact_id', async () => {
    const c = await contact(tenantId, '+33600200001');
    const f = await fil(tenantId, '33600200001', c);
    expect((await store.filsDesContacts(tenantId, [c])).get(c)).toBe(f);
  });

  it('🔴 un fil créé avant la fiche (contact_id nul) se retrouve par son wa_id', async () => {
    const f = await fil(tenantId, '33600200002', null);
    const c = await contact(tenantId, '+33600200002');
    expect((await store.filsDesContacts(tenantId, [c])).get(c)).toBe(f);
  });

  it('🔴 le fil d’un AUTRE espace au même numéro n’est jamais rendu', async () => {
    const c = await contact(tenantId, '+33600200003');
    await fil(autreTenantId, '33600200003', null);
    expect((await store.filsDesContacts(tenantId, [c])).has(c)).toBe(false);
  });

  it('deux fils (numéro et BSUID) : le plus récent', async () => {
    const c = await contact(tenantId, '+33600200004', 'FR.bsuid-fil-4');
    await fil(tenantId, '33600200004', c, '2026-11-01T10:00:00Z');
    const recent = await fil(tenantId, 'FR.bsuid-fil-4', null, '2026-12-01T10:00:00Z');
    expect((await store.filsDesContacts(tenantId, [c])).get(c)).toBe(recent);
  });

  it('🔴 les variables d’envoi portent le lien du fil, dans son espace ; sans fil, rien', async () => {
    const c = await contact(tenantId, '+33600200006');
    expect((await store.getResolvableByPhone(tenantId, '33600200006'))?.lien_conversation).toBeNull();
    const f = await fil(tenantId, '33600200006', c);
    await fil(autreTenantId, '33600200006', null);
    const lien = (await store.getResolvableByPhone(tenantId, '33600200006'))?.lien_conversation ?? '';
    expect(lien.endsWith(`/inbox?c=${f}&e=${tenantId}`), lien).toBe(true);
  });

  it('🔴 la fiche des webhooks (`PgSignauxStore`) porte le lien du fil, par wa_id comme par identifiant', async () => {
    const signaux = new PgSignauxStore(pool);
    const c = await contact(tenantId, '+33600200007');
    expect((await signaux.ficheParId(tenantId, c))?.conversationUrl).toBeNull();
    const f = await fil(tenantId, '33600200007', null);
    await fil(autreTenantId, '33600200007', null, '2026-12-02T10:00:00Z');
    const attendu = `/inbox?c=${f}&e=${tenantId}`;
    expect((await signaux.ficheParId(tenantId, c))?.conversationUrl?.endsWith(attendu)).toBe(true);
    expect((await signaux.ficheParWaId(tenantId, '33600200007'))?.conversationUrl?.endsWith(attendu)).toBe(true);
  });

  it('🔴 l’export ne cherche le fil que sur demande, et le rend dans son espace', async () => {
    const c = await contact(tenantId, '+33600200008');
    const f = await fil(tenantId, '33600200008', c);
    const [sans] = await store.lignesAExporter(tenantId, { ids: [c] }, [], 10);
    expect(sans?.lienConversation).toBeNull();
    const [avec] = await store.lignesAExporter(tenantId, { ids: [c] }, [], 10, { avecLien: true });
    expect(avec?.lienConversation?.endsWith(`/inbox?c=${f}&e=${tenantId}`)).toBe(true);
  });

  it('🔴 le résumé de la fiche de la console porte le MÊME lien, et rien sans fil', async () => {
    const historique = new PgContactHistoryStore(pool);
    const c = await contact(tenantId, '+33600200009');
    expect((await historique.resumeContact(tenantId, c))?.lienConversation).toBeNull();
    const f = await fil(tenantId, '33600200009', c);
    await fil(autreTenantId, '33600200009', null, '2026-12-02T10:00:00Z');
    const lien = (await historique.resumeContact(tenantId, c))?.lienConversation ?? '';
    expect(lien.endsWith(`/inbox?c=${f}&e=${tenantId}`), lien).toBe(true);
    expect((await store.filsDesContacts(tenantId, [c])).get(c)).toBe(f);
  });

  it('un contact sans fil est absent de la carte, et une liste vide ne lit rien', async () => {
    const c = await contact(tenantId, '+33600200005');
    expect((await store.filsDesContacts(tenantId, [c])).has(c)).toBe(false);
    expect((await store.filsDesContacts(tenantId, [])).size).toBe(0);
  });
});
