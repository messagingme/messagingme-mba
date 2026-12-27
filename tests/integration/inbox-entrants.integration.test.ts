import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxStore } from '../../src/inbox/store.pg';
import type { InboundMessage } from '../../src/webhooks/inbound';
import { court } from '../../src/mcp/attente-messages';

const url = process.env.DATABASE_URL ?? '';

/**
 * Les messages entrants d'un espace écrits depuis un instant (`PgInboxStore.entrantsDepuis`, `wait_for_messages`).
 *
 * Pourquoi en intégration : tout se joue dans le SQL. L'isolation tient à une jointure (`conversation_messages` ne porte pas
 * d'espace), et la borne des fils recule sur celle des messages, ce qu'un faux magasin ne dirait pas.
 */
describe.skipIf(!url)('PgInboxStore.entrantsDepuis : les messages reçus depuis un instant', () => {
  let pool: Pool;
  let ici: string;
  let ailleurs: string;
  let store: PgInboxStore;
  /** L'heure de la base juste avant les messages du test. */
  let depart: string;
  const conv: Record<string, string> = {};

  const entrant = (waId: string, n: number, o: Partial<InboundMessage> = {}): InboundMessage => ({
    phoneNumberId: 'pn', waId, messageId: `wamid.entrants.${waId}.${n}`, type: 'text', body: `message ${n} de ${waId}`,
    buttonPayload: null, profileName: null, field: 'messages', ...o,
  });
  const lire = async (o: Partial<Parameters<PgInboxStore['entrantsDepuis']>[1]> = {}, tenant = ici) =>
    (await store.entrantsDepuis(tenant, { apres: depart, limite: 100, ...o })).messages;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgInboxStore(pool);
    const espace = async (nom: string) => (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    ici = await espace('itest-entrants-ici');
    ailleurs = await espace('itest-entrants-ailleurs');
    // Une fiche bloquée : son fil n'est pas rendu, comme dans la liste.
    await pool.query(`insert into contacts (tenant_id, phone_e164, blocked_at) values ($1, '+33600500003', now())`, [ici]);

    depart = (await store.entrantsDepuis(ici, { apres: null, limite: 10 })).maintenant;
    await store.recordInbound(ici, entrant('33600500001', 1));
    await store.recordInbound(ici, entrant('33600500002', 1, { type: 'button', body: null, buttonPayload: 'OUI' }));
    await store.recordInbound(ici, entrant('33600500001', 2));
    await store.recordInbound(ici, entrant('33600500003', 1));
    await store.recordInbound(ailleurs, entrant('33600500001', 1, { messageId: 'wamid.entrants.ailleurs.1' }));
    const ids = await pool.query<{ id: string; tenant_id: string; wa_id: string }>(
      `select id, tenant_id, wa_id from conversations where tenant_id in ($1, $2)`, [ici, ailleurs]);
    for (const r of ids.rows) conv[`${r.tenant_id === ici ? 'ici' : 'ailleurs'}:${r.wa_id}`] = r.id;
    // Un message SORTANT sur le premier fil : il n'est pas un message reçu.
    await pool.query(`insert into conversation_messages (conversation_id, direction, type, body) values ($1, 'out', 'text', 'notre réponse')`, [conv['ici:33600500001']]);
    // Le second fil est tenu par un scénario : il n'est pas « à traiter ».
    await pool.query(`update conversations set control_owner = 'app_workflow' where id = $1`, [conv['ici:33600500002']]);
    await pool.query(`update conversations set control_owner = 'app_human' where id = $1`, [conv['ici:33600500001']]);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[ici, ailleurs].filter(Boolean)]);
    await pool.end();
  });

  it('à partir de maintenant : rien, sauf l’heure de la base à la microseconde', async () => {
    const r = await store.entrantsDepuis(ici, { apres: null, limite: 10 });
    expect(r.messages).toEqual([]);
    expect(r.maintenant).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
    expect(r.maintenant >= depart).toBe(true);
  });

  it('rend les messages reçus de l’espace, du plus ancien au plus récent, avec leur fil', async () => {
    const lus = await lire();
    expect(lus.map((m) => `${m.waId}:${m.body ?? m.buttonPayload}`)).toEqual([
      '33600500001:message 1 de 33600500001', '33600500002:OUI', '33600500001:message 2 de 33600500001',
    ]);
    expect(lus[0]).toMatchObject({
      metaMessageId: 'wamid.entrants.33600500001.1', type: 'text', channel: 'whatsapp',
      conversationId: conv['ici:33600500001'], controlOwner: 'app_human', contactId: null, profileName: null,
    });
    expect(lus[1]).toMatchObject({ type: 'button', buttonPayload: 'OUI', controlOwner: 'app_workflow' });
    // La date à la microseconde suit l'ordre, et se relit comme borne incluse.
    expect(lus.map((m) => m.curseur)).toEqual([...lus.map((m) => m.curseur)].sort());
    expect((await lire({ apres: lus[2]!.curseur })).map((m) => m.id)).toEqual([lus[2]!.id]);
  });

  it('🔴 ne rend jamais le message d’un autre espace, même nommé par son fil', async () => {
    expect((await lire()).some((m) => m.conversationId === conv['ailleurs:33600500001'])).toBe(false);
    expect(await lire({ conversationId: conv['ailleurs:33600500001']! })).toEqual([]);
    expect((await lire({}, ailleurs)).map((m) => m.metaMessageId)).toEqual(['wamid.entrants.ailleurs.1']);
  });

  it('un seul fil, « à traiter », et la limite', async () => {
    expect((await lire({ conversationId: conv['ici:33600500001']! })).map((m) => m.body))
      .toEqual(['message 1 de 33600500001', 'message 2 de 33600500001']);
    expect((await lire({ aTraiter: true })).every((m) => m.conversationId === conv['ici:33600500001'])).toBe(true);
    expect(await lire({ aTraiter: true })).toHaveLength(2);
    expect(await lire({ limite: 2 })).toHaveLength(2);
  });

  it('🔴 un message déjà rendu est relu même quand un filtre l’écarte désormais, sans jamais sortir de l’espace', async () => {
    const tous = await lire();
    const oui = tous.find((m) => m.buttonPayload === 'OUI')!;
    // Son fil est tenu par un scénario : « à traiter » l'écarte, sauf s'il a déjà été rendu à cet appelant.
    expect((await lire({ aTraiter: true })).map((m) => m.id)).not.toContain(oui.id);
    expect((await lire({ aTraiter: true, dejaRendus: [court(oui.id)] })).map((m) => m.id)).toContain(oui.id);
    // Le message d'un contact bloqué depuis : même règle.
    const bloque = (await pool.query<{ id: string }>(
      `select m.id from conversation_messages m join conversations c on c.id = m.conversation_id where c.tenant_id = $1 and c.wa_id = '33600500003'`, [ici],
    )).rows[0]!.id;
    expect((await lire()).map((m) => m.id)).not.toContain(bloque);
    expect((await lire({ dejaRendus: [court(bloque)] })).map((m) => m.id)).toContain(bloque);
    // 🔴 Le début d'identifiant d'un message d'un AUTRE espace ne le fait pas entrer.
    const etranger = (await lire({}, ailleurs))[0]!;
    expect((await lire({ dejaRendus: [court(etranger.id)] })).map((m) => m.id)).not.toContain(etranger.id);
    // Et l'ordre reste celui des dates.
    const relus = await lire({ aTraiter: true, dejaRendus: [court(oui.id), court(bloque)] });
    expect(relus.map((m) => m.curseur)).toEqual([...relus.map((m) => m.curseur)].sort());
  });

  it('🔴 un fil écrit juste avant la borne et dont le message suit est rendu ; au-delà de la marge, il est élagué', async () => {
    const fil = conv['ici:33600500001']!;
    const dernier = (await lire({ conversationId: fil })).at(-1)!;
    // Le fil date d'avant la borne de cinq secondes, le message de la borne même : la marge d'une minute le garde.
    await pool.query(`update conversations set last_message_at = $2::timestamptz - interval '5 seconds' where id = $1`, [fil, dernier.curseur]);
    expect((await lire({ conversationId: fil, apres: dernier.curseur })).map((m) => m.id)).toEqual([dernier.id]);
    await pool.query(`update conversations set last_message_at = $2::timestamptz - interval '120 seconds' where id = $1`, [fil, dernier.curseur]);
    expect(await lire({ conversationId: fil, apres: dernier.curseur })).toEqual([]);
    await pool.query(`update conversations set last_message_at = now() where id = $1`, [fil]);
  });
});
