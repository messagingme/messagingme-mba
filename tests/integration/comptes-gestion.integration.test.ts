import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgComptesAgenceStore } from '../../src/agences/mois.pg';
import { PgAgencesStore } from '../../src/agences/store.pg';
import { PgAuthTokenStore } from '../../src/auth/token-store.pg';
import { alignerSiCompte } from '../../src/comptes/equipe.pg';
import { PgGestionDesComptes } from '../../src/comptes/gestion.pg';
import { ESPACES_SERVIS_SQL } from '../../src/comptes/sql';
import { OCCUPE_UNE_PLACE_SQL } from '../../src/offres/membres';
import { PgOffresStore } from '../../src/offres/offre.pg';
import { PgSuppressionEspaceStore } from '../../src/ops/suppression-espace.pg';
import { PgUserStore } from '../../src/user/store.pg';

const url = process.env.DATABASE_URL ?? '';
const JOUR = 24 * 60 * 60 * 1000;

/**
 * RATTACHER ET DÉTACHER, sur une vraie base (spec `2026-12-29-plusieurs-numeros-design.md`, « Réunir des comptes déjà
 * séparés » ; lot 2, livraison C) : le geste de `/ops` qui réunit deux espaces sous un compte, son aperçu, ses refus, et
 * le chemin inverse.
 *
 * ⚠️ Ne PAS le lancer contre une vraie base : la CI monte un Postgres jetable pour ça (job `integration`).
 */
describe.skipIf(!url)('les comptes : rattacher et détacher', () => {
  let pool: Pool;
  let users: PgUserStore;
  let jetons: PgAuthTokenStore;
  let gestion: PgGestionDesComptes;
  const suffixe = randomBytes(4).toString('hex');
  const espaces: string[] = [];
  const agences: string[] = [];
  let n = 0;
  const adresse = (nom: string): string => `${nom}.${++n}.${suffixe}@comptes.invalid`;

  /** Un espace seul et son premier administrateur. */
  async function espace(nom = 'itest-comptes-gestion'): Promise<{ tenantId: string; chef: string }> {
    const chef = adresse('chef');
    const r = await users.createTenantWithAdmin(nom, { email: chef, name: 'Prénom', passwordHash: 'scrypt$aa$bb' });
    espaces.push(r.tenantId);
    return { tenantId: r.tenantId, chef };
  }
  async function rejoindre(tenantId: string, email: string, role = 'agent'): Promise<string> {
    const u = await users.createPending(tenantId, email, role);
    expect((await users.accepterInvitation(await jetons.create('invite', u.id, JOUR), 'scrypt$cc$dd')).statut).toBe('acceptee');
    return u.id;
  }
  const abonner = (tenantId: string, formule: string) => pool.query(
    `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, statut, formule) values ($1, $2, 'mois', true, 'actif', $3)`,
    [`sub_gestion${tenantId.split('-').join('')}`, tenantId, formule],
  );
  const fiches = (tenantId: string, prefixe: string, combien: number) => pool.query(
    `insert into contacts (tenant_id, phone_e164) select $1, $2 || lpad(g::text, 4, '0') from generate_series(1, $3::int) g`, [tenantId, prefixe, combien],
  );
  const ligne = async (id: string) => (await pool.query<{ compte_id: string | null; le: Date | null; offre: string }>(
    'select compte_id, compte_ajoute_le as le, offre_de_l_espace(id) as offre from tenants where id = $1', [id],
  )).rows[0]!;
  const chez = async (tenantId: string) => (await pool.query<{ email: string; desactive: boolean; tenu: boolean }>(
    `select email, disabled_at is not null as desactive, membre_du_compte as tenu from users where tenant_id = $1 order by email`, [tenantId],
  )).rows;
  const servis = async (id: string): Promise<string[]> =>
    (await pool.query<{ ids: string[] }>(`select ${ESPACES_SERVIS_SQL('$1::uuid')} as ids`, [id])).rows[0]!.ids;

  beforeAll(() => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    users = new PgUserStore(pool);
    jetons = new PgAuthTokenStore(pool);
    gestion = new PgGestionDesComptes(pool, new PgOffresStore(pool));
  });
  afterAll(async () => {
    await pool.query('update tenants set agence_id = null, formule_agence = null, formule_agence_le = null where id = any($1::uuid[])', [espaces]);
    await pool.query('delete from agences where id = any($1::uuid[])', [agences]);
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.query(`delete from identities where email like $1`, [`%.${suffixe}@comptes.invalid`]);
    await pool.end();
  });

  it('🔴 l’aperçu dit ce que le compte deviendrait, compté par les fragments du compte, et n’écrit rien', async () => {
    const p = await espace();
    await abonner(p.tenantId, 'pro');
    await rejoindre(p.tenantId, adresse('agent'));
    await fiches(p.tenantId, '+3361000', 5);
    const e = await espace();
    await fiches(e.tenantId, '+3362000', 3);
    const r = await gestion.apercu(p.tenantId, e.tenantId);
    expect(r).toEqual({
      refus: null,
      apercu: {
        principal: { id: p.tenantId, nom: 'itest-comptes-gestion', offre: 'pro' },
        espace: { id: e.tenantId, nom: 'itest-comptes-gestion' },
        numeros: { apres: 2, max: 4, geles: 0 },
        // Les deux personnes du principal, et l'administrateur de l'espace rattaché, qui garde son accès.
        personnes: { apres: 3, max: 3 },
        contacts: { apres: 8, max: 1000 },
      },
    });
    expect((await ligne(e.tenantId)).compte_id).toBeNull();
    expect((await chez(e.tenantId)).map((u) => u.email)).toEqual([e.chef]);
  });

  it('🔴 rattacher : l’espace entre dans le compte, prend sa formule, et l’équipe du principal y a son accès', async () => {
    const p = await espace();
    await abonner(p.tenantId, 'pro');
    const e = await espace();
    const avant = Date.now();
    const r = await gestion.rattacher(p.tenantId, e.tenantId);
    expect(r.refus).toBeNull();
    expect(r).toMatchObject({ apercu: { numeros: { apres: 2, max: 4, geles: 0 }, personnes: { apres: 2, max: 3 } } });
    const l = await ligne(e.tenantId);
    expect(l.compte_id).toBe(p.tenantId);
    expect(l.le!.getTime()).toBeGreaterThanOrEqual(avant - 5000);
    expect(l.offre).toBe('pro');
    expect(await chez(e.tenantId)).toEqual(expect.arrayContaining([
      { email: p.chef, desactive: false, tenu: true },
      { email: e.chef, desactive: false, tenu: false },
    ]));
    // La liste de l'écran : le compte, sa formule, sa limite, ses numéros (le premier d'abord).
    const lu = (await gestion.tous()).find((c) => c.principal.id === p.tenantId)!;
    expect(lu).toMatchObject({ principal: { id: p.tenantId, offre: 'pro' }, numerosMax: 4 });
    expect(lu.espaces.map((x) => ({ id: x.id, premier: x.premier, gele: x.gele }))).toEqual([
      { id: p.tenantId, premier: true, gele: false }, { id: e.tenantId, premier: false, gele: false },
    ]);
  });

  it('🔴 au-delà de la formule : le rattachement est permis, l’aperçu annonce le numéro gelé, et il l’est', async () => {
    const p = await espace();
    await abonner(p.tenantId, 'solo');
    const [a, b] = [await espace(), await espace()];
    expect((await gestion.rattacher(p.tenantId, a.tenantId)).refus).toBeNull();
    const vu = await gestion.apercu(p.tenantId, b.tenantId);
    expect(vu).toMatchObject({ refus: null, apercu: { numeros: { apres: 3, max: 2, geles: 1 } } });
    expect((await gestion.rattacher(p.tenantId, b.tenantId)).refus).toBeNull();
    expect((await gestion.tous()).find((c) => c.principal.id === p.tenantId)!.espaces.map((x) => x.gele)).toEqual([false, false, true]);
    const s = await servis(p.tenantId);
    expect(s).toEqual(expect.arrayContaining([p.tenantId, a.tenantId]));
    expect(s).not.toContain(b.tenantId);
  });

  describe('🔴 le geste refusé, cas par cas : ni l’aperçu ni le rattachement n’écrivent rien', () => {
    async function refuse(principal: string, cible: string, refus: string): Promise<void> {
      const avant = [await pool.query('select id, compte_id from tenants where id = any($1::uuid[]) order by id', [[principal, cible]]).then((r) => r.rows)];
      expect(await gestion.apercu(principal, cible), `aperçu : ${refus}`).toEqual({ refus });
      expect(await gestion.rattacher(principal, cible), `rattachement : ${refus}`).toEqual({ refus });
      avant.push(await pool.query('select id, compte_id from tenants where id = any($1::uuid[]) order by id', [[principal, cible]]).then((r) => r.rows));
      expect(avant[1]).toEqual(avant[0]);
    }
    it('un espace inconnu, et un espace avec lui-même', async () => {
      const p = await espace();
      await refuse(p.tenantId, randomUUID(), 'inconnu');
      await refuse(randomUUID(), p.tenantId, 'inconnu');
      await refuse(p.tenantId, p.tenantId, 'meme_espace');
    });
    it('un abonnement vivant, un essai en cours, une formule posée dans /ops', async () => {
      const p = await espace();
      const [abonne, essai, propre] = [await espace(), await espace(), await espace()];
      await abonner(abonne.tenantId, 'solo');
      await pool.query(`update tenants set essai_formule = 'pro', essai_debut_le = now(), essai_fin_le = now() + interval '10 days' where id = $1`, [essai.tenantId]);
      await pool.query('update tenants set offre_business = true where id = $1', [propre.tenantId]);
      await refuse(p.tenantId, abonne.tenantId, 'abonne');
      await refuse(p.tenantId, essai.tenantId, 'essai');
      await refuse(p.tenantId, propre.tenantId, 'formule_propre');
    });
    it('une agence, le client d’une agence, d’un côté comme de l’autre', async () => {
      const [p, agence, client] = [await espace(), await espace(), await espace()];
      const g = (await pool.query<{ id: string }>(`insert into agences (tenant_id, nom, plafond_free) values ($1, 'itest-gestion', 20) returning id`, [agence.tenantId])).rows[0]!.id;
      agences.push(g);
      await pool.query(`update tenants set agence_id = $1, formule_agence = 'base', formule_agence_le = now() where id = $2`, [g, client.tenantId]);
      await refuse(p.tenantId, agence.tenantId, 'agence');
      await refuse(p.tenantId, client.tenantId, 'agence');
      await refuse(agence.tenantId, p.tenantId, 'agence');
      await refuse(client.tenantId, p.tenantId, 'agence');
    });
    it('en Entreprise, la limite de numéros ne gèle rien : elle refuse le numéro de trop', async () => {
      const [p, e] = [await espace(), await espace()];
      await pool.query('update tenants set offre_entreprise = true, entreprise_numeros = 1 where id = $1', [p.tenantId]);
      await refuse(p.tenantId, e.tenantId, 'numeros_atteints');
    });
    it('un espace déjà dans un compte : déjà ajouté, déjà principal, ou un principal qui serait lui-même ajouté', async () => {
      const [p, a, autre, seul] = [await espace(), await espace(), await espace(), await espace()];
      expect((await gestion.rattacher(p.tenantId, a.tenantId)).refus).toBeNull();
      await refuse(autre.tenantId, a.tenantId, 'deja_ajoute');
      await refuse(autre.tenantId, p.tenantId, 'deja_principal');
      await refuse(a.tenantId, seul.tenantId, 'principal_ajoute');
    });
  });

  it('🔴 détacher : l’espace redevient seul, en Free, ses accès tenus désactivés, ses seuils relâchés, sa date reposée', async () => {
    const p = await espace();
    await abonner(p.tenantId, 'pro');
    const e = await espace();
    await gestion.rattacher(p.tenantId, e.tenantId);
    await pool.query(`update tenants set compte_ajoute_le = now() - interval '90 days' where id = $1`, [e.tenantId]);
    await pool.query(`insert into emails_produit_seuils (tenant_id, seuil, atteint, generation) values ($1, 'contacts_100', true, 1)`, [e.tenantId]);
    const avant = Date.now();
    // Le principal nommé doit être le sien : un autre espace ne le détache pas.
    expect(await gestion.detacher(e.tenantId, p.tenantId)).toEqual({ refus: 'pas_ajoute' });
    expect(await gestion.detacher(p.tenantId, e.tenantId)).toEqual({ refus: null });
    const l = await ligne(e.tenantId);
    expect(l.compte_id).toBeNull();
    expect(l.offre).toBe('base');
    // La date du détachement ouvre la grâce de la conservation (`surLePrincipal`, `src/inbox/retention.ts`).
    expect(l.le!.getTime()).toBeGreaterThanOrEqual(avant - 5000);
    expect(await chez(e.tenantId)).toEqual(expect.arrayContaining([
      { email: p.chef, desactive: true, tenu: true },
      { email: e.chef, desactive: false, tenu: false },
    ]));
    expect((await pool.query('select atteint from emails_produit_seuils where tenant_id = $1', [e.tenantId])).rows).toEqual([{ atteint: false }]);
    expect((await gestion.tous()).some((c) => c.principal.id === p.tenantId)).toBe(false);
    expect(await gestion.detacher(p.tenantId, e.tenantId)).toEqual({ refus: 'pas_ajoute' });
    expect(await gestion.detacher(p.tenantId, randomUUID())).toEqual({ refus: 'inconnu' });
    // Seul, son administrateur dispose de l'accès laissé comme des autres : sa marque ne lie plus (`TENU_PAR_LE_COMPTE_SQL`).
    const laisse = (await users.list(e.tenantId)).find((u) => u.email === p.chef)!;
    expect(laisse.duCompte).toBe(false);
    expect(await users.setName(e.tenantId, laisse.id, 'Ancien du compte')).toBe('ok');
    // Rattaché de nouveau : l'accès tenu revient, le même, jamais un second.
    expect((await gestion.rattacher(p.tenantId, e.tenantId)).refus).toBeNull();
    expect((await chez(e.tenantId)).filter((u) => u.email === p.chef)).toEqual([{ email: p.chef, desactive: false, tenu: true }]);
  });

  it('🔴 un premier numéro ne se supprime pas tant qu’il a des numéros rattachés : le bilan les nomme, la purge refuse', async () => {
    const [p, e] = [await espace(), await espace('itest-comptes-gestion-ajoute')];
    await gestion.rattacher(p.tenantId, e.tenantId);
    const purge = new PgSuppressionEspaceStore(pool, [], { lire: async () => null });
    expect((await purge.bilan(p.tenantId))!.numerosAjoutes).toEqual([{ tenantId: e.tenantId, nom: 'itest-comptes-gestion-ajoute' }]);
    expect((await purge.bilan(e.tenantId))!.numerosAjoutes).toEqual([]);
    // Le filet, dans la transaction de la purge : rien n'est effacé, l'espace ajouté garde son compte.
    expect(await purge.purger(p.tenantId, { par: 'itest@comptes.invalid', etapes: [] })).toEqual({ fait: false, raison: 'compte' });
    expect((await ligne(e.tenantId)).compte_id).toBe(p.tenantId);
    expect(await gestion.detacher(p.tenantId, e.tenantId)).toEqual({ refus: null });
    expect((await purge.bilan(p.tenantId))!.numerosAjoutes).toEqual([]);
    expect(await purge.purger(p.tenantId, { par: 'itest@comptes.invalid', etapes: [] })).toMatchObject({ fait: true });
  });

  it('🔴 détacher est refusé quand l’espace n’aurait plus aucun administrateur à lui : personne ne pourrait y entrer', async () => {
    const [p, e] = [await espace(), await espace()];
    await gestion.rattacher(p.tenantId, e.tenantId);
    // Dans le compte, une personne du premier numéro a désactivé l'administrateur d'origine du numéro ajouté.
    await pool.query('update users set disabled_at = now() where tenant_id = $1 and email = $2', [e.tenantId, e.chef]);
    expect(await gestion.detacher(p.tenantId, e.tenantId)).toEqual({ refus: 'sans_administrateur' });
    expect((await ligne(e.tenantId)).compte_id).toBe(p.tenantId);
    expect((await chez(e.tenantId)).find((u) => u.email === p.chef)).toEqual({ email: p.chef, desactive: false, tenu: true });
    await pool.query('update users set disabled_at = null where tenant_id = $1 and email = $2', [e.tenantId, e.chef]);
    expect(await gestion.detacher(p.tenantId, e.tenantId)).toEqual({ refus: null });
  });

  it('🔴 détaché, un accès laissé que l’administrateur réactive devient le sien : il occupe une place', async () => {
    const [p, e] = [await espace(), await espace()];
    await gestion.rattacher(p.tenantId, e.tenantId);
    await gestion.detacher(p.tenantId, e.tenantId);
    await abonner(e.tenantId, 'pro');
    const laisse = (await users.list(e.tenantId)).find((u) => u.email === p.chef)!;
    const places = async () => (await pool.query<{ n: number }>(`select count(*)::int as n from users u where u.tenant_id = $1 and ${OCCUPE_UNE_PLACE_SQL('u')}`, [e.tenantId])).rows[0]!.n;
    expect(await places()).toBe(1);
    expect(await users.setDisabled(e.tenantId, laisse.id, false)).toBe('ok');
    // Sa marque est levée avec la réactivation : compté, rangé et gelé comme tout membre de l'espace.
    expect((await chez(e.tenantId)).find((u) => u.email === p.chef)).toEqual({ email: p.chef, desactive: false, tenu: false });
    expect(await places()).toBe(2);
  });

  it('🔴 une agence ne s’ouvre pas sur un espace d’un compte, principal ou ajouté', async () => {
    const [p, e] = [await espace(), await espace()];
    await gestion.rattacher(p.tenantId, e.tenantId);
    const store = new PgAgencesStore(pool);
    expect(await store.regler(p.tenantId, { nom: 'itest', plafondFree: 20, suspendue: false })).toBe('compte');
    expect(await store.regler(e.tenantId, { nom: 'itest', plafondFree: 20, suspendue: false })).toBe('compte');
    // Ni en libre-service, depuis la console de l'espace.
    const libre = new PgComptesAgenceStore(pool);
    expect(await libre.ouvrir(p.tenantId)).toBe('compte');
    expect(await libre.ouvrir(e.tenantId)).toBe('compte');
    expect((await pool.query('select 1 from agences where tenant_id = any($1::uuid[])', [[p.tenantId, e.tenantId]])).rowCount).toBe(0);
  });

  it('🔴 point 5 : une personne retirée du principal PENDANT le rattachement n’a aucun accès actif dans l’espace ajouté (deux connexions : se lit en CI)', async () => {
    const [p, e] = [await espace(), await espace()];
    const agent = adresse('agent');
    const agentId = await rejoindre(p.tenantId, agent);
    const a = await pool.connect();
    let geste: Promise<{ refus: string | null }> | null = null;
    try {
      await a.query('begin');
      await a.query('update users set disabled_at = now() where id = $1', [agentId]);
      // Ce que fait tout changement d'équipe, dans sa transaction, avant de valider.
      await alignerSiCompte(a, p.tenantId);
      let fini = false;
      geste = gestion.rattacher(p.tenantId, e.tenantId).then((r) => { fini = true; return r; });
      await new Promise((r) => setTimeout(r, 400));
      expect(fini, 'le rattachement attend la fin du changement d’équipe').toBe(false);
      await a.query('commit');
    } finally {
      await a.query('rollback').catch(() => undefined);
      a.release();
    }
    expect((await geste)!.refus).toBeNull();
    expect((await chez(e.tenantId)).filter((u) => u.email === agent && !u.desactive)).toEqual([]);
  });
});
