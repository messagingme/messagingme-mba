import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgCampaignRepo, type AutoRetryRecipient } from '../../src/campaign/store.pg';
import { PgTenantSettingsStore } from '../../src/settings/store.pg';
import { matinDansLeFuseau, runRetrySweep } from '../../src/campaign/retry-sweep';
import { renvoiOuvert } from '../../src/campaign/renvoi';

const url = process.env.DATABASE_URL ?? '';

/**
 * LA RELANCE D'UN ENVOI BLOQUÉ PAR UNE LIMITE DE META (131049), SUR UNE VRAIE BASE (livraison 9e de B10, et sa relecture).
 *
 * Elle n'avait jamais lieu : le worker lisait l'heure de Paris en `fr-FR` (« 10 h », `NaN`), donc la fenêtre du matin
 * n'était jamais vraie, et les tests l'injectaient vraie. Réparée, elle relancerait tout l'arriéré : `listRetry131049`
 * n'avait aucune borne d'âge. Ici, la VRAIE requête et le VRAI balayage, avec la VRAIE fenêtre du matin
 * (`matinDansLeFuseau`) dans le fuseau que le vrai magasin des réglages rend pour l'espace (`horairesEffectifs`, comme le
 * worker), à des instants donnés, jamais l'horloge : un 131049 de la veille est relancé le matin et pas le soir ; un
 * échec de plus de 72 heures ne l'est jamais, et sa ligne ne change pas ; un déjà relancé ne repart pas ; un trop récent
 * attend le matin suivant ; un espace en Martinique a SON matin. Puis la relecture : les relances ne visent qu'une
 * campagne en cours ou terminée hors fil de l'eau (`RENVOI_OUVERT_SQL`, la règle du renvoi), la remise relit son budget,
 * et le contrat de l'index qui sert la requête, que la borne d'âge ne touche pas.
 * ⚠️ Ne PAS le lancer en local sur le `DATABASE_URL` du `.env` (la base de production) : la CI ou le banc PGlite.
 */
describe.skipIf(!url)('la relance d’un 131049 : la fenêtre du matin de l’espace, la borne d’âge et le statut de la campagne (livraison 9e de B10)', () => {
  const HEURE = 3_600_000;
  /** Un jeudi, 10 h à Paris (heure d'hiver), 5 h en Martinique : l'instant du balayage du matin. */
  const MATIN = Date.UTC(2026, 11, 3, 9, 0, 0);
  /** Le même jeudi, 19 h à Paris : hors de la fenêtre. */
  const SOIR = Date.UTC(2026, 11, 3, 18, 0, 0);
  /** L'âge de chaque échec au balayage du matin, et s'il a déjà consommé sa relance. */
  const CAS = {
    veille: { age: 25 * HEURE, relances: 0 },
    borne_72_heures: { age: 72 * HEURE, relances: 0 },
    juste_au_dela: { age: 72 * HEURE + 1000, relances: 0 },
    trop_vieux: { age: 4 * 24 * HEURE, relances: 0 },
    deja_relance: { age: 25 * HEURE, relances: 1 },
    trop_recent: { age: 23 * HEURE, relances: 0 },
    borne_24_heures: { age: 24 * HEURE, relances: 0 },
  } as const;
  type Cas = keyof typeof CAS;

  let pool: Pool;
  let repo: PgCampaignRepo;
  let reglages: PgTenantSettingsStore;
  const espaces: string[] = [];
  /** L'espace de Paris (sans ligne de réglages : le fuseau du serveur), sa campagne en cours, et ses destinataires. */
  let paris = '';
  let campagne = '';
  const destinataire = new Map<Cas, string>();
  const casDe = new Map<string, Cas>();
  let telephones = 0;

  /** Un espace, et son fuseau s'il en règle un (sinon celui du serveur, `Europe/Paris`). */
  async function espace(nom: string, fuseau?: string): Promise<string> {
    const tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ($1) returning id`, [nom])).rows[0]!.id;
    espaces.push(tenantId);
    if (fuseau !== undefined) await pool.query(`insert into tenant_settings (tenant_id, timezone) values ($1, $2)`, [tenantId, fuseau]);
    return tenantId;
  }

  /**
   * Une campagne qui réessaie, avec le rattrapage à toute heure (seuls la fenêtre du matin, l'âge et le statut sont en
   * jeu), à son statut ; au fil de l'eau (un webhook) ou à repli (un second étage) sur demande.
   */
  async function campagneDe(tenantId: string, statut: string, o: { webhook?: boolean; repli?: boolean } = {}): Promise<string> {
    const id = await repo.insertCampaign({
      tenantId, phoneNumberId: `pn-itest-131049-${randomUUID()}`, name: `relance 131049 ${statut}`, category: 'marketing',
      templateName: 'promo', templateLanguage: 'fr', paramMapping: [], reessayer: true, rattrapageHorsHoraires: true,
    });
    if (o.repli) await pool.query(`insert into campaign_etages (campaign_id, rang, canal) values ($1, 2, 'rcs')`, [id]);
    const webhook = o.webhook
      ? (await pool.query<{ id: string }>(
        `insert into webhooks (tenant_id, name, code) values ($1, 'itest 131049', $2) returning id`, [tenantId, randomUUID().replace(/-/g, '')],
      )).rows[0]!.id
      : null;
    await pool.query(`update campaigns set status = $2, webhook_id = $3 where id = $1`, [id, statut, webhook]);
    return id;
  }

  /** Un destinataire en échec, signalé par l'accusé de Meta, `age` avant l'instant `depuis`, à son budget consommé. */
  async function echec(tenantId: string, campaignId: string, o: { code: number; age: number; relances?: number; depuis?: number }): Promise<string> {
    telephones += 1;
    const toE164 = `+3361100${String(telephones).padStart(4, '0')}`;
    const contactId = (await pool.query<{ id: string }>(
      `insert into contacts (tenant_id, phone_e164, opt_in_status) values ($1, $2, 'opted_in') returning id`, [tenantId, toE164],
    )).rows[0]!.id;
    await repo.insertRecipients(campaignId, [{ contactId, toE164, resolvedParams: [] }]);
    return (await pool.query<{ id: string }>(
      `update campaign_recipients
          set status = 'sent', delivery_status = 'failed', error_code = $3, retry_count = $4,
              sent_at = to_timestamp($5::double precision / 1000.0) - interval '1 minute',
              delivery_updated_at = to_timestamp($5::double precision / 1000.0)
        where campaign_id = $1 and contact_id = $2
        returning id`,
      [campaignId, contactId, o.code, o.relances ?? 0, (o.depuis ?? MATIN) - o.age],
    )).rows[0]!.id;
  }

  const deCesEspaces = (tenants: string[]) => <T extends { tenantId: string }>(xs: T[]): T[] => xs.filter((x) => tenants.includes(x.tenantId));
  const noms = (xs: AutoRetryRecipient[]): string[] => xs.map((x) => casDe.get(x.id) ?? x.id).sort();

  /**
   * Le balayage, sur le vrai dépôt et la vraie fenêtre du matin dans le fuseau que le vrai magasin des réglages rend pour
   * l'espace (le câblage du worker), à l'instant donné ; borné aux espaces nommés.
   */
  async function balayer(instant: number, tenants: string[]): Promise<{ retried: number; enfiles: string[] }> {
    const ici = deCesEspaces(tenants);
    const enfiles: string[] = [];
    const bilan = await runRetrySweep({
      isMorningWindow: async (t) => matinDansLeFuseau(new Date(instant), (await reglages.horairesEffectifs(t)).timezone),
      list131049: async () => ici(await repo.listRetry131049(instant)),
      repo: {
        listRetry131026: async () => ici(await repo.listRetry131026()),
        listRetry131026SecondFail: async () => ici(await repo.listRetry131026SecondFail()),
        resetForRetry: (id, lu) => repo.resetForRetry(id, lu),
        markUnreachableDone: (id) => repo.markUnreachableDone(id),
        listCandidatsBascule: async () => ici(await repo.listCandidatsBascule()),
        basculerEtage: (id, rang) => repo.basculerEtage(id, rang),
      },
      enqueueRun: async (id) => { enfiles.push(id); },
      flagUnreachable: async () => {},
      noterJoignabilite: async () => {},
      fenetreOuverte: async () => true,
    });
    return { retried: bilan.retried, enfiles };
  }

  /** La ligne d'un destinataire telle qu'elle est en base. */
  const ligne = async (id: string): Promise<Record<string, unknown>> => (await pool.query(
    `select status, delivery_status, error_code, retry_count, retried_at, delivery_updated_at from campaign_recipients where id = $1`, [id],
  )).rows[0]!;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    repo = new PgCampaignRepo(pool);
    reglages = new PgTenantSettingsStore(pool);
    paris = await espace('itest-relance-131049-paris');
    campagne = await campagneDe(paris, 'running');
    for (const nom of Object.keys(CAS) as Cas[]) {
      const id = await echec(paris, campagne, { code: 131049, age: CAS[nom].age, relances: CAS[nom].relances });
      destinataire.set(nom, id);
      casDe.set(id, nom);
    }
  });

  afterAll(async () => {
    for (const t of espaces) {
      await pool.query('delete from campaigns where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from webhooks where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from contacts where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from tenant_settings where tenant_id = $1', [t]).catch(() => {});
      await pool.query('delete from tenants where id = $1', [t]).catch(() => {});
    }
    await pool.end().catch(() => {});
  });

  it('🔴 la vraie requête : un échec de la veille jusqu’à 72 heures est listé ; ni un plus vieux, ni un déjà relancé, ni un de moins de 24 heures', async () => {
    expect(noms(deCesEspaces([paris])(await repo.listRetry131049(MATIN)))).toEqual(['borne_72_heures', 'veille']);
  });

  it('🔴 le balayage, par la vraie fenêtre du matin : rien le soir ; le matin, la veille relancée ; jamais un trop vieux, dont la ligne ne change pas', async () => {
    const avant = await ligne(destinataire.get('trop_vieux')!);
    // Le soir : la fenêtre du matin est fermée, rien ne part, même un échec relançable.
    expect(await balayer(SOIR, [paris])).toEqual({ retried: 0, enfiles: [] });
    expect(await ligne(destinataire.get('veille')!)).toMatchObject({ status: 'sent', delivery_status: 'failed', retry_count: 0 });
    // Le matin : la veille et la borne des 72 heures sont relancées, une fois chacune.
    expect(await balayer(MATIN, [paris])).toEqual({ retried: 2, enfiles: [campagne, campagne] });
    for (const cas of ['veille', 'borne_72_heures'] as const) {
      expect(await ligne(destinataire.get(cas)!), cas).toMatchObject({ status: 'pending', delivery_status: null, error_code: null, retry_count: 1 });
    }
    // Le trop vieux : sa ligne ne change pas, en échec avec son code, sa relance jamais consommée.
    expect(await ligne(destinataire.get('trop_vieux')!)).toEqual(avant);
    expect(avant).toMatchObject({ status: 'sent', delivery_status: 'failed', error_code: 131049, retry_count: 0, retried_at: null });
    // Le matin suivant : les deux qui n'avaient pas leurs 24 heures partent ; le reste, jamais.
    expect(await balayer(MATIN + 24 * HEURE, [paris])).toEqual({ retried: 2, enfiles: [campagne, campagne] });
    for (const cas of ['trop_recent', 'borne_24_heures'] as const) expect(await ligne(destinataire.get(cas)!), cas).toMatchObject({ status: 'pending', retry_count: 1 });
    for (const cas of ['juste_au_dela', 'trop_vieux', 'deja_relance'] as const) {
      expect(await ligne(destinataire.get(cas)!), cas).toMatchObject({ status: 'sent', delivery_status: 'failed', error_code: 131049 });
    }
    // Et le matin d'après : plus rien.
    expect(await balayer(MATIN + 48 * HEURE, [paris])).toEqual({ retried: 0, enfiles: [] });
  });

  it('🔴 un espace en Martinique a son matin : à 10 h de Paris il y est 5 h, rien ne part ; à 9 h chez lui, son 131049 part', async () => {
    const martinique = await espace('itest-relance-131049-martinique', 'America/Martinique');
    const sienne = await campagneDe(martinique, 'running');
    const id = await echec(martinique, sienne, { code: 131049, age: 25 * HEURE });
    expect(await balayer(MATIN, [martinique])).toEqual({ retried: 0, enfiles: [] });
    expect(await ligne(id)).toMatchObject({ status: 'sent', delivery_status: 'failed', retry_count: 0 });
    expect(await balayer(MATIN + 4 * HEURE, [martinique])).toEqual({ retried: 1, enfiles: [sienne] });
    expect(await ligne(id)).toMatchObject({ status: 'pending', retry_count: 1 });
  });

  it('🔴 les relances ne visent qu’une campagne en cours ou terminée hors fil de l’eau, la règle du renvoi ; le verdict d’un second échec, toutes', async () => {
    const tenant = await espace('itest-relance-131049-statuts');
    const STATUTS: Array<{ nom: string; statut: string; webhook?: boolean }> = [
      { nom: 'en cours', statut: 'running' },
      { nom: 'terminée', statut: 'completed' },
      { nom: 'fil de l’eau arrêté', statut: 'completed', webhook: true },
      { nom: 'programmée', statut: 'scheduled' },
      { nom: 'en pause', statut: 'paused' },
      { nom: 'échouée', statut: 'failed' },
      { nom: 'brouillon', statut: 'draft' },
    ];
    const nomDe = new Map<string, string>();
    for (const s of STATUTS) {
      const simple = await campagneDe(tenant, s.statut, { webhook: s.webhook });
      const aRepli = await campagneDe(tenant, s.statut, { webhook: s.webhook, repli: true });
      for (const id of [
        await echec(tenant, simple, { code: 131049, age: 25 * HEURE }),
        await echec(tenant, simple, { code: 131026, age: HEURE }),
        await echec(tenant, simple, { code: 131026, age: HEURE, relances: 1 }),
        await echec(tenant, aRepli, { code: 131026, age: HEURE }),
      ]) nomDe.set(id, s.nom);
    }
    const ici = deCesEspaces([tenant]);
    const statuts = (xs: Array<{ id: string }>): string[] => xs.map((x) => nomDe.get(x.id)!).sort();
    // La règle en TypeScript, statut par statut : la même que celle du SQL.
    const ouverts = STATUTS.filter((s) => renvoiOuvert(s.statut, s.webhook ? 'un-webhook' : null)).map((s) => s.nom).sort();
    expect(ouverts).toEqual(['en cours', 'terminée']);
    expect(statuts(ici(await repo.listRetry131049(MATIN)))).toEqual(ouverts);
    expect(statuts(ici(await repo.listRetry131026()))).toEqual(ouverts);
    expect(statuts(ici(await repo.listCandidatsBascule()))).toEqual(ouverts);
    // Le second échec n'envoie rien : son verdict s'écrit quelle que soit la campagne.
    expect(statuts(ici(await repo.listRetry131026SecondFail()))).toEqual(STATUTS.map((s) => s.nom).sort());
    // Et le balayage du matin ne relance qu'elles : leurs 131049, leurs 131026 et leurs bascules, deux de chaque.
    const bilan = await balayer(MATIN, [tenant]);
    expect(bilan.retried).toBe(4);
    expect(bilan.enfiles).toHaveLength(6);
  });

  it('🔴 la remise relit le budget qu’elle a lu : deux remises de la même ligne n’en passent qu’une, et une remise périmée aucune', async () => {
    const tenant = await espace('itest-relance-131049-budget');
    const sienne = await campagneDe(tenant, 'running');
    const id = await echec(tenant, sienne, { code: 131026, age: HEURE });
    const lu = (await repo.listRetry131026()).find((r) => r.id === id)!;
    expect(lu.retryCount).toBe(0);
    // Deux tours qui se chevauchent, la même ligne lue par les deux : une seule remise passe.
    const remises = await Promise.all([repo.resetForRetry(id, lu.retryCount), repo.resetForRetry(id, lu.retryCount)]);
    expect(remises.filter(Boolean)).toHaveLength(1);
    // La relance repart et échoue de nouveau : le second échec, budget consommé.
    await pool.query(`update campaign_recipients set status = 'sent', delivery_status = 'failed', error_code = 131026 where id = $1`, [id]);
    // 🔴 Un tour qui l'avait lue AVANT la première remise (budget 0) arrive maintenant : la ligne est de nouveau en échec,
    // seul le budget relu l'arrête. Sans lui, un second réessai pour un budget d'un.
    expect(await repo.resetForRetry(id, lu.retryCount)).toBe(false);
    expect(await ligne(id)).toMatchObject({ status: 'sent', delivery_status: 'failed', error_code: 131026, retry_count: 1 });
    expect((await repo.listRetry131026SecondFail()).map((r) => r.id)).toContain(id);
  });

  it('🔴 l’index partiel du code d’erreur sert la clause du code : la borne d’âge n’en touche pas le contrat', async () => {
    // De quoi rendre un balayage de la table plus cher que l'index : 2 000 destinataires sans erreur, dans l'espace du test.
    await pool.query(
      `insert into contacts (tenant_id, phone_e164, opt_in_status)
       select $1, '+3371' || lpad(i::text, 7, '0'), 'opted_in' from generate_series(1, 2000) i`,
      [paris],
    );
    await pool.query(
      `insert into campaign_recipients (campaign_id, contact_id, to_e164, status)
       select $1, k.id, k.phone_e164, 'sent' from contacts k where k.tenant_id = $2 and k.phone_e164 like '+3371%'`,
      [campagne, paris],
    );
    await pool.query('analyze campaign_recipients');
    // La requête telle que le dépôt l'écrit, relevée au passage (jamais une copie) : le texte et ses paramètres.
    const vues: Array<{ text: string; values: unknown[] }> = [];
    const espion = { query: (text: string, values: unknown[]) => { vues.push({ text, values }); return pool.query(text, values); } };
    await new PgCampaignRepo(espion as unknown as Pool).listRetry131049(MATIN);
    expect(vues).toHaveLength(1);
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('set local enable_seqscan = off');
      const plan = (await client.query<{ 'QUERY PLAN': string }>(`explain ${vues[0]!.text}`, vues[0]!.values)).rows.map((r) => r['QUERY PLAN']).join('\n');
      // L'index porte la condition `error_code = 131049`, la borne d'âge reste un filtre. Le nom seul ne suffit pas :
      // une clause que le prédicat implique encore sans que l'index la serve (`error_code + 0 = 131049`) le garde au plan,
      // balayé en entier (mesuré au banc, la mutation restait verte sur le seul nom).
      expect(plan).toMatch(/(?:Index Scan using|Bitmap Index Scan on) campaign_recipients_error_code_idx[^\n]*\n\s*Index Cond: \(error_code = 131049\)/);
    } finally {
      await client.query('rollback');
      client.release();
    }
  });
});
