import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxStore } from '../../src/inbox/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * L'AGENT IA « SEULEMENT QUAND VOUS ÊTES FERMÉS » : CE QUE L'ÉQUIPE A DANS « À TRAITER » N'EN SORT PAS TOUT SEUL
 * (décision de Julien du 2026-12-31, migration 0401).
 *
 * Pendant les heures d'ouverture, la remise passe le message à l'équipe SANS la marque d'escalade : c'est ce qui laisse
 * l'agent reprendre le client qui réécrit une fois l'espace fermé, passé le délai de reprise (`src/inbox/fil.ts`). Sans
 * marque, le balayage rendait ce fil aux robots au bout du délai : la conversation quittait « À traiter » alors que
 * personne n'avait répondu au client. Le lot du balayage (`listHeldControl`) laisse donc de côté, dans un espace ainsi
 * réglé, tout fil de l'équipe qui attend une réponse : exactement ce que « À traiter » montre (`ATTEND_UN_MESSAGE_SQL`).
 *
 * 🔴 La règle ne vit QUE dans cette requête (le lot est borné : un fil écarté en mémoire y resterait à chaque passe et
 * finirait par le remplir), donc ce fichier est son seul garde. La remise, elle, ne change pas.
 */
describe.skipIf(!url)('PgInboxStore.listHeldControl : agent « seulement quand vous êtes fermés »', () => {
  let pool: Pool;
  let store: PgInboxStore;
  const espaces: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgInboxStore(pool);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  /** Un espace et son réglage « Qui répond au client » ; `null` : aucune ligne de réglages. */
  async function espace(nom: string, reglage: { mode: string; plage: 'toujours' | 'ferme' } | null): Promise<string> {
    const t = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [`itest-balayage-plage-${nom}`])).rows[0]!.id;
    espaces.push(t);
    if (reglage !== null) {
      await pool.query(
        `insert into tenant_settings (tenant_id, repondeur_mode, repondeur_agent_plage) values ($1, $2, $3)`,
        [t, reglage.mode, reglage.plage],
      );
    }
    return t;
  }
  /** Un fil pris il y a cinq heures (le délai de reprise, deux heures, est passé), dont le dernier message est `direction`. */
  async function fil(t: string, waId: string, o: { owner?: 'app_human' | 'mba'; direction?: 'in' | 'out'; traitee?: boolean } = {}): Promise<void> {
    await pool.query(
      `insert into conversations (tenant_id, wa_id, control_owner, control_changed_at, last_message_at, last_direction, traitee_le)
       values ($1, $2, $3, now() - interval '5 hours', now() - interval '5 hours', $4, case when $5::boolean then now() end)`,
      [t, waId, o.owner ?? 'app_human', o.direction ?? 'in', o.traitee === true],
    );
  }
  const dansLeLot = async (t: string, waId: string): Promise<boolean> =>
    (await store.listHeldControl(5000, 0)).some((c) => c.tenantId === t && c.waId === waId);

  it('🔴 « seulement fermé » : le fil de l’équipe où le client attend une réponse reste hors du lot', async () => {
    const t = await espace('ferme', { mode: 'agent', plage: 'ferme' });
    await fil(t, '33600009401');
    expect(await dansLeLot(t, '33600009401')).toBe(false);
  });

  it('le même fil sous « à toute heure », ou sans aucun réglage : dans le lot, comme avant', async () => {
    const toujours = await espace('toujours', { mode: 'agent', plage: 'toujours' });
    const sans = await espace('sans', null);
    await fil(toujours, '33600009402');
    await fil(sans, '33600009403');
    expect([await dansLeLot(toujours, '33600009402'), await dansLeLot(sans, '33600009403')]).toEqual([true, true]);
  });

  it('« seulement fermé », l’équipe a répondu (dernier message sortant) : dans le lot, « À traiter » se vide comme avant', async () => {
    const t = await espace('repondu', { mode: 'agent', plage: 'ferme' });
    await fil(t, '33600009404', { direction: 'out' });
    expect(await dansLeLot(t, '33600009404')).toBe(true);
  });

  it('« seulement fermé », la conversation est « Traité » : dans le lot, elle n’est plus dans « À traiter »', async () => {
    const t = await espace('traitee', { mode: 'agent', plage: 'ferme' });
    await fil(t, '33600009405', { traitee: true });
    expect(await dansLeLot(t, '33600009405')).toBe(true);
  });

  it('la plage ne vaut que sous le mode « agent » : un autre mode, plage restée « fermé » en base, ne retient rien', async () => {
    const t = await espace('equipe', { mode: 'equipe', plage: 'ferme' });
    await fil(t, '33600009406');
    expect(await dansLeLot(t, '33600009406')).toBe(true);
  });

  it('« seulement fermé » ne retient que les fils de l’équipe : celui de l’agent de Meta reste dans le lot', async () => {
    const t = await espace('mba', { mode: 'agent', plage: 'ferme' });
    await fil(t, '33600009407', { owner: 'mba' });
    expect(await dansLeLot(t, '33600009407')).toBe(true);
  });

  it('un espace « seulement fermé » ne retient pas les fils d’un AUTRE espace', async () => {
    const ferme = await espace('voisin-ferme', { mode: 'agent', plage: 'ferme' });
    const autre = await espace('voisin-toujours', { mode: 'agent', plage: 'toujours' });
    await fil(ferme, '33600009408');
    await fil(autre, '33600009408');
    expect([await dansLeLot(ferme, '33600009408'), await dansLeLot(autre, '33600009408')]).toEqual([false, true]);
  });
});
