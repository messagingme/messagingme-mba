import '../../src/charger-env';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore, SUIVENT_LA_FICHE } from '../../src/crm/contact-store.pg';
import { PgInboxStore, SUIVENT_LE_FIL } from '../../src/inbox/store.pg';
import { creerEcrireAuVisiteur } from '../../src/chat-site/envois';
import { PgSuites, HORS_DE_LA_REUNION, SUIVENT_L_ADRESSE } from '../../src/chat-site/suite.pg';
import { PgWorkflowRunStore } from '../../src/workflow/run-store.pg';

/**
 * CONTINUER SUR WHATSAPP (`src/chat-site/suite.pg.ts`), sur une vraie base : le code d'un visiteur, puis la réunion de sa fiche
 * et de sa conversation avec celles de son numéro.
 *
 * ⚠️ Ne PAS le lancer en local (ancienne base de production dans le `.env`) : la CI, ou le banc PGlite.
 */
const url = process.env.DATABASE_URL ?? '';
const V = `site_${'a1'.repeat(16)}`;
const AUTRE = `site_${'b2'.repeat(16)}`;
/** Le numéro d'où le visiteur envoie le message, tel que Meta l'écrit. */
const W = '33612345678';

const recu = (waId: string, messageId: string, body: string) => ({
  phoneNumberId: '', waId, messageId, type: 'text', body, buttonPayload: null, profileName: null, field: 'messages',
});

describe.skipIf(!url)('continuer sur WhatsApp', () => {
  let pool: Pool;
  let inbox: PgInboxStore;
  let contacts: PgContactStore;
  let runs: PgWorkflowRunStore;
  let suites: PgSuites;
  let t = '';
  let voisin = '';
  /** Ce que le dépôt annonce au système du client : un désabonnement, après le `commit`. */
  const annonces: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    inbox = new PgInboxStore(pool);
    contacts = new PgContactStore(pool, async (_espace, waIds) => { annonces.push(...waIds); });
    runs = new PgWorkflowRunStore(pool);
    suites = new PgSuites(pool, { contacts, inbox, runs });
    [t, voisin] = (await pool.query<{ id: string }>(
      `insert into tenants (name) values ('itest-suites'), ('itest-suites-voisin') returning id`,
    )).rows.map((r) => r.id) as [string, string];
  });
  beforeEach(async () => {
    annonces.length = 0;
    for (const table of ['workflow_runs', 'conversations', 'contacts', 'refus_effaces']) await pool.query(`delete from ${table} where tenant_id = any($1::uuid[])`, [[t, voisin]]);
  });
  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [[t, voisin]]);
    await pool.end();
  });

  /** Un visiteur qui a écrit : sa fiche, puis sa conversation, dans l'ordre où la réception les écrit. */
  const visiteur = async (v = V, espace = t, texte = 'bonjour'): Promise<void> => {
    await contacts.upsertFromInbound(espace, v, null);
    await inbox.recordInbound(espace, recu(v, `site:${espace}:${v}:${texte}`, texte), 'site');
  };

  describe('le code d’un visiteur', () => {
    it('le même tant qu’il lui reste douze heures, un neuf ensuite, un par visiteur', async () => {
      await visiteur();
      await visiteur(AUTRE);
      const code = await suites.codeDe(t, V);
      expect(code).toMatch(/^[0-9a-hjkmnp-tv-z]{8}$/);
      expect(await suites.codeDe(t, V)).toBe(code);
      expect(await suites.codeDe(t, AUTRE)).not.toBe(code);

      await pool.query(`update chat_site_suites set expire_le = now() + interval '11 hours' where tenant_id = $1 and visiteur_id = $2`, [t, V]);
      const neuf = await suites.codeDe(t, V);
      expect(neuf).not.toBe(code);
      const { rows } = await pool.query<{ heures: number }>(
        `select round(extract(epoch from expire_le - now()) / 3600)::int as heures from chat_site_suites where tenant_id = $1 and visiteur_id = $2`, [t, V]);
      expect(rows).toEqual([{ heures: 24 }]);
    });

    it('🔴 aucun code à qui n’a rien écrit, ni dans un autre espace que le sien', async () => {
      expect(await suites.codeDe(t, V)).toBeNull();
      await visiteur();
      expect(await suites.codeDe(voisin, V)).toBeNull();
    });

    it('une conversation du site n’est pas suivie ailleurs tant que son code n’a pas servi', async () => {
      await visiteur();
      await suites.codeDe(t, V);
      expect(await suites.suivie(t, V)).toBeNull();
      expect(await suites.suivie(t, AUTRE)).toBeNull();
    });

    it('la conversation effacée emporte le code', async () => {
      await visiteur();
      await suites.codeDe(t, V);
      await pool.query('delete from conversations where tenant_id = $1 and wa_id = $2', [t, V]);
      expect((await pool.query('select 1 from chat_site_suites where tenant_id = $1', [t])).rows).toEqual([]);
    });
  });

  describe('la réunion avec le numéro', () => {
    let scenario = '';
    let agent = '';
    beforeAll(async () => {
      scenario = await id(`insert into workflows (tenant_id, name) values ($1, 'itest-suites') returning id`, [t]);
      agent = await id(`insert into agents (tenant_id, label, mention_ia, modele) values ($1, 'itest-suites', 'Je suis une IA.', 'm') returning id`, [t]);
    });

    const lignes = async (sql: string, params: unknown[]): Promise<Record<string, unknown>[]> => (await pool.query(sql, params)).rows;
    const id = async (sql: string, params: unknown[]): Promise<string> => (await pool.query<{ id: string }>(sql, params)).rows[0]!.id;
    const relier = async (messageId = 'wamid.suite', waId = W, v = V): Promise<Awaited<ReturnType<PgSuites['relier']>>> =>
      suites.relier(t, (await codeEcrit(v))!, { waId, messageId });
    /** Le code en base, tel que le visiteur l'a dans son message ; le premier appel le fait naître. */
    const codeEcrit = async (v = V): Promise<string | null> => (await suites.codeDe(t, v))
      ?? (await pool.query<{ code: string }>('select code from chat_site_suites where tenant_id = $1 and visiteur_id = $2', [t, v])).rows[0]?.code ?? null;
    const fiches = () => lignes(`select id, phone_e164, bsuid, visiteur_id, tags, fields, opt_in_status from contacts where tenant_id = $1 order by created_at`, [t]);
    const fils = () => lignes(`select id, wa_id, contact_id, control_owner from conversations where tenant_id = $1 order by created_at`, [t]);
    const messages = () => lignes(
      `select m.body, m.channel, c.wa_id from conversation_messages m join conversations c on c.id = m.conversation_id where c.tenant_id = $1 order by m.created_at`, [t]);
    /** Un client déjà connu sur WhatsApp : sa fiche et sa conversation. */
    const client = async (waId = W, texte = 'où est ma commande ?'): Promise<string> => {
      await contacts.upsertFromInbound(t, waId, 'Camille');
      await inbox.recordInbound(t, recu(waId, `wamid.${texte}`, texte));
      return id('select id from contacts where tenant_id = $1 and coalesce(substr(phone_e164, 2), bsuid) = $2', [t, waId]);
    };
    const regler = (table: 'contacts' | 'conversations', adresse: string, sur: string): Promise<unknown> => pool.query(
      `update ${table} set ${sur} where tenant_id = $1 and ${table === 'contacts' ? `coalesce(visiteur_id, substr(phone_e164, 2))` : 'wa_id'} = $2`, [t, adresse]);
    const parcours = async (waId: string, sur: { statut?: string; evenement?: string; agent?: boolean } = {}): Promise<string> => {
      const run = await id(
        `insert into workflow_runs (workflow_id, tenant_id, wa_id, current_node, status, channel, evenement, avance_token, contact_id)
         values ($1, $2, $3, 'question', $4, $5, $6::jsonb, gen_random_uuid(),
                 (select id from contacts where tenant_id = $2 and coalesce(visiteur_id, substr(phone_e164, 2)) = $3)) returning id`,
        [scenario, t, waId, sur.statut ?? 'waiting', waId === V ? 'site' : 'whatsapp', sur.evenement ?? null]);
      if (sur.agent) await pool.query(`insert into agent_sessions (tenant_id, run_id, agent_id, node_id, wa_id) values ($1, $2, $3, 'question', $4)`, [t, run, agent, waId]);
      return run;
    };
    const run = async (runId: string) => (await lignes(
      `select r.wa_id, r.status, r.channel, r.avance_token, s.wa_id as session, s.status as etat from workflow_runs r left join agent_sessions s on s.run_id = r.id where r.id = $1`, [runId]))[0];

    it('numéro inconnu : la fiche et la conversation du visiteur le reçoivent, et rien d’autre ne change', async () => {
      await visiteur();
      await regler('contacts', V, `tags = '{devis}', fields = '{"ville":"Lyon"}'`);
      await regler('conversations', V, `visiteur_vu_le = now(), visiteur_page = 'https://boutique.fr/'`);
      const [fiche] = await fiches();
      const [fil] = await fils();

      expect(await relier()).toEqual({ visiteurId: V, runId: null, equipe: false });
      expect(await fiches()).toEqual([{ ...fiche, phone_e164: `+${W}`, visiteur_id: null }]);
      expect(await fils()).toEqual([{ ...fil, wa_id: W }]);
      expect(await lignes('select visiteur_vu_le, visiteur_page from conversations where tenant_id = $1', [t])).toEqual([{ visiteur_vu_le: null, visiteur_page: null }]);
      expect(await messages()).toEqual([{ body: 'bonjour', channel: 'site', wa_id: W }]);
      expect(await suites.suivie(t, V)).toBe(W);
    });

    it('un client qui cache son numéro est relié par l’identifiant que WhatsApp donne à la place', async () => {
      await visiteur();
      await relier('wamid.suite', 'FR.13491208655302741918');
      expect(await fiches()).toEqual([expect.objectContaining({ phone_e164: null, bsuid: 'FR.13491208655302741918', visiteur_id: null })]);
      expect(await suites.suivie(t, V)).toBe('FR.13491208655302741918');
    });

    it('🔴 numéro déjà client : sa fiche gagne, reçoit ce qui lui manque, et celle du visiteur disparaît', async () => {
      const camille = await client();
      await regler('contacts', W, `tags = '{vip,devis}', fields = '{"ville":"Paris","taille":"","code":"A1"}'`);
      await visiteur();
      await regler('contacts', V, `tags = '{devis,lin}', fields = '{"ville":"Lyon","taille":"M","tissu":"lin"}', external_id = 'erp-7', jeton_public = 'jeton-du-site'`);

      await relier();
      const [fiche, ...autres] = await fiches();
      expect(autres).toEqual([]);
      expect(fiche).toEqual({
        id: camille, phone_e164: `+${W}`, bsuid: null, visiteur_id: null, opt_in_status: 'unknown',
        tags: ['devis', 'lin', 'vip'], fields: { ville: 'Paris', taille: 'M', code: 'A1', tissu: 'lin' },
      });
      expect(await lignes('select profile_name, external_id, jeton_public from contacts where tenant_id = $1', [t]))
        .toEqual([{ profile_name: 'Camille', external_id: 'erp-7', jeton_public: 'jeton-du-site' }]);
    });

    it('🔴 deux conversations n’en font qu’une, celle de WhatsApp, chaque message à sa date', async () => {
      await client(W, 'un ancien message');
      const [whatsapp] = await fils();
      await visiteur(V, t, 'un message du site');
      const analyse = await id('select id from conversations where tenant_id = $1 and wa_id = $2', [t, V]);
      await pool.query(`insert into conversation_evenements (tenant_id, conversation_id, type, cause) values ($1, $2, 'escaladee', 'automatique : itest')`, [t, analyse]);

      await relier();
      expect(await fils()).toEqual([whatsapp]);
      expect(await messages()).toEqual([
        { body: 'un ancien message', channel: 'whatsapp', wa_id: W }, { body: 'un message du site', channel: 'site', wa_id: W },
      ]);
      expect(await lignes('select conversation_id, cause from conversation_evenements where tenant_id = $1', [t])).toEqual([{ conversation_id: whatsapp!.id, cause: 'automatique : itest' }]);
      expect(await suites.suivie(t, V)).toBe(W);
    });

    it('une fiche connue sans conversation WhatsApp : celle du visiteur la prend', async () => {
      await contacts.upsertFromInbound(t, W, null);
      const [connue] = await fiches();
      await visiteur();
      const [fil] = await fils();
      await relier();
      expect(await fils()).toEqual([{ ...fil, wa_id: W, contact_id: connue!.id }]);
      expect(await fiches()).toHaveLength(1);
    });

    it('🔴 ce qui désignait le visiteur le suit ; ce que le client avait déjà l’emporte', async () => {
      const camille = await client();
      await visiteur();
      const [, anonyme] = await fiches();
      const automation = await id(`insert into automations (tenant_id, name, trigger_kind, workflow_id) values ($1, 'itest', 'tag_added', $2) returning id`, [t, scenario]);
      const [commun, neuf] = (await lignes(
        `insert into widgets (tenant_id, code, nom, phrase) select $1, gen_random_uuid()::text, 'itest', 'itest suites ' || n from generate_series(1, 2) n returning id`, [t])).map((l) => l.id);
      await pool.query(`insert into automation_fires (automation_id, wa_id, fired_at) values ($1, $2, '2026-01-01'), ($1, $3, '2026-02-01')`, [automation, W, V]);
      await pool.query(`insert into widget_tirs (widget_id, tenant_id, wa_id) values ($1, $3, $4), ($1, $3, $5), ($2, $3, $5)`, [commun, neuf, t, W, V]);
      await pool.query(
        `insert into pieces_question (tenant_id, contact_id, cle_champ, meta_message_id, mention) values ($1, $2, 'devis', 'm1', 'de Camille'), ($1, $3, 'devis', 'm2', 'du site'), ($1, $3, 'plan', 'm3', 'du site')`,
        [t, camille, anonyme!.id]);
      await pool.query(`insert into workflow_node_events (tenant_id, workflow_id, node_id, wa_id, kind) values ($1, $2, 'n1', $3, 'sent')`, [t, scenario, V]);
      // Une action d'agent se fait une fois par jour et par personne : elle désigne la conversation ET l'adresse.
      const outil = await id(
        `insert into agent_tools (tenant_id, agent_id, origin, name, title, description, ne_pas_utiliser, risk) values ($1, $2, 'mba', 'itest_suites', 'i', 'i', '', 'write') returning id`, [t, agent]);
      await pool.query(
        `insert into agent_actions (tenant_id, tool_id, agent_id, conversation_id, wa_id, jour) select $1, $2, $3, c.id, c.wa_id, j::date from conversations c
           cross join (values ('2026-12-24'), ('2026-12-25')) jours(j) where c.tenant_id = $1 and (c.wa_id = $4 or j = '2026-12-25')`, [t, outil, agent, V]);

      await relier();
      expect(await lignes(`select a.wa_id, a.jour::text, c.wa_id as fil from agent_actions a join conversations c on c.id = a.conversation_id where a.tenant_id = $1 order by a.jour`, [t]))
        .toEqual([{ wa_id: W, jour: '2026-12-24', fil: W }, { wa_id: W, jour: '2026-12-25', fil: W }]);
      expect(await lignes(`select wa_id, fired_at::date::text as le from automation_fires where automation_id = $1`, [automation])).toEqual([{ wa_id: W, le: '2026-01-01' }]);
      expect(await lignes(`select widget_id, wa_id from widget_tirs where tenant_id = $1 order by widget_id = $2 desc`, [t, commun])).toEqual([{ widget_id: commun, wa_id: W }, { widget_id: neuf, wa_id: W }]);
      expect(await lignes(`select contact_id, cle_champ, mention from pieces_question where tenant_id = $1 order by cle_champ`, [t]))
        .toEqual([{ contact_id: camille, cle_champ: 'devis', mention: 'de Camille' }, { contact_id: camille, cle_champ: 'plan', mention: 'du site' }]);
      expect(await lignes(`select wa_id from workflow_node_events where tenant_id = $1`, [t])).toEqual([{ wa_id: W }]);
    });

    for (const connu of [false, true]) {
      it(`🔴 la même personne, cliente d’un autre espace et visiteuse de son site : rien n’y bouge (numéro ${connu ? 'déjà client' : 'inconnu'} ici)`, async () => {
        const [ailleurs, widget] = [
          await id(`insert into workflows (tenant_id, name) values ($1, 'itest-suites-voisin') returning id`, [voisin]),
          await id(`insert into widgets (tenant_id, code, nom, phrase) values ($1, gen_random_uuid()::text, 'itest', gen_random_uuid()::text) returning id`, [voisin]),
        ];
        const automation = await id(`insert into automations (tenant_id, name, trigger_kind, workflow_id) values ($1, 'itest', 'tag_added', $2) returning id`, [voisin, ailleurs]);
        await contacts.upsertFromInbound(voisin, W, 'Camille');
        await inbox.recordInbound(voisin, recu(W, `wamid.voisin.${connu}`, 'chez le voisin'));
        await visiteur(V, voisin);
        await visiteur(AUTRE, voisin);
        await suites.codeDe(voisin, V);
        await suites.codeDe(voisin, AUTRE);
        for (const adresse of [W, V]) {
          await pool.query(
            `insert into workflow_runs (workflow_id, tenant_id, wa_id, current_node, status, channel, contact_id, created_at)
             select $1, $2, $3, 'question', 'waiting', 'whatsapp', id, now() + interval '1 hour' from contacts where tenant_id = $2 and coalesce(visiteur_id, substr(phone_e164, 2)) = $3`, [ailleurs, voisin, adresse]);
          await pool.query('insert into widget_tirs (widget_id, tenant_id, wa_id) values ($1, $2, $3)', [widget, voisin, adresse]);
          await pool.query('insert into automation_fires (automation_id, wa_id) values ($1, $2)', [automation, adresse]);
        }

        if (connu) await client();
        await visiteur();
        // Un code n'est unique que dans son espace : le voisin a le même, pour un autre visiteur.
        await codeEcrit();
        await pool.query('update chat_site_suites set code = (select code from chat_site_suites where tenant_id = $2 and visiteur_id = $3) where tenant_id = $1', [t, voisin, AUTRE]);
        const site = await parcours(V);
        const chezLui = async () => [
          ...await Promise.all(['contacts', 'conversations', 'workflow_runs', 'chat_site_suites', 'widget_tirs'].map((table) => lignes(`select * from ${table} x where tenant_id = $1 order by x::text`, [voisin]))),
          await lignes('select wa_id from automation_fires where automation_id = $1 order by 1', [automation]),
          await lignes('select c.wa_id, m.body from conversation_messages m join conversations c on c.id = m.conversation_id where c.tenant_id = $1 order by 1, 2', [voisin]),
        ];
        const avant = await chezLui();
        expect(await relier()).toEqual({ visiteurId: V, runId: site, equipe: false });
        expect(await chezLui()).toEqual(avant);
        expect(await fiches()).toEqual([expect.objectContaining({ phone_e164: `+${W}`, visiteur_id: null })]);
        expect((await messages()).map((m) => [m.body, m.wa_id])).toEqual([...(connu ? [['où est ma commande ?', W]] : []), ['bonjour', W]]);
      });
    }

    describe('le consentement', () => {
      const consentement = async () => (await lignes(`select opt_in_status, opt_in_source, opt_out_at::date::text as stop, blocked_at is not null as bloque from contacts where tenant_id = $1`, [t]))[0];
      const STOP = `opt_in_status = 'opted_out', opt_in_source = 'fiche', opt_out_at = '2026-03-01'`;

      it('🔴 un STOP du visiteur vaut pour son numéro, à sa date, et s’annonce : personne ne l’avait appris', async () => {
        await client();
        await visiteur();
        await regler('contacts', V, STOP);
        await relier();
        expect(await consentement()).toEqual({ opt_in_status: 'opted_out', opt_in_source: 'fiche', stop: '2026-03-01', bloque: false });
        expect(annonces).toEqual([W]);
      });

      it('🔴 le même STOP, sur un numéro inconnu, s’annonce aussi', async () => {
        await visiteur();
        await regler('contacts', V, STOP);
        await relier();
        expect(await consentement()).toEqual({ opt_in_status: 'opted_out', opt_in_source: 'fiche', stop: '2026-03-01', bloque: false });
        expect(annonces).toEqual([W]);
      });

      it('🔴 un accord donné sur le site ne lève pas le STOP du client, et rien ne s’annonce', async () => {
        await client();
        await regler('contacts', W, STOP);
        await visiteur();
        await regler('contacts', V, `opt_in_status = 'opted_in', opt_in_source = 'formulaire'`);
        await relier();
        expect(await consentement()).toEqual({ opt_in_status: 'opted_out', opt_in_source: 'fiche', stop: '2026-03-01', bloque: false });
        expect(annonces).toEqual([]);
      });

      it('écrire sur WhatsApp ne donne aucun accord ; celui donné sur le site suit la personne', async () => {
        await client();
        await visiteur();
        await relier();
        expect(await consentement()).toMatchObject({ opt_in_status: 'unknown' });

        await visiteur(AUTRE);
        await pool.query(`update contacts set opt_in_status = 'opted_in', opt_in_source = 'formulaire' where tenant_id = $1 and visiteur_id = $2`, [t, AUTRE]);
        await relier('wamid.deux', W, AUTRE);
        expect(await consentement()).toMatchObject({ opt_in_status: 'opted_in', opt_in_source: 'formulaire' });
        expect(annonces).toEqual([]);
      });

      it('🔴 une personne effacée en STOP le retrouve avec son numéro, à sa date, sans nouvelle annonce', async () => {
        const camille = await client();
        await regler('contacts', W, STOP);
        await contacts.purgeMany(t, [camille]);
        await visiteur();
        await relier();
        expect(await lignes(`select opt_in_status, opt_in_source, opt_out_at::date::text as stop from contacts where tenant_id = $1 and phone_e164 = $2`, [t, `+${W}`]))
          .toEqual([{ opt_in_status: 'opted_out', opt_in_source: 'liste_de_refus', stop: '2026-03-01' }]);
        expect(await lignes('select 1 from refus_effaces where tenant_id = $1', [t])).toEqual([]);
        expect(annonces).toEqual([]);
      });

      it('un blocage d’un côté ou de l’autre tient', async () => {
        await client();
        await visiteur();
        await regler('contacts', V, 'blocked_at = now()');
        await relier();
        expect(await consentement()).toMatchObject({ bloque: true });
      });
    });

    describe('qui tient la conversation', () => {
      const etat = async () => (await lignes(
        `select control_owner, escaladee_le is not null as escaladee, urgente_le is not null as urgente, signalee_le is not null as signalee, assigned_to, assigned_group from conversations where tenant_id = $1`, [t]))[0];
      let lea = '';
      let marc = '';
      beforeAll(async () => {
        [lea, marc] = await Promise.all(['lea', 'marc'].map((nom) => id(`insert into users (tenant_id, email, role, password_hash) values ($1, $2, 'agent', 'x') returning id`, [t, `itest-suites-${nom}@x.fr`]))) as [string, string];
      });

      it('🔴 l’équipe suivait le visiteur : elle garde la conversation, avec tout ce qu’elle y avait posé', async () => {
        await client();
        await visiteur();
        await regler('conversations', V, `control_owner = 'app_human', control_changed_at = now(), escaladee_le = now(), urgente_le = now(), urgente_par = '${lea}', signalee_le = now(), assigned_to = '${lea}', assigned_at = now()`);
        expect(await relier()).toEqual({ visiteurId: V, runId: null, equipe: true });
        expect(await etat()).toEqual({ control_owner: 'app_human', escaladee: true, urgente: true, signalee: true, assigned_to: lea, assigned_group: null });
      });

      it('🔴 l’agent de Meta la perd alors, et la frise le dit', async () => {
        await client();
        await regler('conversations', W, `control_owner = 'mba'`);
        await visiteur();
        await regler('conversations', V, `control_owner = 'app_human'`);
        expect(await relier()).toMatchObject({ equipe: true });
        expect(await etat()).toMatchObject({ control_owner: 'app_human' });
        expect(await lignes('select type, acteur_id, cause from conversation_evenements where tenant_id = $1', [t]))
          .toEqual([{ type: 'prise_mba', acteur_id: null, cause: expect.stringContaining('automatique : ') }]);
      });

      it('l’affectation du client l’emporte, et l’agent de Meta garde ce que personne d’autre ne tenait', async () => {
        await client();
        await regler('conversations', W, `control_owner = 'mba', assigned_to = '${marc}', assigned_at = now()`);
        await visiteur();
        await regler('conversations', V, `assigned_to = '${lea}', assigned_at = now()`);
        expect(await relier()).toMatchObject({ equipe: false });
        expect(await etat()).toMatchObject({ control_owner: 'mba', assigned_to: marc });
      });
    });

    describe('les scénarios en cours', () => {
      it('🔴 celui du site passe sur WhatsApp avec son agent ; celui qui y attendait se ferme, une commande reste à côté', async () => {
        await client();
        await visiteur();
        const site = await parcours(V, { agent: true });
        const campagne = await parcours(W, { agent: true });
        const commande = await parcours(W, { statut: 'sleeping', evenement: '{"origine":"shopify:b:orders/paid:1"}' });

        expect(await relier()).toEqual({ visiteurId: V, runId: site, equipe: false });
        expect(await run(site)).toEqual({ wa_id: W, status: 'waiting', channel: 'whatsapp', avance_token: null, session: W, etat: 'en_cours' });
        expect(await run(campagne)).toMatchObject({ status: 'done', session: W, etat: 'erreur' });
        expect(await run(commande)).toMatchObject({ status: 'sleeping' });
        expect((await lignes('select contact_id from workflow_runs where id = $1', [site]))[0]).toEqual({ contact_id: (await fiches())[0]!.id });
      });

      it('sans scénario sur le site, celui de WhatsApp continue ; un parcours fini du site suit la personne sans changer de canal', async () => {
        await client();
        await visiteur();
        const fini = await parcours(V, { statut: 'done' });
        const campagne = await parcours(W);
        expect(await relier()).toEqual({ visiteurId: V, runId: null, equipe: false });
        expect(await run(campagne)).toMatchObject({ status: 'waiting' });
        expect(await run(fini)).toMatchObject({ wa_id: W, status: 'done', channel: 'site' });
      });
    });

    describe('le code ne sert qu’une fois', () => {
      it('🔴 le même message redélivré retrouve ce qu’il a fait ; un autre message ne trouve plus rien', async () => {
        await visiteur();
        const site = await parcours(V);
        const faite = await relier();
        expect(faite).toEqual({ visiteurId: V, runId: site, equipe: false });
        const [apres, fil] = [await fiches(), await fils()];
        expect(await relier()).toEqual(faite);
        expect(await relier('wamid.autre', '33699999999')).toBeNull();
        expect([await fiches(), await fils()]).toEqual([apres, fil]);
        expect(await suites.codeDe(t, V)).toBeNull();
      });

      it('🔴 ni un code inconnu, ni un code périmé, ni celui d’un autre espace', async () => {
        await visiteur();
        const code = (await suites.codeDe(t, V))!;
        const entrant = { waId: W, messageId: 'wamid.suite' };
        expect(await suites.relier(t, 'zzzzzzzz', entrant)).toBeNull();
        expect(await suites.relier(voisin, code, entrant)).toBeNull();
        await pool.query(`update chat_site_suites set expire_le = now() - interval '1 second' where tenant_id = $1`, [t]);
        expect(await suites.relier(t, code, entrant)).toBeNull();
        expect(await fiches()).toEqual([expect.objectContaining({ visiteur_id: V, phone_e164: null })]);
      });

      it('🔴 une réunion qui échoue ne laisse rien derrière elle, et le code vaut encore', async () => {
        await client();
        await visiteur();
        const code = (await suites.codeDe(t, V))!;
        const avant = [await fiches(), await fils()];
        const enPanne = new PgSuites(pool, { contacts, runs, inbox: { reunirLesFils: async () => { throw new Error('panne'); } } });
        await expect(enPanne.relier(t, code, { waId: W, messageId: 'wamid.suite' })).rejects.toThrow('panne');
        expect([await fiches(), await fils()]).toEqual(avant);
        expect(await relier()).toMatchObject({ visiteurId: V });
      });

      it('🔴 deux écritures qui se croisent (verrou mutuel, fiche née entre-temps) : la réunion se rejoue seule', async () => {
        for (const code of ['40P01', '23505']) {
          await visiteur(AUTRE, t, code);
          let essais = 0;
          const croisee = new PgSuites(pool, {
            contacts, runs,
            inbox: {
              reunirLesFils: (...a) => {
                essais += 1;
                return essais === 1 ? Promise.reject(Object.assign(new Error('croisement'), { code })) : inbox.reunirLesFils(...a);
              },
            },
          });
          expect(await croisee.relier(t, (await suites.codeDe(t, AUTRE))!, { waId: W, messageId: `wamid.${code}` })).toMatchObject({ visiteurId: AUTRE });
          expect(essais).toBe(2);
          await pool.query('delete from conversations where tenant_id = $1', [t]);
          await pool.query('delete from contacts where tenant_id = $1', [t]);
        }
      });
    });

    describe('plus personne derrière le panneau', () => {
      const detenteurs = async () => [await inbox.getControlOwner(t, V), (await inbox.etatDuFil(t, V)).owner];

      for (const connu of [false, true]) {
        it(`🔴 numéro ${connu ? 'déjà client' : 'inconnu'} : aucun robot ne tient plus la conversation du site, et rien ne s’y écrit`, async () => {
          const ecrire = creerEcrireAuVisiteur(inbox);
          if (connu) await client();
          await visiteur();
          expect(await detenteurs()).toEqual(['app_workflow', 'app_workflow']);
          await ecrire(t, V, { texte: 'Quelle taille ?' }, 'scenario');

          await relier();
          expect(await detenteurs()).toEqual(['app_human', 'app_human']);
          const avant = await messages();
          await expect(ecrire(t, V, { texte: 'trop tard' }, 'ia')).rejects.toThrow('n’est plus sur le site');
          expect(await messages()).toEqual(avant);
          expect((await fils()).map((f) => f.wa_id)).toEqual([W]);
        });
      }

      it('🔴 sa fiche naît avant sa conversation : le premier message du scénario s’écrit quand même', async () => {
        await contacts.upsertFromInbound(t, V, null);
        expect(await detenteurs()).toEqual(['app_workflow', 'app_workflow']);
        await creerEcrireAuVisiteur(inbox)(t, V, { texte: 'Bonjour' }, 'scenario');
        expect(await messages()).toEqual([{ body: 'Bonjour', channel: 'site', wa_id: V }]);
      });

      it('un numéro qui n’a jamais écrit reste à nous : une campagne peut le viser', async () => {
        expect(await inbox.getControlOwner(t, W)).toBe('app_workflow');
        expect((await inbox.etatDuFil(t, W)).owner).toBe('app_workflow');
      });
    });

    /**
     * 🔴 L'INVENTAIRE, DÉRIVÉ DU SCHÉMA. Une table neuve qui désigne une fiche, une conversation ou une adresse et que la réunion ignore y
     * laisserait des lignes d'un visiteur qui n'existe plus : elle entre dans ce qui suit la personne, ou elle en est écartée avec sa raison.
     */
    it('🔴 chaque table qui désigne une fiche, une conversation ou une adresse suit la personne, ou dit pourquoi non', async () => {
      const tables = async (colonne: string) => (await lignes(
        `select c.table_name as nom from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
          where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.column_name = $1 order by 1`, [colonne])).map((l) => String(l.nom));
      const suivent: Record<string, string[]> = { contact_id: Object.keys(SUIVENT_LA_FICHE), conversation_id: [...SUIVENT_LE_FIL], wa_id: [...Object.keys(SUIVENT_L_ADRESSE), 'conversations'] };
      const oubliees: string[] = [];
      for (const [colonne, deplacees] of Object.entries(suivent)) {
        const reelles = await tables(colonne);
        expect(reelles, `${colonne} : une table déplacée n’existe plus`).toEqual(expect.arrayContaining(deplacees));
        oubliees.push(...reelles.filter((nom) => !deplacees.includes(nom)).filter((nom) => !(nom in HORS_DE_LA_REUNION)).map((nom) => `${nom}.${colonne}`));
      }
      expect(oubliees).toEqual([]);
      const toutes = new Set([...await tables('contact_id'), ...await tables('conversation_id'), ...await tables('wa_id')]);
      expect(Object.keys(HORS_DE_LA_REUNION).filter((nom) => !toutes.has(nom)), 'une table écartée n’existe plus').toEqual([]);
    });
  });
});
