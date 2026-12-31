import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { ENTRANT_EN_COURS_S, PgInboxStore } from '../../src/inbox/store.pg';
import { PgFilsEmail } from '../../src/email/fils.pg';
import { porteeAdmin } from '../../src/inbox/assignment';
import { CAUSE_MESSAGE_DU_CONTACT } from '../../src/inbox/evenements';

/**
 * Le statut « En attente » (colonne `en_attente_le`, migrations 0398 à 0400, cadrage
 * `docs/superpowers/specs/2026-12-31-team-performance-en-attente-design.md`) : l'équipe a répondu et attend le client.
 *
 * 🔴 CE QUE SEULE LA VRAIE BASE PEUT DIRE : un fil « En attente » est toujours un fil que l'équipe tient (la garde est
 * dans le `where`), le message du contact lève le statut dans sa propre écriture, et chaque changement écrit son
 * événement dans la même requête, seulement s'il a lieu.
 *
 * ⚠️ Jamais en local contre le `.env` : la CI, ou le banc PGlite.
 */
const url = process.env.DATABASE_URL ?? '';
const TOUT_L_ESPACE = porteeAdmin({ userId: null, role: 'admin' });
const WA_ID = '33600000398';
const PAR = { cause: 'automatique : itest' };

const entrant = (messageId: string, body: string, type = 'text') => ({
  phoneNumberId: 'pn-itest', waId: WA_ID, messageId, type, body, buttonPayload: null, profileName: null, field: 'messages',
});

describe.skipIf(!url)('le statut « En attente » d une conversation', () => {
  let pool: Pool;
  let store: PgInboxStore;
  let tenantId = '';
  let autreTenantId = '';
  let marie = '';
  let convId = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    store = new PgInboxStore(pool);
    const espace = async (nom: string): Promise<string> =>
      (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    tenantId = await espace('itest-inbox-en-attente');
    autreTenantId = await espace('itest-inbox-en-attente-autre');
    marie = (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, name, role) values ($1, 'marie-en-attente@itest.fr', 'Marie', 'agent') returning id`, [tenantId],
    )).rows[0]!.id;
  });

  afterAll(async () => {
    for (const t of [tenantId, autreTenantId]) if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  // Une conversation NEUVE à chaque cas, tenue par l'équipe, où le contact a écrit en dernier : elle est « À traiter ».
  beforeEach(async () => {
    await pool.query('delete from conversations where tenant_id = $1', [tenantId]);
    await store.recordInbound(tenantId, entrant('wamid.itest-attente-init', 'bonjour'));
    convId = (await pool.query<{ id: string }>(
      'select id from conversations where tenant_id = $1 and wa_id = $2', [tenantId, WA_ID],
    )).rows[0]!.id;
    await pool.query(`update conversations set control_owner = 'app_human' where id = $1`, [convId]);
  });

  type Dossier = { aTraiter?: boolean; enAttente?: boolean; traitees?: boolean; archivees?: boolean };
  const ids = async (opts?: Dossier): Promise<string[]> => (await store.listConversations(tenantId, opts)).map((c) => c.id);
  const evenements = async (): Promise<Array<{ type: string; acteur_id: string | null; cause: string | null }>> =>
    (await pool.query<{ type: string; acteur_id: string | null; cause: string | null }>(
      `select type, acteur_id, cause from conversation_evenements where conversation_id = $1 order by id`, [convId],
    )).rows;
  const types = async (): Promise<string[]> => (await evenements()).map((e) => e.type).sort();
  const colonnes = async () => (await pool.query<{
    attente: boolean; traitee: boolean; archivee: boolean; urgente: boolean; escaladee: boolean; email: boolean; marque: string | null; owner: string; depuis: number | null;
  }>(
    `select en_attente_le is not null as attente, traitee_le is not null as traitee, archived_at is not null as archivee,
            urgente_le is not null as urgente, escaladee_le is not null as escaladee, email_a_traiter_le is not null as email,
            release_mba_apres_message as marque, control_owner as owner, extract(epoch from (now() - control_changed_at))::float8 as depuis
       from conversations where id = $1`, [convId],
  )).rows[0]!;
  const vieillir = () => pool.query(`update conversations set control_changed_at = now() - interval '3 days' where id = $1`, [convId]);
  const poser = () => store.mettreEnAttente(tenantId, convId, true, { collaborateur: marie });

  it('🔴 poser : hors d’« À traiter », dans « En attente » et son compteur, l’événement signé', async () => {
    expect(await ids({ aTraiter: true })).toEqual([convId]);
    expect(await poser()).toBe('fait');
    expect(await ids({ aTraiter: true })).toEqual([]);
    expect(await ids()).toEqual([convId]);
    expect(await ids({ enAttente: true })).toEqual([convId]);
    const c = await store.compterConversations(tenantId, TOUT_L_ESPACE);
    expect({ tout: c.tout, aTraiter: c.aTraiter, enAttente: c.enAttente }).toEqual({ tout: 1, aTraiter: 0, enAttente: 1 });
    // Et la pastille de l'onglet, qui ne compte que l'« À traiter ».
    expect(await store.countUnread(tenantId, TOUT_L_ESPACE)).toBe(0);
    const [ligne] = await store.listConversations(tenantId);
    expect({ enAttente: ligne!.enAttente, aTraiter: ligne!.aTraiter }).toEqual({ enAttente: true, aTraiter: false });
    expect(await evenements()).toEqual([{ type: 'mise_en_attente', acteur_id: marie, cause: null }]);
  });

  it('🔴 un e-mail sans réponse ne la garde pas dans « À traiter » non plus, et rien d’autre ne bouge', async () => {
    await pool.query(`update conversations set email_a_traiter_le = now(), urgente_le = now(), escaladee_le = now() where id = $1`, [convId]);
    expect(await poser()).toBe('fait');
    expect(await ids({ aTraiter: true })).toEqual([]);
    expect(await colonnes()).toMatchObject({ attente: true, urgente: true, escaladee: true, email: true });
    expect(await types()).toEqual(['mise_en_attente']);
  });

  it('🔴 poser sur un fil qu’un robot tient : refusé, rien d’écrit, pas même « Traité » retiré', async () => {
    for (const owner of ['app_workflow', 'mba']) {
      await pool.query(`update conversations set control_owner = $2, traitee_le = now() where id = $1`, [convId, owner]);
      expect(await poser(), owner).toBe('pas_a_l_equipe');
      expect(await colonnes(), owner).toMatchObject({ attente: false, traitee: true, owner });
    }
    expect(await evenements()).toEqual([]);
  });

  it('🔴 un scénario prend le fil juste avant qu’on pose : jamais « En attente » chez un robot', async () => {
    expect(await store.setControlOwner(tenantId, WA_ID, 'app_workflow', { par: PAR })).toBe(true);
    expect(await poser()).toBe('pas_a_l_equipe');
    expect(await colonnes()).toMatchObject({ attente: false, owner: 'app_workflow' });
  });

  /**
   * 🔴 LE CLIENT VIENT D'ÉCRIRE (relecture, J1) : le fil de l'opérateur a quelques secondes de retard, et la pose cacherait
   * ce message jusqu'au suivant. L'appelant dit jusqu'où il a lu, par le `curseur` de la liste ou l'instant qu'elle rend.
   */
  it('🔴 un message arrivé après ce que l’appelant a lu refuse la pose, dans la requête ; le lire la permet', async () => {
    const lue = async () => (await store.listConversations(tenantId))[0]!;
    const avant = await lue();
    await new Promise((r) => setTimeout(r, 5));
    await store.recordInbound(tenantId, entrant('wamid.itest-attente-vu', 'voici la photo'));
    for (const vu of [avant.curseur!, avant.lastMessageAt]) {
      expect((await store.avantMiseEnAttente(tenantId, convId, vu))?.refus, vu).toBe('client_a_ecrit');
      expect(await store.mettreEnAttente(tenantId, convId, true, PAR, vu), vu).toBe('client_a_ecrit');
    }
    expect((await colonnes()).attente).toBe(false);
    expect(await ids({ aTraiter: true })).toEqual([convId]);
    expect(await evenements()).toEqual([]);
    // L'instant rendu en millisecondes compte pour lu, alors que la base porte des microsecondes.
    const apres = await lue();
    for (const vu of [apres.curseur!, apres.lastMessageAt]) {
      expect(await store.avantMiseEnAttente(tenantId, convId, vu), vu).toEqual({ waId: WA_ID, refus: null });
      expect(await store.mettreEnAttente(tenantId, convId, true, PAR, vu), vu).toBe('fait');
    }
  });

  it('notre propre réponse après la lecture ne refuse rien ; sans précondition, rien ne change', async () => {
    const vu = (await store.listConversations(tenantId))[0]!.curseur!;
    await new Promise((r) => setTimeout(r, 5));
    await store.recordOutbound(convId, 'pouvez-vous m’envoyer la photo ?', 'wamid.itest-attente-notre', 'humain');
    expect(await store.mettreEnAttente(tenantId, convId, true, PAR, vu)).toBe('fait');
    await store.recordInbound(tenantId, entrant('wamid.itest-attente-sans', 'la voici'));
    expect(await poser()).toBe('fait');
  });

  /** Ce que la console envoie : le `curseur` du dernier message AFFICHÉ (ou son instant à la milliseconde). */
  const dernierAffiche = async () => (await store.getMessages(convId)).at(-1)!;
  const pause = () => new Promise((r) => setTimeout(r, 5));
  /** Les deux jugements doivent dire la même chose : avant la prise du fil, puis dans l'écriture. */
  const juger = async (vu: string): Promise<[string | null | undefined, string]> =>
    [(await store.avantMiseEnAttente(tenantId, convId, vu))?.refus, await store.mettreEnAttente(tenantId, convId, true, PAR, vu)];

  it('🔴 le dernier message affiché ne compte jamais comme « écrit après », à la microseconde comme à la milliseconde', async () => {
    // Des microsecondes certaines : `to_char` du curseur les garde, `toISOString` les perd.
    await pool.query(`update conversation_messages set created_at = date_trunc('milliseconds', created_at) + interval '789 microseconds' where conversation_id = $1`, [convId]);
    const m = await dernierAffiche();
    expect(m.curseur).toMatch(/789Z$/);
    for (const vu of [m.curseur!, m.createdAt]) expect(await juger(vu), vu).toEqual([null, 'fait']);
  });

  it('🔴 un message EN COURS D’ÉCRITURE refuse : `recordInbound` avance la conversation, puis écrit le message', async () => {
    const vu = (await dernierAffiche()).curseur!;
    await pause();
    // Le vrai `recordInbound`, et l'opérateur qui pose juste avant sa seconde requête.
    const pendant: unknown[] = [];
    const intercale = new PgInboxStore(new Proxy(pool, {
      get(cible, nom) {
        if (nom !== 'query') return Reflect.get(cible, nom, cible) as unknown;
        return async (sql: string, valeurs?: unknown[]) => {
          if (sql.startsWith('insert into conversation_messages')) pendant.push(...(await juger(vu)));
          return cible.query(sql, valeurs);
        };
      },
    }));
    await intercale.recordInbound(tenantId, entrant('wamid.itest-attente-course', 'attendez, une question'));
    // Le symptôme d'une pose acceptée ici : un message dans le fil, sous « En attente », que personne ne voit.
    expect({ pendant, dansLeFil: (await dernierAffiche()).body, aTraiter: await ids({ aTraiter: true }), attente: (await colonnes()).attente })
      .toEqual({ pendant: ['client_a_ecrit', 'client_a_ecrit'], dansLeFil: 'attendez, une question', aTraiter: [convId], attente: false });
    // Écrit et affiché, il ne refuse plus.
    expect(await juger((await dernierAffiche()).curseur!)).toEqual([null, 'fait']);
  });

  it('🔴 un message REDÉLIVRÉ par Meta refuse quelques secondes, jamais durablement : aucun message de plus', async () => {
    const vu = (await dernierAffiche()).curseur!;
    await pause();
    await store.recordInbound(tenantId, entrant('wamid.itest-attente-init', 'bonjour'));
    const [c] = await store.listConversations(tenantId);
    expect(c!.curseur! > vu).toBe(true);
    expect(await store.getMessages(convId)).toHaveLength(1);
    // En deçà de la durée, rien ne le distingue d'un message que `recordInbound` n'a pas fini d'écrire.
    expect(await juger(vu)).toEqual(['client_a_ecrit', 'client_a_ecrit']);
    // Au-delà : la redélivrance a eu lieu il y a plus longtemps que cette durée, et le message lu, avant elle.
    const age = ENTRANT_EN_COURS_S + 1;
    await pool.query(`update conversation_messages set created_at = created_at - $2 * interval '1 second' where conversation_id = $1`, [convId, age]);
    await pool.query(`update conversations set last_message_at = last_message_at - $2 * interval '1 second' where id = $1`, [convId, age]);
    const vuVieilli = (await dernierAffiche()).curseur!;
    expect((await store.listConversations(tenantId))[0]!.curseur! > vuVieilli).toBe(true);
    expect(await juger(vuVieilli)).toEqual([null, 'fait']);
  });

  it('🔴 une RÉACTION arrivée après la lecture ne refuse pas : elle n’attend pas de réponse', async () => {
    const vu = (await dernierAffiche()).curseur!;
    await pause();
    await store.recordInbound(tenantId, entrant('wamid.itest-attente-pouce', '👍', 'reaction'));
    expect(await juger(vu)).toEqual([null, 'fait']);
  });

  it('🔴 réponses CROISÉES : le client a écrit sans être lu, puis nous avons écrit ; refusé quand même', async () => {
    const vu = (await dernierAffiche()).curseur!;
    await pause();
    await store.recordInbound(tenantId, entrant('wamid.itest-attente-croise', 'finalement, plutôt mardi'));
    await pause();
    await store.recordOutbound(convId, 'c’est noté pour lundi', 'wamid.itest-attente-croise-out', 'humain');
    expect(await juger(vu)).toEqual(['client_a_ecrit', 'client_a_ecrit']);
    expect((await colonnes()).attente).toBe(false);
    expect(await juger((await dernierAffiche()).curseur!)).toEqual([null, 'fait']);
  });

  it('🔴 deux messages d’affilée, un seul affiché : le second refuse', async () => {
    const vu = (await dernierAffiche()).curseur!;
    await pause();
    await store.recordInbound(tenantId, entrant('wamid.itest-attente-rafale', 'et aussi'));
    expect(await juger(vu)).toEqual(['client_a_ecrit', 'client_a_ecrit']);
  });

  /**
   * 🔴 L'INSTANT DE LA LISTE PRÉCÈDE LE MESSAGE QU'IL ANNONCE : `recordInbound` avance `last_message_at`, puis écrit le
   * message, en deux requêtes. La sélection en lot et Claude (`seen_until`) envoient cet instant.
   */
  it('🔴 l’instant de la LISTE : le message qu’elle annonce est lu, même après notre réponse ; le suivant refuse', async () => {
    const ecart = (ms: number) => pool.query(
      `update conversation_messages m set created_at = c.last_message_at + $2 * interval '1 millisecond' from conversations c where c.id = $1 and m.conversation_id = c.id`, [convId, ms]);
    await ecart(40);
    const c = (await store.listConversations(tenantId))[0]!;
    for (const vu of [c.curseur!, c.lastMessageAt]) expect((await store.avantMiseEnAttente(tenantId, convId, vu))?.refus, vu).toBeNull();
    await new Promise((r) => setTimeout(r, 60));
    await store.recordOutbound(convId, 'je regarde', 'wamid.itest-attente-liste-out', 'humain');
    for (const vu of [c.curseur!, c.lastMessageAt]) expect(await juger(vu), vu).toEqual([null, 'fait']);
    // Un second message, dans la même seconde que l'instant de la liste : il n'est pas celui qu'elle annonçait.
    await store.recordInbound(tenantId, entrant('wamid.itest-attente-liste-2', 'alors ?'));
    for (const vu of [c.curseur!, c.lastMessageAt]) expect(await juger(vu), vu).toEqual(['client_a_ecrit', 'client_a_ecrit']);
  });

  it('un message bien plus récent que l’instant donné n’est pas celui qu’il annonce : refusé', async () => {
    const vu = new Date(Date.now() - 60_000).toISOString();
    expect(await juger(vu)).toEqual(['client_a_ecrit', 'client_a_ecrit']);
  });

  it('🔴 un e-mail arrivé depuis refuse aussi : il ne change pas le sens du dernier message WhatsApp', async () => {
    await store.recordOutbound(convId, 'je vous écris par e-mail', 'wamid.itest-attente-mail', 'humain');
    const vu = (await store.listConversations(tenantId))[0]!.curseur!;
    await new Promise((r) => setTimeout(r, 5));
    await pool.query('update conversations set email_a_traiter_le = now(), last_message_at = now() where id = $1', [convId]);
    expect(await store.mettreEnAttente(tenantId, convId, true, PAR, vu)).toBe('client_a_ecrit');
  });

  it('une conversation inconnue, ou d’un autre espace, rend `inconnue` et n’écrit rien', async () => {
    expect(await store.mettreEnAttente(tenantId, '00000000-0000-4000-8000-000000000000', true, PAR)).toBe('inconnue');
    expect(await store.mettreEnAttente(autreTenantId, convId, true, PAR)).toBe('inconnue');
    expect(await store.avantMiseEnAttente(autreTenantId, convId)).toBeNull();
    expect(await store.mettreEnAttente(autreTenantId, convId, false, PAR)).toBe('inconnue');
    expect((await colonnes()).attente).toBe(false);
    expect(await evenements()).toEqual([]);
  });

  it('🔴 « En attente » et « Traité » s’excluent, dans les deux sens, chacun avec l’événement inverse', async () => {
    await store.marquerTraitee(tenantId, convId, true, { collaborateur: marie });
    expect(await poser()).toBe('fait');
    expect(await colonnes()).toMatchObject({ attente: true, traitee: false });
    expect(await types()).toEqual(['mise_en_attente', 'non_traitee', 'traitee']);
    await store.marquerTraitee(tenantId, convId, true, { collaborateur: marie });
    expect(await colonnes()).toMatchObject({ attente: false, traitee: true });
    expect((await evenements()).filter((e) => e.type === 'attente_levee')).toEqual([{ type: 'attente_levee', acteur_id: marie, cause: null }]);
    // Retirer « Traité » d'une conversation en attente ne la lève pas.
    await poser();
    await store.marquerTraitee(tenantId, convId, false, { collaborateur: marie });
    expect((await colonnes()).attente).toBe(true);
  });

  it('🔴 archiver lève « En attente » ; désarchiver ne la rend pas', async () => {
    await poser();
    await store.archiverConversation(tenantId, convId, true, { collaborateur: marie });
    expect(await colonnes()).toMatchObject({ attente: false, archivee: true });
    expect(await types()).toEqual(['archivee', 'attente_levee', 'mise_en_attente']);
    await store.archiverConversation(tenantId, convId, false, { collaborateur: marie });
    expect((await colonnes()).attente).toBe(false);
  });

  it('🔴 un MESSAGE DU CONTACT lève le statut dans son écriture, le dit à son appelant, et relance le délai de reprise', async () => {
    await poser();
    await vieillir();
    expect(await store.recordInbound(tenantId, entrant('wamid.itest-attente-r1', 'voici ma réponse'))).toEqual({ rouverte: false, attenteLevee: true });
    expect(await ids({ aTraiter: true })).toEqual([convId]);
    expect(await ids({ enAttente: true })).toEqual([]);
    expect((await evenements()).at(-1)).toEqual({ type: 'attente_levee', acteur_id: null, cause: CAUSE_MESSAGE_DU_CONTACT });
    // Le job rejoué ne sait plus que ce message a levé une attente : c'est le délai qui garde alors le fil à l'équipe.
    expect((await colonnes()).depuis!).toBeLessThan(60);
    // Le message suivant ne lève rien, et ne relance rien.
    await vieillir();
    expect(await store.recordInbound(tenantId, entrant('wamid.itest-attente-r2', 'vous êtes là ?'))).toEqual({ rouverte: false, attenteLevee: false });
    expect((await colonnes()).depuis!).toBeGreaterThan(3600);
    expect(await types()).toEqual(['attente_levee', 'mise_en_attente']);
  });

  it('« Traité » retiré par un message n’est pas une attente levée', async () => {
    await store.marquerTraitee(tenantId, convId, true, { collaborateur: marie });
    expect(await store.recordInbound(tenantId, entrant('wamid.itest-attente-t1', 'encore moi'))).toEqual({ rouverte: true, attenteLevee: false });
  });

  it('🔴 une RÉACTION, un message supprimé ou un envoi automatisé ne lèvent rien', async () => {
    await poser();
    await vieillir();
    for (const type of ['reaction', 'revoke']) {
      expect(await store.recordInbound(tenantId, entrant(`wamid.itest-attente-${type}`, '👍', type)), type).toEqual({ rouverte: false, attenteLevee: false });
    }
    await store.recordOutboundByWaId(tenantId, WA_ID, { body: 'notre promo du mois', messageId: 'wamid.itest-attente-promo', origine: 'campagne' });
    expect(await ids({ enAttente: true })).toEqual([convId]);
    expect(await ids({ aTraiter: true })).toEqual([]);
    expect((await colonnes()).depuis!).toBeGreaterThan(3600);
    expect(await types()).toEqual(['mise_en_attente']);
  });

  it('🔴 un e-mail reçu lève le statut aussi, même quand rien d’autre ne rouvrait la conversation', async () => {
    const compte = (await pool.query<{ id: string }>(
      `insert into email_accounts (tenant_id, label, host, port, username, password_enc, from_address) values ($1, 'Boîte', 'h', 465, 'u', 'x', 'equipe@itest.fr') returning id`, [tenantId],
    )).rows[0]!.id;
    const fils = new PgFilsEmail(pool);
    const jeton = await fils.ouvrir(tenantId, WA_ID, compte, 'Devis');
    await poser();
    await vieillir();
    const email = (cle: string) => ({
      cle, sujet: 'Re: Devis', texte: 'Je suis d’accord', texteEntier: null, expediteur: 'client@exemple.fr', messageId: null, chaine: null, pieces: [],
    });
    expect(await fils.inscrireRecu(jeton, email('cle-attente-1'))).toBe(true);
    expect(await ids({ enAttente: true })).toEqual([]);
    expect(await ids({ aTraiter: true })).toEqual([convId]);
    expect((await evenements()).at(-1)).toEqual({ type: 'attente_levee', acteur_id: null, cause: CAUSE_MESSAGE_DU_CONTACT });
    expect((await colonnes()).depuis!).toBeLessThan(60);
    // Un second e-mail ne lève rien de plus.
    await fils.inscrireRecu(jeton, email('cle-attente-2'));
    expect(await types()).toEqual(['attente_levee', 'mise_en_attente']);
  });

  it('🔴 toute bascule qui retire le fil à l’équipe lève le statut, avec l’auteur ou la cause de la bascule', async () => {
    for (const owner of ['app_workflow', 'mba'] as const) {
      await pool.query(`delete from conversation_evenements where conversation_id = $1`, [convId]);
      await pool.query(`update conversations set control_owner = 'app_human' where id = $1`, [convId]);
      await poser();
      expect(await store.setControlOwner(tenantId, WA_ID, owner, { par: PAR })).toBe(true);
      expect(await colonnes(), owner).toMatchObject({ attente: false, owner });
      expect((await evenements()).filter((e) => e.type === 'attente_levee'), owner).toEqual([{ type: 'attente_levee', acteur_id: null, cause: PAR.cause }]);
    }
  });

  it('une bascule refusée, ou une réponse de l’équipe, laisse le statut', async () => {
    await poser();
    expect(await store.setControlOwner(tenantId, WA_ID, 'app_workflow', { par: PAR, only: ['mba'] })).toBe(false);
    expect(await store.setControlOwner(tenantId, WA_ID, 'app_human', { par: PAR })).toBe(false);
    await store.recordOutbound(convId, 'je vous relance', 'wamid.itest-attente-relance', 'humain');
    expect((await colonnes()).attente).toBe(true);
    expect(await types()).toEqual(['mise_en_attente']);
  });

  it('🔴 l’écho de Meta après la prise (`control_passed`) ne fait rien : ni statut levé, ni escalade, ni demande, ni e-mail', async () => {
    await poser();
    await vieillir();
    // `false` : c'est ce que lit le worker avant de prévenir l'équipe par e-mail.
    expect(await store.marquerEscalade(tenantId, WA_ID, 'automatique : agent de Meta')).toBe(false);
    expect(await colonnes()).toMatchObject({ attente: true, escaladee: false, owner: 'app_human' });
    expect((await colonnes()).depuis!).toBeGreaterThan(3600);
    expect(await types()).toEqual(['mise_en_attente']);
    // Retirée à la main, aucune escalade fantôme ne la garde ; et une passation redevient alors une vraie passation.
    await store.recordOutbound(convId, 'je reviens vers vous', 'wamid.itest-attente-echo', 'humain');
    await store.mettreEnAttente(tenantId, convId, false, PAR);
    expect(await ids({ aTraiter: true })).toEqual([]);
    expect(await store.marquerEscalade(tenantId, WA_ID, 'automatique : agent de Meta')).toBe(true);
  });

  it('🔴 une conversation archivée ne se met pas en attente ; la retirer reste permis', async () => {
    await store.archiverConversation(tenantId, convId, true, { collaborateur: marie });
    expect((await store.avantMiseEnAttente(tenantId, convId))?.refus).toBe('archivee');
    expect(await poser()).toBe('archivee');
    expect(await colonnes()).toMatchObject({ attente: false, archivee: true });
    expect(await types()).toEqual(['archivee']);
    expect(await store.mettreEnAttente(tenantId, convId, false, PAR)).toBe('fait');
    await store.archiverConversation(tenantId, convId, false, { collaborateur: marie });
    expect(await poser()).toBe('fait');
  });

  it('reposer ou retirer un statut déjà dans cet état : `fait`, sans événement ni nouvelle date', async () => {
    expect(await store.mettreEnAttente(tenantId, convId, false, PAR)).toBe('fait');
    expect(await evenements()).toEqual([]);
    await poser();
    await pool.query(`update conversations set en_attente_le = now() - interval '1 day' where id = $1`, [convId]);
    expect(await poser()).toBe('fait');
    expect(await types()).toEqual(['mise_en_attente']);
    const depuis = (await pool.query<{ h: number }>(`select extract(epoch from (now() - en_attente_le))::float8 / 3600 as h from conversations where id = $1`, [convId])).rows[0]!.h;
    expect(depuis).toBeGreaterThan(23);
  });

  it('🔴 retirer à la main : le délai de reprise repart de ce geste, et la conversation retourne où son dernier message la range', async () => {
    await poser();
    await vieillir();
    expect(await store.mettreEnAttente(tenantId, convId, false, { collaborateur: marie })).toBe('fait');
    expect((await colonnes()).depuis!).toBeLessThan(60);
    expect(await ids({ aTraiter: true })).toEqual([convId]);
    expect(await types()).toEqual(['attente_levee', 'mise_en_attente']);
    // Retirer ce qui n'y est plus ne relance rien.
    await vieillir();
    await store.mettreEnAttente(tenantId, convId, false, { collaborateur: marie });
    expect((await colonnes()).depuis!).toBeGreaterThan(3600);
  });

  it('🔴 poser efface la remise due à la fin d’un scénario : l’accusé attendu ne rend pas le fil à l’agent de Meta', async () => {
    await pool.query(`update conversations set release_mba_apres_message = 'wamid.itest-attente-vol' where id = $1`, [convId]);
    await poser();
    expect((await colonnes()).marque).toBeNull();
    expect(await store.consommerReleaseMba('wamid.itest-attente-vol')).toBeNull();
  });

  it('🔴 `saufEnAttente` : une porte automatique ne retire pas à l’équipe une conversation mise en attente entre-temps', async () => {
    await poser();
    expect(await store.setControlOwner(tenantId, WA_ID, 'app_workflow', { par: PAR, saufEnAttente: true })).toBe(false);
    expect(await colonnes()).toMatchObject({ attente: true, owner: 'app_human' });
    await store.mettreEnAttente(tenantId, convId, false, PAR);
    expect(await store.setControlOwner(tenantId, WA_ID, 'app_workflow', { par: PAR, saufEnAttente: true })).toBe(true);
  });

  it('🔴 l’état du fil le dit, et le balayage ne la ramène plus', async () => {
    await vieillir();
    expect((await store.etatDuFil(tenantId, WA_ID)).enAttente).toBe(false);
    // 5000 : la base de la CI est partagée, d'autres fils tenus rempliraient les 500 places par défaut.
    expect((await store.listHeldControl(5000)).filter((f) => f.tenantId === tenantId)).toMatchObject([{ waId: WA_ID, enAttente: false }]);
    await poser();
    expect((await store.etatDuFil(tenantId, WA_ID)).enAttente).toBe(true);
    // Hors du lot en SQL, comme les escalades : des centaines d'attentes anciennes en rempliraient les 500 places.
    expect((await store.listHeldControl(5000)).filter((f) => f.tenantId === tenantId)).toEqual([]);
    expect((await store.etatDuFil(tenantId, '33600000997')).enAttente).toBe(false);
  });

  it('la réunion d’un fil du Live Chat ne reporte pas « En attente », comme « Traité »', async () => {
    const visiteur = `site_${'a'.repeat(32)}`;
    await pool.query(
      `insert into conversations (tenant_id, wa_id, control_owner, en_attente_le, last_message_at) values ($1, $2, 'app_human', now(), now())`, [tenantId, visiteur],
    );
    const client = await pool.connect();
    try {
      await store.reunirLesFils(client, tenantId, visiteur, WA_ID, null);
    } finally {
      client.release();
    }
    expect((await colonnes()).attente).toBe(false);
    expect((await pool.query('select 1 from conversations where tenant_id = $1', [tenantId])).rowCount).toBe(1);
  });
});
