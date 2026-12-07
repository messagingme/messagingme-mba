import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAutomationStore } from '../../src/automation/store.pg';
import { cleDuReglage, marqueurDuRappel } from '../../src/automation/avant-date';

/**
 * LE CLAIM D'UN RAPPEL DE DATE, PAR DATE ET PAR RÉGLAGE (pilote Calendly du CSM, lot D ; décision de Julien du 2026-12-07),
 * contre un vrai Postgres. `markFired` est la seule garde atomique contre deux rappels facturés, et sa règle des anciens
 * marqueurs (la date seule vaut pour tout réglage, sinon une échéance publiée avant un déploiement repartirait après lui)
 * se lit en SQL (`strpos`, `split_part`) : aucun faux ne la prouve.
 *
 * Ne PAS le lancer en local : le DATABASE_URL du .env local pointe sur l'ancienne base de production (CLAUDE.md du dépôt).
 * La CI monte un Postgres jetable (job `integration`).
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('automations : le claim d un rappel par date et par réglage', () => {
  let pool: Pool;
  let store: PgAutomationStore;
  let tenantId = '';
  let automationId = '';
  const D = '2026-12-10T10:00';
  const R24 = cleDuReglage('avant', 1440, 'rdv');
  const R2 = cleDuReglage('avant', 120, 'rdv');
  let n = 0;
  /** Un contact neuf par cas : une ligne par couple automation/contact. */
  const contact = (): string => `3360000${String(++n).padStart(4, '0')}`;
  const marqueurEnBase = async (waId: string): Promise<string | null | undefined> => (await pool.query<{ fired_for: string | null }>(
    'select fired_for from automation_fires where automation_id = $1 and wa_id = $2', [automationId, waId],
  )).rows[0]?.fired_for;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgAutomationStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-automation-rappel-reglage') returning id`)).rows[0]!.id;
    const workflowId = (await pool.query<{ id: string }>(
      `insert into workflows (tenant_id, name, graph) values ($1, 'itest', '{"nodes":[],"edges":[]}'::jsonb) returning id`,
      [tenantId],
    )).rows[0]!.id;
    automationId = (await store.create(tenantId, {
      name: 'Rappel', triggerKind: 'avant_date', triggerConfig: { fieldKey: 'rdv', delai: 24, unite: 'heures', sens: 'avant' },
      conditionGroup: null, workflowId, startNodeId: null, cooldownSeconds: null, enabled: true, rayon: 'general',
    })).id;
  });

  afterAll(async () => {
    if (tenantId) await pool.query('delete from tenants where id = $1', [tenantId]);
    await pool.end();
  });

  it('🔴 même date, même réglage : le second claim est refusé', async () => {
    const wa = contact();
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(true);
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(false);
    expect(await marqueurEnBase(wa)).toBe(marqueurDuRappel(D, R24));
  });

  it('🔴 même date, AUTRE réglage : le claim passe, le marqueur prend le nouveau réglage, qui ne passe qu’une fois', async () => {
    const wa = contact();
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(true);
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R2))).toBe(true);
    expect(await marqueurEnBase(wa)).toBe(marqueurDuRappel(D, R2));
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R2))).toBe(false);
  });

  it('🔴 un marqueur d’AVANT le lot (la date seule) refuse le claim de la même date, sous tout réglage', async () => {
    const wa = contact();
    // Posé par l'ancien runner, juste avant un déploiement ; l'échéance republiée est consommée par le nouveau.
    expect(await store.markFired(automationId, wa, D)).toBe(true);
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(false);
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R2))).toBe(false);
    expect(await marqueurEnBase(wa)).toBe(D);
  });

  it('un marqueur d’avant le lot pour une AUTRE date ne refuse rien : un rendez-vous reporté redonne un rappel', async () => {
    const wa = contact();
    expect(await store.markFired(automationId, wa, '2026-12-03T09:00')).toBe(true);
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(true);
    expect(await marqueurEnBase(wa)).toBe(marqueurDuRappel(D, R24));
  });

  it('un tir sans marqueur ne refuse rien, et un tir sans marqueur passe toujours', async () => {
    const wa = contact();
    expect(await store.markFired(automationId, wa)).toBe(true);
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(true);
    expect(await store.markFired(automationId, wa)).toBe(true);
    expect(await marqueurEnBase(wa)).toBeNull();
  });

  it('un marqueur avec réglage d’une AUTRE date ne refuse rien (rendez-vous reporté, même réglage)', async () => {
    const wa = contact();
    expect(await store.markFired(automationId, wa, marqueurDuRappel('2026-12-03T09:00', R24))).toBe(true);
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(true);
  });

  it('un marqueur d’une autre famille (un uuid, l’automation ayant changé de déclencheur) ne refuse pas un rappel', async () => {
    const wa = contact();
    expect(await store.markFired(automationId, wa, randomUUID())).toBe(true);
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(true);
  });

  it('⚠️ l’asymétrie connue : après un marqueur avec réglage, un marqueur « date seule » de la même date passe', async () => {
    // Le seul chemin vers un marqueur « date seule » est une config devenue illisible, que le balayage ne publie plus, ou
    // une image d'avant le lot (un retour arrière : DEPLOY.md donne la requête à jouer avant). Épinglé pour rester su.
    const wa = contact();
    expect(await store.markFired(automationId, wa, marqueurDuRappel(D, R24))).toBe(true);
    expect(await store.markFired(automationId, wa, D)).toBe(true);
  });

  it('les marqueurs d’une autre famille gardent leur règle : une invitation Calendly ne passe qu’une fois', async () => {
    const wa = contact();
    const [inv1, inv2] = [randomUUID(), randomUUID()];
    expect(await store.markFired(automationId, wa, inv1)).toBe(true);
    expect(await store.markFired(automationId, wa, inv1)).toBe(false);
    expect(await store.markFired(automationId, wa, inv2)).toBe(true);
  });
});
