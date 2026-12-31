import '../../src/charger-env';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { pgSsl } from '../../src/db/ssl';
import { PgInboxStore } from '../../src/inbox/store.pg';
import { PgUserStore } from '../../src/user/store.pg';
import { PgEquipeStore } from '../../src/stats/equipe.pg';
import { addDays, todayParis } from '../../src/stats/range';
import type { LectureEquipe } from '../../src/stats/equipe';

/**
 * QUANTITATIF > TEAM PERFORMANCE : ce que la base rend comme PRISES EN CHARGE (`PgEquipeStore.lire`).
 *
 * 🔴 CE QUE CES TESTS PROTÈGENT, ET QU'AUCUN TEST UNITAIRE NE VOIT : la définition d'une prise en charge est écrite en SQL
 * (le recouvrement d'une demande et d'un intervalle d'affectation, son début au moment où le client attend CETTE personne,
 * sa réponse à elle seule, et ce qui y met fin). Le journal et les messages sont posés à des instants explicites, en
 * minutes depuis `BASE` : les enchaînements se lisent, et rien ne dépend de la vitesse du poste. Un dernier cas passe par
 * le vrai dépôt de l'Inbox, pour prouver que ce qu'il écrit est bien ce que la lecture attend.
 *
 * ⚠️ Ne PAS le lancer en local contre le `DATABASE_URL` du `.env` : ce fichier crée et supprime des tenants. La CI monte
 * un Postgres jetable, migré juste avant : la date d'application de 0194, borne basse de toute demande, le précède.
 */
const url = process.env.DATABASE_URL ?? '';

describe.skipIf(!url)('les prises en charge du Quantitatif > Team performance', () => {
  let pool: Pool;
  let inbox: PgInboxStore;
  let equipe: PgEquipeStore;
  let tenantId = '';
  let autreTenantId = '';
  let marie = '';
  let jean = '';
  let etranger = '';
  /** La minute zéro : après la migration, et dans la période. */
  let BASE = 0;
  const a = (minute: number): Date => new Date(BASE + minute * 60_000);
  const periode = () => ({ from: addDays(todayParis(), -1), to: addDays(todayParis(), 2) });
  const passee = () => ({ from: addDays(todayParis(), -5), to: addDays(todayParis(), -4) });

  const membre = async (tenant: string, email: string, nom: string) => (await pool.query<{ id: string }>(
    `insert into users (tenant_id, email, name, password_hash, role) values ($1, $2, $3, 'x', 'agent') returning id`, [tenant, email, nom],
  )).rows[0]!.id;
  const nom = (n: string, userId: string) => ({ genre: 'collaborateur', userId, nom: n });

  let seq = 0;
  /** Une conversation vide : ses messages et son journal sont posés par chaque cas. */
  const conversation = async (tenant = tenantId, isTest = false): Promise<string> => {
    seq += 1;
    return (await pool.query<{ id: string }>(
      `insert into conversations (tenant_id, wa_id, is_test) values ($1, $2, $3) returning id`,
      [tenant, `3361000${String(seq).padStart(4, '0')}`, isTest],
    )).rows[0]!.id;
  };
  const evenement = (id: string, minute: number, type: string, o: { cible?: string; cause?: string; tenant?: string } = {}) => pool.query(
    `insert into conversation_evenements (tenant_id, conversation_id, type, cible_id, cause, at) values ($1, $2, $3, $4, $5, $6)`,
    [o.tenant ?? tenantId, id, type, o.cible ?? null, o.cause ?? 'automatique : test', a(minute)],
  );
  const message = (id: string, minute: number, direction: 'in' | 'out', origin: string | null, auteur: string | null = null, type = 'text') => pool.query(
    `insert into conversation_messages (conversation_id, direction, type, body, origin, sender_user_id, created_at) values ($1, $2, $3, 'x', $4, $5, $6)`,
    [id, direction, type, origin, auteur, a(minute)],
  );
  const client = (id: string, minute: number) => message(id, minute, 'in', null);
  const repond = (id: string, minute: number, qui: string | null) => message(id, minute, 'out', 'humain', qui);
  /** Le client écrit à la minute 0, un robot passe la main à la minute 1. */
  const demande = async (tenant = tenantId, isTest = false): Promise<string> => {
    const id = await conversation(tenant, isTest);
    await client(id, 0);
    await evenement(id, 1, 'escaladee', { tenant });
    return id;
  };

  const lire = (tenant = tenantId, p = periode()): Promise<LectureEquipe> => equipe.lire(tenant, p);
  const prisesDe = async (id: string) => (await lire()).prises.filter((p) => p.conversationId === id);
  const minutes = (d: Date | null) => (d === null ? null : (d.getTime() - BASE) / 60_000);
  /** Une prise en charge, ses instants relus en minutes. */
  const vues = async (id: string) => (await prisesDe(id)).map((p) => ({
    qui: p.personne.genre === 'collaborateur' ? p.personne.nom : p.personne.genre, origine: p.origine, debut: minutes(p.debutLe),
    repondu: minutes(p.reponduLe), fin: p.fin === null ? null : [minutes(p.fin.le), p.fin.genre],
    attentes: p.attentes.map((x) => [minutes(x.du), minutes(x.au)]),
  }));

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, ssl: pgSsl() });
    inbox = new PgInboxStore(pool);
    equipe = new PgEquipeStore(pool);
    tenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-equipe') returning id`)).rows[0]!.id;
    autreTenantId = (await pool.query<{ id: string }>(`insert into tenants (name) values ('itest-equipe-autre') returning id`)).rows[0]!.id;
    marie = await membre(tenantId, 'marie@equipe.itest', 'Marie');
    jean = await membre(tenantId, 'jean@equipe.itest', 'Jean');
    etranger = await membre(autreTenantId, 'paul@equipe.itest', 'Paul');
    BASE = Date.now() + 60_000;
  });
  afterAll(async () => {
    for (const t of [tenantId, autreTenantId]) if (t) await pool.query('delete from tenants where id = $1', [t]);
    await pool.end();
  });
  beforeEach(async () => {
    for (const t of [tenantId, autreTenantId]) await pool.query('delete from conversations where tenant_id = $1', [t]);
  });

  describe('le début et la réponse', () => {
    it('🔴 demande ouverte puis affectée : `affectee`, le chrono part à l’affectation si le client attend déjà', async () => {
      const id = await demande();
      await evenement(id, 5, 'assignee', { cible: marie });
      await repond(id, 8, marie);
      await repond(id, 9, marie);
      await evenement(id, 20, 'traitee');
      expect(await vues(id)).toEqual([{ qui: 'Marie', origine: 'affectee', debut: 5, repondu: 8, fin: [20, 'traitee'], attentes: [] }]);
      const [p] = await prisesDe(id);
      expect(p).toMatchObject({ personne: nom('Marie', marie), dansLaPeriode: true });
    });

    it('🔴 une demande s’ouvre sur une conversation déjà à la personne : `revenue`, le chrono part à l’ouverture', async () => {
      const id = await conversation();
      await evenement(id, 0, 'assignee', { cible: marie });
      await client(id, 10);
      await evenement(id, 11, 'escaladee');
      expect(await vues(id)).toEqual([{ qui: 'Marie', origine: 'revenue', debut: 11, repondu: null, fin: null, attentes: [] }]);
    });

    it('🔴 une affectation d’AVANT la mesure compte encore : la personne a la conversation quand la demande s’ouvre', async () => {
      const { mesureDepuis } = await lire();
      expect(mesureDepuis).toBeInstanceOf(Date);
      const id = await conversation();
      await pool.query(
        `insert into conversation_evenements (tenant_id, conversation_id, type, cible_id, cause, at) values ($1, $2, 'assignee', $3, 'x', $4::timestamptz - interval '30 days')`,
        [tenantId, id, marie, mesureDepuis],
      );
      await client(id, 10);
      await evenement(id, 11, 'escaladee');
      expect(await vues(id)).toMatchObject([{ qui: 'Marie', origine: 'revenue', debut: 11 }]);
      expect((await lire()).affectations).toEqual([]);
    });

    it('🔴 `rouverte` seul (un robot répond) : aucune prise en charge', async () => {
      const id = await conversation();
      await evenement(id, 0, 'assignee', { cible: marie });
      await client(id, 10);
      await evenement(id, 10, 'rouverte');
      expect(await vues(id)).toEqual([]);
    });

    it('🔴 une affectation sans demande : comptée dans les affectations, aucune prise en charge', async () => {
      const id = await conversation();
      await client(id, 0);
      await evenement(id, 5, 'assignee', { cible: marie });
      const l = await lire();
      expect(l.prises).toEqual([]);
      expect(l.affectations).toEqual([{ personne: nom('Marie', marie), n: 1 }]);
    });

    it('🔴 réaffectée après la réponse d’un collègue : le chrono de Jean part au prochain message du client', async () => {
      const id = await demande();
      await evenement(id, 5, 'assignee', { cible: marie });
      await repond(id, 8, marie);
      await evenement(id, 10, 'assignee', { cible: jean });
      // Le client n'a rien demandé à Jean : aucune prise en charge pour lui, même s'il écrit.
      await repond(id, 12, jean);
      expect((await vues(id)).map((v) => v.qui)).toEqual(['Marie']);
      await client(id, 40);
      await repond(id, 43, jean);
      await evenement(id, 50, 'traitee');
      expect(await vues(id)).toEqual([
        { qui: 'Marie', origine: 'affectee', debut: 5, repondu: 8, fin: [10, 'reaffectee'], attentes: [] },
        { qui: 'Jean', origine: 'affectee', debut: 40, repondu: 43, fin: [50, 'traitee'], attentes: [] },
      ]);
    });

    it('🔴 le message du client qui arrive APRÈS la fin ne fait commencer aucune prise en charge', async () => {
      const id = await demande();
      await evenement(id, 5, 'assignee', { cible: marie });
      await repond(id, 8, marie);
      await evenement(id, 10, 'assignee', { cible: jean });
      await evenement(id, 20, 'desassignee', { cible: jean });
      await client(id, 30);
      expect((await vues(id)).map((v) => v.qui)).toEqual(['Marie']);
    });

    it('🔴 campagne « modèle puis passer à un humain » : rien tant que le client n’a pas répondu', async () => {
      const id = await conversation();
      await message(id, 0, 'out', 'campagne', null, 'template');
      await evenement(id, 1, 'escaladee');
      await evenement(id, 2, 'assignee', { cible: marie });
      await message(id, 3, 'in', null, null, 'reaction');
      expect(await vues(id)).toEqual([]);
      await client(id, 30);
      expect(await vues(id)).toMatchObject([{ qui: 'Marie', debut: 30 }]);
    });

    it('🔴 la réponse d’un collègue, d’un robot ou une réaction ne compte pas pour la personne ; la sienne par Claude, si', async () => {
      const id = await demande();
      await evenement(id, 5, 'assignee', { cible: marie });
      await repond(id, 6, jean);
      await message(id, 7, 'out', 'scenario');
      await message(id, 8, 'out', 'humain', marie, 'reaction');
      // Un écho de l'application WhatsApp Business n'est signé de personne.
      await repond(id, 9, null);
      expect(await vues(id)).toMatchObject([{ qui: 'Marie', repondu: null }]);
      await message(id, 12, 'out', 'mcp', marie);
      expect(await vues(id)).toMatchObject([{ qui: 'Marie', repondu: 12 }]);
    });

    it('🔴 sa réponse écrite après la fin de sa prise en charge ne compte pas', async () => {
      const id = await demande();
      await evenement(id, 5, 'assignee', { cible: marie });
      await evenement(id, 10, 'desassignee', { cible: marie });
      await repond(id, 12, marie);
      expect(await vues(id)).toMatchObject([{ qui: 'Marie', repondu: null, fin: [10, 'liberee'] }]);
    });
  });

  describe('la fin', () => {
    it.each([
      ['traitee', 'traitee'], ['archivee', 'archivee'], ['rendue_mba', 'rendue'], ['rendue_scenario', 'rendue'],
      ['desassignee', 'liberee'], ['affectee_groupe', 'groupe'],
    ])('🔴 « %s » rend le genre « %s »', async (type, genre) => {
      const id = await demande();
      await evenement(id, 5, 'assignee', { cible: marie });
      await evenement(id, 10, type, type === 'desassignee' ? { cible: marie } : {});
      expect(await vues(id)).toMatchObject([{ qui: 'Marie', fin: [10, genre] }]);
    });

    it('🔴 la première des deux fins l’emporte, dans les deux ordres ; deux événements du même instant suivent l’écriture', async () => {
      const close = await demande();
      await evenement(close, 5, 'assignee', { cible: marie });
      await evenement(close, 10, 'traitee');
      await evenement(close, 11, 'desassignee', { cible: marie });
      expect(await vues(close)).toMatchObject([{ fin: [10, 'traitee'] }]);
      const liberee = await demande();
      await evenement(liberee, 5, 'assignee', { cible: marie });
      await evenement(liberee, 10, 'desassignee', { cible: marie });
      await evenement(liberee, 10, 'traitee');
      expect(await vues(liberee)).toMatchObject([{ fin: [10, 'liberee'] }]);
    });

    it('la même personne écrite deux fois de suite n’est pas réaffectée à elle-même', async () => {
      const id = await demande();
      await evenement(id, 5, 'assignee', { cible: marie });
      await evenement(id, 7, 'assignee', { cible: marie });
      await evenement(id, 20, 'traitee');
      expect(await vues(id)).toMatchObject([{ debut: 5, fin: [20, 'traitee'] }]);
    });

    it('🔴 deux demandes de suite à la même personne : deux prises en charge, la seconde `revenue`', async () => {
      const id = await demande();
      await evenement(id, 5, 'assignee', { cible: marie });
      await repond(id, 8, marie);
      await evenement(id, 10, 'traitee');
      await client(id, 30);
      await evenement(id, 30, 'rouverte');
      await evenement(id, 31, 'escaladee');
      expect(await vues(id)).toEqual([
        { qui: 'Marie', origine: 'affectee', debut: 5, repondu: 8, fin: [10, 'traitee'], attentes: [] },
        { qui: 'Marie', origine: 'revenue', debut: 31, repondu: null, fin: null, attentes: [] },
      ]);
    });
  });

  it('🔴 les attentes sont rendues dans l’ordre, et seulement celles qui recoupent la prise en charge', async () => {
    const id = await demande();
    await evenement(id, 2, 'mise_en_attente');
    await evenement(id, 3, 'attente_levee');
    await evenement(id, 5, 'assignee', { cible: marie });
    await repond(id, 8, marie);
    await evenement(id, 10, 'mise_en_attente');
    await evenement(id, 20, 'attente_levee');
    await evenement(id, 30, 'mise_en_attente');
    expect(await vues(id)).toMatchObject([{ fin: null, attentes: [[10, 20], [30, null]] }]);
    await evenement(id, 40, 'traitee');
    await evenement(id, 40, 'attente_levee');
    await evenement(id, 50, 'mise_en_attente');
    expect(await vues(id)).toMatchObject([{ fin: [40, 'traitee'], attentes: [[10, 20], [30, 40]] }]);
  });

  it('🔴 un collaborateur supprimé depuis est rendu `ancien`, avec la réponse qu’il avait donnée', async () => {
    const parti = await membre(tenantId, 'parti@equipe.itest', 'Parti');
    const id = await demande();
    await evenement(id, 5, 'assignee', { cible: parti });
    await repond(id, 8, parti);
    await evenement(id, 10, 'traitee');
    await pool.query('delete from users where id = $1', [parti]);
    expect(await vues(id)).toEqual([{ qui: 'ancien', origine: 'affectee', debut: 5, repondu: 8, fin: [10, 'traitee'], attentes: [] }]);
    expect((await lire()).affectations).toEqual([{ personne: { genre: 'ancien' }, n: 1 }]);
  });

  /**
   * 🔴 UN MEMBRE SUPPRIMÉ NE REÇOIT PLUS RIEN (rouge de la relecture). La clé étrangère vide `assigned_to` sans rien dire au
   * journal : son intervalle d'affectation restait ouvert sans fin, et chaque retour du client créait une prise en charge
   * « en cours » au nom d'un ancien collaborateur, pour une conversation affectée à personne.
   */
  describe('après la suppression d’un membre', () => {
    const journal = async (id: string) => (await pool.query<{ type: string; cible_id: string | null; acteur_id: string | null; cause: string | null }>(
      `select type, cible_id, acteur_id, cause from conversation_evenements where conversation_id = $1 and type = 'desassignee'`, [id],
    )).rows;
    const affectation = async (id: string) => (await pool.query(
      'select assigned_to, assigned_at, assigned_by from conversations where id = $1', [id],
    )).rows[0];
    /** Le client écrit, un robot passe la main, la conversation va à `qui` : par le vrai dépôt, donc à l'instant présent. */
    const confiee = async (qui: string): Promise<string> => {
      const id = await conversation();
      await ecritMaintenant(id);
      expect(await inbox.setAssignee(tenantId, id, qui, { collaborateur: marie })).toBe(true);
      return id;
    };
    /** Le client (ré)écrit, ce qui efface « Traité », et une demande s'ouvre, maintenant. */
    const ecritMaintenant = async (id: string) => {
      await pool.query('update conversations set traitee_le = null where id = $1', [id]);
      await pool.query(`insert into conversation_messages (conversation_id, direction, type, body) values ($1, 'in', 'text', 'x')`, [id]);
      await pool.query(`insert into conversation_evenements (tenant_id, conversation_id, type, cause) values ($1, $2, 'escaladee', 'automatique : test')`, [tenantId, id]);
    };
    const repondMaintenant = (id: string, qui: string | null) => inbox.recordOutbound(id, 'je regarde', null, 'humain', 'text', null, null, qui);
    const genres = async (id: string) => (await prisesDe(id)).map((p) => [p.personne.genre, p.origine, p.fin?.genre ?? null, p.reponduLe !== null]);

    it('🔴 par le vrai `deleteUser` : le client réécrit, une demande s’ouvre, et personne ne l’a prise en charge', async () => {
      const parti = await membre(tenantId, 'parti2@equipe.itest', 'Parti');
      const id = await confiee(parti);
      await repondMaintenant(id, parti);
      expect(await inbox.marquerTraitee(tenantId, id, true, { collaborateur: parti })).toBe(true);
      expect(await new PgUserStore(pool).deleteUser(tenantId, parti)).toBe('ok');
      await ecritMaintenant(id);
      expect(await genres(id)).toEqual([['ancien', 'affectee', 'traitee', true]]);
      // Une réponse du téléphone (sans auteur) puis « Traité » n'entrent dans les temps de personne.
      await repondMaintenant(id, null);
      expect(await inbox.marquerTraitee(tenantId, id, true, { collaborateur: marie })).toBe(true);
      expect(await genres(id)).toEqual([['ancien', 'affectee', 'traitee', true]]);
      // Le journal dit la libération, avec sa cause ; la cible est partie avec le compte.
      expect(await journal(id)).toEqual([{ type: 'desassignee', cible_id: null, acteur_id: null, cause: 'automatique : compte supprimé' }]);
      expect(await affectation(id)).toEqual({ assigned_to: null, assigned_at: null, assigned_by: null });
    });

    it('🔴 la prise en charge en cours finit « libérée » à la suppression ; celle d’un collègue ne bouge pas', async () => {
      const parti = await membre(tenantId, 'parti3@equipe.itest', 'Parti');
      const sienne = await confiee(parti);
      const deJean = await confiee(jean);
      expect(await new PgUserStore(pool).deleteUser(tenantId, parti)).toBe('ok');
      expect(await genres(sienne)).toEqual([['ancien', 'affectee', 'liberee', false]]);
      expect(await genres(deJean)).toEqual([['collaborateur', 'affectee', null, false]]);
      expect(await journal(deJean)).toEqual([]);
      expect(await affectation(deJean)).toMatchObject({ assigned_to: jean });
    });

    it('🔴 une suppression refusée (dernier administrateur, compte d’un autre espace) ne libère rien', async () => {
      const chef = await membre(tenantId, 'chef@equipe.itest', 'Chef');
      await pool.query(`update users set role = 'admin' where id = $1`, [chef]);
      const id = await confiee(chef);
      const users = new PgUserStore(pool);
      expect(await users.deleteUser(tenantId, chef)).toBe('last_admin');
      expect(await users.deleteUser(autreTenantId, chef)).toBe('not_found');
      expect(await journal(id)).toEqual([]);
      expect(await affectation(id)).toMatchObject({ assigned_to: chef });
      await pool.query('delete from users where id = $1', [chef]);
    });

    it('🔴 une suppression d’AVANT, que le journal ne date pas : la prise ouverte est écartée, la close reste aux anciens', async () => {
      const parti = await membre(tenantId, 'parti4@equipe.itest', 'Parti');
      const close = await demande();
      await evenement(close, 5, 'assignee', { cible: parti });
      await repond(close, 8, parti);
      await evenement(close, 10, 'traitee');
      const ouverte = await demande();
      await evenement(ouverte, 5, 'assignee', { cible: parti });
      // Le compte supprimé comme avant : la seule clé étrangère, aucun événement.
      await pool.query('delete from users where id = $1', [parti]);
      await client(close, 100);
      await evenement(close, 101, 'escaladee');
      expect(await vues(close)).toEqual([{ qui: 'ancien', origine: 'affectee', debut: 5, repondu: 8, fin: [10, 'traitee'], attentes: [] }]);
      expect(await vues(ouverte)).toEqual([]);
      // Confiée ensuite à quelqu'un : la prise de l'ancien est finie, elle est de nouveau comptée.
      await evenement(ouverte, 20, 'assignee', { cible: marie });
      expect(await vues(ouverte)).toMatchObject([{ qui: 'ancien', fin: [20, 'reaffectee'] }, { qui: 'Marie', debut: 20, fin: null }]);
    });
  });

  it('🔴 rien d’un autre espace : ni prise en charge, ni affectation, ni attente, ni le nom d’un de ses membres', async () => {
    const ailleurs = await demande(autreTenantId);
    await evenement(ailleurs, 5, 'assignee', { cible: etranger, tenant: autreTenantId });
    await pool.query('update conversations set assigned_to = $2, en_attente_le = now() where id = $1', [ailleurs, etranger]);
    expect(await lire()).toMatchObject({ prises: [], affectations: [], enAttente: [] });
    const la = await lire(autreTenantId);
    expect(la.prises.map((p) => p.conversationId)).toEqual([ailleurs]);
    expect(la.affectations).toEqual([{ personne: nom('Paul', etranger), n: 1 }]);
    expect(la.enAttente).toEqual([{ personne: nom('Paul', etranger), n: 1 }]);
    // Une ligne de journal qui nommerait le membre d'un autre espace ne le révèle pas.
    const ici = await demande();
    await evenement(ici, 5, 'assignee', { cible: etranger });
    expect(await vues(ici)).toMatchObject([{ qui: 'ancien' }]);
  });

  it('🔴 une conversation de TEST n’entre dans aucun chiffre', async () => {
    const id = await demande(tenantId, true);
    await evenement(id, 5, 'assignee', { cible: marie });
    await pool.query('update conversations set assigned_to = $2, en_attente_le = now() where id = $1', [id, marie]);
    expect(await lire()).toMatchObject({ prises: [], affectations: [], enAttente: [] });
  });

  it('🔴 « en attente » : les conversations affectées et en attente en ce moment, ni libres, ni archivées', async () => {
    const poser = (id: string, qui: string | null, archivee = false) => pool.query(
      'update conversations set assigned_to = $2, en_attente_le = now(), archived_at = case when $3::boolean then now() end where id = $1', [id, qui, archivee],
    );
    await poser(await conversation(), marie);
    await poser(await conversation(), marie);
    await poser(await conversation(), jean);
    await poser(await conversation(), null);
    await poser(await conversation(), jean, true);
    await pool.query('update conversations set assigned_to = $2 where id = $1', [await conversation(), jean]);
    // Toutes dates : une période passée n'y change rien.
    const { enAttente } = await lire(tenantId, passee());
    expect(enAttente).toHaveLength(2);
    expect(enAttente).toEqual(expect.arrayContaining([{ personne: nom('Marie', marie), n: 2 }, { personne: nom('Jean', jean), n: 1 }]));
  });

  it('🔴 hors de la période : la prise en charge encore ouverte est rendue, marquée ; la finie et les affectations, non', async () => {
    const ouverte = await demande();
    await evenement(ouverte, 5, 'assignee', { cible: marie });
    // La demande court toujours chez Jean ; la prise en charge de Marie, elle, est finie.
    const passeeAJean = await demande();
    await evenement(passeeAJean, 5, 'assignee', { cible: marie });
    await evenement(passeeAJean, 6, 'assignee', { cible: jean });
    const close = await demande();
    await evenement(close, 5, 'assignee', { cible: marie });
    await evenement(close, 6, 'traitee');
    const l = await lire(tenantId, passee());
    expect(l.prises.map((p) => [p.conversationId, p.dansLaPeriode, p.personne.genre === 'collaborateur' && p.personne.nom]).sort()).toEqual(
      [[ouverte, false, 'Marie'], [passeeAJean, false, 'Jean']].sort(),
    );
    expect(l.affectations).toEqual([]);
  });

  it('🔴 une demande et une affectation antérieures à la mesure ne sont pas comptées', async () => {
    const { mesureDepuis } = await lire();
    const id = await conversation();
    await client(id, 0);
    await pool.query(
      `insert into conversation_evenements (tenant_id, conversation_id, type, cible_id, cause, at) values
         ($1, $2, 'escaladee', null, 'x', $4::timestamptz - interval '2 minutes'), ($1, $2, 'assignee', $3, 'x', $4::timestamptz - interval '1 minute')`,
      [tenantId, id, marie, mesureDepuis],
    );
    const large = { from: addDays(todayParis(), -10), to: addDays(todayParis(), 2) };
    expect(await lire(tenantId, large)).toMatchObject({ prises: [], affectations: [] });
  });

  it('🔴 la vraie chaîne : ce que le dépôt de l’Inbox écrit est ce que la lecture attend', async () => {
    const waId = '33610009999';
    const entrant = (n: number) => inbox.recordInbound(tenantId, {
      phoneNumberId: 'pn-itest', waId, messageId: `wamid.equipe-${n}-${Date.now()}`, type: 'text', body: 'bonjour',
      buttonPayload: null, profileName: null, field: 'messages',
    });
    await entrant(1);
    const id = (await pool.query<{ id: string }>('select id from conversations where tenant_id = $1 and wa_id = $2', [tenantId, waId])).rows[0]!.id;
    const repondre = (qui: string) => inbox.recordOutbound(id, 'je regarde', null, 'humain', 'text', null, null, qui);
    expect(await inbox.setControlOwner(tenantId, waId, 'app_human', { par: { cause: 'automatique : scénario' }, only: ['app_workflow'], escalade: true, ouvreUneDemande: true })).toBe(true);
    expect(await inbox.prendreSiLibre(tenantId, id, marie)).toBe(true);
    await repondre(marie);
    expect(await inbox.setAssignee(tenantId, id, jean, { collaborateur: marie })).toBe(true);
    await entrant(2);
    await repondre(jean);
    expect(await inbox.marquerTraitee(tenantId, id, true, { collaborateur: marie })).toBe(true);
    const prises = await prisesDe(id);
    expect(prises.map((p) => [p.personne, p.origine, p.fin?.genre, p.reponduLe !== null])).toEqual([
      [nom('Marie', marie), 'affectee', 'reaffectee', true], [nom('Jean', jean), 'affectee', 'traitee', true],
    ]);
    expect((await lire()).affectations).toHaveLength(2);
  });
});
