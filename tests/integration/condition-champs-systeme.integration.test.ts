import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { automatique } from '../../src/inbox/evenements';
import { WorkflowExecutor } from '../../src/workflow/executor';
import type { WorkflowGraph } from '../../src/workflow/graph';
import { avecGardesDEtatInertes, depsInertes } from '../executeur-inerte';
import { jamaisDesabonne, toujoursDAccord } from '../consentement';

const url = process.env.DATABASE_URL ?? '';

/**
 * LES LECTURES DES CHAMPS SYSTÈME DU BLOC CONDITION (RC5), contre un VRAI Postgres.
 *
 * Ce qu'un faux magasin ne peut pas dire : que « le dernier message reçu » est bien le dernier ENTRANT (un envoi plus
 * récent de notre part ne compte pas, une réaction non plus), que la langue est lue sur la MÊME fiche que celle du
 * bloc Condition (`MATCH_BY_WAID_SQL`), que les statuts sont ceux que la liste de l'Inbox affiche, et qu'aucune ne franchit la frontière d'un espace.
 *
 * ⚠️ Jamais joué en local (le `DATABASE_URL` local pointe la PRODUCTION) : joué par le job `integration`.
 */
describe.skipIf(!url)('champs système du bloc Condition (Postgres)', () => {
  let pool: Pool;
  let contacts: PgContactStore;
  let inbox: PgInboxStore;
  let tenantId: string;
  let autreTenantId: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    contacts = new PgContactStore(pool);
    inbox = new PgInboxStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-condition-systeme') returning id`)).rows[0]!.id;
    autreTenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-condition-systeme-autre') returning id`)).rows[0]!.id;
  });
  afterAll(async () => {
    for (const t of [tenantId, autreTenantId]) if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });

  it('🔴 la date du dernier message REÇU : le dernier entrant, ni un envoi plus récent, ni une réaction', async () => {
    const waId = '33600300001';
    expect(await inbox.dateDernierMessageRecu(tenantId, waId)).toBeNull(); // jamais écrit : aucune date inventée
    const conv = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id) values ($1, $2) returning id`, [tenantId, waId],
    )).rows[0]!.id;
    const ecrire = async (direction: string, type: string, il_y_a_heures: number) => pool.query(
      `insert into conversation_messages (conversation_id, direction, type, body, created_at)
       values ($1, $2, $3, 'x', now() - ($4 || ' hours')::interval)`,
      [conv, direction, type, String(il_y_a_heures)],
    );
    await ecrire('in', 'text', 72); // le plus ancien
    await ecrire('in', 'text', 48); // LE dernier message reçu
    await ecrire('in', 'reaction', 24); // un pouce levé n'est pas un retour du contact
    await ecrire('out', 'text', 1); // notre envoi, plus récent, ne compte pas
    const recu = await inbox.dateDernierMessageRecu(tenantId, waId);
    expect(recu).toBeInstanceOf(Date);
    const heures = (Date.now() - recu!.getTime()) / 3_600_000;
    expect(heures).toBeGreaterThan(47);
    expect(heures).toBeLessThan(49);
    // Le même numéro dans un autre espace ne voit rien.
    expect(await inbox.dateDernierMessageRecu(autreTenantId, waId)).toBeNull();
  });

  it('la langue détectée de la fiche, `null` tant qu’elle n’est pas apprise, jamais celle d’un autre espace', async () => {
    await pool.query(`insert into contacts (tenant_id, phone_e164, langue_detectee) values ($1, '+33600300002', 'es')`, [tenantId]);
    await pool.query(`insert into contacts (tenant_id, phone_e164) values ($1, '+33600300003')`, [tenantId]);
    await pool.query(`insert into contacts (tenant_id, phone_e164, langue_detectee) values ($1, '+33600300003', 'de')`, [autreTenantId]);
    expect(await contacts.langueDetecteeParWaId(tenantId, '33600300002')).toBe('es');
    expect(await contacts.langueDetecteeParWaId(tenantId, '33600300003')).toBeNull();
    expect(await contacts.langueDetecteeParWaId(tenantId, '33600399999')).toBeNull(); // contact inconnu
    expect(await contacts.langueDetecteeParWaId(autreTenantId, '33600300003')).toBe('de');
  });

  it('🔴 les statuts de la conversation : ceux que la liste de l’Inbox montre, un à un et ensemble', async () => {
    const waId = '33600300004';
    expect(await inbox.statutsDeLaConversation(tenantId, waId)).toBeNull(); // aucune conversation
    const conv = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, control_owner, last_direction) values ($1, $2, 'app_human', 'out') returning id`, [tenantId, waId],
    )).rows[0]!.id;
    const poser = async (colonnes: string) => {
      await pool.query(
        `update conversations set last_direction = 'out', en_attente_le = null, traitee_le = null, urgente_le = null, signalee_le = null, archived_at = null
          where id = $1`, [conv]);
      if (colonnes !== '') await pool.query(`update conversations set ${colonnes} where id = $1`, [conv]);
      const statuts = await inbox.statutsDeLaConversation(tenantId, waId);
      // La ligne de l'Inbox dit la même chose : une seule définition de chaque statut.
      const ligne = (await inbox.listConversations(tenantId, { id: conv }))[0]!;
      const deLaListe = [
        ligne.aTraiter && 'a_traiter', ligne.enAttente && 'en_attente', ligne.traitee && 'traitee', ligne.urgente && 'urgente',
        ligne.signalee && 'signalee', ligne.archivee && 'archivee',
      ].filter(Boolean);
      expect(statuts, colonnes).toEqual(deLaListe);
      return statuts;
    };
    expect(await poser('')).toEqual([]); // une conversation, aucun statut
    expect(await poser(`last_direction = 'in'`)).toEqual(['a_traiter']);
    expect(await poser(`last_direction = 'in', en_attente_le = now()`)).toEqual(['en_attente']);
    expect(await poser(`last_direction = 'in', traitee_le = now()`)).toEqual(['traitee']);
    expect(await poser(`last_direction = 'in', urgente_le = now()`)).toEqual(['a_traiter', 'urgente']);
    expect(await poser('signalee_le = now()')).toEqual(['signalee']);
    // Archivée, elle n'est plus à traiter : la définition du dossier.
    expect(await poser(`last_direction = 'in', archived_at = now()`)).toEqual(['archivee']);
    // Le constat d'injure de l'analyse vaut signalement, comme dans le dossier « Signalé ».
    await pool.query(
      `insert into conversation_analysis (conversation_id, tenant_id, sentiment, intent, topic, resolved, handled_by,
         exchanges_count, action_suggestion, confidence, justification, llm_provider, llm_model, abusive)
       values ($1, $2, 'negatif', 'autre', 'un sujet', false, 'humain', 2, 'aucune', 0.8, 'parce que', 'itest', 'itest', true)`,
      [conv, tenantId],
    );
    expect(await poser('')).toEqual(['signalee']);
    // Le même numéro dans un autre espace ne voit rien.
    expect(await inbox.statutsDeLaConversation(autreTenantId, waId)).toBeNull();
  });

  /**
   * Le vrai `setControlOwner`, écrit comme `reprendrePourLApp` : c'est LUI qui lève « En attente » et sort la conversation
   * d'« À traiter ». Un lancement doit lire le statut d'avant, sinon le contact à écarter reçoit le modèle.
   */
  it('🔴 un lancement lit le statut d’AVANT sa reprise du fil : le contact « En attente » ou « À traiter » est écarté', async () => {
    const cas = [
      ['campagne_scenario', 'en_attente', 'en_attente_le = now()'], ['campagne_scenario', 'a_traiter', `last_direction = 'in'`],
      ['inbox', 'en_attente', 'en_attente_le = now()'],
    ] as const;
    for (const [i, [type, statut, colonnes]] of cas.entries()) {
      const waId = `3360030001${i}`;
      await pool.query(`insert into conversations (tenant_id, wa_id, control_owner, last_direction) values ($1, $2, 'app_human', 'out')`, [tenantId, waId]);
      await pool.query(`update conversations set ${colonnes} where tenant_id = $1 and wa_id = $2`, [tenantId, waId]);
      const g: WorkflowGraph = {
        nodes: [
          { id: 'c', type: 'condition', position: { x: 0, y: 0 }, data: { match: 'all', clauses: [{ kind: 'statut_conversation', op: 'is_not', value: statut }] } },
          { id: 'tpl', type: 'template', position: { x: 0, y: 0 }, data: { templateName: 'promo', language: 'fr' } },
          { id: 'x', type: 'tag', position: { x: 0, y: 0 }, data: { tag: 'ecarte' } },
        ],
        edges: [{ id: 'e1', source: 'c', target: 'tpl', sourceHandle: 'true' }, { id: 'e2', source: 'c', target: 'x', sourceHandle: 'false' }],
      };
      const effets: string[] = [];
      const ex = new WorkflowExecutor({
        ...depsInertes,
        estDesabonne: jamaisDesabonne, aAccordMarketing: toujoursDAccord, getGraph: async () => g,
        runs: avecGardesDEtatInertes({
          start: async () => ({ id: 'run-1' }), findActiveByWaId: async () => null, setState: async () => {}, closeActiveByWaId: async () => [],
        } as never) as never,
        applyTag: async (_t, _w, tag) => { effets.push(`tag:${tag}`); },
        sendTemplate: async (_t, _w, nom) => { effets.push(`tpl:${nom}`); },
        setField: async () => {}, removeTag: async () => {}, clearField: async () => {}, sendQuickMessage: async () => {}, sendFlow: async () => {}, sendQuestion: async () => {},
        reclaimControl: async (t, w) => { await inbox.setControlOwner(t, w, 'app_workflow', { par: { cause: automatique('un scénario') }, effacerEscalade: true }); },
        evalContext: async (t, w, besoins) => ({
          fields: {}, tags: [], optIn: 'unknown', name: null, phone: null, bsuid: null, analyse: null, now: new Date(), timeZone: 'Europe/Paris', businessHours: {},
          statutsConversation: besoins?.statutsConversation ? (await inbox.statutsDeLaConversation(t, w)) ?? [] : null,
        }),
      });
      await ex.demarrer(type, tenantId, 'wf1', g, { waId, contactId: null });
      expect(effets, `${type}, ${statut}`).toEqual(['tag:ecarte']);
      // La reprise a bien eu lieu, et elle a bien effacé le statut : c'est l'ordre qui protège, pas un statut resté là.
      expect(await inbox.statutsDeLaConversation(tenantId, waId)).toEqual([]);
    }
  });
});
