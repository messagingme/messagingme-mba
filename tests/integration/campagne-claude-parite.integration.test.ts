import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCampaignRepo } from '../../src/campaign/store.pg';
import { PgConfirmations } from '../../src/campaign/confirmation.pg';
import { PgContactStore } from '../../src/crm/contact-store.pg';
import { PgTenantSettingsStore } from '../../src/settings/store.pg';
import { PgWorkflowStore } from '../../src/workflow/store.pg';
import { OUTILS, type DepsMcp } from '../../src/mcp/outils';
import { DROITS } from '../../src/offres/offres';
import type { DepsEnvoisAuOui } from '../../src/mise-en-ligne/envois';
import { monter as monterOui } from '../mise-en-ligne-fixtures';

const url = process.env.DATABASE_URL ?? '';

/**
 * LE LOT « PARITÉ DU LOT 1 », LIVRAISON P1, SUR UNE VRAIE BASE (plan `docs/superpowers/plans/2026-12-06-csm-parite-lot1.md`).
 * Le vrai `prepare_campaign`, la vraie cible (le vrai dépôt des contacts, son SQL `buildBulkSelector`), la vraie préparation
 * de la console et le vrai magasin des campagnes ; seuls Meta (le modèle lu) et l'offre sont des faux. Il prouve qu'une
 * audience filtrée de plus de 500 fiches moins des fiches décochées reste UNE campagne, dont la préparation, la page du oui
 * et les destinataires inscrits disent la même chose ; puis que la vraie requête des échecs les atteint tous, page par page.
 * ⚠️ Ne PAS le lancer en local sur le `DATABASE_URL` du `.env` (la base de production) : la CI ou le banc PGlite.
 */
describe.skipIf(!url)('les fiches décochées et les échecs au-delà de 100, sur une vraie base (lot « parité du lot 1 », P1)', () => {
  let pool: Pool;
  let repo: PgCampaignRepo;
  let contacts: PgContactStore;
  let reglages: PgTenantSettingsStore;
  let scenarios: PgWorkflowStore;
  const espaces: string[] = [];
  const prepare = OUTILS.find((o) => o.nom === 'prepare_campaign')!;
  const echecs = OUTILS.find((o) => o.nom === 'list_campaign_failures')!;
  const PERSONNE = { userId: 'u-itest-p1', autorisationId: 'aut-itest-p1' };

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(url) });
    repo = new PgCampaignRepo(pool);
    contacts = new PgContactStore(pool);
    reglages = new PgTenantSettingsStore(pool);
    scenarios = new PgWorkflowStore(pool);
  });

  afterAll(async () => {
    if (espaces.length > 0) await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  interface Espace { tenantId: string; numero: string; contacts: string[] }

  /** Un espace, son numéro WhatsApp et `n` contacts consentants portant l'étiquette `cible-p1`, dans l'ordre de création. */
  async function espace(nom: string, n: number): Promise<Espace> {
    const tenantId = (await pool.query<{ id: string }>('insert into tenants (name) values ($1) returning id', [nom])).rows[0]!.id;
    espaces.push(tenantId);
    const numero = `pn-itest-p1-${randomUUID()}`;
    const waba = `waba-${numero}`;
    await pool.query(`insert into waba (id, tenant_id, name) values ($1, $2, 'itest')`, [waba, tenantId]);
    await pool.query(
      `insert into phone_numbers (id, tenant_id, waba_id, display_phone_number, status) values ($1, $2, $3, '+33 6 00 00 00 00', 'CONNECTED')`,
      [numero, tenantId, waba],
    );
    const prefixe = String(Math.floor(Math.random() * 900) + 100);
    const ids: string[] = [];
    for (let k = 1; k <= n; k += 1) {
      ids.push((await pool.query<{ id: string }>(
        `insert into contacts (tenant_id, phone_e164, profile_name, opt_in_status, tags) values ($1, $2, $3, 'opted_in', array['cible-p1'])
         returning id`,
        [tenantId, `+336${prefixe}${String(k).padStart(5, '0')}`, `Contact ${k}`],
      )).rows[0]!.id);
    }
    return { tenantId, numero, contacts: ids };
  }

  /** La route de la console, sur le VRAI magasin des campagnes et le VRAI dépôt des contacts. */
  function route() {
    return {
      repo,
      contacts,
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

  function deps(): DepsMcp {
    const d = {
      offres: { offreDe: async () => ({ droits: { fonctions: DROITS.pro.fonctions } }) },
      couteux: { consommer: async () => ({ accepte: true, attenteMs: 0 }) },
      inbox: { contactIdsDesConversations: async () => [] },
      champs: { list: async () => [] },
      // Le VRAI dépôt : la cible filtrée, ses exclusions et la vérification qu'elles sont de l'espace passent par son SQL.
      contacts,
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
    (d as unknown as { misesEnLigne: unknown }).misesEnLigne = monterOui({
      envois: { campagnes: route(), horaires: reglages, suppression: {} } as unknown as DepsEnvoisAuOui,
    }).deps;
    return d;
  }

  it('🔴 une audience filtrée de 503 fiches moins trois décochées : UNE campagne, et la préparation, la page du oui et les inscrits disent les mêmes 500', async () => {
    const e = await espace('itest-p1-exclusions', 503);
    const decochees = [e.contacts[0]!, e.contacts[250]!, e.contacts[502]!];
    const r = await prepare.executer(deps(), e.tenantId, {
      tags: ['cible-p1'], exclude_contact_ids: decochees, template_name: 'promo', template_language: 'fr',
    }, PERSONNE) as { campaign_id: string; targeted: number; will_send: number };
    expect([r.targeted, r.will_send]).toEqual([500, 500]);
    const inscrits = (await pool.query<{ contact_id: string }>('select contact_id from campaign_recipients where campaign_id = $1', [r.campaign_id]))
      .rows.map((x) => x.contact_id);
    expect(inscrits).toHaveLength(500);
    expect(inscrits.filter((id) => decochees.includes(id))).toEqual([]);
    expect(new Set(inscrits)).toEqual(new Set(e.contacts.filter((id) => !decochees.includes(id))));
    // La page du oui relit l'état en base : le même nombre, et rien d'autre n'a été créé.
    expect((await repo.etatPourConfirmation(e.tenantId, r.campaign_id))?.recipientCount).toBe(500);
    expect((await pool.query<{ n: number }>('select count(*)::int as n from campaigns where tenant_id = $1', [e.tenantId])).rows[0]!.n).toBe(1);
  });

  it('🔴 une fiche décochée de l’espace mais hors de la cible : la préparation la nomme, elle n’a retiré personne', async () => {
    const e = await espace('itest-p1-hors-cible', 4);
    // Une fiche de l'espace SANS l'étiquette de la cible : la décocher ne retire personne.
    const horsCible = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, profile_name, opt_in_status) values ($1, '+33699999999', 'Homonyme', 'opted_in') returning id`,
      [e.tenantId],
    )).rows[0]!.id;
    const r = await prepare.executer(deps(), e.tenantId, {
      tags: ['cible-p1'], exclude_contact_ids: [e.contacts[0]!, horsCible], template_name: 'promo', template_language: 'fr',
    }, PERSONNE) as { targeted: number; exclude_contact_ids: { left_out: number; not_in_target: string[] } };
    expect(r.targeted).toBe(3);
    expect(r.exclude_contact_ids).toEqual({ left_out: 1, not_in_target: [horsCible] });
  });

  it('🔴 une fiche décochée d’un autre espace est refusée, et rien n’est créé', async () => {
    const a = await espace('itest-p1-ici', 3);
    const b = await espace('itest-p1-ailleurs', 1);
    await expect(prepare.executer(deps(), a.tenantId, {
      tags: ['cible-p1'], exclude_contact_ids: [b.contacts[0]!], template_name: 'promo', template_language: 'fr',
    }, PERSONNE)).rejects.toMatchObject({ code: 'not_found' });
    expect((await pool.query<{ n: number }>('select count(*)::int as n from campaigns where tenant_id = $1', [a.tenantId])).rows[0]!.n).toBe(0);
  });

  it('🔴 les échecs au-delà des 100 premiers, par la vraie requête : tous, page par page, envoi et remise, sans recouvrement ni trou, rien d’un autre espace', async () => {
    const e = await espace('itest-p1-echecs', 260);
    const { campaignId } = await repo.createWithRecipients({
      tenantId: e.tenantId, phoneNumberId: e.numero, name: 'Échecs', category: 'utility', templateName: 'promo', templateLanguage: 'fr', paramMapping: [],
    }, e.contacts.map((id, k) => ({ contactId: id, toE164: `+33611${String(k).padStart(6, '0')}`, resolvedParams: [] })));
    // Un sixième part bien, un sixième part puis échoue à la remise, le reste échoue à l'envoi sur une variable (132000).
    await pool.query(
      `with r as (select id, row_number() over (order by id) as n from campaign_recipients where campaign_id = $1)
       update campaign_recipients c set
         status = case when r.n % 6 in (0, 1) then 'sent' else 'failed' end,
         delivery_status = case when r.n % 6 = 1 then 'failed' else null end,
         delivery_error = case when r.n % 6 = 1 then '131026 non délivrable' else null end,
         error_code = case when r.n % 6 in (0, 1) then null else 132000 end,
         error = case when r.n % 6 in (0, 1) then null else 'variable refusée' end
       from r where c.id = r.id`,
      [campaignId],
    );
    await pool.query(`update campaigns set status = 'completed' where id = $1`, [campaignId]);
    const attendus = (await pool.query<{ id: string }>(
      `select id from campaign_recipients where campaign_id = $1 and (status = 'failed' or delivery_status = 'failed') order by id`, [campaignId],
    )).rows.map((x) => x.id);
    expect(attendus.length).toBeGreaterThan(200);

    const lus: Array<{ recipient_id: string; renvoyable: boolean; delivery_error: string | null }> = [];
    let apres: string | null = null;
    for (let tour = 0; tour < 10; tour += 1) {
      const page = await echecs.executer(deps(), e.tenantId, { campaign_id: campaignId, limit: 100, ...(apres === null ? {} : { after: apres }) }, PERSONNE) as {
        echecs: Array<{ recipient_id: string; renvoyable: boolean; delivery_error: string | null }>; next_after: string | null;
      };
      lus.push(...page.echecs);
      if (page.next_after === null) break;
      apres = page.next_after;
    }
    expect(lus.map((x) => x.recipient_id)).toEqual(attendus);
    // Un échec d'envoi sur une variable se renvoie, un échec de remise non (la règle du bouton de la console).
    expect(new Set(lus.map((x) => `${x.delivery_error === null}:${x.renvoyable}`))).toEqual(new Set(['true:true', 'false:false']));
    // Une campagne d'un autre espace n'existe pas.
    const ailleurs = await espace('itest-p1-echecs-ailleurs', 1);
    await expect(echecs.executer(deps(), ailleurs.tenantId, { campaign_id: campaignId }, PERSONNE)).rejects.toMatchObject({ code: 'not_found' });
  });
});
