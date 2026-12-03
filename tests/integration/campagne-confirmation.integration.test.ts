import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgConfirmations } from '../../src/campaign/confirmation.pg';
import { PgCampaignRepo } from '../../src/campaign/store.pg';
import { PgWorkflowStore } from '../../src/workflow/store.pg';
import type { WorkflowGraph } from '../../src/workflow/graph';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA CONFIRMATION D'UNE CAMPAGNE DE L'ASSISTANT, contre une vraie base (plan « Campagnes depuis Claude », tâche 7) :
 * l'usage unique tient à UNE requête atomique, que seul Postgres peut prouver ; l'expiration se compte sur l'horloge
 * de la base ; et le filtre d'espace est le seul contrôle. Jamais joué en local (le `DATABASE_URL` local pointe la
 * PRODUCTION), joué par le job `integration`.
 */
describe.skipIf(!url)('PgConfirmations (Postgres)', () => {
  let pool: Pool;
  let confirmations: PgConfirmations;
  let campagnes: PgCampaignRepo;
  let tenantId = '';
  let autreTenant = '';
  let campaignId = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    confirmations = new PgConfirmations(pool);
    campagnes = new PgCampaignRepo(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-confirmation') returning id`)).rows[0]!.id;
    autreTenant = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-confirmation-autre') returning id`)).rows[0]!.id;
    campaignId = (await pool.query<{ id: string }>(
      `insert into campaigns (tenant_id, phone_number_id, name, category, template_name, template_language, prevue_le)
       values ($1, 'pn-conf', 'assistant', 'utility', 'retard_livraison', 'fr', '2027-10-30T08:00:00Z') returning id`,
      [tenantId],
    )).rows[0]!.id;
    const contact = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, profile_name, opt_in_status) values ($1, '+33600009201', 'Léa', 'opted_out') returning id`, [tenantId],
    )).rows[0]!.id;
    await pool.query(
      `insert into campaign_recipients (campaign_id, contact_id, to_e164, resolved_params, status) values ($1, $2, '+33600009201', '[]'::jsonb, 'pending')`,
      [campaignId, contact],
    );
  });

  afterAll(async () => {
    for (const t of [tenantId, autreTenant]) if (t) await pool.query('delete from tenants where id = $1', [t]).catch(() => {});
    await pool.end().catch(() => {});
  });

  it('l’état relu en base : modèle, date prévue, destinataires en attente, statut, débit, réessai et réglages de la réponse', async () => {
    expect(await campagnes.etatPourConfirmation(tenantId, campaignId)).toEqual({
      templateName: 'retard_livraison', templateLanguage: 'fr', category: 'utility', prevueLe: '2027-10-30T08:00:00.000Z',
      paramMapping: [], recipientCount: 1, status: 'draft', ratePerMinute: null, reessayer: false,
      // Les défauts de la table, et aucun étage (B10, livraison 9b).
      heuresOuvrees: false, rattrapageHorsHoraires: false, devenir: null, assignation: null, assignationUserId: null, assignationEmail: null,
      assignationNom: null, repondeur: null, repondeurAgentId: null, repondeurAgentNom: null,
      // Une campagne de modèle : ni scénario (B10, livraison 9c), ni ouverture figée, ni scénario supprimé (9d).
      workflowId: null, scenario: null, ouverture: null, scenarioSupprime: false,
    });
    expect(await campagnes.etatPourConfirmation(autreTenant, campaignId)).toBeNull();
  });

  it('🔴 le scénario d’une campagne de scénario (B10, livraison 9c) : la ligne de CET espace hors système, sa dernière version et sa date, son graphe publié sans disposition ; ni brouillon, ni autre espace, ni scénario système', async () => {
    const scenarios = new PgWorkflowStore(pool);
    /** `d` : le décalage des blocs ; à zéro, la forme que la garde porte (sa disposition ne compte pas). */
    const g = (corps: string, d: number): WorkflowGraph => ({
      nodes: [
        { id: 't1', type: 'template', position: { x: d, y: d }, data: { templateName: 'relance', language: 'fr' } },
        { id: 'm1', type: 'quick_message', position: { x: d, y: 2 * d }, data: { body: corps } },
      ],
      edges: [{ id: 'e1', source: 't1', target: 'm1' }],
    });
    const publie = async (t: string, nom: string): Promise<string> => {
      const { id } = await scenarios.insert(t, nom, g('v1', 40), 'general');
      await scenarios.publish(id, t);
      return id;
    };
    const campagne = async (wf: string): Promise<string> => (await pool.query<{ id: string }>(
      `insert into campaigns (tenant_id, phone_number_id, name, category, template_name, template_language, workflow_id)
       values ($1, 'pn-conf', 'scénario', 'utility', '', '', $2) returning id`,
      [tenantId, wf],
    )).rows[0]!.id;
    const wf = await publie(tenantId, 'itest conf 9c');
    await scenarios.update(wf, tenantId, { graph: g('v2', 40) });
    await scenarios.publish(wf, tenantId);
    // Un brouillon de plus, jamais publié : ce n'est pas ce que la campagne lancerait.
    await scenarios.update(wf, tenantId, { graph: g('brouillon', 40) });
    const c = await campagne(wf);
    const v2 = (await pool.query<{ publiee_le: Date }>(`select publiee_le from workflow_versions where workflow_id = $1 and numero = 2`, [wf])).rows[0]!;
    expect(await campagnes.etatPourConfirmation(tenantId, c)).toMatchObject({
      templateName: '', templateLanguage: '', workflowId: wf,
      scenario: { nom: 'itest conf 9c', version: 2, publieeLe: v2.publiee_le.toISOString(), graphe: g('v2', 0) },
    });
    // La ligne d'un AUTRE espace (la clé étrangère ne scope pas l'espace), ou le scénario système du répondeur : rien que le
    // moteur lancerait pour cet espace ; la page refuse alors la campagne.
    const ailleurs = await publie(autreTenant, 'itest conf 9c ailleurs');
    const systeme = await scenarios.assurerScenarioSysteme(tenantId, 'repondeur');
    for (const id of [ailleurs, systeme]) {
      expect(await campagnes.etatPourConfirmation(tenantId, await campagne(id)), id).toMatchObject({ workflowId: id, scenario: null });
    }
  });

  it('🔴 les heures, le devenir, la répartition et le répondeur que la page du oui dit (B10, livraison 9b) : la campagne et son PREMIER étage, la personne seulement si elle reçoit une conversation de CET espace', async () => {
    const membre = async (t: string, email: string, o: { name?: string; desactive?: boolean } = {}): Promise<string> => (await pool.query<{ id: string }>(
      `insert into users (tenant_id, email, name, role, password_hash, last_login_at, disabled_at)
       values ($1, $2, $3, 'agent', 'x', now(), $4) returning id`,
      [t, email, o.name ?? null, o.desactive ? new Date() : null],
    )).rows[0]!.id;
    const julien = await membre(tenantId, 'julien-9b@example.test', { name: 'Julien' });
    const sansNom = await membre(tenantId, 'sans-nom-9b@example.test', { name: '' });
    const parti = await membre(tenantId, 'parti-9b@example.test', { name: 'Paul', desactive: true });
    const ailleurs = await membre(autreTenant, 'ailleurs-9b@example.test', { name: 'Agathe' });
    const campagne = async (o: { heures: boolean; rattrapage: boolean; assignation: string | null; personne: string | null }): Promise<string> => (await pool.query<{ id: string }>(
      `insert into campaigns (tenant_id, phone_number_id, name, category, template_name, template_language, business_hours_only,
                              rattrapage_hors_horaires, assignation, assignation_user_id)
       values ($1, 'pn-conf', 'assistant', 'utility', 'retard_livraison', 'fr', $2, $3, $4, $5) returning id`,
      [tenantId, o.heures, o.rattrapage, o.assignation, o.personne],
    )).rows[0]!.id;
    const etage = (id: string, rang: number, devenir: string | null, repondeur: string | null = null, agent: string | null = null) => pool.query(
      `insert into campaign_etages (campaign_id, rang, canal, devenir, repondeur, repondeur_agent_id) values ($1, $2, 'whatsapp', $3, $4, $5)`,
      [id, rang, devenir, repondeur, agent],
    );
    const lu = async (id: string) => {
      const e = await campagnes.etatPourConfirmation(tenantId, id);
      return e && {
        heuresOuvrees: e.heuresOuvrees, rattrapageHorsHoraires: e.rattrapageHorsHoraires, devenir: e.devenir, assignation: e.assignation,
        assignationUserId: e.assignationUserId, assignationEmail: e.assignationEmail, assignationNom: e.assignationNom, repondeur: e.repondeur,
        repondeurAgentNom: e.repondeurAgentNom,
      };
    };
    const equipe = await campagne({ heures: true, rattrapage: false, assignation: 'personne', personne: julien });
    await etage(equipe, 1, 'inbox');
    expect(await lu(equipe)).toEqual({
      heuresOuvrees: true, rattrapageHorsHoraires: false, devenir: 'inbox', assignation: 'personne', assignationUserId: julien,
      assignationEmail: 'julien-9b@example.test', assignationNom: 'Julien', repondeur: null, repondeurAgentNom: null,
    });
    // Son adresse et son nom, tels quels, vide compris (relecture de la 9b : la page les dit par `quiEst`) ; désactivée, ou
    // d'un AUTRE espace : ni l'un ni l'autre, elle ne recevrait rien (`assignerSiLibre`).
    for (const [personne, email, nom] of [[sansNom, 'sans-nom-9b@example.test', ''], [parti, null, null], [ailleurs, null, null]] as const) {
      const c = await campagne({ heures: false, rattrapage: true, assignation: 'personne', personne });
      await etage(c, 1, 'inbox');
      const e = await lu(c);
      expect([e?.assignationEmail, e?.assignationNom], personne).toEqual([email, nom]);
    }
    // Le PREMIER étage décide, comme à la réponse d'un contact servi au premier étage : le repli qui renvoie à l'équipe ne compte pas.
    const auto = await campagne({ heures: false, rattrapage: true, assignation: null, personne: null });
    await etage(auto, 1, 'mba', 'mba');
    await etage(auto, 2, 'inbox');
    expect(await lu(auto)).toEqual({
      heuresOuvrees: false, rattrapageHorsHoraires: true, devenir: 'mba', assignation: null, assignationUserId: null, assignationEmail: null,
      assignationNom: null, repondeur: 'mba', repondeurAgentNom: null,
    });
    // L'agent IA désigné, nommé seulement s'il est un agent ACTIF de CET espace (relecture de la 9b) : désactivé ou d'un autre
    // espace, il ne répondrait pas.
    const agent = async (t: string, label: string, status: string): Promise<string> => (await pool.query<{ id: string }>(
      `insert into agents (tenant_id, label, mention_ia, modele, status) values ($1, $2, 'Je suis une IA.', 'm', $3) returning id`, [t, label, status],
    )).rows[0]!.id;
    for (const [id, nom] of [
      [await agent(tenantId, 'Léa 9b', 'active'), 'Léa 9b'], [await agent(tenantId, 'Max 9b', 'disabled'), null],
      [await agent(tenantId, 'Brouillon 9b', 'draft'), null], [await agent(autreTenant, 'Ailleurs 9b', 'active'), null],
    ] as const) {
      const c = await campagne({ heures: false, rattrapage: true, assignation: null, personne: null });
      await etage(c, 1, 'mba', 'agent', id);
      const e = await campagnes.etatPourConfirmation(tenantId, c);
      expect([e?.repondeur, e?.repondeurAgentId, e?.repondeurAgentNom], id).toEqual(['agent', id, nom]);
    }
    expect(await campagnes.etatPourConfirmation(autreTenant, equipe)).toBeNull();
  });

  it('🔴 le débit et le réessai que la page du oui dit (B10, livraison 8d) : la case de la campagne, ou l’ancien réglage de SON espace', async () => {
    const campagne = async (o: { debit: number | null; parCampagne: boolean; reessayer: boolean }): Promise<string> => (await pool.query<{ id: string }>(
      `insert into campaigns (tenant_id, phone_number_id, name, category, template_name, template_language, rate_per_minute, reessai_par_campagne, reessayer)
       values ($1, 'pn-conf', 'assistant', 'utility', 'retard_livraison', 'fr', $2, $3, $4) returning id`,
      [tenantId, o.debit, o.parCampagne, o.reessayer],
    )).rows[0]!.id;
    const lu = async (id: string) => {
      const e = await campagnes.etatPourConfirmation(tenantId, id);
      return e && { ratePerMinute: e.ratePerMinute, reessayer: e.reessayer };
    };
    const reglage = (t: string, actif: boolean) => pool.query(
      `insert into tenant_settings (tenant_id, auto_retry_enabled) values ($1, $2) on conflict (tenant_id) do update set auto_retry_enabled = $2`, [t, actif],
    );
    // Une campagne de Claude (8d) : sa case, quoi que dise l'espace.
    const coupee = await campagne({ debit: 45, parCampagne: true, reessayer: false });
    const cochee = await campagne({ debit: 60, parCampagne: true, reessayer: true });
    // Une campagne qui n'a pas exprimé son choix (l'API publique, ou Claude avant la 8d) : l'ancien réglage de son espace.
    const ancienne = await campagne({ debit: null, parCampagne: false, reessayer: true });
    // 🔴 Le réglage d'un AUTRE espace ne compte pas : la jointure suit la campagne.
    await reglage(autreTenant, true);
    expect(await lu(coupee)).toEqual({ ratePerMinute: 45, reessayer: false });
    expect(await lu(cochee)).toEqual({ ratePerMinute: 60, reessayer: true });
    expect(await lu(ancienne)).toEqual({ ratePerMinute: null, reessayer: false });
    await reglage(tenantId, true);
    expect(await lu(ancienne)).toEqual({ ratePerMinute: null, reessayer: true });
    expect(await lu(coupee)).toEqual({ ratePerMinute: 45, reessayer: false });
    await reglage(tenantId, false);
    expect(await lu(cochee)).toEqual({ ratePerMinute: 60, reessayer: true });
    expect(await lu(ancienne)).toEqual({ ratePerMinute: null, reessayer: false });
  });

  it('le récapitulatif : les noms des destinataires, et ceux qui ont dit STOP', async () => {
    expect(await campagnes.apercuDestinataires(tenantId, campaignId, 5)).toEqual(['Léa']);
    expect(await campagnes.desabonnesParmiLesDestinataires(tenantId, campaignId)).toBe(1);
    expect(await campagnes.apercuDestinataires(autreTenant, campaignId, 5)).toEqual([]);
    expect(await campagnes.desabonnesParmiLesDestinataires(autreTenant, campaignId)).toBe(0);
  });

  it('le motif et l’échéance d’une pause (prepare_resume), lus dans l’espace seulement', async () => {
    const enPause = (await pool.query<{ id: string }>(
      `insert into campaigns (tenant_id, phone_number_id, name, category, template_name, template_language, status, pause_reason, paused_until)
       values ($1, 'pn-conf', 'en pause', 'utility', 'retard_livraison', 'fr', 'paused', 'debit', '2027-10-30T08:15:00Z') returning id`,
      [tenantId],
    )).rows[0]!.id;
    expect(await campagnes.pauseDe(tenantId, enPause)).toEqual({ motif: 'debit', jusqua: new Date('2027-10-30T08:15:00Z') });
    expect(await campagnes.pauseDe(tenantId, campaignId)).toEqual({ motif: null, jusqua: null });
    expect(await campagnes.pauseDe(autreTenant, enPause)).toBeNull();
  });

  it('🔴 la campagne d’un autre espace ne reçoit pas de code', async () => {
    expect(await confirmations.poser(autreTenant, campaignId, 'etat')).toBeNull();
    expect(await confirmations.existe(autreTenant, campaignId)).toBe(false);
  });
});
