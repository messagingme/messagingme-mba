import '../../src/charger-env';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { FilEmailDisparu, PgFilsEmail } from '../../src/email/fils.pg';
import { PgATraiterHubspot } from '../../src/inbox/a-traiter-hubspot.pg';
import { PgGuetInbox } from '../../src/inbox/guet.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';

/**
 * LES E-MAILS D'UNE CONVERSATION (migration 0394), sur une vraie base. Tout se joue dans du SQL : ce qui range la conversation dans
 * « À traiter », ce qui l'en sort, et ce qui n'en voit rien (la fenêtre de 24 heures, la mémoire de l'agent IA, HubSpot).
 *
 * ⚠️ Ne PAS le lancer en local (ancienne base de production dans le `.env`) : la CI, ou le banc PGlite.
 */
const url = process.env.DATABASE_URL ?? '';
const W = '33612340394';

describe.skipIf(!url)('les e-mails d’une conversation', () => {
  let pool: Pool;
  let inbox: PgInboxStore;
  let fils: PgFilsEmail;
  let t = '';
  let voisin = '';
  let moi = '';
  let boite = '';

  const un = async <T extends object>(sql: string, p: unknown[]): Promise<T> => (await pool.query<T>(sql, p)).rows[0]!;
  const recu = (over: Partial<Parameters<PgFilsEmail['inscrireRecu']>[1]> = {}) => ({
    cle: '<r1@exemple.fr>', sujet: 'Re: Votre devis', texte: 'Oui pour mardi', texteEntier: 'Oui pour mardi\n\n> Mardi ?', expediteur: 'lea@exemple.fr',
    messageId: '<r1@exemple.fr>', chaine: '<a@x> <r1@exemple.fr>', pieces: [], ...over,
  });
  const envoyer = async (waId = W): Promise<{ jeton: string; id: string }> => {
    const jeton = await fils.ouvrir(t, waId, boite, 'Votre devis');
    await fils.inscrireEnvoi(jeton, { sujet: 'Votre devis', texte: 'Mardi ?', origine: 'scenario', operateur: null });
    return { jeton, id: (await fils.fil(jeton))!.conversationId };
  };
  const dossiers = async () => {
    const c = await inbox.compterConversations(t, await inbox.porteeDe(t, { userId: moi, role: 'admin' }));
    return { aTraiter: c.aTraiter, traitees: c.traitees, archivees: c.archivees };
  };
  const whatsapp = (messageId: string, body: string) => inbox.recordInbound(t, {
    phoneNumberId: '', waId: W, messageId, type: 'text', body, buttonPayload: null, profileName: null, field: 'messages',
  } as never);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    inbox = new PgInboxStore(pool);
    fils = new PgFilsEmail(pool);
  });
  beforeEach(async () => {
    await pool.query(`delete from tenants where name like 'itest-0394%'`);
    t = (await un<{ id: string }>(`insert into tenants (name) values ('itest-0394') returning id`, [])).id;
    voisin = (await un<{ id: string }>(`insert into tenants (name) values ('itest-0394-voisin') returning id`, [])).id;
    moi = (await un<{ id: string }>(`insert into users (tenant_id, email, name, role) values ($1, 'itest-0394@exemple.test', 'Camille', 'admin') returning id`, [t])).id;
    await pool.query(`insert into contacts (tenant_id, phone_e164) values ($1, $2)`, [t, `+${W}`]);
    boite = (await un<{ id: string }>(
      `insert into email_accounts (tenant_id, label, host, port, username, password_enc, from_address) values ($1, 'Boutique', 'h', 465, 'u', 'x', 'contact@boutique.test') returning id`, [t])).id;
  });
  afterAll(async () => {
    await pool.query(`delete from tenants where name like 'itest-0394%'`);
    await pool.end();
  });

  it('l’envoi d’un scénario crée la conversation du contact, s’y lit, et n’attend personne', async () => {
    const { jeton, id } = await envoyer();
    expect(await fils.fil(jeton)).toEqual({ tenantId: t, conversationId: id, waId: W });
    expect((await inbox.getMessages(id)).map((m) => [m.channel, m.direction, m.body, m.email?.sujet])).toEqual([['email', 'out', 'Mardi ?', 'Votre devis']]);
    expect(await dossiers()).toMatchObject({ aTraiter: 0 });
    expect(await un('select contact_id is not null as liee, last_preview from conversations where id = $1', [id])).toEqual({ liee: true, last_preview: '✉ Mardi ?' });
  });

  it('🔴 une réponse range la conversation dans « À traiter », même tenue par un scénario, et le scénario la garde', async () => {
    const { jeton, id } = await envoyer();
    await pool.query(`update conversations set control_owner = 'app_workflow' where id = $1`, [id]);
    expect(await fils.inscrireRecu(jeton, recu())).toBe(true);
    expect(await dossiers()).toMatchObject({ aTraiter: 1 });
    expect(await un('select control_owner, last_direction from conversations where id = $1', [id])).toEqual({ control_owner: 'app_workflow', last_direction: null });
    const m = (await inbox.getMessages(id))[1]!;
    expect(m).toMatchObject({ type: 'email', direction: 'in', body: 'Oui pour mardi', email: { sujet: 'Re: Votre devis', expediteur: 'lea@exemple.fr', texteEntier: 'Oui pour mardi\n\n> Mardi ?', pieces: [] } });
  });

  it('🔴 le même message livré deux fois n’entre qu’une fois', async () => {
    const { jeton, id } = await envoyer();
    await fils.inscrireRecu(jeton, recu());
    await inbox.marquerTraitee(t, id, true, { collaborateur: moi });
    expect(await fils.inscrireRecu(jeton, recu())).toBe(false);
    expect((await inbox.getMessages(id)).length).toBe(2);
    expect(await dossiers()).toMatchObject({ aTraiter: 0, traitees: 1 });
  });

  it('une réponse sort la conversation d’Archivé et de « Traité », et la frise le dit', async () => {
    const { jeton, id } = await envoyer();
    await inbox.archiverConversation(t, id, true, { collaborateur: moi });
    await fils.inscrireRecu(jeton, recu());
    expect(await dossiers()).toEqual({ aTraiter: 1, traitees: 0, archivees: 0 });
    expect(await un(`select count(*)::int as n from conversation_evenements where conversation_id = $1 and type = 'rouverte'`, [id])).toEqual({ n: 1 });
  });

  it.each([
    ['« Traité »', (id: string) => inbox.marquerTraitee(t, id, true, { collaborateur: moi })],
    ['une réponse par e-mail', async (id: string) => fils.inscrireEnvoi((await fils.aRepondre(t, id))!.jeton, { sujet: 'Re: Votre devis', texte: 'Parfait', origine: 'humain', operateur: moi })],
    ['une réponse de l’équipe sur WhatsApp', (id: string) => inbox.recordOutbound(id, 'Parfait', 'wamid.0394', 'humain', 'text', null, null, moi)],
  ])('%s sort la conversation d’« À traiter »', async (_nom, geste) => {
    const { jeton, id } = await envoyer();
    await fils.inscrireRecu(jeton, recu());
    await geste(id);
    expect(await dossiers()).toMatchObject({ aTraiter: 0 });
  });

  it('🔴 un nouvel e-mail du scénario, ou un message WhatsApp automatique, ne l’en sort pas', async () => {
    const { jeton, id } = await envoyer();
    await fils.inscrireRecu(jeton, recu());
    await fils.inscrireEnvoi(jeton, { sujet: 'Relance', texte: 'Toujours là ?', origine: 'scenario', operateur: null });
    await inbox.recordOutboundByWaId(t, W, { body: 'x', messageId: 'wamid.0394b', origine: 'scenario' });
    expect(await dossiers()).toMatchObject({ aTraiter: 1 });
    expect(id).toBeTruthy();
  });

  it('🔴 un e-mail n’ouvre pas la fenêtre de 24 heures, n’entre pas dans la mémoire de l’agent IA, et HubSpot ne le voit pas', async () => {
    const { jeton, id } = await envoyer();
    await fils.inscrireRecu(jeton, recu());
    expect(await inbox.getConversationContext(id, t)).toMatchObject({ windowOpen: false, lastInboundAt: null });
    expect(await inbox.messagesDepuis(t, W, '2020-01-01T00:00:00Z', 50)).toEqual([]);
    await pool.query(`update conversations set control_owner = 'app_human' where id = $1`, [id]);
    expect((await new PgATraiterHubspot(pool).lister(t, 10)).total).toBe(0);
    expect(await inbox.getDerniersMessages(id, 10)).toEqual([]);
    expect((await inbox.getDerniersMessages(id, 10, undefined, { avecRepris: true })).map((m) => m.body)).toEqual(['Mardi ?', 'Oui pour mardi']);
  });

  it('les messages et les e-mails se lisent dans l’ordre, et la suite reprend après le dernier', async () => {
    const { jeton, id } = await envoyer();
    await whatsapp('wamid.0394c', 'Bonjour');
    await fils.inscrireRecu(jeton, recu());
    const tout = await inbox.getMessages(id);
    expect(tout.map((m) => m.body)).toEqual(['Mardi ?', 'Bonjour', 'Oui pour mardi']);
    expect((await inbox.getMessages(id, { at: tout[1]!.curseur!, id: tout[1]!.id })).map((m) => m.body)).toEqual(['Oui pour mardi']);
    expect((await inbox.getDerniersMessages(id, 1, { at: tout[2]!.curseur!, id: tout[2]!.id }, { avecRepris: true })).map((m) => m.body)).toEqual(['Bonjour']);
  });

  it('de quoi répondre : le dernier e-mail reçu, sa boîte, son identifiant, sa chaîne ; jamais depuis un autre espace', async () => {
    const { jeton, id } = await envoyer();
    expect(await fils.aRepondre(t, id)).toBeNull();
    await fils.inscrireRecu(jeton, recu());
    expect(await fils.aRepondre(t, id)).toEqual({ jeton, emailAccountId: boite, sujet: 'Re: Votre devis', expediteur: 'lea@exemple.fr', dernierRecuId: '<r1@exemple.fr>', chaine: '<a@x> <r1@exemple.fr>' });
    expect(await fils.aRepondre(voisin, id)).toBeNull();
  });

  it('une pièce se lit par son rang, dans son espace et sa conversation ; une pièce refusée n’a pas de fichier', async () => {
    const { jeton, id } = await envoyer();
    await fils.inscrireRecu(jeton, recu({ pieces: [{ nom: 'photo.jpg', type: 'image', mime: 'image/jpeg', media: 'site:chat_x' }, { nom: 'virus.exe', refus: 'type' }] }));
    const m = (await inbox.getMessages(id))[1]!;
    expect(m.email!.pieces).toEqual([{ nom: 'photo.jpg', type: 'image' }, { nom: 'virus.exe', refus: 'type' }]);
    expect(await fils.piece(t, id, m.id, 0)).toEqual({ nom: 'photo.jpg', mime: 'image/jpeg', media: 'site:chat_x' });
    expect([await fils.piece(t, id, m.id, 1), await fils.piece(t, id, m.id, 9), await fils.piece(voisin, id, m.id, 0)]).toEqual([null, null, null]);
  });

  it('🔴 effacer les messages emporte les e-mails et leurs pièces ; une réponse à une adresse déjà donnée entre encore', async () => {
    const { jeton, id } = await envoyer();
    await pool.query(`insert into documents_contact (tenant_id, code, wa_id, nom, cle_objet, taille, empreinte) values ($1, 'chat_p', $2, 'photo.jpg', 'k', 3, 'e')`, [t, W]);
    await fils.inscrireRecu(jeton, recu({ pieces: [{ nom: 'photo.jpg', type: 'image', mime: 'image/jpeg', media: 'site:chat_p' }] }));
    expect((await inbox.etatDesMessages(t, id))!.nombre).toBe(2);
    expect(await inbox.effacerMessages(t, id)).toBe(2);
    expect(await inbox.getMessages(id)).toEqual([]);
    expect(await dossiers()).toMatchObject({ aTraiter: 0 });
    expect(await un(`select a_effacer_le is not null as marquee, wa_id from documents_contact where code = 'chat_p' and tenant_id = $1`, [t])).toEqual({ marquee: true, wa_id: null });
    expect(await fils.inscrireRecu(jeton, recu({ cle: '<r2@exemple.fr>' }))).toBe(true);
  });

  it('🔴 une conversation effacée emporte ses adresses de réponse', async () => {
    const { jeton, id } = await envoyer();
    await pool.query('delete from conversations where id = $1', [id]);
    expect(await fils.fil(jeton)).toBeNull();
    await expect(fils.inscrireRecu(jeton, recu())).rejects.toBeInstanceOf(FilEmailDisparu);
  });

  it('🔴 la cloche sonne pour un e-mail, même si un robot suit le contact, et se tait une fois la conversation ouverte', async () => {
    const { jeton, id } = await envoyer();
    await pool.query(`update conversations set control_owner = 'app_workflow' where id = $1`, [id]);
    await fils.inscrireRecu(jeton, recu());
    await pool.query(`update conversations set email_a_traiter_le = now() - interval '10 seconds' where id = $1`, [id]);
    const guet = new PgGuetInbox(pool);
    const portee = await inbox.porteeDe(t, { userId: moi, role: 'admin' });
    expect((await guet.derniereAttente(t, portee))?.id).toBe(id);
    await inbox.markConversationRead(t, id);
    expect(await guet.derniereAttente(t, portee)).toBeNull();
  });
});
