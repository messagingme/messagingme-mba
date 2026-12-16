import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgErreursLivraisonStore } from '../../src/ops/erreurs-livraison.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LES AUTOMATIONS NON PARTIES CONTRE UNE VRAIE BASE (plan `docs/superpowers/plans/2026-12-16-automations-non-parties.md`) :
 * le refus de démarrage s'écrit au journal des échecs de scénario une fois par heure pour une même raison et un même
 * scénario, dans son espace, le premier contact touché nommé ; l'écran des erreurs le lit comme un échec de scénario.
 */
describe.skipIf(!url)('les refus de démarrage d’une automation en base', () => {
  let pool: Pool;
  let store: PgErreursLivraisonStore;
  let t1: string;
  let t2: string;
  let wf: string;
  let wf2: string;
  const RAISON = 'automation « Relance » : le bloc de départ n’existe plus dans le scénario';
  const lignes = async (tenant: string) => (await pool.query<{ wa_id: string; workflow_id: string; erreur: string }>(
    `select wa_id, workflow_id, erreur from workflow_advance_failures where tenant_id = $1 order by at, wa_id`, [tenant],
  )).rows;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgErreursLivraisonStore(pool);
    t1 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-refus-depart-1') returning id`)).rows[0]!.id;
    t2 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-refus-depart-2') returning id`)).rows[0]!.id;
    wf = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'Relance') returning id`, [t1])).rows[0]!.id;
    wf2 = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'Autre') returning id`, [t1])).rows[0]!.id;
  });

  afterAll(async () => {
    await pool.query(`delete from tenants where id = any($1::uuid[])`, [[t1, t2]]);
    await pool.end();
  });

  it('une ligne, puis rien pour la même raison et le même scénario dans l’heure, quel que soit le contact', async () => {
    await store.enregistrerRefusDeDepart({ tenantId: t1, waId: '33600000801', workflowId: wf, erreur: RAISON });
    await store.enregistrerRefusDeDepart({ tenantId: t1, waId: '33600000801', workflowId: wf, erreur: RAISON });
    await store.enregistrerRefusDeDepart({ tenantId: t1, waId: '33600000802', workflowId: wf, erreur: RAISON });
    await store.enregistrerRefusDeDepart({ tenantId: t1, waId: '33600000801', workflowId: wf2, erreur: RAISON });
    await store.enregistrerRefusDeDepart({ tenantId: t1, waId: '33600000801', workflowId: wf, erreur: `${RAISON} (bis)` });
    expect((await lignes(t1)).map((l) => [l.wa_id, l.workflow_id === wf ? 'wf' : 'wf2', l.erreur === RAISON ? 'raison' : 'bis'])).toEqual([
      ['33600000801', 'wf', 'raison'],
      ['33600000801', 'wf2', 'raison'],
      ['33600000801', 'wf', 'bis'],
    ]);
  });

  it('la même raison réécrite après l’heure ; la ligne d’un autre espace ne retient rien', async () => {
    await pool.query(`update workflow_advance_failures set at = now() - interval '61 minutes' where tenant_id = $1 and workflow_id = $2 and erreur = $3`, [t1, wf, RAISON]);
    await store.enregistrerRefusDeDepart({ tenantId: t1, waId: '33600000802', workflowId: wf, erreur: RAISON });
    expect((await lignes(t1)).filter((l) => l.workflow_id === wf && l.erreur === RAISON).map((l) => l.wa_id)).toEqual(['33600000801', '33600000802']);
    // Le même contact, le même scénario et le même texte dans un AUTRE espace : sa ligne ne retient pas celle de t2.
    await store.enregistrerRefusDeDepart({ tenantId: t2, waId: '33600000801', workflowId: wf, erreur: RAISON });
    expect(await lignes(t2)).toHaveLength(1);
  });

  it('l’écran des erreurs la lit comme un échec de scénario', async () => {
    const vue = (await store.lister(t1)).filter((e) => e.origine === 'scenario' && e.message === RAISON);
    expect(vue.length).toBeGreaterThan(0);
  });
});
