import '../../src/charger-env';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { getEnrichment, getEtatPassage } from '../../src/analysis/enrichment';
import { creerEcrireAuVisiteur } from '../../src/chat-site/envois';
import { PgContactStore, type RemplacementFait } from '../../src/crm/contact-store.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { PgTrackedLinkStore } from '../../src/links/tracked-links.pg';
import { PgRcsMediaStore } from '../../src/rcs/media-store.pg';

/**
 * UN VISITEUR DU SITE, DE SA NAISSANCE À SON EFFACEMENT, sur une vraie base (lot 1 du chat du site, plan du 2026-12-23). Il se
 * range là où se range un inconnu qui écrit sur WhatsApp, et suit les mêmes règles : il compte dans la limite de contacts, et
 * quand un espace plein fait de la place, le contact créé le premier part, quel que soit son canal (décision de Julien).
 *
 * ⚠️ Ne PAS le lancer en local : le `DATABASE_URL` du `.env` local pointe sur l'ancienne base de production. La CI monte un
 * Postgres jetable (job `integration`), et le banc PGlite le joue sans base.
 */
const url = process.env.DATABASE_URL ?? '';
/** Un identifiant est tiré au hasard : celui-ci contient les chiffres du numéro de quelqu'un d'autre. */
const V = 'site_abcdef0633000001abcdef0123456789';
const W = '33633000001';

const entrant = (waId: string, messageId: string, body = 'bonjour') => ({
  phoneNumberId: 'pn-itest', waId, messageId, type: 'text', body, buttonPayload: null, profileName: null, field: 'messages',
});

describe.skipIf(!url)('un visiteur du site, de sa naissance à son effacement', () => {
  let pool: Pool;
  let inbox: PgInboxStore;
  let contacts: PgContactStore;
  let t = '';
  let voisin = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    inbox = new PgInboxStore(pool);
    contacts = new PgContactStore(pool);
    [t, voisin] = (await pool.query<{ id: string }>(
      `insert into tenants (name, offre_business, business_contacts) values ('itest-visiteur-vie', true, 2), ('itest-visiteur-vie-voisin', true, 2) returning id`,
    )).rows.map((r) => r.id) as [string, string];
  });
  beforeEach(async () => {
    for (const table of ['conversations', 'contacts', 'numeros_effaces']) await pool.query(`delete from ${table} where tenant_id = any($1::uuid[])`, [[t, voisin]]);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t, voisin]]);
    await pool.end();
  });

  const fil = async (waId: string, espace = t): Promise<string> =>
    (await pool.query<{ id: string }>('select id from conversations where tenant_id = $1 and wa_id = $2', [espace, waId])).rows[0]!.id;
  /** Il écrit : son message, puis sa fiche, dans l'ordre de la réception. */
  const ecrit = async (waId: string, id: string, espace = t): Promise<string> => {
    await inbox.recordInbound(espace, entrant(waId, id));
    await contacts.upsertFromInbound(espace, waId, null);
    return (await contacts.findIdByWaId(espace, waId))!;
  };

  it('🔴 il naît une seule fois, sous son identifiant, et n’est jamais confondu avec le numéro que cet identifiant contient', async () => {
    const client = await ecrit(W, 'site:itest-1');
    expect(await contacts.upsertFromInbound(t, V, null)).toBe('created');
    expect(await contacts.upsertFromInbound(t, V, 'Léa')).toBe('updated');
    const visiteur = (await contacts.findIdByWaId(t, V))!;
    expect(visiteur).not.toBe(client);
    expect(await contacts.waIdOfContact(t, visiteur)).toBe(V);
    const fiche = await pool.query('select phone_e164, bsuid, visiteur_id, profile_name, opt_in_status, ne_entrant from contacts where id = $1', [visiteur]);
    expect(fiche.rows).toEqual([{ phone_e164: null, bsuid: null, visiteur_id: V, profile_name: 'Léa', opt_in_status: 'unknown', ne_entrant: true }]);
    // Le même identifiant dans un autre espace n'y est personne.
    expect(await contacts.findIdByWaId(voisin, V)).toBeNull();
    // Un lien tracé vers un visiteur part anonyme, même quand les seuls chiffres de son identifiant sont le numéro d'un contact.
    const liens = new PgTrackedLinkStore(pool);
    expect(await liens.jetonPourE164(t, `site_${'abc'.repeat(7)}${W}`, () => 'jeton-itest')).toBeNull();
    expect(await liens.jetonPourE164(t, `+${W}`, () => 'jeton-itest')).toBe('jeton-itest');
  });

  it('🔴 ses messages sont écrits « site », même quand l’appelant ne dit rien ou se trompe', async () => {
    await inbox.recordInbound(t, entrant(V, 'site:itest-2'));
    await inbox.recordOutboundByWaId(t, V, { body: 'Oui ?', messageId: 'site:itest-3', type: 'text', channel: 'rcs', origine: 'scenario' });
    const { messageId } = await creerEcrireAuVisiteur(inbox)(t, V, { texte: 'Choisissez', boutons: [{ id: 'btn:0', texte: 'Oui' }] }, 'ia');
    const lignes = await pool.query('select direction, channel, origin, body, contenu, meta_message_id from conversation_messages where conversation_id = $1 order by created_at, id', [await fil(V)]);
    expect(lignes.rows.map((l) => [l.direction, l.channel, l.origin])).toEqual([['in', 'site', null], ['out', 'site', 'scenario'], ['out', 'site', 'ia']]);
    expect(lignes.rows[2]).toMatchObject({ body: 'Choisissez', contenu: { texte: 'Choisissez', boutons: [{ id: 'btn:0', texte: 'Oui' }] }, meta_message_id: messageId });
    // Un contact WhatsApp garde le canal que donne l'appelant, et rien de plus que son texte.
    await inbox.recordOutboundByWaId(t, W, { body: 'x', messageId: 'wamid.itest-4', type: 'text', origine: 'scenario' });
    expect((await pool.query('select channel, contenu from conversation_messages where conversation_id = $1', [await fil(W)])).rows).toEqual([{ channel: 'whatsapp', contenu: null }]);
  });

  it('depuis sa fiche, on retrouve SON fil, et ses messages s’y lisent « site »', async () => {
    const id = await ecrit(V, 'site:itest-12');
    const conversation = await fil(V);
    expect(await inbox.filDuContact(t, id)).toEqual({ etat: 'fil', conversationId: conversation, waId: V });
    expect(await inbox.ouvrirConversationDuContact(t, id)).toBe(conversation);
    expect((await inbox.getMessages(conversation)).map((m) => m.channel)).toEqual(['site']);
  });

  it('🔴 rien de lui ne part vers HubSpot, qui range par numéro ; un contact WhatsApp du même espace, si', async () => {
    await ecrit(V, 'site:itest-13');
    await ecrit(W, 'site:itest-14');
    expect(await getEnrichment(pool, await fil(V))).toBeNull();
    expect(await getEtatPassage(pool, t, V)).toBeNull();
    expect(await getEnrichment(pool, await fil(W))).toMatchObject({ contactE164: `+${W}` });
    expect(await getEtatPassage(pool, t, W)).toMatchObject({ contactE164: `+${W}` });
  });

  it('sa conversation n’a pas de fenêtre de 24 heures ; celle d’un contact WhatsApp muet reste fermée, dans la même lecture', async () => {
    await inbox.recordOutboundByWaId(t, V, { body: 'x', messageId: 'site:itest-5', type: 'text', origine: 'scenario' });
    await inbox.recordOutboundByWaId(t, W, { body: 'x', messageId: 'wamid.itest-6', type: 'text', origine: 'scenario' });
    expect(await inbox.getConversationContext(await fil(V), t)).toMatchObject({ waId: V, windowOpen: true });
    expect(await inbox.getConversationContext(await fil(W), t)).toMatchObject({ waId: W, windowOpen: false });
    expect([...(await inbox.getWindowOpenByWaIds(t, [V, W]))]).toEqual([[V, true]]);
  });

  it('🔴 STOP est un mot ordinaire sur le site ; le blocage, lui, fait taire la machine', async () => {
    const id = await ecrit(V, 'site:itest-7');
    await pool.query(`update contacts set opt_in_status = 'opted_out' where id = $1`, [id]);
    expect(await contacts.machineSeTaitParWaId(t, V)).toBe(false);
    await pool.query('update contacts set blocked_at = now() where id = $1', [id]);
    expect(await contacts.machineSeTaitParWaId(t, V)).toBe(true);
  });

  it('🔴 son consentement écrit par un scénario ne s’annonce à aucun système tiers ; celui d’un contact WhatsApp, si', async () => {
    const annonces: string[] = [];
    const annonceur = new PgContactStore(pool, async (_t, w) => { annonces.push(`refus ${w}`); }, undefined, async (_t, w) => { annonces.push(`levée ${w}`); });
    for (const waId of [V, W]) {
      const id = await ecrit(waId, `site:itest-annonce-${waId}`);
      for (const statut of ['opted_out', 'opted_in'] as const) expect(await annonceur.setOptInByWaId(t, waId, statut, 'scenario', 'scenario')).toBe(id);
    }
    expect(annonces).toEqual([`refus ${W}`, `levée ${W}`]);
  });

  it('la loupe de l’Inbox le trouve par son identifiant, et une recherche de numéro ne le ramène pas', async () => {
    await ecrit(V, 'site:itest-8');
    await ecrit(W, 'site:itest-9');
    const trouves = async (recherche: string): Promise<string[]> => (await inbox.listConversations(t, { recherche })).map((c) => c.waId);
    expect(await trouves(V)).toEqual([V]);
    expect(await trouves('633000001')).toEqual([W]);
  });

  describe('🔴 la limite de contacts : les règles de WhatsApp, quel que soit le canal d’entrée', () => {
    const traces: RemplacementFait[] = [];
    let plein: PgContactStore;
    beforeEach(async () => {
      traces.length = 0;
      plein = new PgContactStore(pool, undefined, async () => ({ max: 2, offre: 'business' }), undefined, async (r) => { traces.push(r); });
      await option(true);
    });
    const option = (cochee: boolean) => pool.query(
      `insert into tenant_settings (tenant_id, contacts_remplacer_anciens) values ($1, $2)
       on conflict (tenant_id) do update set contacts_remplacer_anciens = excluded.contacts_remplacer_anciens`, [t, cochee]);
    /** Ces adresses écrivent dans cet ordre, la première il y a le plus longtemps. */
    const remplir = async (...waIds: string[]): Promise<string[]> => {
      const ids: string[] = [];
      for (const [i, w] of waIds.entries()) {
        ids.push(await ecrit(w, `site:itest-plein-${w}`));
        await pool.query('update contacts set created_at = now() - make_interval(mins => $2) where id = $1', [ids[i], 100 - i]);
      }
      return ids;
    };
    const restants = async (): Promise<string[]> => (await pool.query<{ wa_id: string }>('select wa_id from conversations where tenant_id = $1 order by wa_id', [t])).rows.map((r) => r.wa_id);

    it('le visiteur entré le premier part pour un contact WhatsApp, et le contact WhatsApp entré le premier part pour un visiteur', async () => {
      const [visiteur] = await remplir(V, W);
      expect(await plein.inconnusRefuses(t, ['33633000002'])).toBeNull();
      expect(traces.map((r) => r.contactIds)).toEqual([[visiteur]]);
      expect(await restants()).toEqual([W]);

      const [client] = await remplir(W, '33633000003');
      const nouveau = `site_${'c'.repeat(32)}`;
      expect(await plein.inconnusRefuses(t, [nouveau])).toBeNull();
      expect(traces.at(-1)!.contactIds).toEqual([client]);
      expect(await restants()).toEqual(['33633000003']);
    });

    it('sans l’option, un espace plein refuse le visiteur inconnu, jamais celui qu’il connaît déjà', async () => {
      await option(false);
      await remplir(V, W);
      const nouveau = `site_${'c'.repeat(32)}`;
      expect(await plein.inconnusRefuses(t, [V, nouveau])).toEqual({ waIds: new Set([nouveau]), limite: 2 });
      expect(await restants()).toEqual([W, V].sort());
    });

    it('un visiteur muet depuis X jours part comme un contact inactif, celui qui a écrit hier reste', async () => {
      const parti = `site_${'d'.repeat(32)}`;
      const ids = await remplir(parti, V);
      await pool.query(`update contacts set created_at = now() - interval '30 days', derniere_activite_le = null where id = any($1::uuid[])`, [ids]);
      await pool.query(`update conversations set last_message_at = now() - case when wa_id = $2 then interval '20 days' else interval '1 day' end where tenant_id = $1`, [t, parti]);
      await pool.query('update tenant_settings set contacts_inactifs_jours = 10 where tenant_id = $1', [t]);
      expect((await contacts.purgerInactifs(t, 200, 90)).ids).toEqual([ids[0]]);
    });
  });

  it.each([
    ['', 1],
    [', même quand la conservation a déjà emporté sa conversation', 0],
  ])('🔴 effacé, il ne laisse son identifiant dans aucune table, et son homonyme de l’espace voisin reste%s', async (_cas, conversations) => {
    const id = await ecrit(V, 'site:itest-10');
    await ecrit(V, 'site:itest-11', voisin);
    const scenario = (await pool.query<{ id: string }>(`insert into workflows (tenant_id, name) values ($1, 'itest-visiteur') returning id`, [t])).rows[0]!.id;
    await pool.query(`insert into workflow_runs (workflow_id, tenant_id, wa_id, status, channel) values ($1, $2, $3, 'waiting', 'site')`, [scenario, t, V]);
    await pool.query(`insert into workflow_node_events (tenant_id, workflow_id, node_id, wa_id, kind) values ($1, $2, 'n1', $3, 'sent')`, [t, scenario, V]);
    /** Où l'identifiant est écrit, dans CHAQUE table de la base, ligne entière : une table ajoutée demain est lue aussi. */
    const ou = async (): Promise<string[]> => {
      const tables = await pool.query<{ nom: string }>(`select relname as nom from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`);
      const requete = tables.rows.map(({ nom }) => `select '${nom}' as ou, count(*)::int as n from "${nom}" x where position($1 in x::text) > 0`).join(' union all ');
      return (await pool.query<{ ou: string; n: number }>(requete, [V])).rows.filter((r) => r.n > 0).map((r) => `${r.ou} ${r.n}`).sort();
    };
    if (conversations === 0) await pool.query('delete from conversations where tenant_id = $1', [t]);
    expect(await ou()).toEqual(['contacts 2', `conversations ${1 + conversations}`, 'workflow_node_events 1', 'workflow_runs 1']);
    await contacts.purgeMany(t, [id]);
    expect(await ou()).toEqual(['contacts 1', 'conversations 1']);
  });

  it('« Effacer le contenu » retire ses messages, et ce qu’ils affichaient', async () => {
    await creerEcrireAuVisiteur(inbox)(t, V, { texte: 'x', boutons: [{ id: 'btn:0', texte: 'Oui' }] }, 'scenario');
    const conversation = await fil(V);
    expect(await inbox.effacerMessages(t, conversation)).toBe(1);
    expect((await pool.query('select 1 from conversation_messages where conversation_id = $1', [conversation])).rows).toEqual([]);
  });

  it('un fichier de la médiathèque se lit chez soi avec son nom ; d’un autre espace, seule une image, sans son nom', async () => {
    const code = (n: string) => `itestvisiteur${n.padEnd(13, 'x')}`;
    for (const [c, mime] of [[code('pdf'), 'application/pdf'], [code('img'), 'image/png']] as const) {
      await pool.query(`insert into rcs_media (code, tenant_id, bytes, mime, taille, nom) values ($1, $2, $3, $4, 1, 'Mon fichier')`, [c, t, Buffer.from('x'), mime]);
    }
    const magasin = new PgRcsMediaStore(pool, null);
    expect(await magasin.ficheServie(t, code('pdf'))).toEqual({ mime: 'application/pdf', nom: 'Mon fichier' });
    expect(await magasin.ficheServie(voisin, code('pdf'))).toBeNull();
    expect(await magasin.ficheServie(voisin, code('img'))).toEqual({ mime: 'image/png', nom: null });
  });
});
