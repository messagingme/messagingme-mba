import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgBoutonApresParcours } from '../../src/workflow/bouton-apres-parcours.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * CE QUE LA RELANCE D'UN ANCIEN BOUTON LIT EN BASE (MUTAC, 2026-12-17, `src/workflow/bouton-apres-parcours.pg.ts`) : le
 * bloc qui a envoyé le message cité À CE contact et quand, le modèle parti, un parcours du contact en cours, un parcours
 * d'événement de ce scénario. Chaque lecture est filtrée par l'espace et par le contact : un message d'un autre contact ou
 * d'un autre espace n'est jamais rejoué.
 */
describe.skipIf(!url)('PgBoutonApresParcours.contexteDuClic', () => {
  let pool: Pool;
  let store: PgBoutonApresParcours;
  let tenantId: string;
  let autreTenant: string;
  let workflowId: string;
  let autreWorkflow: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgBoutonApresParcours(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-bouton-apres-parcours') returning id`)).rows[0]!.id;
    autreTenant = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-bouton-apres-parcours-autre') returning id`)).rows[0]!.id;
    workflowId = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'itest-devis') returning id`, [tenantId])).rows[0]!.id;
    autreWorkflow = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'itest-autre') returning id`, [tenantId])).rows[0]!.id;
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[tenantId, autreTenant]]);
    await pool.end();
  });

  /** L'envoi d'un modèle par le bloc `tpl` à `waId`, il y a `depuis` : sa mesure `sent` et sa ligne dans le fil. */
  async function envoi(
    t: string, w: string, waId: string, wamid: string, modele: string | null, depuis = '1 minute', origine = 'scenario',
  ): Promise<void> {
    await pool.query(
      `insert into workflow_node_events (tenant_id, workflow_id, node_id, wa_id, kind, meta_message_id, at)
       values ($1, $2, 'tpl', $3, 'sent', $4, now() - $5::interval)`,
      [t, w, waId, wamid, depuis],
    );
    const conv = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id) values ($1, $2)
       on conflict (tenant_id, wa_id) do update set wa_id = excluded.wa_id returning id`,
      [t, waId],
    )).rows[0]!.id;
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, meta_message_id, template_name, origin)
       values ($1, 'out', 'template', 'Template', $2, $3, $4)`,
      [conv, wamid, modele, origine],
    );
  }
  /** La lecture du clic sur `btn:0`, avec le délai de double appui décidé (2 minutes). */
  const lire = (t: string, waId: string, wamid: string, bouton = 'btn:0') => store.contexteDuClic(t, waId, wamid, bouton, 120_000);
  /** Une mesure `reply_button` de ce bouton du bloc `tpl`, il y a `depuis`. */
  async function clic(waId: string, handle: string, depuis: string, w = workflowId): Promise<void> {
    await pool.query(
      `insert into workflow_node_events (tenant_id, workflow_id, node_id, wa_id, kind, handle, at)
       values ($1, $2, 'tpl', $3, 'reply_button', $4, now() - $5::interval)`,
      [tenantId, w, waId, handle, depuis],
    );
  }
  async function parcours(t: string, w: string, waId: string, status: string, evenement: object | null = null): Promise<void> {
    await pool.query(
      `insert into workflow_runs (workflow_id, tenant_id, wa_id, current_node, status, evenement) values ($1, $2, $3, 'tpl', $4, $5::jsonb)`,
      [w, t, waId, status, evenement === null ? null : JSON.stringify(evenement)],
    );
  }

  it('🔴 le cas MUTAC : le bloc, l’instant de l’envoi et le modèle parti ; le parcours fini ne compte pas', async () => {
    await envoi(tenantId, workflowId, '33600009401', 'wamid.itest.401', 'relance_pdf', '12 seconds');
    await parcours(tenantId, workflowId, '33600009401', 'done');
    const ctx = await lire(tenantId, '33600009401', 'wamid.itest.401');
    expect(ctx).toMatchObject({
      workflowId, nodeId: 'tpl', modele: 'relance_pdf', parcoursEnCours: false, scenarioDEvenement: false, prisRecemment: false,
    });
    expect(Date.now() - ctx!.envoyeLe.getTime()).toBeGreaterThan(5_000);
    expect(Date.now() - ctx!.envoyeLe.getTime()).toBeLessThan(5 * 60_000);
  });

  it('🔴 un message inconnu, celui d’un AUTRE contact ou d’un AUTRE espace : rien', async () => {
    await envoi(tenantId, workflowId, '33600009402', 'wamid.itest.402', 'relance_pdf');
    expect(await lire(tenantId, '33600009402', 'wamid.itest.inconnu')).toBeNull();
    expect(await lire(tenantId, '33600009499', 'wamid.itest.402')).toBeNull();
    expect(await lire(autreTenant, '33600009402', 'wamid.itest.402')).toBeNull();
  });

  it('un parcours du contact qui attend ou dort, dans N’IMPORTE quel scénario, est en cours ; un parcours remonté à l’équipe non', async () => {
    for (const [waId, status, enCours] of [['33600009403', 'waiting', true], ['33600009404', 'sleeping', true], ['33600009405', 'inbox', false]] as const) {
      await envoi(tenantId, workflowId, waId, `wamid.itest.${waId}`, 'relance_pdf');
      await parcours(tenantId, autreWorkflow, waId, status);
      expect((await lire(tenantId, waId, `wamid.itest.${waId}`))?.parcoursEnCours, status).toBe(enCours);
    }
  });

  it('🔴 un parcours en cours d’un autre CONTACT ou d’un autre ESPACE ne compte pas', async () => {
    await envoi(tenantId, workflowId, '33600009406', 'wamid.itest.406', 'relance_pdf');
    await parcours(tenantId, workflowId, '33600009407', 'waiting');
    const autreWf = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'itest-x') returning id`, [autreTenant])).rows[0]!.id;
    await parcours(autreTenant, autreWf, '33600009406', 'waiting');
    expect((await lire(tenantId, '33600009406', 'wamid.itest.406'))?.parcoursEnCours).toBe(false);
  });

  it('un parcours d’événement de CE scénario pour ce contact le dit, même fini ; celui d’un autre scénario non', async () => {
    const evenement = { origine: 'shopify:boutique:checkouts/create:itest', variables: {} };
    await envoi(tenantId, workflowId, '33600009408', 'wamid.itest.408', 'panier');
    await parcours(tenantId, workflowId, '33600009408', 'done', evenement);
    expect((await lire(tenantId, '33600009408', 'wamid.itest.408'))?.scenarioDEvenement).toBe(true);
    await envoi(tenantId, workflowId, '33600009409', 'wamid.itest.409', 'relance_pdf');
    await parcours(tenantId, autreWorkflow, '33600009409', 'done', { ...evenement, origine: 'shopify:boutique:checkouts/create:itest-2' });
    expect((await lire(tenantId, '33600009409', 'wamid.itest.409'))?.scenarioDEvenement).toBe(false);
  });

  it('🔴 le modèle ne se lit que dans la conversation de CE contact de CET espace', async () => {
    // Un identifiant Meta est unique : ce cas ne se produit pas en vrai, la garde est une ceinture, et ce test la tient.
    await pool.query(
      `insert into workflow_node_events (tenant_id, workflow_id, node_id, wa_id, kind, meta_message_id) values ($1, $2, 'tpl', '33600009411', 'sent', 'wamid.itest.411')`,
      [tenantId, workflowId],
    );
    const ailleurs = (await pool.query<{ id: string }>(`insert into conversations (tenant_id, wa_id) values ($1, '33600009411') returning id`, [autreTenant])).rows[0]!.id;
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, meta_message_id, template_name, origin) values ($1, 'out', 'template', 'T', 'wamid.itest.411', 'relance_pdf', 'scenario')`,
      [ailleurs],
    );
    expect((await lire(tenantId, '33600009411', 'wamid.itest.411'))?.modele).toBeNull();
  });

  it('🔴 le premier modèle d’un événement (envoyé par le moteur de campagne, origine `campagne`) n’a pas de modèle de scénario', async () => {
    await envoi(tenantId, workflowId, '33600009412', 'wamid.itest.412', 'panier', '1 minute', 'campagne');
    expect((await lire(tenantId, '33600009412', 'wamid.itest.412'))?.modele).toBeNull();
  });

  it('🔴 le double appui : CE bouton de CE bloc pris par CE contact depuis moins de 2 minutes ; sinon non', async () => {
    await envoi(tenantId, workflowId, '33600009413', 'wamid.itest.413', 'relance_pdf', '5 minutes');
    expect((await lire(tenantId, '33600009413', 'wamid.itest.413'))?.prisRecemment, 'jamais pris').toBe(false);
    await clic('33600009413', 'btn:0', '3 minutes');
    expect((await lire(tenantId, '33600009413', 'wamid.itest.413'))?.prisRecemment, 'pris il y a 3 minutes').toBe(false);
    await clic('33600009413', 'btn:1', '20 seconds');
    expect((await lire(tenantId, '33600009413', 'wamid.itest.413'))?.prisRecemment, 'un autre bouton').toBe(false);
    await clic('33600009414', 'btn:0', '20 seconds');
    expect((await lire(tenantId, '33600009413', 'wamid.itest.413'))?.prisRecemment, 'un autre contact').toBe(false);
    await clic('33600009413', 'btn:0', '20 seconds', autreWorkflow);
    expect((await lire(tenantId, '33600009413', 'wamid.itest.413'))?.prisRecemment, 'un autre scénario').toBe(false);
    await clic('33600009413', 'btn:0', '20 seconds');
    expect((await lire(tenantId, '33600009413', 'wamid.itest.413'))?.prisRecemment, 'le même bouton, il y a 20 s').toBe(true);
    expect((await lire(tenantId, '33600009413', 'wamid.itest.413', 'btn:1'))?.prisRecemment, 'btn:1 aussi pris il y a 20 s').toBe(true);
  });

  it('un envoi journalisé sans nom de modèle rend un modèle inconnu', async () => {
    await envoi(tenantId, workflowId, '33600009410', 'wamid.itest.410', null);
    expect((await lire(tenantId, '33600009410', 'wamid.itest.410'))?.modele).toBeNull();
  });
});
