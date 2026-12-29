import '../../src/charger-env';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { AIDE_EMAIL_APRES_MS, AIDE_EMAIL_FENETRE_OUVERTE_MS, AIDE_EMAIL_PERIMEE_MS, PgEchecsConnexion } from '../../src/emails-produit/aide-connexion';

/**
 * QUI REÇOIT L'E-MAIL D'AIDE À LA CONNEXION, ET POUR QUEL ÉCHEC, sur une vraie base : le délai après la DERNIÈRE étape,
 * jamais après une connexion, un seul de ses textes par espace (`CLES_AIDE_CONNEXION`).
 *
 * ⚠️ CI SEULEMENT : le `DATABASE_URL` local est l'ancienne production.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('les échecs de connexion à aider par e-mail', () => {
  let pool: Pool;
  let echecs: PgEchecsConnexion;
  let t1 = '';
  let t2 = '';
  const crees: string[] = [];
  const etape = (tenant: string, minutes: number, action: string, detail: object = {}, agent: string | null = null) => pool.query(
    `insert into audit_log (tenant_id, action, target_kind, target_id, detail, at, agent_utilisateur)
     values ($1, $2, 'tenant', $3, $4::jsonb, now() - make_interval(mins => $5), $6)`,
    [tenant, action, tenant, JSON.stringify(detail), minutes, agent],
  );
  const aAider = async () => (await echecs.aAider(AIDE_EMAIL_APRES_MS, AIDE_EMAIL_FENETRE_OUVERTE_MS, AIDE_EMAIL_PERIMEE_MS)).filter((t) => [t1, t2].includes(t));

  beforeAll(() => { pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 3 }); echecs = new PgEchecsConnexion(pool); });
  beforeEach(async () => {
    const espace = async (nom: string) => (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    t1 = await espace('itest-aide-email-1');
    t2 = await espace('itest-aide-email-2');
    crees.push(t1, t2);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [crees]);
    await pool.query("delete from identities where email like 'itest-aide-email-%'");
    await pool.end();
  });

  it('🔴 dès le premier échec, trois minutes après la dernière étape ; une fenêtre rouverte repart de zéro', async () => {
    await etape(t1, 10, 'numero.fenetre_ouverte');
    await etape(t1, 6, 'numero.contact_perdu');
    await etape(t2, 2, 'numero.contact_perdu');
    expect(await aAider()).toEqual([t1]);
    await etape(t1, 5, 'numero.fenetre_ouverte');
    expect(await aAider()).toEqual([]);
  });

  it('🔴 une fenêtre ouverte sans rien après, ou une page quittée, attend vingt minutes ; une connexion en dernier ne reçoit rien', async () => {
    await etape(t1, 25, 'numero.fenetre_ouverte');
    await etape(t1, 5, 'numero.page_ouverte');
    await etape(t2, 15, 'numero.fenetre_ouverte');
    await etape(t2, 12, 'numero.fenetre_quittee');
    expect(await aAider()).toEqual([t1]);
    await etape(t1, 22, 'numero.connecte');
    expect(await aAider()).toEqual([]);
  });

  it('🔴 la page retrouvée avant la fin ne presse rien et n’explique rien : vingt minutes, comme une fenêtre ouverte', async () => {
    await etape(t1, 12, 'numero.fenetre_ouverte');
    await etape(t1, 9, 'numero.page_retrouvee');
    await etape(t2, 30, 'numero.fenetre_ouverte');
    await etape(t2, 25, 'numero.page_retrouvee');
    expect(await aAider()).toEqual([t2]);
    expect(await echecs.cause(t2, AIDE_EMAIL_PERIMEE_MS)).toBeNull();
  });

  it('🔴 un ancien onglet qui se ferme sur un autre appareil ne presse rien : la connexion en cours peut réussir', async () => {
    for (const t of [t1, t2]) {
      await etape(t, 12, 'numero.fenetre_ouverte', {}, 'ordinateur');
      await etape(t, 9, 'numero.fenetre_ouverte', {}, 'telephone');
    }
    await etape(t1, 6, 'numero.fenetre_annulee', {}, 'ordinateur');
    await etape(t2, 6, 'numero.fenetre_annulee', {}, 'telephone');
    expect(await aAider()).toEqual([t2]);
  });

  it('🔴 une page ouverte seule et un échec de la veille ne reçoivent rien', async () => {
    await etape(t1, 25 * 60, 'numero.contact_perdu');
    await etape(t2, 45, 'numero.page_ouverte');
    expect(await aAider()).toEqual([]);
  });

  it('🔴 la cause : la dernière étape qui explique, de SON espace, l’ouverture d’après ne l’efface pas', async () => {
    await etape(t1, 50, 'numero.contact_perdu');
    await etape(t1, 40, 'numero.fenetre_annulee', { ecran: 'WHATSAPP_BUSINESS_APP_ONBOARDING_QR_CODE' });
    await etape(t1, 35, 'numero.fenetre_ouverte');
    await etape(t2, 1, 'numero.contact_perdu');
    expect(await echecs.cause(t1, AIDE_EMAIL_PERIMEE_MS)).toEqual({ action: 'numero.fenetre_annulee', ecran: 'WHATSAPP_BUSINESS_APP_ONBOARDING_QR_CODE' });
    expect(await echecs.cause(t1, 60_000)).toBeNull();
    // Une erreur nommée depuis : le texte du matin serait faux.
    await etape(t1, 34, 'numero.fenetre_erreur', { code: '2388386' });
    expect((await echecs.cause(t1, AIDE_EMAIL_PERIMEE_MS))?.action).toBe('numero.fenetre_erreur');
  });

  it('🔴 la dernière ouverture, de SON espace : un ancien onglet fermé après elle ne parle ni de l’appareil ni du chemin', async () => {
    await etape(t1, 60, 'numero.fenetre_ouverte', { coexistence: true }, 'Linux; Android 10');
    await etape(t1, 50, 'numero.fenetre_ouverte', { coexistence: false }, 'Windows NT 10.0');
    await etape(t1, 40, 'numero.fenetre_quittee', {}, 'Linux; Android 10');
    await etape(t2, 1, 'numero.fenetre_ouverte', { coexistence: true }, 'iPhone');
    expect(await echecs.derniereOuverture(t1, AIDE_EMAIL_PERIMEE_MS)).toEqual({ agent: 'Windows NT 10.0', coexistence: false });
    expect(await echecs.derniereOuverture(t1, 60_000)).toBeNull();
    // Une ouverture d'avant `coexistence` : le chemin par défaut, sans agent non plus.
    await etape(t1, 5, 'numero.fenetre_ouverte');
    expect(await echecs.derniereOuverture(t1, AIDE_EMAIL_PERIMEE_MS)).toEqual({ agent: null, coexistence: true });
  });

  it('un espace verrouillé, ou celui d’un marchand, ne revient pas à chaque passe', async () => {
    await etape(t1, 40, 'numero.contact_perdu');
    await pool.query("update tenants set status = 'locked' where id = $1", [t1]);
    expect(await aAider()).toEqual([]);
  });

  it('🔴 un seul des quatre par espace : un texte parti ferme les autres, jamais l’espace d’à côté', async () => {
    await etape(t1, 40, 'numero.contact_perdu');
    await etape(t2, 39, 'numero.contact_perdu');
    const identite = (await pool.query<{ id: string }>('insert into identities (email) values ($1) returning id', [`itest-aide-email-${t1}@exemple.test`])).rows[0]!.id;
    await pool.query("insert into emails_produit_envois (tenant_id, cle, identity_id, occasion) values ($1, 'aide_connexion_code', $2, 'aide_connexion')", [t1, identite]);
    expect(await aAider()).toEqual([t2]);
    expect([await echecs.dejaPartie(t1), await echecs.dejaPartie(t2)]).toEqual([true, false]);
  });
});
