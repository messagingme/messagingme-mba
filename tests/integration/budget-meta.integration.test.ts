import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgBudgetMetaStore } from '../../src/budget-meta/budget.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * Le magasin du budget mensuel des messages WhatsApp (migration 0358, plan docs/superpowers/plans/2026-12-15-budget-messages-meta.md,
 * lot 2).
 *
 * 🔴 POURQUOI EN INTÉGRATION. Tout ce qui compte est du SQL : la réservation est UNE instruction (le compteur remis à zéro
 * au mois nouveau, le montant ajouté seulement s'il tient, la réservation insérée avec lui), deux envois simultanés ne
 * passent pas sur le même centime, et rendre ou corriger une réservation d'un mois passé ne touche pas le compteur du mois.
 * Un faux magasin dirait oui à tout.
 *
 * Jamais joué en local (le DATABASE_URL local pointe l'ancienne production) : joué par le job `integration`, et avant le
 * push sur le banc PGlite (`docs/prive/banc`), qui ne prouve pas la concurrence (une seule session).
 */
describe.skipIf(!url)('budget mensuel des messages WhatsApp (Postgres)', () => {
  let pool: Pool;
  let budgets: PgBudgetMetaStore;
  let t: string;
  let autre: string;
  const NUMERO = 'pn-budget-itest';

  const reserver = (montant: number, mois = '2026-12', categorie: 'marketing' | 'utility' | 'service' = 'marketing') =>
    budgets.reserver({ tenantId: t, phoneNumberId: NUMERO, pays: 'DE', categorie, montantMicroEur: montant, mois });

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 8 });
    budgets = new PgBudgetMetaStore(pool);
    t = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-budget') returning id`)).rows[0]!.id;
    autre = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-budget-autre') returning id`)).rows[0]!.id;
  });

  afterAll(async () => {
    if (t) await pool.query('delete from tenants where id = $1', [t]);
    if (autre) await pool.query('delete from tenants where id = $1', [autre]);
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query('delete from conversations where tenant_id = any($1::uuid[])', [[t, autre]]);
    await pool.query('delete from budget_meta_reservations where tenant_id = any($1::uuid[])', [[t, autre]]);
    await pool.query('delete from budgets_messages_meta where tenant_id = any($1::uuid[])', [[t, autre]]);
  });

  it('sans budget : rien à lire, et une réservation le dit sans rien écrire', async () => {
    expect(await budgets.lire(t)).toBeNull();
    expect(await reserver(100_000)).toEqual({ ok: false, sansBudget: true });
    const n = await pool.query('select 1 from budget_meta_reservations where tenant_id = $1', [t]);
    expect(n.rowCount).toBe(0);
  });

  it('fixer un budget le pose sur le mois donné, compteur à zéro ; le changer garde le compteur et la date de pose', async () => {
    await budgets.fixer(t, 5_000_000, 'admin@exemple.fr', '2026-12');
    const b1 = (await budgets.lire(t))!;
    expect(b1).toMatchObject({ tenantId: t, montantMicroEur: 5_000_000, mois: '2026-12', consommeMicroEur: 0 });
    expect((await reserver(1_000_000)).ok).toBe(true);
    await budgets.fixer(t, 8_000_000, 'admin@exemple.fr', '2026-12');
    const b2 = (await budgets.lire(t))!;
    expect(b2.montantMicroEur).toBe(8_000_000);
    expect(b2.consommeMicroEur).toBe(1_000_000);
    expect(b2.poseLe.getTime()).toBe(b1.poseLe.getTime());
  });

  it('retirer le budget supprime sa ligne : le comportement d’avant revient', async () => {
    await budgets.fixer(t, 5_000_000, null, '2026-12');
    await budgets.retirer(t);
    expect(await budgets.lire(t)).toBeNull();
  });

  it('🔴 deux réservations simultanées sur un restant qui n’en couvre qu’une : une seule passe', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    const issues = await Promise.all([reserver(600_000), reserver(600_000)]);
    expect(issues.filter((i) => i.ok)).toHaveLength(1);
    expect((await budgets.lire(t))!.consommeMicroEur).toBe(600_000);
  });

  it('une réservation qui ne tient pas est refusée, avec le restant, sans rien écrire', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    expect((await reserver(700_000)).ok).toBe(true);
    expect(await reserver(400_000)).toEqual({ ok: false, restantMicroEur: 300_000 });
    expect((await budgets.lire(t))!.consommeMicroEur).toBe(700_000);
  });

  it('une réservation qui passe rend le consommé d’avant et d’après, et le budget', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    await reserver(200_000);
    const i = await reserver(300_000);
    expect(i).toMatchObject({ ok: true, avantMicroEur: 200_000, apresMicroEur: 500_000, montantBudgetMicroEur: 1_000_000 });
  });

  it('🔴 au changement de mois, le compteur repart de zéro dans la même instruction', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-11');
    expect((await budgets.reserver({ tenantId: t, phoneNumberId: NUMERO, pays: 'DE', categorie: 'marketing', montantMicroEur: 900_000, mois: '2026-11' })).ok).toBe(true);
    const i = await reserver(800_000, '2026-12');
    expect(i).toMatchObject({ ok: true, avantMicroEur: 0, apresMicroEur: 800_000 });
    expect(await budgets.lire(t)).toMatchObject({ mois: '2026-12', consommeMicroEur: 800_000 });
  });

  it('🔴 une horloge en retard au changement de mois ne remet pas le compteur en arrière : elle compte sur le mois le plus récent', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    await reserver(700_000, '2027-01');
    const enRetard = await reserver(200_000, '2026-12');
    expect(enRetard).toMatchObject({ ok: true, avantMicroEur: 700_000, apresMicroEur: 900_000 });
    expect(await reserver(200_000, '2026-12')).toEqual({ ok: false, restantMicroEur: 100_000 });
    expect(await budgets.lire(t)).toMatchObject({ mois: '2027-01', consommeMicroEur: 900_000 });
    if (!enRetard.ok || !('reservationId' in enRetard)) throw new Error('réservation attendue');
    const r = await pool.query<{ mois: string }>('select mois from budget_meta_reservations where id = $1', [enRetard.reservationId]);
    expect(r.rows[0]!.mois).toBe('2027-01');
  });

  it('🔴 rendre une réservation du mois précédent ne touche pas le compteur du mois', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-11');
    const ancienne = await budgets.reserver({ tenantId: t, phoneNumberId: NUMERO, pays: 'DE', categorie: 'marketing', montantMicroEur: 500_000, mois: '2026-11' });
    await reserver(300_000, '2026-12');
    if (!ancienne.ok || !('reservationId' in ancienne)) throw new Error('réservation attendue');
    await budgets.rendre(ancienne.reservationId);
    expect(await budgets.lire(t)).toMatchObject({ mois: '2026-12', consommeMicroEur: 300_000 });
  });

  it('rendre une réservation du mois la retire du compteur, une seule fois', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    const i = await reserver(400_000);
    if (!i.ok || !('reservationId' in i)) throw new Error('réservation attendue');
    await budgets.rendre(i.reservationId);
    await budgets.rendre(i.reservationId);
    expect((await budgets.lire(t))!.consommeMicroEur).toBe(0);
  });

  it('🔴 corriger par wamid bouge le compteur de l’écart, une seule fois', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    const i = await reserver(100_000, '2026-12', 'utility');
    if (!i.ok || !('reservationId' in i)) throw new Error('réservation attendue');
    await budgets.rattacher(i.reservationId, 'wamid.corrige');
    await budgets.corrigerParWamid(t, 'wamid.corrige', 'marketing', 250_000);
    await budgets.corrigerParWamid(t, 'wamid.corrige', 'marketing', 900_000);
    expect((await budgets.lire(t))!.consommeMicroEur).toBe(250_000);
    expect(await budgets.reservationDuWamid(t, 'wamid.corrige')).toMatchObject({ categorie: 'marketing', montantMicroEur: 250_000, etat: 'ajuste', mois: '2026-12' });
  });

  it('rendre par wamid retire la réservation du compteur, et une réservation d’un autre espace reste intouchée', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    const i = await reserver(400_000);
    if (!i.ok || !('reservationId' in i)) throw new Error('réservation attendue');
    await budgets.rattacher(i.reservationId, 'wamid.rendu');
    await budgets.rendreParWamid(autre, 'wamid.rendu');
    expect((await budgets.lire(t))!.consommeMicroEur).toBe(400_000);
    await budgets.rendreParWamid(t, 'wamid.rendu');
    expect((await budgets.lire(t))!.consommeMicroEur).toBe(0);
    expect(await budgets.reservationDuWamid(autre, 'wamid.rendu')).toBeNull();
  });

  it('🔴 un montant nul passe même avec le budget baissé sous le consommé', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    await reserver(900_000);
    await budgets.fixer(t, 500_000, null, '2026-12');
    expect((await reserver(1)).ok).toBe(false);
    expect((await reserver(0, '2026-12', 'utility')).ok).toBe(true);
  });

  it('la franchise compte les services du numéro dans le mois (UTC), sans les rendus, jusqu’au plafond', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    for (let k = 0; k < 3; k++) await reserver(0, '2026-12', 'service');
    const rendue = await reserver(0, '2026-12', 'service');
    if (!rendue.ok || !('reservationId' in rendue)) throw new Error('réservation attendue');
    await budgets.rendre(rendue.reservationId);
    const mois = new Date().toISOString().slice(0, 7);
    expect(await budgets.serviceDuMois(NUMERO, mois, 2)).toBe(2);
    expect(await budgets.serviceDuMois(NUMERO, mois, 1000)).toBe(3);
  });

  it('l’espace d’un numéro : seulement s’il a un budget', async () => {
    await pool.query(`insert into waba (id, tenant_id, name) values ('waba-budget-itest', $1, 'itest') on conflict (id) do nothing`, [t]);
    await pool.query(
      `insert into phone_numbers (id, waba_id, tenant_id) values ('pn-budget-espace', 'waba-budget-itest', $1) on conflict (id) do nothing`,
      [t],
    );
    try {
      expect(await budgets.espaceDuNumero('pn-budget-espace')).toBeNull();
      await budgets.fixer(t, 1_000_000, null, '2026-12');
      expect(await budgets.espaceDuNumero('pn-budget-espace')).toBe(t);
      expect(await budgets.espaceDuNumero('pn-inconnu')).toBeNull();
    } finally {
      await pool.query(`delete from waba where id = 'waba-budget-itest'`);
    }
  });

  it('🔴 rendre ou corriger par wamid une réservation du mois précédent laisse le compteur du mois intact', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-11');
    const ancienne = await budgets.reserver({ tenantId: t, phoneNumberId: NUMERO, pays: 'DE', categorie: 'utility', montantMicroEur: 100_000, mois: '2026-11' });
    const autre = await budgets.reserver({ tenantId: t, phoneNumberId: NUMERO, pays: 'DE', categorie: 'utility', montantMicroEur: 100_000, mois: '2026-11' });
    if (!ancienne.ok || !('reservationId' in ancienne) || !autre.ok || !('reservationId' in autre)) throw new Error('réservations attendues');
    await budgets.rattacher(ancienne.reservationId, 'wamid.nov.1');
    await budgets.rattacher(autre.reservationId, 'wamid.nov.2');
    await reserver(300_000, '2026-12');
    await budgets.rendreParWamid(t, 'wamid.nov.1');
    await budgets.corrigerParWamid(t, 'wamid.nov.2', 'marketing', 900_000);
    expect(await budgets.lire(t)).toMatchObject({ mois: '2026-12', consommeMicroEur: 300_000 });
  });

  it('🔴 la première réservation d’un mois neuf, même à 0 €, remet le compteur à zéro', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-11');
    await budgets.reserver({ tenantId: t, phoneNumberId: NUMERO, pays: 'DE', categorie: 'marketing', montantMicroEur: 900_000, mois: '2026-11' });
    expect((await reserver(0, '2026-12', 'utility')).ok).toBe(true);
    expect(await budgets.lire(t)).toMatchObject({ mois: '2026-12', consommeMicroEur: 0 });
  });

  it('🔴 retiré puis reposé dans le même mois : une réservation d’avant la pose, rendue ou corrigée, ne touche pas le nouveau compteur', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    const avant = await reserver(400_000);
    const avant2 = await reserver(100_000, '2026-12', 'utility');
    if (!avant.ok || !('reservationId' in avant) || !avant2.ok || !('reservationId' in avant2)) throw new Error('réservations attendues');
    await budgets.rattacher(avant2.reservationId, 'wamid.avant.pose');
    await budgets.retirer(t);
    // La nouvelle pose date d'après les réservations : l'horloge de la base avance entre les deux instructions.
    await pool.query('select pg_sleep(0.01)');
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    await reserver(200_000);
    await budgets.rendre(avant.reservationId);
    await budgets.corrigerParWamid(t, 'wamid.avant.pose', 'marketing', 900_000);
    expect((await budgets.lire(t))!.consommeMicroEur).toBe(200_000);
  });

  it('le dernier message ENTRANT WhatsApp d’un contact, dans son espace seulement (la fenêtre gratuite de la garde)', async () => {
    const inbox = new PgInboxStore(pool);
    const conv = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id) values ($1, '4915112345678') returning id`, [t],
    )).rows[0]!.id;
    expect(await inbox.dernierEntrantWhatsapp(t, '4915112345678')).toBeNull();
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel) values
         ($1, 'in', 'text', 'x', '2026-12-15T08:00:00Z', 'whatsapp'),
         ($1, 'in', 'text', 'x', '2026-12-15T09:00:00Z', 'rcs'),
         ($1, 'out', 'text', 'x', '2026-12-15T10:00:00Z', 'whatsapp')`,
      [conv],
    );
    expect((await inbox.dernierEntrantWhatsapp(t, '4915112345678'))?.toISOString()).toBe('2026-12-15T08:00:00.000Z');
    expect(await inbox.dernierEntrantWhatsapp(autre, '4915112345678')).toBeNull();
    expect(await inbox.dernierEntrantWhatsapp(t, '33600000000')).toBeNull();
  });

  it('marquer la livraison date la réservation une fois', async () => {
    await budgets.fixer(t, 1_000_000, null, '2026-12');
    const i = await reserver(100_000);
    if (!i.ok || !('reservationId' in i)) throw new Error('réservation attendue');
    await budgets.rattacher(i.reservationId, 'wamid.livre');
    await budgets.marquerLivre(t, 'wamid.livre', new Date('2026-12-15T10:00:00Z'));
    await budgets.marquerLivre(t, 'wamid.livre', new Date('2026-12-16T10:00:00Z'));
    const r = await pool.query<{ livre_le: Date }>('select livre_le from budget_meta_reservations where id = $1', [i.reservationId]);
    expect(r.rows[0]!.livre_le.toISOString()).toBe('2026-12-15T10:00:00.000Z');
  });
});
