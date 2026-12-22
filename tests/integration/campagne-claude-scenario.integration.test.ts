import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCampaignRepo, PgRecipientStore } from '../../src/campaign/store.pg';
import { PgConfirmations } from '../../src/campaign/confirmation.pg';
import { canonique } from '../../src/campaign/confirmation';
import { PgTenantSettingsStore } from '../../src/settings/store.pg';
import { PgWorkflowStore } from '../../src/workflow/store.pg';
import { creerLancements } from '../../src/workflow/lancements';
import { grapheDuRun } from '../../src/workflow/executor';
import type { WorkflowGraph } from '../../src/workflow/graph';
import type { BulkTarget } from '../../src/crm/contact-store.pg';
import { OUTILS, type DepsMcp } from '../../src/mcp/outils';
import { DROITS } from '../../src/offres/offres';
import type { SourceOffres } from '../../src/offres/offre.pg';
import type { DepsEnvoisAuOui } from '../../src/mise-en-ligne/envois';
import { accepter, lireVue } from '../../src/mise-en-ligne/mise-en-ligne';
import { ADMIN, monter as monterOui } from '../mise-en-ligne-fixtures';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA CAMPAGNE DE SCÉNARIO PRÉPARÉE PAR CLAUDE, SUR UNE VRAIE BASE (B10, livraison 9c, décision de Julien du 2026-12-02). Le
 * vrai `prepare_campaign`, le vrai magasin des campagnes et le vrai dépôt des scénarios (sa publication, ses versions, que
 * pose le déclencheur de 0315, sa suppression), le vrai lanceur (`creerLancements`) sur un exécuteur qui ne fait que noter
 * le graphe qu'on lui donne ; seuls Meta (le modèle lu), l'offre et la page du oui sont des faux. Il prouve ce que la
 * campagne écrit, ce que la garde du clic porte, ce que la campagne lance et quand ce graphe est lu, et pourquoi la page ne
 * promet pas le réessai d'un message du scénario.
 * ⚠️ Ne PAS le lancer en local sur le `DATABASE_URL` du `.env` (la base de production) : la CI ou le banc PGlite.
 */
describe.skipIf(!url)('la campagne de scénario préparée par Claude (B10, livraison 9c)', () => {
  let pool: Pool;
  let repo: PgCampaignRepo;
  let reglages: PgTenantSettingsStore;
  let scenarios: PgWorkflowStore;
  const espaces: string[] = [];
  const outil = OUTILS.find((o) => o.nom === 'prepare_campaign')!;
  const PERSONNE = { userId: 'u-itest-9c', autorisationId: 'aut-itest-9c' };

  interface Espace { tenantId: string; contacts: string[] }

  /** Un espace, son numéro WhatsApp et trois contacts consentants. */
  async function espace(nom: string): Promise<Espace> {
    const tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    espaces.push(tenantId);
    const numero = `pn-itest-9c-${randomUUID()}`;
    const waba = `waba-${numero}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [waba, tenantId]);
    await pool.query(
      `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ($1, $2, $3, '+33 6 00 00 00 00', 'CONNECTED')`,
      [numero, tenantId, waba],
    );
    const contacts: string[] = [];
    for (let k = 0; k < 3; k += 1) {
      contacts.push((await pool.query<{ id: string }>(
        `insert into contacts (tenant_id, phone_e164, profile_name, opt_in_status) values ($1, $2, $3, 'opted_in') returning id`,
        [tenantId, `+3363${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, `Contact ${k}`],
      )).rows[0]!.id);
    }
    return { tenantId, contacts };
  }

  /** Un scénario qui ouvre par un modèle approuvé, puis remercie : `corps` distingue deux versions. */
  const parcours = (corps: string, x = 0): WorkflowGraph => ({
    nodes: [
      { id: 't1', type: 'template', position: { x, y: 0 }, data: { templateName: 'relance_banc', language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }] } },
      { id: 'm1', type: 'quick_message', position: { x, y: 120 }, data: { body: corps } },
    ],
    edges: [{ id: 'e1', source: 't1', target: 'm1', sourceHandle: 'btn:0' }],
  });

  /** Publié comme la console le publie : le brouillon inséré, puis « Publier » ; le déclencheur pose sa version 1. */
  async function scenarioPublie(tenantId: string, nom: string, g: WorkflowGraph): Promise<string> {
    const { id } = await scenarios.insert(tenantId, nom, g, 'general');
    await scenarios.publish(id, tenantId);
    return id;
  }

  /**
   * Le câblage de `prepare_campaign` : le VRAI magasin des campagnes, les vraies confirmations, le vrai dépôt des scénarios
   * (la lecture des outils de scénario, `lireParApi`, et celle de la route, `getById`, comme `src/index.ts`) ; faux le modèle
   * lu chez Meta (approuvé, sans variable), l'offre (Pro) et la page du oui, qui relit le vrai magasin.
   */
  function depsDeLOutil(): { d: DepsMcp; oui: ReturnType<typeof monterOui> } {
    const parIds = async (_t: string, cible: BulkTarget) => ('ids' in cible ? cible.ids : []);
    const route = {
      repo,
      contacts: { contactIdsForTarget: parIds },
      modelesDuLancement: async () => null,
      creditDuLancement: async () => null,
      identifiantsDeTousLesContacts: async () => { throw new Error('jamais « tous les contacts »'); },
      plafondDestinataires: 10_000,
      rcs: { belongsToTenant: async () => false },
      emailTemplateBelongsToTenant: async () => false,
      webhookUsableByTenant: async () => false,
      getWorkflowGraph: async (wfId: string, tenant: string) => (await scenarios.getById(wfId, tenant))?.graph ?? null,
      offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      agents: { byId: async () => null },
    };
    const d = {
      offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
      inbox: { contactIdsDesConversations: async () => [] },
      champs: { list: async () => [] },
      contacts: { contactIdsForTarget: parIds },
      agentIa: { reglages },
      scenariosApi: { scenarios },
      // `prepare_campaign` lit la marque « document par destinataire » du modèle (lot C du plan du 2026-12-18).
      modeles: { modeles: { indices: { get: async () => [] } }, lister: async () => [] },
      campagnes: {
        route,
        modeles: { lireModele: async () => ({ statut: 'approuve', categorie: 'utility', variables: 0 }), repo },
        confirmations: new PgConfirmations(pool),
      },
    } as unknown as DepsMcp;
    const oui = monterOui({ envois: { campagnes: route, horaires: reglages, suppression: {} } as unknown as DepsEnvoisAuOui });
    (d as unknown as { misesEnLigne: unknown }).misesEnLigne = oui.deps;
    return { d, oui };
  }

  /** Prépare la campagne par le vrai outil ; rend son identifiant, la page de son oui et le récapitulatif. */
  async function preparer(e: Espace, args: Record<string, unknown>): Promise<{
    id: string; page: string; resume: Record<string, unknown>; oui: ReturnType<typeof monterOui>; goLive: string;
  }> {
    const { d, oui } = depsDeLOutil();
    const r = (await outil.executer(d, e.tenantId, { contact_ids: e.contacts, ...args }, PERSONNE)) as Record<string, unknown> & { campaign_id: string; go_live: { go_live_id: string } };
    const v = await lireVue(oui.deps, e.tenantId, r.go_live.go_live_id);
    return { id: r.campaign_id, page: v.ok ? v.valeur.recapitulatif.join('\n') : `refusée : ${v.erreur}`, resume: r, oui, goLive: r.go_live.go_live_id };
  }

  const campagnesDe = async (tenantId: string): Promise<number> => Number((await pool.query<{ n: string }>(
    `select count(*)::text as n from campaigns where tenant_id = $1`, [tenantId],
  )).rows[0]!.n);
  const statutDe = async (id: string) => (await pool.query(`select status from campaigns where id = $1`, [id])).rows[0];

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    repo = new PgCampaignRepo(pool);
    reglages = new PgTenantSettingsStore(pool);
    scenarios = new PgWorkflowStore(pool);
  });

  afterAll(async () => {
    for (const t of espaces) {
      await pool.query('delete from campaigns where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from workflows where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from contacts where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from phone_numbers where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from waba where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from tenants where id = $1', [t]).catch(() => {});
    }
    await pool.end().catch(() => {});
  });

  it('🔴 (1) la campagne porte le scénario sous la colonne que lit le moteur, sans modèle, aux réglages de la console ; la page dit sa version', async () => {
    const e = await espace('itest-9c-colonnes');
    const wf = await scenarioPublie(e.tenantId, 'Relance banc', parcours('Merci !'));
    const c = await preparer(e, { scenario: wf, rate_per_minute: 20, business_hours_only: true });
    expect((await pool.query(
      `select c.workflow_id, c.template_name, c.template_language, c.category, c.param_mapping, c.rate_per_minute, c.business_hours_only,
              c.rattrapage_hors_horaires, c.reessayer, c.reessai_par_campagne, c.assignation, e.devenir, e.repondeur,
              (select count(*)::int from campaign_recipients r where r.campaign_id = c.id) as destinataires
         from campaigns c left join campaign_etages e on e.campaign_id = c.id and e.rang = 1 where c.id = $1`, [c.id],
    )).rows[0]).toEqual({
      // Aucun modèle écrit (`insertCampaignRow` : nul), que l'état relit vide.
      workflow_id: wf, template_name: null, template_language: null, category: 'utility', param_mapping: [], rate_per_minute: 20, business_hours_only: true,
      rattrapage_hors_horaires: false, reessayer: true, reessai_par_campagne: true, assignation: null, devenir: null, repondeur: null, destinataires: 3,
    });
    // L'état que la garde porte, relu par le vrai magasin : le scénario de l'espace, sa version 1, son graphe publié sans disposition.
    const etat = await repo.etatPourConfirmation(e.tenantId, c.id);
    expect(etat?.workflowId).toBe(wf);
    expect(etat?.scenario).toMatchObject({ nom: 'Relance banc', version: 1, publieeLe: expect.any(String) });
    expect(etat?.scenario?.graphe.nodes.map((n) => [n.id, n.position])).toEqual([['t1', { x: 0, y: 0 }], ['m1', { x: 0, y: 0 }]]);
    expect(c.resume).toMatchObject({ template: 'relance_banc (fr)', scenario: { id: wf, name: 'Relance banc', version: 1 } });
    // Le réessai ne touche aucun message du scénario : le récapitulatif ne l'annonce pas (relecture de la 9c).
    expect(c.resume).not.toHaveProperty('retry_failures');
    expect(c.page).toMatch(/^La campagne démarre le scénario « Relance banc » \(sa version 1, publiée le .+\) pour 3 contacts, dès votre clic, pendant les heures d’ouverture de l’espace\./);
    expect(c.page).toContain('son parcours peut ensuite lui envoyer : le message « Merci ! »');
    // Un scénario que la règle de la route refuse (il ouvre par un message rapide) : rien n'est créé.
    const avant = await campagnesDe(e.tenantId);
    const session = await scenarioPublie(e.tenantId, 'Bonjour banc', {
      nodes: [{ id: 'm1', type: 'quick_message', position: { x: 0, y: 0 }, data: { body: 'Bonjour' } }], edges: [],
    });
    await expect(preparer(e, { scenario: session })).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringMatching(/ouvre par un message rapide/) });
    // Le scénario d'un AUTRE espace : introuvable dans celui du jeton.
    const ailleurs = await espace('itest-9c-ailleurs');
    const sien = await scenarioPublie(ailleurs.tenantId, 'Relance ailleurs', parcours('Merci !'));
    await expect(preparer(e, { scenario: sien })).rejects.toMatchObject({ code: 'not_found' });
    expect(await campagnesDe(e.tenantId)).toBe(avant);
  });

  it('🔴 (2) la garde du clic porte le scénario : republié ou supprimé depuis le bouton, le clic est refusé, la campagne reste un brouillon ; un brouillon du scénario ou un bloc déplacé ne changent rien', async () => {
    const e = await espace('itest-9c-garde');
    const wf = await scenarioPublie(e.tenantId, 'Relance garde', parcours('Merci !'));
    const republie = await preparer(e, { scenario: wf });
    const montre = canonique(await repo.etatPourConfirmation(e.tenantId, republie.id));
    // Un brouillon modifié (l'éditeur l'enregistre en continu) ne change pas ce qui part : l'état gardé est le même.
    await scenarios.update(wf, e.tenantId, { graph: parcours('Brouillon jamais publié') });
    expect(canonique(await repo.etatPourConfirmation(e.tenantId, republie.id))).toBe(montre);
    // Des blocs déplacés dans le publié (la disposition y est rangée, sans version) : le même état.
    await scenarios.update(wf, e.tenantId, { graph: parcours('Merci !', 300) });
    expect((await scenarios.getById(wf, e.tenantId))?.graph.nodes[0]?.position).toEqual({ x: 300, y: 0 });
    expect(canonique(await repo.etatPourConfirmation(e.tenantId, republie.id))).toBe(montre);
    // Republié (le brouillon mis en ligne) : la version 2, et le clic est refusé.
    await scenarios.update(wf, e.tenantId, { graph: parcours('Merci, version 2') });
    await scenarios.publish(wf, e.tenantId);
    expect((await repo.etatPourConfirmation(e.tenantId, republie.id))?.scenario?.version).toBe(2);
    expect(await accepter(republie.oui.deps, e.tenantId, republie.goLive, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(await statutDe(republie.id)).toEqual({ status: 'draft' });

    // Supprimé : la clé étrangère vide la colonne (0024), l'état ne porte plus de scénario, et le clic est refusé.
    const supprime = await preparer(e, { scenario: wf });
    expect(await scenarios.remove(wf, e.tenantId)).toBe(true);
    expect((await pool.query(`select workflow_id from campaigns where id = $1`, [supprime.id])).rows[0]).toEqual({ workflow_id: null });
    expect(await repo.etatPourConfirmation(e.tenantId, supprime.id)).toMatchObject({ workflowId: null, scenario: null });
    expect(await accepter(supprime.oui.deps, e.tenantId, supprime.goLive, ADMIN)).toMatchObject({ ok: false, statut: 409 });
    expect(await statutDe(supprime.id)).toEqual({ status: 'draft' });
  });

  it('🔴 (3) ce que la campagne lance : la version PUBLIÉE, lue au départ de chaque contact et à chacune de ses étapes, jamais le brouillon', async () => {
    const e = await espace('itest-9c-lancement');
    const wf = await scenarioPublie(e.tenantId, 'Relance lancement', parcours('Version 1'));
    await scenarios.update(wf, e.tenantId, { graph: parcours('Brouillon') });
    const joues: string[] = [];
    const lancements = creerLancements({
      // L'exécuteur note le graphe qu'on lui donne, rien de plus.
      executor: { demarrer: async (_type, _t, _wf, graphe) => { joues.push(String(graphe.nodes[1]?.data.body)); return true; } },
      scenarios,
      contacts: { findIdByWaId: async () => null },
      offres: { offreDe: async () => ({ offre: 'pro', droits: DROITS.pro, retourEnBaseLe: null, agence: null }) } as unknown as SourceOffres,
    });
    // Le démarrage d'un destinataire de campagne, comme le moteur des campagnes le demande (`startWorkflow`) ; sans ouverture
    // figée, ce test garde sa mesure de ce que lance le moteur (la 9d la compare, `campagne-ouverture-figee`).
    const demarrer = () => lancements.lancer({ type: 'campagne_scenario', tenantId: e.tenantId, workflowId: wf, waId: '33600000001', contactId: e.contacts[0]!, firstTemplateParams: [], ouvertureFigee: null });
    expect(await demarrer()).toBe(true);
    await scenarios.publish(wf, e.tenantId);
    expect(await demarrer()).toBe(true);
    expect(joues).toEqual(['Version 1', 'Brouillon']);
    // Un parcours de campagne ne fige aucun graphe : chacune de ses étapes relit le publié (`grapheDuRun`).
    const etape = await grapheDuRun({ grapheFige: null }, async () => (await scenarios.getById(wf, e.tenantId))?.graph ?? null);
    expect(etape?.nodes[1]?.data.body).toBe('Brouillon');
  });

  it('🔴 (5) le numéro d’une campagne de scénario : le plus ancien de l’espace, celui d’où son moteur envoie ; un autre est refusé (relecture de la 9c)', async () => {
    const e = await espace('itest-9c-numero');
    // Un second numéro, plus ancien que le premier : c'est de lui que le moteur des scénarios enverrait (`numeroDeLEspace`,
    // `src/socle.ts`, sur `getTenantPhoneNumberId`).
    const ancien = `pn-itest-9c-ancien-${randomUUID()}`;
    const premier = (await pool.query<{ id: string; waba_id: string }>(`select id, waba_id from phone_numbers where tenant_id = $1`, [e.tenantId])).rows[0]!;
    await pool.query(
      `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status, created_at)
       values ($1, $2, $3, '+33 6 99 99 99 99', 'CONNECTED', now() - interval '1 day')`,
      [ancien, e.tenantId, premier.waba_id],
    );
    expect(await repo.getTenantPhoneNumberId(e.tenantId)).toBe(ancien);
    const wf = await scenarioPublie(e.tenantId, 'Relance numéro', parcours('Merci !'));
    // Deux numéros, aucun demandé : pas de refus, la campagne porte celui du moteur.
    const c = await preparer(e, { scenario: wf });
    expect((await pool.query(`select phone_number_id from campaigns where id = $1`, [c.id])).rows[0]).toEqual({ phone_number_id: ancien });
    expect(c.resume).toMatchObject({ phone_number: '+33 6 99 99 99 99' });
    // L'autre numéro de l'espace, demandé : refusé en nommant celui du scénario, rien n'est créé.
    const avant = await campagnesDe(e.tenantId);
    await expect(preparer(e, { scenario: wf, phone_number_id: premier.id })).rejects.toMatchObject({ code: 'invalid_args', message: expect.stringContaining(ancien) });
    expect(await campagnesDe(e.tenantId)).toBe(avant);
  });

  it('🔴 (6) le scénario republié entre la lecture de l’outil et la création : refusé, aucune campagne ne reste (relecture de la 9c)', async () => {
    const e = await espace('itest-9c-course');
    const wf = await scenarioPublie(e.tenantId, 'Relance course', parcours('Merci !'));
    const { d } = depsDeLOutil();
    (d as unknown as { scenariosApi: unknown }).scenariosApi = {
      scenarios: {
        lireParApi: async (t: string, ref: string) => {
          const lu = await scenarios.lireParApi(t, ref);
          // Republié juste après la lecture de l'outil : la route, la création et la relecture voient la version 2.
          await scenarios.update(wf, e.tenantId, { graph: parcours('Merci, version 2') });
          await scenarios.publish(wf, e.tenantId);
          return lu;
        },
      },
    };
    const avant = await campagnesDe(e.tenantId);
    await expect(outil.executer(d, e.tenantId, { contact_ids: e.contacts, scenario: wf }, PERSONNE))
      .rejects.toMatchObject({ code: 'conflict', message: expect.stringMatching(/« Relance course » a changé pendant la préparation/) });
    expect(await campagnesDe(e.tenantId)).toBe(avant);
    // Sans republication pendant la préparation, la même passe, sur la version 2.
    expect((await preparer(e, { scenario: wf })).resume).toMatchObject({ scenario: { id: wf, version: 2 } });
  });

  it('🔴 (4) le réessai ne vaut pas pour un message du scénario : l’accusé d’échec de Meta ne retrouve pas son destinataire, que le balayage ne relance donc pas', async () => {
    const e = await espace('itest-9c-reessai');
    const wf = await scenarioPublie(e.tenantId, 'Relance réessai', parcours('Merci !'));
    const deScenario = await preparer(e, { scenario: wf });
    const deModele = await preparer(e, { template_name: 'promo', template_language: 'fr' });
    // Lancées (les relances ne visent qu'une campagne en cours ou terminée, relecture de la 9e), puis envoyées : le moteur
    // note un identifiant de démarrage pour une campagne de scénario (`wf-…`), le wamid pour un modèle.
    await pool.query(`update campaigns set status = 'running' where id = any($1::uuid[])`, [[deScenario.id, deModele.id]]);
    await pool.query(`update campaign_recipients set status = 'sent', sent_at = now(), message_id = $2 where campaign_id = $1 and contact_id = $3`, [deScenario.id, `wf-${wf}`, e.contacts[0]]);
    await pool.query(`update campaign_recipients set status = 'sent', sent_at = now(), message_id = 'wamid.itest-9c-modele' where campaign_id = $1 and contact_id = $2`, [deModele.id, e.contacts[0]]);
    // L'accusé d'échec du modèle que le scénario a envoyé (son wamid), par le vrai magasin des accusés (`PgRecipientStore`) :
    // il ne touche aucun destinataire ; celui du modèle d'une campagne de modèle, si.
    const accuses = new PgRecipientStore(pool);
    expect(await accuses.updateDeliveryByMessageId('wamid.itest-9c-scenario', 'failed', 'Message undeliverable', 131026, null)).toBe(0);
    expect(await accuses.updateDeliveryByMessageId('wamid.itest-9c-modele', 'failed', 'Message undeliverable', 131026, null)).toBe(1);
    const relances = (await repo.listRetry131026()).map((r) => r.campaignId);
    expect(relances).toContain(deModele.id);
    expect(relances).not.toContain(deScenario.id);
    expect(deScenario.page).toContain('Un message du scénario que Meta n’arrive pas à livrer n’est pas réessayé');
  });
});
