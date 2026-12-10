import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { entreeDeMemoire } from '../../src/agent/memoire';

const url = process.env.DATABASE_URL ?? '';

/**
 * Les vocaux qu'un tour d'agent transcrit (`vocauxSansTranscription`) et la mémoire qui les lit ensuite (2026-12-10).
 *
 * 🔴 POURQUOI EN INTÉGRATION. La passe paie chaque transcription sur le crédit du client, et ce qu'elle transcrit
 * part dans le contexte d'un modèle : le filtre `tenant_id`, la borne de temps, la limite et l'écart des vocaux déjà
 * transcrits se jouent dans une clause `where`, qu'un faux store rendrait telle qu'on la lui écrit.
 *
 * Jamais joué en local (le DATABASE_URL local pointe la PRODUCTION), joué par le job `integration`.
 */
describe.skipIf(!url)('vocaux transcrits avant un tour d agent (Postgres)', () => {
  let pool: Pool;
  let store: PgInboxStore;
  let tenantId: string;
  let autreTenantId: string;
  const WA = '33600000077';
  const MAINTENANT = Date.now();
  const il_y_a = (minutes: number): string => new Date(MAINTENANT - minutes * 60_000).toISOString();
  const VINGT_QUATRE_HEURES = il_y_a(24 * 60);
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    store = new PgInboxStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-agent-vocaux') returning id`)).rows[0]!.id;
    autreTenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-agent-vocaux-autre') returning id`)).rows[0]!.id;
    const conv = async (tenant: string): Promise<string> => (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, last_message_at) values ($1, $2, now()) returning id`, [tenant, WA],
    )).rows[0]!.id;
    const mien = await conv(tenantId);
    const autre = await conv(autreTenantId);
    const msg = async (nom: string, convId: string, o: {
      direction?: 'in' | 'out'; type?: string; mime?: string | null; mediaId?: string | null; transcription?: string | null; minutes: number;
    }): Promise<void> => {
      ids[nom] = (await pool.query<{ id: string }>(
        `insert into conversation_messages (conversation_id, direction, type, body, media_id, media_mime, transcription, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [convId, o.direction ?? 'in', o.type ?? 'audio', o.type === 'image' ? '[image]' : '[audio]',
          o.mediaId === undefined ? `media-${nom}` : o.mediaId, o.mime === undefined ? 'audio/ogg; codecs=opus' : o.mime,
          o.transcription ?? null, il_y_a(o.minutes)],
      )).rows[0]!.id;
    };
    // Quatre vocaux récents sans transcription : seuls les TROIS plus récents sont rendus.
    await msg('v1', mien, { minutes: 40 });
    await msg('v2', mien, { minutes: 30 });
    await msg('v3', mien, { minutes: 20 });
    await msg('v4', mien, { minutes: 10 });
    // Écartés : déjà transcrit, trop ancien, sortant, une image, sans média, et le même numéro chez un AUTRE client.
    await msg('transcrit', mien, { minutes: 5, transcription: 'déjà dit' });
    // Une transcription VIDE (vocal muet) est faite : jamais repayée à chaque tour.
    await msg('muet', mien, { minutes: 6, transcription: '' });
    await msg('ancien', mien, { minutes: 25 * 60 });
    await msg('sortant', mien, { minutes: 4, direction: 'out' });
    await msg('image', mien, { minutes: 3, type: 'image', mime: 'image/jpeg' });
    await msg('sansMedia', mien, { minutes: 2, mediaId: null });
    await msg('autre', autre, { minutes: 1 });
  });

  afterAll(async () => {
    await pool.query(`delete from tenants where id = any($1::uuid[])`, [[tenantId, autreTenantId]]);
    await pool.end();
  });

  it('🔴 rend les trois vocaux reçus les plus récents, sans transcription, de CET espace', async () => {
    const r = await store.vocauxSansTranscription(tenantId, WA, VINGT_QUATRE_HEURES, 3);
    expect(r).toEqual([ids.v4, ids.v3, ids.v2]);
  });

  it('🔴 l’autre espace ne voit que son vocal, jamais ceux du premier', async () => {
    expect(await store.vocauxSansTranscription(autreTenantId, WA, VINGT_QUATRE_HEURES, 3)).toEqual([ids.autre]);
  });

  it('🔴 la mémoire lit la transcription d’un vocal reçu, et `[audio]` sinon', async () => {
    const messages = await store.messagesDepuis(tenantId, WA, VINGT_QUATRE_HEURES, 30);
    const textes = messages.filter((m) => m.direction === 'in').map((m) => entreeDeMemoire(m).texte);
    expect(textes).toContain('déjà dit');
    expect(textes.filter((t) => t === '[audio]').length).toBeGreaterThan(0);
  });
});
