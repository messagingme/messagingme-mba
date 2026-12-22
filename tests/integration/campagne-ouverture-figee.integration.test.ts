import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCampaignRepo, PgCampaignStore, PgRecipientStore, PgQualityProvider } from '../../src/campaign/store.pg';
import { PgConfirmations } from '../../src/campaign/confirmation.pg';
import { campaignRunJob } from '../../src/campaign/run-job';
import { createCampaignWithRecipients } from '../../src/campaign/create';
import type { MessageSender } from '../../src/campaign/engine';
import { preparerCampagne, type PreparationCampagneDeps } from '../../src/http/preparation-campagne';
import { PgTenantSettingsStore } from '../../src/settings/store.pg';
import { PgWorkflowStore } from '../../src/workflow/store.pg';
import { creerLancements } from '../../src/workflow/lancements';
import type { WorkflowGraph } from '../../src/workflow/graph';
import type { BulkTarget } from '../../src/crm/contact-store.pg';
import type { SendResult, MarketingParams, TemplateSpec } from '../../src/meta/types';
import { OUTILS, type DepsMcp } from '../../src/mcp/outils';
import { DROITS } from '../../src/offres/offres';
import type { SourceOffres } from '../../src/offres/offre.pg';
import type { DepsEnvoisAuOui } from '../../src/mise-en-ligne/envois';
import { proposer } from '../../src/mise-en-ligne/mise-en-ligne';
import { CSM, monter as monterOui } from '../mise-en-ligne-fixtures';
import { runRetrySweep, type RetrySweepDeps } from '../../src/campaign/retry-sweep';
import { CODE_REFUS_DEFINITIF } from '../../src/campaign/echecs-sql';
import { PgErreursLivraisonStore } from '../../src/ops/erreurs-livraison.pg';
import { PgStatsStore } from '../../src/stats/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA CAMPAGNE DE SCÉNARIO FIGÉE SUR SON MODÈLE D'OUVERTURE, SUR UNE VRAIE BASE (B10, livraison 9d, décision de Julien du
 * 2026-12-03). Le vrai `prepare_campaign` et la vraie préparation de la console (`preparerCampagne` puis
 * `createCampaignWithRecipients`), le vrai magasin des campagnes (la colonne `ouverture_figee` de 0339, l'état relu), le vrai
 * dépôt des scénarios (sa publication, sa suppression), le vrai job de run et le vrai moteur des campagnes, le vrai lanceur
 * (`creerLancements`), câblé comme le worker ; seuls Meta (le modèle lu, l'envoi), l'offre, la page du oui et l'exécuteur des
 * scénarios (qui note le graphe qu'on lui donne) sont des faux. Il prouve ce que la campagne pose à sa création, ce que le
 * départ de chaque contact compare et écrit en base, et le sort d'une campagne dont le scénario est supprimé.
 * ⚠️ Ne PAS le lancer en local sur le `DATABASE_URL` du `.env` (la base de production) : la CI ou le banc PGlite.
 */
describe.skipIf(!url)('la campagne de scénario figée sur son modèle d’ouverture (B10, livraison 9d)', () => {
  let pool: Pool;
  let repo: PgCampaignRepo;
  let reglages: PgTenantSettingsStore;
  let scenarios: PgWorkflowStore;
  const espaces: string[] = [];
  const prepare = OUTILS.find((o) => o.nom === 'prepare_campaign')!;
  const getCampaign = OUTILS.find((o) => o.nom === 'get_campaign')!;
  const PERSONNE = { userId: 'u-itest-9d', autorisationId: 'aut-itest-9d' };
  const OFFRE_PRO = { offreDe: async () => ({ offre: 'pro', droits: DROITS.pro, retourEnBaseLe: null, agence: null }) } as unknown as SourceOffres;

  interface Espace { tenantId: string; numero: string; contacts: string[] }

  /** Un espace, son numéro WhatsApp et trois contacts consentants. */
  async function espace(nom: string): Promise<Espace> {
    const tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    espaces.push(tenantId);
    const numero = `pn-itest-9d-${randomUUID()}`;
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
        [tenantId, `+3364${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, `Contact ${k}`],
      )).rows[0]!.id);
    }
    return { tenantId, numero, contacts };
  }

  /** Un scénario qui ouvre par le modèle `modele`, puis répond `corps` : deux versions se distinguent par l'un ou l'autre. */
  const parcours = (modele: string, corps: string): WorkflowGraph => ({
    nodes: [
      { id: 't1', type: 'template', position: { x: 0, y: 0 }, data: { templateName: modele, language: 'fr', templateButtons: [{ type: 'QUICK_REPLY', text: 'Oui' }] } },
      { id: 'm1', type: 'quick_message', position: { x: 0, y: 120 }, data: { body: corps } },
    ],
    edges: [{ id: 'e1', source: 't1', target: 'm1', sourceHandle: 'btn:0' }],
  });

  /** Publié comme la console le publie : le brouillon inséré, puis « Publier ». */
  async function scenarioPublie(tenantId: string, nom: string, g: WorkflowGraph): Promise<string> {
    const { id } = await scenarios.insert(tenantId, nom, g, 'general');
    await scenarios.publish(id, tenantId);
    return id;
  }

  /** Republié avec un autre graphe : le brouillon modifié, puis « Publier ». */
  async function republier(tenantId: string, wf: string, g: WorkflowGraph): Promise<void> {
    await scenarios.update(wf, tenantId, { graph: g });
    await scenarios.publish(wf, tenantId);
  }

  /** Les lectures et la route de la console, sur le VRAI magasin et le VRAI dépôt des scénarios. */
  function route() {
    const parIds = async (_t: string, cible: BulkTarget) => ('ids' in cible ? cible.ids : []);
    return {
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
  }

  /** La page du oui, qui relit le VRAI magasin. */
  const oui = () => monterOui({ envois: { campagnes: route(), horaires: reglages, suppression: {} } as unknown as DepsEnvoisAuOui });

  /** Une campagne de scénario préparée par Claude (le vrai `prepare_campaign`, le modèle lu chez Meta approuvé, sans variable). */
  async function parClaude(e: Espace, wf: string): Promise<string> {
    const d = {
      offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
      inbox: { contactIdsDesConversations: async () => [] },
      champs: { list: async () => [] },
      contacts: { contactIdsForTarget: async (_t: string, cible: BulkTarget) => ('ids' in cible ? cible.ids : []) },
      agentIa: { reglages },
      scenariosApi: { scenarios },
      // `prepare_campaign` lit la marque « document par destinataire » du modèle (lot C du plan du 2026-12-18).
      modeles: { modeles: { indices: { get: async () => [] } }, lister: async () => [] },
      campagnes: {
        route: route(),
        modeles: { lireModele: async () => ({ statut: 'approuve', categorie: 'utility', variables: 0 }), repo },
        confirmations: new PgConfirmations(pool),
      },
    } as unknown as DepsMcp;
    (d as unknown as { misesEnLigne: unknown }).misesEnLigne = oui().deps;
    const r = (await prepare.executer(d, e.tenantId, { contact_ids: e.contacts, scenario: wf }, PERSONNE)) as { campaign_id: string };
    return r.campaign_id;
  }

  /** Une campagne de scénario créée par la console : sa route, `preparerCampagne` puis `createCampaignWithRecipients`. */
  async function parLaConsole(e: Espace, wf: string): Promise<string> {
    const r = route();
    const p = await preparerCampagne(
      { category: 'utility', phoneNumberId: e.numero, name: 'Console', workflowId: wf, contactIds: e.contacts, paramMapping: [] },
      e.tenantId, r as unknown as PreparationCampagneDeps,
    );
    if (!p.ok) throw new Error(`préparation refusée : ${JSON.stringify(p.body)}`);
    return (await createCampaignWithRecipients(p.input, repo)).campaignId;
  }

  /**
   * Une campagne de la console à chaîne de repli : le scénario au rang 1, un message RCS au rang 2 (la mesure du relecteur de
   * la 9d) ; l'agent RCS de l'espace est reconnu.
   */
  async function parLaConsoleAvecRepli(e: Espace, wf: string): Promise<string> {
    const r = { ...route(), rcs: { belongsToTenant: async () => true } };
    const p = await preparerCampagne({
      category: 'utility', phoneNumberId: e.numero, name: 'Console à repli', workflowId: wf, contactIds: e.contacts, paramMapping: [],
      rcsAgentId: 'agent-itest-9d',
      chaine: [{ rang: 1, canal: 'whatsapp' }, { rang: 2, canal: 'rcs', rcsMessage: { kind: 'text', text: 'Repli RCS de la campagne' } }],
    }, e.tenantId, r as unknown as PreparationCampagneDeps);
    if (!p.ok) throw new Error(`préparation refusée : ${JSON.stringify(p.body)}`);
    return (await createCampaignWithRecipients(p.input, repo)).campaignId;
  }

  /** Le VRAI balayage de bascule et de réessai, sur le VRAI magasin ; l'espace ouvert, rien n'est enfilé. */
  const balayer = () => runRetrySweep({
    isMorningWindow: () => false,
    list131049: async () => [],
    repo,
    enqueueRun: async () => {},
    flagUnreachable: async () => {},
    noterJoignabilite: async () => {},
    fenetreOuverte: async () => true,
  } satisfies RetrySweepDeps);

  /** Un sender qui note à qui il écrit : une campagne de scénario n'envoie jamais de modèle en direct. */
  class SenderQuiNote implements MessageSender {
    readonly appels: string[] = [];
    async sendMarketing(p: MarketingParams): Promise<SendResult> { this.appels.push(String(p.to ?? p.recipient ?? '')); return { messageId: `wamid-${randomUUID()}` }; }
    async sendTemplate(to: string, _tpl: TemplateSpec): Promise<SendResult> { this.appels.push(to); return { messageId: `wamid-${randomUUID()}` }; }
  }

  /**
   * Le run de la campagne par le VRAI job et le VRAI moteur, câblé comme le worker (`src/worker.ts`) : le démarrage d'un
   * destinataire passe l'ouverture figée au VRAI lanceur, qui lit le VRAI dépôt des scénarios ; l'exécuteur note le graphe
   * qu'on lui donne et le dit parti.
   */
  async function lancer(
    campagne: string, o: { demarrage?: true | string } = {},
  ): Promise<{ joues: string[]; sender: SenderQuiNote; rcs: string[] }> {
    const joues: string[] = [];
    const rcs: string[] = [];
    const lancements = creerLancements({
      executor: {
        demarrer: async (_type, _t, _wf, graphe) => {
          if (o.demarrage !== undefined && o.demarrage !== true) return o.demarrage;
          joues.push(`${String(graphe.nodes[0]?.data.templateName)} / ${String(graphe.nodes[1]?.data.body)}`);
          return true;
        },
      },
      scenarios,
      contacts: { findIdByWaId: async () => null },
      offres: OFFRE_PRO,
    });
    const sender = new SenderQuiNote();
    await campaignRunJob({ campaignId: campagne }, {
      repo: { getCampaign: (id) => repo.getCampaign(id) },
      senderFor: async () => sender,
      // L'étage RCS d'une chaîne de repli : le message part par ce faux, qui note à qui et quoi.
      rcs: {
        senderForCampaign: async (_c, message) => ({
          sendTo: async (r) => { rcs.push(`${r.toE164} <- ${JSON.stringify(message)}`); return { messageId: `rcs-${randomUUID()}` }; },
        }),
      },
      recipients: new PgRecipientStore(pool),
      campaigns: new PgCampaignStore(pool),
      quality: new PgQualityProvider(pool),
      numerosDelies: { pauserCampagne: async () => false },
      makeRateLimiter: () => ({ acquire: async () => {} }),
      moteur: {
        startWorkflow: async (tenant, workflowId, waId, contactId, firstTemplateParams, lancement, ouvertureFigee) =>
          (await lancements.lancer({ type: lancement, tenantId: tenant, workflowId, waId, contactId, firstTemplateParams, ouvertureFigee })) ?? false,
      },
    });
    return { joues, sender, rcs };
  }

  const destinataires = async (campagne: string) => (await pool.query<{ status: string; error: string | null; message_id: string | null }>(
    `select status, error, message_id from campaign_recipients where campaign_id = $1 order by contact_id`, [campagne],
  )).rows;
  const colonnes = async (campagne: string) => (await pool.query(
    `select workflow_id, template_name, template_language, ouverture_figee from campaigns where id = $1`, [campagne],
  )).rows[0];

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

  it('🔴 (1) créée par Claude ou par la console, la campagne de scénario pose son ouverture dans sa colonne, jamais dans le modèle', async () => {
    const e = await espace('itest-9d-colonne');
    const wf = await scenarioPublie(e.tenantId, 'Relance figée', parcours('relance_banc', 'Merci !'));
    const attendue = { workflow_id: wf, template_name: null, template_language: null, ouverture_figee: { ouverture: 'whatsapp_template', modele: 'relance_banc', langue: 'fr' } };
    expect(await colonnes(await parClaude(e, wf))).toEqual(attendue);
    expect(await colonnes(await parLaConsole(e, wf))).toEqual(attendue);
    // L'état que relit le oui la porte.
    const etat = await repo.etatPourConfirmation(e.tenantId, await parLaConsole(e, wf));
    expect(etat).toMatchObject({ ouverture: attendue.ouverture_figee, scenarioSupprime: false });
  });

  it('🔴 (2) republié avec un autre modèle d’ouverture : au départ, aucun contact ne reçoit rien, chaque envoi refusé avec sa raison en base, que get_campaign rend ; le oui refusé', async () => {
    const e = await espace('itest-9d-republie');
    const wf = await scenarioPublie(e.tenantId, 'Relance republiée', parcours('relance_banc', 'Merci !'));
    const campagne = await parClaude(e, wf);
    await republier(e.tenantId, wf, parcours('promo_banc', 'Merci !'));
    // Le oui de cette campagne (son lancement depuis Claude) : refusé dès la préparation, par la même comparaison.
    const page = await proposer(oui().deps, e.tenantId, CSM, [{ type: 'campagne', campagne }]);
    expect(page).toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(/republié avec un autre modèle d’ouverture depuis sa création/) });
    // Lancée quand même (le bouton « Lancer » de la console) : le vrai job, le vrai moteur, le vrai lanceur.
    const { joues, sender } = await lancer(campagne);
    expect(joues).toEqual([]);
    expect(sender.appels).toEqual([]);
    const raison = 'Scénario non démarré : le scénario a été republié avec un autre modèle d’ouverture depuis la création de la campagne : '
      + 'la campagne est figée sur le modèle « relance_banc » (fr), et le scénario ouvre maintenant par le modèle « promo_banc » (fr). '
      + 'Rien n’est parti à ce contact.';
    expect(await destinataires(campagne)).toEqual(e.contacts.map(() => ({ status: 'failed', error: raison, message_id: null })));
    // get_campaign, par la fonction de la route (le détail que l'écran de la campagne lit aussi), rend chaque refus.
    const lu = (await getCampaign.executer({ campagnes: { route: route() } } as unknown as DepsMcp, e.tenantId, { campaign_id: campagne }, PERSONNE)) as {
      counts: { failed: number }; echecs: Array<{ error: string | null; renvoyable: boolean }>;
    };
    expect(lu.counts.failed).toBe(3);
    expect(lu.echecs).toEqual(e.contacts.map(() => expect.objectContaining({ error: raison, error_code: null, renvoyable: false })));
    // 🔴 Marqué du code interne du refus définitif (relecture de la 9d), qu'aucune lecture ne montre comme un code de Meta : ni
    // le journal des erreurs, ni la répartition des codes, ni le suivi d'un envoi de l'API.
    expect((await pool.query(`select error_code from campaign_recipients where campaign_id = $1`, [campagne])).rows)
      .toEqual(e.contacts.map(() => ({ error_code: CODE_REFUS_DEFINITIF })));
    const journal = await new PgErreursLivraisonStore(pool).lister(e.tenantId, { campagnesSeulement: true });
    expect(journal.filter((l) => l.campaignId === campagne).map((l) => [l.code, l.message])).toEqual(e.contacts.map(() => [null, raison]));
    const jour = (decalage: number) => new Date(Date.now() + decalage * 86_400_000).toISOString().slice(0, 10);
    expect(await new PgStatsStore(pool).getErrorBreakdown(e.tenantId, { from: jour(-1), to: jour(1) })).toEqual([]);
    expect((await repo.lireEnvoiApi(campagne, e.tenantId))?.recipients.map((r) => r.errorCode)).toEqual(e.contacts.map(() => null));
  });

  /**
   * 🔴 LE REFUS EST DÉFINITIF POUR LA CHAÎNE (relecture de la 9d, d'après la mesure du relecteur) : une campagne de la console
   * à chaîne de repli, le scénario au rang 1 et un message RCS au rang 2. Écrit comme tout départ manqué, le refus était
   * remis en file au rang 2 par le balayage, et le message RCS partait au contact que la décision dit ne rien recevoir. Le
   * VRAI balayage (`runRetrySweep`, `listCandidatsBascule`, `decider`, `basculerEtage`) et le VRAI moteur, dans les deux sens.
   */
  it('🔴 à chaîne de repli : refusé pour son ouverture, aucun repli au balayage ; un départ manqué ordinaire bascule comme avant', async () => {
    const e = await espace('itest-9d-repli');
    const wf = await scenarioPublie(e.tenantId, 'Relance à repli', parcours('relance_banc', 'Merci !'));
    const figee = await parLaConsoleAvecRepli(e, wf);
    await republier(e.tenantId, wf, parcours('promo_banc', 'Merci !'));
    const premier = await lancer(figee);
    expect([premier.joues, premier.sender.appels, premier.rcs]).toEqual([[], [], []]);
    const raison = 'Scénario non démarré : le scénario a été republié avec un autre modèle d’ouverture depuis la création de la campagne : '
      + 'la campagne est figée sur le modèle « relance_banc » (fr), et le scénario ouvre maintenant par le modèle « promo_banc » (fr). '
      + 'Rien n’est parti à ce contact.';
    const etat = async (campagne: string) => (await pool.query<{ status: string; etage_courant: number; error: string | null; error_code: number | null }>(
      `select status, etage_courant, error, error_code from campaign_recipients where campaign_id = $1 order by contact_id`, [campagne],
    )).rows;
    const refuses = e.contacts.map(() => ({ status: 'failed', etage_courant: 1, error: raison, error_code: CODE_REFUS_DEFINITIF }));
    expect(await etat(figee)).toEqual(refuses);
    // Le balayage ne bascule rien, et un second run n'envoie rien : le refus reste, avec sa raison.
    expect(await balayer()).toMatchObject({ bascules: 0, retried: 0 });
    const second = await lancer(figee);
    expect([second.joues, second.sender.appels, second.rcs]).toEqual([[], [], []]);
    expect(await etat(figee)).toEqual(refuses);

    // Un départ manqué ordinaire (le scénario ouvre comme à la création, le démarrage refusé pour une autre raison) : la
    // bascule a lieu comme avant, et le message RCS de repli part au rang 2.
    const ordinaire = await parLaConsoleAvecRepli(e, wf);
    const manque = await lancer(ordinaire, { demarrage: 'le fil est tenu par un opérateur' });
    expect(manque.rcs).toEqual([]);
    expect((await etat(ordinaire)).map((r) => [r.status, r.etage_courant, r.error_code])).toEqual(e.contacts.map(() => ['failed', 1, null]));
    expect(await balayer()).toMatchObject({ bascules: 3 });
    const repli = await lancer(ordinaire);
    expect(repli.rcs).toHaveLength(3);
    expect(repli.rcs.every((l) => l.endsWith('<- {"kind":"text","text":"Repli RCS de la campagne"}'))).toBe(true);
    expect((await etat(ordinaire)).map((r) => [r.status, r.etage_courant])).toEqual(e.contacts.map(() => ['sent', 2]));
    // Et le refus définitif n'a toujours pas bougé.
    expect(await etat(figee)).toEqual(refuses);
  });

  it('🔴 (2) republié sans changer son ouverture : il part, sa nouvelle version jouant pour la suite', async () => {
    const e = await espace('itest-9d-meme-ouverture');
    const wf = await scenarioPublie(e.tenantId, 'Relance suivie', parcours('relance_banc', 'Merci !'));
    const campagne = await parLaConsole(e, wf);
    await republier(e.tenantId, wf, parcours('relance_banc', 'Merci, version 2'));
    const { joues, sender } = await lancer(campagne);
    expect(joues).toEqual(e.contacts.map(() => 'relance_banc / Merci, version 2'));
    expect(sender.appels).toEqual([]);
    expect((await destinataires(campagne)).map((r) => [r.status, r.message_id])).toEqual(e.contacts.map(() => ['sent', `wf-${wf}`]));
  });

  it('(5) une campagne de scénario d’avant la colonne n’est pas comparée : republiée avec un autre modèle d’ouverture, elle part comme avant', async () => {
    const e = await espace('itest-9d-avant');
    const wf = await scenarioPublie(e.tenantId, 'Relance ancienne', parcours('relance_banc', 'Merci !'));
    const campagne = await parLaConsole(e, wf);
    await pool.query(`update campaigns set ouverture_figee = null where id = $1`, [campagne]);
    await republier(e.tenantId, wf, parcours('promo_banc', 'Merci !'));
    const { joues } = await lancer(campagne);
    expect(joues).toEqual(e.contacts.map(() => 'promo_banc / Merci !'));
  });

  it('🔴 (3) son scénario supprimé : aucun modèle au nom vide ne part, ses contacts restants refusés avec la raison ; le oui refusé', async () => {
    const e = await espace('itest-9d-supprime');
    const wf = await scenarioPublie(e.tenantId, 'Relance supprimée', parcours('relance_banc', 'Merci !'));
    const campagne = await parLaConsole(e, wf);
    expect(await scenarios.remove(wf, e.tenantId)).toBe(true);
    // La clé étrangère de 0024 a vidé la colonne ; l'ouverture figée reste, le modèle aussi vide qu'à la création.
    expect(await colonnes(campagne)).toMatchObject({ workflow_id: null, template_name: null });
    expect(await repo.etatPourConfirmation(e.tenantId, campagne)).toMatchObject({ workflowId: null, scenario: null, scenarioSupprime: true });
    expect(await proposer(oui().deps, e.tenantId, CSM, [{ type: 'campagne', campagne }]))
      .toMatchObject({ ok: false, statut: 409, erreur: expect.stringMatching(/^le scénario de cette campagne a été supprimé/) });
    const { joues, sender } = await lancer(campagne);
    expect(joues).toEqual([]);
    expect(sender.appels).toEqual([]);
    expect(await destinataires(campagne)).toEqual(e.contacts.map(() => ({
      status: 'failed', error: 'Rien n’est parti : le scénario de cette campagne a été supprimé, et elle n’a pas de modèle à envoyer à sa place.', message_id: null,
    })));
    // Une campagne de modèle, elle, part exactement comme avant : son modèle, en direct.
    const modele = await preparerCampagne(
      { category: 'utility', phoneNumberId: e.numero, name: 'Modèle', templateName: 'promo', templateLanguage: 'fr', contactIds: e.contacts, paramMapping: [] },
      e.tenantId, route() as unknown as PreparationCampagneDeps,
    );
    if (!modele.ok) throw new Error('préparation du modèle refusée');
    const deModele = (await createCampaignWithRecipients(modele.input, repo)).campaignId;
    expect(await colonnes(deModele)).toMatchObject({ workflow_id: null, template_name: 'promo', ouverture_figee: null });
    const envoi = await lancer(deModele);
    expect(envoi.sender.appels).toHaveLength(3);
    expect((await destinataires(deModele)).map((r) => r.status)).toEqual(['sent', 'sent', 'sent']);
  });
});
