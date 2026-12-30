import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxStore } from '../../src/inbox/store.pg';

const url = process.env.DATABASE_URL ?? '';

/**
 * RÉTENTION des conversations (PLAN.md 5.2, lot 2).
 *
 * 🔴 POURQUOI EN INTÉGRATION, et pas contre un faux. Ce qui doit être prouvé n'est pas dans le code : ce sont
 * les CASCADES déclarées en base (migrations 0009 et 0027). Supprimer une conversation doit emporter ses
 * messages ET son analyse qualitative, sans une ligne de code applicatif pour le faire. Un faux store
 * rendrait ce qu'on lui fait rendre, et le jour où une cascade manquerait, il resterait du texte libre
 * produit à partir de ce que la personne a raconté, orphelin et invisible.
 *
 * Jamais joué en local (le DATABASE_URL local pointe la PRODUCTION), joué par le job `integration`.
 */
describe.skipIf(!url)('rétention des conversations (Postgres)', () => {
  let pool: Pool;
  let store: PgInboxStore;
  let tenantId: string;
  let vieille = '';
  let recente = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 4 });
    store = new PgInboxStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-retention-conv') returning id`)).rows[0]!.id;

    const conv = async (waId: string, ageJours: number): Promise<string> => (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, last_message_at)
       values ($1, $2, now() - make_interval(days => $3)) returning id`,
      [tenantId, waId, ageJours],
    )).rows[0]!.id;
    vieille = await conv('33600000801', 400); // au-delà d'un an
    recente = await conv('33600000802', 10);

    for (const id of [vieille, recente]) {
      await pool.query(
        `insert into conversation_messages (conversation_id, direction, body) values ($1, 'in', 'je raconte ma vie')`,
        [id],
      );
      await pool.query(
        `insert into conversation_analysis (conversation_id, tenant_id, sentiment, intent, topic, resolved, handled_by,
           exchanges_count, action_suggestion, confidence, justification, llm_provider, llm_model)
         values ($1, $2, 'neutre', 'information', 'un sujet qui identifie la personne', true, 'humain', 2, 'aucune', 0.8,
                 'une justification qui reprend ses mots', 'itest', 'itest')`,
        [id, tenantId],
      );
    }
  });

  afterAll(async () => {
    if (tenantId) await pool.query('delete from tenants where id = $1', [tenantId]);
    await pool.end();
  });

  it('🔴 la conversation périmée part AVEC ses messages et son analyse (cascades en base)', async () => {
    const n = await store.purgeConversationsOlderThan(365);
    expect(n).toBeGreaterThanOrEqual(1);

    expect((await pool.query('select 1 from conversations where id = $1', [vieille])).rowCount).toBe(0);
    expect((await pool.query('select 1 from conversation_messages where conversation_id = $1', [vieille])).rowCount).toBe(0);
    expect((await pool.query('select 1 from conversation_analysis where conversation_id = $1', [vieille])).rowCount).toBe(0);
  });

  it('la conversation RÉCENTE est intacte, elle et tout ce qui la suit', async () => {
    expect((await pool.query('select 1 from conversations where id = $1', [recente])).rowCount).toBe(1);
    expect((await pool.query('select 1 from conversation_messages where conversation_id = $1', [recente])).rowCount).toBe(1);
    expect((await pool.query('select 1 from conversation_analysis where conversation_id = $1', [recente])).rowCount).toBe(1);
  });

  it('🔴 une rétention à 0 DÉSACTIVE la purge, elle n’efface pas tout', async () => {
    // `make_interval(days => 0)` viserait tout ce qui est antérieur à maintenant : sans le test explicite,
    // désactiver la rétention effacerait l'intégralité des conversations de tous les clients.
    const avant = (await pool.query('select count(*)::int as n from conversations where tenant_id = $1', [tenantId])).rows[0]!.n;
    expect(await store.purgeConversationsOlderThan(0)).toBe(0);
    const apres = (await pool.query('select count(*)::int as n from conversations where tenant_id = $1', [tenantId])).rows[0]!.n;
    expect(apres).toBe(avant);
  });

  it('🔴 la RETENTION DE L ESPACE gagne sur le defaut d instance (migration 0155)', async () => {
    // Le responsable de traitement est le CLIENT : quand il a regle une duree, c est la sienne qui
    // s'applique, pas celle de l'instance. Ici l'espace demande 30 jours alors que l'instance en annonce
    // 365 : une conversation de 100 jours doit partir.
    const id = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, last_message_at)
       values ($1, $2, now() - make_interval(days => 100)) returning id`,
      [tenantId, '33600009100'],
    )).rows[0]!.id;
    await pool.query(
      `insert into tenant_settings (tenant_id, conversation_retention_days) values ($1, 30)
       on conflict (tenant_id) do update set conversation_retention_days = 30`,
      [tenantId],
    );
    await store.purgeConversationsOlderThan(365);
    expect((await pool.query('select 1 from conversations where id = $1', [id])).rowCount).toBe(0);
    // ⚠️ ON REND L'ESPACE A SON DEFAUT : ces cas partagent un espace, et laisser 30 jours poses ferait
    // purger, chez le voisin, tout ce qui a plus d'un mois. Un test qui compte sur son successeur pour
    // nettoyer derriere lui n'est plus un test isole, c'est une sequence.
    await pool.query('update tenant_settings set conversation_retention_days = null where tenant_id = $1', [tenantId]);
  });

  it('🔴 un espace a ZERO n est JAMAIS purge, meme quand l instance purge', async () => {
    // Le zero PAR ESPACE desactive cet espace seul. Sans le test sur la valeur effective, il retomberait
    // sur le defaut d'instance et serait purge contre la volonte du client.
    const id = (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, last_message_at)
       values ($1, $2, now() - make_interval(days => 500)) returning id`,
      [tenantId, '33600009200'],
    )).rows[0]!.id;
    await pool.query(
      `insert into tenant_settings (tenant_id, conversation_retention_days) values ($1, 0)
       on conflict (tenant_id) do update set conversation_retention_days = 0`,
      [tenantId],
    );
    await store.purgeConversationsOlderThan(365);
    expect((await pool.query('select 1 from conversations where id = $1', [id])).rowCount).toBe(1);
    /**
     * 🔴 ON REMET L'ESPACE AU DEFAUT **ET** ON EFFACE LA CONVERSATION, et oublier le second a casse le test
     * SUIVANT (CI du 2026-09-17). Ces cas partagent un espace : en laissant derriere lui une conversation
     * de 500 jours que ce test protege volontairement de la purge, il en offrait une de plus a celui qui
     * verifie le bornage par passage. Ce dernier supprimait donc deux conversations dont UNE seule etait
     * a lui, et trouvait deux survivantes la ou il en attendait une.
     *
     * ⚠️ C'est le corollaire (b) du CLAUDE.md pris a l'envers : un test ne doit pas changer le cas que son
     * VOISIN exerce. Et seul le job d'integration pouvait le voir, puisque `npm test` en local n'a pas de
     * base : c'est exactement pour ca qu'on regarde le run apres un push.
     */
    await pool.query('update tenant_settings set conversation_retention_days = null where tenant_id = $1', [tenantId]);
    await pool.query('delete from conversations where id = $1', [id]);
  });
  it('l’effacement est BORNÉ par passage (le balayage repasse)', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      ids.push((await pool.query<{ id: string }>(
        `insert into conversations (tenant_id, wa_id, last_message_at)
         values ($1, $2, now() - make_interval(days => 400)) returning id`,
        [tenantId, `3360000090${i}`],
      )).rows[0]!.id);
    }
    expect(await store.purgeConversationsOlderThan(365, 2)).toBe(2);
    expect((await pool.query('select 1 from conversations where id = any($1::uuid[])', [ids])).rowCount).toBe(1);
    expect(await store.purgeConversationsOlderThan(365, 2)).toBe(1);
  });
});

/**
 * 🔴 LA CONSERVATION DE LA BASE (lot 6, livraison C, migration 0221) : 30 jours, mais seulement 30 jours après l'entrée en
 * Base (la création, la fin du dernier Pro, ou la sortie de l'Entreprise). Avant, la règle d'avant : changer d'offre ne
 * déclenche jamais de purge sur le coup. Une durée d'instance LONGUE (365 jours) pour que seule la règle de la Base
 * puisse effacer une conversation de 40 jours.
 */
describe.skipIf(!url)('rétention des conversations : la Base (Postgres)', () => {
  let pool: Pool;
  const espaces: string[] = [];

  /** Un espace et une conversation de 40 jours ; rend l'identifiant de la conversation. */
  async function espace(nom: string, o: { creeIlYa: number; entreprise?: boolean; quitteIlYa?: number; proFiniIlYa?: number; proVivant?: boolean }): Promise<string> {
    const t = (await pool.query<{ id: string }>(
      `insert into tenants (name, created_at, offre_entreprise, entreprise_quittee_le)
       values ($1, now() - make_interval(days => $2), $3, case when $4::int is null then null else now() - make_interval(days => $4::int) end)
       returning id`,
      [nom, o.creeIlYa, o.entreprise ?? false, o.quitteIlYa ?? null],
    )).rows[0]!.id;
    espaces.push(t);
    if (o.proFiniIlYa !== undefined || o.proVivant) {
      await pool.query(
        `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, fini_le, fin_raison, statut)
         values ($1, $2, 'mois', true, case when $3::int is null then null else now() - make_interval(days => $3::int) end,
                 case when $3::int is null then null else 'resiliation' end, case when $3::int is null then 'actif' else 'resilie' end)`,
        [`sub_itestret${espaces.length}`, t, o.proVivant ? null : o.proFiniIlYa],
      );
    }
    return (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, last_message_at) values ($1, '33600000900', now() - interval '40 days') returning id`,
      [t],
    )).rows[0]!.id;
  }
  const existe = async (id: string) => (await pool.query('select 1 from conversations where id = $1', [id])).rowCount === 1;

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl(), max: 2 });
  });

  afterAll(async () => {
    await pool.query('delete from tenants where id = any($1::uuid[])', [espaces]);
    await pool.end();
  });

  it('🔴 Base depuis plus de 30 jours : la conversation de 40 jours part ; dans la grâce, Pro ou Entreprise : elle reste', async () => {
    const nee = await espace('itest-ret-base-nee', { creeIlYa: 60 });
    const sortieAncienne = await espace('itest-ret-base-sortie-40', { creeIlYa: 400, quitteIlYa: 40 });
    const sortieRecente = await espace('itest-ret-base-sortie-10', { creeIlYa: 400, quitteIlYa: 10 });
    const proFiniAncien = await espace('itest-ret-base-pro-40', { creeIlYa: 400, proFiniIlYa: 40 });
    const proFiniRecent = await espace('itest-ret-base-pro-10', { creeIlYa: 400, proFiniIlYa: 10 });
    const pro = await espace('itest-ret-pro', { creeIlYa: 400, proVivant: true });
    const entreprise = await espace('itest-ret-entreprise', { creeIlYa: 400, entreprise: true });
    await new PgInboxStore(pool).purgeConversationsOlderThan(365, 100_000);
    expect(await existe(nee)).toBe(false);
    expect(await existe(sortieAncienne)).toBe(false);
    expect(await existe(proFiniAncien)).toBe(false);
    expect(await existe(sortieRecente)).toBe(true);
    expect(await existe(proFiniRecent)).toBe(true);
    expect(await existe(pro)).toBe(true);
    expect(await existe(entreprise)).toBe(true);
  });

  it('🔴 comptes : un numéro ajouté ancien garde la grâce de son PRINCIPAL quand celui-ci redescend, et la sienne à son rattachement', async () => {
    const dernier = () => espaces[espaces.length - 1]!;
    // Le principal redescend : son Pro a fini il y a 10 jours. Son numéro ajouté, vieux de 400 jours, n'a aucune date à lui.
    const duPrincipal = await espace('itest-ret-compte-principal', { creeIlYa: 400, proFiniIlYa: 10 });
    const principal = dernier();
    const duNumeroAjoute = await espace('itest-ret-compte-ajoute', { creeIlYa: 400 });
    await pool.query("update tenants set compte_id = $1, compte_ajoute_le = now() - interval '200 days' where id = $2", [principal, dernier()]);
    // Le témoin : un espace seul de 400 jours, en Free depuis toujours.
    const duTemoin = await espace('itest-ret-compte-temoin', { creeIlYa: 400 });
    // Un espace rattaché il y a 5 jours à un compte en Free depuis longtemps : 30 jours de grâce depuis son rattachement.
    const duVieuxCompte = await espace('itest-ret-compte-vieux', { creeIlYa: 400 });
    const vieux = dernier();
    const duRattacheRecent = await espace('itest-ret-compte-recent', { creeIlYa: 400 });
    await pool.query("update tenants set compte_id = $1, compte_ajoute_le = now() - interval '5 days' where id = $2", [vieux, dernier()]);
    await new PgInboxStore(pool).purgeConversationsOlderThan(365, 100_000);
    expect(await existe(duPrincipal)).toBe(true);
    expect(await existe(duNumeroAjoute)).toBe(true);
    expect(await existe(duRattacheRecent)).toBe(true);
    expect(await existe(duTemoin)).toBe(false);
    expect(await existe(duVieuxCompte)).toBe(false);
  });

  it('🔴 spec Business : un Business purge à la durée de sa grille même quand l’instance garde 365 jours ; descendu depuis moins de 30 jours, rien ne part', async () => {
    const dernier = () => espaces[espaces.length - 1]!;
    const business = await espace('itest-ret-business', { creeIlYa: 400 });
    await pool.query('update tenants set offre_business = true where id = $1', [dernier()]);
    const businessSortiEntreprise = await espace('itest-ret-business-ent-5', { creeIlYa: 400, quitteIlYa: 5 });
    await pool.query('update tenants set offre_business = true where id = $1', [dernier()]);
    const proDescendu = await espace('itest-ret-pro-biz-5', { creeIlYa: 400, proVivant: true });
    await pool.query("update tenants set business_quitte_le = now() - interval '5 days' where id = $1", [dernier()]);
    for (const id of [business, businessSortiEntreprise, proDescendu]) {
      await pool.query(`update conversations set last_message_at = now() - interval '100 days' where id = $1`, [id]);
    }
    await new PgInboxStore(pool).purgeConversationsOlderThan(365, 100_000);
    expect(await existe(business)).toBe(false);
    expect(await existe(businessSortiEntreprise)).toBe(true);
    expect(await existe(proDescendu)).toBe(true);
  });

  it('🔴 relecture de A : un Business retiré vers la Free garde ses conversations pendant la grâce, puis la Free purge', async () => {
    // Rouge 1 de la relecture du sous-lot A (2026-10-27) : l'entrée en Free ignorait la sortie du Business, donc un espace
    // créé il y a 400 jours et sorti du Business il y a 5 jours perdait sa conversation de 40 jours au balayage suivant.
    const dernier = () => espaces[espaces.length - 1]!;
    const sortiRecent = await espace('itest-ret-base-biz-5', { creeIlYa: 400 });
    await pool.query("update tenants set business_quitte_le = now() - interval '5 days' where id = $1", [dernier()]);
    const sortiAncien = await espace('itest-ret-base-biz-40', { creeIlYa: 400 });
    await pool.query("update tenants set business_quitte_le = now() - interval '40 days' where id = $1", [dernier()]);
    await new PgInboxStore(pool).purgeConversationsOlderThan(365, 100_000);
    expect(await existe(sortiRecent)).toBe(true);
    expect(await existe(sortiAncien)).toBe(false);
  });

  it('🔴 2026-12-17 : un espace sorti de son essai sans carte garde ses conversations pendant la grâce, puis la Free purge ; un essai qui court ne date rien', async () => {
    // Un essai n'a pas d'abonnement : sans sa fin, un espace créé il y a 400 jours et sorti de son essai il y a 5 jours était
    // « en Free depuis 400 jours », et perdait sa conversation de 40 jours au balayage suivant.
    const dernier = () => espaces[espaces.length - 1]!;
    const essai = (ilYa: number) => pool.query(
      `update tenants set essai_formule = 'pro', essai_debut_le = now() - make_interval(days => $2::int + 14), essai_fin_le = now() - make_interval(days => $2::int) where id = $1`,
      [dernier(), ilYa],
    );
    const sortiRecent = await espace('itest-ret-base-essai-5', { creeIlYa: 400 });
    await essai(5);
    const sortiAncien = await espace('itest-ret-base-essai-40', { creeIlYa: 400 });
    await essai(40);
    await new PgInboxStore(pool).purgeConversationsOlderThan(365, 100_000);
    expect(await existe(sortiRecent)).toBe(true);
    expect(await existe(sortiAncien)).toBe(false);
  });

  it('🔴 relecture de B : un Pro qui revient d’une Free en grâce garde ses conversations, puis la grille du Pro s’applique', async () => {
    // Rouge 2 de la relecture du sous-lot B (2026-10-27) : un premier Pro fini il y a 10 jours (la Free était en grâce, à la
    // durée de l'instance), un second vivant ; la conversation de 70 jours dépasse les 60 du Pro.
    const dernier = () => espaces[espaces.length - 1]!;
    const revenu = await espace('itest-ret-pro-revenu-10', { creeIlYa: 400, proVivant: true });
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, fini_le, fin_raison, statut)
       values ($1, $2, 'mois', true, now() - interval '10 days', 'resiliation', 'resilie')`,
      [`sub_itestretrev${espaces.length}`, dernier()],
    );
    const ancien = await espace('itest-ret-pro-revenu-40', { creeIlYa: 400, proVivant: true });
    await pool.query(
      `insert into abonnements_offre (stripe_subscription_id, tenant_id, periodicite, livemode, fini_le, fin_raison, statut)
       values ($1, $2, 'mois', true, now() - interval '40 days', 'resiliation', 'resilie')`,
      [`sub_itestretanc${espaces.length}`, dernier()],
    );
    for (const id of [revenu, ancien]) {
      await pool.query(`update conversations set last_message_at = now() - interval '70 days' where id = $1`, [id]);
    }
    await new PgInboxStore(pool).purgeConversationsOlderThan(365, 100_000);
    expect(await existe(revenu)).toBe(true);
    expect(await existe(ancien)).toBe(false);
  });

  it('🔴 0367 : la descente due à une agence a sa grâce, chez ses marchands comme dans son propre espace ; un client direct n’en a pas', async () => {
    const dernier = () => espaces[espaces.length - 1]!;
    const agence = async (suspendueIlYa: number | null) => {
      const conversation = await espace('itest-ret-agence', { creeIlYa: 400 });
      const id = (await pool.query<{ id: string }>(
        `insert into agences (tenant_id, nom, suspendue_le) values ($1, 'Agence', now() - make_interval(days => $2::int)) returning id`,
        [dernier(), suspendueIlYa],
      )).rows[0]!.id;
      return { id, conversation };
    };
    const marchand = async (agenceId: string, formule: string, ilYa: number) => {
      const conversation = await espace('itest-ret-marchand', { creeIlYa: 400 });
      await pool.query(
        'update tenants set agence_id = $2, formule_agence = $3, formule_agence_le = now() - make_interval(days => $4) where id = $1',
        [dernier(), agenceId, formule, ilYa],
      );
      return conversation;
    };
    const aJour = await agence(null);
    const suspendue29 = await agence(29);
    const suspendue31 = await agence(31);
    const cas: [string, string, boolean][] = [
      ['Pro vers Free il y a 29 jours', await marchand(aJour.id, 'base', 29), true],
      ['Pro vers Free il y a 31 jours', await marchand(aJour.id, 'base', 31), false],
      ['Pro vers Solo il y a 29 jours', await marchand(aJour.id, 'solo', 29), true],
      ['Pro vers Solo il y a 31 jours', await marchand(aJour.id, 'solo', 31), false],
      ['en Pro, agence à jour', await marchand(aJour.id, 'pro', 300), true],
      ['en Pro, agence suspendue il y a 29 jours', await marchand(suspendue29.id, 'pro', 300), true],
      ['en Pro, agence suspendue il y a 31 jours', await marchand(suspendue31.id, 'pro', 300), false],
      // Son propre espace est en Free depuis la 0384, comme un client direct : aucune descente, donc aucune grâce.
      ['l’espace d’une agence à jour', aJour.conversation, false],
      ['l’espace d’une agence suspendue il y a 29 jours', suspendue29.conversation, true],
      ['l’espace d’une agence suspendue il y a 31 jours', suspendue31.conversation, false],
      ['un client direct en Free depuis 400 jours', await espace('itest-ret-direct', { creeIlYa: 400 }), false],
    ];
    await new PgInboxStore(pool).purgeConversationsOlderThan(365, 100_000);
    for (const [quoi, id, reste] of cas) expect(await existe(id), quoi).toBe(reste);
  });

  it('🔴 J5 : en Base après la grâce, un réglage plus COURT que 30 jours reste respecté ; un réglage « jamais » ne protège plus', async () => {
    const court = await espace('itest-ret-base-court', { creeIlYa: 60 });
    const jamais = await espace('itest-ret-base-jamais', { creeIlYa: 60 });
    const [tCourt, tJamais] = [espaces[espaces.length - 2]!, espaces[espaces.length - 1]!];
    // La conversation de l'espace au réglage court a 10 jours : sous les 30 de la Base, au-delà de ses 7.
    await pool.query(`update conversations set last_message_at = now() - interval '10 days' where id = $1`, [court]);
    await pool.query(
      `insert into tenant_settings (tenant_id, conversation_retention_days, updated_at) values ($1, 7, now()), ($2, 0, now())`,
      [tCourt, tJamais],
    );
    await new PgInboxStore(pool).purgeConversationsOlderThan(365, 100_000);
    expect(await existe(court)).toBe(false);
    expect(await existe(jamais)).toBe(false);
  });
});
