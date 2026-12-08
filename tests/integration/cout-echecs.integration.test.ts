import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgStatsStore } from '../../src/stats/store.pg';

// Ne PAS lancer ce fichier en local : le DATABASE_URL du .env local pointe sur l'ancienne base de production.
const url = process.env.DATABASE_URL ?? '';
const RANGE = { from: '2026-09-01', to: '2026-09-07' };
const ECHECS = ['wamid.ce-tpl-echec', 'wamid.ce-svc-echec', 'wamid.ce-scn-echec'];

/**
 * Meta ne facture qu'un message LIVRÉ. Un message du fil (Inbox, scénario, API) que Meta a dit en échec
 * (`conversation_messages.statut = 'failed'`, 0225) sort donc de chaque lecture de coût du fil : le graphe, le détail
 * par modèle, la fiche d'une campagne à scénario, le service du mois et le service par campagne. Un message sans
 * accusé (`statut` nul) reste compté : absence d'accusé n'est pas un échec.
 *
 * 🔴 LE DERNIER CAS PORTE LES DEUX SENS DANS UN SEUL RUN : les mêmes messages, repassés sans accusé, redeviennent
 * comptés. C'est l'exclusion, et rien d'autre, qui fait chaque chiffre.
 */
describe.skipIf(!url)('Coût : un message du fil en échec n’est pas facturé (Postgres réel)', () => {
  let pool: Pool;
  let store: PgStatsStore;
  let tenantId = '';
  let campaignId = '';
  let campagneScenario = '';
  const contacts: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    store = new PgStatsStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-cout-echecs') returning id`)).rows[0]!.id;
    for (const num of ['+33600000701', '+33600000702']) {
      contacts.push((await pool.query<{ id: string }>(
        `insert into contacts (tenant_id, phone_e164) values ($1, $2) returning id`, [tenantId, num],
      )).rows[0]!.id);
    }

    // --- 1. Une campagne à MODÈLE DIRECT, livrée : elle rend le service du contact imputable -------------------
    campaignId = (await pool.query<{ id: string }>(
      `insert into campaigns (tenant_id, name, category, template_name, channel)
       values ($1, 'itest-cout-echecs', 'marketing', 'itest_tpl_echecs', 'whatsapp') returning id`,
      [tenantId],
    )).rows[0]!.id;
    await pool.query(
      `insert into campaign_recipients (campaign_id, contact_id, to_e164, resolved_params, status, sent_at, message_id)
       values ($1, $2, '33600000701', '{}'::jsonb, 'sent', timestamptz '2026-09-05 08:00:00+00', 'wamid.ce-camp')`,
      [campaignId, contacts[0]],
    );

    // --- 2. Le fil du premier contact : un modèle et un service en échec, un modèle livré, un service sans accusé --
    const conv = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, contact_id, last_message_at, control_owner, is_test)
       values ($1, '33600000701', $2, now(), 'app_workflow', false) returning id`,
      [tenantId, contacts[0]],
    )).rows[0]!.id;
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, channel, template_name, template_category, created_at, meta_message_id, statut) values
         ($1, 'out', 'template', 'whatsapp', 'itest_tpl_inbox', 'utility', timestamptz '2026-09-05 09:00:00+00', 'wamid.ce-tpl-echec', 'failed'),
         ($1, 'out', 'template', 'whatsapp', 'itest_tpl_inbox', 'utility', timestamptz '2026-09-05 09:01:00+00', 'wamid.ce-tpl-livre', 'delivered'),
         ($1, 'out', 'text', 'whatsapp', null, null, timestamptz '2026-09-05 10:00:00+00', 'wamid.ce-svc-echec', 'failed'),
         ($1, 'out', 'text', 'whatsapp', null, null, timestamptz '2026-09-05 10:01:00+00', 'wamid.ce-svc-sans-accuse', null)`,
      [conv],
    );

    // --- 3. Une campagne SCÉNARIO et deux modèles de son parcours, l'un en échec --------------------------------
    const wf = (await pool.query<{ id: string }>(
      `insert into workflows (tenant_id, name) values ($1, 'itest-cout-echecs-wf') returning id`, [tenantId],
    )).rows[0]!.id;
    campagneScenario = (await pool.query<{ id: string }>(
      `insert into campaigns (tenant_id, name, category, workflow_id, channel)
       values ($1, 'itest-cout-echecs-scenario', 'marketing', $2, 'whatsapp') returning id`,
      [tenantId, wf],
    )).rows[0]!.id;
    await pool.query(
      `insert into campaign_recipients (campaign_id, contact_id, to_e164, resolved_params, status, claimed_at, sent_at, message_id)
       values ($1, $2, '+33600000702', '{}'::jsonb, 'sent', timestamptz '2026-09-05 11:00:00+00', timestamptz '2026-09-05 11:00:01+00', 'wf-run-ce')`,
      [campagneScenario, contacts[1]],
    );
    const convScenario = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, contact_id, last_message_at, control_owner, is_test)
       values ($1, '33600000702', $2, now(), 'app_workflow', false) returning id`,
      [tenantId, contacts[1]],
    )).rows[0]!.id;
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, channel, template_name, template_category, created_at, meta_message_id, statut) values
         ($1, 'out', 'template', 'whatsapp', 'itest_tpl_parcours', 'marketing', timestamptz '2026-09-05 11:00:02+00', 'wamid.ce-scn-echec', 'failed'),
         ($1, 'out', 'template', 'whatsapp', 'itest_tpl_parcours', 'marketing', timestamptz '2026-09-05 11:00:03+00', 'wamid.ce-scn-livre', 'read')`,
      [convScenario],
    );
  });

  afterAll(async () => {
    if (tenantId) await pool.query('delete from tenants where id = $1', [tenantId]);
    await pool.end();
  });

  const total = (rows: Array<{ count: number }>) => rows.reduce((a, r) => a + r.count, 0);
  const dans = (rows: Array<{ dansLaPeriode: number }>) => rows.reduce((a, r) => a + r.dansLaPeriode, 0);
  const fiche = async (id: string) => (await store.envoisDeLaCampagne(tenantId, id)).reduce((a, l) => a + l.total, 0);

  it('🔴 les modèles du fil en échec sortent du graphe et du détail par modèle', async () => {
    // La campagne directe, le modèle livré de l'Inbox et celui du parcours : les deux échecs sortent.
    expect(total(await store.getCostVolume(tenantId, RANGE, {}))).toBe(3);
    expect(total(await store.getTemplateBreakdown(tenantId, RANGE))).toBe(3);
  });

  it('🔴 la fiche d’une campagne à scénario ne compte pas le modèle de son parcours en échec', async () => {
    expect(await fiche(campagneScenario)).toBe(1);
  });

  it('🔴 un message de service en échec sort du mois ET de la campagne, un sans accusé y reste', async () => {
    expect(dans(await store.serviceParMois(tenantId, RANGE))).toBe(1);
    expect((await store.servicesParCampagne(tenantId, [campaignId], RANGE)).get(campaignId)).toBe(1);
  });

  it('🔴 LES DEUX SENS : repassés sans accusé, les mêmes messages redeviennent comptés', async () => {
    await pool.query(
      `update conversation_messages m set statut = null
         from conversations cv
        where cv.id = m.conversation_id and cv.tenant_id = $1 and m.meta_message_id = any($2::text[])`,
      [tenantId, ECHECS],
    );
    expect(total(await store.getCostVolume(tenantId, RANGE, {}))).toBe(5);
    expect(total(await store.getTemplateBreakdown(tenantId, RANGE))).toBe(5);
    expect(await fiche(campagneScenario)).toBe(2);
    expect(dans(await store.serviceParMois(tenantId, RANGE))).toBe(2);
    expect((await store.servicesParCampagne(tenantId, [campaignId], RANGE)).get(campaignId)).toBe(2);
  });
});
