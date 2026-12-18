import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCampaignRepo, PgRecipientStore } from '../../src/campaign/store.pg';

/**
 * LE CODE DU PDF PROPRE À UN DESTINATAIRE (`campaign_recipients.document_code`, migration 0364, plan
 * `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`), contre une vraie base : la colonne est NOMMÉE par
 * l'insertion des destinataires de TOUT envoi (un chemin chaud), par la relecture du run et par la purge. Un faux de
 * store ne voit ni une colonne mal nommée ni un `unnest` dont les tableaux ne s'alignent plus.
 *
 * ⚠️ Ne PAS le lancer en local : le `DATABASE_URL` du `.env` local pointe sur une vraie base, et ce fichier crée et
 * supprime des espaces. La CI monte un Postgres jetable pour ça (job `integration`).
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('campaign_recipients.document_code (0364)', () => {
  let pool: Pool;
  let repo: PgCampaignRepo;
  let recipients: PgRecipientStore;
  let tenantId = '';
  let campaignId = '';
  const contacts: string[] = [];

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    repo = new PgCampaignRepo(pool);
    recipients = new PgRecipientStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-document-destinataire') returning id`)).rows[0]!.id;
    for (const tel of ['+33600009301', '+33600009302', '+33600009303']) {
      contacts.push((await pool.query<{ id: string }>(
        `insert into contacts (tenant_id, phone_e164, opt_in_status) values ($1, $2, 'opted_in') returning id`, [tenantId, tel],
      )).rows[0]!.id);
    }
    // Un envoi mêlé : le premier porte un document, le deuxième des variables seules, le troisième rien.
    ({ campaignId } = await repo.createWithRecipients(
      { tenantId, phoneNumberId: 'pn-doc', name: '[API] bon_de_reservation', category: 'utility', templateName: 'bon_de_reservation', templateLanguage: 'fr', paramMapping: [] },
      [
        { contactId: contacts[0]!, toE164: '+33600009301', resolvedParams: ['Marie'], documentCode: 'doc_itest0001' },
        { contactId: contacts[1]!, toE164: '+33600009302', resolvedParams: ['Luc'], variables: { dossier: '4813' } },
        { contactId: contacts[2]!, toE164: '+33600009303', resolvedParams: ['Zoé'] },
      ],
    ));
  });

  afterAll(async () => {
    if (tenantId) {
      await pool.query('delete from campaigns where tenant_id = $1', [tenantId]).catch(() => {});
      await pool.query('delete from contacts where tenant_id = $1', [tenantId]).catch(() => {});
      await pool.query('delete from tenants where id = $1', [tenantId]).catch(() => {});
    }
    await pool.end().catch(() => {});
  });

  it('🔴 l’insertion écrit le code sur SON destinataire, null sur les autres, sans décaler variables ni valeurs', async () => {
    const { rows } = await pool.query<{ to_e164: string; resolved_params: string[]; variables: unknown; document_code: string | null }>(
      'select to_e164, resolved_params, variables, document_code from campaign_recipients where campaign_id = $1 order by to_e164', [campaignId],
    );
    expect(rows).toEqual([
      { to_e164: '+33600009301', resolved_params: ['Marie'], variables: null, document_code: 'doc_itest0001' },
      { to_e164: '+33600009302', resolved_params: ['Luc'], variables: { dossier: '4813' }, document_code: null },
      { to_e164: '+33600009303', resolved_params: ['Zoé'], variables: null, document_code: null },
    ]);
  });

  it('🔴 la lecture du run rend le code au moteur', async () => {
    const lus = await recipients.listPending(campaignId);
    expect(lus.map((r) => [r.toE164, r.documentCode ?? null]).sort()).toEqual([
      ['+33600009301', 'doc_itest0001'], ['+33600009302', null], ['+33600009303', null],
    ]);
  });

  it('🔴 un renvoi (le destinataire remis en attente) repart avec son code : la relecture le rend encore', async () => {
    const id = (await pool.query<{ id: string }>(
      `update campaign_recipients set status = 'failed', error_code = 132012, error = 'refus simulé'
        where campaign_id = $1 and contact_id = $2 returning id`, [campaignId, contacts[0]],
    )).rows[0]!.id;
    await pool.query(`update campaigns set status = 'running' where id = $1`, [campaignId]);
    expect(await repo.resetRecipientForRetry(tenantId, campaignId, id)).toEqual({ result: 'queued', campaignId });
    const relu = (await recipients.listPending(campaignId)).find((r) => r.id === id);
    expect(relu).toMatchObject({ status: 'pending', documentCode: 'doc_itest0001' });
  });
});
