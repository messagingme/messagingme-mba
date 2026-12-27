import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxHubspotStore, ENTREES_PAR_TOUR } from '../../src/hubspot/inbox';
import { PgATraiterHubspot } from '../../src/inbox/a-traiter-hubspot.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LOT 1 BIS DE L'INBOX HUBSPOT, EN BASE : seules les conversations qui attendent un humain entrent dans l'Inbox
 * (plan `~/mm-hubspot/docs/2026-11-09-inbox-hubspot-lot1bis-humain-plan.md`). Ce qu'un faux store ne peut qu'affirmer :
 *  - 🔴 une conversation que l'agent IA tient n'entre pas, une conversation escaladée vers l'équipe entre ;
 *  - 🔴 le prédicat est celui de la page « Messaging Me » : la même liste, conversation par conversation ;
 *  - rien de ce qui précède le branchement n'entre ; un contact STOP n'entre pas ; un autre espace jamais ;
 *  - la suite du balayage ne lit que les conversations entrées ; une sortie (« Traité ») ferme l'entrée ;
 *  - le contexte : les 24 dernières heures, dans l'ordre ; une seconde entrée ouverte est impossible.
 *
 * Jamais joué en local contre la production (le `DATABASE_URL` local pointe une ancienne production), joué par le job
 * `integration` sur un Postgres jetable.
 */
describe.skipIf(!url)('Inbox HubSpot : seules les conversations qui attendent un humain entrent (Postgres)', () => {
  let pool: Pool;
  let store: PgInboxHubspotStore;
  let t1 = '';
  let t2 = '';
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    store = new PgInboxHubspotStore(pool);
    t1 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-inbox-entrees') returning id`)).rows[0]!.id;
    t2 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-inbox-entrees-autre') returning id`)).rows[0]!.id;
    await store.brancher(t1, '77');
    await store.brancher(t2, '78');
    // Le branchement il y a une heure : ce qui est actif depuis entre, ce qui est plus ancien non.
    await pool.query(`update tenant_settings set hubspot_inbox_branche_le = now() - interval '1 hour' where tenant_id in ($1, $2)`, [t1, t2]);

    const contact = async (t: string, tel: string, stop = false) => (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, profile_name, opt_in_status) values ($1, $2, 'Claire', $3) returning id`,
      [t, tel, stop ? 'opted_out' : 'unknown'],
    )).rows[0]!.id;
    const fil = async (nom: string, t: string, wa: string, o: { owner?: string; sens?: string; escalade?: boolean; ilYa?: string; stop?: boolean } = {}) => {
      const c = await contact(t, `+${wa}`, o.stop);
      ids[nom] = (await pool.query<{ id: string }>(
        `insert into conversations (tenant_id, wa_id, contact_id, last_message_at, last_direction, control_owner, escaladee_le)
         values ($1, $2, $3, now() - $4::interval, $5, $6, case when $7::boolean then now() - $4::interval end) returning id`,
        [t, wa, c, o.ilYa ?? '10 minutes', o.sens ?? 'in', o.owner ?? 'app_human', o.escalade ?? false],
      )).rows[0]!.id;
      return ids[nom]!;
    };
    const msg = (conv: string, sens: 'in' | 'out', ilYa: string, corps = 'x') => pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel)
       values ($1, $2, 'text', $3, now() - $4::interval, 'whatsapp')`,
      [conv, sens, corps, ilYa],
    );

    // Escaladée vers l'équipe : son contexte, dont un message d'hier soir hors des 24 h.
    const escaladee = await fil('escaladee', t1, '33600009201', { escalade: true });
    await msg(escaladee, 'in', '30 hours', 'trop ancien');
    await msg(escaladee, 'in', '20 minutes', 'bonjour');
    await msg(escaladee, 'out', '19 minutes', 'réponse de l’agent IA');
    await msg(escaladee, 'in', '10 minutes', 'je veux un conseiller');
    // Tenue par l'agent IA : n'entre pas, même si le client vient d'écrire.
    const robot = await fil('robot', t1, '33600009202', { owner: 'app_workflow' });
    await msg(robot, 'in', '5 minutes');
    // Attend l'équipe, mais depuis AVANT le branchement : aucun rattrapage.
    await fil('avant', t1, '33600009203', { ilYa: '3 hours' });
    // Le contact a dit STOP.
    await fil('stop', t1, '33600009204', { stop: true });
    // Un autre espace.
    await fil('ailleurs', t2, '33600009205', { escalade: true });
  });

  afterAll(async () => {
    for (const t of [t1, t2]) if (t) await pool.query('delete from tenants where id = $1', [t]).catch(() => {});
    await pool.end().catch(() => {});
  });

  it('🔴 n’entrent que les conversations qui attendent un humain, actives depuis le branchement, de CET espace', async () => {
    expect(await store.aFaireEntrer(t1, ENTREES_PAR_TOUR)).toEqual([ids['escaladee']]);
  });

  it('🔴 le prédicat est celui de la page « Messaging Me » : parmi ce qui suit le branchement, la même liste', async () => {
    const page = await new PgATraiterHubspot(pool).lister(t1, 200);
    // `avant` est dans la page (elle n'a pas de branchement) et pas dans l'Inbox (aucun rattrapage) : c'est la seule
    // différence permise.
    expect(page.lignes.map((l) => l.conversationId).filter((id) => id !== ids['avant']).sort())
      .toEqual(await store.aFaireEntrer(t1, ENTREES_PAR_TOUR));
  });

  it('le contexte : les messages des 24 dernières heures, dans l’ordre', async () => {
    const ctx = await store.contexte(t1, ids['escaladee']!);
    expect(ctx.map((m) => m.body)).toEqual(['bonjour', 'réponse de l’agent IA', 'je veux un conseiller']);
    expect(await store.contexte(t2, ids['escaladee']!)).toEqual([]);
  });

  it('🔴 une seule entrée ouverte par conversation, et jamais pour la conversation d’un autre espace', async () => {
    expect(await store.ouvrirEntree(t1, ids['escaladee']!)).toBe(true);
    expect(await store.ouvrirEntree(t1, ids['escaladee']!)).toBe(false);
    expect(await store.ouvrirEntree(t2, ids['escaladee']!)).toBe(false);
    expect(await store.aFaireEntrer(t1, ENTREES_PAR_TOUR)).toEqual([]);
  });

  it('🔴 la suite du balayage ne lit QUE les conversations entrées', async () => {
    const [e] = (await store.espacesBranches()).filter((x) => x.tenantId === t1);
    await pool.query(`update tenant_settings set hubspot_inbox_curseur_le = now() - interval '1 hour' where tenant_id = $1`, [t1]);
    const [espace] = (await store.espacesBranches()).filter((x) => x.tenantId === t1);
    expect(e).toBeDefined();
    const lus = await store.messagesApres(espace!, await store.borne(), 50);
    expect(new Set(lus.map((m) => m.conversationId))).toEqual(new Set([ids['escaladee']]));
  });

  it('🔴 « Traité » fait sortir : la réponse du conseiller qui le PRÉCÈDE part encore, un message d’après non', async () => {
    // Le conseiller a répondu : plus « à traiter », mais l'équipe tient le fil, l'entrée reste ouverte.
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel)
       values ($1, 'out', 'text', 'réponse du conseiller', now() - interval '2 minutes', 'whatsapp')`, [ids['escaladee']],
    );
    await pool.query(`update conversations set last_direction = 'out' where id = $1`, [ids['escaladee']]);
    expect(await store.fermerSorties(t1)).toBe(0);
    await pool.query(`update conversations set traitee_le = now() where id = $1`, [ids['escaladee']]);
    expect(await store.fermerSorties(t1)).toBe(1);
    // Après la sortie, la conversation écrit encore (un robot l'a reprise) : rien de cela ne doit partir.
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel)
       values ($1, 'in', 'text', 'après la sortie', now() + interval '1 second', 'whatsapp')`, [ids['escaladee']],
    );
    await pool.query(`update tenant_settings set hubspot_inbox_curseur_le = now() - interval '1 hour' where tenant_id = $1`, [t1]);
    const [espace] = (await store.espacesBranches()).filter((x) => x.tenantId === t1);
    const lus = (await store.messagesApres(espace!, '2100-01-01T00:00:00.000000Z', 50)).map((m) => m.body);
    expect(lus).toContain('réponse du conseiller');
    expect(lus).not.toContain('après la sortie');
  });

  it('🔴 un contact qui dit STOP pendant que sa conversation est dans l’Inbox l’en fait sortir', async () => {
    await pool.query(`update conversations set traitee_le = null, last_direction = 'in' where id = $1`, [ids['escaladee']]);
    expect(await store.ouvrirEntree(t1, ids['escaladee']!)).toBe(true);
    expect(await store.fermerSorties(t1)).toBe(0);
    await pool.query(`update contacts set opt_in_status = 'opted_out' where id = (select contact_id from conversations where id = $1)`, [ids['escaladee']]);
    expect(await store.fermerSorties(t1)).toBe(1);
    await pool.query(`update contacts set opt_in_status = 'unknown' where id = (select contact_id from conversations where id = $1)`, [ids['escaladee']]);
  });

  it('🔴 lot 2 : une réponse tapée dans l’Inbox, MARQUÉE, n’est relue ni par la suite ni par le contexte ; un autre espace ne la marque pas', async () => {
    await pool.query(`update conversations set traitee_le = null, last_direction = 'in' where id = $1`, [ids['escaladee']]);
    await store.ouvrirEntree(t1, ids['escaladee']!);
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel, meta_message_id)
       values ($1, 'out', 'text', 'réponse depuis l’Inbox', now() - interval '1 minute', 'whatsapp', 'wamid.itest-inbox-1')`, [ids['escaladee']],
    );
    expect(await store.marquerReponseInbox(t2, 'wamid.itest-inbox-1', '111')).toBe(false);
    expect(await store.marquerReponseInbox(t1, 'wamid.itest-inbox-1', '987654321')).toBe(true);
    await pool.query(`update tenant_settings set hubspot_inbox_curseur_le = now() - interval '1 hour' where tenant_id = $1`, [t1]);
    const [espace] = (await store.espacesBranches()).filter((x) => x.tenantId === t1);
    expect((await store.messagesApres(espace!, '2100-01-01T00:00:00.000000Z', 50)).map((m) => m.body)).not.toContain('réponse depuis l’Inbox');
    expect((await store.contexte(t1, ids['escaladee']!)).map((m) => m.body)).not.toContain('réponse depuis l’Inbox');
    // Rendre l'état aux tests suivants : l'entrée fermée, le message retiré.
    await pool.query(`update inbox_hubspot_entrees set sortie_le = now() where tenant_id = $1 and sortie_le is null`, [t1]);
    await pool.query(`delete from conversation_messages where meta_message_id = 'wamid.itest-inbox-1'`);
  });

  it('🔴 lot 3 : « personne » à l’entrée part (pour le propriétaire HubSpot), l’affecté part une fois, une désaffectation part, un autre espace jamais', async () => {
    await pool.query(`update conversations set traitee_le = null, last_direction = 'in', assigned_to = null where id = $1`, [ids['escaladee']]);
    await store.ouvrirEntree(t1, ids['escaladee']!);
    const entree = (await pool.query<{ id: string }>(
      `select id from inbox_hubspot_entrees where conversation_id = $1 and sortie_le is null`, [ids['escaladee']],
    )).rows[0]!.id;
    // Personne n'a la main, rien n'a été posé : « personne » part, avec le numéro du contact (le connecteur pose le
    // propriétaire de la fiche HubSpot), puis plus rien une fois noté.
    expect(await store.affectationsAPousser(t1, 50)).toEqual([
      { entreeId: entree, conversationId: ids['escaladee'], email: null, contactE164: '+33600009201', dejaPose: false },
    ]);
    await store.noterAffectation(t1, entree, '');
    expect(await store.affectationsAPousser(t1, 50)).toEqual([]);

    const membre = (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, role, password_hash) values ($1, 'Itest-Inbox-Affecte@Example.Test', 'admin', 'x') returning id`, [t1],
    )).rows[0]!.id;
    await pool.query(`update conversations set assigned_to = $2 where id = $1`, [ids['escaladee'], membre]);
    // L'adresse en minuscules ; un autre espace ne voit rien.
    expect(await store.affectationsAPousser(t1, 50)).toEqual([
      { entreeId: entree, conversationId: ids['escaladee'], email: 'itest-inbox-affecte@example.test', contactE164: '+33600009201', dejaPose: false },
    ]);
    expect(await store.affectationsAPousser(t2, 50)).toEqual([]);

    await store.noterAffectation(t2, entree, 'itest-inbox-affecte@example.test');
    expect(await store.affectationsAPousser(t1, 50)).toHaveLength(1);
    await store.noterAffectation(t1, entree, 'itest-inbox-affecte@example.test');
    expect(await store.affectationsAPousser(t1, 50)).toEqual([]);

    // Une tentative sans valeur (fil pas encore connu) garde ce qui a été posé.
    await store.noterAffectation(t1, entree, null);
    expect(await store.affectationsAPousser(t1, 50)).toEqual([]);

    // Désaffectée dans mba : le retrait part, puis plus rien une fois noté.
    await pool.query(`update conversations set assigned_to = null where id = $1`, [ids['escaladee']]);
    expect(await store.affectationsAPousser(t1, 50)).toEqual([
      { entreeId: entree, conversationId: ids['escaladee'], email: null, contactE164: '+33600009201', dejaPose: true },
    ]);

    // Une entrée jamais tentée passe devant une entrée déjà tentée (un fil inconnu rejoué ne garde pas la tête).
    await pool.query(`update conversations set assigned_to = $2 where id = $1`, [ids['avant'], membre]);
    await store.ouvrirEntree(t1, ids['avant']!);
    expect((await store.affectationsAPousser(t1, 1)).map((x) => x.conversationId)).toEqual([ids['avant']]);
    await pool.query(`update inbox_hubspot_entrees set sortie_le = now() where conversation_id = $1 and sortie_le is null`, [ids['avant']]);
    await pool.query(`update conversations set assigned_to = null where id = $1`, [ids['avant']]);

    await store.noterAffectation(t1, entree, '');
    expect(await store.affectationsAPousser(t1, 50)).toEqual([]);

    // Une entrée sortie n'est jamais affectée, ni notée.
    await pool.query(`update conversations set assigned_to = $2 where id = $1`, [ids['escaladee'], membre]);
    await pool.query(`update inbox_hubspot_entrees set sortie_le = now() where id = $1`, [entree]);
    expect(await store.affectationsAPousser(t1, 50)).toEqual([]);
    await store.noterAffectation(t1, entree, 'autre@example.test');
    expect((await pool.query(`select affectation_poussee from inbox_hubspot_entrees where id = $1`, [entree])).rows[0]!.affectation_poussee).toBe('');
    await pool.query(`update conversations set assigned_to = null where id = $1`, [ids['escaladee']]);
    await pool.query(`delete from users where id = $1`, [membre]);
  });

  it('🔴 lot 4 : ne se relisent que les entrées que l’équipe tient, une fois par minute, avec la date de leur dernier message ; un autre espace jamais', async () => {
    await pool.query(`update conversations set traitee_le = null, archived_at = null, last_direction = 'in', control_owner = 'app_human' where id = $1`, [ids['escaladee']]);
    await pool.query(`update inbox_hubspot_entrees set sortie_le = now() where tenant_id = $1 and sortie_le is null`, [t1]);
    await store.ouvrirEntree(t1, ids['escaladee']!);
    // L'entrée datée APRÈS tous les messages de la conversation (les tests plus haut en écrivent jusqu'à maintenant).
    const entree = (await pool.query<{ id: string }>(
      `update inbox_hubspot_entrees set entree_le = '2099-01-01T10:00:00.123456Z' where conversation_id = $1 and sortie_le is null returning id`,
      [ids['escaladee']],
    )).rows[0]!;
    // `depuis` : le plus récent de l'entrée et du dernier message, à la milliseconde.
    expect(await store.fermeturesALire(t1, 50)).toEqual([
      { entreeId: entree.id, conversationId: ids['escaladee'], waId: '33600009201', depuis: '2099-01-01T10:00:00.123Z' },
    ]);
    expect(await store.fermeturesALire(t2, 50)).toEqual([]);
    // Un message plus récent que l'entrée devient la borne.
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel)
       values ($1, 'in', 'text', 'encore', '2099-01-01T10:05:00.987654Z', 'whatsapp')`,
      [ids['escaladee']],
    );
    expect((await store.fermeturesALire(t1, 50))[0]!.depuis).toBe('2099-01-01T10:05:00.987Z');
    // Relue juste avant le geste : un message du client après la borne l'interdit.
    expect(await store.toujoursAFermer(t1, ids['escaladee']!, '2099-01-01T10:05:00.987Z')).toBe(true);
    expect(await store.toujoursAFermer(t1, ids['escaladee']!, '2099-01-01T10:04:00.000Z')).toBe(false);
    expect(await store.toujoursAFermer(t2, ids['escaladee']!, '2099-01-01T10:05:00.987Z')).toBe(false);
    await pool.query(`delete from conversation_messages where conversation_id = $1 and body = 'encore'`, [ids['escaladee']]);
    // 🔴 La réponse du conseiller (sortante), même datée après la fermeture, ne recule pas la borne.
    await pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel)
       values ($1, 'out', 'text', 'réponse HubSpot', '2099-01-01T10:09:00.000Z', 'whatsapp')`,
      [ids['escaladee']],
    );
    expect((await store.fermeturesALire(t1, 50))[0]!.depuis).toBe('2099-01-01T10:00:00.123Z');
    expect(await store.toujoursAFermer(t1, ids['escaladee']!, '2099-01-01T10:00:00.123Z')).toBe(true);
    await pool.query(`delete from conversation_messages where conversation_id = $1 and body = 'réponse HubSpot'`, [ids['escaladee']]);

    // Relue : plus rien pendant une minute ; un autre espace ne note rien.
    await store.noterEtatsLus(t2, [entree.id]);
    expect(await store.fermeturesALire(t1, 50)).toHaveLength(1);
    await store.noterEtatsLus(t1, [entree.id]);
    expect(await store.fermeturesALire(t1, 50)).toEqual([]);
    await pool.query(`update inbox_hubspot_entrees set etat_lu_le = now() - interval '61 seconds' where id = $1`, [entree.id]);
    expect(await store.fermeturesALire(t1, 50)).toHaveLength(1);

    // Rendue à un robot, « Traité » ou archivée : jamais relue, ni rendue au moment du geste.
    for (const pose of [`control_owner = 'app_workflow'`, `traitee_le = now()`, `archived_at = now()`]) {
      await pool.query(`update conversations set ${pose} where id = $1`, [ids['escaladee']]);
      expect(await store.fermeturesALire(t1, 50)).toEqual([]);
      expect(await store.toujoursAFermer(t1, ids['escaladee']!, '2099-01-01T10:00:00.123Z')).toBe(false);
      await pool.query(`update conversations set control_owner = 'app_human', traitee_le = null, archived_at = null where id = $1`, [ids['escaladee']]);
    }
    // Une entrée sortie n'est ni relue ni notée.
    await pool.query(`update inbox_hubspot_entrees set sortie_le = now(), etat_lu_le = null where id = $1`, [entree.id]);
    expect(await store.fermeturesALire(t1, 50)).toEqual([]);
    await store.noterEtatsLus(t1, [entree.id]);
    expect((await pool.query(`select etat_lu_le from inbox_hubspot_entrees where id = $1`, [entree.id])).rows[0]!.etat_lu_le).toBeNull();
  });

  it('rebrancher (une autre boîte) ferme les entrées ouvertes', async () => {
    await pool.query(`update conversations set traitee_le = null, last_direction = 'in' where id = $1`, [ids['escaladee']]);
    expect(await store.ouvrirEntree(t1, ids['escaladee']!)).toBe(true);
    await store.brancher(t1, '79');
    const ouvertes = await pool.query(`select count(*)::int as n from inbox_hubspot_entrees where tenant_id = $1 and sortie_le is null`, [t1]);
    expect(ouvertes.rows[0]!.n).toBe(0);
  });

  it('débrancher ferme les entrées : un rebranchement repart de zéro', async () => {
    expect(await store.ouvrirEntree(t1, ids['escaladee']!)).toBe(true);
    await store.debrancher(t1);
    const ouvertes = await pool.query(`select count(*)::int as n from inbox_hubspot_entrees where tenant_id = $1 and sortie_le is null`, [t1]);
    expect(ouvertes.rows[0]!.n).toBe(0);
  });

  it('🔴 un e-mail du fil (0394) ne fait pas entrer une conversation qui attendait avant le branchement', async () => {
    const t3 = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-inbox-entrees-email') returning id`)).rows[0]!.id;
    try {
      await store.brancher(t3, '81');
      await pool.query(`update tenant_settings set hubspot_inbox_branche_le = now() - interval '1 hour' where tenant_id = $1`, [t3]);
      const contact = (await pool.query<{ id: string }>(`insert into contacts (tenant_id, phone_e164, profile_name) values ($1, '+33600009210', 'Claire') returning id`, [t3])).rows[0]!.id;
      const conv = (await pool.query<{ id: string }>(
        `insert into conversations (tenant_id, wa_id, contact_id, last_message_at, last_direction, control_owner)
         values ($1, '33600009210', $2, now() - interval '3 hours', 'in', 'app_human') returning id`, [t3, contact])).rows[0]!.id;
      await pool.query(
        `insert into conversation_messages (conversation_id, direction, type, body, created_at, channel) values ($1, 'in', 'text', 'x', now() - interval '3 hours', 'whatsapp')`, [conv]);
      expect(await store.aFaireEntrer(t3, ENTREES_PAR_TOUR)).toEqual([]);
      // L'e-mail d'un scénario part : la conversation remonte dans l'Inbox de la console, pas dans celle de HubSpot.
      await pool.query(`update conversations set last_message_at = now(), email_dernier_le = now() where id = $1`, [conv]);
      expect(await store.aFaireEntrer(t3, ENTREES_PAR_TOUR)).toEqual([]);
      // Un vrai message WhatsApp, lui, la fait entrer.
      await pool.query(`insert into conversation_messages (conversation_id, direction, type, body, channel) values ($1, 'in', 'text', 'y', 'whatsapp')`, [conv]);
      await pool.query(`update conversations set last_message_at = now() where id = $1`, [conv]);
      expect(await store.aFaireEntrer(t3, ENTREES_PAR_TOUR)).toEqual([conv]);
    } finally {
      await pool.query('delete from tenants where id = $1', [t3]).catch(() => {});
    }
  });
});
