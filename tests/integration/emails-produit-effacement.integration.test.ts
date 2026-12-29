import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgEmailsProduitStore } from '../../src/emails-produit/store.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';

// Ne PAS lancer ce fichier en local : le DATABASE_URL du .env local pointe sur une base réelle.
const url = process.env.DATABASE_URL ?? '';

/**
 * QUI EST PRÉVENU QUE SES CONVERSATIONS S'EFFACENT, ET POUR COMBIEN (2026-12-29).
 *
 * 🔴 Ce que l'e-mail annonce doit être ce que la purge fera : le dernier cas avance l'horloge de sept jours (les dates
 * reculent d'autant) et joue la VRAIE purge. Deux règles écrites séparément divergeraient sans que rien ne le dise.
 */
describe.skipIf(!url)('les effacements proches (Postgres réel)', () => {
  let pool: Pool;
  let store: PgEmailsProduitStore;
  const espaces: string[] = [];
  const DEMANDE = { cle: 'conversations_bientot_effacees', instance: 90, horizonJours: 7, silenceJours: 30, minimum: 5 } as const;

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    store = new PgEmailsProduitStore(pool);
  });
  afterAll(async () => {
    if (!pool) return;
    // Les clients d'abord : un marchand référence son agence.
    for (const t of [...espaces].reverse()) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  /** Un espace créé il y a `creeIlYa` jours, et une conversation par âge de dernier message, en jours. */
  async function espace(o: { creeIlYa?: number; ages?: number[]; reglage?: number; test?: boolean } = {}): Promise<string> {
    const t = (await pool.query<{ id: string }>(
      `insert into tenants (name, created_at) values ('itest-effacement', now() - make_interval(days => $1)) returning id`, [o.creeIlYa ?? 100],
    )).rows[0]!.id;
    espaces.push(t);
    if (o.reglage !== undefined) await pool.query('insert into tenant_settings (tenant_id, conversation_retention_days) values ($1, $2)', [t, o.reglage]);
    for (const [i, age] of (o.ages ?? []).entries()) {
      await pool.query(
        `insert into conversations (tenant_id, wa_id, last_message_at, is_test) values ($1, $2, now() - make_interval(hours => $3::int), $4)`,
        [t, `3360001${String(i).padStart(4, '0')}`, Math.round(age * 24), o.test ?? false],
      );
    }
    return t;
  }
  const annonce = async (t: string, p: Partial<typeof DEMANDE> | { instance?: number; minimum?: number } = {}): Promise<number | undefined> =>
    (await store.effacementsProches({ ...DEMANDE, ...p })).find((e) => e.tenantId === t)?.conversations;
  /** Cinq conversations qui s'effacent dans la semaine. */
  const CINQ = [24, 25, 26, 27, 29];

  it('🔴 compte ce qui s’efface dans les sept jours, et rien d’autre ; sous le minimum, l’espace n’est pas rendu', async () => {
    // 22 jours : elle aura 29 jours dans une semaine, elle reste.
    expect(await annonce(await espace({ ages: [...CINQ, 22, 10, 1] }))).toBe(5);
    expect(await annonce(await espace({ ages: CINQ.slice(1) }))).toBeUndefined();
    expect(await annonce(await espace({ ages: CINQ, test: true }))).toBeUndefined();
  });

  it('🔴 la grâce d’un espace neuf : rien tant qu’elle dépasse la semaine, tout dès qu’elle finit dedans', async () => {
    expect(await annonce(await espace({ creeIlYa: 20, ages: CINQ }))).toBeUndefined();
    expect(await annonce(await espace({ creeIlYa: 24, ages: CINQ }))).toBe(5);
    // Un historique importé, déjà au-delà des trente jours : il part le jour où la grâce finit.
    expect(await annonce(await espace({ creeIlYa: 24, ages: [31, 35, 40, 45, 50] }))).toBe(5);
  });

  it('🔴 seulement ce que le Pro garderait : ni plus vieux que sa durée, ni sous un réglage plus court que la sienne', async () => {
    // À 54 jours, la conversation en aura 61 dans une semaine : le Pro l'effacerait aussi.
    expect(await annonce(await espace({ creeIlYa: 24, ages: [...CINQ, 54, 70] }))).toBe(5);
    expect(await annonce(await espace({ ages: CINQ, reglage: 45 }))).toBeUndefined();
    expect(await annonce(await espace({ ages: CINQ, reglage: 30 }))).toBeUndefined();
    // « Jamais » et une durée plus longue ne dépassent pas la grille : la purge efface quand même, l'e-mail le dit.
    expect(await annonce(await espace({ ages: CINQ, reglage: 0 }))).toBe(5);
    expect(await annonce(await espace({ ages: CINQ, reglage: 365 }))).toBe(5);
  });

  it('🔴 la Free seule : ni Pro, ni Solo, ni agence, ni son marchand, ni un espace verrouillé', async () => {
    for (const formule of ['pro', 'solo']) {
      const t = await espace({ ages: CINQ });
      await pool.query(
        `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule) values ($1, $2, 'mois', true, 'actif', $3)`,
        [`sub_itesteff${espaces.length}`, t, formule],
      );
      expect((await pool.query<{ o: string }>('select offre_de_l_espace($1) as o', [t])).rows[0]!.o).toBe(formule);
      expect(await annonce(t), formule).toBeUndefined();
    }
    const agence = await espace({ ages: CINQ });
    const a = (await pool.query<{ id: string }>(`insert into agences (tenant_id, nom) values ($1, 'Agence') returning id`, [agence])).rows[0]!.id;
    const marchand = await espace({ ages: CINQ });
    await pool.query(`update tenants set agence_id = $2, formule_agence = 'base', formule_agence_le = now() - interval '200 days' where id = $1`, [marchand, a]);
    const verrouille = await espace({ ages: CINQ });
    await pool.query(`update tenants set status = 'locked' where id = $1`, [verrouille]);
    for (const t of [agence, marchand, verrouille]) expect(await annonce(t)).toBeUndefined();
  });

  it('🔴 un espace prévenu se tait trente jours ; un autre e-mail ne le fait pas taire ; la purge éteinte n’annonce rien', async () => {
    const t = await espace({ ages: CINQ });
    expect(await annonce(t, { instance: 0 })).toBeUndefined();
    const ident = (await pool.query<{ id: string }>(`insert into identities (email) values ('itest-effacement-' || gen_random_uuid() || '@example.test') returning id`)).rows[0]!.id;
    await store.reserver({ tenantId: t, cle: 'limite_contacts_80', occasion: 'x', identites: [ident], valeurs: {} });
    expect(await annonce(t)).toBe(5);
    const [envoi] = await store.reserver({ tenantId: t, cle: DEMANDE.cle, occasion: 'jour:x', identites: [ident], valeurs: {} });
    expect(await annonce(t)).toBeUndefined();
    await pool.query(`update emails_produit_envois set cree_le = now() - interval '31 days' where id = $1`, [envoi]);
    expect(await annonce(t)).toBe(5);
    await pool.query('delete from identities where id = $1', [ident]);
  });

  it('🔴 revenu d’un Pro ou d’un essai : la grâce de trente jours part de ce retour, pas de la création', async () => {
    const [pro, essai] = [await espace({ creeIlYa: 200, ages: CINQ }), await espace({ creeIlYa: 200, ages: CINQ })];
    const finir = async (jours: number) => {
      await pool.query('update abonnements_offre set fini_le = now() - make_interval(days => $2) where tenant_id = $1', [pro, jours]);
      await pool.query('update tenants set essai_debut_le = now() - interval \'60 days\', essai_formule = \'pro\', essai_fin_le = now() - make_interval(days => $2) where id = $1', [essai, jours]);
    };
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule, fini_le, fin_raison)
       values ('sub_itestefffini', $1, 'mois', true, 'resilie', 'pro', now(), 'resiliation')`, [pro],
    );
    await finir(10);
    expect([await annonce(pro), await annonce(essai)]).toEqual([undefined, undefined]);
    await finir(24);
    expect([await annonce(pro), await annonce(essai)]).toEqual([5, 5]);
  });

  it('🔴 un espace neuf qui paie garde tout son historique jusqu’à ses trente jours ; ensuite, la durée de sa formule', async () => {
    const espacesNeufs: string[] = [];
    for (const formule of ['pro', 'solo']) {
      const t = await espace({ creeIlYa: 20, ages: [5, 35, 45, 75] });
      await pool.query(`insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule) values ($1, $2, 'mois', true, 'actif', $3)`, [`sub_itesteffneuf${formule}`, t, formule]);
      espacesNeufs.push(t);
    }
    const purger = async () => {
      await new PgInboxStore(pool).purgeConversationsOlderThan(90, 100_000);
      return Promise.all(espacesNeufs.map(async (t) => Number((await pool.query('select count(*) as n from conversations where tenant_id = $1', [t])).rows[0]!.n)));
    };
    expect(await purger()).toEqual([4, 4]);
    await pool.query(`update tenants set created_at = created_at - interval '11 days' where id = any($1::uuid[])`, [espacesNeufs]);
    expect(await purger()).toEqual([3, 1]);
  });

  it('🔴 l’annonce est ce que la VRAIE purge efface une semaine plus tard, et le Pro l’aurait gardé', async () => {
    const [enGrace, ouvert, enPro] = [
      await espace({ creeIlYa: 24, ages: [...CINQ, 22, 33, 5] }), await espace({ creeIlYa: 200, ages: [...CINQ, 23.5, 22, 5] }), await espace({ creeIlYa: 200, ages: CINQ }),
    ];
    const annonces = [await annonce(enGrace), await annonce(ouvert)];
    expect([...annonces, await annonce(enPro)]).toEqual([6, 6, 5]);
    // Le troisième a suivi le conseil.
    await pool.query(`insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule) values ('sub_itesteffpro', $1, 'mois', true, 'actif', 'pro')`, [enPro]);
    const compte = async (t: string) => Number((await pool.query('select count(*) as n from conversations where tenant_id = $1', [t])).rows[0]!.n);
    const avant = [await compte(enGrace), await compte(ouvert), await compte(enPro)];
    await pool.query(`update tenants set created_at = created_at - interval '7 days' where id = any($1::uuid[])`, [[enGrace, ouvert, enPro]]);
    await pool.query(`update conversations set last_message_at = last_message_at - interval '7 days' where tenant_id = any($1::uuid[])`, [[enGrace, ouvert, enPro]]);
    await new PgInboxStore(pool).purgeConversationsOlderThan(90, 100_000);
    expect([avant[0]! - await compte(enGrace), avant[1]! - await compte(ouvert), avant[2]! - await compte(enPro)]).toEqual([...annonces, 0]);
    // Un historique importé plus vieux que la durée du Pro s'efface en plus : « au moins » est le mot juste.
    const importe = await espace({ creeIlYa: 24, ages: [...CINQ, 54, 70] });
    expect(await annonce(importe)).toBe(5);
    await pool.query(`update tenants set created_at = created_at - interval '7 days' where id = $1`, [importe]);
    await pool.query(`update conversations set last_message_at = last_message_at - interval '7 days' where tenant_id = $1`, [importe]);
    await new PgInboxStore(pool).purgeConversationsOlderThan(90, 100_000);
    expect(await compte(importe)).toBe(0);
  });
});
