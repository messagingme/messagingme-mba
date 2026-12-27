import '../../src/charger-env';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgFinisChezMeta } from '../../src/account/fini-chez-meta';
import { AIDE_EMAIL_APRES_MS, AIDE_EMAIL_FENETRE_OUVERTE_MS, AIDE_EMAIL_PERIMEE_MS, PgEchecsConnexion } from '../../src/emails-produit/aide-connexion';

/**
 * QUI ATTEND L'ANNONCE DE META, ET QUI A FINI SANS RETOUR, sur une vraie base : un seul espace qui attend est marqué, jamais
 * deux, et la marque se tait dès qu'un numéro est relié.
 *
 * ⚠️ CI SEULEMENT : le `DATABASE_URL` local est l'ancienne production.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('fini chez Meta', () => {
  let pool: Pool;
  let finis: PgFinisChezMeta;
  let t1 = '';
  let t2 = '';
  let crees: string[] = [];
  const etape = (tenant: string, minutes: number, action: string) => pool.query(
    `insert into audit_log (tenant_id, action, target_kind, target_id, canal, at)
     values ($1, $2, 'tenant', $3, 'console', now() - make_interval(secs => $4::double precision * 60))`,
    [tenant, action, tenant, minutes],
  );
  const relierParMeta = async (tenant: string) => {
    await pool.query('insert into waba (id, tenant_id) values ($1, $2)', [`waba-${tenant}`, tenant]);
    await pool.query('insert into phone_numbers (id, tenant_id, waba_id) values ($1, $2, $3)', [`pn-${tenant}`, tenant, `waba-${tenant}`]);
  };
  const relierParLApplication = (tenant: string) => pool.query(
    "insert into comptes_application (tenant_id, numero, statut) values ($1, $2, 'relie')", [tenant, `336${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`],
  );
  const lesMiens = async (ageMs: number) => (await finis.sansRetour(ageMs)).filter((f) => crees.includes(f.tenantId));

  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 }); finis = new PgFinisChezMeta(pool); });
  beforeEach(async () => {
    // Chaque cas repart sans personne qui attend : l'attribution compte TOUS les espaces.
    await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    const espace = async (nom: string) => (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    t1 = await espace('itest-fini-meta-1');
    t2 = await espace('itest-fini-meta-2');
    crees = [t1, t2];
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    await pool.end();
  });

  it('🔴 le seul espace qui attend est marqué, une fois ; aucun quand ils sont deux, ni quand personne n’attend', async () => {
    expect(await finis.marquer()).toEqual({ attendent: 0, tenantId: null });
    await etape(t1, 5, 'numero.fenetre_ouverte');
    await etape(t2, 6, 'numero.fenetre_ouverte');
    expect(await finis.marquer()).toEqual({ attendent: 2, tenantId: null });
    expect((await pool.query("select 1 from audit_log where action = 'numero.fini_chez_meta' and tenant_id = any($1::uuid[])", [crees])).rowCount).toBe(0);
    await etape(t2, 4, 'numero.connecte');
    expect(await finis.marquer()).toEqual({ attendent: 1, tenantId: t1 });
    expect(await finis.marquer()).toEqual({ attendent: 0, tenantId: null });
    expect((await pool.query("select 1 from audit_log where action = 'numero.fini_chez_meta' and tenant_id = $1", [t1])).rowCount).toBe(1);
  });

  it('🔴 la marque ne porte rien d’autre que l’espace lui-même', async () => {
    await etape(t1, 5, 'numero.fenetre_ouverte');
    await finis.marquer();
    const l = (await pool.query("select * from audit_log where tenant_id = $1 and action = 'numero.fini_chez_meta'", [t1])).rows[0]!;
    expect(l).toMatchObject({
      target_kind: 'tenant', target_id: t1, detail: {}, canal: 'systeme', actor_user_id: null, actor_email: null, ip: null, agent_utilisateur: null,
    });
  });

  it('🔴 n’attend pas : une fenêtre ouverte depuis plus d’une heure, un espace verrouillé, un numéro relié par l’une ou l’autre voie', async () => {
    await etape(t1, 61, 'numero.fenetre_ouverte');
    expect((await finis.marquer()).attendent).toBe(0);
    await etape(t1, 5, 'numero.fenetre_ouverte');
    await pool.query("update tenants set status = 'locked' where id = $1", [t1]);
    expect((await finis.marquer()).attendent).toBe(0);
    await pool.query("update tenants set status = 'active' where id = $1", [t1]);
    await relierParMeta(t1);
    await etape(t2, 5, 'numero.fenetre_ouverte');
    await relierParLApplication(t2);
    expect((await finis.marquer()).attendent).toBe(0);
  });

  it('🔴 rien avant deux minutes, puis l’heure de la marque, celle de SON espace, pendant une journée', async () => {
    await etape(t1, 1.5, 'numero.fini_chez_meta');
    expect(await finis.depuis(t1)).toBeNull();
    await etape(t1, 3, 'numero.fini_chez_meta');
    const le = await finis.depuis(t1);
    expect(Math.round((Date.now() - le!.getTime()) / 60_000)).toBe(3);
    expect(await finis.depuis(t2)).toBeNull();
    await etape(t2, 25 * 60, 'numero.fini_chez_meta');
    expect(await finis.depuis(t2)).toBeNull();
    expect((await lesMiens(10 * 60_000))).toEqual([]);
  });

  it('🔴 plus rien après une connexion, ni dès qu’un numéro est relié', async () => {
    for (const t of [t1, t2]) await etape(t, 15, 'numero.fini_chez_meta');
    expect((await lesMiens(10 * 60_000)).map((f) => f.tenantId).sort()).toEqual([t1, t2].sort());
    await etape(t1, 14, 'numero.connecte');
    await relierParMeta(t2);
    expect(await lesMiens(10 * 60_000)).toEqual([]);
    expect([await finis.depuis(t1), await finis.depuis(t2)]).toEqual([null, null]);
  });

  it('🔴 un retour reçu sans numéro relié : plus rien n’est dit, l’e-mail reprend sa cause, et l’espace n’attend plus', async () => {
    const echecs = new PgEchecsConnexion(pool);
    for (const [t, retour] of [[t1, 'compte.relie_sans_numero'], [t2, 'numero.connexion_echouee']] as const) {
      await etape(t, 16, 'numero.fenetre_ouverte');
      await etape(t, 14, retour);
      expect((await finis.marquer()).attendent, retour).toBe(0);
      await etape(t, 15, 'numero.fini_chez_meta');
      expect(await finis.depuis(t), retour).toBeNull();
      expect(await lesMiens(0), retour).toEqual([]);
      expect((await echecs.cause(t, AIDE_EMAIL_PERIMEE_MS))?.action).toBe(retour);
      // Une annonce venue APRÈS ce retour compte : la personne a refait la fenêtre.
      await etape(t, 5, 'numero.fini_chez_meta');
      expect(await finis.depuis(t), retour).not.toBeNull();
      await pool.query('delete from tenants where id = $1', [t]);
    }
  });

  it('la fenêtre rouverte après la marque se voit, celle d’avant non', async () => {
    await etape(t1, 16, 'numero.fenetre_ouverte');
    await etape(t1, 15, 'numero.fini_chez_meta');
    expect((await lesMiens(0))[0]).toMatchObject({ tenantId: t1, marchand: false, rouverte: false });
    await etape(t1, 5, 'numero.fenetre_ouverte');
    expect((await lesMiens(0))[0]).toMatchObject({ rouverte: true });
  });

  it('🔴 l’annonce n’est pas une cause d’échec : le texte d’un blocage plus ancien ne se perd pas derrière elle', async () => {
    const echecs = new PgEchecsConnexion(pool);
    await etape(t1, 50, 'numero.contact_perdu');
    await etape(t1, 40, 'numero.fini_chez_meta');
    expect((await echecs.cause(t1, AIDE_EMAIL_PERIMEE_MS))?.action).toBe('numero.contact_perdu');
    expect(await echecs.aAider(AIDE_EMAIL_APRES_MS, AIDE_EMAIL_FENETRE_OUVERTE_MS, AIDE_EMAIL_PERIMEE_MS)).toContain(t1);
  });
});
