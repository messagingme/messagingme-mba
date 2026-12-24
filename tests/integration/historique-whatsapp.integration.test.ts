import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { PgHistoriqueWhatsAppStore } from '../../src/historique-whatsapp/store.pg';
import { PgConversationsV1 } from '../../src/api/conversations-v1.pg';
import { decoderCurseur } from '../../src/api/conversations-v1';

/**
 * L'IMPORT DE L'HISTORIQUE WHATSAPP EN BASE (plan `2026-12-22-import-historique-whatsapp-lot-1.md`, tâche 4) : le tampon,
 * puis l'écriture des conversations choisies. 🔴 Ce que ce test tient : l'import est idempotent, laisse de la place aux
 * nouveaux clients, n'allume ni « À traiter », ni non lu, ni fenêtre de 24 heures, et ne mélange pas deux espaces.
 *
 * ⚠️ Ne PAS le lancer en local contre le `.env` : la CI monte un Postgres jetable (job `integration`).
 */
const url = process.env.DATABASE_URL ?? '';
const ENTREPRISE = '33600000001';
const JOUR = 86_400_000;
/** Une heure de référence FIGÉE : relue à chaque appel, elle changeait de seconde entre l'écriture et l'attente (CI rouge le 2026-12-22). */
const MAINTENANT = Date.now();
const ilYA = (jours: number): Date => new Date(Math.floor((MAINTENANT - jours * JOUR) / 1000) * 1000);
const secondes = (d: Date): string => String(Math.floor(d.getTime() / 1000));

const msg = (id: string, from: string, body: string, d: Date) => ({ id, from, timestamp: secondes(d), type: 'text', text: { body } });
/** Un morceau de la dernière phase de Meta, sauf `phase` : 100 % y disent la fin. */
const morceau = (pn: string, threads: unknown[], progress = 50, phase = 2) => ({
  phoneNumberId: pn, champ: 'history' as const,
  valeur: { metadata: { display_phone_number: ENTREPRISE, phone_number_id: pn }, history: [{ metadata: { phase, chunk_order: 1, progress }, threads }] },
});
const carnet = (pn: string, noms: Record<string, string>) => ({
  phoneNumberId: pn, champ: 'smb_app_state_sync' as const,
  valeur: { metadata: { phone_number_id: pn }, state_sync: Object.entries(noms).map(([n, full_name]) => ({ type: 'contact', action: 'add', contact: { full_name, phone_number: n } })) },
});

describe.skipIf(!url)('l’import de l’historique WhatsApp', () => {
  let pool: Pool;
  let inbox: PgInboxStore;
  let contacts: PgContactStore;
  let store: PgHistoriqueWhatsAppStore;
  let t = '';
  let autre = '';
  const annonce = vi.fn(async () => {});

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    inbox = new PgInboxStore(pool);
    contacts = new PgContactStore(pool, annonce, async () => ({ max: 250, offre: 'solo' }));
    store = new PgHistoriqueWhatsAppStore(pool, { contacts, conservationJours: async () => 30 });
  });
  beforeEach(async () => {
    annonce.mockClear();
    await pool.query(`delete from tenants where name like 'itest-historique%'`);
    const creer = async (nom: string, pn: string) => {
      const id = (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
      await pool.query('insert into waba (id, tenant_id) values ($1, $2)', [`waba-${pn}`, id]);
      await pool.query('insert into phone_numbers (id, tenant_id, waba_id) values ($1, $2, $3)', [pn, id, `waba-${pn}`]);
      await pool.query(`insert into whatsapp_historiques (phone_number_id, tenant_id, etat, demandee_le) values ($1, $2, 'demandee', now())`, [pn, id]);
      return id;
    };
    t = await creer('itest-historique', 'pn-histo');
    autre = await creer('itest-historique-autre', 'pn-histo-2');
  });
  afterAll(async () => {
    await pool.query(`delete from tenants where name like 'itest-historique%'`);
    await pool.end();
  });

  /** L'espace passe en Solo EN BASE : la porte des inconnus et la demande y relisent l'offre. */
  const enSolo = () => pool.query(
    `update tenants set essai_formule = 'solo', essai_debut_le = now(), essai_fin_le = now() + interval '7 days' where id = $1`, [t]);
  const repris = async (tenant: string) => (await pool.query<{ wa_id: string; direction: string; type: string; body: string; meta_message_id: string }>(
    `select c.wa_id, r.direction, r.type, r.body, r.meta_message_id from messages_repris r join conversations c on c.id = r.conversation_id
      where c.tenant_id = $1 order by c.wa_id, r.envoye_le, r.meta_message_id`, [tenant])).rows;
  const fiches = async (tenant: string) => (await pool.query<{ phone_e164: string; profile_name: string | null; opt_in_status: string; nee_de: string | null }>(
    'select phone_e164, profile_name, opt_in_status, nee_de from contacts where tenant_id = $1 and deleted_at is null order by phone_e164', [tenant])).rows;
  const fil = async (tenant: string, waId: string) => (await pool.query<{ id: string; last_message_at: Date; last_preview: string | null; last_direction: string | null }>(
    'select id, last_message_at, last_preview, last_direction from conversations where tenant_id = $1 and wa_id = $2', [tenant, waId])).rows[0];

  it('range les morceaux d’une demande en cours seulement, avec leur progression ; un caractère nul ne les perd pas', async () => {
    expect(await store.ranger(morceau('pn-inconnu', []))).toBe(false);
    expect(await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('n1', '33600000022', 'a\u0000b \\u0000 \ud83d', ilYA(1))] }], 100))).toBe(true);
    expect(await store.ranger(morceau('pn-histo', [], 40))).toBe(true);
    expect(await store.ranger(morceau('pn-histo', [], 100, 0))).toBe(true);
    const h = (await pool.query('select progression, dernier_morceau_le from whatsapp_historiques where phone_number_id = $1', ['pn-histo'])).rows[0];
    expect(h.progression).toBe(100);
    expect(h.dernier_morceau_le).toBeInstanceOf(Date);
    await pool.query(`update whatsapp_historiques set etat = 'finie' where phone_number_id = 'pn-histo'`);
    expect(await store.ranger(carnet('pn-histo', { '33600000022': 'Tard' }))).toBe(false);
  });

  it('🔴 morceaux dans le désordre et livrés deux fois : chaque message une fois, les médias à leur place, le tampon vidé', async () => {
    const photo = { id: 'm3', from: '33600000022', timestamp: secondes(ilYA(2)), type: 'media_placeholder' };
    const media = { phoneNumberId: 'pn-histo', champ: 'history' as const, valeur: { metadata: { phone_number_id: 'pn-histo' }, messages: [{ ...photo, type: 'image', image: { id: 'M', caption: 'Le colis' } }] } };
    const recent = morceau('pn-histo', [{ id: '33600000022', messages: [photo, msg('m2', ENTREPRISE, 'Oui', ilYA(3))] }], 100);
    const ancien = morceau('pn-histo', [
      { id: '33600000022', messages: [msg('m1', '33600000022', 'Vous livrez ?', ilYA(90))] },
      { id: '33600000033', messages: [msg('v1', '33600000033', 'Vieux', ilYA(31))] },
      { context: { user_id: 'FR.1' }, messages: [msg('s1', '', 'x', ilYA(1))] },
    ]);
    for (const m of [media, recent, ancien, recent, ancien, carnet('pn-histo', { '33600000022': 'Marie Dupont' })]) await store.ranger(m);

    expect(await store.finaliser('pn-histo')).toEqual({ conversations: 1, messages: 3, horsPeriode: 1, horsPlace: 0, sansNumero: 1, effacees: 0 });
    expect((await repris(t)).map((r) => [r.meta_message_id, r.direction, r.type, r.body])).toEqual([
      ['m1', 'in', 'text', 'Vous livrez ?'], ['m2', 'out', 'text', 'Oui'], ['m3', 'in', 'image', 'Le colis'],
    ]);
    expect(await fiches(t)).toEqual([{ phone_e164: '+33600000022', profile_name: 'Marie Dupont', opt_in_status: 'unknown', nee_de: 'whatsapp_historique' }]);
    const c = await fil(t, '33600000022');
    expect(c).toMatchObject({ last_preview: 'Le colis', last_direction: null });
    expect(c!.last_message_at).toEqual(ilYA(2));
    const h = (await pool.query(`select etat, bilan, finie_le, (select count(*)::int from whatsapp_historique_recus) as tampon from whatsapp_historiques where phone_number_id = 'pn-histo'`)).rows[0];
    expect(h).toMatchObject({ etat: 'finie', tampon: 0, bilan: { conversations: 1, messages: 3 } });
    expect(h.finie_le).toBeInstanceOf(Date);
  });

  it('🔴 un fil importé n’allume rien : ni message neuf, ni non lu, ni « À traiter »', async () => {
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'Allo ?', ilYA(0.1))] }]));
    await store.finaliser('pn-histo');
    const r = (await pool.query(`select (select count(*)::int from conversation_messages) as neufs,
      (select count(*)::int from conversation_evenements where tenant_id = $1) as evenements`, [t])).rows[0];
    expect(r).toEqual({ neufs: 0, evenements: 0 });
    expect(await inbox.countUnread(t, await inbox.porteeDe(t, { userId: '00000000-0000-0000-0000-000000000000', role: 'admin' }))).toBe(0);
    expect(await fil(t, '33600000022')).toMatchObject({ last_direction: null });
  });

  it('🔴 1 000 conversations en Solo : 200 fiches, les plus récentes, et un inconnu qui écrit entre encore', async () => {
    await enSolo();
    const threads = Array.from({ length: 1000 }, (_, i) => {
      const waId = `3361${String(i).padStart(7, '0')}`;
      return { id: waId, messages: [msg(`k${i}`, waId, `n${i}`, ilYA(1 + i / 100))] };
    });
    await store.ranger(morceau('pn-histo', threads, 100));
    expect(await store.finaliser('pn-histo')).toMatchObject({ conversations: 200, messages: 200, horsPlace: 800 });
    const f = await fiches(t);
    expect(f).toHaveLength(200);
    expect(f.at(-1)!.phone_e164).toBe('+33610000199');
    expect(await contacts.inconnusRefuses(t, ['33699999999'])).toBeNull();
  });

  it('🔴 un fil déjà vivant garde sa date, son aperçu et son sens ; un message déjà reçu n’est pas repris', async () => {
    await contacts.upsertFromInbound(t, '33600000022', 'Nom choisi');
    await inbox.recordInbound(t, { phoneNumberId: 'pn-histo', waId: '33600000022', messageId: 'neuf', type: 'text', body: 'Bonjour', buttonPayload: null, profileName: null, field: 'messages' });
    const avant = await fil(t, '33600000022');
    await store.ranger(carnet('pn-histo', { '33600000022': 'Nom du carnet' }));
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('neuf', '33600000022', 'Bonjour', ilYA(0)), msg('vieux', '33600000022', 'STOP', ilYA(9))] }], 100));
    await store.finaliser('pn-histo');
    expect(await fil(t, '33600000022')).toEqual(avant);
    expect((await repris(t)).map((r) => r.meta_message_id)).toEqual(['vieux']);
    expect(await fiches(t)).toMatchObject([{ profile_name: 'Nom choisi', opt_in_status: 'unknown', nee_de: null }]);
  });

  it('🔴 une panne entre les fiches et les messages, puis une reprise : le même état final', async () => {
    const threads = Array.from({ length: 300 }, (_, i) => {
      const waId = `3361${String(i).padStart(7, '0')}`;
      return { id: waId, messages: [msg(`k${i}`, waId, `n${i}`, ilYA(1 + i / 100))] };
    });
    await store.ranger(morceau('pn-histo', threads, 100));
    const vrai = pool.query.bind(pool);
    const espion = vi.spyOn(pool, 'query').mockImplementation(((...a: Parameters<typeof vrai>) => {
      if (String(a[0]).includes('insert into messages_repris')) return Promise.reject(new Error('coupure'));
      return vrai(...a);
    }) as never);
    await expect(store.finaliser('pn-histo')).rejects.toThrow('coupure');
    espion.mockRestore();
    expect(await fiches(t)).toHaveLength(200);
    expect(await store.finaliser('pn-histo')).toMatchObject({ conversations: 200, messages: 200, horsPlace: 100 });
    expect(await fiches(t)).toHaveLength(200);
  });

  it('🔴 un STOP en dernier message reçu désabonne la fiche créée, sans annonce ; une fiche connue garde son statut', async () => {
    await contacts.upsertFromInbound(t, '33600000033', 'Connue');
    await store.ranger(morceau('pn-histo', [
      { id: '33600000022', messages: [msg('a1', '33600000022', 'Stop', ilYA(2)), msg('a2', ENTREPRISE, 'Bien noté', ilYA(1))] },
      { id: '33600000033', messages: [msg('b1', '33600000033', 'Stop', ilYA(2))] },
      { id: '33600000044', messages: [msg('c1', '33600000044', 'Stop', ilYA(5)), msg('c2', '33600000044', 'En fait si', ilYA(2))] },
    ], 100));
    await store.finaliser('pn-histo');
    expect((await fiches(t)).map((f) => f.opt_in_status)).toEqual(['opted_out', 'unknown', 'unknown']);
    expect(annonce).not.toHaveBeenCalled();
  });

  it('🔴 deux espaces, le même client : rien ne passe de l’un à l’autre ; un numéro parti ailleurs n’écrit rien', async () => {
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('x1', '33600000022', 'chez A', ilYA(1))] }]));
    await store.ranger(morceau('pn-histo-2', [{ id: '33600000022', messages: [msg('y1', '33600000022', 'chez B', ilYA(1))] }]));
    await store.finaliser('pn-histo');
    expect(await repris(autre)).toEqual([]);
    expect((await repris(t)).map((r) => r.body)).toEqual(['chez A']);
    await pool.query('update phone_numbers set tenant_id = $1 where id = $2', [t, 'pn-histo-2']);
    await expect(store.finaliser('pn-histo-2')).rejects.toThrow(/introuvable/);
    expect((await repris(t)).map((r) => r.body)).toEqual(['chez A']);
    expect(await repris(autre)).toEqual([]);
  });

  it('🔴 une personne effacée ne revient pas, qu’elle ait réécrit ou non ; le bilan la compte', async () => {
    await contacts.upsertFromInbound(t, '33600000022', 'Effacée');
    await contacts.upsertFromInbound(t, '33600000033', 'Effacée puis revenue');
    const ids = (await pool.query<{ id: string }>('select id from contacts where tenant_id = $1', [t])).rows.map((r) => r.id);
    await contacts.purgeMany(t, ids);
    await contacts.upsertFromInbound(t, '33600000033', null);
    const de = (waId: string) => ({ id: waId, messages: [msg(`m-${waId}`, waId, 'ancien', ilYA(2))] });
    await store.ranger(morceau('pn-histo', ['33600000022', '33600000033', '33600000044'].map(de), 100));
    expect(await store.finaliser('pn-histo')).toMatchObject({ conversations: 1, messages: 1, effacees: 2 });
    expect((await repris(t)).map((r) => r.wa_id)).toEqual(['33600000044']);
    expect((await fiches(t)).map((f) => f.phone_e164)).toEqual(['+33600000033', '+33600000044']);
  });

  /** Fait arriver quelque chose entre le choix des conversations et leur écriture : l'espace vit pendant l'import. */
  const pendantLImport = (geste: () => Promise<unknown>) => {
    const places = contacts.placesContacts.bind(contacts);
    return vi.spyOn(contacts, 'placesContacts').mockImplementationOnce(async (...a) => {
      const r = await places(...a);
      await geste();
      return r;
    });
  };

  it('🔴 elle écrit pendant l’import : sa fiche et son fil restent les siens, et un vieux STOP ne la désabonne pas', async () => {
    await store.ranger(carnet('pn-histo', { '33600000022': 'Nom du carnet' }));
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'Stop', ilYA(2))] }], 100));
    pendantLImport(async () => {
      await contacts.upsertFromInbound(t, '33600000022', 'Son nom');
      await inbox.recordInbound(t, { phoneNumberId: 'pn-histo', waId: '33600000022', messageId: 'neuf', type: 'text', body: 'Bonjour', buttonPayload: null, profileName: null, field: 'messages' });
    });
    expect(await store.finaliser('pn-histo')).toMatchObject({ conversations: 1, messages: 1 });
    expect(await fiches(t)).toMatchObject([{ profile_name: 'Son nom', opt_in_status: 'unknown', nee_de: null }]);
    expect(await fil(t, '33600000022')).toMatchObject({ last_direction: 'in', last_preview: 'Bonjour' });
  });

  it('🔴 effacée pendant l’import : elle ne revient pas', async () => {
    await contacts.upsertFromInbound(t, '33600000022', 'Marie');
    const id = (await pool.query<{ id: string }>('select id from contacts where tenant_id = $1', [t])).rows[0]!.id;
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'a', ilYA(2))] }], 100));
    pendantLImport(() => contacts.purgeMany(t, [id]));
    expect(await store.finaliser('pn-histo')).toMatchObject({ conversations: 0, messages: 0 });
    expect([await fiches(t), await repris(t), await fil(t, '33600000022')]).toEqual([[], [], undefined]);
  });

  it('🔴 venue puis effacée pendant l’import : inconnue au moment du choix, elle ne revient pas non plus', async () => {
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'a', ilYA(2))] }], 100));
    pendantLImport(async () => {
      await contacts.upsertFromInbound(t, '33600000022', 'Marie');
      const { rows } = await pool.query<{ id: string }>('select id from contacts where tenant_id = $1', [t]);
      await contacts.purgeMany(t, rows.map((r) => r.id));
    });
    expect(await store.finaliser('pn-histo')).toMatchObject({ conversations: 0, messages: 0 });
    expect([await fiches(t), await repris(t), await fil(t, '33600000022')]).toEqual([[], [], undefined]);
  });

  it('🔴 numéro déconnecté pendant l’import : aucune fiche écrite, et aucun succès annoncé', async () => {
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'a', ilYA(2))] }], 100));
    pendantLImport(() => pool.query(`delete from phone_numbers where id = 'pn-histo'`));
    await expect(store.finaliser('pn-histo')).rejects.toThrow(/a quitté l’espace/);
    expect([await fiches(t), await fil(t, '33600000022')]).toEqual([[], undefined]);
  });

  it('🔴 déconnecté puis reconnecté pendant l’import : la demande neuve attend toujours, son tampon intact', async () => {
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'a', ilYA(2))] }], 100));
    pendantLImport(async () => {
      await pool.query(`delete from phone_numbers where id = 'pn-histo'`);
      await pool.query(`insert into phone_numbers (id, tenant_id, waba_id) values ('pn-histo', $1, 'waba-pn-histo')`, [t]);
      await store.noter(t, 'pn-histo');
      await pool.query(`insert into whatsapp_historique_recus (phone_number_id, champ, valeur) values ('pn-histo', 'history', '{}')`);
    });
    await expect(store.finaliser('pn-histo')).rejects.toThrow(/a quitté l’espace/);
    const { rows } = await pool.query(`select h.etat, (select count(*)::int from whatsapp_historique_recus) as recus from whatsapp_historiques h where phone_number_id = 'pn-histo'`);
    expect(rows).toEqual([{ etat: 'attente', recus: 1 }]);
  });

  it('🔴 le fil se lit en remontant, les messages repris à leur place, par Claude comme par l’API ; la carte HubSpot ne les voit pas', async () => {
    await inbox.recordInbound(t, { phoneNumberId: 'pn-histo', waId: '33600000022', messageId: 'neuf', type: 'text', body: 'Bonjour', buttonPayload: null, profileName: null, field: 'messages' });
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'a', ilYA(3)), msg('m2', ENTREPRISE, 'b', ilYA(2)), msg('m3', ENTREPRISE, 'c', ilYA(2))] }], 100));
    await store.finaliser('pn-histo');
    const { id } = (await fil(t, '33600000022'))!;
    const lire = async (n: number, avant?: { at: string; id: string }) => inbox.getDerniersMessages(id, n, avant, { avecRepris: true });
    const fin = await lire(2);
    expect(fin.map((m) => [m.body, m.repris === true])).toEqual([[expect.stringMatching(/^[bc]$/), true], ['Bonjour', false]]);
    const debut = await lire(5, { at: fin[0]!.curseur!, id: fin[0]!.id });
    expect([...debut, ...fin].map((m) => m.body).sort()).toEqual(['Bonjour', 'a', 'b', 'c']);
    expect(debut[0]!.body).toBe('a');
    expect((await inbox.getDerniersMessages(id, 10)).map((m) => m.body)).toEqual(['Bonjour']);

    const api = new PgConversationsV1(pool);
    const p1 = (await api.messages(t, id, { limite: 2, avant: null }))!;
    const p2 = (await api.messages(t, id, { limite: 2, avant: decoderCurseur(p1.nextCursor!) }))!;
    expect([...p1.data, ...p2.data].map((m) => [m.text, m.imported])).toEqual([
      ['Bonjour', false], [expect.stringMatching(/^[bc]$/), true], [expect.stringMatching(/^[bc]$/), true], ['a', true]]);
    expect(new Set([...p1.data, ...p2.data].map((m) => m.id)).size).toBe(4);
    expect(p2.nextCursor).toBeNull();
    expect(await api.messages(autre, id, { limite: 2, avant: null })).toBeNull();
  });

  it('ce que l’espace peut reprendre, dit avant la question ; où en est l’import, dit après', async () => {
    // Une liaison coupée puis relevée ne rouvre pas un import en cours ou fini : la question ne se repose pas.
    expect(await store.proposition(t)).toBeNull();
    await pool.query(`update whatsapp_historiques set etat = 'refusee' where phone_number_id = 'pn-histo'`);
    expect(await store.proposition(t)).toEqual({ places: 200, jours: 30 });
    await pool.query(`update whatsapp_historiques set etat = 'demandee' where phone_number_id = 'pn-histo'`);
    expect(await store.etatDe(t)).toEqual({ etat: 'en_cours', conversations: 0, horsPlace: 0 });
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'a', ilYA(2))] }], 100));
    await store.finaliser('pn-histo');
    expect(await store.etatDe(t)).toEqual({ etat: 'finie', conversations: 1, horsPlace: 0 });
    for (const [enBase, dit] of [['refusee', 'refusee'], ['echouee', 'echouee'], ['expiree', 'echouee'], ['attente', 'en_cours'], ['ecriture', 'en_cours']]) {
      await pool.query(`update whatsapp_historiques set etat = $1 where phone_number_id = 'pn-histo'`, [enBase]);
      expect((await store.etatDe(t))?.etat).toBe(dit);
    }
    await pool.query(`delete from whatsapp_historiques where phone_number_id = 'pn-histo'`);
    expect(await store.etatDe(t)).toBeNull();
  });

  it('🔴 « Effacer le contenu » compte et emporte aussi les messages repris', async () => {
    await inbox.recordInbound(t, { phoneNumberId: 'pn-histo', waId: '33600000022', messageId: 'neuf', type: 'text', body: 'Bonjour', buttonPayload: null, profileName: null, field: 'messages' });
    await store.ranger(morceau('pn-histo', [{ id: '33600000022', messages: [msg('m1', '33600000022', 'a', ilYA(3)), msg('m2', ENTREPRISE, 'b', ilYA(2))] }]));
    await store.finaliser('pn-histo');
    const { id } = (await fil(t, '33600000022'))!;
    expect(await inbox.effacerMessages(autre, id)).toBeNull();
    expect(await repris(t)).toHaveLength(2);
    expect((await inbox.etatDesMessages(t, id))?.nombre).toBe(3);
    expect(await inbox.effacerMessages(t, id)).toBe(3);
    expect(await repris(t)).toEqual([]);
  });

  describe('les états d’une demande', () => {
    const PN = 'pn-histo';
    const poser = (sets: string) => pool.query(`update whatsapp_historiques set ${sets} where phone_number_id = '${PN}'`);
    const etat = async () => (await pool.query<{ etat: string; code_erreur: string | null }>('select etat, code_erreur from whatsapp_historiques where phone_number_id = $1', [PN])).rows[0];
    beforeEach(async () => { await pool.query(`delete from whatsapp_historiques where phone_number_id = 'pn-histo-2'`); });

    it('🔴 un espace en Free y a droit (Julien, 2026-12-24) ; une demande n’est réclamée qu’une fois', async () => {
      await poser(`etat = 'attente', demandee_le = null`);
      expect((await pool.query<{ o: string }>('select offre_de_l_espace($1) as o', [t])).rows[0]!.o).toBe('base');
      expect(await store.reclamerUneDemande([PN])).toBeNull();
      const [a, b] = await Promise.all([store.reclamerUneDemande([]), store.reclamerUneDemande([])]);
      expect([a, b].filter((x) => x !== null)).toEqual([{ phoneNumberId: PN, tenantId: t, wabaId: `waba-${PN}` }]);
      expect(await etat()).toMatchObject({ etat: 'demandee' });
      await store.relacher(PN);
      expect(await etat()).toMatchObject({ etat: 'attente' });
    });

    it('🔴 23 heures après la connexion, la demande expire, même en Solo', async () => {
      await enSolo();
      await poser(`etat = 'attente', connecte_le = now() - interval '22 hours 50 minutes'`);
      expect(await store.expirer()).toBe(0);
      await poser(`connecte_le = now() - interval '23 hours 10 minutes'`);
      expect(await store.expirer()).toBe(1);
      expect(await store.reclamerUneDemande([])).toBeNull();
    });

    it('l’écriture attend 100 % et dix minutes de calme, ou six heures de silence ; un bail échu se reprend', async () => {
      const attendu = { phoneNumberId: PN, tenantId: t };
      await poser(`progression = 100, dernier_morceau_le = now() - interval '9 minutes'`);
      expect(await store.reclamerUneEcriture()).toBeNull();
      await poser(`dernier_morceau_le = now() - interval '11 minutes'`);
      expect(await store.reclamerUneEcriture()).toEqual(attendu);
      expect(await store.reclamerUneEcriture()).toBeNull();
      await poser(`bail_jusqu_a = now() - interval '1 minute'`);
      expect(await store.reclamerUneEcriture()).toEqual(attendu);
      // 100 % d'une phase qui n'est pas la dernière : deux heures de calme, pas dix minutes.
      await poser(`etat = 'demandee', bail_jusqu_a = null, progression = 99, dernier_morceau_le = now() - interval '110 minutes'`);
      expect(await store.reclamerUneEcriture()).toBeNull();
      await poser(`dernier_morceau_le = now() - interval '130 minutes'`);
      expect(await store.reclamerUneEcriture()).toEqual(attendu);
      await poser(`etat = 'demandee', bail_jusqu_a = null, progression = 60, dernier_morceau_le = now() - interval '5 hours'`);
      expect(await store.reclamerUneEcriture()).toBeNull();
      await poser(`dernier_morceau_le = now() - interval '7 hours'`);
      expect(await store.reclamerUneEcriture()).toEqual(attendu);
    });

    it('🔴 le carnet seul ne lance pas l’écriture : l’historique peut encore arriver', async () => {
      await store.ranger(carnet(PN, { '33600000022': 'Marie' }));
      expect((await pool.query('select dernier_morceau_le from whatsapp_historiques where phone_number_id = $1', [PN])).rows[0].dernier_morceau_le).toBeNull();
    });

    it('🔴 refus du client : refusée, tampon vidé ; rien reçu en 48 heures : échouée', async () => {
      const refus = { phoneNumberId: PN, champ: 'history' as const, valeur: { metadata: { phone_number_id: PN }, history: [{ errors: [{ code: 2593109 }] }] } };
      await store.ranger(refus);
      expect(await store.reclamerUneEcriture()).toBeNull();
      expect(await store.abandonner()).toEqual([{ phoneNumberId: PN, tenantId: t, etat: 'refusee', code: '2593109' }]);
      expect((await pool.query('select 1 from whatsapp_historique_recus')).rowCount).toBe(0);
      await poser(`etat = 'demandee', code_erreur = null, dernier_morceau_le = null, demandee_le = now() - interval '47 hours'`);
      expect(await store.abandonner()).toEqual([]);
      await poser(`demandee_le = now() - interval '49 hours'`);
      expect(await store.abandonner()).toEqual([{ phoneNumberId: PN, tenantId: t, etat: 'echouee', code: null }]);
      expect(await store.abandonner()).toEqual([]);
    });

    it('🔴 une écriture qui échoue depuis trois jours s’arrête, et son tampon part', async () => {
      await store.ranger(carnet(PN, { '33600000022': 'Marie' }));
      await poser(`etat = 'ecriture', bail_jusqu_a = now() - interval '1 minute', demandee_le = now() - interval '73 hours'`);
      expect(await store.abandonner()).toEqual([{ phoneNumberId: PN, tenantId: t, etat: 'echouee', code: null }]);
      expect((await pool.query('select 1 from whatsapp_historique_recus')).rowCount).toBe(0);
    });

    it('🔴 « Renouveler la connexion » ne rouvre pas un import fini ; une demande expirée repart', async () => {
      await poser(`etat = 'finie'`);
      await store.noter(t, PN);
      expect(await etat()).toMatchObject({ etat: 'finie' });
      await poser(`etat = 'expiree', connecte_le = now() - interval '3 days'`);
      await store.noter(t, PN);
      expect(await etat()).toMatchObject({ etat: 'attente' });
      expect(await store.expirer()).toBe(0);
    });

    it.each([
      ['refusee', '2593109'], ['echouee', '131000'], ['attente', null],
    ])('🔴 une reconnexion rouvre une demande « %s » : Meta redonne 24 heures, et rien ne reste de l’ancienne', async (avant, code) => {
      await poser(`etat = '${avant}', code_erreur = ${code === null ? 'null' : `'${code}'`}, connecte_le = now() - interval '22 hours'`);
      await store.noter(t, PN);
      expect(await etat()).toEqual({ etat: 'attente', code_erreur: null });
      await poser(`connecte_le = connecte_le - interval '2 hours'`);
      expect(await store.expirer()).toBe(0);
    });

    it.each(['demandee', 'ecriture'])('🔴 une reconnexion ne redemande pas un import en cours (« %s »), et garde son tampon', async (avant) => {
      await store.ranger(morceau(PN, []));
      await poser(`etat = '${avant}'`);
      await store.noter(t, PN);
      expect(await etat()).toMatchObject({ etat: avant });
      expect((await pool.query('select 1 from whatsapp_historique_recus')).rowCount).toBe(1);
    });

    it('🔴 un autre code d’erreur de Meta ne jette pas ce qui est arrivé : l’écriture se fait', async () => {
      await store.ranger(morceau(PN, [{ id: '33600000022', messages: [msg('m1', '33600000022', 'a', ilYA(1))] }], 100));
      await store.ranger({ phoneNumberId: PN, champ: 'history', valeur: { metadata: { phone_number_id: PN }, history: [{ errors: [{ code: 131000 }] }] } });
      expect(await store.abandonner()).toEqual([]);
      await poser(`dernier_morceau_le = now() - interval '11 minutes'`);
      expect(await store.reclamerUneEcriture()).toEqual({ phoneNumberId: PN, tenantId: t });
      expect(await store.finaliser(PN)).toMatchObject({ conversations: 1, messages: 1 });
    });

    it('🔴 une erreur seule n’est pas un historique reçu : 48 heures plus tard, échouée avec son code', async () => {
      await store.ranger({ phoneNumberId: PN, champ: 'history', valeur: { metadata: { phone_number_id: PN }, history: [{ errors: [{ code: 131000 }] }] } });
      expect(await store.abandonner()).toEqual([]);
      await poser(`demandee_le = now() - interval '49 hours'`);
      expect(await store.reclamerUneEcriture()).toBeNull();
      expect(await store.abandonner()).toEqual([{ phoneNumberId: PN, tenantId: t, etat: 'echouee', code: '131000' }]);
    });

    it('🔴 un import étalé sur trois jours garde ses trois jours d’essais d’écriture', async () => {
      await poser(`etat = 'ecriture', bail_jusqu_a = now() - interval '1 minute', demandee_le = now() - interval '80 hours', dernier_morceau_le = now() - interval '7 hours'`);
      expect(await store.abandonner()).toEqual([]);
      expect(await store.reclamerUneEcriture()).toEqual({ phoneNumberId: PN, tenantId: t });
    });
  });
});
