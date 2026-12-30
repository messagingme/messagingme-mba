import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgAdressesEvenementsStore, PgEnvoisEvenementsStore } from '../../src/evenements/store.pg';
import { PgAbonnementsIaStore, type AbonnementAPoser } from '../../src/evenements/abonnements-ia.pg';
import { PgOauthStore } from '../../src/oauth/store.pg';
import { CLIENTS_OAUTH } from '../../src/oauth/clients';
import { nouveauJeton, PREFIXE_ACCES, PREFIXE_CODE, PREFIXE_RENOUVELLEMENT } from '../../src/oauth/jetons';

// Ne PAS lancer ce fichier en local : le DATABASE_URL du .env local pointe sur l'ancienne base de production. La CI monte un
// Postgres jetable (job `integration`), et `describe.skipIf(!url)` le rend inerte sans DATABASE_URL.
const url = process.env.DATABASE_URL ?? '';

/**
 * LES ABONNEMENTS D'UNE IA (migration 0395), contre un VRAI Postgres : la même table que les adresses d'un client, sans jamais
 * s'y mêler, et servis seulement tant que l'accès de la personne tient. Tout le contrat est dans le SQL.
 */
describe.skipIf(!url)('abonnements d’une IA aux messages reçus (Postgres)', () => {
  let pool: Pool;
  let oauth: PgOauthStore;
  let adresses: PgAdressesEvenementsStore;
  let envois: PgEnvoisEvenementsStore;
  let ia: PgAbonnementsIaStore;
  let tenantId: string;
  let autreTenantId: string;
  let adminId: string;
  let conversationId: string;
  let contactId: string;

  const dans = (ms: number) => new Date(Date.now() + ms);
  const autoriser = async (userId = adminId): Promise<string> => {
    const code = nouveauJeton(PREFIXE_CODE);
    const { autorisationId } = await oauth.creerAutorisation({
      tenantId, userId, clientId: CLIENTS_OAUTH[0]!.id, scopes: ['mcp:read', 'mcp:write'], resource: 'https://api.exemple.test/mcp',
      code: { empreinte: code.empreinte, challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', redirectUri: 'http://localhost:33418/callback' },
    });
    await oauth.consommerCode(code.empreinte);
    await oauth.poserJetons(autorisationId, {
      acces: nouveauJeton(PREFIXE_ACCES).empreinte, refresh: nouveauJeton(PREFIXE_RENOUVELLEMENT).empreinte,
      accesExpireLe: dans(3600_000), refreshExpireLe: dans(30 * 86_400_000), refreshMaxLe: dans(90 * 86_400_000),
    });
    return autorisationId;
  };
  const abonnement = (autorisationId: string, over: Partial<AbonnementAPoser> = {}): AbonnementAPoser => ({
    id: randomUUID(), autorisationId, url: 'https://events.ia.example/hook', evenement: 'message.received', filtre: {},
    secretChiffre: 'chiffre-ia', precedent: null, expireLe: dans(3600_000), ...over,
  });
  const servis = async () => (await adresses.activesPourDistribution(tenantId)).map((a) => a.id);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    oauth = new PgOauthStore(pool);
    adresses = new PgAdressesEvenementsStore(pool);
    envois = new PgEnvoisEvenementsStore(pool);
    ia = new PgAbonnementsIaStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-evenements-ia') returning id`)).rows[0]!.id;
    autreTenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-evenements-ia-autre') returning id`)).rows[0]!.id;
    adminId = (await pool.query<{ id: string }>(`insert into users (tenant_id, email, role) values ($1, $2, 'admin') returning id`, [tenantId, `itest-ia-${randomUUID()}@exemple.test`])).rows[0]!.id;
    contactId = (await pool.query<{ id: string }>(`insert into contacts (tenant_id, phone_e164, profile_name) values ($1, '+33600000772', 'Claire') returning id`, [tenantId])).rows[0]!.id;
    conversationId = (await pool.query<{ id: string }>(`insert into conversations (tenant_id, wa_id, contact_id) values ($1, '33600000772', $2) returning id`, [tenantId, contactId])).rows[0]!.id;
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, button_payload, meta_message_id) values
         ($1, 'in', 'text', 'Bonjour, mon colis ?', null, 'wamid.itest.ia.1'), ($1, 'in', 'button', null, 'Oui', 'wamid.itest.ia.2'), ($1, 'out', 'text', 'Bonjour', null, 'wamid.itest.ia.3')`,
      [conversationId],
    );
  });
  beforeEach(async () => { await pool.query('delete from adresses_evenements where tenant_id = $1', [tenantId]); });
  afterAll(async () => {
    for (const t of [tenantId, autreTenantId]) if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  it('🔴 posé, il est servi avec son filtre, et la gestion des webhooks du client ne le voit pas', async () => {
    const aut = await autoriser();
    const sienne = (await adresses.creer(tenantId, { url: 'https://app.client.fr/hook', description: '', types: ['message.received'], secretChiffre: 'c' }, null))!;
    const a = abonnement(aut, { filtre: { conversation_id: conversationId } });
    expect(await ia.poser(tenantId, a)).toBe(true);
    expect(await adresses.activesPourDistribution(tenantId)).toEqual([
      // Chacune au rang 1 de son genre : les abonnements d'IA se rangent entre eux, à part des adresses du client.
      { id: sienne.id, types: ['message.received'], ia: null, rang: 1 },
      { id: a.id, types: ['message.received'], ia: { filtre: { conversation_id: conversationId }, userId: adminId }, rang: 1 },
    ]);
    expect((await adresses.lister(tenantId)).map((x) => x.id)).toEqual([sienne.id]);
    expect(await adresses.lire(tenantId, a.id)).toBeNull();
    expect(await adresses.existe(tenantId, a.id)).toBe(false);
    expect(await adresses.compterActives(tenantId)).toBe(1);
    expect(await adresses.modifier(tenantId, a.id, { active: false }, null)).toBeNull();
    expect(await adresses.tourner(tenantId, a.id, 'pirate', dans(1000))).toBe(false);
    expect(await adresses.supprimer(tenantId, a.id)).toBe(false);
    // Chacun son rang : ni l'un ni l'autre ne gèle l'autre au retour à une offre plus petite.
    expect(await adresses.pourEnvoi(tenantId, sienne.id)).toMatchObject({ active: true, ia: null, rang: 1 });
    expect(await adresses.pourEnvoi(tenantId, a.id)).toMatchObject({ active: true, ia: { userId: adminId }, rang: 1, secretChiffre: 'chiffre-ia' });
    expect((await adresses.espacesEtTypes()).get(tenantId)).toEqual(new Set(['message.received']));
    expect(await ia.compter(tenantId, randomUUID())).toBe(1);
    expect(await ia.compter(tenantId, a.id)).toBe(0);
  });

  it('🔴 renouvelé, il garde sa ligne et son rang, et l’ancien secret signe encore', async () => {
    const aut = await autoriser();
    const a = abonnement(aut);
    await ia.poser(tenantId, a);
    const jusqua = dans(600_000);
    const autre = await autoriser();
    expect(await ia.poser(tenantId, { ...a, autorisationId: autre, secretChiffre: 'neuf', precedent: { secretChiffre: 'chiffre-ia', jusqua } })).toBe(true);
    expect(await adresses.pourEnvoi(tenantId, a.id)).toMatchObject({ secretChiffre: 'neuf', secretPrecedentChiffre: 'chiffre-ia', secretPrecedentJusqua: jusqua });
    // Un renouvellement sans nouveau secret ne raccourcit pas ce chevauchement.
    await ia.poser(tenantId, { ...a, autorisationId: autre, secretChiffre: 'neuf' });
    expect(await adresses.pourEnvoi(tenantId, a.id)).toMatchObject({ secretPrecedentChiffre: 'chiffre-ia', secretPrecedentJusqua: jusqua });
    expect((await pool.query('select oauth_autorisation_id as l from adresses_evenements where id = $1', [a.id])).rows).toEqual([{ l: autre }]);
    expect(await servis()).toEqual([a.id]);
  });

  it('🔴 il s’éteint dès que l’accès ne tient plus : échu, révoqué, déconnecté, compte désactivé ou plus admin', async () => {
    const pose = async (over: Partial<AbonnementAPoser> = {}) => {
      const aut = await autoriser();
      const a = abonnement(aut, over);
      await ia.poser(tenantId, a);
      return { aut, id: a.id };
    };
    const eteint = async (id: string) => { expect(await servis()).not.toContain(id); expect((await adresses.pourEnvoi(tenantId, id))?.active).toBe(false); expect(await ia.compter(tenantId, randomUUID())).toBe(0); };

    const echu = await pose({ expireLe: dans(-1000) });
    await eteint(echu.id);
    expect((await adresses.espacesEtTypes()).has(tenantId)).toBe(false);

    const revoque = await pose();
    expect(await servis()).toEqual([revoque.id]);
    expect((await oauth.revoquer(tenantId, revoque.aut))!.adresses.map((x) => x.id)).toEqual([revoque.id]);
    await eteint(revoque.id);

    const deconnecte = await pose();
    await pool.query('update oauth_autorisations set revoque_le = now() where id = $1', [deconnecte.aut]);
    await eteint(deconnecte.id);

    const renouvellementEchu = await pose();
    await pool.query(`update oauth_autorisations set refresh_expire_le = now() - interval '1 minute' where id = $1`, [renouvellementEchu.aut]);
    await eteint(renouvellementEchu.id);

    const vivant = await pose();
    for (const [coupe, remet] of [["disabled_at = now()", 'disabled_at = null'], ["role = 'agent'", "role = 'admin'"]] as const) {
      await pool.query(`update users set ${coupe} where id = $1`, [adminId]);
      await eteint(vivant.id);
      await pool.query(`update users set ${remet} where id = $1`, [adminId]);
      expect(await servis()).toEqual([vivant.id]);
    }
  });

  it('🔴 une autorisation morte n’en pose aucun, et un autre espace ne voit, ne prend ni ne retire celui-ci', async () => {
    const aut = await autoriser();
    const a = abonnement(aut);
    await ia.poser(tenantId, a);
    expect(await ia.lire(autreTenantId, a.id)).toBeNull();
    expect(await ia.compter(autreTenantId, randomUUID())).toBe(0);
    expect(await ia.poser(autreTenantId, { ...a, secretChiffre: 'vole' })).toBe(false);
    expect(await ia.retirer(autreTenantId, a.id)).toBe(false);
    expect(await ia.lire(tenantId, a.id)).toEqual({ secretChiffre: 'chiffre-ia' });

    await oauth.revoquer(tenantId, aut);
    expect(await ia.poser(tenantId, abonnement(aut))).toBe(false);
    // Reconnectée, la même personne reprend la même ligne, réactivée.
    expect(await ia.poser(tenantId, { ...a, autorisationId: await autoriser() })).toBe(true);
    expect(await servis()).toEqual([a.id]);
    expect(await ia.retirer(tenantId, a.id)).toBe(true);
    expect(await ia.retirer(tenantId, a.id)).toBe(false);
  });

  it('🔴 un abonnement ne prend jamais la ligne d’une adresse du client', async () => {
    const sienne = (await adresses.creer(tenantId, { url: 'https://app.client.fr/hook', description: '', types: ['message.received'], secretChiffre: 'c' }, null))!;
    expect(await ia.poser(tenantId, abonnement(await autoriser(), { id: sienne.id }))).toBe(false);
    expect(await ia.retirer(tenantId, sienne.id)).toBe(false);
    expect(await ia.lire(tenantId, sienne.id)).toBeNull();
    expect((await adresses.pourEnvoi(tenantId, sienne.id))?.secretChiffre).toBe('c');
  });

  it('« Applications autorisées » montre un abonnement vivant, pas un échu, et il ne retient pas une application finie', async () => {
    const aut = await autoriser();
    const vivant = abonnement(aut);
    await ia.poser(tenantId, vivant);
    await ia.poser(tenantId, abonnement(aut, { expireLe: dans(-1000), url: 'https://events.ia.example/vieux' }));
    const app = async () => (await oauth.lister(tenantId)).find((x) => x.id === aut);
    expect((await app())!.creations.adresses).toEqual([{ id: vivant.id, url: vivant.url }]);
    await pool.query('update oauth_autorisations set revoque_le = now() where id = $1', [aut]);
    expect(await app()).toBeUndefined();
  });

  it('🔴 le message se relit par l’espace, avec sa conversation, son détenteur et le blocage du contact', async () => {
    expect(await envois.messagePourIa(tenantId, 'wamid.itest.ia.1')).toEqual({
      messageId: 'wamid.itest.ia.1', conversationId, contactId, contact: 'Claire', telephone: '33600000772', canal: 'whatsapp',
      type: 'text', texte: 'Bonjour, mon colis ?', detenteur: expect.stringMatching(/^(app_workflow|app_human|mba)$/), bloque: false,
    });
    expect((await envois.messagePourIa(tenantId, 'wamid.itest.ia.2'))?.texte).toBe('Oui');
    expect(await envois.messagePourIa(tenantId, 'wamid.itest.ia.3')).toBeNull();
    expect(await envois.messagePourIa(autreTenantId, 'wamid.itest.ia.1')).toBeNull();
    await pool.query('update contacts set blocked_at = now() where id = $1', [contactId]);
    expect((await envois.messagePourIa(tenantId, 'wamid.itest.ia.1'))?.bloque).toBe(true);
    await pool.query('update contacts set blocked_at = null where id = $1', [contactId]);
  });

  it('🔴 la purge retire l’échu d’une semaine et l’orphelin, jamais un vivant ni une adresse du client', async () => {
    const aut = await autoriser();
    const sienne = (await adresses.creer(tenantId, { url: 'https://app.client.fr/hook', description: '', types: ['message.received'], secretChiffre: 'c' }, null))!;
    const vivant = abonnement(aut);
    const recent = abonnement(aut, { expireLe: dans(-6 * 86_400_000) });
    const vieux = abonnement(aut, { expireLe: dans(-8 * 86_400_000) });
    const orphelin = abonnement(aut);
    for (const a of [vivant, recent, vieux, orphelin]) await ia.poser(tenantId, a);
    await pool.query('update adresses_evenements set oauth_autorisation_id = null where id = $1', [orphelin.id]);
    expect(await ia.purger()).toBeGreaterThanOrEqual(2);
    const restent = (await pool.query<{ id: string }>('select id from adresses_evenements where tenant_id = $1', [tenantId])).rows.map((r) => r.id);
    expect(new Set(restent)).toEqual(new Set([sienne.id, vivant.id, recent.id]));
  });
});
