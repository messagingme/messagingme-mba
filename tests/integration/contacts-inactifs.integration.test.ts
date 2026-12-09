import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgTenantSettingsStore } from '../../src/settings/store.pg';

/**
 * « EFFACER LES CONTACTS SANS MESSAGE DEPUIS X JOURS » (décision de Julien du 2026-12-07, plan
 * `docs/superpowers/plans/2026-12-07-contacts-inactifs.md`), sur une vraie base : le choix des fiches (aucune conversation
 * avec un message depuis X jours, reçu ou envoyé ; sans conversation, X jours après la création), la correspondance par
 * les chiffres du numéro et par le BSUID, l'ordre et la taille d'un lot, la purge existante ; jamais un Pro, une Free ni
 * un espace sans réglage.
 *
 * ⚠️ Ne PAS le lancer en local : le `DATABASE_URL` du `.env` local pointe sur une base de production. La CI monte un
 * Postgres jetable pour ça (job `integration`), et le banc PGlite le joue sans base.
 */
const url = process.env.DATABASE_URL ?? '';
const X = 10;
/** La conservation des conversations de l'espace, au-dessus de X : la règle joue. */
const CONSERVATION = 90;
const tel = (n: number) => `+3369996${String(n).padStart(4, '0')}`;
const chiffres = (n: number) => tel(n).slice(1);

describe.skipIf(!url)('les contacts sans message depuis X jours', () => {
  let pool: Pool;
  let t = '';
  let store: PgContactStore;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgContactStore(pool);
    t = (await pool.query<{ id: string }>(`insert into tenants (name, offre_business) values ('itest-inactifs', true) returning id`)).rows[0]!.id;
  });
  beforeEach(async () => {
    await pool.query('delete from conversations where tenant_id = $1', [t]);
    await pool.query('delete from contacts where tenant_id = $1', [t]);
    await pool.query('update tenants set offre_business = true where id = $1', [t]);
    await pool.query(
      `insert into tenant_settings (tenant_id, contacts_inactifs_jours) values ($1, $2)
       on conflict (tenant_id) do update set contacts_inactifs_jours = excluded.contacts_inactifs_jours`,
      [t, X],
    );
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  /** Une fiche créée il y a `creeIlYa` jours (plus `minutes` pour ordonner), son numéro et son BSUID facultatifs. */
  async function fiche(o: {
    n?: number; bsuid?: string; creeIlYa: number; minutes?: number; purgee?: boolean; activiteIlYa?: number; espace?: string;
  }): Promise<string> {
    return (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, bsuid, created_at, anonymized_at, derniere_activite_le)
       values ($1, $2, $3, now() - make_interval(days => $4, mins => $5), case when $6 then now() else null end,
               case when $7::int is null then null else now() - make_interval(days => $7::int) end) returning id`,
      [o.espace ?? t, o.n === undefined ? null : tel(o.n), o.bsuid ?? null, o.creeIlYa, o.minutes ?? 0, o.purgee === true, o.activiteIlYa ?? null],
    )).rows[0]!.id;
  }
  /** Une conversation sur ce `wa_id`, dont le dernier message (reçu ou envoyé) date de `ilYa` jours. */
  async function conversation(waId: string, ilYa: number, direction: 'in' | 'out' = 'in'): Promise<void> {
    await pool.query(
      `insert into conversations (tenant_id, wa_id, last_message_at, last_direction) values ($1, $2, now() - make_interval(days => $3), $4)`,
      [t, waId, ilYa, direction],
    );
  }
  const actives = async (): Promise<string[]> => (await pool.query<{ id: string }>(
    `select id from contacts where tenant_id = $1 and deleted_at is null and anonymized_at is null order by id`, [t],
  )).rows.map((r) => r.id);
  const fils = async (): Promise<string[]> => (await pool.query<{ wa_id: string }>(
    'select wa_id from conversations where tenant_id = $1 order by wa_id', [t],
  )).rows.map((r) => r.wa_id);

  it('🔴 part : sans message depuis X jours, ou sans conversation X jours après sa création ; reste : un message récent, reçu ou envoyé', async () => {
    const vieux = await fiche({ n: 1, creeIlYa: 30, minutes: 3 });
    await conversation(chiffres(1), 20);
    const campagne = await fiche({ n: 2, creeIlYa: 30 });
    await conversation(chiffres(2), 2, 'out');
    const importe = await fiche({ n: 3, creeIlYa: 30, minutes: 2 });
    const recent = await fiche({ n: 4, creeIlYa: 2 });
    // Deux conversations : la vieille par le numéro, la récente par le BSUID. La plus récente garde la fiche.
    const deuxFils = await fiche({ n: 5, bsuid: 'itest-bsuid-inactif-5', creeIlYa: 30 });
    await conversation(chiffres(5), 20);
    await conversation('itest-bsuid-inactif-5', 1);
    // Le BSUID seul, sans numéro : la vieille conversation se rattache par lui.
    const bsuidSeul = await fiche({ bsuid: 'itest-bsuid-inactif-6', creeIlYa: 30, minutes: 1 });
    await conversation('itest-bsuid-inactif-6', 20);
    // Une fiche déjà purgée n'est ni comptée ni choisie.
    await fiche({ n: 7, creeIlYa: 30, purgee: true });

    expect(await store.espacesAContactsInactifs()).toContain(t);
    expect(await store.compterInactifs(t, X)).toBe(3);
    // Avec un X plus long, les conversations d'il y a 20 jours sont récentes : seule la fiche sans conversation part.
    expect(await store.compterInactifs(t, 25)).toBe(1);

    const fait = await store.purgerInactifs(t, 200, CONSERVATION);
    // Les plus anciennes d'abord (`created_at`, puis `id`).
    expect(fait).toEqual({ ids: [vieux, importe, bsuidSeul], listeAgent: [], jours: X, effacement: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(await actives()).toEqual([campagne, recent, deuxFils].sort());
    // La purge existante : la conversation de la fiche purgée part avec elle, les autres restent.
    expect(await fils()).toEqual([chiffres(2), chiffres(5), 'itest-bsuid-inactif-5'].sort());
    // Rien de plus au passage suivant.
    expect(await store.purgerInactifs(t, 200, CONSERVATION)).toEqual({ ids: [], listeAgent: [], jours: null, effacement: null });
  });

  it('un lot s’arrête à sa taille, les plus anciennes d’abord ; le suivant reprend', async () => {
    const a = await fiche({ n: 11, creeIlYa: 30, minutes: 3 });
    const b = await fiche({ n: 12, creeIlYa: 30, minutes: 2 });
    const c = await fiche({ n: 13, creeIlYa: 30, minutes: 1 });
    expect((await store.purgerInactifs(t, 2, CONSERVATION)).ids).toEqual([a, b]);
    expect((await store.purgerInactifs(t, 2, CONSERVATION)).ids).toEqual([c]);
  });

  it('🔴 jamais un Pro ni une Free (le réglage gardé en base, sans effet), ni un espace sans réglage', async () => {
    const f = await fiche({ n: 21, creeIlYa: 30 });
    await pool.query('update tenants set offre_business = false where id = $1', [t]);
    expect(await store.espacesAContactsInactifs()).not.toContain(t);
    expect((await store.purgerInactifs(t, 200, CONSERVATION)).ids).toEqual([]);
    await pool.query('update tenants set offre_business = true where id = $1', [t]);
    await new PgTenantSettingsStore(pool).setContactsInactifsJours(t, null);
    expect(await new PgTenantSettingsStore(pool).contactsInactifsJours(t)).toBeNull();
    expect(await store.espacesAContactsInactifs()).not.toContain(t);
    expect((await store.purgerInactifs(t, 200, CONSERVATION)).ids).toEqual([]);
    expect(await actives()).toEqual([f]);
  });

  it('🔴 un contact qui a écrit depuis X jours reste, même quand sa conversation est partie plus tôt (sa date d’activité)', async () => {
    const aEcrit = await fiche({ n: 31, creeIlYa: 30, activiteIlYa: 3 });
    const ancien = await fiche({ n: 32, creeIlYa: 30, activiteIlYa: 20 });
    expect((await store.purgerInactifs(t, 200, CONSERVATION)).ids).toEqual([ancien]);
    expect(await actives()).toEqual([aEcrit]);
  });

  it('🔴 un X plus long que la conservation de l’espace ne purge rien ; une conservation « jamais » (0) laisse jouer la règle', async () => {
    const f = await fiche({ n: 41, creeIlYa: 30 });
    expect((await store.purgerInactifs(t, 200, X - 1)).ids).toEqual([]);
    expect(await actives()).toEqual([f]);
    expect((await store.purgerInactifs(t, 200, X)).ids).toEqual([f]);
    const g = await fiche({ n: 42, creeIlYa: 30 });
    expect((await store.purgerInactifs(t, 200, 0)).ids).toEqual([g]);
  });

  it('🔴 un espace n’est jamais touché par la purge d’un autre, ni compté dans son aperçu', async () => {
    const u = (await pool.query<{ id: string }>(`insert into tenants (name, offre_business) values ('itest-inactifs-voisin', true) returning id`)).rows[0]!.id;
    try {
      await pool.query('insert into tenant_settings (tenant_id, contacts_inactifs_jours) values ($1, $2)', [u, X]);
      const chezLeVoisin = await fiche({ n: 51, creeIlYa: 30, espace: u });
      // Sa conversation récente porte le même numéro qu'une fiche de l'espace : elle ne la protège pas.
      await pool.query(`insert into conversations (tenant_id, wa_id, last_message_at) values ($1, $2, now())`, [u, chiffres(52)]);
      const ici = await fiche({ n: 52, creeIlYa: 30 });
      expect(await store.compterInactifs(t, X)).toBe(1);
      expect((await store.purgerInactifs(t, 200, CONSERVATION)).ids).toEqual([ici]);
      const reste = await pool.query<{ anonymized_at: Date | null }>('select anonymized_at from contacts where id = $1', [chezLeVoisin]);
      expect(reste.rows[0]!.anonymized_at).toBeNull();
      expect((await pool.query<{ n: number }>('select count(*)::int as n from conversations where tenant_id = $1', [u])).rows[0]!.n).toBe(1);
    } finally {
      await pool.query('delete from tenants where id = $1', [u]);
    }
  });

  it('🔴 le CHECK de 0352 refuse un X hors de 1 à 3 650', async () => {
    for (const jours of [0, 3651]) {
      await expect(pool.query('update tenant_settings set contacts_inactifs_jours = $2 where tenant_id = $1', [t, jours]))
        .rejects.toMatchObject({ code: '23514' });
    }
  });
});
