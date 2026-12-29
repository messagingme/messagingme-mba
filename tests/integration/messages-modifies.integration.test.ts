import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxStore } from '../../src/inbox/store.pg';
import type { InboundMessage } from '../../src/webhooks/inbound';
import { memoireDuFil } from '../../src/agent/memoire';
import { PgConversationAnalysisStore } from '../../src/analysis/store.pg';

const url = process.env.DATABASE_URL ?? '';
const WA = '33600500291';

/** Un message modifié ou supprimé, dans la vraie base : ce que chaque lecture en rend, et la correction en place d'un message envoyé. */
describe.skipIf(!url)('un message modifié ou supprimé', () => {
  let pool: Pool; let store: PgInboxStore; let ici = ''; let ailleurs = '';
  const entrant = (o: Partial<InboundMessage> & { messageId: string }): InboundMessage => ({
    phoneNumberId: 'pn', waId: WA, type: 'text', body: null, buttonPayload: null, profileName: null, field: 'messages', ...o,
  });
  const conversation = async () => (await pool.query<{ traitee_le: Date | null; last_direction: string; last_preview: string }>(
    `select traitee_le, last_direction, last_preview from conversations where tenant_id = $1 and wa_id = $2`, [ici, WA])).rows[0]!;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgInboxStore(pool);
    const espace = async (nom: string) => (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    ici = await espace('itest-modifies-ici');
    ailleurs = await espace('itest-modifies-ailleurs');
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[ici, ailleurs].filter(Boolean)]);
    await pool.end();
  });
  beforeEach(async () => {
    await pool.query('delete from conversations where tenant_id = $1', [ici]);
    await store.recordInbound(ici, entrant({ messageId: 'wamid.itest-modif.O', body: 'Je viens à 9 h' }));
  });

  it('🔴 la correction : l’aperçu, la dernière saisie et la mémoire de l’agent portent le nouveau texte', async () => {
    await store.recordInbound(ici, entrant({ messageId: 'wamid.itest-modif.E', type: 'edit', body: 'Je viens à 10 h', buttonPayload: 'wamid.itest-modif.O' }));
    expect((await conversation()).last_preview).toBe('Je viens à 10 h');
    expect(await store.derniereSaisieDuContact(ici, WA)).toBe('Je viens à 10 h');
    expect(await store.saisieSansReponse(ici, WA)).toBe('Je viens à 10 h');
    expect(memoireDuFil(await store.messagesDepuis(ici, WA, '2026-01-01T00:00:00Z', 30)).map((m) => m.texte)).toEqual(['Je viens à 10 h']);
  });

  it('🔴 l’analyse lit le même fil : la correction seule, rien d’un message supprimé', async () => {
    const id = (await pool.query<{ id: string }>(`select id from conversations where tenant_id = $1 and wa_id = $2`, [ici, WA])).rows[0]!.id;
    const analyse = new PgConversationAnalysisStore(pool);
    await store.recordInbound(ici, entrant({ messageId: 'wamid.itest-modif.E', type: 'edit', body: 'Je viens à 10 h', buttonPayload: 'wamid.itest-modif.O' }));
    expect((await analyse.getContext(id))!.messages.map((m) => m.body)).toEqual(['Je viens à 10 h']);
    await store.recordInbound(ici, entrant({ messageId: 'wamid.itest-modif.R', type: 'revoke', body: '[supprimé]', buttonPayload: 'wamid.itest-modif.O' }));
    expect((await analyse.getContext(id))!.messages).toEqual([]);
  });

  it('🔴 déjà analysée, puis le client supprime un message : écartée une fois, jamais réclamée à chaque tour à la place des autres', async () => {
    const id = (await pool.query<{ id: string }>(`select id from conversations where tenant_id = $1 and wa_id = $2`, [ici, WA])).rows[0]!.id;
    const analyse = new PgConversationAnalysisStore(pool);
    await pool.query(`update conversations set analysis_status = 'done', analyzed_at = (select max(created_at) from conversation_messages where conversation_id = $1) where id = $1`, [id]);
    await store.recordInbound(ici, entrant({ messageId: 'wamid.itest-modif.R', type: 'revoke', body: '[supprimé]', buttonPayload: 'wamid.itest-modif.O' }));
    const lu = (await analyse.getContext(id))!;
    expect(lu.messages).toEqual([]);
    await analyse.markDone(id, lu.windowEnd!);
    const statut = async () => (await pool.query<{ s: string }>(`select analysis_status as s from conversations where id = $1`, [id])).rows[0]!.s;
    expect(await statut()).toBe('done');
    // Un message arrivé depuis la rouvre, comme avant.
    await pool.query(`insert into conversation_messages (conversation_id, direction, type, body, created_at) values ($1, 'in', 'text', 'encore là', now() + interval '1 second')`, [id]);
    await analyse.markDone(id, lu.windowEnd!);
    expect(await statut()).toBe('pending');
  });

  it('🔴 le dernier message reçu porte son texte corrigé et l’heure de la correction : l’agent qui l’a lue ne la relit pas comme non traitée', async () => {
    const avant = (await store.dernierRecuDuClient(ici, WA))!;
    await store.recordInbound(ici, entrant({ messageId: 'wamid.itest-modif.E', type: 'edit', body: 'Je viens à 10 h', buttonPayload: 'wamid.itest-modif.O' }));
    const apres = (await store.dernierRecuDuClient(ici, WA))!;
    expect(apres).toMatchObject({ id: avant.id, metaId: 'wamid.itest-modif.O', texte: 'Je viens à 10 h' });
    const memoire = memoireDuFil(await store.messagesDepuis(ici, WA, '2026-01-01T00:00:00Z', 30));
    expect(memoire.map((m) => m.at)).toEqual([apres.le]);
  });

  it('🔴 la suppression : « Traité » reste, et son libellé n’est ni la dernière saisie, ni une demande à transmettre', async () => {
    await pool.query(`update conversations set traitee_le = now() where tenant_id = $1`, [ici]);
    await store.recordOutboundByWaId(ici, WA, { body: 'Noté', messageId: 'wamid.itest-modif.N', type: 'text', origine: 'humain' });
    expect((await store.recordInbound(ici, entrant({ messageId: 'wamid.itest-modif.R', type: 'revoke', body: '[supprimé]', buttonPayload: 'wamid.itest-modif.O' }))).rouverte).toBe(false);
    const c = await conversation();
    expect(c.traitee_le).not.toBeNull();
    expect(c.last_direction).toBe('out');
    expect(await store.derniereSaisieDuContact(ici, WA)).toBe('Je viens à 9 h');
    expect(await store.saisieSansReponse(ici, WA)).toBeNull();
    expect(memoireDuFil(await store.messagesDepuis(ici, WA, '2026-01-01T00:00:00Z', 30)).map((m) => m.texte)).toEqual(['Noté']);
  });

  it('🔴 le marchand corrige son envoi : en place, dans son espace seul, l’ancienne traduction effacée et l’aperçu à jour', async () => {
    await store.recordOutboundByWaId(ici, WA, { body: 'Rendez-vous lundi', messageId: 'wamid.itest-modif.S', type: 'text', origine: 'humain' });
    await pool.query(`update conversation_messages set traduction = 'Monday', traduction_langue = 'en' where meta_message_id = 'wamid.itest-modif.S'`);
    const lire = async () => (await pool.query<{ body: string; traduction: string | null }>(
      `select body, traduction from conversation_messages where meta_message_id = 'wamid.itest-modif.S'`)).rows;
    expect(await store.corrigerMessageEnvoye(ailleurs, 'wamid.itest-modif.S', 'volé')).toBe(false);
    expect(await lire()).toEqual([{ body: 'Rendez-vous lundi', traduction: 'Monday' }]);
    expect(await store.corrigerMessageEnvoye(ici, 'wamid.itest-modif.S', 'Rendez-vous mardi')).toBe(true);
    expect(await lire()).toEqual([{ body: 'Rendez-vous mardi', traduction: null }]);
    expect((await conversation()).last_preview).toBe('Rendez-vous mardi');
  });

  it('un message du client ne se corrige pas par ce chemin, ni l’aperçu d’un message plus récent', async () => {
    expect(await store.corrigerMessageEnvoye(ici, 'wamid.itest-modif.O', 'autre')).toBe(false);
    await store.recordOutboundByWaId(ici, WA, { body: 'premier', messageId: 'wamid.itest-modif.S1', type: 'text', origine: 'humain' });
    await store.recordOutboundByWaId(ici, WA, { body: 'second', messageId: 'wamid.itest-modif.S2', type: 'text', origine: 'humain' });
    await store.corrigerMessageEnvoye(ici, 'wamid.itest-modif.S1', 'premier corrigé');
    expect((await conversation()).last_preview).toBe('second');
  });
});
