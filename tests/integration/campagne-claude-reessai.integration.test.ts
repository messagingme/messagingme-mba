import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCampaignRepo, PgCampaignStore, PgRecipientStore, PgQualityProvider } from '../../src/campaign/store.pg';
import { PgConfirmations } from '../../src/campaign/confirmation.pg';
import { PgDeconnexionNumeroStore } from '../../src/account/deconnexion-numero.pg';
import { runRetrySweep } from '../../src/campaign/retry-sweep';
import { campaignRunJob } from '../../src/campaign/run-job';
import type { MessageSender } from '../../src/campaign/engine';
import type { BulkTarget } from '../../src/crm/contact-store.pg';
import type { SendResult, MarketingParams, TemplateSpec } from '../../src/meta/types';
import { OUTILS, type DepsMcp } from '../../src/mcp/outils';
import { DROITS } from '../../src/offres/offres';
import type { DepsEnvoisAuOui } from '../../src/mise-en-ligne/envois';
import { monter as monterOui } from '../mise-en-ligne-fixtures';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE RÉESSAI D'UNE CAMPAGNE PRÉPARÉE PAR CLAUDE, SUR UNE VRAIE BASE (relecture de la livraison 8d de B10). Le scénario de
 * la relecture : une campagne de Claude part, un numéro non délivrable (131026) échoue ; « Déconnecter le numéro » arrête la
 * campagne (`failed`) avec son attente ; le numéro est reconnecté ; le balayage remet l'échec en attente et enfile le run de
 * la campagne. 🔴 Deux correctifs : (1) `prepare_campaign` pose le rattrapage à toute heure, comme la console heures ouvrées
 * décochées, donc l'échec n'attend plus des jours les heures d'ouverture ; (2) `campaignRunJob` refuse une campagne échouée,
 * donc son attente ne repart jamais. Depuis la relecture de la livraison 9e, le balayage ne la relance même plus
 * (`RENVOI_OUVERT_SQL`). Le vrai `prepare_campaign`, le vrai magasin des campagnes, la vraie déconnexion, le vrai
 * balayage et le vrai job ; seuls Meta (le modèle lu, l'envoi) et la page du oui sont des faux.
 * ⚠️ Ne PAS le lancer en local sur le `DATABASE_URL` du `.env` (la base de production) : la CI ou le banc PGlite.
 */
describe.skipIf(!url)('le réessai d’une campagne préparée par Claude (relecture de la 8d)', () => {
  let pool: Pool;
  let repo: PgCampaignRepo;
  const espaces: string[] = [];
  const outil = OUTILS.find((o) => o.nom === 'prepare_campaign')!;
  const PERSONNE = { userId: 'u-itest-8d', autorisationId: 'aut-itest-8d' };

  /** Un sender qui note à qui il écrit : rien ne doit partir d'une campagne échouée. */
  class SenderQuiNote implements MessageSender {
    readonly appels: string[] = [];
    async sendMarketing(p: MarketingParams): Promise<SendResult> { this.appels.push(String(p.to ?? p.recipient ?? '')); return { messageId: `wamid-${randomUUID()}` }; }
    async sendTemplate(to: string, _tpl: TemplateSpec): Promise<SendResult> { this.appels.push(to); return { messageId: `wamid-${randomUUID()}` }; }
  }

  /** Un espace, son numéro WhatsApp et quatre contacts consentants. */
  async function espace(nom: string): Promise<{ tenantId: string; numero: string; contacts: string[] }> {
    const tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    espaces.push(tenantId);
    const numero = `pn-itest-8d-${randomUUID()}`;
    await relier(tenantId, numero);
    const contacts: string[] = [];
    for (let k = 0; k < 4; k += 1) {
      contacts.push((await pool.query<{ id: string }>(
        `insert into contacts (tenant_id, phone_e164, profile_name, opt_in_status) values ($1, $2, $3, 'opted_in') returning id`,
        [tenantId, `+3361${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, `Contact ${k}`],
      )).rows[0]!.id);
    }
    return { tenantId, numero, contacts };
  }

  /** Le numéro de l'espace, relié (ou reconnecté après « Déconnecter le numéro »). */
  async function relier(tenantId: string, numero: string): Promise<void> {
    const waba = `waba-${numero}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest') on conflict (id) do nothing`, [waba, tenantId]);
    await pool.query(
      `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ($1, $2, $3, '+33 6 00 00 00 00', 'CONNECTED')`,
      [numero, tenantId, waba],
    );
  }

  /**
   * Le câblage de `prepare_campaign` : le VRAI magasin des campagnes (création, état relu, aperçu, numéros) et les vraies
   * confirmations ; faux seulement le modèle lu chez Meta (approuvé, sans variable), l'offre (Pro) et la page du oui.
   */
  function depsDeLOutil(): DepsMcp {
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
      getWorkflowGraph: async () => null,
      offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      agents: { byId: async () => null },
    };
    const d = {
      offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
      inbox: { contactIdsDesConversations: async () => [] },
      champs: { list: async () => [] },
      contacts: { contactIdsForTarget: parIds },
      // `prepare_campaign` lit la marque « document par destinataire » du modèle (lot C du plan du 2026-12-18).
      modeles: { modeles: { indices: { get: async () => [] } }, lister: async () => [] },
      campagnes: {
        route,
        modeles: { lireModele: async () => ({ statut: 'approuve', categorie: 'utility', variables: 0 }), repo },
        confirmations: new PgConfirmations(pool),
      },
    } as unknown as DepsMcp;
    const oui = monterOui({ envois: { campagnes: route, suppression: {} } as unknown as DepsEnvoisAuOui });
    (d as unknown as { misesEnLigne: unknown }).misesEnLigne = oui.deps;
    return d;
  }

  /** La campagne préparée par Claude, partie en partie : le premier contact a échoué en 131026, les autres attendent. */
  async function campagneDeClaudeEnCours(tenantId: string, contacts: string[]): Promise<string> {
    const r = (await outil.executer(depsDeLOutil(), tenantId, { template_name: 'promo', template_language: 'fr', contact_ids: contacts }, PERSONNE)) as { campaign_id: string };
    await pool.query(`update campaigns set status = 'running' where id = $1`, [r.campaign_id]);
    await pool.query(
      `update campaign_recipients set status = 'failed', error_code = 131026, sent_at = now() where campaign_id = $1 and contact_id = $2`,
      [r.campaign_id, contacts[0]],
    );
    return r.campaign_id;
  }

  /** Le balayage de relance, sur le vrai magasin, borné à l'espace du test (la base de la CI en porte d'autres). */
  async function balayer(tenantId: string, fenetreOuverte: boolean): Promise<{ retried: number; enfiles: string[] }> {
    const enfiles: string[] = [];
    const deLEspace = <T extends { tenantId: string }>(xs: T[]): T[] => xs.filter((x) => x.tenantId === tenantId);
    const bilan = await runRetrySweep({
      // Hors de la fenêtre du matin : seul le 131026 est en jeu (la relance d'un 131049 a son banc, `relance-131049`).
      isMorningWindow: () => false,
      list131049: async () => [],
      repo: {
        listRetry131026: async () => deLEspace(await repo.listRetry131026()),
        listRetry131026SecondFail: async () => deLEspace(await repo.listRetry131026SecondFail()),
        resetForRetry: (id, lu) => repo.resetForRetry(id, lu),
        markUnreachableDone: (id) => repo.markUnreachableDone(id),
        listCandidatsBascule: async () => deLEspace(await repo.listCandidatsBascule()),
        basculerEtage: (id, rang) => repo.basculerEtage(id, rang),
      },
      enqueueRun: async (id) => { enfiles.push(id); },
      flagUnreachable: async () => {},
      noterJoignabilite: async () => {},
      fenetreOuverte: async () => fenetreOuverte,
    });
    return { retried: bilan.retried, enfiles };
  }

  const statutsDesDestinataires = async (campaignId: string): Promise<string[]> => (await pool.query<{ status: string }>(
    `select status from campaign_recipients where campaign_id = $1 order by status`, [campaignId],
  )).rows.map((r) => r.status);

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    repo = new PgCampaignRepo(pool);
  });

  afterAll(async () => {
    for (const t of espaces) {
      await pool.query('delete from campaigns where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from contacts where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from phone_numbers where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from waba where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from tenants where id = $1', [t]).catch(() => {});
    }
    await pool.end().catch(() => {});
  });

  it('🔴 (1) la campagne porte le débit, le réessai et le rattrapage de la console : un numéro non délivrable est réessayé à toute heure', async () => {
    const { tenantId, contacts } = await espace('itest-8d-rattrapage');
    const campagne = await campagneDeClaudeEnCours(tenantId, contacts);
    expect((await pool.query(
      `select rate_per_minute, reessayer, reessai_par_campagne, rattrapage_hors_horaires, business_hours_only from campaigns where id = $1`, [campagne],
    )).rows[0]).toEqual({ rate_per_minute: 60, reessayer: true, reessai_par_campagne: true, rattrapage_hors_horaires: true, business_hours_only: false });
    // Un samedi, un soir : l'espace est fermé, et le réessai part quand même, comme celui d'une campagne de la console.
    expect(await balayer(tenantId, false)).toEqual({ retried: 1, enfiles: [campagne] });
    expect(await statutsDesDestinataires(campagne)).toEqual(['pending', 'pending', 'pending', 'pending']);
  });

  it('🔴 (2) arrêtée par « Déconnecter le numéro » : le réessai ne la relance plus, et un run qui l’atteindrait n’envoie rien de son attente', async () => {
    const { tenantId, numero, contacts } = await espace('itest-8d-deconnexion');
    const campagne = await campagneDeClaudeEnCours(tenantId, contacts);
    // Le soir même, l'administrateur déconnecte le numéro : la campagne est arrêtée pour de bon, avec son attente.
    expect(await new PgDeconnexionNumeroStore(pool).detacher(tenantId)).toMatchObject({ campagnesArretees: 1 });
    expect((await pool.query(`select status from campaigns where id = $1`, [campagne])).rows[0]).toEqual({ status: 'failed' });
    // Il le reconnecte ; le balayage ne relance plus rien d'une campagne échouée (relecture de la livraison 9e de B10,
    // `RENVOI_OUVERT_SQL`) : son échec reste en échec, au lieu d'être remis dans une attente d'où rien ne part.
    await relier(tenantId, numero);
    expect(await balayer(tenantId, true)).toEqual({ retried: 0, enfiles: [] });
    // Un run enfilé par un autre chemin, par le vrai job : la campagne échouée ne repart pas (R2 de la 8d).
    const sender = new SenderQuiNote();
    const rapport = await campaignRunJob({ campaignId: campagne }, {
      repo: { getCampaign: (id) => repo.getCampaign(id) },
      senderFor: async () => sender,
      recipients: new PgRecipientStore(pool),
      campaigns: new PgCampaignStore(pool),
      quality: new PgQualityProvider(pool),
      numerosDelies: { pauserCampagne: async () => false },
    });
    expect(rapport).toMatchObject({ sent: 0, reason: 'campagne échouée' });
    expect(sender.appels).toEqual([]);
    expect((await pool.query(`select status from campaigns where id = $1`, [campagne])).rows[0]).toEqual({ status: 'failed' });
    expect(await statutsDesDestinataires(campagne)).toEqual(['failed', 'pending', 'pending', 'pending']);
  });
});
