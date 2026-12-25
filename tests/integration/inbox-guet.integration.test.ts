import '../../src/charger-env';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgGuetInbox } from '../../src/inbox/guet.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * CE QUI FAIT SONNER LA CONSOLE (`src/inbox/guet.pg.ts`) : la conversation entrée en dernier dans « À traiter », pour cette personne.
 * 🔴 Une fausse alerte se paie : on coupe la cloche, et la vraie demande n'est plus entendue.
 *
 * ⚠️ Ne PAS le lancer en local (ancienne base de production dans le `.env`) : la CI, ou le banc PGlite.
 */
describe.skipIf(!url)('la conversation qui vient d’entrer dans « À traiter »', () => {
  let pool: Pool;
  let guet: PgGuetInbox;
  let inbox: PgInboxStore;
  let t = '';
  let voisin = '';
  let numero = 0;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    guet = new PgGuetInbox(pool);
    inbox = new PgInboxStore(pool);
    [t, voisin] = (await pool.query<{ id: string }>(
      `insert into tenants (name) values ('itest-guet'), ('itest-guet-voisin') returning id`,
    )).rows.map((r) => r.id) as [string, string];
  });
  beforeEach(async () => {
    for (const table of ['conversations', 'contacts']) await pool.query(`delete from ${table} where tenant_id = any($1::uuid[])`, [[t, voisin]]);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t, voisin]]);
    await pool.end();
  });

  const ilYA = (secondes: number): Date => new Date(Date.now() - secondes * 1000);
  const membre = async (nom: string): Promise<string> => (await pool.query<{ id: string }>(
    `insert into users (tenant_id, email, password_hash, role) values ($1, $2, 'x', 'agent') returning id`, [t, `${nom}-guet@itest.test`],
  )).rows[0]!.id;

  /** Un fil que l'équipe tient, avec ses messages (le sens, et il y a combien de secondes), et le reste au gré du cas. */
  async function fil(
    messages: Array<['in' | 'out' | '👍', number]>,
    o: { espace?: string; owner?: string; contact?: { bloque?: boolean; stop?: boolean }; plus?: Record<string, unknown> } = {},
  ): Promise<string> {
    const espace = o.espace ?? t;
    const wa = `3360001${String((numero += 1)).padStart(4, '0')}`;
    const contact = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, profile_name, blocked_at, opt_in_status) values ($1, $2, 'Claire', $3, $4) returning id`,
      [espace, `+${wa}`, o.contact?.bloque ? new Date() : null, o.contact?.stop ? 'opted_out' : 'unknown'],
    )).rows[0]!.id;
    const [sens, dernier] = messages.at(-1)!;
    const colonnes: Record<string, unknown> = {
      last_message_at: ilYA(dernier), last_direction: sens === 'out' ? 'out' : 'in', control_owner: o.owner ?? 'app_human', last_preview: `aperçu ${wa}`, ...o.plus,
    };
    const noms = Object.keys(colonnes);
    const id = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, contact_id, ${noms.join(', ')}) values ($1, $2, $3, ${noms.map((_, i) => `$${i + 4}`).join(', ')}) returning id`,
      [espace, wa, contact, ...Object.values(colonnes)],
    )).rows[0]!.id;
    for (const [direction, il] of messages) {
      await pool.query(
        `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel) values ($1, $2, $3, 'x', $4, 'whatsapp')`,
        [id, direction === 'out' ? 'out' : 'in', direction === '👍' ? 'reaction' : 'text', ilYA(il)],
      );
    }
    return id;
  }
  const attente = async (qui: { userId: string | null; role: string } = { userId: null, role: 'admin' }, espace = t) =>
    guet.derniereAttente(espace, await inbox.porteeDe(espace, qui));
  /** Cette date est-elle celle d'il y a `s` secondes, à la lenteur de la base près ? */
  const ilYEnA = (depuis: string, s: number): boolean => Math.abs((Date.now() - Date.parse(depuis)) / 1000 - s) < 5;

  it('🔴 un client écrit : sa conversation, son nom, ce qu’il dit, et depuis quand il attend', async () => {
    expect(await attente()).toBeNull();
    const id = await fil([['out', 200], ['in', 30]]);
    const a = (await attente())!;
    expect(a).toEqual({ id, nom: 'Claire', waId: expect.stringMatching(/^3360001/), apercu: expect.stringMatching(/^aperçu/), depuis: expect.any(String) });
    expect(ilYEnA(a.depuis, 30)).toBe(true);
  });

  it('🔴 qui insiste ne sonne pas deux fois, et ne cache pas la demande qui vient d’arriver', async () => {
    const insiste = await fil([['in', 120], ['in', 1]]);
    const a = (await attente())!;
    expect([a.id, ilYEnA(a.depuis, 120)]).toEqual([insiste, true]);
    const nouvelle = await fil([['in', 40]]);
    expect((await attente())!.id).toBe(nouvelle);
  });

  it('une attente de plus de cinq minutes n’est plus une nouvelle, même s’il insiste', async () => {
    await fil([['in', 900], ['in', 2]]);
    expect(await attente()).toBeNull();
  });

  it('🔴 « merci », lu et resté sans réponse, puis une vraie question : c’est la question qui sonne', async () => {
    const question = await fil([['in', 3_600], ['out', 3_000], ['in', 2_900], ['in', 10]], { plus: { last_read_at: ilYA(2_800) } });
    const a = (await attente())!;
    expect([a.id, ilYEnA(a.depuis, 10)]).toEqual([question, true]);
    // De même quand un robot l'avait passée, et que quelqu'un l'a lue sans répondre.
    const passee = await fil([['in', 3_600], ['in', 8]], { plus: { escaladee_le: ilYA(3_500), control_changed_at: ilYA(3_500), last_read_at: ilYA(2_800) } });
    const b = (await attente())!;
    expect([b.id, ilYEnA(b.depuis, 8)]).toEqual([passee, true]);
  });

  it('🔴 un pouce ne demande rien ; ce qui le suit, si', async () => {
    await fil([['in', 60], ['out', 30], ['👍', 10]]);
    expect(await attente()).toBeNull();
    const question = await fil([['out', 200], ['👍', 100], ['in', 10]]);
    const a = (await attente())!;
    expect([a.id, ilYEnA(a.depuis, 10)]).toEqual([question, true]);
  });

  it('🔴 elle sonne après six secondes : ouverte sur l’écran d’un collègue, elle est déjà lue, et sa conversation ne sonne pas chez les autres', async () => {
    const ancienne = await fil([['in', 90]]);
    await fil([['in', 60], ['out', 30], ['in', 2]]);
    expect((await attente())!.id).toBe(ancienne);
  });

  it('un robot passe la main : à l’instant où il la passe, même sans message, même si le fil avait été ouvert', async () => {
    const passee = await fil([['in', 7_200], ['out', 7_100]], { plus: { escaladee_le: ilYA(10), control_changed_at: ilYA(10), last_read_at: ilYA(7_000) } });
    const a = (await attente())!;
    expect([a.id, ilYEnA(a.depuis, 10)]).toEqual([passee, true]);
  });

  it('🔴 ce qui n’attend personne de l’équipe ne sonne pas', async () => {
    await fil([['in', 10]], { owner: 'app_workflow' });
    await fil([['in', 10]], { owner: 'mba' });
    await fil([['in', 20], ['out', 10]]);
    await fil([['in', 10]], { plus: { traitee_le: new Date() } });
    await fil([['in', 10]], { plus: { archived_at: new Date() } });
    await fil([['in', 10]], { plus: { release_mba_apres_message: 'wamid.itest-guet' } });
    await fil([['in', 10]], { contact: { stop: true } });
    await fil([['in', 10]], { contact: { bloque: true } });
    // Quelqu'un de l'équipe l'a déjà ouverte, message compris ou escalade comprise.
    await fil([['in', 10]], { plus: { last_read_at: new Date() } });
    await fil([['in', 20]], { plus: { escaladee_le: ilYA(10), control_changed_at: ilYA(10), last_read_at: new Date() } });
    expect(await attente()).toBeNull();
  });

  it('🔴 à chacun ce qui le concerne, comme sa pastille ; jamais un autre espace', async () => {
    const [anne, bruno] = [await membre('anne'), await membre('bruno')];
    const commun = await fil([['in', 60]]);
    const aBruno = await fil([['in', 30]], { plus: { assigned_to: bruno } });
    const ailleurs = await fil([['in', 8]], { espace: voisin });
    expect((await attente())!.id).toBe(aBruno);
    expect((await attente({ userId: anne, role: 'agent' }))!.id).toBe(commun);
    expect((await attente({ userId: bruno, role: 'agent' }))!.id).toBe(aBruno);
    expect((await attente({ userId: null, role: 'admin' }, voisin))!.id).toBe(ailleurs);
  });
});
