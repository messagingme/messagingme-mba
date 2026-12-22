import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';

const url = process.env.DATABASE_URL ?? '';

/**
 * 0365 CONTRE UNE VRAIE BASE (import de l'historique WhatsApp, lot 1, tâche 1) : les états connus, et les cascades qui
 * font qu'aucun contenu personnel ne survit à un numéro déconnecté ni à une conversation effacée.
 */
describe.skipIf(!url)('0365 appliquée', () => {
  let pool: Pool;
  let T = '';
  const N = 'itest-0365-numero';

  const contrainte = async (sql: string, p: unknown[]): Promise<string | null> => {
    try { await pool.query(sql, p); return null; } catch (e) { return (e as { constraint?: string }).constraint ?? 'autre'; }
  };
  const compte = async (sql: string, p: unknown[]): Promise<number> =>
    Number((await pool.query<{ n: string }>(sql, p)).rows[0]!.n);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    T = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-0365') returning id`)).rows[0]!.id;
    await pool.query(`insert into waba (id, tenant_id) values ('itest-0365-waba', $1)`, [T]);
    await pool.query(`insert into phone_numbers (id, waba_id, tenant_id) values ($1, 'itest-0365-waba', $2)`, [N, T]);
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = $1', [T]);
    await pool.end();
  });

  it('un numéro déconnecté emporte sa demande et son tampon', async () => {
    await pool.query('insert into whatsapp_historiques (phone_number_id, tenant_id) values ($1, $2)', [N, T]);
    await pool.query(`insert into whatsapp_historique_recus (phone_number_id, champ, valeur) values ($1, 'history', '{}')`, [N]);
    expect(await contrainte(`update whatsapp_historiques set etat = 'inconnu' where phone_number_id = $1`, [N]))
      .toBe('whatsapp_historiques_etat_check');
    expect(await contrainte(`insert into whatsapp_historique_recus (phone_number_id, champ, valeur) values ($1, 'messages', '{}')`, [N]))
      .toBe('whatsapp_historique_recus_champ_check');

    await pool.query('delete from phone_numbers where id = $1', [N]);
    expect(await compte('select count(*) as n from whatsapp_historiques where phone_number_id = $1', [N])).toBe(0);
    expect(await compte('select count(*) as n from whatsapp_historique_recus where phone_number_id = $1', [N])).toBe(0);
  });

  it('une conversation effacée emporte ses messages repris, et un message ne s’y écrit qu’une fois', async () => {
    const C = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id) values ($1, '33600000365') returning id`, [T],
    )).rows[0]!.id;
    const inserer = `insert into messages_repris (conversation_id, direction, type, body, meta_message_id, envoye_le)
                     values ($1, 'in', 'text', 'Bonjour', 'wamid.0365', now())`;
    await pool.query(inserer, [C]);
    expect(await contrainte(inserer, [C])).toBe('messages_repris_unique');
    await pool.query('delete from conversations where id = $1', [C]);
    expect(await compte('select count(*) as n from messages_repris where conversation_id = $1', [C])).toBe(0);
  });

  it('la marque de naissance accepte l’import, et refuse toujours l’inconnu', async () => {
    const fiche = 'insert into contacts (tenant_id, phone_e164, nee_de) values ($1, $2, $3)';
    expect(await contrainte(fiche, [T, '+33600000366', 'whatsapp_historique'])).toBeNull();
    expect(await contrainte(fiche, [T, '+33600000367', 'ailleurs'])).toBe('contacts_nee_de_check');
  });
});
